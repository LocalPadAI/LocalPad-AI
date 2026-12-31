const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Deletes every cache whose name matches, and looks again until none is left. Chromium can list a
 * cache again a moment after it was deleted, when a file was still being written to it.
 */
export async function dropCaches(matches: (name: string) => boolean): Promise<void> {
  if (typeof caches === 'undefined') return;
  let quiet = 0;
  for (let i = 0; i < 25 && quiet < 2; i++) {
    const left = (await caches.keys()).filter(matches);
    await Promise.all(left.map((name) => caches.delete(name)));
    quiet = left.length ? 0 : quiet + 1;
    if (quiet < 2) await wait(80);
  }
  if (quiet < 2) throw new Error('A cache could not be deleted.');
}
