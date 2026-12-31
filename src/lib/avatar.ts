import type { FixtureId } from '@/fixtures';

/** The supplied artwork of the four example agents, by seed. A changed picture needs a new file name, because these are cached for good. */
const AVATAR_FILES: Readonly<Record<FixtureId, string>> = {
  lyra: 'Mono-Lyra.svg', tide: 'Mono-Tide.svg', echo: 'Mono-Echo.svg', folio: 'Mono-Folio.svg',
};

/** The file name, or null for every agent whose rosette is drawn from its seed. */
export const avatarFile = (seed: string): string | null => (Object.hasOwn(AVATAR_FILES, seed) ? AVATAR_FILES[seed as FixtureId] : null);
export const avatarFor = (seed: string): string | null => {
  const file = avatarFile(seed);
  return file && `/brand/agents/${file}`;
};
