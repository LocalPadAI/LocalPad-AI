'use client';

import { motion, useSpring } from 'motion/react';
import { useEffect, useRef } from 'react';
import { still } from './flight';
import { Rosette } from './Rosette';
import { useEngine } from './Runtime';

/** The rosette winds one turn over the real download and one over the preparation, then a last turn when the model is ready. */
export function WindingMark({ seed, size }: { seed: string; size: number }) {
  const { phase, fraction } = useEngine();
  const angle = useSpring(0, { stiffness: 70, damping: 17 });
  const turns = useRef({ done: 0, phase: '' });
  useEffect(() => {
    const t = turns.current;
    const loading = t.phase === 'fetching' || t.phase === 'compiling';
    if (loading && t.phase !== phase && (phase === 'compiling' || phase === 'ready')) t.done += 1;
    if (still()) { t.phase = phase; return; }
    if ((phase === 'fetching' || phase === 'compiling') && fraction !== null) angle.set((t.done + fraction) * 360);
    else if (phase === 'ready' && loading) { t.done += 1; angle.set(t.done * 360); }
    t.phase = phase;
  }, [phase, fraction, angle]);
  return <motion.div className="winding" style={{ rotate: angle }}><Rosette seed={seed} size={size} /></motion.div>;
}

const TURN = 12_000;

/** Beside an answer. It turns slowly on the compositor while the model works, then eases upright. */
export function AnswerMark({ seed, alive }: { seed: string; alive: boolean }) {
  const mark = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const el = mark.current;
    if (!el || !alive || still()) return;
    const spin = el.animate([{ transform: 'rotate(0deg)' }, { transform: 'rotate(360deg)' }], { duration: TURN, iterations: Infinity });
    return () => {
      const at = ((Number(spin.currentTime ?? 0) % TURN) / TURN) * 360;
      spin.cancel();
      el.animate([{ transform: `rotate(${at}deg)` }, { transform: 'rotate(360deg)' }], { duration: 500 + (360 - at) * 2, easing: 'cubic-bezier(0.22, 0.7, 0.2, 1)' });
    };
  }, [alive]);
  return <span className="answer-mark" ref={mark}><Rosette seed={seed} size={36} /></span>;
}
