import { processorCached, processorStored, removeProcessorFiles } from './processor-cache';
import type { GraphicsModel, ModelProfile } from './profiles';

/** The Cache API stores WebLLM 0.2.89 writes to. Read here so the 7 MB library is not needed to ask "is it cached?". */
const MODEL = 'webllm/model';
const CONFIG = 'webllm/config';
const STORES = [MODEL, CONFIG, 'webllm/wasm'];

export const wasmUrl = (profile: GraphicsModel) => `${location.origin}/models/${profile.wasm}?v=${encodeURIComponent(profile.integrity.model_lib.slice(-12))}`;

export async function isModelCached(profile: ModelProfile): Promise<boolean> {
  if (profile.runsOn === 'processor') return processorCached(profile);
  if (typeof caches === 'undefined' || !(await caches.has(MODEL))) return false;
  const store = await caches.open(MODEL);
  const index = await store.match(`${profile.base}tensor-cache.json`);
  if (!index) return false;
  const { records } = (await index.json()) as { records: { dataPath: string }[] };
  const found = await Promise.all(records.map((r) => store.match(`${profile.base}${r.dataPath}`)));
  return found.every(Boolean);
}

/** Bytes already here, file by file. The sizes come from the model's own index and the pinned lock file. */
export async function storedBytes(profile: ModelProfile): Promise<number> {
  if (profile.runsOn === 'processor') return processorStored(profile);
  if (typeof caches === 'undefined' || !(await caches.has(MODEL))) return 0;
  const store = await caches.open(MODEL);
  const has = async (match: Promise<Response | undefined>, bytes: number) => ((await match) ? bytes : 0);
  const { bytes } = profile;
  const index = await store.match(`${profile.base}tensor-cache.json`);
  const records = index ? ((await index.json()) as { records: { dataPath: string; nbytes: number }[] }).records : [];
  const parts = await Promise.all([
    has(Promise.resolve(index), bytes.metadata),
    has(store.match(`${profile.base}tokenizer.json`), bytes.tokenizer),
    has(caches.match(wasmUrl(profile)), bytes.wasm), // on localhost WebLLM leaves this one to the page's own cache
    ...records.map((r) => has(store.match(`${profile.base}${r.dataPath}`), r.nbytes)),
  ]);
  return parts.reduce((a, b) => a + b, 0);
}

export async function removeModelFiles(profile: ModelProfile): Promise<void> {
  if (profile.runsOn === 'processor') return removeProcessorFiles();
  if (typeof caches === 'undefined') return;
  for (const name of STORES) {
    if (!(await caches.has(name))) continue;
    const store = await caches.open(name);
    for (const request of await store.keys()) {
      if (request.url.startsWith(profile.base) || request.url.startsWith(`${location.origin}/models/${profile.wasm}`)) await store.delete(request);
    }
  }
}
