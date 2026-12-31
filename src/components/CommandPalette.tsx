'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { PALETTE_EVENT } from './discover/search';
import { late } from './late';
import { useRuntime } from './Runtime';

const { useLate: usePalette } = late(() => import('./discover/PaletteDialog').then((m) => m.PaletteDialog));

/** Only the shortcut is loaded with the page. The menu itself arrives the first time it is opened. */
export function CommandPalette() {
  const [open, setOpen] = useState(false);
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
    const key = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== 'k' || !(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey || e.isComposing) return;
      e.preventDefault();
      show();
      setOpen((is) => !is);
    };
    const event = () => { show(); setOpen(true); };
    window.addEventListener('keydown', key);
    window.addEventListener(PALETTE_EVENT, event);
    return () => {
      window.removeEventListener('keydown', key);
      window.removeEventListener(PALETTE_EVENT, event);
    };
  }, []);

  if (!used || !PaletteDialog) return null;
  return <PaletteDialog open={open} onOpenChange={setOpen} opener={opener} />;
}
