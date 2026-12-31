'use client';

import type { PreparedImage } from '@/lib/image';
import { PENDING_DRAFT, store, type Draft, type StoredImage } from '@/lib/store/db';

/**
 * Drafts live in IndexedDB. A copy stays in this tab, so Studio still works when the browser blocks
 * storage, and the interface can say plainly that nothing was kept.
 */
const drafts = new Map<string, Draft>();
const images = new Map<string, StoredImage>();
/** Ids of drafts and images that exist only in this tab. */
const unsaved = new Set<string>();
let blocked = false;
export const storageBlocked = () => blocked;

const tabs = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('localpad-drafts');
/** Another tab saved this draft. */
export function onSavedElsewhere(id: string, listener: () => void): () => void {
  const heard = (e: MessageEvent) => { if (e.data === id) listener(); };
  tabs?.addEventListener('message', heard);
  return () => tabs?.removeEventListener('message', heard);
}

export async function saveDraft(draft: Draft): Promise<boolean> {
  drafts.set(draft.id, draft);
  unsaved.add(draft.id);
  await store.drafts.put(draft).then(() => { unsaved.delete(draft.id); tabs?.postMessage(draft.id); }, () => {});
  blocked = unsaved.has(draft.id) || (draft.imageId !== null && unsaved.has(draft.imageId));
  return !blocked;
}

export function keepForReload(draft: Draft): void {
  try {
    localStorage.setItem(PENDING_DRAFT, JSON.stringify(draft));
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
    const raw = localStorage.getItem(PENDING_DRAFT);
    if (!raw) return;
    localStorage.removeItem(PENDING_DRAFT);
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
  const kept = await store.drafts.get(id).catch(() => { blocked = true; return null; });
  // Saved once and gone now: it was erased in Device settings or in another tab.
  if (kept === undefined && here && !unsaved.has(id)) { drafts.delete(id); return null; }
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
  await store.images.put(stored).catch(() => { blocked = true; unsaved.add(stored.id); });
  return stored.id;
}
export async function loadImage(id: string): Promise<StoredImage | null> {
  return images.get(id) ?? (await store.images.get(id).catch(() => undefined)) ?? null;
}
export async function removeImage(id: string): Promise<void> {
  images.delete(id);
  await store.images.remove(id).catch(() => {});
}
