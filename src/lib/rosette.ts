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

/** Petal and tint pairs stay inside the pearl to rose range of the brand. */
const TINTS: readonly (readonly [string, string])[] = [
  ['#e9c1be', '#d9a9b2'], ['#ffdeb4', '#ba779c'], ['#f6e3c8', '#d8b08d'], ['#efcfd8', '#a98bb8'], ['#f3d9b0', '#c98f86'], ['#dccbe0', '#9a7fae'],
];

export type RosetteShape = { petals: number; rx: number; ry: number; offset: number; tilt: number; inner: { petals: number; rx: number; ry: number } | null; tint: readonly [string, string] };

export function rosetteFor(seed: string): RosetteShape {
  // Lyra is the brand's own example and keeps the rosette drawn in the reference.
  if (seed === 'lyra') return { petals: 18, rx: 5, ry: 14, offset: 10, tilt: 20, inner: null, tint: TINTS[0]! };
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
