import { describe, expect, it } from 'vitest';
import { cleanLink, cleanManifest, createDraft, draftSeed, exportDraft, exportName, importDraft, staleReason, toPreviewManifest, toPublishable, validateDraft } from '@/lib/draft';
import { fitWithin, sniffImage } from '@/lib/image';
import { LIMITS, parseManifest } from '@/lib/manifest';
import { retrieve } from '@/lib/retrieval';
import type { Draft } from '@/lib/store/db';

const MINT = '9hHkb8oGLbcwWdXAGEAA2tEpkHQxQGWeCiXWe9LFpump';
const lyra = () => createDraft('lyra', { now: 1 });
const edit = (d: Draft, patch: Partial<Draft['manifest']>): Draft => ({ ...d, manifest: { ...d.manifest, ...patch } });
const problemsAt = (d: Draft, field: string) => validateDraft(d).filter((p) => p.field === field).map((p) => p.message);

describe('starting a draft', () => {
  it('copies Lyra without sharing its notes', () => {
    const [a, b] = [lyra(), lyra()];
    a.manifest.knowledge[0]!.body = 'changed';
    expect(b.manifest.knowledge[0]!.body).not.toBe('changed');
    expect(a.id).not.toBe(b.id);
    expect(draftSeed(a.id)).toBe('lyra');
    expect(validateDraft(b)).toEqual([]);
    expect(b.step).toBe(2);
  });
  it('gives other templates their own rosette and only the fields left to write', () => {
    const d = createDraft('editor');
    expect(draftSeed(d.id)).toBe(d.id);
    expect(validateDraft(d).map((p) => p.field)).toEqual(['name', 'symbol']);
    expect(validateDraft(createDraft('guide')).map((p) => p.field)).toEqual(['name', 'symbol']);
    expect(validateDraft(createDraft('blank')).map((p) => p.field)).toEqual(['name', 'symbol', 'role', 'instructions', 'prompt-0']);
  });
  it('attaches a mint only when it is an address', () => {
    expect(createDraft('blank', { mint: MINT }).target).toEqual({ kind: 'existing', network: 'mainnet-beta', mint: MINT });
    expect(createDraft('blank', { mint: 'nope' }).target).toEqual({ kind: 'new' });
  });
});

describe('validation', () => {
  it('counts characters and UTF-8 bytes', () => {
    expect(problemsAt(edit(lyra(), { name: 'a'.repeat(32) }), 'name')).toEqual([]);
    expect(problemsAt(edit(lyra(), { name: 'a'.repeat(33) }), 'name')[0]).toContain('33 characters');
    expect(problemsAt(edit(lyra(), { name: 'é'.repeat(20) }), 'name')[0]).toContain('40 bytes');
    expect(problemsAt(edit(lyra(), { symbol: 'é'.repeat(7) }), 'symbol')[0]).toContain('14 bytes');
    expect(problemsAt(edit(lyra(), { symbol: 'LY RA' }), 'symbol')).toEqual(['Remove the spaces from the symbol.']);
    expect(problemsAt(edit(lyra(), { symbol: '$LYRA' }), 'symbol')).toEqual([]);
  });
  it('checks the mint, the links and the notes', () => {
    const existing: Draft = { ...lyra(), target: { kind: 'existing', network: 'devnet', mint: MINT.slice(0, -4) } };
    expect(problemsAt(existing, 'mint')).toHaveLength(1);
    expect(problemsAt({ ...lyra(), links: { website: 'http://example.com', x: '', telegram: '' } }, 'website')).toHaveLength(1);
    expect(problemsAt(edit(lyra(), { knowledge: [{ id: 'a', title: 'T', body: '  ' }] }), 'note-body-a')).toEqual(['Write the note’s text.']);
    const big = Array.from({ length: 48 }, (_, i) => ({ id: `n${i}`, title: `Note ${i}`, body: 'x'.repeat(LIMITS.noteBody) }));
    expect(problemsAt(edit(lyra(), { knowledge: big }), 'add-note')[0]).toContain('64 KB');
    expect(problemsAt(edit(lyra(), { starterPrompts: ['Same', 'Same '] }), 'prompt-1')).toHaveLength(1);
    expect(problemsAt(edit(lyra(), { capabilities: [] }), 'can-search_notes')).toHaveLength(1);
  });
  it('turns handles into links and refuses other schemes and hosts', () => {
    expect(cleanLink('x', '@localpad')).toEqual({ url: 'https://x.com/localpad' });
    expect(cleanLink('telegram', 't.me/localpad')).toEqual({ url: 'https://t.me/localpad' });
    expect(cleanLink('website', 'example.com')).toEqual({ url: 'https://example.com/' });
    for (const bad of ['javascript:alert(1)', 'data:text/html,x', 'https://user:pw@example.com', 'https://localhost']) expect(cleanLink('website', bad)).toHaveProperty('error');
    expect(cleanLink('x', 'https://example.com/x')).toHaveProperty('error');
  });
});

