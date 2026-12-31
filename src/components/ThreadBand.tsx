'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { hashSeed, seededRandom } from '@/lib/rosette';
import { still } from './flight';

/** The same crossing threads at panel scale, as in the Studio reference. */
export function ThreadBand({ seed = 'lyra', className }: { seed?: string; className?: string }) {
  const r = seededRandom(hashSeed(seed));
  r();
  const first = seed === 'lyra' ? 242 : 205 + r() * 70;
  const lift = seed === 'lyra' ? 0 : r() * 18 - 9;
  const lines = Array.from({ length: 64 }, (_, i) => {
    const y = i * 0.42;
    const c1 = (28 + lift + i * 2.7).toFixed(1);
    return `M0 ${(129 + y).toFixed(1)} Q${(first * 0.574).toFixed(0)} ${c1} ${first.toFixed(0)} 142 T486 ${(120 + i * 0.69).toFixed(1)}`;
  });
  return (
    <svg className={className} viewBox="0 70 486 134" preserveAspectRatio="none" aria-hidden="true">
      <g fill="none" stroke="#f1bcac" strokeWidth=".55" opacity=".55">{lines.map((d, i) => <path key={i} d={d} vectorEffect="non-scaling-stroke" />)}</g>
    </svg>
  );
}

const W = 480;
const H = 60;
const PLY = 3;
const PER_PLY = 5;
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
    const y = tighten ? braid(17, 4.2) * (1 - m) + braid(8, 1.5) * m : slack * (1 - m) + braid(17, 4.2) * m;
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
      <svg ref={svg} viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true">
        <defs>
          <linearGradient id={id} gradientUnits="userSpaceOnUse" x1="0" x2={W} y1="0" y2="0">
            <stop className="lit" /><stop className="lit" offset={first.at} /><stop className="unlit" offset={first.at + 0.05} />
          </linearGradient>
        </defs>
        <g stroke={`url(#${id})`}>{first.paths.map((d, i) => <path key={i} d={d} />)}</g>
      </svg>
    </div>
  );
}

/** The threads that meet behind an agent's large mark, then run under its name and off the panel. */
export function StageThreads({ className }: { className?: string }) {
  const id = useId();
  const random = seededRandom(57);
  const lines = Array.from({ length: 150 }, () => {
    const t = random();
    const a = random();
    const n = (v: number) => v.toFixed(1);
    const d = `M-10 ${n(-30 + t * 320)} C44 ${n(20 + t * 200)} 78 ${n(108 + t * 40)} 124 ${n(126 + t * 4)} C214 ${n(142 - t * 4)} 250 ${n(276 - t * 96)} 452 ${n(252 - t * 72)} S690 ${n(188 + t * 14)} 748 ${n(190 + t * 6)} C838 ${n(191 + t * 2)} 880 ${n(96 + t * 160)} 1010 ${n(48 + t * 226)}`;
    return { d, a: (0.12 + 0.88 * a * a).toFixed(2) };
  });
  return (
    <svg className={className} viewBox="0 0 1000 250" preserveAspectRatio="xMinYMid slice" aria-hidden="true">
      <defs>
        <linearGradient id={id} gradientUnits="userSpaceOnUse" x1="0" x2="1000" y1="0" y2="0">
          <stop stopColor="#c287b1" stopOpacity=".5" /><stop offset=".12" stopColor="#ffe0ae" /><stop offset=".42" stopColor="#de96aa" stopOpacity=".6" /><stop offset=".74" stopColor="#ffe0ae" stopOpacity=".9" /><stop offset="1" stopColor="#c287b1" stopOpacity=".3" />
        </linearGradient>
      </defs>
      <g fill="none" stroke={`url(#${id})`} strokeWidth=".6">{lines.map(({ d, a }, i) => <path key={i} d={d} opacity={a} vectorEffect="non-scaling-stroke" />)}</g>
    </svg>
  );
}

/** A few strands that lie on a hairline and part twice along it. */
export function HairlineThread({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 1200 12" preserveAspectRatio="none" aria-hidden="true">
      {Array.from({ length: 6 }, (_, i) => {
        const a = (i - 2.5) * 3.4;
        return <path key={i} d={`M0 6C60 ${6 + a} 150 ${6 + a} 260 6S520 ${6 - a * 0.7} 700 6S1000 ${6 + a * 0.35} 1200 6`} vectorEffect="non-scaling-stroke" />;
      })}
    </svg>
  );
}

/** Strands that draw together while the agent reads its notes. */
export function ReadingThreads() {
  return (
    <i className="reading-line" aria-hidden="true"><svg className="reading" viewBox="0 0 96 22" width="96" height="22">
      {Array.from({ length: 9 }, (_, i) => {
        const a = (i - 4) * 3;
        return <path key={i} d={`M0 ${11 + a * 0.5}C14 ${11 + a} 24 ${11 + a * 0.4} 32 11S56 ${11 - a} 66 11S88 ${11 + a * 0.7} 96 ${11 + a * 0.35}`} />;
      })}
    </svg></i>
  );
}
