import { createHash } from 'node:crypto';
import { readFileSync, statSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { WORKER_CSP } from '@/lib/csp';
import { LEAST_MEMORY_GB, runsOn, whyNot } from '@/lib/engine/compat';
import { EngineHost, SERVER_STATE, type EngineState } from '@/lib/engine/host';
import { inspect } from '@/lib/engine/inspect';
import { buildHere, lookAtProcessor } from '@/lib/engine/processor';
import { toProcessorError } from '@/lib/engine/processor-errors';
import lock from '@/lib/engine/processor-lock.json';
import parts from '@/lib/engine/processor-parts.json';
import { ALL_MODELS, fitting, MODELS, PROCESSOR_MODEL, PROFILES, resolveProfile, type ModelProfile } from '@/lib/engine/profiles';
import { EngineError, type DeviceFacts, type LocalEngine, type ProcessorFacts } from '@/lib/engine/types';
import { readTimings } from '@/lib/engine/wllama';

const cpu = (over: Partial<ProcessorFacts> = {}): ProcessorFacts => ({ simd: true, cores: 8, memoryGB: 8, diedLoading: false, ...over });
const adapter = {
  vendor: 'acme', architecture: '', device: '', description: '', features: ['shader-f16'],
  limits: { maxBufferSize: 2 ** 30, maxStorageBufferBindingSize: 2 ** 30, maxComputeWorkgroupStorageSize: 32768, maxStorageBuffersPerShaderStage: 10, maxComputeInvocationsPerWorkgroup: 256 },
};
const device = (over: Partial<DeviceFacts> = {}): DeviceFacts => ({ secure: true, webgpu: true, adapter: null, storage: { usage: 0, quota: 50e9 }, processor: cpu(), ...over });
const A = PROFILES['compact-v1'];

describe('which hardware runs the model', () => {
  it('uses the processor only when there is no graphics adapter', () => {
    expect(runsOn(device({ adapter }))).toBe('graphics');
    expect(runsOn(device())).toBe('processor');
    expect(runsOn(device({ webgpu: false }))).toBe('processor');
  });
  it('keeps an adapter that is too small for a model on graphics, as before', () => {
    const weak = device({ adapter: { ...adapter, limits: { ...adapter.limits, maxComputeWorkgroupStorageSize: 16384 } } });
    expect(runsOn(weak)).toBe('graphics');
    expect(whyNot(A, weak, 0)?.code).toBe('limits');
  });
  it('says that the page is not secure before anything else', () => {
    expect(runsOn(device({ secure: false }))).toBe('graphics');
    expect(whyNot(PROCESSOR_MODEL, device({ secure: false }), 0)?.code).toBe('insecure');
  });
  it('gives the processor its one model, whatever was suggested or chosen', () => {
    expect(resolveProfile('compact-v1', null, 'processor')).toMatchObject({ profile: PROCESSOR_MODEL, because: 'processor' });
    expect(resolveProfile('balanced-v1', 'balanced-v1', 'processor').profile).toBe(PROCESSOR_MODEL);
    expect(resolveProfile('compact-v1', 'balanced-v1', 'graphics').profile).toBe(PROFILES['balanced-v1']);
    expect(resolveProfile('compact-v1', null, null).profile).toBe(A);
    expect(fitting(PROCESSOR_MODEL, 'graphics')).toBe(A);
    expect(fitting(PROFILES['balanced-v1'], 'graphics')).toBe(PROFILES['balanced-v1']);
  });
  it('never offers the processor’s model beside the ones for graphics', () => {
    expect(MODELS.every((m) => m.runsOn === 'graphics')).toBe(true);
    expect(ALL_MODELS).toHaveLength(MODELS.length + 1);
  });
});

describe('what the processor needs', () => {
  it('refuses a browser without SIMD, and a device that reports too little memory', () => {
    expect(whyNot(PROCESSOR_MODEL, device(), 0)).toBeNull();
    expect(whyNot(PROCESSOR_MODEL, device({ processor: cpu({ simd: false }) }), 0)).toMatchObject({ code: 'no-simd', retryable: false });
    expect(whyNot(PROCESSOR_MODEL, device({ processor: cpu({ memoryGB: 2 }) }), 0)).toMatchObject({ code: 'low-memory', retryable: false });
    expect(whyNot(PROCESSOR_MODEL, device({ processor: cpu({ memoryGB: LEAST_MEMORY_GB }) }), 0)).toBeNull();
  });
  it('does not guess where the browser hides the memory', () => {
    expect(whyNot(PROCESSOR_MODEL, device({ processor: cpu({ memoryGB: null }) }), 0)).toBeNull();
  });
  it('counts what is already here against the free space', () => {
    const tight = device({ storage: { usage: 0, quota: 200e6 } });
    expect(whyNot(PROCESSOR_MODEL, tight, 0)).toMatchObject({ code: 'storage', retryable: true });
    expect(whyNot(PROCESSOR_MODEL, tight, 300e6)).toBeNull();
  });
});

describe('the files', () => {
  const sri = (file: string) => `sha256-${createHash('sha256').update(readFileSync(file)).digest('base64')}`;
  it('serves exactly the compiled code of the installed wllama', () => {
    const from = { main: 'node_modules/@wllama/wllama/esm/wasm/wllama.wasm', compat: 'node_modules/@wllama/wllama-compat/wasm/wllama.wasm' };
    for (const build of ['main', 'compat'] as const) {
      const pinned = lock.runtime[build];
      expect(sri(`public/models/${pinned.file}`)).toBe(pinned.integrity);
      expect(sri(from[build])).toBe(pinned.integrity);
      expect(statSync(`public/models/${pinned.file}`).size).toBe(pinned.bytes);
    }
    expect(JSON.parse(readFileSync('node_modules/@wllama/wllama/package.json', 'utf8')).version).toBe(lock.wllama);
  });
  it('pins one commit, and a checksum for every part', () => {
    expect(PROCESSOR_MODEL.base).toContain(lock.commit);
    expect(lock.commit).toMatch(/^[0-9a-f]{40}$/);
    expect(lock.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(parts).toHaveLength(Math.ceil(lock.bytes / lock.partBytes));
    expect(new Set(parts).size).toBe(parts.length);
    for (const p of parts) expect(p).toMatch(/^sha256-[A-Za-z0-9+/]{43}=$/);
  });
  it('states the whole download: the model and the compiled code', () => {
    expect(PROCESSOR_MODEL.bytes.total).toBe(lock.bytes + lock.runtime.main.bytes);
  });
  it('lets the worker start wllama’s own worker, and contact no one new', () => {
    expect(WORKER_CSP).toContain('worker-src blob:');
    expect(WORKER_CSP).toContain("connect-src 'self' blob: https://huggingface.co https://*.hf.co");
    expect(WORKER_CSP).not.toContain('jsdelivr');
  });
});

describe('the choice between the two builds', () => {
  afterEach(() => vi.unstubAllGlobals());
  const browser = (agent: string, stackSwitching: boolean, supports: (bytes: Uint8Array) => boolean = () => true) => {
    const asked: string[] = [];
    vi.stubGlobal('window', {});
    vi.stubGlobal('navigator', { userAgent: agent, hardwareConcurrency: 4 });
    vi.stubGlobal('WebAssembly', { ...(stackSwitching ? { Suspending: class {} } : {}), validate: (b: Uint8Array) => { asked.push([...b].join(',')); return supports(b); } });
    return asked;
  };
  const relaxed = (b: Uint8Array) => b.join(',').includes('253,128,2,11');

  it('gives current browsers the main build, and older ones the other', () => {
    browser('Chrome/153.0', true); expect(buildHere()).toBe('main');
    browser('Mozilla/5.0 Firefox/150.0', false); expect(buildHere()).toBe('main');
    browser('Version/26.6 Safari/605.1.15', true); expect(buildHere()).toBe('main');
    browser('Version/18.0 Safari/605.1.15', false); expect(buildHere()).toBe('compat');
    browser('Chrome/153.0', true, (b) => !relaxed(b)); expect(buildHere()).toBe('compat');
    browser('Mozilla/5.0 Firefox/150.0', false, (b) => !relaxed(b)); expect(buildHere()).toBe('compat');
  });
  it('asks the browser the same questions as the installed wllama', () => {
    const utils = readFileSync('node_modules/@wllama/wllama/src/utils.ts', 'utf8');
    const theirs = [...utils.matchAll(/new Uint8Array\(\[([\d,\s]+)\]\)/g)].map((m) => m[1]!.replace(/\s+/g, '').replace(/,$/, ''));
    const asked = browser('Chrome/153.0', true);
    buildHere();
    vi.stubGlobal('sessionStorage', { getItem: () => null });
    expect(lookAtProcessor()).toEqual({ simd: true, cores: 4, memoryGB: null, diedLoading: false });
    expect(new Set(asked).size).toBe(3);
    for (const bytes of asked) expect(theirs).toContain(bytes);
    const rule = readFileSync('node_modules/@wllama/wllama/src/wllama.ts', 'utf8');
    expect(rule).toContain('if (isFirefox() ? !isSupportRelaxedSIMD() : needCompat())');
    expect(utils).toContain('needCompat = () => !isSupportJSPI() || !isSupportRelaxedSIMD()');
  });
});

describe('errors', () => {
  it('turns what the runtime throws into something a person can act on', () => {
    const code = (e: unknown) => toProcessorError(e).code;
    expect(code(new RangeError('WebAssembly.Memory(): could not allocate memory'))).toBe('memory');
    expect(code(new Error('Failed to load model'))).toBe('memory');
    expect(code(new DOMException('Quota exceeded.', 'QuotaExceededError'))).toBe('storage');
    expect(code(new TypeError('Failed to fetch'))).toBe('network');
    expect(code(new Error('the request exceeds the available context size, try increasing it'))).toBe('too-long');
    expect(code(new Error('WebAssembly runtime does not support SIMD'))).toBe('no-simd');
    expect(code(new WebAssembly.RuntimeError('unreachable'))).toBe('device-lost');
    expect(code(new Error('?'))).toBe('unknown');
  });
  it('keeps an error that already has words, and blames no graphics chip', () => {
    const own = new EngineError('integrity', 'x');
    expect(toProcessorError(own)).toBe(own);
    for (const e of ['out of memory', 'unreachable', 'Failed to fetch', 'x']) expect(toProcessorError(new Error(e)).message).not.toMatch(/graphics/i);
  });
});

describe('the figures', () => {
  const state = (over: Partial<EngineState>): EngineState => ({ ...SERVER_STATE, kind: 'wllama', runsOn: 'processor', phase: 'ready', profile: PROCESSOR_MODEL, processor: cpu({ memoryGB: null }), ...over });
  it('reads llama.cpp’s own times, and leaves out what was not timed', () => {
    expect(readTimings({ cache_n: 0, prompt_n: 222, prompt_ms: 14_400, prompt_per_second: 15.4, predicted_n: 11, predicted_per_second: 6.1 }))
      .toEqual({ firstTokenSeconds: 14.4, promptPerSecond: 15.4, replyPerSecond: 6.1, contextTokens: 233 });
    expect(readTimings({ cache_n: 0, prompt_n: 222, prompt_ms: 14_400, prompt_per_second: 15.4, predicted_n: 1, predicted_per_second: 1e6 }).replyPerSecond).toBeNull();
  });
  it('says that the processor ran it, and names wllama', () => {
    const now = inspect(state({}));
    expect(now).toMatchObject({ hardware: 'Processor', runtime: 'wllama' });
    expect(now.graphics.find((r) => r.id === 'cpu')?.value).toBe('Your processor');
    expect(now.graphics.find((r) => r.id === 'ram')?.value).toBeNull();
    expect(JSON.stringify(now)).not.toContain('WebLLM');
  });
});

describe('the host', () => {
  class Fake implements LocalEngine {
    kind: LocalEngine['kind']; unloaded = 0; removed: string[] = [];
    constructor(readonly runsOn: ModelProfile['runsOn'], private readonly facts: () => DeviceFacts) { this.kind = runsOn === 'processor' ? 'wllama' : 'webllm'; }
    async look() { return this.facts(); }
    async stored() { return 0; }
    async isCached() { return false; }
    async prepare() {}
    async countTokens() { return 1; }
    async *stream() {}
    async interrupt() {}
    async reset() {}
    async unload() { this.unloaded++; }
    async clearCache(p: ModelProfile) { this.removed.push(p.modelId); }
    async files() { return []; }
  }
  const make = (start: DeviceFacts) => {
    let facts = start;
    const made: Fake[] = [];
    const host = new EngineHost(async () => { const e = new Fake(runsOn(facts), () => facts); made.push(e); return e; });
    return { host, made, set: (next: DeviceFacts) => { facts = next; } };
  };
  it('changes to the processor’s model in one step', async () => {
    const { host } = make(device());
    const seen: string[] = [];
    host.subscribe(() => { const s = host.getState(); seen.push(`${s.runsOn} ${s.profile?.runsOn}`); });
    await host.check(A);
    expect(host.getState()).toMatchObject({ phase: 'consent', runsOn: 'processor', kind: 'wllama', profile: { modelId: PROCESSOR_MODEL.modelId } });
    expect(new Set(seen)).toEqual(new Set(['null graphics', 'processor processor']));
  });
  it('takes the other engine when the adapter comes back', async () => {
    const { host, made, set } = make(device());
    await host.check(A);
    set(device({ adapter }));
    await host.check(PROCESSOR_MODEL);
    expect(made.map((e) => e.kind)).toEqual(['wllama', 'webllm']);
    expect(made[0]!.unloaded).toBe(1);
    expect(host.getState()).toMatchObject({ phase: 'consent', runsOn: 'graphics', kind: 'webllm', profile: { modelId: A.modelId } });
  });
  it('keeps WebLLM and today’s model where there is an adapter', async () => {
    const { host, made } = make(device({ adapter }));
    await host.check(A);
    expect(made.map((e) => e.kind)).toEqual(['webllm']);
    expect(host.getState()).toMatchObject({ phase: 'consent', runsOn: 'graphics', profile: { modelId: A.modelId } });
  });
  it('says why when neither can run', async () => {
    const { host } = make(device({ processor: cpu({ simd: false }) }));
    await host.check(A);
    expect(host.getState()).toMatchObject({ phase: 'unsupported', error: { code: 'no-simd' } });
  });
  it('erases the processor’s files together with the others', async () => {
    const { host, made } = make(device());
    await host.check(A);
    await host.removeAllModels();
    expect(made[0]!.removed).toEqual(ALL_MODELS.map((m) => m.modelId));
  });
});
