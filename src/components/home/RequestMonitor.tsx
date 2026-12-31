'use client';

import { AnimatePresence, motion, MotionConfig } from 'motion/react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { fineRatio } from '@/lib/fine';
import { MonitorThreads } from './RequestMonitorThreads';

type Entry = { id: number; name: string; kind: string; size: string; host: string; at: number };
type Start = { at: number; by: 'typing' | 'button' };
const SHOWN = 6;

/** What the browser lists for one request, in plain words. */
function describe(e: PerformanceResourceTiming, id: number): Entry | null {
  const url = new URL(e.name, location.href);
  if (!url.protocol.startsWith('http')) return null;
  const last = url.pathname.split('/').filter(Boolean).at(-1) ?? '/';
  const ends = (pattern: RegExp) => pattern.test(url.pathname);
  const pageData = url.searchParams.has('_rsc');
  const kind = pageData ? 'Page data'
    : url.pathname.startsWith('/api/') ? 'Site data'
    : ends(/\.m?js$/) ? 'Page code'
    : ends(/\.css$/) ? 'Page style'
    : ends(/\.woff2?$/) ? 'Font'
    : ends(/\.(png|jpe?g|webp|avif|svg|gif|ico)$/) || e.initiatorType === 'img' ? 'Image'
    : 'Page file';
  const size = e.transferSize > 0 ? bytes(e.transferSize) : e.decodedBodySize > 0 ? 'From cache' : 'No size given';
  return { id, name: decodeURIComponent(pageData || kind === 'Site data' ? url.pathname : last), kind, size, host: url.host, at: e.startTime };
}
const bytes = (n: number) => (n < 1000 ? `${n} B` : n < 1e6 ? `${(n / 1000).toFixed(n < 1e4 ? 1 : 0)} KB` : `${(n / 1e6).toFixed(1)} MB`);
function ago(ms: number) {
  const s = Math.max(0, Math.floor(ms / 1000));
  return s < 1 ? 'Just now' : s < 60 ? `${s} s ago` : s < 3600 ? `${Math.floor(s / 60)} min ago` : `${Math.floor(s / 3600)} h ago`;
}
const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * Counts this page's own requests while the visitor types. The field is not controlled: only its
 * length and the place of the caret are read, and the text is never copied into state.
 */
