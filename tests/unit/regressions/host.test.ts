import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EngineHost } from '@/lib/engine/host';
import { PROFILES } from '@/lib/engine/profiles';
import { ChatSession, type AgentMessage } from '@/lib/chat/session';
import { EngineError, type DeviceFacts, type LocalEngine, type StreamChunk, type StreamRequest } from '@/lib/engine/types';
import { LYRA } from '@/fixtures';
import { agentFromFixture } from '@/lib/agent';

const lyra = agentFromFixture(LYRA);
const { 'compact-v1': A, 'compact-f16-v1': B, 'balanced-v1': C } = PROFILES;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const good: DeviceFacts = { secure: true, webgpu: true, storage: null, adapter: { vendor: '', architecture: '', device: '', description: '', features: ['shader-f16'], limits: { maxBufferSize: 2 ** 30, maxStorageBufferBindingSize: 2 ** 30, maxComputeWorkgroupStorageSize: 32768, maxStorageBuffersPerShaderStage: 10, maxComputeInvocationsPerWorkgroup: 1024 } } };

/** Behaves like WebLLMEngine at the points that matter here. */
class Fake implements LocalEngine {
  readonly kind = 'webllm' as const;
  cached = new Set<string>();
  loaded = false; stop = false; produced = 0; resetMs = 0; unloadMs = 0; tokens = 60; device = good; clearMs = 0; endMs = 0;
  downloads: string[] = [];
  countError: unknown = null;
  async look() { await wait(5); return this.device; }
  async stored(p: { modelId: string; bytes: { total: number } }) { return this.cached.has(p.modelId) ? p.bytes.total : 0; }
  async isCached(p: { modelId: string }) { return this.cached.has(p.modelId); }
  async prepare(p: typeof A) { if (!this.cached.has(p.modelId)) { this.downloads.push(p.modelId); this.cached.add(p.modelId); } this.loaded = true; }
  async countTokens(t: string) { if (this.countError) throw this.countError; return t.length / 4; }
  async *stream({ sessionId, requestId }: StreamRequest): AsyncIterable<StreamChunk> {
    this.stop = false; // the same first line as WebLLMEngine.stream
    for (let i = 0; i < this.tokens; i++) { await wait(1); if (this.stop) { await wait(this.endMs); break; } this.produced++; yield { sessionId, requestId, type: 'text', text: `w${i} ` }; }
    yield { sessionId, requestId, type: 'end', reason: this.stop ? 'interrupted' : 'stop', promptTokens: 1, replyTokens: 1, timing: null };
  }
  async interrupt() { this.stop = true; }
  async reset() { await wait(this.resetMs); }
  /** WebLLMEngine.unload gives a lost worker two seconds; the first caller holds the engine, a second finds none. */
  async unload() { const had = this.loaded; this.loaded = false; if (had) await wait(this.unloadMs); }
  async clearCache(p: { modelId: string }) { await wait(this.clearMs); this.cached.delete(p.modelId); }
  async files() { return []; }
}
const make = async (over: Partial<Fake> = {}, start = true) => {
  const engine = Object.assign(new Fake(), over);
  const host = new EngineHost(async () => engine);
  await host.check(A);
  if (start) await host.start(A);
  return { engine, host };
};

describe('stop', () => {
  it('stops an answer that is stopped while the model is still being cleared', async () => {
    const { engine, host } = await make({ resetMs: 30 });
    const s = new ChatSession(lyra, host);
    const done = s.ask('How much does the dev hold?');
    await wait(10);
    s.stop();
    await done;
    expect(engine.produced).toBeLessThan(3);
  });
  it('does not run a question that was stopped while another agent’s answer was ending', async () => {
    const { engine, host } = await make({ tokens: 40, endMs: 30 }); // the word being computed is finished first
    const one = new ChatSession(lyra, host);
    const two = new ChatSession(lyra, host);
    const a = one.ask('How much does the dev hold?');
    await wait(10);
    const b = two.ask('How much does the dev hold?');
    await wait(5);
    two.stop();
    await a; const before = engine.produced;
    await b;
    expect(engine.produced - before).toBeLessThan(3);
  });
});

describe('model switching', () => {
  it('ends on the model that was picked last', async () => {
    const { engine, host } = await make({ unloadMs: 60 });
    const first = host.switchTo(B); // two presses of the arrow key in the radio group
    await wait(5);
    const second = host.switchTo(C);
    await Promise.all([first, second]);
    await wait(30);
    expect(host.getState().profile?.modelId).toBe(C.modelId);
    void engine;
  });
});

describe('unload', () => {
  it('does not end a model that was started after another tab of the settings asked to unload', async () => {
    const { host } = await make({ unloadMs: 60 });
    const first = host.switchTo(B);
    await wait(5);
    await host.switchTo(C);
    await host.start(C);
    await first;
    await wait(80);
    expect(host.getState()).toMatchObject({ phase: 'ready', profile: { modelId: C.modelId } });
  });
});

describe('cache status', () => {
  it('asks again before downloading a model that it said was here', async () => {
    const { engine, host } = await make({ cached: new Set([A.modelId]) }, false);
    expect(host.getState()).toMatchObject({ phase: 'consent', cached: true }); // "None, already on this device"
    engine.cached.clear(); // removed in another tab, or evicted
    await host.start(A); // "Start with cached model"
    expect(engine.downloads).toEqual([]);
  });
  it('still says why a device can’t run a model after its files were removed', async () => {
    const { engine, host } = await make({ cached: new Set([A.modelId]), clearMs: 1, device: { ...good, adapter: null } }, false);
    expect(host.getState()).toMatchObject({ phase: 'unsupported', error: { code: 'no-adapter' } });
    // DeviceSettings mounts useModelCheck, which looks again as soon as the phase is idle.
    host.subscribe(() => { if (host.getState().phase === 'idle') void host.check(A); });
    await host.removeModel(A);
    await wait(40);
    void engine;
    expect(host.getState().phase).toBe('unsupported');
    expect(host.getState().error?.code).toBe('no-adapter');
  });
});

describe('a graphics device lost between two answers', () => {
  it('offers to start the model again', async () => {
    const { engine, host } = await make();
    // What the worker posts back: WebLLM unloaded itself, and getTokenizer throws. See index.js 476, 18428, 19181 and 19437.
    engine.countError = 'ModelNotLoadedError: Model not loaded before trying to complete tokenize. Please ensure you have called MLCEngine.reload(model) to load the model before initiating APIs, or initialize your engine using CreateMLCEngine() with a valid model configuration.';
    const s = new ChatSession(lyra, host);
    await s.ask('How much does the dev hold?');
    const answer = s.getState().messages.at(-1) as AgentMessage;
    expect({ phase: host.getState().phase, code: answer.error?.code }).toEqual({ phase: 'error', code: 'device-lost' });
  });
});
void EngineError; void vi; void afterEach; void beforeEach;
