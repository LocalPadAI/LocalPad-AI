import type { ModelProfile } from './profiles';

/** The Cache API stores WebLLM 0.2.89 writes to. Read here so the 7 MB library is not needed to ask "is it cached?". */
const MODEL = 'webllm/model';
const STORES = [MODEL, 'webllm/config', 'webllm/wasm'];

export const wasmUrl = (profile: ModelProfile) => `${location.origin}/models/${profile.wasm}`;

export async function isModelCached(profile: ModelProfile): Promise<boolean> {
  if (typeof caches === 'undefined' || !(await caches.has(MODEL))) return false;
  const store = await caches.open(MODEL);
  const index = await store.match(`${profile.base}tensor-cache.json`);
  if (!index) return false;
  const { records } = (await index.json()) as { records: { dataPath: string }[] };
  const found = await Promise.all(records.map((r) => store.match(`${profile.base}${r.dataPath}`)));
  return found.every(Boolean);
}

export async function removeModelFiles(profile: ModelProfile): Promise<void> {
  if (typeof caches === 'undefined') return;
  for (const name of STORES) {
    if (!(await caches.has(name))) continue;
    const store = await caches.open(name);
    for (const request of await store.keys()) {
      if (request.url.startsWith(profile.base) || request.url === wasmUrl(profile)) await store.delete(request);
    }
  }
}
