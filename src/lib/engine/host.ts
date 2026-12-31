import type { ModelProfile } from './profiles';
import { EngineError, type DeviceInfo, type LocalEngine, type StreamChunk, type StreamRequest } from './types';
import { toEngineError } from './webllm-errors';

export type EnginePhase = 'idle' | 'checking' | 'consent' | 'fetching' | 'compiling' | 'ready' | 'stopped' | 'error' | 'unsupported';

export type EngineState = {
  phase: EnginePhase;
  kind: LocalEngine['kind'] | null;
  profile: ModelProfile | null;
  cached: boolean | null;
  /** 0 to 1, or null while the amount of work is unknown. */
  fraction: number | null;
  step: 'weights' | 'shaders' | 'start' | null;
  error: EngineError | null;
  device: DeviceInfo | null;
  storage: { usage: number; quota: number } | null;
  generating: boolean;
  loadMs: number | null;
};

const INITIAL: EngineState = {
  phase: 'idle', kind: null, profile: null, cached: null, fraction: null, step: null, error: null, device: null, storage: null, generating: false, loadMs: null,
};

/**
 * One model and one generation per tab. Agents share the loaded weights; the conversation held in
 * the model is cleared whenever the session changes.
 */
export class EngineHost {
  private state = INITIAL;
  private listeners = new Set<() => void>();
  private engine: LocalEngine | null = null;
  private loading: AbortController | null = null;
  private lastSession: string | null = null;
  private turn: Promise<void> = Promise.resolve();
  private active: string | null = null;

  constructor(private readonly create: () => Promise<LocalEngine>) {}

  getState = () => this.state;
  getServerState = () => INITIAL;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };
  private set(patch: Partial<EngineState>) {
    this.state = { ...this.state, ...patch };
    this.listeners.forEach((l) => l());
  }
  private async get(): Promise<LocalEngine> {
    this.engine ??= await this.create();
    return this.engine;
  }

  /** Looks at the device and the cache. Downloads nothing. */
  async check(profile: ModelProfile): Promise<void> {
    if (this.loading || this.state.phase === 'checking') return;
    if (this.state.phase === 'ready' && this.state.profile?.modelId === profile.modelId) return;
    this.set({ phase: 'checking', profile, error: null, fraction: null, step: null });
    try {
      const engine = await this.get();
      const result = await engine.probe(profile);
      if ((this.state.phase as EnginePhase) !== 'checking') return;
      if (result.ok) this.set({ phase: 'consent', kind: engine.kind, cached: result.cached, device: result.device, storage: result.storage });
      else this.set({ phase: result.error.retryable ? 'error' : 'unsupported', kind: engine.kind, cached: result.cached, error: result.error });
    } catch (cause) {
      this.set({ phase: 'error', error: toEngineError(cause) });
    }
  }

  /** Called only from an explicit button press. */
  async start(profile: ModelProfile): Promise<void> {
    if (this.loading) return;
    const controller = new AbortController();
    this.loading = controller;
    const started = performance.now();
    this.set({ phase: this.state.cached ? 'compiling' : 'fetching', profile, fraction: null, step: null, error: null });
    try {
      const engine = await this.get();
      await engine.prepare(profile, {
        signal: controller.signal,
        onProgress: (p) => {
          if (controller.signal.aborted) return;
          this.set({ phase: p.phase, fraction: p.fraction, step: p.phase === 'compiling' ? p.step : null, ...(p.phase === 'compiling' ? { cached: true } : {}) });
        },
      });
      this.lastSession = null;
      this.set({ phase: 'ready', cached: true, fraction: null, step: null, loadMs: performance.now() - started });
    } catch (cause) {
      const cached = await this.engine?.isCached(profile).catch(() => false);
      if (controller.signal.aborted) this.set({ phase: 'stopped', fraction: null, step: null, cached: cached ?? null });
      else {
        const error = toEngineError(cause);
        this.set({ phase: error.retryable ? 'error' : 'unsupported', error, fraction: null, step: null, cached: cached ?? null });
      }
    } finally {
      this.loading = null;
    }
  }

  stop(): void {
    this.loading?.abort();
  }

  /** Counts with the model's own tokenizer. */
  async countTokens(text: string): Promise<number> {
    return (await this.get()).countTokens(text);
  }

  /** One generation at a time. Chunks that belong to an older request are dropped here. */
  async *generate(request: StreamRequest): AsyncIterable<StreamChunk> {
    const previous = this.turn;
    let release = () => {};
    this.turn = new Promise((r) => (release = r));
    if (this.active) await this.interrupt();
    await previous;
    this.active = request.requestId;
    this.set({ generating: true });
    try {
      const engine = await this.get();
      if (this.lastSession !== request.sessionId) await engine.reset();
      this.lastSession = request.sessionId;
      for await (const chunk of engine.stream(request)) {
        if (chunk.requestId !== request.requestId || chunk.sessionId !== request.sessionId) continue;
        yield chunk;
      }
    } catch (cause) {
      const error = toEngineError(cause);
      if (error.code !== 'too-long') this.set({ phase: 'error', error });
      throw error;
    } finally {
      this.active = null;
      this.set({ generating: false });
      release();
    }
  }

  async interrupt(): Promise<void> {
    if (this.active) await this.engine?.interrupt();
  }

  /** Forget the conversation inside the model. The weights stay loaded. */
  async forget(sessionId?: string): Promise<void> {
    if (sessionId && this.lastSession !== sessionId) return;
    await this.interrupt();
    this.lastSession = null;
    if (this.state.phase === 'ready' && !this.active) await this.engine?.reset().catch(() => {});
  }

  async unload(): Promise<void> {
    this.stop();
    await this.interrupt();
    await this.engine?.unload();
    this.lastSession = null;
    this.set({ phase: 'idle', fraction: null, step: null, loadMs: null });
  }

  async refreshCache(profile: ModelProfile): Promise<boolean> {
    const cached = await (await this.get()).isCached(profile).catch(() => false);
    this.set({ cached, profile: this.state.profile ?? profile });
    return cached;
  }

  async removeModel(profile: ModelProfile): Promise<void> {
    this.stop();
    await this.interrupt();
    await (await this.get()).clearCache(profile);
    this.lastSession = null;
    this.set({ phase: 'idle', cached: false, fraction: null, step: null, error: null, loadMs: null });
  }
}

let host: EngineHost | null = null;

/** The page-wide host. The real engine is the default; tests opt into the stand-in from the server. */
export function engineHost(): EngineHost {
  host ??= new EngineHost(async () => {
    if (document.documentElement.dataset.engine === 'simulated') return new (await import('./simulated')).SimulatedEngine();
    return new (await import('./webllm')).WebLLMEngine();
  });
  return host;
}
