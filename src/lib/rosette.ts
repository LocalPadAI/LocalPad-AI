/** FNV-1a with a final mix: small, stable, and spread out for seeds that differ by one character. */
export function hashSeed(seed: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 0x01000193);
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}

export function seededRandom(seed: number): () => number {
  let s = seed % 2147483647 || 57;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

/** Petal and tint pairs are light greys. */
const TINTS: readonly (readonly [string, string])[] = [
  ['#cccccc', '#ababab'], ['#f4f4f4', '#808080'], ['#f7f7f7', '#acacac'], ['#e2e2e2', '#898989'], ['#e9e9e9', '#909090'], ['#d6d6d6', '#7d7d7d'],
];

export type RosetteShape = { petals: number; rx: number; ry: number; offset: number; tilt: number; inner: { petals: number; rx: number; ry: number } | null; tint: readonly [string, string] };

export function rosetteFor(seed: string): RosetteShape {
  const r = seededRandom(hashSeed(seed));
  r();
  const petals = 9 + Math.floor(r() * 16);
  const rx = 1.8 + r() * (petals > 18 ? 3.6 : 6.6);
  const ry = 11 + r() * 4;
  return {
    petals, rx, ry, offset: 24.6 - ry - 0.4 - r() * 1.6, tilt: r() * 62,
    inner: r() > 0.5 ? { petals: 6 + Math.floor(r() * 8), rx: 1.4 + r() * 2.4, ry: 5 + r() * 3.4 } : null,
    tint: TINTS[Math.floor(r() * TINTS.length)]!,
  };
}
