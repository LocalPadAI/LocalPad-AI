'use client';

import { useEffect, useRef } from 'react';
import { closingKnot, drawSheet, isNarrow, sheetsFor, type Arrangement } from '@/lib/threads';
import { threadsGL, type ThreadsGL } from '@/lib/threads-gl';

/** Sent from inside the hero while its mark is dragged, so the knot goes along. Null lets it go. */
export const PULL = 'threads-pull';
export type Pull = { x: number; y: number } | null;

const finished = new Map<string, HTMLCanvasElement>();
const introduced = new Set<Arrangement>();

/** The still version: each sheet is drawn once per size, cached, and only moved by a CSS transform. */
function threads2D(el: HTMLElement, kind: Arrangement, held: () => number | null) {
  const canvases = [0, 1].map((side) => {
    const canvas = document.createElement('canvas');
    canvas.dataset.side = side ? 'right' : 'left';
    el.prepend(canvas);
    return canvas;
  });
  let frame = 0;
  let drawn = '';
  const resize = () => {
    const w = el.clientWidth;
    const h = el.clientHeight;
    if (!w || !h) return;
    const scale = Math.min(window.devicePixelRatio || 1, 2);
    // Small changes, like a phone's address bar, stretch the bitmap instead of redrawing it.
    const knot = held();
    const key = `${kind}:${Math.round(w / 40)}x${Math.round(h / 120)}@${scale}${knot === null ? '' : `~${Math.round(knot * 100)}`}`;
    if (key === drawn) return;
    drawn = key;
    cancelAnimationFrame(frame);
    const jobs = sheetsFor(kind, w, h, knot).map((sheet, i) => {
      const canvas = canvases[i]!;
      const cached = finished.get(`${key}:${i}`);
      canvas.width = cached?.width ?? Math.round(w * scale);
      canvas.height = cached?.height ?? Math.round(h * scale);
      const g = canvas.getContext('2d')!;
      if (cached) g.drawImage(cached, 0, 0);
      return { canvas, name: `${key}:${i}`, steps: cached ? null : drawSheet(g, sheet, scale) };
    });
    const tick = () => {
      const until = performance.now() + 9;
      for (const job of jobs) {
        while (job.steps) {
          if (job.steps.next().done) {
            job.steps = null;
            const copy = document.createElement('canvas');
            copy.width = job.canvas.width;
            copy.height = job.canvas.height;
            copy.getContext('2d')!.drawImage(job.canvas, 0, 0);
            if (finished.size > 5) finished.clear();
            finished.set(job.name, copy);
          } else if (performance.now() > until) break;
        }
      }
      if (jobs.some((job) => job.steps)) frame = requestAnimationFrame(tick);
      else el.dataset.ready = 'true';
    };
    tick();
  };
  resize();
  return {
    resize,
    stop() {
      cancelAnimationFrame(frame);
      for (const canvas of canvases) canvas.remove();
    },
  };
}

/**
 * The champagne threads. WebGL draws them live: they flow around their knots, small lights travel
 * along a few of them and the pointer bends them. Without a capable GPU, after a lost context and
 * with reduced motion, the same sheets are drawn once with the 2D canvas.
 *
 * The threads rest offscreen, in background tabs and while the model is working. In the closing
 * arrangement the knot can be pulled, and it leans towards any `[data-knot]` action of its section
 * that is hovered or focused.
 */
