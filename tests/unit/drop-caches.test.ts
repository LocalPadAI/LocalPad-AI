import { afterEach, expect, it, vi } from 'vitest';
import { dropCaches } from '@/lib/drop-caches';

afterEach(() => vi.unstubAllGlobals());

/** A cache store whose `stubborn` caches come back that many times after they were deleted. */
function store(names: string[], stubborn = 0) {
  const here = new Set(names);
  let left = stubborn;
  vi.stubGlobal('caches', {
    keys: async () => [...here],
    delete: async (name: string) => { here.delete(name); if (left-- > 0) setTimeout(() => here.add(name), 20); return true; },
  });
  return here;
}

it('deletes the caches that match and leaves the others', async () => {
  const here = store(['mine-a', 'mine-b', 'other']);
  await dropCaches((n) => n.startsWith('mine-'));
  expect([...here]).toEqual(['other']);
});

it('deletes a cache again when the browser brings it back', async () => {
  const here = store(['mine'], 3);
  await dropCaches((n) => n === 'mine');
  expect([...here]).toEqual([]);
});

it('says so when a cache never goes', async () => {
  store(['mine'], Infinity);
  await expect(dropCaches((n) => n === 'mine')).rejects.toThrow('could not be deleted');
});
