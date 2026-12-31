'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { Draft, StoredImage } from '@/lib/store/db';
import { keepForReload, loadDraft, loadImage, onSavedElsewhere, saveDraft, storageBlocked } from './files';

export type SaveState = 'idle' | 'saving' | 'saved' | 'blocked';
const SAVE_AFTER = 350;

/** Holds one draft and writes it to this device shortly after each edit, and at once when the page goes away. */
export function useDraft(id: string): { draft: Draft | null | undefined; save: SaveState; update: (change: (d: Draft) => Draft) => void } {
  const [draft, setDraft] = useState<Draft | null | undefined>(undefined);
  const [save, setSave] = useState<SaveState>('idle');
  const latest = useRef<Draft | null>(null);
  const pending = useRef<ReturnType<typeof setTimeout> | null>(null);

  const flush = useCallback(async () => {
    if (!pending.current || !latest.current) return;
    clearTimeout(pending.current);
    pending.current = null;
    const writing = latest.current;
    const ok = await saveDraft(writing);
    if (latest.current === writing) setSave(ok ? 'saved' : 'blocked');
  }, []);

  useEffect(() => {
    let live = true;
    const load = () => void loadDraft(id).then((d) => {
      if (!live || pending.current) return; // an edit made here meanwhile is newer
      latest.current = d;
      setDraft(d);
      if (storageBlocked()) setSave('blocked');
    });
    load();
    // Two tabs can hold one draft, and each saves it whole. Without this the older copy would win.
    const off = onSavedElsewhere(id, load);
    const leave = () => {
      if (pending.current && latest.current) keepForReload(latest.current);
      void flush();
    };
    const hide = () => { if (document.hidden) void flush(); };
    addEventListener('pagehide', leave);
    document.addEventListener('visibilitychange', hide);
    return () => {
      live = false;
      off();
      removeEventListener('pagehide', leave);
      document.removeEventListener('visibilitychange', hide);
      void flush();
    };
  }, [id, flush]);

  const update = useCallback((change: (d: Draft) => Draft) => {
    if (!latest.current) return;
    const next = { ...change(latest.current), updatedAt: Date.now() };
    latest.current = next;
    setDraft(next);
    setSave('saving');
    if (pending.current) clearTimeout(pending.current);
    pending.current = setTimeout(() => void flush(), SAVE_AFTER);
  }, [flush]);

  return { draft, save, update };
}

/** The stored image and an address to show it at. The address is released with the component. */
export function useDraftImage(imageId: string | null): { image: StoredImage; url: string } | null {
  const [found, setFound] = useState<{ image: StoredImage; url: string } | null>(null);
  useEffect(() => {
    if (!imageId) return;
    let live = true;
    let url = '';
    void loadImage(imageId).then((image) => {
      if (!live || !image) return;
      url = URL.createObjectURL(image.blob);
      setFound({ image, url });
    });
    return () => {
      live = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [imageId]);
  return found && found.image.id === imageId ? found : null;
}
