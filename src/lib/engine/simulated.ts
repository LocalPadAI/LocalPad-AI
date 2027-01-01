import type { ModelProfile } from './profiles';
import { EngineError, type AdapterFacts, type DeviceFacts, type LocalEngine, type PrepareProgress, type StreamChunk, type StreamRequest } from './types';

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

/** Invented, so tests can describe any device. The interface never presents it as the visitor's own. */
const ADAPTER: AdapterFacts = {
  vendor: 'simulated', architecture: '', device: '', description: '', features: [],
  limits: { maxBufferSize: 2 ** 30, maxStorageBufferBindingSize: 2 ** 30, maxComputeWorkgroupStorageSize: 32768, maxStorageBuffersPerShaderStage: 10, maxComputeInvocationsPerWorkgroup: 1024 },
};
type Script = {
  /** `unsupported`: nothing can run a model here. `noAdapter`: only the processor can. */
  noAdapter?: boolean; memoryGB?: number; diedLoading?: boolean;
  slow?: boolean; fail?: 'network' | 'storage' | 'memory' | 'device-lost' | null; unsupported?: boolean;
  features?: string[]; limits?: Partial<AdapterFacts['limits']>; free?: number;
};
const script = (): Script => (globalThis as { __localpadSim?: Script }).__localpadSim ?? {};

export class SimulatedEngine implements LocalEngine {
  readonly kind = 'simulated';
  private ready = false;
  private stop = false;

  async look(): Promise<DeviceFacts> {
    await wait(120);
    const { unsupported, noAdapter, memoryGB, diedLoading, features, limits, free } = script();
    return {
      secure: true, webgpu: !unsupported, storage: free === undefined ? null : { usage: 0, quota: free },
      adapter: unsupported || noAdapter ? null : { ...ADAPTER, features: features ?? [], limits: { ...ADAPTER.limits, ...limits } },
      processor: { simd: !unsupported, cores: 4, memoryGB: memoryGB ?? null, diedLoading: Boolean(diedLoading) },
    };
  }
  /** Ids of the models "downloaded" so far, separated by commas. */
  private kept() {
    return (localStorage.getItem(KEY) ?? '').split(',').filter(Boolean);
  }
  async isCached(profile: ModelProfile) {
    return this.kept().includes(profile.modelId);
  }
  async stored(profile: ModelProfile) {
    return (await this.isCached(profile)) ? profile.bytes.total : 0;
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
      localStorage.setItem(KEY, [...this.kept(), profile.modelId].join(','));
    }
    for (let i = 1; i <= 6; i++) {
      onProgress({ phase: 'compiling', step: i < 4 || profile.runsOn === 'processor' ? 'weights' : 'shaders', fraction: i / 6 });
      await wait(step, signal);
      if (i === 3 && script().fail === 'memory') throw new EngineError('memory', profile.runsOn === 'processor' ? 'The browser could not give the model enough memory. Close other tabs and programs, then try again.' : 'There was not enough graphics memory to load the model.');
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
    const note = /\[1\] [^:]+: ([^\n]+)/.exec(messages.find((m) => m.role === 'user')?.content ?? '')?.[1];
    const reply = /Write the text now/.test(user)
      ? 'Welcome in. New here? Start with the notes: they say what the dev holds and for how long. Ask me anything about them, and check the line I quote before you trust me.'
      : note ?? (/^You are [^,]+, a friendly/.test(messages[0]?.content ?? '') ? 'This is a test reply, written without a model.' : 'The notes don’t say.');
    for (const word of reply.split(/(?<= )/)) {
      await wait(script().slow ? 160 : 14);
      if (this.stop) return void (yield { sessionId, requestId, type: 'end', reason: 'interrupted', promptTokens: null, replyTokens: null, timing: null });
      if (script().fail === 'device-lost') {
        this.ready = false;
        throw new EngineError('device-lost', 'The graphics device stopped responding, so the model was unloaded.');
      }
      yield { sessionId, requestId, type: 'text', text: word };
    }
    yield { sessionId, requestId, type: 'end', reason: 'stop', promptTokens: null, replyTokens: null, timing: null };
  }
  async interrupt() {
    this.stop = true;
  }
  async reset() {}
  async files() {
    return [];
  }
  async unload() {
    this.ready = false;
  }
  async clearCache(profile: ModelProfile) {
    const left = this.kept().filter((id) => id !== profile.modelId);
    if (left.length) localStorage.setItem(KEY, left.join(',')); else localStorage.removeItem(KEY);
  }
}
