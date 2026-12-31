import echo from './echo.json';
import folio from './folio.json';
import lyra from './lyra.json';
import tide from './tide.json';
import { parseManifest, type Manifest } from '@/lib/manifest';

export type FixtureId = 'lyra' | 'tide' | 'echo' | 'folio';
export type Fixture = { id: FixtureId; job: string; manifest: Manifest };

function load(id: FixtureId, job: string, raw: unknown): Fixture {
  const parsed = parseManifest(raw);
  if (!parsed.ok) throw new Error(`Example ${id} is not valid: ${parsed.errors.join(', ')}`);
  return { id, job, manifest: parsed.manifest };
}

/** Example agents. They have no mint, live in their own namespace and are never shown as published. */
export const FIXTURES: readonly Fixture[] = [
  load('lyra', 'Drafts community updates', lyra),
  load('tide', 'Explains token mechanics', tide),
  load('echo', 'Answers community questions', echo),
  load('folio', 'Organizes project notes', folio),
];

export const LYRA = FIXTURES[0]!;

export function getFixture(id: string): Fixture | undefined {
  return FIXTURES.find((f) => f.id === id);
}