export function ThreadField({ arrangement = 'hero', className = 'threads' }: { arrangement?: Arrangement; className?: string }) {
  const root = useRef<HTMLDivElement>(null);
  const grip = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const section = el.parentElement!;
    const html = document.documentElement;
    const calm = matchMedia('(prefers-reduced-motion: reduce)');
    let gl: ThreadsGL | null = null;
    let still: ReturnType<typeof threads2D> | null = null;
    let live: HTMLCanvasElement | null = null;
    let visible = false;

    // On a phone the hero's knot holds the agent's mark, wherever the layout has put it.
    const holder = arrangement === 'hero' ? section.querySelector<HTMLElement>('[data-thread-knot]') : null;
    const held = () => {
      if (!holder || !isNarrow(el.clientWidth) || !el.clientHeight) return null;
      const box = holder.getBoundingClientRect();
      const y = (box.top + box.height / 2 - el.getBoundingClientRect().top) / el.clientHeight;
      el.style.setProperty('--held', `${(y * 100).toFixed(2)}%`);
      return y;
    };

    const rest = () => {
      const busy = html.hasAttribute('data-busy') || document.hidden;
      // Never rest half drawn.
      if (busy && visible) gl?.finish();
      gl?.run(visible && !busy);
    };
    const drop = () => {
      live?.removeEventListener('webglcontextlost', lost);
      gl?.stop();
      live?.remove();
      gl = live = null;
      still?.stop();
      still = null;
    };
    const goStill = () => {
      drop();
      el.dataset.renderer = '2d';
      still = threads2D(el, arrangement, held);
    };
    const lost = () => goStill();
    const start = () => {
      drop();
      if (calm.matches) return goStill();
      live = document.createElement('canvas');
      el.prepend(live);
      gl = threadsGL(live, arrangement, {
        introduce: !introduced.has(arrangement),
        held,
        onDrawn: () => {
          introduced.add(arrangement);
          el.dataset.ready = 'true';
        },
        onTooSlow: () => goStill(),
      });
      if (!gl) return goStill();
      live.addEventListener('webglcontextlost', lost);
      el.dataset.renderer = 'gl';
      gl.resize();
      rest();
    };

    // The first sheet starts at once. A later one is prepared shortly before it is scrolled to.
    let started = false;
    const begin = () => {
      if (started) return;
      started = true;
      start();
    };
    const near = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && begin(), { rootMargin: '700px 0px' });
    if (arrangement === 'hero') begin();
    else near.observe(el);
    const seen = new IntersectionObserver((entries) => {
      const ratio = entries.at(-1)!.intersectionRatio;
      // The closing threads wait until there is enough of them on screen to watch.
      visible = visible ? ratio > 0 : ratio > (arrangement === 'hero' ? 0 : 0.22);
      el.dataset.offscreen = String(ratio === 0);
      rest();
    }, { threshold: [0, 0.01, 0.23, 0.4] });
    seen.observe(el);

    const place = () => {
      const knot = closingKnot(el.clientWidth);
      return { x: knot.x * el.clientWidth, y: knot.y * el.clientHeight };
    };
    const resize = new ResizeObserver(() => {
      gl?.resize();
      still?.resize();
      if (!grip.current) return;
      const home = place();
      grip.current.style.translate = `${home.x}px ${home.y}px`;
    });
    resize.observe(el);
    if (holder) resize.observe(holder);
    const busy = new MutationObserver(rest);
    busy.observe(html, { attributes: true, attributeFilter: ['data-busy'] });

    const stop = new AbortController();
    const on = { signal: stop.signal, passive: true } as const;
    calm.addEventListener('change', () => started && start(), on);
    document.addEventListener('visibilitychange', rest, on);
    const local = (e: PointerEvent) => {
      const box = el.getBoundingClientRect();
      return { x: e.clientX - box.left, y: e.clientY - box.top };
    };
    section.addEventListener('pointerleave', () => gl?.point(null), on);
    section.addEventListener('pointercancel', () => gl?.point(null), on);
    section.addEventListener('pointerup', (e) => { if (e.pointerType !== 'mouse') gl?.point(null); }, on);

    const handle = grip.current;
    if (!handle) {
      section.addEventListener('pointermove', (e) => gl?.point(local(e)), on);
      section.addEventListener(PULL, (e) => { if (isNarrow(el.clientWidth)) gl?.pull((e as CustomEvent<Pull>).detail); }, on);
    } else {
      let from: { x: number; y: number } | null = null;
      let leaning = false;
      // A pull gets heavier the further it goes.
      const reach = (x: number, y: number, most: number) => {
        const d = Math.hypot(x, y) || 1;
        const k = (most * (1 - Math.exp(-d / most))) / d;
        return { x: x * k, y: y * k };
      };
      const most = () => Math.min(300, el.clientWidth * 0.3);
      section.addEventListener('pointermove', (e) => {
        const p = local(e);
        const home = place();
        const x = p.x - home.x;
        const y = p.y - home.y;
        if (from) return gl?.pull(reach(x - from.x, y - from.y, most()));
        gl?.point(p);
        if (leaning || e.pointerType !== 'mouse') return;
        const d = Math.hypot(x, y);
        const near = Math.exp(-((d / 230) ** 2)) * 0.34;
        gl?.pull(d < 420 ? { x: x * near, y: y * near } : null);
      }, on);
      handle.addEventListener('pointerdown', (e) => {
        if (from || e.button) return;
        const p = local(e);
        const home = place();
        from = { x: (p.x - home.x) * 0.4, y: (p.y - home.y) * 0.4 };
        handle.setPointerCapture(e.pointerId);
        handle.dataset.held = 'true';
        gl?.point(null);
      }, on);
      handle.addEventListener('lostpointercapture', () => {
        from = null;
        delete handle.dataset.held;
        gl?.pull(null);
      }, on);
      section.addEventListener('pointerleave', () => { if (!from && !leaning) gl?.pull(null); }, on);

      const lean = (e: Event) => {
        const action = (e.target as Element).closest?.('[data-knot]');
        if (!action) return;
        leaning = true;
        const box = el.getBoundingClientRect();
        const to = action.getBoundingClientRect();
        const home = place();
        gl?.pull(reach(to.left + to.width / 2 - box.left - home.x, to.top + to.height / 2 - box.top - home.y, most() * 0.62));
      };
      const letGo = (e: Event) => {
        if (!leaning || !(e.target as Element).closest?.('[data-knot]')) return;
        leaning = false;
        gl?.pull(null);
      };
      section.addEventListener('pointerover', (e) => e.pointerType === 'mouse' && lean(e), on);
      section.addEventListener('pointerout', letGo, on);
      section.addEventListener('focusin', lean, on);
      section.addEventListener('focusout', letGo, on);
    }

    return () => {
      stop.abort();
      near.disconnect();
      seen.disconnect();
      resize.disconnect();
      busy.disconnect();
      drop();
    };
  }, [arrangement]);

  return (
    <>
      <div className={className} ref={root} aria-hidden="true"><span className="threads-grain" /></div>
      {arrangement === 'closing' && <span className="knot-grip" ref={grip} aria-hidden="true" />}
    </>
  );
}
