import { animate, useMotionValue, useTransform, type MotionStyle, type MotionValue } from 'motion/react';
import { useRef } from 'react';
import { still } from './flight';

const STIFFNESS = 190;
/** Critically damped: the fastest way to rest that never swings past it. */
const PACE = Math.sqrt(STIFFNESS);

const wrap = (i: number, count: number) => ((i % count) + count) % count;

/**
 * Agents on a loop. `position` is the one in front, in whole and part steps, and everything that
 * moves follows it. A drag holds it, and letting go or choosing another agent carries on from the
 * place and speed it has.
 */
export function useWheel(count: number) {
  const position = useMotionValue(0);
  const target = useRef(0);
  const held = useRef(0);

  const go = (next: number, speed = position.getVelocity()) => {
    target.current = next;
    if (still()) return position.jump(next);
    // Any faster than this towards the target and it would run past.
    const most = PACE * Math.abs(next - position.get());
    animate(position, next, { type: 'spring', stiffness: STIFFNESS, damping: 2 * PACE, mass: 1, velocity: Math.max(-most, Math.min(most, speed)), restDelta: 0.0005, restSpeed: 0.005 });
  };
  return {
    position,
    step: (by: number) => go(target.current + by),
    /** Turns to an agent the shorter way round. */
    show(index: number) {
      const by = wrap(index - target.current + count / 2, count) - count / 2;
      if (by) go(target.current + by);
    },
    grab() {
      position.stop();
      held.current = position.get();
    },
    /** `by` is how far the finger is from where it began, in agents. It holds on for one, then resists. */
    drag(by: number) {
      const past = Math.max(0, Math.abs(by) - 1);
      position.set(held.current + Math.sign(by) * (Math.min(1, Math.abs(by)) + past / (3 + past * 3)));
    },
    /** Lets go at a speed in agents a second. A third of the way is enough to turn. Returns the step that was taken. */
    release(by: number, speed: number): -1 | 0 | 1 {
      const pushed = by + speed * 0.16;
      const step = Math.abs(pushed) > 0.35 ? (pushed > 0 ? 1 : -1) : 0;
      go(target.current + step, speed);
      return step;
    },
  };
}

/** An agent's distance from the front, along the loop. */
export function useOffset(position: MotionValue<number>, index: number, count: number) {
  return useTransform(position, (p) => wrap(index - p + count / 2, count) - count / 2);
}
/** The same for the stylesheet, which turns it into a place, a size and an opacity for each layout. */
export function useOffsetStyle(position: MotionValue<number>, index: number, count: number) {
  return { '--o': useOffset(position, index, count) } as MotionStyle;
}
