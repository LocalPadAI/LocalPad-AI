'use client';

import Link from 'next/link';
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { Icon } from '@/components/Icon';
import { TechMark } from '@/components/TechMark';
import { LINKS } from '@/lib/links';
import { STACK, type Tech } from '@/lib/stack';
import { DEVICE, inWords, LAST, NETWORK, SEES, SITE, STOPS, TOKENS } from './HoodRoute';
import { HoodThreads, type HoodLayout } from './HoodThreads';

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

function Outside({ title, list }: { title: string; list: Tech[] }) {
  return (
    <div className="hood-group" style={{ '--n': list.length } as React.CSSProperties}>
      <h4>{title}</h4>
      <ul>
        {list.map((t) => (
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
  );
}

/** Everything LocalPad runs on, and the way one question takes through it. */
export function UnderTheHood() {
  const [stop, setStop] = useState(0);
  const [goal, setGoal] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [held, setHeld] = useState(false);
  const figure = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const bead = useRef<HTMLDivElement>(null);
  const threads = useRef<HoodThreads | null>(null);

  useEffect(() => {
    const box = figure.current!;
    const draw = new HoodThreads(canvas.current!, bead.current!, setStop);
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
      const feeds: HoodLayout['feeds'] = vertical ? [] : ['huggingface', 'next'].flatMap((id) => {
        const mark = box.querySelector(`[data-tech='${id}'] .hood-mark`);
        if (!mark) return [];
        const b = rect(mark);
        return [{ x: b.x + b.w / 2, from: b.y - 14, to: device.y + device.h }];
      });
      const [start, end] = [...box.querySelectorAll('.hood-end i')].map(middle) as [readonly [number, number], readonly [number, number]];
      draw.resize({ width: base.width, height: base.height, vertical, start, end, eyes: [...box.querySelectorAll('.hood-eye')].map(rect), feeds }, Math.min(devicePixelRatio || 1, 2));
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
    <section className="home-section hood" aria-labelledby="hood-title">
      <div className="hood-intro">
        <h2 id="hood-title" className="home-title">{inWords(STACK.length)} technologies. <em>{inWords(DEVICE.length)} see your question.</em></h2>
        <p className="home-lede">Answers come from Qwen3, an open model by Alibaba Cloud. It runs in your browser, on your own graphics chip.</p>
      </div>

      <div className="hood-figure" ref={figure}>
        <canvas ref={canvas} aria-hidden="true" />
        <div className="hood-device">
          <div className="hood-read">
            <h3>On your device</h3>
            <p className="hood-words" data-stop={stop} aria-hidden="true">
              {TOKENS.map((t) => <span key={t.id}><b>{t.word}</b><i>{t.id}</i></span>)}
            </p>
            <p className="hood-line" role="status">{STOPS[stop]!.says}</p>
            <button type="button" className="btn hood-play" onClick={play}>
              {playing ? 'Pause' : goal >= LAST ? 'Follow it again' : 'Follow the question'}
            </button>
          </div>
          <div className="hood-route">
            <p className="hood-end"><i /><span>You ask</span></p>
            <ol>
              {DEVICE.map((t, i) => (
                <li key={t.id} data-tech={t.id} data-here={stop === i + 1 || undefined}>
                  <div className="hood-eye"><Mark tech={t} /></div>
                  <div className="hood-say">
                    <p><Name tech={t} /><span className="hood-version">{t.by}, {t.version}</span></p>
                    <p>{t.does}</p>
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
            <h3>Everything outside works <em>without your question.</em></h3>
            <p>Model files and pages come in. Nothing you ask goes out.</p>
          </div>
          <Outside title="On the network" list={NETWORK} />
          <Outside title="On this site’s server" list={SITE} />
        </div>
      </div>

      <div className="hood-foot">
        <div className="hood-links">
          <Link href="/proof" prefetch={false} className="btn">See how we checked this<Icon name="arrow" /></Link>
          {LINKS.github && <a href={LINKS.github} className="btn btn-quiet">Read the code<Icon name="arrow-out" size={16} /></a>}
        </div>
        <p>The route above is a drawing. No model runs until you start an agent. Names and marks belong to their owners. LocalPad is independent and not endorsed by them.</p>
      </div>
    </section>
  );
}
