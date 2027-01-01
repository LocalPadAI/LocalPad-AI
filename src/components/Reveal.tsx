'use client';

import { usePathname } from 'next/navigation';
import { useEffect } from 'react';

/** What rises on its own while a visitor scrolls. Tools (the Studio, a chat, the device page) are left out on purpose. */
const BLOCKS = [
  '.hero-facts > li', '.built-head > *', '.built-line > li', '.built-note',
  '.monitor-stage', '.monitor-below > *', '.np-intro > *', '.np-surface', '.np-run',
  '.marks-head > *', '.mark-stage', '.marks-agents > li', '.mark-address',
  '.showcase-top > *', '.showcase-stage', '.closing', '.closing-row > li',
  ':is(.guide, .tech, .proof) > section > *', '.shipped > *',
  '.footer-brand', '.footer-nav > div',
].join(',');
const STEP = 80;

/**
 * Blocks below the screen wait, then rise once when they are reached. Only script hides them, so
 * without it, with reduced motion and in print the page is simply there.
 */
export function Reveal() {
  const path = usePathname();
  useEffect(() => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const waiting = new Set<HTMLElement>();
    const show = (el: HTMLElement, order: number) => {
      if (!waiting.delete(el)) return;
      seen.unobserve(el);
      el.style.setProperty('--reveal-after', `${Math.min(order, 6) * STEP}ms`);
      el.dataset.reveal = 'in';
    };
    // The area reaches far above the screen, so a jump down the page never leaves a gap behind it.
    const seen = new IntersectionObserver((entries) => {
      entries.filter((e) => e.isIntersecting).forEach((e, i) => show(e.target as HTMLElement, i));
    }, { rootMargin: '100000px 0px -7% 0px' });
    for (const el of document.querySelectorAll<HTMLElement>(BLOCKS)) {
      if (el.getBoundingClientRect().top < innerHeight) continue;
      el.dataset.reveal = 'wait';
      waiting.add(el);
      seen.observe(el);
    }
    const clear = (el: HTMLElement) => {
      delete el.dataset.reveal;
      el.style.removeProperty('--reveal-after');
    };
    const done = (e: AnimationEvent) => { if (e.animationName === 'reveal') clear(e.target as HTMLElement); };
    // The Tab key can reach a block before the scroll does.
    const focus = (e: FocusEvent) => { for (const el of [...waiting]) if (el.contains(e.target as Node)) show(el, 0); };
    document.addEventListener('animationend', done);
    document.addEventListener('focusin', focus);
    return () => {
      seen.disconnect();
      document.removeEventListener('animationend', done);
      document.removeEventListener('focusin', focus);
      document.querySelectorAll<HTMLElement>('[data-reveal]').forEach(clear);
    };
  }, [path]);
  return null;
}
