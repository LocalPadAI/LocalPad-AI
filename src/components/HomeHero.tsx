'use client';

import { motion, useTransform, type MotionValue, type PanInfo } from 'motion/react';
import Link from 'next/link';
import { useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react';
import { FIXTURES } from '@/fixtures';
import { agentFromFixture } from '@/lib/agent';
import { firstQuestion } from '@/lib/chat/first-question';
import { PITCH, TODAY } from './home/words';
import { Avatar } from './Avatar';
import { Icon } from './Icon';
import { useRuntime } from './Runtime';
import { PULL, type Pull } from './ThreadField';
import { useOffset, useOffsetStyle, useWheel } from './useWheel';

const agents = FIXTURES.map(agentFromFixture);
const COUNT = agents.length;
const wrap = (i: number) => ((i % COUNT) + COUNT) % COUNT;

function Coin({ position, index }: { position: MotionValue<number>; index: number }) {
  return <motion.div className="strip-coin" style={useOffsetStyle(position, index, COUNT)}><Avatar seed={agents[index]!.seed} /></motion.div>;
}

function Words({ position, index, active, className, children }: { position: MotionValue<number>; index: number; active: boolean; className: string; children: ReactNode }) {
  const offset = useOffset(position, index, COUNT);
  const x = useTransform(offset, (o) => o * 44);
  const opacity = useTransform(offset, (o) => Math.max(0, 1 - Math.abs(o) * 1.7));
  return <motion.div className={className} aria-hidden={!active} style={{ x, opacity }}>{children}</motion.div>;
}

/** The hero and the agent strip share one selection, so "Try Lyra" always names what is shown. */
export function HomeHero() {
  const [target, setTarget] = useState(0);
  const [moved, setMoved] = useState(false);
  const wheel = useWheel(COUNT);
  const { position } = wheel;
  const strip = useRef<HTMLDivElement>(null);
  const pitch = useRef(70);
  const dragged = useRef(false);
  const resting = useRef<ReturnType<typeof setTimeout>>(undefined);
  const { openRun } = useRuntime();
  const active = wrap(target);
  const agent = agents[active]!;
  const prompt = agent.manifest.starterPrompts[0];

  const choose = (by: number) => {
    if (!by) return;
    setTarget(target + by);
    setMoved(true);
  };
  const pull = (to: Pull) => strip.current?.dispatchEvent(new CustomEvent<Pull>(PULL, { bubbles: true, detail: to }));
  const move = (by: number) => {
    wheel.step(by);
    choose(by);
    pull({ x: by * -46, y: 0 });
    setTimeout(() => pull(null), 130);
  };
  // The buttons belong to plain forms, so a press before the page's code has loaded opens the run link instead.
  const run = (e: MouseEvent) => { e.preventDefault(); firstQuestion.drop(); openRun(agent, 'strip'); };
  const runWith = (question: string) => { firstQuestion.choose(agent.key, question); openRun(agent, 'strip'); };
  const keys = (e: KeyboardEvent) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    move(e.key === 'ArrowRight' ? 1 : -1);
  };

  const grab = () => {
    clearTimeout(resting.current);
    wheel.grab();
    dragged.current = true;
    pitch.current = parseFloat(getComputedStyle(strip.current!).getPropertyValue('--pitch')) || 70;
  };
  const pan = (_: PointerEvent, info: PanInfo) => {
    wheel.drag(-info.offset.x / pitch.current);
    const soft = (v: number, most: number) => most * Math.tanh((v * 0.55) / most);
    pull({ x: soft(info.offset.x, 90), y: soft(info.offset.y, 40) });
  };
  const release = (_: PointerEvent, info: PanInfo) => {
    pull(null);
    resting.current = setTimeout(() => { dragged.current = false; }, 0); // after the click that ends a drag
    choose(wheel.release(-info.offset.x / pitch.current, -info.velocity.x / pitch.current));
  };

  /** A tap on the mark runs its agent. On a phone the ones beside it can be tapped too, and come to the front. */
  const tap = (e: MouseEvent<HTMLElement>) => {
    if (dragged.current) return;
    const front = e.currentTarget.querySelectorAll('.strip-coin')[active]!.getBoundingClientRect();
    if (e.clientX < front.left) move(-1);
    else if (e.clientX > front.right) move(1);
    else run(e);
  };

  return (
    <>
      <section className="hero-copy">
        <p className="kicker"><Icon name="solana" />For Solana tokens</p>
        <h1>AI agents,<br /><em>on your device.</em></h1>
        <p className="lede">{PITCH} {TODAY}</p>
        <form className="hero-actions" action="/">
          <Link href="/discover" className="btn btn-primary">Explore agents<Icon name="arrow" /></Link>
          <button name="run" value={agent.seed} className="btn btn-quiet" onClick={run}>Try {agent.manifest.name}</button>
        </form>
      </section>

      <section className="strip-area" aria-label="Example agents" onKeyDown={keys}>
        <div className="strip" ref={strip}>
          <motion.div className="strip-agent" onPanStart={grab} onPan={pan} onPanEnd={release}>
            <div className="strip-rosette" data-run-origin="strip" data-thread-knot onClick={tap}>{agents.map((a, i) => <Coin key={a.key} position={position} index={i} />)}</div>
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
