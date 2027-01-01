import { describe, expect, it } from 'vitest';
import { getFixture, LYRA } from '@/fixtures';
import type { Manifest } from '@/lib/manifest';
import { chunkManifest, conflicting, quoteFor, retrieve, sentences, unsupportedFacts } from '@/lib/retrieval';

const lyra = LYRA.manifest;
const ids = (m: Manifest, q: string) => retrieve(m, q).map((e) => e.noteId);

describe('retrieval', () => {
  it.each([
    ['lyra', 'How much does the dev hold?', 'dev'],
    ['lyra', 'Is the dev wallet locked?', 'dev'],
    ['lyra', 'Can the dev mint more?', 'mint'],
    ['lyra', 'Who can mint more tokens?', 'mint'],
    ['lyra', 'Can anyone else read this chat?', 'chat'],
    ['lyra', 'How long is the liquidity locked?', 'liquidity'],
    ['lyra', 'How many tokens are there?', 'supply'],
    ['lyra', 'What is the total supply?', 'supply'],
    ['lyra', 'Is there a tax?', 'fees'],
    ['lyra', 'Who can read this chat?', 'chat'],
    ['lyra', 'Does my chat stay on my device?', 'chat'],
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
    ['lyra', 'Is there a listing date?'],
    ['lyra', 'Who founded Lyra?'],
    ['lyra', 'What is the price of the token?'],
    ['lyra', 'Which languages are open?'],
    ['tide', 'How much does the dev hold?'],
    ['echo', 'How much does the dev hold?'],
    ['folio', 'How much does the dev hold?'],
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
    const eight: Manifest = { ...lyra, revision: 2, knowledge: lyra.knowledge.map((n) => ({ ...n, body: n.body.replace('5%', '8%') })) };
    const q = 'How much does the dev hold?';
    expect(quoteFor(q, retrieve(lyra, q)[0]!)).toBe('The dev holds 5% of the supply, locked for 12 months.');
    expect(quoteFor(q, retrieve(eight, q)[0]!)).toBe('The dev holds 8% of the supply, locked for 12 months.');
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

  it('flags numbers the notes never stated', () => {
    const found = retrieve(lyra, 'How much does the dev hold?');
    expect(unsupportedFacts('5%, locked for 12 months.', found)).toEqual([]);
    expect(unsupportedFacts('7%, locked until Friday.', found)).toEqual(['friday', '7']);
  });

  it('notices two notes that disagree', () => {
    const both: Manifest = { ...lyra, knowledge: [{ id: 'a', title: 'Listing', body: 'The listing is on Thursday.' }, { id: 'b', title: 'Listing', body: 'The listing is on Monday.' }] };
    const q = 'When is the listing?';
    expect(conflicting(q, retrieve(both, q))).toBe(true);
    expect(conflicting(q, retrieve(lyra, q))).toBe(false);
  });
});
