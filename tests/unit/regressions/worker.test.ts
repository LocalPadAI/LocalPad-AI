import { beforeEach, describe, expect, it, vi } from 'vitest';
import { EngineHost } from '@/lib/engine/host';
import { DEFAULT_PROFILE as A } from '@/lib/engine/profiles';
import { ChatSession } from '@/lib/chat/session';
import { WebLLMEngine } from '@/lib/engine/webllm';
import { LYRA } from '@/fixtures';
import { agentFromFixture } from '@/lib/agent';

/** The real WebLLM client and WebLLMEngine, over a worker that answers everything except what is in `silent`. */
let silent = new Set<string>();
class FakeWorker extends EventTarget {
  onmessage: ((e: MessageEvent) => void) | null = null;
  dead = false;
  postMessage({ kind, uuid, content }: { kind: string; uuid: string; content: { text?: string } }) {
    if (silent.has(kind) || /^set/.test(kind)) return;
    const result = kind === 'tokenize' ? [...(content.text ?? '')].slice(0, 9).map(() => 1) : null;
    setTimeout(() => { if (!this.dead) this.onmessage?.(new MessageEvent('message', { data: { kind: 'return', uuid, content: result } })); }, 1);
  }
  terminate() { this.dead = true; }
}
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
beforeEach(() => {
  silent = new Set();
  vi.stubGlobal('Worker', FakeWorker);
  vi.stubGlobal('location', new URL('https://localpad.test/'));
  vi.stubGlobal('navigator', { storage: undefined });
  vi.stubGlobal('isSecureContext', true);
});
const lyra = agentFromFixture(LYRA);

describe('unloading while the worker owes an answer', () => {
  for (const kind of ['tokenize', 'resetChat']) {
    it(`does not leave the chat busy when ${kind} never returns`, async () => {
      const host = new EngineHost(async () => new WebLLMEngine());
      await host.start(A);
      expect(host.getState().phase).toBe('ready');
      silent = new Set([kind]);
      const s = new ChatSession(lyra, host);
      void s.ask('How much does the dev hold?');
      await wait(20);
      await host.unload();
      await wait(20);
      expect({ busy: s.getState().busy, generating: host.getState().generating }).toEqual({ busy: false, generating: false });
    });
  }
});

describe('a start from the cache', () => {
  it('never says that the model is downloading', async () => {
    const report = (text: string, progress: number) => new MessageEvent('message', { data: { kind: 'initProgressCallback', uuid: '', content: { text, progress, timeElapsed: 0 } } });
    vi.stubGlobal('Worker', class extends FakeWorker {
      override postMessage(m: { kind: string; uuid: string; content: { text?: string } }) {
        // fetchTensorCacheInternal sends the first of these whether or not every file is stored.
        if (m.kind === 'reload') { this.onmessage?.(report('Start to fetch params', 0)); this.onmessage?.(report('Loading model from cache[1/9]: ', 0.2)); }
        super.postMessage(m);
      }
    });
    const engine = new WebLLMEngine();
    engine.look = async () => ({ secure: true, webgpu: true, storage: null, adapter: { vendor: '', architecture: '', device: '', description: '', features: [], limits: { maxBufferSize: 2 ** 30, maxStorageBufferBindingSize: 2 ** 30, maxComputeWorkgroupStorageSize: 32768, maxStorageBuffersPerShaderStage: 10, maxComputeInvocationsPerWorkgroup: 1024 } } }) as never;
    engine.isCached = async () => true;
    const host = new EngineHost(async () => engine);
    await host.check(A);
    expect(host.getState()).toMatchObject({ phase: 'consent', cached: true });
    const phases: string[] = [];
    host.subscribe(() => { const { phase } = host.getState(); if (phases.at(-1) !== phase) phases.push(phase); });
    await host.start(A);
    expect(host.getState().error).toBeNull();
    expect(phases).toEqual(['compiling', 'ready']);
  });
});
