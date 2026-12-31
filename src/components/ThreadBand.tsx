'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { hashSeed, seededRandom } from '@/lib/rosette';
import { Fine } from './Fine';
import { still } from './flight';

const BAND = 20;

/** The same crossing threads at panel scale, as in the Studio reference. */
export function ThreadBand({ seed = 'lyra', className }: { seed?: string; className?: string }) {
  const r = seededRandom(hashSeed(seed));
  r();
  const first = seed === 'lyra' ? 242 : 205 + r() * 70;
  const lift = seed === 'lyra' ? 0 : r() * 18 - 9;
  // Few enough strands that each one stays a line, all through one knot.
  const lines = Array.from({ length: BAND }, (_, i) => {
    const t = i / (BAND - 1);
    return `M0 ${(108 + t * 66).toFixed(2)}Q${(first * 0.574).toFixed(1)} ${(28 + lift + t * 170).toFixed(2)} ${first.toFixed(1)} 142T486 ${(112 + t * 62).toFixed(2)}`;
  });
  return (
    <Fine className={className} viewBox="0 70 486 134">
      {/* The strands on one side of the sheet are darker, so it turns over in the knot. */}
      <g className="band-lines">{lines.map((d, i) => <path key={i} d={d} vectorEffect="non-scaling-stroke" strokeOpacity={(0.34 + 0.4 * (i / (BAND - 1))).toFixed(2)} />)}</g>
    </Fine>
  );
}

const W = 480;
const H = 60;
const PLY = 3;
const PER_PLY = 4;
const FRONT = 56;
const smooth = (t: number) => { const u = Math.min(1, Math.max(0, t)); return u * u * (3 - 2 * u); };

/** One strand of the band: slack beyond the front, braided behind it, and drawn tight while the model is prepared. */
function strand(i: number, done: number, tighten: boolean): string {
  const ply = i % PLY;
  const t = (Math.floor(i / PLY) - (PER_PLY - 1) / 2) / ((PER_PLY - 1) / 2);
  const front = done * (W + FRONT);
  let d = '';
  for (let x = 0; x <= W; x += 6) {
    const phase = (x / 96) * Math.PI * 2 + (ply * Math.PI * 2) / PLY;
    const braid = (amp: number, rib: number) => amp * Math.sin(phase) + t * rib * (0.35 + 0.65 * Math.cos(phase) ** 2);
    const slack = (ply - 1) * 17 + t * 7.4 + Math.sin(x / 74 + i * 1.7) * 1.3;
    const m = smooth((front - x) / FRONT);
    const y = tighten ? braid(17, 4.2) * (1 - m) + braid(8, 2.2) * m : slack * (1 - m) + braid(17, 4.2) * m;
    d += `${x ? 'L' : 'M'}${x} ${(H / 2 + y).toFixed(2)}`;
  }
  return d;
}
const COUNT = PLY * PER_PLY;
const lit = (done: number) => Math.min(1, Math.max(0, (done * (W + FRONT) - FRONT / 2) / W));

/**
 * Progress as a thread. Loose strands are braided up to the fraction that is really done, and
 * `tighten` draws a finished braid into a cord. Unknown work breathes and never shows a number.
 */
