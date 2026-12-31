'use client';

import { useEffect, useLayoutEffect, useRef, useState, ViewTransition, type ReactNode } from 'react';
import { flyMark, spotOf, type Spot } from './flight';

/** Where an agent's mark was when its page went away, for the way back. */
let left: { seed: string; spot: Spot; at: number } | null = null;
let popped = -Infinity;
if (typeof window !== 'undefined') window.addEventListener('popstate', () => { popped = performance.now(); }, { capture: true });
// React commits a cached page while the event is still going round, before the listener above has run.
const isBack = () => window.event?.type === 'popstate' || performance.now() - popped < 2500;

/** The run sheet covers a page that may show the same mark, and two on one page can't share a name. */
type From = 'page' | 'sheet';
let next: From = 'page';
/** Called by the link that leads from the run sheet to the agent's own page. */
export const leaveFromSheet = () => { next = 'sheet'; };

/**
 * An agent's mark is one object on every page. Following a link, the browser carries it from place to
 * place as a view transition. Where that isn't supported the page simply changes.
 */
export function SharedMark({ seed, from = 'page', children }: { seed: string; from?: From; children: ReactNode }) {
  return <ViewTransition name={`mark-${from}-${seed}`} share="mark" default="none">{children}</ViewTransition>;
}
export function SharedName({ seed, from = 'page', children }: { seed: string; from?: From; children: ReactNode }) {
  return <ViewTransition name={`name-${from}-${seed}`} share="mark-name" default="none">{children}</ViewTransition>;
}
/** The name the agent's page answers to: the sheet's for the moment of arriving from it, then the lists'. */
export function useArrival(): From {
  const [from, setFrom] = useState<From>(next);
  useEffect(() => {
    next = 'page';
    if (from === 'page') return;
    const t = setTimeout(() => setFrom('page'), 1500);
    return () => clearTimeout(t);
  }, [from]);
  return from;
}

/** On the agent's page: remembers where the mark was. React runs no view transition for Back and Forward. */
export function useLeaveMark<T extends HTMLElement>(seed: string) {
  const mark = useRef<T>(null);
  useLayoutEffect(() => {
    const el = mark.current;
    const header = document.querySelector<HTMLElement>('.site-header');
    const height = header?.offsetHeight ?? 0;
    return () => {
      if (!el?.isConnected) return;
      const spot = spotOf(el);
      // React removes the page from the top down, so by now the header above may be gone already.
      left = { seed, spot: { ...spot, y: spot.y + (header?.isConnected ? 0 : height) }, at: performance.now() };
    };
  }, [seed]);
  return mark;
}

/** In a list: after Back, the mark flies home from where it was. It waits for the page to find its old scroll position. */
export function useReturnMark<T extends HTMLElement>(seed: string) {
  const home = useRef<T>(null);
  useLayoutEffect(() => {
    const el = home.current;
    const picture = el?.querySelector('svg, img');
    if (!el || !picture || left?.seed !== seed || performance.now() - left.at > 1500 || !isBack()) return;
    const from = left.spot;
    el.dataset.away = '';
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => {
        left = null;
        const to = spotOf(el);
        const seen = to.y > -to.size && to.y < innerHeight + to.size;
        if (seen) flyMark(picture, from, to, () => { delete el.dataset.away; }, 460);
        else delete el.dataset.away;
      });
    });
    return () => { cancelAnimationFrame(frame); delete el.dataset.away; };
  }, [seed]);
  return home;
}
