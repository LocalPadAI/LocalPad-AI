import { runsOn, whyNot } from './compat';
import { lookAtDevice } from './probe';
import { ALL_MODELS, fitting, type ModelProfile } from './profiles';
import { EngineError, type AdapterFacts, type ChatMessage, type DeviceFacts, type LocalEngine, type ProcessorFacts, type RunTiming, type StreamChunk, type StreamRequest } from './types';
import { toEngineError } from './webllm-errors';

export type EnginePhase = 'idle' | 'checking' | 'consent' | 'fetching' | 'compiling' | 'ready' | 'stopped' | 'error' | 'unsupported';

/** One model on this device: how much of it is here, and why it can't run, if it can't. */
export type ModelStanding = { stored: number; problem: EngineError | null };
/** The last finished or stopped answer, as measured. */
export type LastRun = RunTiming & { sessionId: string; modelId: string; at: number; promptTokens: number | null; replyTokens: number | null };

export type EngineState = {
  phase: EnginePhase;
  kind: LocalEngine['kind'] | null;
  /** Which hardware a model runs on here. Null until this device has been looked at. */
  runsOn: ModelProfile['runsOn'] | null;
  profile: ModelProfile | null;
  cached: boolean | null;
  /** 0 to 1, or null while the amount of work is unknown. */
  fraction: number | null;
  step: 'weights' | 'shaders' | 'start' | null;
  error: EngineError | null;
  device: AdapterFacts | null;
  processor: ProcessorFacts | null;
  storage: { usage: number; quota: number } | null;
  generating: boolean;
  loadMs: number | null;
  /** How many threads the loaded model uses. Null where the engine doesn't say. */
  threads: number | null;
  /** Where the last start read the model from. */
  loadedFrom: 'network' | 'cache' | null;
  /** Null until this device has been looked at. */
  models: Record<ModelProfile['profile'], ModelStanding> | null;
  lastRun: LastRun | null;
};

const INITIAL: EngineState = {
  phase: 'idle', kind: null, runsOn: null, profile: null, cached: null, fraction: null, step: null, error: null, device: null, processor: null, storage: null, generating: false, loadMs: null, threads: null,
  loadedFrom: null, models: null, lastRun: null,
};
export const SERVER_STATE = INITIAL;
const UNLOADED = { fraction: null, step: null, loadMs: null, threads: null, loadedFrom: null, lastRun: null } as const;

/**
 * One model and one generation per tab. Agents share the loaded weights; the conversation held in
 * the model is cleared whenever the session changes.
 */
export class EngineHost {
  private state = INITIAL;
  private listeners = new Set<() => void>();
  private engine: LocalEngine | null = null;
  private loading: AbortController | null = null;
  private settled: Promise<void> = Promise.resolve();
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
  private unloading: Promise<void> | null = null;
  private wanted: ModelProfile | null = null;
  async files(): Promise<string[]> {
    return (await this.get()).files();
  }
  private async get(): Promise<LocalEngine> {
    this.engine ??= await this.create();
    return this.engine;
  }

  /** What this device offers, and how each model stands on it. Downloads nothing. */
  private async survey(engine: LocalEngine): Promise<DeviceFacts> {
    const [device, stored] = await Promise.all([engine.look(), Promise.all(ALL_MODELS.map((m) => engine.stored(m).catch(() => 0)))]);
    const models = Object.fromEntries(ALL_MODELS.map((m, i) => [m.profile, { stored: stored[i]!, problem: whyNot(m, device, stored[i]!) }])) as NonNullable<EngineState['models']>;
    this.set({ models, device: device.adapter, processor: device.processor ?? null, storage: device.storage, kind: engine.kind });
    return device;
  }
  /** Reads the cache and the free space again, for the figures on screen. */
  async refresh(): Promise<void> {
    if (this.loading) return;
    await this.survey(await this.get()).catch(() => {});
  }

  /** Looks at the device and the cache for one model. Downloads nothing. */
  async check(profile: ModelProfile): Promise<void> {
    if (this.loading || this.state.phase === 'checking') return;
    if (this.state.phase === 'ready' && this.state.profile?.modelId === profile.modelId) return;
    this.set({ phase: 'checking', profile, error: null, fraction: null, step: null });
    try {
      let engine = await this.get();
      const here = runsOn(await this.survey(engine));
      if (engine.runsOn && engine.runsOn !== here) { // the adapter came or went since the last look
        await engine.unload();
        this.engine = null;
        engine = await this.get();
      }
      const fits = fitting(profile, here);
      const cached = await engine.isCached(fits).catch(() => false);
      if ((this.state.phase as EnginePhase) !== 'checking' || this.state.profile !== profile) return;
      const error = this.state.models![fits.profile].problem;
      // In one step, so nobody sees a model that belongs to other hardware.
      const found = { profile: fits, runsOn: here, kind: engine.kind, cached };
      if (!error) this.set({ ...found, phase: 'consent' });
      else this.set({ ...found, phase: error.retryable ? 'error' : 'unsupported', error });
    } catch (cause) {
      this.set({ phase: 'error', error: toEngineError(cause) });
    }
  }

  /** Someone picked another model. The one in memory goes first; downloaded files stay. */
  async switchTo(profile: ModelProfile): Promise<void> {
    this.wanted = profile;
    if (this.state.profile?.modelId === profile.modelId && !this.loading) return void this.check(profile);
    this.stop();
    await this.settled;
    await this.unload();
    if (this.wanted === profile) await this.check(profile);
  }

