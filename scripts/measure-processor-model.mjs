// Downloads the pinned model for the processor once, checks it, copies the runtime's compiled code to
// public/models and writes what was measured to src/lib/engine/processor-lock.json and
// processor-parts.json. Run it again only when wllama or the model is upgraded. `npm run measure:model` runs it after the WebGPU models.
//   GGUF            a copy of the model file that is already here. It must match the published checksum.
//   CHROMIUM_PATH   the browser that measures the memory
import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream, readFileSync, statSync } from 'node:fs';
import { copyFile, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import http from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Writable } from 'node:stream';
import { chromium } from '@playwright/test';

const PIN = {
  modelId: 'Qwen3-0.6B-Q4_K_M', repository: 'unsloth/Qwen3-0.6B-GGUF', commit: '50968a4468ef4233ed78cd7c3de230dd1d61a56b',
  file: 'Qwen3-0.6B-Q4_K_M.gguf', quantization: 'Q4_K_M',
};
/** The browser keeps the file in pieces of this size, and checks each one before it is kept. */
const PART = 8 * 1024 * 1024;
/** What src/lib/engine/processor-worker.ts starts the model with. */
const SETTINGS = { contextWindow: 2048, batch: 32 };

const sri = (b) => `sha256-${createHash('sha256').update(b).digest('base64')}`;
const packageOf = (name) => JSON.parse(readFileSync(`node_modules/${name}/package.json`, 'utf8'));
const base = `https://huggingface.co/${PIN.repository}/resolve/${PIN.commit}/`;

// What Hugging Face publishes for this file at this commit.
const listed = await fetch(`https://huggingface.co/api/models/${PIN.repository}/revision/${PIN.commit}?blobs=true`).then((r) => (r.ok ? r.json() : Promise.reject(new Error(`${r.status} ${r.url}`))));
const published = listed.siblings.find((s) => s.rfilename === PIN.file);
if (listed.sha !== PIN.commit || !published?.lfs) throw new Error('Hugging Face does not list this file at this commit');

const folder = await mkdtemp(path.join(tmpdir(), 'localpad-model-'));
const gguf = process.env.GGUF ?? path.join(folder, 'model.gguf');
try {
  if (!process.env.GGUF) {
    const response = await fetch(base + PIN.file);
    if (!response.ok) throw new Error(`${response.status} ${PIN.file}`);
    await response.body.pipeTo(Writable.toWeb(createWriteStream(gguf)));
  }
  const whole = createHash('sha256');
  const parts = [];
  for await (const chunk of createReadStream(gguf, { highWaterMark: PART })) {
    whole.update(chunk);
    parts.push(sri(chunk));
  }
  const sha256 = whole.digest('hex');
  const weights = statSync(gguf).size;
  if (sha256 !== published.lfs.sha256 || weights !== published.size) throw new Error(`The file is not the published one: ${sha256}, ${weights} bytes`);
  if (parts.length !== Math.ceil(weights / PART)) throw new Error('The file was not read in whole parts');

  const { version } = packageOf('@wllama/wllama');
  if (packageOf('@wllama/wllama-compat').version !== version) throw new Error('Both wllama packages must have the same version');
  const llamaCpp = /LIBLLAMA_VERSION = "([^"]+)"/.exec(readFileSync('node_modules/@wllama/wllama/esm/index.js', 'utf8'))[1];
  const runtime = {};
  for (const [build, from, to] of [
    ['main', '@wllama/wllama/esm/wasm/wllama.wasm', `wllama-${version}.wasm`],
    ['compat', '@wllama/wllama-compat/wasm/wllama.wasm', `wllama-${version}-compat.wasm`],
  ]) {
    await copyFile(`node_modules/${from}`, `public/models/${to}`);
    const code = await readFile(`public/models/${to}`);
    runtime[build] = { file: to, bytes: code.length, integrity: sri(code), memory: await memory(build, gguf) };
    console.log(build, runtime[build]);
  }
  const lock = {
    wllama: version, llamaCpp, measuredAt: new Date().toISOString().slice(0, 10), modelId: PIN.modelId, commit: PIN.commit, repository: PIN.repository, base, file: PIN.file,
    quantization: PIN.quantization, ...SETTINGS, bytes: weights, sha256, partBytes: PART, runtime,
  };
  await writeFile('src/lib/engine/processor-lock.json', `${JSON.stringify(lock, null, 2)}\n`);
  // Apart, because only the worker needs them.
  await writeFile('src/lib/engine/processor-parts.json', `${JSON.stringify(parts, null, 2)}\n`);
  console.log(`${PIN.file}: ${weights} bytes, ${sha256}, ${parts.length} parts`);
} finally {
  await rm(folder, { recursive: true, force: true });
}

/** The size of the runtime's WebAssembly memory after the model has loaded and answered once, read inside its own worker. */
async function memory(build, model) {
  const files = { '/wllama.js': 'node_modules/@wllama/wllama/esm/index.js', '/main.wasm': 'node_modules/@wllama/wllama/esm/wasm/wllama.wasm', '/compat.wasm': 'node_modules/@wllama/wllama-compat/wasm/wllama.wasm', '/model.gguf': model };
  const server = http.createServer((request, response) => {
    const file = files[request.url];
    response.writeHead(200, { 'content-type': !file ? 'text/html' : file.endsWith('.js') ? 'text/javascript' : file.endsWith('.wasm') ? 'application/wasm' : 'application/octet-stream' });
    if (file) createReadStream(file).pipe(response); else response.end('<!doctype html><title>Measuring</title>');
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  try {
    const page = await browser.newPage();
    await page.goto(`http://127.0.0.1:${server.address().port}/`);
    return await page.evaluate(async ({ build, contextWindow, batch }) => {
      let bytes = 0;
      const heard = window.heard = new BroadcastChannel('memory'); // kept, or it is collected
      heard.onmessage = (e) => { bytes = Math.max(bytes, e.data); };
      const spy = `{const real=WebAssembly.instantiate;WebAssembly.instantiate=async(...a)=>{const made=await real(...a);
        const all=[...Object.values((made.instance??made).exports),...Object.values(a[1]??{}).flatMap((o)=>Object.values(o))];
        const memory=all.find((x)=>x instanceof WebAssembly.Memory);const say=new BroadcastChannel('memory');
        setInterval(()=>say.postMessage(memory.buffer.byteLength),100);return made}}\n`;
      const Real = Blob;
      window.Blob = function (list, options) { return new Real(typeof list?.[0] === 'string' && list[0].includes('RUN_OPTIONS') ? [spy, ...list] : list, options); };
      window.Blob.prototype = Real.prototype;
      if (build === 'compat') delete WebAssembly.Suspending;
      const { Wllama } = await import('/wllama.js');
      const w = new Wllama({ default: '/main.wasm' }, { suppressNativeLog: true });
      w.setCompat(build === 'compat' ? { wasm: '/compat.wasm' } : null);
      const blob = await (await fetch('/model.gguf')).blob();
      await w.loadModel([blob], { n_ctx: contextWindow, n_batch: batch, n_ubatch: batch, n_threads: 1, n_gpu_layers: 0, n_parallel: 1, cache_idle_slots: false });
      if (w.getWorkerResources().compat !== (build === 'compat')) throw new Error('The other build ran');
      await w.createChatCompletion({ messages: [{ role: 'user', content: 'Say hello.' }], max_tokens: 4, temperature: 0 });
      await new Promise((r) => setTimeout(r, 500));
      if (!bytes) throw new Error('The memory could not be read');
      return bytes;
    }, { build, ...SETTINGS });
  } finally {
    await browser.close();
    server.close();
  }
}
