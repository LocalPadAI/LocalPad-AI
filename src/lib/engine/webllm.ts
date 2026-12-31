import type { InitProgressReport, WebWorkerMLCEngine } from '@mlc-ai/web-llm';
import { isModelCached, removeModelFiles, storedBytes, wasmUrl } from './cache';
import { FILES } from './files';
import { lookAtDevice } from './probe';
import type { ModelProfile } from './profiles';
import { beforeWorker, refreshWorkerFiles } from './start-worker';
import { stripThinking } from './thinking';
import { toEngineError } from './webllm-errors';
import { EngineError, type LocalEngine, type PrepareProgress, type RunTiming, type StreamChunk, type StreamRequest } from './types';

const aborted = () => new DOMException('Stopped', 'AbortError');

/** WebLLM reports loading as text. The phases it names are the only thing read from it. */
export function readProgress(report: InitProgressReport): PrepareProgress | null {
  const { text, progress } = report;
  if (/^Fetching param cache/.test(text)) return { phase: 'fetching', fraction: progress };
  if (/^Loading model from cache/.test(text)) return { phase: 'compiling', step: 'weights', fraction: progress };
  if (/^Loading GPU shader modules/.test(text)) return { phase: 'compiling', step: 'shaders', fraction: progress };
  if (/^Finish loading/.test(text)) return { phase: 'compiling', step: 'start', fraction: null };
  return null;
}

type Usage = { prompt_tokens: number; completion_tokens: number; extra?: { time_to_first_token_s: number; prefill_tokens_per_s: number; decode_tokens_per_s: number } };
/** WebLLM reports zero, NaN or Infinity for what it could not time. Those become null. */
const measured = (n: number | undefined) => (n !== undefined && Number.isFinite(n) && n > 0 ? n : null);

/** LocalPad never sends the same history twice, so WebLLM starts each prompt from nothing and counts all of it. */
export function readTiming(usage: Usage): RunTiming {
  return {
    firstTokenSeconds: measured(usage.extra?.time_to_first_token_s),
    promptPerSecond: measured(usage.extra?.prefill_tokens_per_s),
    replyPerSecond: measured(usage.extra?.decode_tokens_per_s),
    contextTokens: usage.prompt_tokens + usage.completion_tokens,
  };
}

export class WebLLMEngine implements LocalEngine {
  readonly kind = 'webllm';
  readonly runsOn = 'graphics';
  private worker: Worker | null = null;
  private engine: WebWorkerMLCEngine | null = null;
  private crashed: Promise<never> | null = null;
  /** Ends whatever is waiting for the worker. */
  private crash: (cause: Error) => void = () => {};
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

  async prepare(profile: ModelProfile, { onProgress, signal }: { onProgress: (p: PrepareProgress) => void; signal: AbortSignal }): Promise<void> {
    if (profile.runsOn !== 'graphics') throw new EngineError('unknown', 'This model runs on the processor.', false);
    this.terminate();
    const { WebWorkerMLCEngine: Client } = await import('@mlc-ai/web-llm');
    await beforeWorker();
    if (signal.aborted) throw aborted();
    const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module', name: 'localpad-engine' });
    this.worker = worker;
    this.crashed = new Promise<never>((_, reject) => {
      this.crash = reject;
      worker.addEventListener('error', (e) => {
        if (!e.message) void refreshWorkerFiles();
        reject(new Error(e.message || 'Worker failed to load: network'));
      });
    });
    this.crashed.catch(() => {});
    const engine = new Client(worker, {
      appConfig: {
        model_list: [{
          model: profile.base, model_id: profile.modelId, model_lib: wasmUrl(profile), integrity: { ...profile.integrity, onFailure: 'error' },
          required_features: profile.requiresF16 ? ['shader-f16'] : [], overrides: { context_window_size: profile.contextWindow },
        }],
        cacheBackend: 'cache',
      },
      logLevel: 'ERROR',
      initProgressCallback: (report) => {
        const step = readProgress(report);
        if (step && !signal.aborted) onProgress(step);
      },
    });
    const stopped = new Promise<never>((_, reject) => signal.addEventListener('abort', () => reject(aborted()), { once: true }));
    try {
      // Terminating the worker is what really stops a download or a shader build.
      await Promise.race([engine.reload(profile.modelId), stopped, this.crashed]);
      this.engine = engine;
    } catch (cause) {
      this.terminate();
      if (cause instanceof DOMException && cause.name === 'AbortError') throw cause;
      throw toEngineError(cause);
    }
  }

  async countTokens(text: string): Promise<number> {
    return (await Promise.race([this.loaded().tokenize(text), this.crashed!])).length;
  }

  async *stream(request: StreamRequest): AsyncIterable<StreamChunk> {
    const { sessionId, requestId } = request;
    const engine = this.loaded();
    this.interrupted = false;
    let raw = '';
    let sent = 0;
    let reason: 'stop' | 'length' = 'stop';
    let usage: Usage | null = null;
    try {
      const chunks = await Promise.race([
        engine.chat.completions.create({
          stream: true, stream_options: { include_usage: true }, messages: request.messages, max_tokens: request.maxTokens,
          temperature: request.temperature, top_p: 0.9, extra_body: { enable_thinking: false },
        }),
        this.crashed!,
      ]);
      const it = chunks[Symbol.asyncIterator]();
      for (;;) {
        const next = await Promise.race([it.next(), this.crashed!]);
        if (next.done) break;
        if (this.interrupted) engine.interruptGenerate(); // WebLLM forgets a stop that came before the first word
        const choice = next.value.choices[0];
        if (choice?.finish_reason === 'length') reason = 'length';
        if (next.value.usage) usage = next.value.usage;
        raw += choice?.delta.content ?? '';
        const clean = stripThinking(raw);
        if (clean.length > sent && !this.interrupted) {
          yield { sessionId, requestId, type: 'text', text: clean.slice(sent) };
          sent = clean.length;
        }
      }
    } catch (cause) {
      const error = toEngineError(cause);
      if (error.code !== 'too-long') this.terminate();
      throw error;
    }
    yield {
      sessionId, requestId, type: 'end', reason: this.interrupted ? 'interrupted' : reason, promptTokens: usage?.prompt_tokens ?? null, replyTokens: usage?.completion_tokens ?? null,
      timing: usage && readTiming(usage),
    };
  }

  async interrupt(): Promise<void> {
    this.interrupted = true;
    this.engine?.interruptGenerate();
  }

  async reset(): Promise<void> {
    if (this.engine) await Promise.race([this.engine.resetChat(), this.crashed!]);
  }

  async unload(): Promise<void> {
    const engine = this.engine;
    this.engine = null;
    if (engine) await Promise.race([engine.unload().catch(() => {}), new Promise((r) => setTimeout(r, 2000))]);
    this.terminate();
  }

  async clearCache(profile: ModelProfile): Promise<void> {
    await removeModelFiles(profile);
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

  private loaded(): WebWorkerMLCEngine {
    if (!this.engine) throw new EngineError('device-lost', 'The model is not loaded.');
    return this.engine;
  }
  private terminate(): void {
    this.crash(new EngineError('device-lost', 'The model was unloaded.'));
    this.worker?.terminate();
    this.worker = null;
    this.engine = null;
  }
}
