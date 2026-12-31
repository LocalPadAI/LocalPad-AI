import { formatBytes, type GraphicsModel, type ModelProfile } from './profiles';
import { EngineError, type AdapterFacts, type DeviceFacts, type ProcessorFacts } from './types';

const MiB = 1024 * 1024;

/**
 * What WebLLM 0.2.89 asks a graphics adapter for before it loads any model. It is written in
 * detectGPUDevice in its bundled runtime, and tests/unit/engine.test.ts reads it there too. For the
 * two buffer sizes it asks for 1 GB and settles for less when the adapter cannot offer that.
 */
export const RUNTIME_NEEDS = {
  bufferWanted: 1024 * MiB, bufferLeast: 256 * MiB,
  bindingWanted: 1024 * MiB, bindingLeast: 128 * MiB,
  workgroupStorage: 32 * 1024,
  storageBuffers: 10,
} as const;

/** The largest piece of memory WebLLM can hand to a shader on this adapter. */
export function usableBinding(adapter: AdapterFacts): number {
  const { maxBufferSize, maxStorageBufferBindingSize } = adapter.limits;
  const step = (limit: number, wanted: number, least: number) => (limit >= wanted ? wanted : limit >= least ? least : 0);
  return Math.min(step(maxBufferSize, RUNTIME_NEEDS.bufferWanted, RUNTIME_NEEDS.bufferLeast), step(maxStorageBufferBindingSize, RUNTIME_NEEDS.bindingWanted, RUNTIME_NEEDS.bindingLeast));
}

/** The processor steps in only where the browser offers no graphics adapter at all. An https page comes first, for either. */
export const runsOn = (device: DeviceFacts): ModelProfile['runsOn'] => (device.secure && !device.adapter && device.processor ? 'processor' : 'graphics');

/** Below this the browser is likely to close the tab. Chrome rounds what it reports, so 4 can mean a little less. */
export const LEAST_MEMORY_GB = 4;
function processorProblem(memory: number, processor: ProcessorFacts | undefined): EngineError | null {
  if (processor && !processor.simd) return new EngineError('no-simd', 'This browser can’t run the model on the processor either. It lacks WebAssembly SIMD, which current browsers have.', false);
  if (processor?.memoryGB && processor.memoryGB < LEAST_MEMORY_GB) {
    return new EngineError('low-memory', `The model takes about ${once(memory)} of memory while it runs. This device reports ${processor.memoryGB} GB in all, and LocalPad doesn’t start it below ${LEAST_MEMORY_GB} GB, because the browser may close the page.`, false);
  }
  return null;
}

/** Room for the browser's own bookkeeping around the files. */
const MARGIN = 1.05;
const once = (bytes: number) => formatBytes(bytes);

/**
 * Whether this device can hold a model, as far as a page can tell in advance. Passing does not prove
 * that it fits: browsers do not reveal how much graphics memory is free, so only a real start does.
 */
export function whyNot(profile: ModelProfile, device: DeviceFacts, stored: number): EngineError | null {
  if (!device.secure) return new EngineError('insecure', 'Local AI needs an https page.', false);
  const problem = profile.runsOn === 'processor' ? processorProblem(profile.memory, device.processor) : graphicsProblem(profile, device);
  if (problem) return problem;
  const missing = Math.max(0, profile.bytes.total - stored);
  if (missing && device.storage) {
    const free = Math.max(0, device.storage.quota - device.storage.usage);
    if (free < missing * MARGIN) return new EngineError('storage', `${once(missing)} still has to be downloaded, and this browser reports ${once(free)} free for this site.`);
  }
  return null;
}

function graphicsProblem(profile: GraphicsModel, device: DeviceFacts): EngineError | null {
  if (!device.webgpu) return new EngineError('no-webgpu', 'This browser does not offer WebGPU.', false);
  const { adapter } = device;
  if (!adapter) return new EngineError('no-adapter', 'No graphics adapter is available to this browser.', false);
  if (profile.requiresF16 && !adapter.features.includes('shader-f16')) {
    return new EngineError('no-f16', 'This graphics adapter does not offer 16-bit shaders, and this model’s compiled code uses them.', false);
  }
  const { limits } = adapter;
  if (limits.maxComputeWorkgroupStorageSize < RUNTIME_NEEDS.workgroupStorage) {
    return new EngineError('limits', `WebLLM needs ${RUNTIME_NEEDS.workgroupStorage / 1024} KB of shared shader memory. This adapter offers ${Math.floor(limits.maxComputeWorkgroupStorageSize / 1024)} KB.`, false);
  }
  if (limits.maxStorageBuffersPerShaderStage < RUNTIME_NEEDS.storageBuffers) {
    return new EngineError('limits', `WebLLM uses ${RUNTIME_NEEDS.storageBuffers} buffers in one shader. This adapter allows ${limits.maxStorageBuffersPerShaderStage}.`, false);
  }
  const usable = usableBinding(adapter);
  if (!usable) return new EngineError('limits', 'This graphics adapter cannot hold buffers large enough for WebLLM.', false);
  if (profile.gpu.largestTensor.bytes > usable) {
    return new EngineError('limits', `One part of this model takes ${once(profile.gpu.largestTensor.bytes)}. On this adapter WebLLM can use ${once(usable)} at a time.`, false);
  }
  return null;
}
