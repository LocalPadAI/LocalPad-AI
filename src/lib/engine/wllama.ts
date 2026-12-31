import { isModelCached, removeModelFiles, storedBytes } from './cache';
import { FILES } from './files';
import { lookAtDevice } from './probe';
import { loadingMark } from './processor';
import type { Ask, Finished, Tell, Timings } from './processor-messages';
import type { ModelProfile } from './profiles';
import { beforeWorker, refreshWorkerFiles } from './start-worker';
import { stripThinking } from './thinking';
import { EngineError, type ChatMessage, type LocalEngine, type PrepareProgress, type RunTiming, type StreamChunk, type StreamRequest } from './types';

const aborted = () => new DOMException('Stopped', 'AbortError');
const measured = (n: number) => (Number.isFinite(n) && n > 0 ? n : null);

/** Fewer tokens than this say nothing about a speed. */
const SPEED_FROM = 16;

/** llama.cpp times the prompt up to the first token. Its speed counts only what was read after the question was sent, not what was read ahead. */
export function readTimings(t: Timings): RunTiming {
  return {
    firstTokenSeconds: measured(t.prompt_ms / 1000), promptPerSecond: t.prompt_n >= SPEED_FROM ? measured(t.prompt_per_second) : null,
    replyPerSecond: t.predicted_n > 1 ? measured(t.predicted_per_second) : null, contextTokens: t.cache_n + t.prompt_n + t.predicted_n,
  };
}

type Unsent<T> = T extends unknown ? Omit<T, 'id'> : never;
type Pending = { resolve: (value: number | Finished | null) => void; reject: (cause: Error) => void; onProgress?: (p: PrepareProgress) => void; onText?: (text: string) => void };

/**
 * Qwen3 on the processor, for browsers that offer no graphics adapter. processor-worker.ts holds
 * wllama, which is llama.cpp compiled to WebAssembly. Nothing of it is fetched on other devices.
 */
export class WllamaEngine implements LocalEngine {
  readonly kind = 'wllama';
  readonly runsOn = 'processor';
  threads: number | null = null;
  private worker: Worker | null = null;
  private pending = new Map<number, Pending>();
  private last = 0;
  private ready = false;
  /** Something was read since the model was last cleared. */
  private used = false;
  private interrupted = false;

  look() {
    return lookAtDevice();
  }
  stored(profile: ModelProfile) {
    return storedBytes(profile);
  }
  isCached(profile: ModelProfile) {
    return isModelCached(profile);
  }
  async clearCache(profile: ModelProfile) {
    await removeModelFiles(profile);
  }

  async prepare(profile: ModelProfile, { onProgress, signal }: { onProgress: (p: PrepareProgress) => void; signal: AbortSignal }): Promise<void> {
    if (profile.runsOn !== 'processor') throw new EngineError('no-adapter', 'No graphics adapter is available to this browser.', false);
    this.terminate();
    if (signal.aborted) throw aborted();
    await beforeWorker();
    if (signal.aborted) throw aborted();
    const worker = new Worker(new URL('./processor-worker.ts', import.meta.url), { type: 'module', name: 'localpad-processor' });
    this.worker = worker;
    worker.onmessage = (e: MessageEvent<Tell>) => this.hear(e.data);
    worker.onerror = () => {
      void refreshWorkerFiles();
      this.terminate(new EngineError('network', 'The runtime could not be loaded. Check your connection and try again.'));
    };
    // Ending the worker is what really stops a download or a start.
    const stop = () => this.terminate(aborted());
    signal.addEventListener('abort', stop, { once: true });
    try {
      this.threads = (await this.ask({ do: 'start', model: profile }, {
        onProgress: (p) => {
          if (p.phase === 'compiling') loadingMark.set();
          if (!signal.aborted) onProgress(p);
        },
      })) as number;
      this.ready = true;
      this.used = false;
    } catch (cause) {
      this.terminate();
      throw cause;
    } finally {
      loadingMark.clear();
      signal.removeEventListener('abort', stop);
    }
  }

  async countTokens(text: string): Promise<number> {
    return (await this.ask({ do: 'count', text })) as number;
  }

  async *stream(request: StreamRequest): AsyncIterable<StreamChunk> {
    const { sessionId, requestId, messages, maxTokens, temperature } = request;
    this.interrupted = false;
    this.used = true;
    let raw = '';
    let sent = 0;
    let end: Finished | null = null;
    let failure: unknown = null;
    let wake = () => {};
    this.ask({ do: 'stream', messages, maxTokens, temperature }, { onText: (text) => { raw += text; wake(); } }).then(
      (value) => { end = value as Finished; wake(); },
      (cause) => { failure = cause; wake(); },
    );
    for (;;) {
      const over = end !== null || failure !== null;
      const clean = stripThinking(raw);
      if (clean.length > sent && !this.interrupted) {
        const text = clean.slice(sent);
        sent = clean.length;
        yield { sessionId, requestId, type: 'text', text };
        continue; // more may have come while the page showed that
      }
      if (over) break;
      await new Promise<void>((resolve) => (wake = resolve));
    }
    if (failure) {
      if (!(failure instanceof EngineError && failure.code === 'too-long')) this.terminate();
      throw failure;
    }
    const { reason, timings } = end as unknown as Finished;
    yield {
      sessionId, requestId, type: 'end', reason: this.interrupted ? 'interrupted' : reason, promptTokens: timings && timings.cache_n + timings.prompt_n, replyTokens: timings?.predicted_n ?? null,
      timing: timings && readTimings(timings),
    };
  }

  async readAhead(messages: ChatMessage[]): Promise<void> {
    this.used = true;
    await this.ask({ do: 'read', messages });
  }

  async interrupt(): Promise<void> {
    this.interrupted = true;
    this.worker?.postMessage({ id: 0, do: 'stop' } satisfies Ask);
  }

  async reset(): Promise<void> {
    if (!this.ready || !this.used) return;
    await this.ask({ do: 'clear' });
    this.used = false;
  }

  async unload(): Promise<void> {
    this.terminate();
  }

  async files(): Promise<string[]> {
    const worker = this.worker;
    if (!worker) return [];
    return new Promise((resolve) => {
      const { port1, port2 } = new MessageChannel();
      port1.onmessage = (e: MessageEvent<string[]>) => resolve(e.data);
      setTimeout(() => resolve([]), 10_000);
      worker.postMessage(FILES, [port2]);
    });
  }

  private ask(what: Unsent<Ask>, listen: Pick<Pending, 'onProgress' | 'onText'> = {}): Promise<number | Finished | null> {
    return new Promise((resolve, reject) => {
      if (!this.worker || (what.do !== 'start' && !this.ready)) return reject(new EngineError('device-lost', 'The model is not loaded.'));
      const id = ++this.last;
      this.pending.set(id, { resolve, reject, ...listen });
      this.worker.postMessage({ ...what, id });
    });
  }
  private hear(message: Tell): void {
    const waiting = this.pending.get(message.id);
    if (!waiting) return;
    if (message.is === 'progress') return waiting.onProgress?.(message.progress);
    if (message.is === 'text') return waiting.onText?.(message.text);
    this.pending.delete(message.id);
    if (message.is === 'end') waiting.resolve(message.value);
    else waiting.reject(new EngineError(message.code, message.message, message.retryable));
  }
  /** Ends the worker, and everything that still waits for it. */
  private terminate(why: Error = new EngineError('device-lost', 'The model was unloaded.')): void {
    this.worker?.terminate();
    this.worker = null;
    this.ready = false;
    const waiting = [...this.pending.values()];
    this.pending.clear();
    for (const p of waiting) p.reject(why);
  }
}
