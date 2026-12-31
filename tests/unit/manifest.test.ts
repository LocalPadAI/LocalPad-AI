import { readFileSync } from 'node:fs';
import Ajv2020 from 'ajv/dist/2020';
import { describe, expect, it } from 'vitest';
import { FIXTURES } from '@/fixtures';
import { canonicalize, diffManifests, manifestDigest, normalizeText, parseManifest, parsePublishable, type Manifest } from '@/lib/manifest';
import { decodeBase58, encodeBase58, isAddress } from '@/lib/solana/base58';

const spec = (p: string) => JSON.parse(readFileSync(new URL(`../fixtures/spec/${p}`, import.meta.url), 'utf8'));
const lyra = spec('lyra.json') as Manifest;
const MINT = '9hHkb8oGLbcwWdXAGEAA2tEpkHQxQGWeCiXWe9LFpump';
const published = { ...lyra, network: 'devnet', mint: MINT, creator: MINT } as Manifest;
const schema = new Ajv2020({ strict: false }).compile(spec('manifest.schema.json'));

describe('manifest', () => {
  it('ships examples that match the supplied schema', () => {
    for (const f of FIXTURES) expect(schema(f.manifest), f.id).toBe(true);
    expect(FIXTURES[0]!.manifest.name).toBe(lyra.name);
  });

  it('agrees with the supplied schema on good and bad input', () => {
    const cases: unknown[] = [
      lyra, published, { ...lyra, extra: 1 }, { ...lyra, schemaVersion: 2 }, { ...lyra, revision: 0 }, { ...lyra, mint: MINT }, { ...published, mint: null },
      { ...lyra, name: 'x'.repeat(33) }, { ...lyra, symbol: 'x'.repeat(14) }, { ...lyra, starterPrompts: [] }, { ...lyra, capabilities: ['sign_transaction'] },
      { ...lyra, capabilities: ['draft_text', 'draft_text'] }, { ...lyra, runtimeProfile: 'huge-v9' }, { ...lyra, knowledge: [{ id: 'Bad Id', title: 'a', body: 'b' }] },
    ];
    for (const c of cases) expect(parseManifest(c).ok, JSON.stringify(c).slice(0, 80)).toBe(schema(c));
  });

  it('is stricter than the schema where the spec asks for it', () => {
    const twice = { ...lyra, knowledge: [lyra.knowledge[0], lyra.knowledge[0]] };
    expect(parseManifest(twice)).toEqual({ ok: false, errors: ['Two notes share an id'] });
    expect(parseManifest({ ...lyra, name: '   ' }).ok).toBe(false);
    expect(parseManifest({ ...lyra, name: 'Ly\u202era' }).ok).toBe(false);
    // 44 base58 characters that decode to 33 bytes
    expect(parseManifest({ ...published, mint: 'z'.repeat(44) }).ok).toBe(false);
    const big = Array.from({ length: 48 }, (_, i) => ({ id: `n${i}`, title: 't', body: 'x'.repeat(1700) }));
    expect(parseManifest({ ...lyra, knowledge: big })).toEqual({ ok: false, errors: ['The agent is larger than 64 KB'] });
  });

  it('rejects fixtures at publication', () => {
    expect(parsePublishable(lyra)).toEqual({ ok: false, errors: ['Example agents cannot be published'] });
    expect(parsePublishable(published).ok).toBe(true);
  });

  it('digests are stable across key order and change with any edit', async () => {
    const shuffled = Object.fromEntries(Object.entries(lyra).reverse()) as Manifest;
    expect(canonicalize(shuffled)).toBe(canonicalize(lyra));
    expect(await manifestDigest(shuffled)).toBe(await manifestDigest(lyra));
    expect(await manifestDigest({ ...lyra, revision: 2 })).not.toBe(await manifestDigest(lyra));
  });

  it('describes what changed between revisions', () => {
    const next = structuredClone(lyra);
    next.knowledge[1]!.body = next.knowledge[1]!.body.replace('Thursdays', 'Fridays');
    expect(diffManifests(lyra, next).map((c) => c.field)).toEqual(['Note: Office hours']);
  });

  it('normalizes text', () => {
    expect(normalizeText(' a\r\nb\u200b ')).toBe('a\nb');
  });
});

describe('addresses', () => {
  it('round-trips and checks decoded length', () => {
    expect(encodeBase58(decodeBase58(MINT)!)).toBe(MINT);
    expect(encodeBase58(new Uint8Array(32))).toBe('1'.repeat(32));
    expect(isAddress(MINT)).toBe(true);
    expect(isAddress('1'.repeat(33))).toBe(false);
    expect(isAddress(MINT.replace('9', '0'))).toBe(false);
  });
});
