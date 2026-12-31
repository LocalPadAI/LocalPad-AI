/// <reference lib="webworker" />
import { Wllama } from '@wllama/wllama';
import { FILES } from './files';
import { compiledCode, downloadParts, modelFile } from './processor-download';
import { toProcessorError } from './processor-errors';
import lock from './processor-lock.json';
import type { Ask, Finished, Tell, Timings } from './processor-messages';
import type { ProcessorModel } from './profiles';
import { threadsFor } from './processor-threads';
import type { ChatMessage } from './types';

// The download, its checks and the model all run in here, away from the page. wllama starts
// workers of its own, which end together with this one.
const silent = { debug() {}, log() {}, warn() {}, error() {} };
const tell = (message: Tell) => postMessage(message);
let engine: Wllama | null = null;
/** The model's context with nothing in it, saved right after loading. */
let empty: Uint8Array = new Uint8Array();
let answering: AbortController | null = null;
let reading: AbortController | null = null;
/** An agent's rules, already read. Every question to the same agent goes on from here. They come from its public notes file, never from a chat. */
let rules: { text: string; state: Uint8Array } = { text: '', state: new Uint8Array() };
/** The text in the model's context: the last prompt and what the model wrote after it. */
let held = '';
/** A stop also reaches an answer that is still waiting for its turn. */
let newest = 0;
let stopped = 0;
/** One thing at a time, in the order it was asked. */
let line: Promise<unknown> = Promise.resolve();

self.onmessage = (event: MessageEvent<Ask | typeof FILES>) => {
  const ask = event.data;
  // The page can't see what a worker loads, and needs the list to open again without a connection.
  // The compiled code is left out, because it is already kept beside the model.
  if (ask === FILES) return event.ports[0]?.postMessage(performance.getEntriesByType('resource').map((e) => e.name).filter((n) => !n.includes('/models/')));
  if (ask.do === 'stop') {
    stopped = newest;
    return answering?.abort();
  }
  newest = ask.id;
  reading?.abort();
  const done = line.then(() => work(ask));
  line = done.catch(() => {});
  void done.then(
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
  if (ask.do === 'read') return read(engine, ask.messages);
  await clear(engine);
  return null;
}

/**
 * llama.cpp keeps a copy of the last prompt whenever a different one follows, up to 8 GB of them, and
 * wllama has no switch for that. An emptied context has nothing to copy. It is also what makes
 * erasing a chat reach the model.
 */
async function clear(model: Wllama): Promise<void> {
  held = '';
  await model.restoreSlotState(empty);
}

const flat = (messages: ChatMessage[]) => messages.map((m) => `${m.role}\n${m.content}\n`).join('');
/**
 * Makes the context ready for a prompt. llama.cpp goes on from what the two have in common, and
 * makes its copy only when that is less than half of what it holds. Well before that, it starts
 * again from the rules, or from nothing.
 */
async function make(model: Wllama, next: string): Promise<void> {
  let same = 0;
  while (same < held.length && held[same] === next[same]) same++;
  const known = rules.text && next.startsWith(rules.text) ? rules : null;
  if (held ? same < held.length * 0.65 : known) await model.restoreSlotState(known?.state ?? empty);
  held = next;
}

/** Reads a prompt that will probably be asked, and writes nothing. What was read by the time it is ended stays. */
async function read(model: Wllama, messages: ChatMessage[]): Promise<null> {
  const controller = new AbortController();
  reading = controller;
  const go = async (prompt: ChatMessage[]) => {
    await make(model, flat(prompt));
    const chunks = await model.createChatCompletion({ stream: true, messages: prompt, max_tokens: 1, temperature: 0, abortSignal: controller.signal, chat_template_kwargs: { enable_thinking: false } });
    for await (const chunk of chunks) void chunk;
  };
  try {
    const own = messages.slice(0, 1);
    if (own[0]?.role === 'system' && flat(own) !== rules.text) {
      await go([...own, { role: 'user', content: '' }]);
      rules = { text: flat(own), state: await model.saveSlotState() };
    }
    if (messages.length > 1 && !controller.signal.aborted) await go(messages);
  } catch (cause) {
    if (!controller.signal.aborted) throw cause;
  } finally {
    if (reading === controller) reading = null;
  }
  return null;
}

/** Answers with the number of threads it got. */
async function start(id: number, model: ProcessorModel): Promise<number> {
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
  const load = async (threads: number) => {
    const made = new Wllama({ default: code }, { suppressNativeLog: true, logger: silent });
    made.setCompat(model.build === 'compat' ? { wasm: code } : null); // never the library's own address, which is on a CDN
    try {
      await made.loadModel([file], {
        n_ctx: lock.contextWindow, n_batch: lock.batch, n_ubatch: lock.batch, n_threads: threads, n_gpu_layers: 0, n_parallel: 1, cache_idle_slots: false,
      });
    } catch (cause) {
      await made.exit().catch(() => {});
      throw cause;
    }
    return made;
  };
  const threads = threadsFor(navigator.hardwareConcurrency, navigator.userAgent, self.crossOriginIsolated);
  // Several threads need shared memory, which a browser can refuse. One never does.
  const next = await load(threads).catch((cause) => { if (threads === 1) throw cause; return load(1); });
  URL.revokeObjectURL(code);
  empty = await next.saveSlotState();
  engine = next;
  return next.isMultithread() ? next.getNumThreads() : 1;
}

async function stream(model: Wllama, ask: Extract<Ask, { do: 'stream' }>): Promise<Finished> {
  if (ask.id <= stopped) return { reason: 'interrupted', timings: null };
  const controller = new AbortController();
  answering = controller;
  let reason: Finished['reason'] = 'stop';
  let timings: Timings | null = null;
  try {
    await make(model, flat(ask.messages));
    const chunks = await model.createChatCompletion({
      stream: true, messages: ask.messages, max_tokens: ask.maxTokens, temperature: ask.temperature, top_p: 0.9, abortSignal: controller.signal,
      timings_per_token: true, chat_template_kwargs: { enable_thinking: false },
    });
    for await (const chunk of chunks) {
      if (chunk.timings) timings = chunk.timings;
      const choice = chunk.choices?.[0];
      if (choice?.finish_reason === 'length') reason = 'length';
      if (choice?.delta.content) held += choice.delta.content;
      if (choice?.delta.content && !controller.signal.aborted) tell({ id: ask.id, is: 'text', text: choice.delta.content });
    }
  } catch (cause) {
    if (!controller.signal.aborted) throw cause;
  } finally {
    answering = null;
  }
  return { reason: controller.signal.aborted ? 'interrupted' : reason, timings };
}