describe('manifests made from a draft', () => {
  it('previews a half written draft', () => {
    const d = edit(createDraft('blank'), { knowledge: [{ id: 'a', title: '', body: ' Open at 9:00. ' }, { id: 'b', title: 'Empty', body: '' }], starterPrompts: ['Hi', 'Hi ', ''] });
    const m = toPreviewManifest(d, 3);
    expect(m).toMatchObject({ revision: 3, name: 'Your agent', network: 'fixture', mint: null, starterPrompts: ['Hi'], knowledge: [{ id: 'a', title: 'Untitled note', body: 'Open at 9:00.' }] });
  });
  it('answers Friday only after the note says Friday', () => {
    const d = lyra();
    const tested = toPreviewManifest(d, 1);
    const edited = edit(d, { knowledge: d.manifest.knowledge.map((n) => ({ ...n, body: n.body.replace('Thursdays', 'Fridays') })) });
    const now = toPreviewManifest(edited, 2);
    expect(staleReason(tested, now)).toBe('notes');
    expect(retrieve(tested, 'When are office hours?')[0]!.text).toContain('Thursdays');
    expect(retrieve(now, 'When are office hours?')[0]!.text).toContain('Fridays');
  });
  it('knows which edits can change an answer', () => {
    const d = lyra();
    const tested = toPreviewManifest(d);
    expect(staleReason(tested, toPreviewManifest(edit(d, { starterPrompts: ['Something else'] })))).toBeNull();
    expect(staleReason(tested, toPreviewManifest(edit(d, { instructions: `${d.manifest.instructions}  ` })))).toBeNull();
    expect(staleReason(tested, toPreviewManifest(edit(d, { instructions: 'Reply in French.' })))).toBe('settings');
    expect(staleReason(tested, toPreviewManifest(edit(d, { capabilities: ['search_notes'] })))).toBe('settings');
  });
  it('binds the network, mint, creator and revision only at publication', () => {
    const done = toPublishable(lyra(), 'devnet', MINT, MINT, 2);
    expect(done.ok && done.manifest).toMatchObject({ network: 'devnet', mint: MINT, creator: MINT, revision: 2 });
    expect(toPublishable(lyra(), 'devnet', 'bad', MINT, 1).ok).toBe(false);
    expect(toPublishable(createDraft('blank'), 'devnet', MINT, MINT, 1).ok).toBe(false);
    expect(parseManifest(cleanManifest(lyra())).ok).toBe(true);
  });
});

describe('export and import', () => {
  const file = (d: Draft, image: string | null = null) => JSON.stringify(exportDraft(d, image));
  it('round-trips a draft under a new id', () => {
    const d: Draft = { ...lyra(), description: 'A club', imageId: 'secret-device-id', links: { website: 'https://example.com', x: '@a', telegram: '' } };
    const text = file(d, 'data:image/webp;base64,AAAA');
    expect(text).not.toContain(d.id);
    expect(text).not.toContain('secret-device-id');
    const back = importDraft(text, 5);
    if (!back.ok) throw new Error(back.errors.join());
    expect(back.draft.id).not.toBe(d.id);
    expect(back.draft).toMatchObject({ manifest: d.manifest, description: 'A club', links: d.links, imageId: null, createdAt: 5 });
    expect(back.image).toBe('data:image/webp;base64,AAAA');
    expect(draftSeed(back.draft.id)).toBe('lyra');
    expect(exportName(d)).toBe('lyra.localpad.json');
  });
  it('keeps an unfinished draft', () => {
    expect(importDraft(file(createDraft('blank'))).ok).toBe(true);
  });
  it('explains a file it cannot use', () => {
    const errors = (text: string) => { const r = importDraft(text); return r.ok ? [] : r.errors; };
    expect(errors('{')[0]).toContain('not valid JSON');
    expect(errors('[]')[0]).toContain('not a LocalPad draft');
    expect(errors(JSON.stringify({ format: 'localpad-draft/9' }))[0]).toContain('different version');
    const bad = (change: (e: ReturnType<typeof exportDraft>) => unknown) => errors(JSON.stringify(change(exportDraft(lyra(), null))));
    expect(bad((e) => ({ ...e, draft: { ...e.draft, manifest: { ...e.draft.manifest, capabilities: ['sign_transaction'] } } }))[0]).toContain('ability');
    expect(bad((e) => ({ ...e, draft: { ...e.draft, manifest: { ...e.draft.manifest, mint: MINT } } }))[0]).toContain('mint');
    expect(bad((e) => ({ ...e, image: 'https://example.com/a.png' }))[0]).toContain('image');
    expect(bad((e) => ({ ...e, extra: 1 }))).toHaveLength(1);
    expect(errors(`"${'x'.repeat(3 * 1024 * 1024)}"`)[0]).toContain('3 MB');
  });
});

describe('images', () => {
  it('trusts bytes, not names', () => {
    const bytes = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0));
    expect(sniffImage(bytes('\x89PNG\r\n\x1a\n....'))).toBe('png');
    expect(sniffImage(bytes('RIFF....WEBP'))).toBe('webp');
    expect(sniffImage(bytes('GIF89a......'))).toBe('gif');
    expect(sniffImage(bytes('<svg xmlns=""'))).toBeNull();
    expect(fitWithin(2000, 1000, 512)).toEqual({ width: 512, height: 256 });
    expect(fitWithin(40, 20, 512)).toEqual({ width: 40, height: 20 });
  });
});
