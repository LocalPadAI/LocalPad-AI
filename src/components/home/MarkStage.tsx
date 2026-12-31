'use client';

import { motion, type MotionValue, type PanInfo } from 'motion/react';
import { useEffect, useRef, useState } from 'react';
import { Avatar } from '../Avatar';
import { Rosette } from '../Rosette';
import { useOffsetStyle, useWheel } from '../useWheel';
import { startMark, type MarkEngine } from './MarkEngine';

function Picture({ position, index, count, seed }: { position: MotionValue<number>; index: number; count: number; seed: string }) {
  return <motion.div className="mark-picture" style={useOffsetStyle(position, index, count)}><Avatar seed={seed} /></motion.div>;
}

/**
 * The large mark. The examples' artwork turns on a wheel and follows a finger. A typed address draws
 * its engraving over it: first the plain rosette, which needs no WebGL, then the live one.
 */
export function MarkStage({ agents, active, typed, ready, onSwipe }: { agents: readonly string[]; active: number; /** The text to draw instead of an agent. */ typed: string | null; /** Text is about to be typed. */ ready: boolean; onSwipe: (by: 1 | -1) => void }) {
  const stage = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const engine = useRef<MarkEngine | null>(null);
  const latest = useRef(typed);
  const wheel = useWheel(agents.length);
  const pitch = useRef(1);
  const [started, setStarted] = useState(false);
  const [drawn, setDrawn] = useState(typed);
  if (typed !== null && typed !== drawn) setDrawn(typed); // stays while it fades
  if ((ready || typed !== null) && !started) setStarted(true);

  const { show } = wheel;
  useEffect(() => { show(active); }, [active]); // eslint-disable-line react-hooks/exhaustive-deps -- it only reads refs
  useEffect(() => {
    latest.current = typed;
    engine.current?.show(typed);
  }, [typed]);
  useEffect(() => {
    // Nothing is compiled for visitors who never type an address.
    if (!started) return;
    engine.current = startMark(stage.current!, canvas.current!, latest.current);
    return () => {
      engine.current?.stop();
      engine.current = null;
    };
  }, [started]);

  return (
    <motion.div
      className="mark-stage" ref={stage} data-seed={typed ?? agents[active]} data-art={typed === null || undefined} data-run-origin="marks" aria-hidden="true"
      onPanStart={() => {
        const el = stage.current!;
        pitch.current = (el.clientWidth * (parseFloat(getComputedStyle(el).getPropertyValue('--travel')) || 78)) / 100;
        wheel.grab();
      }}
      onPan={(_: PointerEvent, info: PanInfo) => wheel.drag(-info.offset.x / pitch.current)}
      onPanEnd={(_: PointerEvent, info: PanInfo) => {
        const step = wheel.release(-info.offset.x / pitch.current, -info.velocity.x / pitch.current);
        if (step) onSwipe(step);
      }}
    >
      <div className="mark-wheel">{agents.map((seed, i) => <Picture key={seed} seed={seed} position={wheel.position} index={i} count={agents.length} />)}</div>
      {drawn !== null && <Rosette seed={drawn} className="mark-plain" />}
      <canvas ref={canvas} />
    </motion.div>
  );
}
