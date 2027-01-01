// Downloads the pinned model artifacts once, checks them, and writes what was measured to
// src/lib/engine/model-lock.json and src/lib/engine/architecture.json. Run it again only when WebLLM
// or a model is upgraded.
//   npm run measure:model
import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { prebuiltAppConfig, modelVersion } from '@mlc-ai/web-llm';
import pkg from '@mlc-ai/web-llm/package.json' with { type: 'json' };

const PINS = {
  'compact-v1': { id: 'Qwen3-0.6B-q4f32_1-MLC', commit: '9b4f0b05b08c692ea86fe151ea878406ad22f428', original: 'Qwen3-0.6B' },
  'compact-f16-v1': { id: 'Qwen3-0.6B-q4f16_1-MLC', commit: '8c14ce481d4c692769976ad52afea453a102df19', original: 'Qwen3-0.6B' },
  'balanced-v1': { id: 'Qwen3-1.7B-q4f32_1-MLC', commit: 'bddd4d584cabe19113f7e4ff46fd9e73b4d3dc89', original: 'Qwen3-1.7B' },
};
/** Qwen's own repositories, before MLC converted the weights. */
const ORIGINALS = {
  'Qwen3-0.6B': 'c1899de289a04d12100db370d81485cdf75e47ca',
  'Qwen3-1.7B': '70d244cc86ccca08cf5af4e1e306ecf908b1ad5e',
};
const sri = (b) => `sha256-${createHash('sha256').update(b).digest('base64')}`;
const get = async (url) => {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${r.status} ${url}`);
  return Buffer.from(await r.arrayBuffer());
};
/** Bytes a tensor takes as a GPU buffer. The file may hold it in a shorter format. */
const WIDTH = { uint32: 4, float32: 4, float16: 2 };
const gpuBytes = (t) => t.shape.reduce((a, b) => a * b, 1) * (WIDTH[t.dtype] ?? NaN);

const lock = { webllm: pkg.version, modelLibrary: modelVersion, measuredAt: new Date().toISOString().slice(0, 10), profiles: {} };
await mkdir('public/models', { recursive: true });
for (const [profile, pin] of Object.entries(PINS)) {
  const record = prebuiltAppConfig.model_list.find((m) => m.model_id === pin.id);
  if (!record) throw new Error(`${pin.id} is not in this WebLLM release`);
  const base = `${record.model}/resolve/${pin.commit}/`;
  const config = await get(`${base}mlc-chat-config.json`);
  const tokenizer = await get(`${base}tokenizer.json`);
  const cache = await get(`${base}tensor-cache.json`);
  // Copied to this site: the original address is a branch, which can change, and the page may not contact GitHub.
  const wasm = await get(record.model_lib);
  const wasmName = record.model_lib.split('/').pop();
  await writeFile(`public/models/${wasmName}`, wasm);
  // WebLLM's list leaves out that these builds need 16-bit shaders, so the compiled shaders are asked instead.
  const features = new Set(record.required_features ?? []);
  if (wasm.includes('enable f16;')) features.add('shader-f16');
  const shards = JSON.parse(cache).records;
  let weights = 0;
  for (const s of shards) {
    const head = await fetch(`${base}${s.dataPath}`, { method: 'HEAD' });
    const size = Number(head.headers.get('content-length'));
    if (size !== s.nbytes) throw new Error(`${s.dataPath}: server says ${size}, manifest says ${s.nbytes}`);
    weights += size;
  }
  const tensors = shards.flatMap((s) => s.records);
  const largest = tensors.reduce((a, b) => (gpuBytes(b) > gpuBytes(a) ? b : a));
  const mlc = JSON.parse(config);
  lock.profiles[profile] = {
    modelId: pin.id, commit: pin.commit, base, wasm: wasmName, shards: shards.length, quantization: mlc.quantization,
    contextWindow: record.overrides?.context_window_size ?? 4096, requiredFeatures: [...features],
    gpu: {
      weights: tensors.reduce((n, t) => n + gpuBytes(t), 0),
      largestTensor: { name: largest.name, bytes: gpuBytes(largest) },
      /** WebLLM's own figure for weights, conversation and working memory together. */
      webllmNeedsMB: record.vram_required_MB,
    },
    bytes: { weights, tokenizer: tokenizer.length, wasm: wasm.length, metadata: config.length + cache.length, total: weights + tokenizer.length + wasm.length + config.length + cache.length },
    integrity: { config: sri(config), model_lib: sri(wasm), tokenizer: { 'tokenizer.json': sri(tokenizer) } },
  };
  console.log(profile, lock.profiles[profile].requiredFeatures, lock.profiles[profile].gpu, lock.profiles[profile].bytes);
}
await writeFile('src/lib/engine/model-lock.json', `${JSON.stringify(lock, null, 2)}\n`);

const architecture = {};
for (const [name, commit] of Object.entries(ORIGINALS)) {
  const source = `https://huggingface.co/Qwen/${name}`;
  const c = JSON.parse(await get(`${source}/resolve/${commit}/config.json`));
  architecture[name] = {
    source, commit, layers: c.num_hidden_layers, hiddenSize: c.hidden_size, heads: c.num_attention_heads, keyValueHeads: c.num_key_value_heads, headSize: c.head_dim,
    feedForwardSize: c.intermediate_size, vocabulary: c.vocab_size, trainedContext: c.max_position_embeddings, tiedEmbeddings: c.tie_word_embeddings,
  };
}
await writeFile('src/lib/engine/architecture.json', `${JSON.stringify(architecture, null, 2)}\n`);
