'use client';

import Link from 'next/link';
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { Fine } from '@/components/Fine';
import { TechMark } from '@/components/TechMark';
import { fineRatio } from '@/lib/fine';
import type { Tech } from '@/lib/stack';
import { LAST, LAYERS, NOTE, OUTSIDE, SEES, STATIONS, STOPS, TOKENS } from './stops';
import { RouteThreads, type RouteLayout } from './RouteThreads';

/** Long enough to travel to the next stop and read its line. */
const DWELL = 3800;
const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const host = (href: string) => new URL(href).host.replace(/^www\./, '');

/** The project's mark, or its name in type when it has none. A second way to the link in the text. */
function Mark({ tech }: { tech: Tech }) {
  return (
    <a className="hood-mark" href={tech.href} tabIndex={-1} aria-hidden="true" data-type={!tech.mark || undefined}>
      {tech.mark ? <TechMark name={tech.mark} /> : tech.name}
    </a>
  );
}
function Name({ tech }: { tech: Tech }) {
  return <a className="hood-name" href={tech.href} aria-label={`${tech.name}, at ${host(tech.href)}`}>{tech.name}</a>;
}

type Prompt = { rules: string; asked: string };

/** What has become of the question at each stop. The line under it says the same in words. */
function State({ stop, prompt, recorded }: { stop: number; prompt: Prompt; recorded: string }) {
  const start = recorded.split(' ').slice(0, 4).join(' ');
  return (
    <div className="hood-state" data-stop={stop} aria-hidden="true">
      <p className="hood-words">{TOKENS.map((t) => <span key={t.id}><b>{t.word}</b><i>{t.id}</i></span>)}</p>
      <p className="hood-note"><span>{NOTE.text}</span></p>
      <p className="hood-prompt"><span>{prompt.rules}<b>{prompt.asked}</b></span></p>
      <Fine className="hood-layers" viewBox={`0 0 ${LAYERS * 20} 60`}>
        {Array.from({ length: LAYERS }, (_, n) => (
          <g key={n} style={{ '--n': n } as React.CSSProperties}>
            {[-1, -0.6, -0.2, 0.2, 0.6, 1].map((y) => <path key={y} vectorEffect="non-scaling-stroke" d={`M${n * 20} 30Q${n * 20 + 10} ${30 + y * 58} ${n * 20 + 20} 30`} />)}
          </g>
        ))}
      </Fine>
      <p className="hood-answer">{stop >= LAST ? recorded : <>{start} <i /></>}</p>
    </div>
  );
}

