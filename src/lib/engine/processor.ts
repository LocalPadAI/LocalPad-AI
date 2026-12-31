import type { ProcessorFacts } from './types';

/** Two tiny modules that only compile where the browser has the feature. wllama 4.1.0 asks with the same bytes. */
const wasm = (...body: number[]) => new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, ...body]);
const EXCEPTIONS = wasm(4, 1, 96, 0, 0, 3, 2, 1, 0, 10, 8, 1, 6, 0, 6, 64, 25, 11, 11);
const SIMD = wasm(5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11);
const RELAXED_SIMD = wasm(5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 15, 1, 13, 0, 65, 0, 253, 15, 65, 0, 253, 15, 253, 128, 2, 11);
const has = (feature: Uint8Array<ArrayBuffer>) => typeof WebAssembly !== 'undefined' && WebAssembly.validate(feature);

/**
 * wllama ships a second build for browsers without WebAssembly's stack switching or relaxed SIMD,
 * mostly older ones. This is the choice wllama makes, and tests/unit/processor.test.ts compares the two.
 * It is made here too, because the size of the download has to be right before the library is loaded.
 */
export function buildHere(): 'main' | 'compat' {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return 'main';
  const switching = Boolean((WebAssembly as { Suspending?: unknown }).Suspending);
  const firefox = /Firefox\/([0-9.]+)(?:\s|$)/.test(navigator.userAgent);
  return has(RELAXED_SIMD) && (switching || firefox) ? 'main' : 'compat';
}

const LOADING = 'localpad-processor-loading';
/**
 * A phone that runs out of memory closes or reloads the page and reports nothing. This mark, which a
 * normal end removes, is how the page can say afterwards what probably happened. It lasts as long as the tab.
 */
export const loadingMark = {
  set() {
    try { sessionStorage.setItem(LOADING, '1'); } catch { /* storage is blocked, so there is no message later */ }
    addEventListener('pagehide', loadingMark.clear);
  },
  clear() {
    try { sessionStorage.removeItem(LOADING); } catch { /* it was never set */ }
    removeEventListener('pagehide', loadingMark.clear);
  },
  left(): boolean {
    try { return sessionStorage.getItem(LOADING) !== null; } catch { return false; }
  },
};

export function lookAtProcessor(): ProcessorFacts {
  return {
    simd: has(SIMD) && has(EXCEPTIONS), cores: navigator.hardwareConcurrency || null,
    memoryGB: (navigator as { deviceMemory?: number }).deviceMemory ?? null, diedLoading: loadingMark.left(),
  };
}
