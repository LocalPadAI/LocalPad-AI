import { createHash } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// A model of 25 bytes in parts of 10, so every path of the real download can be walked in no time.
const BODY = Uint8Array.from({ length: 25 }, (_, i) => i * 7);
const CODE = Uint8Array.from([0, 97, 115, 109]);
const hash = (b: Uint8Array) => `sha256-${createHash('sha256').update(b).digest('base64')}`;
vi.mock('@/lib/engine/processor-lock.json', () => ({ default: { partBytes: 10 } }));
vi.mock('@/lib/engine/processor-parts.json', async () => {
  const { createHash: h } = await import('node:crypto');
  const body = Uint8Array.from({ length: 25 }, (_, i) => i * 7);
  return { default: [0, 10, 20].map((at) => `sha256-${h('sha256').update(body.subarray(at, at + 10)).digest('base64')}`) };
});
import { processorCached, processorStored, PROCESSOR_STORE, removeProcessorFiles } from '@/lib/engine/processor-cache';
import { compiledCode, downloadParts, modelFile } from '@/lib/engine/processor-download';
import type { ProcessorModel } from '@/lib/engine/profiles';

const model = { base: 'https://huggingface.co/x/resolve/abc/', file: 'm.gguf', wasm: 'w.wasm', wasmIntegrity: hash(CODE), bytes: { weights: 25, wasm: 4, tokenizer: 0, metadata: 0, total: 29 } } as ProcessorModel;

class Store {
  map = new Map<string, Uint8Array<ArrayBuffer>>();
  async keys() { return [...this.map.keys()].map((url) => ({ url })); }
  async match(url: string) { const b = this.map.get(url); return b && new Response(b); }
  async put(url: string, r: Response) { this.map.set(url, new Uint8Array(await r.arrayBuffer())); }
  async delete(r: { url: string }) { return this.map.delete(r.url); }
}
let stores: Map<string, Store>;
let asked: (string | null)[];
/** Sends `body` from the asked place on, in pieces of 4 bytes, and may end early. */
let serve: { body: Uint8Array; ranges: boolean; endAt: number; status: number };

beforeEach(() => {
  stores = new Map();
  asked = [];
  serve = { body: BODY, ranges: true, endAt: Infinity, status: 206 };
  vi.stubGlobal('location', { origin: 'https://site.test' });
  vi.stubGlobal('caches', {
    keys: async () => [...stores.keys()],
    has: async (n: string) => stores.has(n), delete: async (n: string) => stores.delete(n),
    open: async (n: string) => { if (!stores.has(n)) stores.set(n, new Store()); return stores.get(n)!; },
  });
  vi.stubGlobal('fetch', async (url: string, init?: { headers?: { Range?: string } }) => {
    if (url.startsWith('https://site.test/')) return new Response(CODE);
    const range = init?.headers?.Range ?? null;
    asked.push(range);
    if (serve.status >= 400) return new Response('no', { status: serve.status });
    const [from, to] = serve.ranges ? /bytes=(\d+)-(\d+)/.exec(range!)!.slice(1).map(Number) : [0, serve.body.length - 1];
    const send = serve.body.slice(from, Math.min(to! + 1, serve.endAt));
    let at = 0;
    return new Response(new ReadableStream({ pull(c) { if (at >= send.length) c.close(); else { c.enqueue(send.slice(at, at + 4)); at += 4; } } }), { status: serve.ranges ? 206 : 200 });
  });
});
afterEach(() => vi.unstubAllGlobals());

describe('the download of the processor’s model', () => {
  it('keeps every part and gives back the exact file', async () => {
    const seen: number[] = [];
    await compiledCode(model);
    await downloadParts(model, (n) => seen.push(n));
    expect(asked).toEqual(['bytes=0-24']);
    expect(seen.at(0)).toBe(0);
    expect(seen.at(-1)).toBe(25);
    expect([...seen].sort((a, b) => a - b)).toEqual(seen);
    expect(new Uint8Array(await (await modelFile(model)).arrayBuffer())).toEqual(BODY);
    expect(await processorStored(model)).toBe(29);
    expect(await processorCached(model)).toBe(true);
  });
  it('resumes after the last finished part', async () => {
    serve.endAt = 17;
    await expect(downloadParts(model, () => {})).rejects.toMatchObject({ code: 'network' });
    expect(await processorStored(model)).toBe(10);
    serve.endAt = Infinity;
    const seen: number[] = [];
    await downloadParts(model, (n) => seen.push(n));
    expect(asked).toEqual(['bytes=0-24', 'bytes=10-24']);
    expect(seen[0]).toBe(10);
    expect(await modelFile(model)).toHaveProperty('size', 25);
  });
  it('fetches only a part that went missing, and asks nothing when all are here', async () => {
    await downloadParts(model, () => {});
    stores.get(PROCESSOR_STORE)!.map.delete(`${model.base}m.gguf?part=1`);
    await downloadParts(model, () => {});
    await downloadParts(model, () => {});
    expect(asked).toEqual(['bytes=0-24', 'bytes=10-19']);
  });
  it('copes with a server that ignores the range', async () => {
    serve.endAt = 12;
    await expect(downloadParts(model, () => {})).rejects.toMatchObject({ code: 'network' });
    Object.assign(serve, { ranges: false, endAt: Infinity });
    await downloadParts(model, () => {});
    expect(new Uint8Array(await (await modelFile(model)).arrayBuffer())).toEqual(BODY);
  });
  it('refuses a changed byte, and keeps nothing of that part', async () => {
    serve.body = BODY.slice();
    serve.body[13]! ^= 1;
    await expect(downloadParts(model, () => {})).rejects.toMatchObject({ code: 'integrity' });
    expect(await processorStored(model)).toBe(10);
    await expect(modelFile(model)).rejects.toMatchObject({ code: 'network' });
  });
  it('refuses changed compiled code', async () => {
    await expect(compiledCode({ ...model, wasmIntegrity: hash(BODY) })).rejects.toMatchObject({ code: 'integrity' });
    expect(await processorStored(model)).toBe(0);
  });
  it('names an error of the server', async () => {
    serve.status = 503;
    await expect(downloadParts(model, () => {})).rejects.toMatchObject({ code: 'network', message: expect.stringContaining('503') });
  });
  it('drops files of an older version once the new one is whole, and removes everything when asked', async () => {
    await compiledCode(model);
    stores.get(PROCESSOR_STORE)!.map.set('https://huggingface.co/x/resolve/old/m.gguf?part=0', new Uint8Array(3));
    await downloadParts(model, () => {});
    await modelFile(model);
    expect([...stores.get(PROCESSOR_STORE)!.map.keys()].some((k) => k.includes('/old/'))).toBe(false);
    await removeProcessorFiles();
    expect(stores.size).toBe(0);
    expect(await processorStored(model)).toBe(0);
  });
});
