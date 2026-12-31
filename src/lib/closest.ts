/** Edit distance with swapped neighbours, which is how addresses are usually mistyped. */
export function distance(a: string, b: string): number {
  let before: number[] = [];
  let last = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      const same = a[i - 1] === b[j - 1] ? 0 : 1;
      let d = Math.min(last[j]! + 1, row[j - 1]! + 1, last[j - 1]! + same);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d = Math.min(d, before[j - 2]! + 1);
      row.push(d);
    }
    before = last;
    last = row;
  }
  return last[b.length]!;
}

const tidy = (path: string) => path.toLowerCase().replace(/[-_\s]+/g, '-').replace(/\/+$/, '').replace(/^\/+/, '');

/** The page someone most likely meant, or null when nothing is close enough to suggest. */
export function closestPage<T extends { href: string }>(path: string, pages: readonly T[]): T | null {
  const typed = tidy(path.slice(0, 80));
  const end = typed.split('/').at(-1)!;
  if (!end) return null;
  let best: T | null = null;
  let least = Infinity;
  for (const page of pages) {
    const name = tidy(page.href);
    const short = name.split('/').at(-1)!;
    // The last part alone also counts, so /lyra finds /examples/lyra.
    const d = Math.min(distance(typed, name) / Math.max(name.length, 1), (distance(end, short) + 0.2) / Math.max(short.length, 1));
    if (d < least) { least = d; best = page; }
  }
  return least <= 0.36 ? best : null;
}
