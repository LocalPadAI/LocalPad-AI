import { afterEach, describe, expect, it, vi } from 'vitest';
import { threadsFor } from '@/lib/engine/processor-threads';
import { beforeWorker } from '@/lib/engine/start-worker';

describe('how many threads the processor gets', () => {
  const desktop = 'Mozilla/5.0 (X11; Linux x86_64) Chrome/159.0 Safari/537.36';
  it('is half the cores, from one to four', () => {
    expect([undefined, 1, 2, 4, 6, 8, 32].map((n) => threadsFor(n, desktop, true))).toEqual([1, 1, 1, 2, 3, 4, 4]);
  });
  it('is one without shared memory, and on a phone', () => {
    expect(threadsFor(8, desktop, false)).toBe(1);
    expect(threadsFor(8, 'Mozilla/5.0 (Linux; Android 16) Chrome/159.0 Mobile Safari/537.36', true)).toBe(1);
  });
});

describe('before a model starts', () => {
  afterEach(() => vi.unstubAllGlobals());
  const visit = (scriptURL: string | null, isolated = true, onLine = true) => {
    const offline = Object.assign(new EventTarget(), {
      controller: scriptURL && { scriptURL },
      register: vi.fn(async () => { offline.dispatchEvent(new Event('controllerchange')); }),
    });
    vi.stubGlobal('navigator', { serviceWorker: offline, onLine });
    vi.stubGlobal('crossOriginIsolated', isolated);
    return offline.register;
  };
  it('replaces the offline worker of an older version, and waits for the new one', async () => {
    const register = visit('https://site.test/sw.js?build=old');
    await beforeWorker('new');
    expect(register).toHaveBeenCalledWith('/sw.js?build=new', { updateViaCache: 'none' });
  });
  it('leaves everything else alone', async () => {
    for (const register of [visit('https://site.test/sw.js?build=new'), visit(null)]) { await beforeWorker('new'); expect(register).not.toHaveBeenCalled(); }
    for (const [isolated, onLine] of [[false, true], [true, false]] as const) {
      const register = visit('https://site.test/sw.js?build=old', isolated, onLine);
      await beforeWorker('new');
      expect(register).not.toHaveBeenCalled();
    }
  });
});
