import { avatarFor } from '@/lib/avatar';
import { Rosette } from './Rosette';

/**
 * An agent's picture: the supplied artwork for the four examples, a rosette drawn from the seed for
 * everyone else. The agent's name always stands beside it, so it says nothing to a screen reader.
 */
export function Avatar({ seed, size = 54, className }: { seed: string; size?: number; className?: string }) {
  const src = avatarFor(seed);
  if (!src) return <Rosette seed={seed} size={size} className={className} />;
  // eslint-disable-next-line @next/next/no-img-element -- a small SVG of our own, which needs no optimizing
  return <img className={className ? `avatar ${className}` : 'avatar'} src={src} width={size} height={size} alt="" draggable={false} decoding="sync" />;
}
