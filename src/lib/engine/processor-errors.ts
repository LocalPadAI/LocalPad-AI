import { EngineError } from './types';

/** Turns whatever wllama, llama.cpp or the browser threw into something a person can act on. */
export function toProcessorError(cause: unknown): EngineError {
  if (cause instanceof EngineError) return cause;
  const text = cause instanceof Error || cause instanceof DOMException ? `${cause.name} ${cause.message}` : String(cause);
  if (/quota|storage is full/i.test(text)) return new EngineError('storage', 'The browser ran out of storage for the model.');
  if (/exceeds? the (available )?context|context size/i.test(text)) return new EngineError('too-long', 'That is too long for this model. Try a shorter question.');
  if (/does not support SIMD|does not support exception/i.test(text)) return new EngineError('no-simd', 'This browser can’t run the model on the processor. It lacks WebAssembly SIMD, which current browsers have.', false);
  if (/version_mismatch|does not match the expected version/i.test(text)) return new EngineError('integrity', 'The runtime and its compiled code come from two versions. Reload the page, then try again.');
  // llama.cpp says only that loading failed. The file was checked before, so memory is what is left.
  if (/out of memory|\boom\b|allocat|enlarge memory|Failed to load model|WebAssembly\.Memory|array buffer/i.test(text)) {
    return new EngineError('memory', 'The browser could not give the model enough memory. Close other tabs and programs, then try again.');
  }
  if (/fetch|network|load failed|ERR_/i.test(text)) return new EngineError('network', 'The model files could not be downloaded. Check your connection and try again.');
  if (/unloaded|not yet called|ABORT|RuntimeError|unreachable|worker failed/i.test(text)) return new EngineError('device-lost', 'The model stopped running on your processor, so it was unloaded.');
  return new EngineError('unknown', 'The model stopped unexpectedly.');
}
