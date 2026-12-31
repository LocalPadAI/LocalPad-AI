import { isModelCached } from './cache';
import type { ModelProfile } from './profiles';
import { EngineError, type ProbeResult } from './types';

/** What WebLLM asks the adapter for. Below this the model cannot be bound. */
const MIN_STORAGE_BINDING = 128 * 1024 * 1024;

/**
 * A provisional check. Passing it does not prove the model fits: only a real load does that, and
 * the engine reports the failure if allocation or the device is lost.
 */
export async function probeWebGPU(profile: ModelProfile): Promise<ProbeResult> {
  const cached = await isModelCached(profile).catch(() => false);
  const fail = (error: EngineError): ProbeResult => ({ ok: false, error, cached });
  if (!isSecureContext) return fail(new EngineError('insecure', 'Local AI needs an https page.', false));
  if (!navigator.gpu) return fail(new EngineError('no-webgpu', 'This browser does not offer WebGPU.', false));
  const adapter = await navigator.gpu.requestAdapter().catch(() => null);
  if (!adapter) return fail(new EngineError('no-adapter', 'No graphics adapter is available to this browser.', false));
  const shaderF16 = adapter.features.has('shader-f16');
  if (profile.requiresF16 && !shaderF16) return fail(new EngineError('no-f16', 'This graphics adapter lacks 16-bit shader support, which this model needs.', false));
  if (adapter.limits.maxStorageBufferBindingSize < MIN_STORAGE_BINDING) return fail(new EngineError('limits', 'This graphics adapter cannot hold buffers large enough for the model.', false));
  const estimate = await navigator.storage?.estimate?.().catch(() => null);
  const storage = estimate?.quota ? { usage: estimate.usage ?? 0, quota: estimate.quota } : null;
  if (!cached && storage && storage.quota - storage.usage < profile.bytes.total * 1.05) {
    return fail(new EngineError('storage', 'This browser does not have enough free storage for the model.'));
  }
  return { ok: true, device: { vendor: adapter.info?.vendor ?? '', architecture: adapter.info?.architecture ?? '', shaderF16 }, cached, storage };
}
