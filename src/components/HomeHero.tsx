'use client';

import { animate, motion, useMotionValue, useTransform, type MotionValue, type PanInfo } from 'motion/react';
import Link from 'next/link';
import { useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react';
import { FIXTURES } from '@/fixtures';
import { agentFromFixture } from '@/lib/agent';
import { firstQuestion } from '@/lib/chat/first-question';
import { still } from './flight';
import { Icon } from './Icon';
import { Rosette } from './Rosette';
import { useRuntime } from './Runtime';

const agents = FIXTURES.map(agentFromFixture);
const COUNT = agents.length;
/** How far a rosette rolls to make room for the next, and its radius: the turn follows from the two. */
const PITCH = 70;
const RADIUS = 27;
const wrap = (i: number) => ((i % COUNT) + COUNT) % COUNT;

/** An agent's distance from the front of the strip, along a loop of all of them. */
function useOffset(position: MotionValue<number>, index: number) {
  return useTransform(position, (p) => wrap(index - p + COUNT / 2) - COUNT / 2);
}

function Coin({ position, index }: { position: MotionValue<number>; index: number }) {
  const offset = useOffset(position, index);
  const x = useTransform(offset, (o) => o * PITCH);
  const rotate = useTransform(offset, (o) => (o * PITCH * 180) / (Math.PI * RADIUS));
  const opacity = useTransform(offset, (o) => Math.max(0, 1 - Math.abs(o)));
  return <motion.div className="strip-coin" style={{ x, rotate, opacity }}><Rosette seed={agents[index]!.seed} /></motion.div>;
}

function Words({ position, index, active, className, children }: { position: MotionValue<number>; index: number; active: boolean; className: string; children: ReactNode }) {
  const offset = useOffset(position, index);
  const x = useTransform(offset, (o) => o * 44);
  const opacity = useTransform(offset, (o) => Math.max(0, 1 - Math.abs(o) * 1.7));
  return <motion.div className={className} aria-hidden={!active} style={{ x, opacity }}>{children}</motion.div>;
}

/** The hero and the agent strip share one selection, so "Try Lyra" always names what is shown. */
export function HomeHero() {
  const [target, setTarget] = useState(0);
  const [moved, setMoved] = useState(false);
  const position = useMotionValue(0);
  const held = useRef<number | null>(null);
  const { openRun } = useRuntime();
  const active = wrap(target);
  const agent = agents[active]!;
  const prompt = agent.manifest.starterPrompts[0];

  const go = (next: number, velocity?: number) => {
    setTarget(next);
    if (next !== target) setMoved(true);
    if (still()) position.jump(next);
    else animate(position, next, { type: 'spring', stiffness: 210, damping: 25, mass: 1, ...(velocity === undefined ? {} : { velocity }) });
  };
  const move = (by: number) => go(target + by);
  // The buttons belong to plain forms, so a press before the page's code has loaded opens the run link instead.
  const run = (e: MouseEvent) => { e.preventDefault(); firstQuestion.drop(); openRun(agent, 'strip'); };
  const runWith = (question: string) => { firstQuestion.choose(agent.key, question); openRun(agent, 'strip'); };
  const keys = (e: KeyboardEvent) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    move(e.key === 'ArrowRight' ? 1 : -1);
  };

  // The rosette stays under the finger for one agent's width, then resists.
  const grab = () => { position.stop(); held.current = position.get(); };
  const pan = (_: PointerEvent, info: PanInfo) => {
    held.current ??= position.get();
    const pull = -info.offset.x / PITCH;
    const past = Math.max(0, Math.abs(pull) - 1);
    position.set(held.current + Math.sign(pull) * (Math.min(1, Math.abs(pull)) + past / (3 + past * 3)));
  };
  const release = (_: PointerEvent, info: PanInfo) => {
    held.current = null;
    const pushed = -(info.offset.x + info.velocity.x * 0.16) / PITCH;
    go(target + (Math.abs(pushed) > 0.5 ? Math.sign(pushed) : 0), Math.max(-14, Math.min(14, -info.velocity.x / PITCH)));
  };

  return (
    <>
      <section className="hero-copy">
        <p className="kicker"><Icon name="solana" />For Solana tokens</p>
        <h1>AI agents,<br /><em>on your device.</em></h1>
        <p className="lede">Ask a token’s AI agent, and a small open model answers from its notes inside your browser. Four examples run today. Launching a token isn’t open yet.</p>
        <form className="hero-actions" action="/">
          <Link href="/discover" className="btn btn-primary">Explore agents<Icon name="arrow" /></Link>
          <button name="run" value={agent.seed} className="btn btn-quiet" onClick={run}>Try {agent.manifest.name}</button>
        </form>
      </section>

      <section className="strip-area" aria-label="Example agents" onKeyDown={keys}>
        <div className="strip">
          <motion.div className="strip-agent" onPanStart={grab} onPan={pan} onPanEnd={release}>
            <div className="strip-rosette" data-run-origin="strip">{agents.map((a, i) => <Coin key={a.key} position={position} index={i} />)}</div>
            <div className="strip-text">
              {agents.map((a, i) => (
                <Words key={a.key} className="strip-words" position={position} index={i} active={i === active}>
                  <p className="strip-name"><strong>{a.manifest.name}</strong><span className="mono">${a.manifest.symbol}</span></p>
                  <p className="strip-job">{a.job}</p>
                </Words>
              ))}
            </div>
            <p className="visually-hidden" role="status">{!moved ? '' : `${agent.manifest.name}. ${agent.job}.`}</p>
          </motion.div>
          <form className="strip-controls" action="/">
            <button name="run" value={agent.seed} className="btn btn-small strip-run" onClick={run}><Icon name="play" size={16} />Run locally</button>
            <button type="button" className="icon-btn" aria-label="Previous agent" onClick={() => move(-1)}><Icon name="left" /></button>
            <button type="button" className="icon-btn" aria-label="Next agent" onClick={() => move(1)}><Icon name="right" /></button>
          </form>
        </div>
        {prompt && (
          <button type="button" className="strip-ask" onClick={() => runWith(prompt)}>
            {agents.map((a, i) => (
              <Words key={a.key} className="strip-question" position={position} index={i} active={i === active}><span>Start with “{a.manifest.starterPrompts[0]}”</span><Icon name="arrow" size={15} /></Words>
            ))}
          </button>
        )}
      </section>
    </>
  );
}