/** The way one question takes through LocalPad, and who stands outside it. `recorded` is what the model really said to this question in the run on record. */
export function RouteFigure({ prompt, recorded }: { prompt: Prompt; recorded: string }) {
  const [stop, setStop] = useState(0);
  const [goal, setGoal] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [held, setHeld] = useState(false);
  const figure = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const bead = useRef<HTMLDivElement>(null);
  const threads = useRef<RouteThreads | null>(null);

  useEffect(() => {
    const box = figure.current!;
    const draw = new RouteThreads(canvas.current!, bead.current!, setStop);
    threads.current = draw;
    let seen = false;
    const sync = () => {
      const moving = seen && !document.hidden && !document.documentElement.hasAttribute('data-busy') && !still();
      if (moving === draw.moving) return;
      draw.moving = moving;
      if (moving) draw.wake(); else draw.finish();
    };
    const measure = () => {
      const base = box.getBoundingClientRect();
      const rect = (e: Element) => {
        const b = e.getBoundingClientRect();
        return { x: b.left - base.left, y: b.top - base.top, w: b.width, h: b.height };
      };
      const middle = (e: Element) => { const b = rect(e); return [b.x + b.w / 2, b.y + b.h / 2] as const; };
      const vertical = getComputedStyle(box).getPropertyValue('--way').trim() === 'down';
      const device = rect(box.querySelector('.hood-device')!);
      const feeds: RouteLayout['feeds'] = vertical ? [] : ['huggingface', 'next'].flatMap((id) => {
        const mark = box.querySelector(`[data-tech='${id}'] .hood-mark`);
        if (!mark) return [];
        const b = rect(mark);
        return [{ x: b.x + b.w / 2, from: b.y - 14, to: device.y + device.h }];
      });
      const [start, end] = [...box.querySelectorAll('.hood-end i')].map(middle) as [readonly [number, number], readonly [number, number]];
      draw.resize({ width: base.width, height: base.height, vertical, start, end, eyes: [...box.querySelectorAll('.hood-eye')].map(rect), feeds }, fineRatio(base.width, base.height));
      box.dataset.drawn = 'true';
    };
    const size = new ResizeObserver(measure);
    size.observe(box);
    const view = new IntersectionObserver((entries) => { seen = entries.at(-1)!.isIntersecting; sync(); });
    view.observe(box);
    const busy = new MutationObserver(sync);
    busy.observe(document.documentElement, { attributes: true, attributeFilter: ['data-busy'] });
    const motionQuery = matchMedia('(prefers-reduced-motion: reduce)');
    document.addEventListener('visibilitychange', sync);
    motionQuery.addEventListener('change', sync);
    return () => {
      draw.dispose();
      size.disconnect();
      view.disconnect();
      busy.disconnect();
      document.removeEventListener('visibilitychange', sync);
      motionQuery.removeEventListener('change', sync);
    };
  }, []);

  const go = (to: number) => {
    setGoal(to);
    threads.current?.to(to);
  };
  useEffect(() => {
    if (!playing) return;
    const timer = setTimeout(() => {
      if (goal >= LAST) return setPlaying(false);
      setGoal(goal + 1);
      threads.current?.to(goal + 1);
    }, goal === LAST ? 900 : DWELL);
    return () => clearTimeout(timer);
  }, [playing, goal]);

  const play = () => {
    if (playing) return setPlaying(false);
    go(goal >= LAST ? 0 : goal + 1);
    setPlaying(true);
  };
  const keys = (e: KeyboardEvent) => {
    const down = getComputedStyle(figure.current!).getPropertyValue('--way').trim() === 'down';
    const step: Record<string, number> = {
      ArrowRight: goal + 1, ArrowLeft: goal - 1, ArrowDown: down ? goal + 1 : goal - 1, ArrowUp: down ? goal - 1 : goal + 1,
      PageUp: goal + 1, PageDown: goal - 1, Home: 0, End: LAST,
    };
    const next = step[e.key];
    if (next === undefined) return;
    e.preventDefault();
    setPlaying(false);
    go(Math.min(LAST, Math.max(0, next)));
  };
  const follow = (e: PointerEvent) => {
    const base = figure.current!.getBoundingClientRect();
    return threads.current?.drag(e.clientX - base.left, e.clientY - base.top) ?? 0;
  };
  const drop = (e: PointerEvent) => {
    if (!held) return;
    setHeld(false);
    go(follow(e));
  };

  return (
    <section className="hood" aria-label="The way of a question">
      <div className="hood-figure" ref={figure}>
        <canvas ref={canvas} aria-hidden="true" />
        <div className="hood-device">
          <div className="hood-read">
            <h2>On your device</h2>
            <State stop={stop} prompt={prompt} recorded={recorded} />
            <p className="hood-line" role="status">{STOPS[stop]!.says}</p>
            <button type="button" className="btn hood-play" onClick={play}>
              {playing ? 'Pause' : goal >= LAST ? 'Follow it again' : 'Follow the question'}
            </button>
          </div>
          <div className="hood-route">
            <p className="hood-end"><i /><span>You ask</span></p>
            <ol>
              {STATIONS.map((s, i) => (
                <li key={s.id} data-tech={s.id} data-here={stop === i + 1 || undefined}>
                  <div className="hood-eye">{s.tech ? <Mark tech={s.tech} /> : <span className="hood-mark" data-type aria-hidden="true">{s.name}</span>}</div>
                  <div className="hood-say">
                    <p>{s.tech ? <Name tech={s.tech} /> : <span className="hood-name">{s.name}</span>}<span className="hood-version">{s.by}</span></p>
                    <p>{s.does}</p>
                  </div>
                </li>
              ))}
            </ol>
            <p className="hood-end"><i /><span>You read</span></p>
          </div>
        </div>

        <div
          ref={bead} className="hood-bead" role="slider" tabIndex={0} aria-label="Where the question is" aria-valuemin={0} aria-valuemax={LAST} aria-valuenow={stop} aria-valuetext={STOPS[stop]!.name}
          data-held={held || undefined} onKeyDown={keys}
          onPointerDown={(e) => { if (e.button) return; e.currentTarget.setPointerCapture(e.pointerId); setPlaying(false); setHeld(true); }}
          onPointerMove={(e) => { if (held) follow(e); }} onPointerUp={drop} onPointerCancel={drop}
        ><span /></div>

        <div className="hood-outside">
          <div className="hood-out">
            <h2>Everything outside works <em>without your question.</em></h2>
            <p>Model files and pages come in. Nothing you ask goes out.</p>
            <p>Publishing an agent also uses Solana, to check who created the token, and a PostgreSQL database for the public notes. Neither sees a chat. Launching a token with Pump is built and switched off.</p>
          </div>
          <ul>
            {OUTSIDE.map((t) => (
              <li key={t.id} data-tech={t.id}>
                <Mark tech={t} />
                <div className="hood-say">
                  <p><Name tech={t} /><span className="hood-version">{t.version}</span></p>
                  <p>{t.does}</p>
                  <p className="hood-sees">{SEES[t.id]}</p>
                </div>
              </li>
            ))}
          </ul>
        </div>
      </div>

      <div className="hood-foot">
        <p>This is a drawing, and nothing runs here until you start an agent. The note search and the prompt are the real ones. The answer is what the model said in <Link className="text-link" href="/proof">our run on record</Link>.</p>
        <details>
          <summary>Read the whole prompt</summary>
          <p className="plain">{prompt.rules}{prompt.asked}</p>
          <p className="field-hint">The first two questions are examples LocalPad adds. They show the model when to refuse and how to stay close to the note.</p>
        </details>
      </div>
    </section>
  );
}
