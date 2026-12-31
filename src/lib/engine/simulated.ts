import type { ModelProfile } from './profiles';
import { EngineError, type LocalEngine, type PrepareProgress, type ProbeResult, type StreamChunk, type StreamRequest } from './types';

/**
 * A stand-in for interface tests. It is loaded only when the server runs with
 * LOCALPAD_ENGINE=simulated, and the interface labels it on every screen that uses it.
 * It repeats note text. It does not think.
 */
const KEY = 'localpad-simulated-cache';
const wait = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const t = setTimeout(resolve, ms);
    signal?.addEventListener('abort', () => { clearTimeout(t); reject(new DOMException('Stopped', 'AbortError')); }, { once: true });
  });

type Script = { slow?: boolean; fail?: 'network' | 'storage' | 'memory' | 'device-lost' | null; unsupported?: boolean };
const script = (): Script => (globalThis as { __localpadSim?: Script }).__localpadSim ?? {};

export class SimulatedEngine implements LocalEngine {
  readonly kind = 'simulated';
  private ready = false;
  private stop = false;

  async probe(profile: ModelProfile): Promise<ProbeResult> {
    await wait(120);
    const cached = await this.isCached(profile);
    if (script().unsupported) return { ok: false, cached, error: new EngineError('no-webgpu', 'This browser does not offer WebGPU.', false) };
    return { ok: true, cached, device: { vendor: 'simulated', architecture: '', shaderF16: false }, storage: null };
  }
  async isCached(profile: ModelProfile) {
    return localStorage.getItem(KEY) === profile.modelId;
  }
  async prepare(profile: ModelProfile, { onProgress, signal }: { onProgress: (p: PrepareProgress) => void; signal: AbortSignal }) {
    const step = script().slow ? 220 : 24;
    if (!(await this.isCached(profile))) {
      onProgress({ phase: 'fetching', fraction: null });
      await wait(step * 2, signal);
      for (let i = 1; i <= 20; i++) {
        onProgress({ phase: 'fetching', fraction: i / 20 });
        await wait(step, signal);
        if (i === 9 && script().fail === 'storage') throw new EngineError('storage', 'This browser ran out of storage while saving the model. Free some space, then try again.');
        if (i === 9 && script().fail === 'network') throw new EngineError('network', 'The model files could not be downloaded. Check your connection and try again.');
      }
      localStorage.setItem(KEY, profile.modelId);
    }
    for (let i = 1; i <= 6; i++) {
      onProgress({ phase: 'compiling', step: i < 4 ? 'weights' : 'shaders', fraction: i / 6 });
      await wait(step, signal);
      if (i === 3 && script().fail === 'memory') throw new EngineError('memory', 'There was not enough graphics memory to load the model.');
    }
    this.ready = true;
  }
  async countTokens(text: string) {
    return Math.ceil(text.length / 4);
  }
  async *stream({ sessionId, requestId, messages }: StreamRequest): AsyncIterable<StreamChunk> {
    if (!this.ready) throw new EngineError('device-lost', 'The model is not loaded.');
    this.stop = false;
    const user = messages.at(-1)?.content ?? '';
    const note = /\[1\] [^:]+: ([^\n]+)/.exec(user)?.[1];
    const reply = /Write the text now/.test(user)
      ? 'Welcome in. This is a small writing club, and everyone starts the same way: with one sentence they wish they had written. Share yours, then read two others and tell their authors what stayed with you.'
      : note ?? 'The notes don’t say.';
    for (const word of reply.split(/(?<= )/)) {
      await wait(script().slow ? 160 : 14);
      if (this.stop) return void (yield { sessionId, requestId, type: 'end', reason: 'interrupted', promptTokens: null, replyTokens: null });
      if (script().fail === 'device-lost') {
        this.ready = false;
        throw new EngineError('device-lost', 'The graphics device stopped responding, so the model was unloaded.');
      }
      yield { sessionId, requestId, type: 'text', text: word };
    }
    yield { sessionId, requestId, type: 'end', reason: 'stop', promptTokens: null, replyTokens: null };
  }
  async interrupt() {
    this.stop = true;
  }
  async reset() {}
  async unload() {
    this.ready = false;
  }
  async clearCache() {
    await this.unload();
    localStorage.removeItem(KEY);
  }
}
