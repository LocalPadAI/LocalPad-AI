import { codeUrl, PART_BYTES, partCount, partKey, partSize, PROCESSOR_STORE } from './processor-cache';
import parts from './processor-parts.json';
import type { ProcessorModel } from './profiles';
import { EngineError } from './types';

async function check(bytes: BufferSource, expected: string | undefined): Promise<void> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  if (`sha256-${btoa(String.fromCharCode(...digest))}` !== expected) throw new EngineError('integrity', 'A model file did not match its published checksum, so it was not used.');
}
const failed = (status: number) => new EngineError('network', `The model files could not be downloaded. The server answered with an error (${status}). Try again in a few minutes.`);

/** The runtime's compiled code from this site, checked, and kept so that a later start needs no connection. */
export async function compiledCode(model: ProcessorModel): Promise<Blob> {
  const store = await caches.open(PROCESSOR_STORE);
  const url = codeUrl(model);
  const kept = await store.match(url);
  if (kept) return new Blob([await kept.arrayBuffer()], { type: 'application/wasm' });
  const response = await fetch(url);
  if (!response.ok) throw failed(response.status);
  const bytes = await response.arrayBuffer();
  await check(bytes, model.wasmIntegrity);
  await store.put(url, new Response(bytes, { headers: { 'Content-Type': 'application/wasm' } }));
  return new Blob([bytes], { type: 'application/wasm' });
}

/**
 * Fetches the parts that are not here yet and keeps each one once its checksum matched. Ending the
 * worker at any moment loses only the part it was on. `onBytes` counts what is here in all.
 */
export async function downloadParts(model: ProcessorModel, onBytes: (bytes: number) => void): Promise<void> {
  const store = await caches.open(PROCESSOR_STORE);
  const here = new Set((await store.keys()).map((r) => r.url));
  const total = partCount(model);
  const has = (i: number) => here.has(partKey(model, i));
  let done = 0;
  for (let i = 0; i < total; i++) if (has(i)) done += partSize(model, i);
  onBytes(done);

  for (let from = 0; from < total; from++) {
    if (has(from)) continue;
    let to = from;
    while (to < total && !has(to)) to++;
    await fetchRun(from, to);
    from = to;
  }

  /** One request for the missing parts from `from` up to `to`. */
  async function fetchRun(from: number, to: number): Promise<void> {
    const start = from * PART_BYTES;
    const end = Math.min(to * PART_BYTES, model.bytes.weights);
    const response = await fetch(model.base + model.file, { headers: { Range: `bytes=${start}-${end - 1}` }, cache: 'no-store', credentials: 'omit' });
    if (!response.ok || !response.body) throw failed(response.status);
    let skip = response.status === 206 ? 0 : start; // a server may ignore the range and send everything
    let i = from;
    let part = new Uint8Array(partSize(model, i));
    let filled = 0;
    const reader = response.body.getReader();
    while (i < to) {
      const { done: ended, value } = await reader.read();
      if (ended) throw new EngineError('network', 'The download ended early. Check your connection and try again. Finished parts are kept.');
      let chunk = value.subarray(Math.min(skip, value.length));
      skip -= value.length - chunk.length;
      while (chunk.length && i < to) {
        const piece = chunk.subarray(0, part.length - filled);
        part.set(piece, filled);
        filled += piece.length;
        done += piece.length;
        chunk = chunk.subarray(piece.length);
        if (filled < part.length) continue;
        await check(part, parts[i]);
        await store.put(partKey(model, i), new Response(part));
        filled = 0;
        if (++i < to) part = new Uint8Array(partSize(model, i));
      }
      onBytes(done);
    }
    void reader.cancel().catch(() => {});
  }
}

/** The whole file again, from its parts. The browser reads it from disk as the runtime asks for it. */
export async function modelFile(model: ProcessorModel): Promise<Blob> {
  const store = await caches.open(PROCESSOR_STORE);
  const wanted = new Set([codeUrl(model), ...Array.from({ length: partCount(model) }, (_, i) => partKey(model, i))]);
  const blobs: Blob[] = [];
  for (let i = 0; i < partCount(model); i++) {
    const kept = await store.match(partKey(model, i));
    if (!kept) throw new EngineError('network', 'Part of the model is no longer in this browser. Try again to download it.');
    blobs.push(await kept.blob());
  }
  const file = new Blob(blobs);
  if (file.size !== model.bytes.weights) throw new EngineError('integrity', 'The stored model does not have its published size. Remove the model files in Device settings, then download them again.');
  // Files of an earlier version are never needed again.
  for (const request of await store.keys()) if (!wanted.has(request.url)) await store.delete(request);
  return file;
}
