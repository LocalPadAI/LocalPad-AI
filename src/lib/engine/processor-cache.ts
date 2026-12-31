import { dropCaches } from '../drop-caches';
import lock from './processor-lock.json';
import type { ProcessorModel } from './profiles';

/**
 * Where the model for the processor is kept: checked parts of one file, and the runtime's compiled
 * code. A part is put here only after its checksum matched, so whatever is here can be used.
 */
export const PROCESSOR_STORE = 'localpad-processor-model';
export const PART_BYTES = lock.partBytes;

export const partCount = (model: ProcessorModel) => Math.ceil(model.bytes.weights / PART_BYTES);
export const partSize = (model: ProcessorModel, i: number) => Math.min(PART_BYTES, model.bytes.weights - i * PART_BYTES);
/** An address in the store only. The commit is part of it, so a newer model never mixes with an older one. */
export const partKey = (model: ProcessorModel, i: number) => `${model.base}${model.file}?part=${i}`;
export const codeUrl = (model: ProcessorModel) => `${location.origin}/models/${model.wasm}?v=${encodeURIComponent(model.wasmIntegrity.slice(-12))}`;

async function keys(): Promise<Set<string>> {
  if (typeof caches === 'undefined' || !(await caches.has(PROCESSOR_STORE))) return new Set();
  return new Set((await (await caches.open(PROCESSOR_STORE)).keys()).map((r) => r.url));
}

export async function processorStored(model: ProcessorModel): Promise<number> {
  const here = await keys();
  let bytes = here.has(codeUrl(model)) ? model.bytes.wasm : 0;
  for (let i = 0; i < partCount(model); i++) if (here.has(partKey(model, i))) bytes += partSize(model, i);
  return bytes;
}
export const processorCached = async (model: ProcessorModel): Promise<boolean> => (await processorStored(model)) === model.bytes.total;

export async function removeProcessorFiles(): Promise<void> {
  await dropCaches((name) => name === PROCESSOR_STORE);
}
