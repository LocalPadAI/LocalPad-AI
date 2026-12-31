import { EngineError } from './types';

/** Turns whatever WebLLM or the browser threw into something a person can act on. */
export function toEngineError(cause: unknown): EngineError {
  if (cause instanceof EngineError) return cause;
  const text = cause instanceof Error ? `${cause.name} ${cause.message}` : String(cause);
  if (/ShaderF16/i.test(text)) return new EngineError('no-f16', 'This graphics adapter lacks 16-bit shader support, which this model needs.', false);
  if (/WebGPUNotAvailable|WebGPUNotFound|Unable to find a compatible GPU/i.test(text)) return new EngineError('no-adapter', 'No graphics adapter is available to this browser.', false);
  if (/integrity/i.test(text)) return new EngineError('integrity', 'A model file did not match its published checksum, so it was not used.');
  if (/quota|storage is full/i.test(text)) return new EngineError('storage', 'The browser ran out of storage for the model.');
  if (/ContextWindowSizeExceeded|prompt tokens exceed/i.test(text)) return new EngineError('too-long', 'That is too long for this model. Try a shorter question.');
  if (/device was lost|device lost|DeviceLost|external Instance|ModelNotLoaded/i.test(text)) return new EngineError('device-lost', 'The graphics device stopped responding, so the model was unloaded.');
  if (/out of memory|OOM|allocation|createBuffer/i.test(text)) return new EngineError('memory', 'There was not enough graphics memory to load the model.');
  if (/fetch|network|load failed|cache\.add|ERR_/i.test(text)) return new EngineError('network', 'The model files could not be downloaded. Check your connection and try again.');
  return new EngineError('unknown', 'The model stopped unexpectedly.');
}
