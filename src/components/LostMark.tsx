import { useId } from 'react';
import { Fine } from './Fine';
import { wave } from '@/lib/card-art';
import { markFor } from '@/lib/mark';

const STRANDS = 11;

/** The mark an address would have, only scored and never filled, and threads that end before they reach it. */
export function LostMark({ seed, className = 'lost-mark' }: { seed: string; className?: string }) {
  const id = useId();
  const m = markFor(seed);
  const n = (v: number) => Math.round(v * 100) / 100;
  const petals = (count: number, rx: number, ry: number, offset: number, tilt: number) => Array.from({ length: count }, (_, i) => (
    <ellipse key={i} rx={n(rx * 10)} ry={n(ry * 10)} cy={n(-offset * 10)} transform={`rotate(${n((i * 360) / count)}) rotate(${n(tilt)} 0 ${n(-offset * 10)})`} />
  ));
  return (
    <Fine className={className} viewBox="0 0 760 520" fit="xMidYMid meet">
      <defs><linearGradient id={id} gradientUnits="userSpaceOnUse" x1="-40" x2="230" y1="0" y2="0"><stop stopColor="#0a0a0a" stopOpacity="0" /><stop offset=".5" stopColor="#0a0a0a" /><stop offset=".72" stopColor="#0a0a0a" /><stop offset="1" stopColor="#0a0a0a" stopOpacity="0" /></linearGradient></defs>
      <g className="lost-threads" stroke={`url(#${id})`}>
        {Array.from({ length: STRANDS }, (_, i) => {
          const s = i - (STRANDS - 1) / 2;
          const stray = Math.sin(i * 2.4);
          return <path key={i} pathLength={1} d={`M-40 ${n(400 + s * 20)}C40 ${n(380 + s * 14)} 70 ${n(292 + s * 1.6)} 126 ${n(276)}S${n(186 + stray * 8)} ${n(262 + s * 6)} ${n(214 + stray * 16)} ${n(250 + s * 15 + stray * 5)}`} />;
        })}
      </g>
      <g transform="translate(490 250) scale(0.7)">
        <g className="lost-lace">
          {Array.from({ length: 7 }, (_, i) => [2.2, -2.2].map((s) => <path key={`${i}${s}`} d={wave(31.4 + 5 * (i / 6 - 0.5), m.laceDepth * 0.8, m.laceWaves, (i / 6) * s, m.laceSwell, m.petals, 240)} />))}
        </g>
        <circle className="lost-rim" r="300" />
        <g className="lost-petals">
          {petals(m.petals, m.rx, m.ry, m.offset, m.tilt)}
          {m.inner > 0 && petals(m.innerPetals, m.innerRx, m.innerRy, m.innerRy + 1, -m.tilt / 2)}
        </g>
      </g>
    </Fine>
  );
}
