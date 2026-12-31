'use client';

import { useEffect, useRef } from 'react';
import { Rosette } from '../Rosette';
import { startMark, type MarkEngine } from './MarkEngine';

/**
 * The large mark. The server sends the plain rosette at full size, and the engraving covers it as
 * soon as it has drawn, so the mark is there before and without WebGL.
 */
export function MarkStage({ seed, onSwipe }: { seed: string; onSwipe: (by: 1 | -1) => void }) {
  const stage = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const engine = useRef<MarkEngine | null>(null);
  const start = useRef<{ x: number; y: number } | null>(null);
  const latest = useRef(seed);

  useEffect(() => {
    latest.current = seed;
    engine.current?.show(seed);
  }, [seed]);
  useEffect(() => {
    // Nothing is compiled until the section is about a screen away.
    const near = new IntersectionObserver((entries) => {
      const entry = entries.find((e) => e.isIntersecting);
      if (!entry?.isIntersecting) return;
      near.disconnect();
      engine.current = startMark(stage.current!, canvas.current!, latest.current);
    }, { rootMargin: '900px 0px' });
    near.observe(stage.current!);
    return () => {
      near.disconnect();
      engine.current?.stop();
      engine.current = null;
    };
  }, []);

  return (
    <div
      className="mark-stage" ref={stage} data-seed={seed} data-run-origin="marks" aria-hidden="true"
      onPointerDown={(e) => { start.current = e.pointerType === 'mouse' ? null : { x: e.clientX, y: e.clientY }; }}
      onPointerUp={(e) => {
        const from = start.current;
        start.current = null;
        if (!from) return;
        const dx = e.clientX - from.x;
        if (Math.abs(dx) > 36 && Math.abs(dx) > Math.abs(e.clientY - from.y) * 1.4) onSwipe(dx < 0 ? 1 : -1);
      }}
      onPointerCancel={() => { start.current = null; }}
    >
      <Rosette seed={seed} className="mark-plain" />
      <canvas ref={canvas} />
    </div>
  );
}
