import { lookAtProcessor } from './processor';
import type { AdapterFacts, DeviceFacts } from './types';

/** Asks the browser what this device offers, in the way WebLLM will ask later. Downloads nothing. */
export async function lookAtDevice(): Promise<DeviceFacts> {
  const estimate = await navigator.storage?.estimate?.().catch(() => null);
  const storage = estimate?.quota ? { usage: estimate.usage ?? 0, quota: estimate.quota } : null;
  const facts: DeviceFacts = { secure: isSecureContext, webgpu: Boolean(navigator.gpu), adapter: null, storage, processor: lookAtProcessor() };
  if (!facts.secure || !facts.webgpu) return facts;
  const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' }).catch(() => null);
  return adapter ? { ...facts, adapter: describe(adapter) } : facts;
}

function describe({ info, features, limits: l }: GPUAdapter): AdapterFacts {
  return {
    vendor: info?.vendor ?? '', architecture: info?.architecture ?? '', device: info?.device ?? '', description: info?.description ?? '',
    features: [...features].sort(),
    limits: {
      maxBufferSize: l.maxBufferSize, maxStorageBufferBindingSize: l.maxStorageBufferBindingSize, maxComputeWorkgroupStorageSize: l.maxComputeWorkgroupStorageSize,
      maxStorageBuffersPerShaderStage: l.maxStorageBuffersPerShaderStage, maxComputeInvocationsPerWorkgroup: l.maxComputeInvocationsPerWorkgroup,
    },
  };
}