export function ThreadProgress({ fraction, label, tighten = false }: { fraction: number | null; label: string; tighten?: boolean }) {
  const id = useId();
  const svg = useRef<SVGSVGElement>(null);
  const shown = useRef(fraction ?? 0);
  const [first] = useState(() => ({ at: lit(fraction ?? 0), paths: Array.from({ length: COUNT }, (_, i) => strand(i, fraction ?? 0, tighten)) }));

  // Catches up with the last reported fraction and stops there, so it never shows work that is not done.
  useEffect(() => {
    const el = svg.current;
    if (!el) return;
    const target = fraction ?? 0;
    const paths = [...el.querySelectorAll('path')];
    const stops = [...el.querySelectorAll('stop')].slice(1);
    let frame = 0;
    let last = performance.now();
    const jump = still();
    const tick = (now: number) => {
      const gap = target - shown.current;
      const close = jump || gap <= 0 || gap < 0.0008;
      shown.current = close ? target : shown.current + gap * (1 - Math.exp(-(now - last) / 150));
      last = now;
      paths.forEach((p, i) => p.setAttribute('d', strand(i, shown.current, tighten)));
      stops.forEach((s, i) => s.setAttribute('offset', String(lit(shown.current) + i * 0.05)));
      if (!close) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [fraction, tighten]);

  return (
    <div className="thread-progress" data-unknown={fraction === null} data-tighten={tighten} role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={fraction === null ? undefined : Math.round(fraction * 100)}>
      <Fine svg={svg} viewBox={`0 0 ${W} ${H}`}>
        <defs>
          <linearGradient id={id} gradientUnits="userSpaceOnUse" x1="0" x2={W} y1="0" y2="0">
            <stop className="lit" /><stop className="lit" offset={first.at} /><stop className="unlit" offset={first.at + 0.05} />
          </linearGradient>
        </defs>
        <g stroke={`url(#${id})`}>{first.paths.map((d, i) => <path key={i} d={d} vectorEffect="non-scaling-stroke" />)}</g>
      </Fine>
    </div>
  );
}

/** The threads that meet behind an agent's large mark, then run under its name and off the panel. */
export function StageThreads({ className }: { className?: string }) {
  const id = useId();
  const random = seededRandom(57);
  const lines = Array.from({ length: 110 }, () => {
    const t = random();
    const a = random();
    const n = (v: number) => v.toFixed(2);
    const d = `M-10 ${n(-30 + t * 320)} C44 ${n(20 + t * 200)} 78 ${n(108 + t * 40)} 124 ${n(126 + t * 4)} C214 ${n(142 - t * 4)} 250 ${n(276 - t * 96)} 452 ${n(252 - t * 72)} S690 ${n(188 + t * 14)} 748 ${n(190 + t * 6)} C838 ${n(191 + t * 2)} 880 ${n(96 + t * 160)} 1010 ${n(48 + t * 226)}`;
    return { d, a: (0.12 + 0.88 * a * a).toFixed(2) };
  });
  return (
    <Fine className={className} viewBox="0 0 1000 250" fit="xMinYMid slice">
      <defs>
        <linearGradient id={id} gradientUnits="userSpaceOnUse" x1="0" x2="1000" y1="0" y2="0">
          <stop stopColor="#717171" stopOpacity=".5" /><stop offset=".12" stopColor="#0a0a0a" /><stop offset=".42" stopColor="#606060" stopOpacity=".6" /><stop offset=".74" stopColor="#0a0a0a" stopOpacity=".9" /><stop offset="1" stopColor="#717171" stopOpacity=".3" />
        </linearGradient>
      </defs>
      <g fill="none" stroke={`url(#${id})`}>{lines.map(({ d, a }, i) => <path key={i} d={d} opacity={a} vectorEffect="non-scaling-stroke" />)}</g>
    </Fine>
  );
}

/** Where the strands part, how far the outer ones go, and how many go with them. The rest stay on the line. */
const PARTS = {
  row: [[0, 270, 10], [270, 720, 7], [720, 1200, 4]],
  footer: [[0, 250, 9], [250, 390, 5]],
} as const;

/** A few strands that lie on one line and part along it. */
export function HairlineThread({ className, parts = 'row' }: { className?: string; parts?: keyof typeof PARTS }) {
  // Its middle is half a pixel down, so the line fills one row of pixels and not two halves.
  return (
    <Fine className={className} viewBox="0 0 1200 13">
      <path d="M0 6.5H1200" vectorEffect="non-scaling-stroke" />
      {PARTS[parts].flatMap(([from, to, far], n) =>
        // Two strands on each side where there is room for them, otherwise one.
        (far > 6 ? [-1, -0.5, 0.5, 1] : [-1, 1]).map((side) => {
          // A cubic goes three quarters of the way to its handles.
          const y = (6.5 + (side * far) / 0.75).toFixed(2);
          const lean = (to - from) * 0.34;
          return <path key={`${n}${side}`} d={`M${from} 6.5C${from + lean} ${y} ${to - lean} ${y} ${to} 6.5`} vectorEffect="non-scaling-stroke" />;
        }),
      )}
    </Fine>
  );
}

/** Strands that draw together while the agent reads its notes. */
export function ReadingThreads() {
  return (
    <i className="reading-line" aria-hidden="true">
      <Fine className="reading" viewBox="0 0 96 22">
        {[-2, -1, 0, 1, 2].map((i) => {
          const a = i * 6;
          return <path key={i} vectorEffect="non-scaling-stroke" d={`M0 11C14 ${11 + a} 22 ${11 + a} 34 11S56 ${11 - a} 66 11S84 ${11 + a * 0.8} 96 11`} />;
        })}
      </Fine>
    </i>
  );
}
