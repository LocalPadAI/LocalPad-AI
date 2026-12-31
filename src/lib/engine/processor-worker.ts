/// <reference lib="webworker" />
import { Wllama } from '@wllama/wllama';
import { FILES } from './files';
import { compiledCode, downloadParts, modelFile } from './processor-download';
import { toProcessorError } from './processor-errors';
import lock from './processor-lock.json';
import type { Ask, Finished, Tell, Timings } from './processor-messages';
import type { ProcessorModel } from './profiles';

// The download, its checks and the model all run in here, away from the page. wllama starts one more
// worker of its own, which ends together with this one.
const silent = { debug() {}, log() {}, warn() {}, error() {} };
const tell = (message: Tell) => postMessage(message);
let engine: Wllama | null = null;
/** The model's context with nothing in it, saved right after loading. */
let empty: Uint8Array = new Uint8Array();
let answering: AbortController | null = null;

self.onmessage = (event: MessageEvent<Ask | typeof FILES>) => {
  const ask = event.data;
  // The page can't see what a worker loads, and needs the list to open again without a connection.
  // The compiled code is left out, because it is already kept beside the model.
  if (ask === FILES) return event.ports[0]?.postMessage(performance.getEntriesByType('resource').map((e) => e.name).filter((n) => !n.includes('/models/')));
  if (ask.do === 'stop') return answering?.abort();
  void work(ask).then(
    (value) => tell({ id: ask.id, is: 'end', value }),
    (cause) => {
      const { code, message, retryable } = toProcessorError(cause);
      tell({ id: ask.id, is: 'error', code, message, retryable });
    },
  );
};

async function work(ask: Exclude<Ask, { do: 'stop' }>): Promise<number | Finished | null> {
  if (ask.do === 'start') return start(ask.id, ask.model);
  if (!engine) throw new Error('The model was unloaded');
  if (ask.do === 'count') return (await engine.tokenize(ask.text, { parseSpecial: false })).length;
  if (ask.do === 'stream') return stream(engine, ask);
  await clear(engine);
  return null;
}

/**
 * llama.cpp keeps a copy of the last prompt whenever a different one follows, up to 8 GB of them, and
 * wllama has no switch for that. An emptied context has nothing to copy, so this runs before every
 * question. It is also what makes erasing a chat reach the model.
 */
const clear = (model: Wllama) => model.restoreSlotState(empty);

async function start(id: number, model: ProcessorModel): Promise<null> {
  const code = URL.createObjectURL(await compiledCode(model));
  await downloadParts(model, (bytes) => {
    if (bytes < model.bytes.weights) tell({ id, is: 'progress', progress: { phase: 'fetching', fraction: bytes / model.bytes.weights } });
  });
  const loading = (fraction: number | null) => tell({ id, is: 'progress', progress: { phase: 'compiling', step: 'weights', fraction } });
  loading(null);
  const file = await modelFile(model);
  // The runtime reads the file piece by piece, so the furthest piece it asked for is the real progress.
  let furthest = 0;
  file.slice = (from, to, type) => {
    if ((to ?? 0) > furthest + 4e6) loading((furthest = to!) / file.size);
    return Blob.prototype.slice.call(file, from, to, type);
  };
  const next = new Wllama({ default: code }, { suppressNativeLog: true, logger: silent });
  next.setCompat(model.build === 'compat' ? { wasm: code } : null); // never the library's own address, which is on a CDN
  // One thread: more need headers that would shut other sites' files out of every page.
  await next.loadModel([file], {
    n_ctx: lock.contextWindow, n_batch: lock.batch, n_ubatch: lock.batch, n_threads: 1, n_gpu_layers: 0, n_parallel: 1, cache_idle_slots: false,
  });
  URL.revokeObjectURL(code);
  empty = await next.saveSlotState();
  engine = next;
  return null;
}

async function stream(model: Wllama, ask: Extract<Ask, { do: 'stream' }>): Promise<Finished> {
  const controller = new AbortController();
  answering = controller;
  let reason: Finished['reason'] = 'stop';
  let timings: Timings | null = null;
  try {
    await clear(model);
    const chunks = await model.createChatCompletion({
      stream: true, messages: ask.messages, max_tokens: ask.maxTokens, temperature: ask.temperature, top_p: 0.9, abortSignal: controller.signal,
      timings_per_token: true, chat_template_kwargs: { enable_thinking: false },
    });
    for await (const chunk of chunks) {
      if (chunk.timings) timings = chunk.timings;
      const choice = chunk.choices?.[0];
      if (choice?.finish_reason === 'length') reason = 'length';
      if (choice?.delta.content && !controller.signal.aborted) tell({ id: ask.id, is: 'text', text: choice.delta.content });
    }
  } catch (cause) {
    if (!controller.signal.aborted) throw cause;
  } finally {
    answering = null;
  }
  return { reason: controller.signal.aborted ? 'interrupted' : reason, timings };
}