  /** Called only from an explicit button press. */
  async start(profile: ModelProfile): Promise<void> {
    if (this.loading) return;
    const controller = new AbortController();
    this.loading = controller;
    let settle = () => {};
    this.settled = new Promise((r) => (settle = r));
    const loadedFrom = this.state.cached ? 'cache' : 'network';
    const started = performance.now();
    this.set({ phase: this.state.cached ? 'compiling' : 'fetching', profile, fraction: null, step: null, error: null, lastRun: null });
    try {
      const engine = await this.get();
      // Another tab, or the browser, may have removed the files since the last look. A download needs its own yes.
      if (this.state.cached && !(await engine.isCached(profile).catch(() => true))) return this.set({ phase: 'consent', cached: false });
      await engine.prepare(profile, {
        signal: controller.signal,
        onProgress: (p) => {
          if (controller.signal.aborted) return;
          this.set({ phase: p.phase, fraction: p.fraction, step: p.phase === 'compiling' ? p.step : null, ...(p.phase === 'compiling' ? { cached: true } : {}) });
        },
      });
      this.lastSession = null;
      this.set({ phase: 'ready', cached: true, fraction: null, step: null, loadMs: performance.now() - started, threads: engine.threads ?? null, loadedFrom });
    } catch (cause) {
      const cached = await this.engine?.isCached(profile).catch(() => false);
      if (controller.signal.aborted) this.set({ phase: 'stopped', fraction: null, step: null, cached: cached ?? null });
      else {
        const error = toEngineError(cause);
        this.set({ phase: error.retryable ? 'error' : 'unsupported', error, fraction: null, step: null, cached: cached ?? null });
      }
    } finally {
      this.loading = null;
      settle();
      void this.refresh();
    }
  }

  stop(): void {
    this.loading?.abort();
  }

  /** Counts with the model's own tokenizer. */
  async countTokens(text: string): Promise<number> {
    try {
      return await (await this.get()).countTokens(text);
    } catch (cause) {
      const error = toEngineError(cause);
      // A graphics device can be lost between two answers. WebLLM unloads itself then and tells no one.
      if (error.code !== 'too-long' && this.state.phase === 'ready') this.set({ phase: 'error', error });
      throw error;
    }
  }

  /** One generation at a time. Chunks that belong to an older request are dropped here. */
  async *generate(request: StreamRequest, wanted: () => boolean = () => true): AsyncIterable<StreamChunk> {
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
      if (!wanted()) return; // stopped or erased while it waited for its turn
      for await (const chunk of engine.stream(request)) {
        if (chunk.requestId !== request.requestId || chunk.sessionId !== request.sessionId) continue;
        if (chunk.type === 'end' && chunk.timing && this.state.profile) {
          this.set({ lastRun: { ...chunk.timing, sessionId: chunk.sessionId, modelId: this.state.profile.modelId, at: Date.now(), promptTokens: chunk.promptTokens, replyTokens: chunk.replyTokens } });
        }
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

  /** Reading takes most of the time on the processor, so there it starts while the question is being typed. */
  get readsAhead(): boolean {
    return this.state.phase === 'ready' && !this.active && Boolean(this.engine?.readAhead);
  }
  async readAhead(sessionId: string, messages: ChatMessage[]): Promise<void> {
    if (!this.readsAhead) return;
    const engine = this.engine!;
    const other = this.lastSession !== sessionId;
    this.lastSession = sessionId;
    // A guess that fails costs nothing. The question itself reports what is wrong.
    await Promise.all([other ? engine.reset() : null, engine.readAhead!(messages)]).catch(() => {});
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

  /** Two at once share one, so the slower cannot end the model that was started after the faster. */
  unload(): Promise<void> {
    return (this.unloading ??= this.unloadNow().finally(() => (this.unloading = null)));
  }
  private async unloadNow(): Promise<void> {
    this.stop();
    await this.settled;
    await this.interrupt();
    await this.engine?.unload();
    // An answer that was being written ends first, so its last word cannot arrive after this.
    await Promise.race([this.turn, new Promise((r) => setTimeout(r, 1000))]);
    this.lastSession = null;
    this.set({ phase: 'idle', ...UNLOADED });
  }

  /** Deletes one model's files. The model in memory stays unless it is that one. */
  async removeModel(profile: ModelProfile): Promise<void> {
    const chosen = this.state.profile?.modelId === profile.modelId;
    if (chosen) {
      this.stop();
      await this.settled;
      await this.unload();
    }
    const engine = await this.get();
    await engine.clearCache(profile);
    await this.refresh();
    if (chosen) this.set({ cached: false });
  }
  /** Deletes the files of every model and leaves none in memory. */
  async removeAllModels(): Promise<void> {
    await this.unload();
    for (const profile of ALL_MODELS) await this.removeModel(profile);
  }
}

let host: EngineHost | null = null;

/**
 * The page-wide host. WebLLM runs the model on the graphics chip, and wllama on the processor where the
 * browser offers no adapter. The stand-in for tests exists only in builds made with LOCALPAD_ENGINE=simulated.
 */
export function engineHost(): EngineHost {
  host ??= new EngineHost(async () => {
    if (process.env.LOCALPAD_TEST_ENGINE && document.documentElement.dataset.engine === 'simulated') return new (await import('./simulated')).SimulatedEngine();
    if (runsOn(await lookAtDevice()) === 'processor') return new (await import('./wllama')).WllamaEngine();
    return new (await import('./webllm')).WebLLMEngine();
  });
  return host;
}
