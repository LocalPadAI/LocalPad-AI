import { RUNTIME_NEEDS, usableBinding } from './compat';
import type { EngineState } from './host';
import { ALL_MODELS, DEFAULT_PROFILE, formatBytes, type GraphicsModel, type ModelProfile, type ProcessorModel } from './profiles';
import type { AdapterFacts, ProcessorFacts } from './types';

/** One line of the inspector. A null value was not measured or not given, and `why` says why. */
export type Reading = { id: string; label: string; value: string | null; why?: string; href?: string; mono?: boolean };
export type Inspection = {
  simulated: boolean;
  /** The figures of the last answer, in a few words, for the closed inspector. */
  summary: string;
  answer: Reading[];
  model: Reading[];
  /** What the model runs on: the graphics adapter, or the processor. */
  hardware: 'Graphics' | 'Processor';
  graphics: Reading[];
  runtime: 'WebLLM' | 'wllama';
  /** Tokens of the context window in use, and how they split. Null until measured. */
  context: { used: number; window: number; prompt: number; reply: number } | null;
};

const count = (n: number) => n.toLocaleString('en-US');
export const seconds = (s: number) => (s < 0.1 ? `${Math.round(s * 1000)} ms` : s < 10 ? `${s.toFixed(2)} s` : `${count(Math.round(s))} s`);
/** Slow devices write less than one token a second, so small numbers keep their decimals. */
export const speed = (n: number) => `${n < 10 ? n.toFixed(2) : n < 100 ? n.toFixed(1) : count(Math.round(n))} tokens/s`;
const NEED = (bytes: number) => `Needs ${formatBytes(bytes)}`;

/**
 * Only what the runtime or the browser reported. Nothing here is estimated. With a session, the figures of
 * the last answer are left out when another conversation got it.
 */
export function inspect(state: EngineState, sessionId?: string): Inspection {
  const simulated = state.kind === 'simulated';
  const model = state.profile ?? DEFAULT_PROFILE;
  const loaded = state.phase === 'ready';
  const runtime = model.runsOn === 'processor' ? 'wllama' : 'WebLLM';
  const run = simulated || (sessionId && state.lastRun?.sessionId !== sessionId) ? null : state.lastRun;
  const blank = simulated ? 'Simulated engine. No model ran.' : !loaded ? 'No model is loaded.' : state.generating ? 'Measured when this answer ends.' : 'Ask something first.';
  const measured = (value: number | null | undefined, show: (n: number) => string, why = `${runtime} didn’t report it.`): Pick<Reading, 'value' | 'why'> =>
    value === null || value === undefined ? { value: null, why: run ? why : blank } : { value: show(value) };

  const context = run?.contextTokens && run.promptTokens !== null && run.replyTokens !== null
    ? { used: run.contextTokens, window: (ALL_MODELS.find((m) => m.modelId === run.modelId) ?? model).contextWindow, prompt: run.promptTokens, reply: run.replyTokens } : null;

  return {
    simulated, context, runtime, hardware: model.runsOn === 'processor' ? 'Processor' : 'Graphics',
    summary: simulated ? 'Simulated engine, nothing to measure'
      : run?.firstTokenSeconds && run.replyPerSecond ? `First token in ${seconds(run.firstTokenSeconds)}, then ${speed(run.replyPerSecond)}`
        : run?.firstTokenSeconds ? `First token in ${seconds(run.firstTokenSeconds)}` : state.generating ? 'Measuring this answer' : 'Not measured yet',
    answer: [
      { id: 'first', label: 'First token', ...measured(run?.firstTokenSeconds, seconds) },
      { id: 'prompt', label: 'Reading the prompt', ...measured(run?.promptPerSecond, speed, model.runsOn === 'processor' ? 'Most of it was read before you sent the question.' : undefined) },
      { id: 'reply', label: 'Writing the reply', ...measured(run?.replyPerSecond, speed, 'The reply was too short to time.') },
      { id: 'context', label: 'Context in use', ...measured(context?.used, (n) => `${count(n)} of ${count(context!.window)} tokens`) },
    ],
    model: modelReadings(state, model, simulated, loaded),
    graphics: simulated ? [{ id: 'gpu', label: 'Graphics adapter', value: null, why: 'Simulated engine. Your hardware was not read.' }] : model.runsOn === 'processor' ? processorReadings(state.processor, model, state.threads) : graphicsReadings(state.device, model),
  };
}

