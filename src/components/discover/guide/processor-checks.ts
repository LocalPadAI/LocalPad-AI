import { LEAST_MEMORY_GB } from '@/lib/engine/compat';
import type { EngineState } from '@/lib/engine/host';
import { formatBytes, type ProcessorModel } from '@/lib/engine/profiles';

export type Check = { name: string; state: 'yes' | 'no' | 'unknown'; value: string; detail: string };
const bytes = (n: number) => formatBytes(n).replace(' ', '\u00a0');

/** What /device lists where no graphics adapter is offered. The model needs none of the graphics rows here, so they never count against the browser. */
export function processorChecks(engine: EngineState, model: ProcessorModel): Check[] {
  const { processor, storage } = engine;
  const webgpu = engine.models?.['compact-v1'].problem?.code !== 'no-webgpu';
  const memory = processor?.memoryGB ?? null;
  const free = storage && Math.max(0, storage.quota - storage.usage);
  const missing = model.bytes.total - (engine.models?.[model.profile].stored ?? 0);
  return [
    { name: 'Secure page', state: 'yes', value: 'Yes', detail: 'Browsers only allow local AI on https pages.' },
    { name: 'WebGPU', state: 'unknown', value: webgpu ? 'Available' : 'Not offered here', detail: 'Lets a web page use the graphics chip. Without it the model runs on the processor.' },
    { name: 'Graphics adapter', state: 'unknown', value: webgpu ? 'None found' : 'Not checked', detail: 'The model is faster with one, but it isn’t needed.' },
    { name: 'WebAssembly SIMD', state: processor?.simd ? 'yes' : 'no', value: processor?.simd ? 'Supported' : 'Not supported', detail: 'Lets the processor work on several numbers at once. The model needs it.' },
    {
      name: 'Memory of this device', state: memory === null ? 'unknown' : memory < LEAST_MEMORY_GB ? 'no' : 'yes', value: memory === null ? 'Not reported' : `${memory}\u00a0GB`,
      detail: `${memory === null ? 'This browser doesn’t say.' : 'As the browser reports it, rounded.'} The model takes about ${bytes(model.memory)} while it runs, and only starting it shows whether that fits.`,
    },
    {
      name: 'Storage free for this site', state: free === null ? 'unknown' : missing <= 0 || free >= missing ? 'yes' : 'no', value: free === null ? 'Not reported' : `About ${bytes(free)}`,
      detail: missing <= 0 ? 'An estimate from the browser. The model is already here.' : `An estimate from the browser. ${bytes(missing)} of the model is still to download.`,
    },
  ];
}
