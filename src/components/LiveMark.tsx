'use client';

import { motion, useSpring } from 'motion/react';
import { useEffect, useRef } from 'react';
import { avatarFor } from '@/lib/avatar';
import { Avatar } from './Avatar';
import { still } from './flight';
import { useEngine } from './Runtime';

/** The rosette winds one turn over the real download and one over the preparation, then a last turn when the model is ready. The examples' artwork has an upright and keeps it. */
export function WindingMark({ seed, size }: { seed: string; size: number }) {
  const { phase, fraction } = useEngine();
  const angle = useSpring(0, { stiffness: 70, damping: 17 });
  const turns = useRef({ done: 0, phase: '' });
  useEffect(() => {
    const t = turns.current;
    const loading = t.phase === 'fetching' || t.phase === 'compiling';
    if (loading && t.phase !== phase && (phase === 'compiling' || phase === 'ready')) t.done += 1;
    if (still() || avatarFor(seed)) { t.phase = phase; return; }
    if ((phase === 'fetching' || phase === 'compiling') && fraction !== null) angle.set((t.done + fraction) * 360);
    else if (phase === 'ready' && loading) { t.done += 1; angle.set(t.done * 360); }
    t.phase = phase;
  }, [phase, fraction, angle, seed]);
  return <motion.div className="winding" style={{ rotate: angle }}><Avatar seed={seed} size={size} /></motion.div>;
}

const TURN = 12_000;

/** Beside an answer. It turns slowly on the compositor while the model works, then eases upright. Artwork that has an upright breathes instead. */
export function AnswerMark({ seed, alive }: { seed: string; alive: boolean }) {
  const mark = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const el = mark.current;
    if (!el || !alive || still()) return;
    if (avatarFor(seed)) {
      const breath = el.animate([{ opacity: 1 }, { opacity: 0.6 }], { duration: 1300, iterations: Infinity, direction: 'alternate', easing: 'ease-in-out' });
      return () => {
        const { opacity } = getComputedStyle(el);
        breath.cancel();
        el.animate([{ opacity }, { opacity: 1 }], { duration: 300, easing: 'ease-out' });
      };
    }
    const spin = el.animate([{ transform: 'rotate(0deg)' }, { transform: 'rotate(360deg)' }], { duration: TURN, iterations: Infinity });
    return () => {
      const at = ((Number(spin.currentTime ?? 0) % TURN) / TURN) * 360;
      spin.cancel();
      el.animate([{ transform: `rotate(${at}deg)` }, { transform: 'rotate(360deg)' }], { duration: 500 + (360 - at) * 2, easing: 'cubic-bezier(0.22, 0.7, 0.2, 1)' });
    };
  }, [alive, seed]);
  return <span className="answer-mark" ref={mark}><Avatar seed={seed} size={36} /></span>;
}