function modelReadings(state: EngineState, model: ModelProfile, simulated: boolean, loaded: boolean): Reading[] {
  const stored = state.models?.[model.profile].stored;
  const total = formatBytes(model.bytes.total);
  return [
    { id: 'model', label: loaded && !simulated ? 'Model loaded' : 'Model chosen', value: model.modelId, mono: true },
    { id: 'commit', label: 'Pinned to commit', value: model.commit.slice(0, 10), mono: true, href: `${model.source}/tree/${model.commit}` },
    { id: 'size', label: 'Size', value: `${total}, ${count(model.bytes.total)} bytes` },
    { id: 'quantization', label: 'Precision', value: `${model.precision} (${model.quantization})` },
    {
      id: 'cache', label: 'In this browser’s cache',
      ...(simulated ? { value: null, why: 'Simulated engine. No files were stored.' }
        : stored === undefined ? { value: null, why: 'Not checked yet.' }
          : { value: stored >= model.bytes.total ? `Complete, ${total}` : stored ? `${formatBytes(stored)} of ${total}` : 'Nothing yet' }),
    },
    {
      id: 'load', label: 'Last start took',
      ...(simulated ? { value: null, why: 'Simulated engine. Nothing was loaded.' }
        : state.loadMs === null ? { value: null, why: 'Not started in this tab.' }
          : { value: `${seconds(state.loadMs / 1000)}, ${state.loadedFrom === 'cache' ? 'from the cache' : 'download included'}` }),
    },
  ];
}

const NAMES = [['vendor', 'Vendor'], ['architecture', 'Architecture'], ['device', 'Device'], ['description', 'Description']] as const;

function processorReadings(processor: ProcessorFacts | null, model: ProcessorModel, threads: number | null): Reading[] {
  const { cores = null, memoryGB = null } = processor ?? {};
  return [
    { id: 'cpu', label: 'Runs on', value: 'Your processor', why: 'This browser offers no graphics adapter.' },
    { id: 'threads', label: 'Threads', value: threads === null ? null : String(threads), why: `${threads === null ? 'Known once the model runs. ' : ''}${cores ? `The browser reports ${cores} cores. ` : ''}LocalPad uses at most half of them, and never more than four.` },
    { id: 'build', label: 'Compiled for', value: model.build === 'main' ? 'Current browsers' : 'Older browsers', why: model.wasm },
    { id: 'memory', label: 'Memory the runtime holds', value: `About ${formatBytes(model.memory)}`, why: 'Measured when this model was pinned, not on your device.' },
    { id: 'ram', label: 'Memory of this device', value: memoryGB === null ? null : `${memoryGB} GB`, why: memoryGB === null ? 'This browser doesn’t tell pages.' : 'As the browser reports it, rounded.' },
  ];
}

function graphicsReadings(adapter: AdapterFacts | null, model: GraphicsModel): Reading[] {
  if (!adapter) return [{ id: 'gpu', label: 'Graphics adapter', value: null, why: 'This browser hasn’t named one.' }];
  const { limits } = adapter;
  return [
    ...NAMES.map(([key, label]) => ({ id: key, label, value: adapter[key] || null, why: 'Left blank by this browser.' })),
    { id: 'f16', label: '16-bit shaders', value: adapter.features.includes('shader-f16') ? 'Offered' : 'Not offered', why: model.requiresF16 ? 'This model needs them.' : 'This model works without them.' },
    { id: 'subgroups', label: 'Subgroups', value: adapter.features.includes('subgroups') ? 'Offered' : 'Not offered', why: 'WebLLM turns them on when it can.' },
    { id: 'binding', label: 'Largest piece a shader can use', value: formatBytes(limits.maxStorageBufferBindingSize), why: `${NEED(model.gpu.largestTensor.bytes)}. WebLLM uses up to ${formatBytes(usableBinding(adapter))} here.` },
    { id: 'buffer', label: 'Largest buffer', value: formatBytes(limits.maxBufferSize), why: NEED(RUNTIME_NEEDS.bufferLeast) },
    { id: 'workgroup', label: 'Shared shader memory', value: `${limits.maxComputeWorkgroupStorageSize / 1024} KB`, why: `Needs ${RUNTIME_NEEDS.workgroupStorage / 1024} KB` },
    { id: 'buffers', label: 'Buffers in one shader', value: count(limits.maxStorageBuffersPerShaderStage), why: `Needs ${RUNTIME_NEEDS.storageBuffers}` },
    { id: 'memory', label: 'Graphics memory', value: null, why: `Browsers don’t reveal it. WebLLM says this model needs about ${formatBytes(model.gpu.webllmNeedsMB * 1e6)}.` },
  ];
}