export function RequestMonitor() {
  const [entries, setEntries] = useState<Entry[] | null>(null);
  const [start, setStart] = useState<Start | null>(null);
  const [length, setLength] = useState(0);
  const [now, setNow] = useState(0);
  const stage = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const mirror = useRef<HTMLDivElement>(null);
  const threads = useRef<MonitorThreads | null>(null);
  const caret = useRef<readonly [number, number]>([0, 0.45]);

  const since = start && entries ? entries.filter((e) => e.at >= start.at) : [];
  const count = since.length;

  useEffect(() => {
    const list: Entry[] = [];
    const observer = new PerformanceObserver((batch) => {
      for (const e of batch.getEntries()) {
        const entry = describe(e as PerformanceResourceTiming, list.length);
        if (entry) list.push(entry);
      }
      setEntries(list.slice());
      setNow(performance.now());
    });
    observer.observe({ type: 'resource', buffered: true });
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const box = stage.current!;
    const draw = new MonitorThreads(canvas.current!);
    threads.current = draw;
    let seen = false;
    let clock: ReturnType<typeof setInterval> | undefined;
    const sync = () => {
      const active = seen && !document.hidden;
      clearInterval(clock);
      if (active) clock = setInterval(() => setNow(performance.now()), 1000);
      const moving = active && !document.documentElement.hasAttribute('data-busy') && !still();
      if (moving === draw.moving) return;
      draw.moving = moving;
      if (moving) draw.wake(); else draw.finish();
    };
    const measure = () => {
      const base = box.getBoundingClientRect();
      const at = (name: string) => {
        const b = box.querySelector(`[data-part='${name}']`)!.getBoundingClientRect();
        return { x: b.left - base.left, y: b.top - base.top, w: b.width, h: b.height };
      };
      const frame = at('frame');
      const number = at('count');
      const field = at('field');
      const typed = at('typed');
      const below = number.y > frame.y + frame.h - 2;
      draw.resize({ width: base.width, height: base.height, floor: below ? typed.y + typed.h : field.y + field.h, frame, field, count: number, radius: 24, wall: below ? 'bottom' : 'right' }, fineRatio(base.width, base.height));
      box.dataset.drawn = 'true';
    };
    const size = new ResizeObserver(measure);
    size.observe(box);
    const view = new IntersectionObserver((entries) => { seen = entries.at(-1)!.isIntersecting; sync(); });
    view.observe(box);
    const busy = new MutationObserver(sync);
    busy.observe(document.documentElement, { attributes: true, attributeFilter: ['data-busy'] });
    document.addEventListener('visibilitychange', sync);
    const motionQuery = matchMedia('(prefers-reduced-motion: reduce)');
    motionQuery.addEventListener('change', sync);
    return () => {
      draw.stop();
      clearInterval(clock);
      size.disconnect();
      view.disconnect();
      busy.disconnect();
      document.removeEventListener('visibilitychange', sync);
      motionQuery.removeEventListener('change', sync);
    };
  }, []);

  useEffect(() => { threads.current?.cross(count); }, [count]);

  /** Lays the text out in a hidden copy, reads where the caret sits, and empties the copy again. */
  const locate = useCallback((): readonly [number, number] => {
    const input = field.current!;
    const copy = mirror.current!;
    const mark = document.createElement('span');
    mark.textContent = '\u200b';
    copy.replaceChildren(input.value.slice(0, input.selectionEnd), mark);
    const x = mark.offsetLeft / input.clientWidth;
    const y = (mark.offsetTop + mark.offsetHeight - input.scrollTop) / input.clientHeight;
    copy.replaceChildren();
    return [Math.min(1, Math.max(0, x)), Math.min(1, Math.max(0, y))];
  }, []);

  const typed = () => {
    const size = field.current!.value.length;
    if (start?.by !== 'typing') setStart({ at: performance.now(), by: 'typing' });
    const here = locate();
    if (size > length) threads.current?.add(size - length, size - length > 1 ? caret.current : here, here);
    else threads.current?.trim(size);
    caret.current = here;
    setLength(size);
  };
  const clear = () => {
    field.current!.value = '';
    caret.current = [0, 0.45];
    threads.current?.trim(0);
    setLength(0);
    setStart(null);
    field.current!.focus();
  };
  const ask = async () => {
    if (!start) setStart({ at: performance.now(), by: 'button' });
    // A real request for the site's public settings. The text above is not part of it.
    // The browser lists it once the answer has been read to the end.
    await fetch('/api/config', { cache: 'no-store' }).then((r) => r.arrayBuffer()).catch(() => null);
  };

  const recent = (entries ?? []).slice(-SHOWN).reverse();
  const hosts = [...new Set((entries ?? []).map((e) => e.host))];
  const unit = count === 1 ? 'request' : 'requests';
  const label = start?.by === 'button' ? `${unit} since you pressed the button` : start ? `${unit} since you started typing` : 'requests while you type';

  return (
    <section className="home-section monitor" aria-labelledby="monitor-title">
      <div className="monitor-stage" ref={stage}>
        <canvas ref={canvas} aria-hidden="true" />
        <div className="monitor-tab" data-part="frame">
          <h2 id="monitor-title" className="home-title">Type something <em>private.</em></h2>
          <div className="monitor-field">
            <label className="visually-hidden" htmlFor="monitor-text">Something private</label>
            <textarea id="monitor-text" ref={field} data-part="field" rows={2} placeholder="A secret, a draft, a name" aria-describedby="monitor-why" onChange={typed}
              autoComplete="off" autoCorrect="off" autoCapitalize="off" spellCheck={false} data-gramm="false" />
            <div className="monitor-mirror" ref={mirror} aria-hidden="true" />
          </div>
          <div className="monitor-typed" data-part="typed">
            <p className="numeric">{length ? <><strong>{length.toLocaleString('en-US')}</strong> {length === 1 ? 'character' : 'characters'} in this tab</> : 'This frame is your tab'}</p>
            {length > 0 && <button type="button" className="text-link" onClick={clear}>Clear</button>}
          </div>
        </div>
        <div className="monitor-out">
          <p className="monitor-count" data-part="count" data-idle={!start || undefined} data-digits={String(count).length} aria-hidden="true">
            <MotionConfig reducedMotion="user"><AnimatePresence mode="popLayout" initial={false}>
              <motion.span key={count} initial={{ y: '62%', opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: '-62%', opacity: 0 }} transition={{ type: 'spring', stiffness: 190, damping: 24 }}>{count}</motion.span>
            </AnimatePresence></MotionConfig>
          </p>
          <p className="monitor-label" aria-hidden="true">{label}</p>
          <p className="visually-hidden" role="status">{start ? `${count} ${label}` : ''}</p>
          <button type="button" className="btn" onClick={() => void ask()}>Send one request</button>
        </div>
      </div>

      <div className="monitor-below">
        <div className="monitor-log">
          <h3>Latest requests from this page</h3>
          {recent.length ? (
            <ul>
              {recent.map((e) => (
                <li key={e.id} data-new={(start && e.at >= start.at) || undefined}>
                  <span className="monitor-name">{e.name}</span><span>{e.kind}</span><span className="numeric">{e.size}</span><span className="numeric">{ago(now - e.at)}</span>
                </li>
              ))}
            </ul>
          ) : <p className="monitor-empty">Reading the browser’s list</p>}
        </div>
        <div className="monitor-why" id="monitor-why">
          <p>The number comes from the browser’s own list of requests made by this page, and each one appears when it has finished. Your text stays in this tab: this page does not save it or send it.</p>
          <p>
            {entries ? <>{entries.length.toLocaleString('en-US')} requests so far, {hosts.length === 1 && hosts[0] === location.host ? <>all to this site, <span className="monitor-host">{hosts[0]}</span>.</> : <>to <span className="monitor-host">{hosts.join(', ')}</span>.</>} </> : null}
            If you download a model, it comes from huggingface.co in a separate worker, and this list does not include a worker’s requests.
          </p>
        </div>
      </div>
    </section>
  );
}
