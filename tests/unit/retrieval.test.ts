import { describe, expect, it } from 'vitest';
import { getFixture, LYRA } from '@/fixtures';
import type { Manifest } from '@/lib/manifest';
import { chunkManifest, conflicting, quoteFor, retrieve, sentences, unsupportedFacts } from '@/lib/retrieval';

const lyra = LYRA.manifest;
const ids = (m: Manifest, q: string) => retrieve(m, q).map((e) => e.noteId);

describe('retrieval', () => {
  it.each([
    ['lyra', 'When are office hours?', 'hours'],
    ['lyra', 'What time is writing feedback?', 'hours'],
    ['lyra', 'How long should my draft be?', 'hours'],
    ['lyra', 'What should I bring?', 'hours'],
    ['lyra', 'How do I introduce myself?', 'welcome'],
    ['tide', 'What is a mint address?', 'mint-address'],
    ['tide', 'Can two tokens share a ticker?', 'tickers'],
    ['tide', 'What does revoked mint authority mean?', 'authority'],
    ['echo', 'How do I join a translation round?', 'rounds'],
    ['echo', 'Which languages are open?', 'languages'],
    ['echo', 'Can I approve my own page?', 'review'],
    ['folio', 'Which file format did we choose?', 'decisions'],
    ['folio', 'What is still undecided?', 'open'],
    ['folio', 'When does the archive open?', 'opening'],
  ])('%s: "%s" finds %s first', (agent, question, note) => {
    expect(ids(getFixture(agent)!.manifest, question)[0]).toBe(note);
  });

  it.each([
    ['lyra', 'What changed this week?'],
    ['lyra', 'Who founded Lyra?'],
    ['lyra', 'What is the price of the token?'],
    ['lyra', 'Which languages are open?'],
    ['tide', 'When are office hours?'],
    ['echo', 'When are office hours?'],
    ['folio', 'When are office hours?'],
    ['folio', 'Will the token go up?'],
    ['echo', 'hello'],
    ['lyra', '???'],
  ])('%s has nothing for "%s"', (agent, question) => {
    expect(ids(getFixture(agent)!.manifest, question)).toEqual([]);
  });

  it('returns at most three excerpts and tags them with the revision', () => {
    const many: Manifest = { ...lyra, revision: 7, knowledge: Array.from({ length: 9 }, (_, i) => ({ id: `h${i}`, title: `Office hours ${i}`, body: 'Office hours are open.' })) };
    const found = retrieve(many, 'office hours');
    expect(found).toHaveLength(3);
    expect(found.every((e) => e.revision === 7)).toBe(true);
  });

  it('a changed note changes the evidence', () => {
    const friday: Manifest = { ...lyra, revision: 2, knowledge: lyra.knowledge.map((n) => ({ ...n, body: n.body.replace('Thursdays', 'Fridays') })) };
    const q = 'When are office hours?';
    expect(quoteFor(q, retrieve(lyra, q)[0]!)).toBe('Writing feedback takes place on Thursdays at 17:00 UTC.');
    expect(quoteFor(q, retrieve(friday, q)[0]!)).toBe('Writing feedback takes place on Fridays at 17:00 UTC.');
  });

  it('excerpts point at their exact place in the note', () => {
    const long: Manifest = { ...lyra, knowledge: [{ id: 'long', title: 'Long', body: Array.from({ length: 30 }, (_, i) => `Sentence number ${i} is here.`).join(' ') }] };
    const chunks = chunkManifest(long);
    expect(chunks.length).toBeGreaterThan(1);
    for (const c of chunks) expect(long.knowledge[0]!.body.slice(c.start, c.end)).toBe(c.text);
  });

  it('keeps times and decimals inside one sentence', () => {
    expect(sentences('It opens at 9.30 in the hall. Bring 2 pens.').map((s) => s.text)).toEqual(['It opens at 9.30 in the hall.', 'Bring 2 pens.']);
  });

  it('flags days and numbers the notes never stated', () => {
    const found = retrieve(lyra, 'When are office hours?');
    expect(unsupportedFacts('Thursday at 17:00 UTC.', found)).toEqual([]);
    expect(unsupportedFacts('Friday at 18:00 UTC.', found)).toEqual(['friday', '18:00']);
  });

  it('notices two notes that disagree', () => {
    const both: Manifest = { ...lyra, knowledge: [...lyra.knowledge, { id: 'hours-old', title: 'Office hours', body: 'Writing feedback takes place on Mondays at 09:00 UTC.' }] };
    const q = 'When are office hours?';
    expect(conflicting(q, retrieve(both, q))).toBe(true);
    expect(conflicting(q, retrieve(lyra, q))).toBe(false);
  });
});
