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
    // A block that moves between press and release takes the button away from under the pointer, and the click is lost.
    // So while a control is pressed nothing starts to rise, and what is rising stands still.
    let pressed = false;
    let late: IntersectionObserverEntry[] = [];
    let held: Animation[] = [];
    const rise = (entries: IntersectionObserverEntry[]) => entries.filter((e) => e.isIntersecting).forEach((e, i) => show(e.target as HTMLElement, i));
    const release = () => {
      pressed = false;
      for (const a of held) if (a.playState === 'paused') a.play();
      held = [];
      rise(late.splice(0));
    };
    const hold = (e: PointerEvent) => {
      if (!(e.target instanceof Element && e.target.closest('a, button, input, textarea, label'))) return;
      release();
      pressed = true;
      held = document.getAnimations().filter((a) => a instanceof CSSAnimation && a.animationName === 'reveal' && a.playState === 'running');
      held.forEach((a) => a.pause());
    };
    // The area reaches far above the screen, so a jump down the page never leaves a gap behind it.
    const seen = new IntersectionObserver((entries) => {
      if (pressed) late.push(...entries);
      else rise(entries);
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
    const focus = (e: FocusEvent) => { for (const el of [...waiting]) if (!pressed && el.contains(e.target as Node)) show(el, 0); };
    const RELEASE = ['pointerup', 'pointercancel', 'blur'] as const;
    document.addEventListener('animationend', done);
    document.addEventListener('focusin', focus);
    addEventListener('pointerdown', hold, true);
    RELEASE.forEach((type) => addEventListener(type, release));
    return () => {
      late = [];
      release();
      removeEventListener('pointerdown', hold, true);
      RELEASE.forEach((type) => removeEventListener(type, release));
      seen.disconnect();
      document.removeEventListener('animationend', done);
      document.removeEventListener('focusin', focus);
      document.querySelectorAll<HTMLElement>('[data-reveal]').forEach(clear);
    };
  }, [path]);
  return null;
}
