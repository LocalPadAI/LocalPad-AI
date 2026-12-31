'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { INSPECT_EVENT } from '@/lib/page-actions';
import { PALETTE_EVENT } from './discover/search';
import { late } from './late';
import { useRuntime } from './Runtime';

const { useLate: usePalette } = late(() => import('./discover/PaletteDialog').then((m) => m.PaletteDialog));

export type PaletteView = 'menu' | 'keys';

/** Only the shortcuts are loaded with the page. The menu itself arrives the first time it is opened. */
export function CommandPalette() {
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<PaletteView>('menu');
  const [used, setUsed] = useState(false);
  const opener = useRef<HTMLElement | null>(null);
  const { notify } = useRuntime();
  const { Part: PaletteDialog } = usePalette(open, useCallback(() => {
    setOpen(false);
    notify('The command menu couldn’t open. Check your connection and try again.');
  }, [notify]));

  useEffect(() => {
    const show = () => {
      const active = document.activeElement;
      if (!active?.closest('[data-palette]')) opener.current = active instanceof HTMLElement && active !== document.body ? active : null;
      setUsed(true);
    };
    const flip = (to: PaletteView) => {
      show();
      setView(to);
      setOpen((is) => !is);
    };
    const key = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.altKey || e.isComposing || e.repeat) return;
      const k = e.key.toLowerCase();
      if (k === 'k' && !e.shiftKey) flip('menu');
      else if (k === '/') flip('keys'); // Shift is part of typing a slash on many keyboards
      else if (k === '.' && !e.shiftKey && document.querySelector('.inspector-toggle')) window.dispatchEvent(new Event(INSPECT_EVENT));
      else return;
      e.preventDefault();
    };
    const event = () => { show(); setView('menu'); setOpen(true); };
    window.addEventListener('keydown', key);
    window.addEventListener(PALETTE_EVENT, event);
    return () => {
      window.removeEventListener('keydown', key);
      window.removeEventListener(PALETTE_EVENT, event);
    };
  }, []);

  if (!used || !PaletteDialog) return null;
  return <PaletteDialog view={view} onView={setView} open={open} onOpenChange={setOpen} opener={opener} />;
}
