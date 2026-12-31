import { readFileSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { architectureOf, parameters, rememberedPerToken } from '@/lib/engine/architecture';
import { RUNTIME_NEEDS, usableBinding, whyNot } from '@/lib/engine/compat';
import { SERVER_STATE, type EngineState } from '@/lib/engine/host';
import { inspect, seconds, speed } from '@/lib/engine/inspect';
import { DEFAULT_PROFILE, MODELS, PROFILES, resolveProfile } from '@/lib/engine/profiles';
import type { AdapterFacts, DeviceFacts } from '@/lib/engine/types';
import { readTiming } from '@/lib/engine/webllm';

const GiB = 2 ** 30;
const MiB = 2 ** 20;
const adapter = (limits: Partial<AdapterFacts['limits']> = {}, features = ['shader-f16']): AdapterFacts => ({
  vendor: 'acme', architecture: '', device: '', description: '', features,
  limits: { maxBufferSize: GiB, maxStorageBufferBindingSize: GiB, maxComputeWorkgroupStorageSize: 32768, maxStorageBuffersPerShaderStage: 10, maxComputeInvocationsPerWorkgroup: 256, ...limits },
});
const device = (over: Partial<DeviceFacts> = {}): DeviceFacts => ({ secure: true, webgpu: true, adapter: adapter(), storage: { usage: 0, quota: 50e9 }, ...over });
const { 'compact-v1': compact, 'compact-f16-v1': f16, 'balanced-v1': balanced } = PROFILES;

describe('what WebLLM needs', () => {
  it('matches the numbers in the installed WebLLM', () => {
    const source = readFileSync('node_modules/@mlc-ai/web-llm/lib/index.js', 'utf8');
    const at = source.indexOf('function detectGPUDevice()');
    const text = source.slice(at, at + 9000).replace(/\s+/g, ' ');
    expect(text).toMatch(/requiredMaxBufferSize = 1 << 30/);
    expect(text).toMatch(/requiredMaxStorageBufferBindingSize = 1 << 30/);
    expect(text).toMatch(/1 << 28/);
    expect(text).toMatch(/1 << 27/);
    expect(text).toMatch(/requiredMaxComputeWorkgroupStorageSize = 32 << 10/);
    expect(text).toMatch(/requiredMaxStorageBuffersPerShaderStage = 10/);
    expect(RUNTIME_NEEDS).toMatchObject({ bufferWanted: 1 << 30, bindingWanted: 1 << 30, bufferLeast: 1 << 28, bindingLeast: 1 << 27, workgroupStorage: 32 << 10, storageBuffers: 10 });
  });
});

describe('whyNot', () => {
  it('passes every model on a capable device', () => {
    for (const m of MODELS) expect(whyNot(m, device(), 0)).toBeNull();
  });
  it('names the first thing that is missing', () => {
    expect(whyNot(compact, device({ secure: false }), 0)?.code).toBe('insecure');
    expect(whyNot(compact, device({ webgpu: false, adapter: null }), 0)?.code).toBe('no-webgpu');
    expect(whyNot(compact, device({ adapter: null }), 0)?.code).toBe('no-adapter');
  });
  it('asks for 16-bit shaders only where the compiled code uses them', () => {
    const plain = device({ adapter: adapter({}, []) });
    expect(whyNot(compact, plain, 0)).toBeNull();
    expect(whyNot(f16, plain, 0)?.code).toBe('no-f16');
    expect(whyNot(balanced, plain, 0)?.code).toBe('no-f16');
  });
  it('compares the largest part of a model with what WebLLM can use', () => {
    // Just under 1 GB makes WebLLM fall back to 128 MB, which holds one model and not the other.
    const small = device({ adapter: adapter({ maxStorageBufferBindingSize: GiB - 4 }) });
    expect(usableBinding(small.adapter!)).toBe(128 * MiB);
    expect(whyNot(f16, small, 0)).toBeNull();
    expect(whyNot(balanced, small, 0)?.message).toBe('One part of this model takes 156 MB. On this adapter WebLLM can use 134 MB at a time.');
    expect(whyNot(compact, device({ adapter: adapter({ maxBufferSize: 200 * MiB }) }), 0)?.message).toContain('cannot hold buffers');
  });
  it('reports the two limits WebLLM has no fallback for', () => {
    expect(whyNot(compact, device({ adapter: adapter({ maxComputeWorkgroupStorageSize: 16384 }) }), 0)?.message).toContain('offers 16 KB');
    expect(whyNot(compact, device({ adapter: adapter({ maxStorageBuffersPerShaderStage: 8 }) }), 0)?.message).toContain('allows 8');
  });
  it('counts only the bytes that are still missing', () => {
    const tight = device({ storage: { usage: 1e9, quota: 1.1e9 } });
    const error = whyNot(compact, tight, 0);
    expect(error).toMatchObject({ code: 'storage', retryable: true });
    expect(error?.message).toContain('353 MB still has to be downloaded');
    expect(error?.message).toContain('100 MB free');
    expect(whyNot(compact, tight, 300e6)).toBeNull();
    expect(whyNot(compact, tight, compact.bytes.total)).toBeNull();
    expect(whyNot(compact, device({ storage: null }), 0)).toBeNull();
  });
});

describe('the pinned models', () => {
  it.each(MODELS)('$modelId is pinned to a commit and adds up', (m) => {
    expect(m.commit).toMatch(/^[0-9a-f]{40}$/);
    expect(m.base).toBe(`https://huggingface.co/mlc-ai/${m.modelId}/resolve/${m.commit}/`);
    expect(m.bytes.weights + m.bytes.tokenizer + m.bytes.wasm + m.bytes.metadata).toBe(m.bytes.total);
  });
  it.each(MODELS)('serves the compiled code of $modelId unchanged', (m) => {
    const path = `public/models/${m.wasm}`;
    const file = readFileSync(path);
    expect(statSync(path).size).toBe(m.bytes.wasm);
    expect(`sha256-${createHash('sha256').update(file).digest('base64')}`).toBe(m.integrity.model_lib);
    expect(file.includes('enable f16;')).toBe(m.requiresF16);
    expect(readFileSync('public/models/NOTICE.txt', 'utf8')).toContain(m.wasm);
  });
  it('lets a choice win, and never passes an untested suggestion off as tested', () => {
    expect(resolveProfile('compact-v1')).toMatchObject({ profile: compact, because: 'suggested' });
    expect(resolveProfile('balanced-v1')).toMatchObject({ profile: DEFAULT_PROFILE, suggested: balanced, because: 'untested' });
    expect(resolveProfile('balanced-v1', 'balanced-v1')).toMatchObject({ profile: balanced, because: 'chosen' });
    expect(resolveProfile('compact-v1', 'compact-f16-v1')).toMatchObject({ profile: f16, suggested: compact, because: 'chosen' });
  });
  it('counts the parameters that the names of the models round', () => {
    expect(parameters(architectureOf(compact))).toBe(596_049_920);
    expect(parameters(architectureOf(balanced))).toBe(1_720_574_976);
    expect(rememberedPerToken(architectureOf(compact))).toBe(28 * 8 * 128 * 2);
    // Four bits for each parameter come close to the size of the weights, so the count and the download agree.
    const ratio = compact.bytes.weights / (parameters(architectureOf(compact)) / 2);
    expect(ratio).toBeGreaterThan(1);
    expect(ratio).toBeLessThan(1.2);
  });
});

const state = (over: Partial<EngineState>): EngineState => ({ ...SERVER_STATE, kind: 'webllm', phase: 'ready', profile: compact, ...over });
const find = (list: { id: string }[], id: string) => list.find((r) => r.id === id);
const usage = { prompt_tokens: 210, completion_tokens: 31, total_tokens: 241, extra: { e2e_latency_s: 9, prefill_tokens_per_s: 105, decode_tokens_per_s: 4.4321, time_to_first_token_s: 2, time_per_output_token_s: 0.2 } };

describe('the inspector', () => {
  it('reads WebLLM’s own figures, and leaves out what was not timed', () => {
    expect(readTiming(usage)).toEqual({ firstTokenSeconds: 2, promptPerSecond: 105, replyPerSecond: 4.4321, contextTokens: 241 });
    expect(readTiming({ ...usage, extra: { ...usage.extra, decode_tokens_per_s: 0 } })).toMatchObject({ replyPerSecond: null, contextTokens: 241 });
  });
  it('shows measured figures of the last answer', () => {
    const now = inspect(state({ lastRun: { ...readTiming(usage), sessionId: 's', modelId: compact.modelId, at: 1, promptTokens: 210, replyTokens: 31 } }));
    expect(now.summary).toBe('First token in 2.00 s, then 4.43 tokens/s');
    expect(find(now.answer, 'prompt')).toMatchObject({ value: '105 tokens/s' });
    expect(inspect(state({ lastRun: { ...readTiming(usage), sessionId: 's', modelId: compact.modelId, at: 1, promptTokens: 210, replyTokens: 31 } }), 'another').context).toBeNull();
    expect(now.context).toEqual({ used: 241, window: 4096, prompt: 210, reply: 31 });
    expect(find(now.answer, 'context')).toMatchObject({ value: '241 of 4,096 tokens' });
  });
  it('gives a reason for every blank', () => {
    for (const s of [state({}), state({ phase: 'idle', profile: null }), state({ generating: true }), state({ device: adapter({}, []) }), state({ kind: 'simulated' })]) {
      const now = inspect(s);
      for (const r of [...now.answer, ...now.model, ...now.graphics]) if (r.value === null) expect(r).toMatchObject({ why: expect.stringMatching(/\.$/) });
    }
    expect(find(inspect(state({})).answer, 'first')).toMatchObject({ value: null, why: 'Ask something first.' });
    expect(find(inspect(state({ device: adapter() })).graphics, 'architecture')).toMatchObject({ value: null, why: 'Left blank by this browser.' });
  });
  it('never shows a speed for the simulated engine, even if one was recorded', () => {
    const now = inspect(state({ kind: 'simulated', lastRun: { ...readTiming(usage), sessionId: 's', modelId: compact.modelId, at: 1, promptTokens: 1, replyTokens: 1 }, loadMs: 900, device: adapter() }));
    expect(now.context).toBeNull();
    expect(now.answer.every((r) => r.value === null)).toBe(true);
    expect(now.graphics).toHaveLength(1);
    expect(now.summary).toBe('Simulated engine, nothing to measure');
  });
  it('never states how much graphics memory a device has', () => {
    expect(find(inspect(state({ device: adapter() })).graphics, 'memory')).toMatchObject({ value: null, why: expect.stringContaining('Browsers don’t reveal it') });
  });
  it('keeps the decimals that matter on slow devices', () => {
    expect([speed(0.124), speed(45.67), speed(1234.5)]).toEqual(['0.12 tokens/s', '45.7 tokens/s', '1,235 tokens/s']);
    expect([seconds(0.043), seconds(3.456), seconds(741)]).toEqual(['43 ms', '3.46 s', '741 s']);
  });
});
