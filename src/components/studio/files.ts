'use client';

import type { PreparedImage } from '@/lib/image';
import { store, type Draft, type StoredImage } from '@/lib/store/db';

/**
 * Drafts live in IndexedDB. A copy stays in this tab, so Studio still works when the browser blocks
 * storage, and the interface can say plainly that nothing was kept.
 */
const drafts = new Map<string, Draft>();
const images = new Map<string, StoredImage>();
let blocked = false;
export const storageBlocked = () => blocked;

/** One unsaved draft, written synchronously as the page goes away, when IndexedDB may not finish. */
const PENDING = 'localpad-draft-pending';

export async function saveDraft(draft: Draft): Promise<boolean> {
  drafts.set(draft.id, draft);
  blocked = !(await store.drafts.put(draft).then(() => true, () => false));
  return !blocked;
}

export function keepForReload(draft: Draft): void {
  try {
    localStorage.setItem(PENDING, JSON.stringify(draft));
  } catch { /* storage is blocked, and the header already says so */ }
}

let recovering: Promise<void> | null = null;
/** Shared, so a second reader waits for the recovered draft and never sees the older copy. */
function recoverPending(): Promise<void> {
  recovering ??= recover().finally(() => { recovering = null; });
  return recovering;
}
async function recover(): Promise<void> {
  let draft: Draft;
  try {
    const raw = localStorage.getItem(PENDING);
    if (!raw) return;
    localStorage.removeItem(PENDING);
    draft = JSON.parse(raw) as Draft;
  } catch {
    return;
  }
  const kept = await store.drafts.get(draft.id).catch(() => undefined);
  if (!kept || kept.updatedAt < draft.updatedAt) await saveDraft(draft);
}

export async function loadDraft(id: string): Promise<Draft | null> {
  await recoverPending();
  const here = drafts.get(id);
  const kept = await store.drafts.get(id).catch(() => { blocked = true; return undefined; });
  if (here && kept) return kept.updatedAt > here.updatedAt ? kept : here;
  return kept ?? here ?? null;
}

export async function listDrafts(): Promise<Draft[]> {
  await recoverPending();
  return store.drafts.list().catch(() => {
    blocked = true;
    return [...drafts.values()].sort((a, b) => b.updatedAt - a.updatedAt);
  });
}

export async function removeDraft(id: string): Promise<void> {
  const imageId = drafts.get(id)?.imageId;
  if (imageId) images.delete(imageId);
  drafts.delete(id);
  await store.drafts.remove(id).catch(() => {});
}

export async function saveImage(image: PreparedImage): Promise<string> {
  const stored = { id: `img-${crypto.randomUUID()}`, ...image };
  images.set(stored.id, stored);
  await store.images.put(stored).catch(() => { blocked = true; });
  return stored.id;
}
export async function loadImage(id: string): Promise<StoredImage | null> {
  return images.get(id) ?? (await store.images.get(id).catch(() => undefined)) ?? null;
}
export async function removeImage(id: string): Promise<void> {
  images.delete(id);
  await store.images.remove(id).catch(() => {});
}
