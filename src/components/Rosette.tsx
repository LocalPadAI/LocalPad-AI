import { useId } from 'react';
import { rosetteFor } from '@/lib/rosette';

/** An engraved mark drawn from a stable seed: a mint, a draft's id or any text. The examples have artwork instead, see Avatar.tsx. */
export function Rosette({ seed, size = 54, className }: { seed: string; size?: number; className?: string }) {
  const id = useId();
  const { petals, rx, ry, offset, tilt, inner, tint } = rosetteFor(seed);
  const n = (v: number) => Math.round(v * 100) / 100;
  // Never thinner than a pixel and a bit, whatever the size.
  const line = (width: number) => n(Math.max(width, (1.1 * 60) / size));
  const ring = (count: number, x: number, y: number, at: number, lean: number, width: number) =>
    Array.from({ length: count }, (_, i) => (
      <ellipse key={i} rx={n(x)} ry={n(y)} cy={n(-at)} strokeWidth={width} transform={`rotate(${n((i * 360) / count)}) rotate(${n(lean)} 0 ${n(-at)})`} />
    ));
  return (
    <svg className={className} width={size} height={size} viewBox="-30 -30 60 60" aria-hidden="true">
      <defs>
        <linearGradient id={id} x2="1" y2="1"><stop stopColor={tint[0]} /><stop offset="1" stopColor={tint[1]} /></linearGradient>
      </defs>
      <circle r="30" fill={`url(#${id})`} />
      <g fill="none" stroke="#121212">
        {ring(petals, rx, ry, offset, tilt, line(1.2))}
        {inner && ring(inner.petals, inner.rx, inner.ry, inner.ry + 1, -tilt / 2, line(1))}
      </g>
    </svg>
  );
}
