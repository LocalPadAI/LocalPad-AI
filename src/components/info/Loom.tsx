'use client';

import { useEffect, useRef, type ReactNode } from 'react';
import { fineRatio, plainRatio } from '@/lib/fine';
import { PITCH, drawCloth, drawLoose, type LoomPlan, type Push } from './loom';

const FRAME = 1000 / 40;

/**
 * Cloth beside the roadmap. It is woven next to finished things and hangs loose next to the rest.
 * It measures the text it stands beside, so the text alone sets the layout and says everything.
 * The loose threads sway and give way to the pointer. They rest offscreen, in background tabs, while
 * the model works, on slow machines and with reduced motion.
 */
export function Loom({ children }: { children: ReactNode }) {
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = root.current;
    const cloth = el?.querySelector<HTMLCanvasElement>('.loom-cloth');
    const loose = el?.querySelector<HTMLCanvasElement>('.loom-loose');
    if (!el || !cloth || !loose) return;
    const html = document.documentElement;
    const calm = matchMedia('(prefers-reduced-motion: reduce)');
    let plan: LoomPlan | null = null;
    let measured = '';
    let scale = 1;
    /** Room in the page margin, so a thread that swings out is not cut off. */
    let bleed = 0;
    let frame = 0;
    let last = 0;
    let time = 0;
    let slow = 0;
    let visible = false;
    const push: Push & { to: number } = { x: 0, y: 0, force: 0, to: 0 };

    const paint = () => {
      const g = loose.getContext('2d');
      if (!g || !plan) return;
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.clearRect(0, 0, loose.width, loose.height);
      g.setTransform(scale, 0, 0, scale, scale * bleed, 0);
      drawLoose(g, plan, time, push);
    };
    const measure = () => {
      const box = el.getBoundingClientRect();
      const top = (e: Element) => Math.round(e.getBoundingClientRect().top - box.top);
      const all = (state: string) => [...el.querySelectorAll(`[data-state='${state}'] li`)].map(top);
      const style = getComputedStyle(el);
      const next = el.querySelector("[data-state='next']");
      const later = el.querySelector("[data-state='later']");
      if (!next || !later || !box.height) return;
      const width = Math.round(parseFloat(style.getPropertyValue('--cloth')) / 100 * box.width || 0);
      const reach = parseFloat(style.getPropertyValue('--reach')) || 0;
      const now: LoomPlan = { width, reach, bands: all('done'), woven: Math.floor(top(next) / PITCH) * PITCH, loose: all('next'), thin: top(later), end: Math.round(box.height) };
      // The cloth is drawn once, so it can be finer than the threads that move.
      const ratio = plainRatio();
      const fine = fineRatio(width + reach, now.woven);
      const margin = Math.min(56, Math.floor(box.left));
      const key = JSON.stringify([now, ratio, fine, margin]);
      if (key === measured) return;
      measured = key;
      plan = now;
      scale = ratio;
      bleed = margin;
      for (const [canvas, from, height, dense] of [[cloth, 0, now.woven, fine], [loose, now.woven, now.end - now.woven, ratio]] as const) {
        canvas.width = Math.round((bleed + width + reach) * dense);
        canvas.height = Math.round(height * dense);
        canvas.style.cssText = `left:${-bleed}px;top:${from}px;width:${bleed + width + reach}px;height:${height}px`;
      }
      const g = cloth.getContext('2d');
      if (!g) return;
      g.setTransform(fine, 0, 0, fine, fine * bleed, 0);
      drawCloth(g, now);
      paint();
      el.dataset.ready = 'true';
    };
    const tick = (now: number) => {
      frame = requestAnimationFrame(tick);
      const gap = now - last;
      if (gap < FRAME - 4) return;
      last = now;
      time += Math.min(gap, 60) / 1000;
      push.force += (push.to - push.force) * 0.12;
      const start = performance.now();
      paint();
      // Drawing that takes this long would slow the page down, so the threads stay where they are.
      slow = performance.now() - start > 14 || gap > 90 ? slow + 1 : 0;
      if (slow > 12) { cancelAnimationFrame(frame); slow = Infinity; }
    };
    const run = () => {
      cancelAnimationFrame(frame);
      if (!visible || calm.matches || slow === Infinity || document.hidden || html.hasAttribute('data-busy')) return;
      last = performance.now();
      frame = requestAnimationFrame(tick);
    };
    const move = (e: PointerEvent) => {
      const box = loose.getBoundingClientRect();
      push.x = e.clientX - box.left - bleed;
      push.y = e.clientY - box.top;
      push.to = e.pointerType !== 'touch' && push.x > -bleed && push.x < box.width - bleed && push.y > 0 && push.y < box.height ? 1 : 0;
    };
    const leave = () => { push.to = 0; };

    measure();
    const size = new ResizeObserver(measure);
    size.observe(el);
    const seen = new IntersectionObserver((entries) => { visible = entries.at(-1)!.isIntersecting; run(); });
    seen.observe(loose);
    const busy = new MutationObserver(run);
    busy.observe(html, { attributeFilter: ['data-busy'] });
    document.addEventListener('visibilitychange', run);
    calm.addEventListener('change', run);
    el.addEventListener('pointermove', move, { passive: true });
    el.addEventListener('pointerleave', leave);
    return () => {
      cancelAnimationFrame(frame);
      size.disconnect();
      seen.disconnect();
      busy.disconnect();
      document.removeEventListener('visibilitychange', run);
      calm.removeEventListener('change', run);
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerleave', leave);
    };
  }, []);

  return (
    <div className="loom" ref={root}>
      <canvas className="loom-cloth" aria-hidden="true" />
      <canvas className="loom-loose" aria-hidden="true" />
      {children}
    </div>
  );
}
