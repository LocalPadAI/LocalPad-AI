import 'fake-indexeddb/auto';
import { openDB } from 'idb';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getFixture } from '@/fixtures';
import { createDraft, exportDraft, importDraft } from '@/lib/draft';
import { retrieve, sentences } from '@/lib/retrieval';

const memory = new Map<string, string>();
vi.stubGlobal('localStorage', { getItem: (k: string) => memory.get(k) ?? null, setItem: (k: string, v: string) => void memory.set(k, v), removeItem: (k: string) => void memory.delete(k) });
/** One browser tab: its own copy of every module, the same IndexedDB and local storage. */
async function tab() {
  vi.resetModules();
  const files = await import('@/components/studio/files');
  const { store } = await import('@/lib/store/db');
  return { ...files, store };
}
const later = <T>(p: Promise<T>, ms = 500) => Promise.race([p, new Promise<'hung'>((r) => setTimeout(() => r('hung'), ms))]);
beforeEach(() => memory.clear());

describe('erasing', () => {
  it('an erased draft does not come back from local storage', async () => {
    const a = await tab(); const d = createDraft('lyra'); await a.saveDraft(d);
    a.keepForReload({ ...d, updatedAt: d.updatedAt + 1 }); // the tab closed in the middle of an edit
    const b = await tab(); // Device settings, opened directly
    for (const x of await b.store.drafts.list()) await b.store.drafts.remove(x.id); // "Erase drafts"
    expect(await (await tab()).loadDraft(d.id)).toBeNull();
  });
  it('an erased draft does not come back from this tab', async () => {
    const a = await tab(); const d = createDraft('lyra'); await a.saveDraft(d);
    await a.store.clearAll(); // "Erase everything", same tab
    expect(await a.loadDraft(d.id)).toBeNull(); // then Back to the draft's address
  });
});

describe('storage trouble', () => {
  it('an image that could not be kept is not reported as saved', async () => {
    const a = await tab();
    vi.spyOn(a.store.images, 'put').mockRejectedValue(new DOMException('full', 'QuotaExceededError'));
    const imageId = await a.saveImage({ blob: new Blob(['x']), width: 1, height: 1 });
    const d = { ...createDraft('lyra'), imageId };
    const saved = await a.saveDraft(d); // useDraft shows "Saved on this device" for true
    const after = await (await tab()).loadImage(imageId);
    expect({ saved, kept: after !== null }).not.toEqual({ saved: true, kept: false });
  });
  it('an open tab does not block a later database version', async () => {
    const a = await tab(); await a.store.drafts.list();
    const next = later(openDB('localpad', 2, { upgrade() {} }));
    const db = await next;
    if (db !== 'hung') db.close();
    expect(db).not.toBe('hung');
  });
});

describe('export', () => {
  it.each([['a long note', { knowledge: [{ id: 'a', title: 'Docs', body: 'x'.repeat(20_001) }] }], ['long instructions', { instructions: 'x'.repeat(20_001) }], ['a pasted name', { name: 'x'.repeat(401) }]])('a draft with %s can be read back', (_l, patch) => {
    const d = createDraft('lyra'); const long = { ...d, manifest: { ...d.manifest, ...patch } };
    const r = importDraft(JSON.stringify(exportDraft(long, null)));
    expect(r.ok ? [] : r.errors).toEqual([]);
  });
});

describe('retrieval', () => {
  const lyra = getFixture('lyra')!.manifest;
  it('answers a question made of the words in the token name', () => {
    const m = { ...lyra, name: 'Office Hours', symbol: 'HOURS' };
    expect(retrieve(m, 'When are office hours?').map((e) => e.noteId)).toEqual(['hours']);
  });
  it('finds a Chinese or Japanese note', () => {
    const m = { ...lyra, name: 'Zhu', symbol: 'ZHU', knowledge: [{ id: 'a', title: '开放时间', body: '开放时间是每周四下午五点。' }, { id: 'b', title: '规则', body: '请保持友善。' }] };
    expect(retrieve(m, '开放时间是什么时候').map((e) => e.noteId)).toEqual(['a']);
    const ja = { ...m, knowledge: [{ id: 'a', title: '営業時間', body: '営業時間は木曜日の午後五時からです。' }, { id: 'b', title: '規則', body: '親切にしてください。' }] };
    expect(retrieve(ja, '営業時間はいつですか').map((e) => e.noteId)).toEqual(['a']);
    expect(retrieve(ja, '価格はいくらですか')).toEqual([]);
  });
  it('is quick on hostile notes', () => {
    for (const s of ['.'.repeat(1800), 'a.'.repeat(900), '. '.repeat(900), `a${'.'.repeat(1700)}b`, `a.${' '.repeat(1797)}`, `${'a. '.repeat(600)}`]) { const t = performance.now(); sentences(s); expect(performance.now() - t).toBeLessThan(200); }
  });
});
