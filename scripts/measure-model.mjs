// Downloads the pinned model artifacts once, checks them, and writes the measured sizes and hashes
// to src/lib/engine/model-lock.json. Run it again only when WebLLM or a model is upgraded.
//   npm run measure:model
import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { prebuiltAppConfig, modelVersion } from '@mlc-ai/web-llm';
import pkg from '@mlc-ai/web-llm/package.json' with { type: 'json' };

const PINS = {
  'compact-v1': { id: 'Qwen3-0.6B-q4f32_1-MLC', commit: '9b4f0b05b08c692ea86fe151ea878406ad22f428', hostWasm: true },
  'balanced-v1': { id: 'Qwen3-1.7B-q4f16_1-MLC', commit: '80b3abcec6c3b3f5355dc0cc99cc4fb578f192bc', hostWasm: false },
};
const sri = (b) => `sha256-${createHash('sha256').update(b).digest('base64')}`;
const get = async (url) => {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${r.status} ${url}`);
  return Buffer.from(await r.arrayBuffer());
};

const lock = { webllm: pkg.version, modelLibrary: modelVersion, measuredAt: new Date().toISOString().slice(0, 10), profiles: {} };
for (const [profile, pin] of Object.entries(PINS)) {
  const record = prebuiltAppConfig.model_list.find((m) => m.model_id === pin.id);
  if (!record) throw new Error(`${pin.id} is not in this WebLLM release`);
  const base = `${record.model}/resolve/${pin.commit}/`;
  const config = await get(`${base}mlc-chat-config.json`);
  const tokenizer = await get(`${base}tokenizer.json`);
  const cache = await get(`${base}tensor-cache.json`);
  const wasm = await get(record.model_lib);
  const wasmName = record.model_lib.split('/').pop();
  if (pin.hostWasm) {
    await mkdir('public/models', { recursive: true });
    await writeFile(`public/models/${wasmName}`, wasm);
  }
  const shards = JSON.parse(cache).records;
  let weights = 0;
  for (const s of shards) {
    const head = await fetch(`${base}${s.dataPath}`, { method: 'HEAD' });
    const size = Number(head.headers.get('content-length'));
    if (size !== s.nbytes) throw new Error(`${s.dataPath}: server says ${size}, manifest says ${s.nbytes}`);
    weights += size;
  }
  lock.profiles[profile] = {
    modelId: pin.id, commit: pin.commit, base, wasm: wasmName, shards: shards.length,
    contextWindow: record.overrides?.context_window_size ?? 4096, requiredFeatures: record.required_features ?? [],
    bytes: { weights, tokenizer: tokenizer.length, wasm: wasm.length, metadata: config.length + cache.length, total: weights + tokenizer.length + wasm.length + config.length + cache.length },
    integrity: { config: sri(config), model_lib: sri(wasm), tokenizer: { 'tokenizer.json': sri(tokenizer) } },
  };
  console.log(profile, lock.profiles[profile].bytes);
}
await writeFile('src/lib/engine/model-lock.json', `${JSON.stringify(lock, null, 2)}\n`);
