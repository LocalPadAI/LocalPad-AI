'use client';

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { fineRatio } from '@/lib/fine';
import { Icon } from '../Icon';
import { useRuntime } from '../Runtime';
import { FingerprintThreads } from './FingerprintThreads';

type State =
  | { step: 'idle' }
  | { step: 'reading'; bytes: number }
  | { step: 'done'; hex: string; bytes: number; at: string }
  | { step: 'failed'; why: string };

const mb = (bytes: number) => (bytes / 1e6).toFixed(1);
const count = (n: number) => n.toLocaleString('en-US');
const values = (hex: string) => [...hex].map((c) => parseInt(c, 16));

async function readAll(url: string, signal: AbortSignal, onBytes: (n: number) => void): Promise<Uint8Array<ArrayBuffer>> {
  // `reload` skips the browser's copy, so the file that is checked is the one the site sends now.
  const response = await fetch(url, { signal, cache: 'reload' });
  if (!response.ok || !response.body) throw new Error(`The site answered with ${response.status}.`);
  const reader = response.body.getReader();
  const parts: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value);
    size += value.length;
    onBytes(size);
  }
  const all = new Uint8Array(size);
  let at = 0;
  for (const p of parts) { all.set(p, at); at += p.length; }
  return all;
}

/** Fetches the compiled model code, hashes it here and ties the result to the pinned fingerprint. */
export function Fingerprint({ url, expected, size, title, source, children }: { url: string; expected: string; size: number; title: ReactNode; source: ReactNode; children: ReactNode }) {
  const [state, setState] = useState<State>({ step: 'idle' });
  const canvas = useRef<HTMLCanvasElement>(null);
  const threads = useRef<FingerprintThreads | null>(null);
  const abort = useRef<AbortController | null>(null);

  useEffect(() => {
    const el = canvas.current!;
    const draw = new FingerprintThreads(el, values(expected));
    threads.current = draw;
    let seen = false;
    const quiet = matchMedia('(prefers-reduced-motion: reduce)');
    const sync = () => {
      const moving = seen && !document.hidden && !quiet.matches && !document.documentElement.hasAttribute('data-busy');
      if (moving === draw.moving) return;
      draw.stop();
      draw.moving = moving;
      draw.wake();
    };
    const size = new ResizeObserver(() => {
      const cols = Number(getComputedStyle(el).getPropertyValue('--cols')) || 64;
      draw.resize(el.clientWidth, el.clientHeight, fineRatio(el.clientWidth, el.clientHeight), cols);
    });
    size.observe(el);
    const view = new IntersectionObserver((entries) => { seen = entries.at(-1)!.isIntersecting; sync(); });
    view.observe(el);
    const busy = new MutationObserver(sync);
    busy.observe(document.documentElement, { attributes: true, attributeFilter: ['data-busy'] });
    document.addEventListener('visibilitychange', sync);
    quiet.addEventListener('change', sync);
    return () => {
      draw.stop();
      size.disconnect();
      view.disconnect();
      busy.disconnect();
      document.removeEventListener('visibilitychange', sync);
      quiet.removeEventListener('change', sync);
      abort.current?.abort();
    };
  }, [expected]);

  const run = async () => {
    const control = new AbortController();
    abort.current = control;
    threads.current?.tie(null);
    threads.current?.progress(0);
    setState({ step: 'reading', bytes: 0 });
    try {
      if (!globalThis.crypto?.subtle) throw new Error('This browser can only compute a fingerprint on a secure (https) page.');
      const file = await readAll(url, control.signal, (bytes) => {
        threads.current?.progress(Math.min(1, bytes / size));
        setState({ step: 'reading', bytes });
      });
      const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', file));
      if (control.signal.aborted) return;
      const hex = Array.from(hash, (b) => b.toString(16).padStart(2, '0')).join('');
      threads.current?.tie(values(hex).map((value, i) => ({ value, same: hex[i] === expected[i] })));
      setState({ step: 'done', hex, bytes: file.length, at: new Date().toLocaleTimeString() });
    } catch (cause) {
      threads.current?.progress(0);
      if (control.signal.aborted) return setState({ step: 'idle' });
      const known = cause instanceof Error && !(cause instanceof TypeError) ? cause.message : 'The download stopped before the end. Check your connection.';
      setState({ step: 'failed', why: known });
    }
  };

  const done = state.step === 'done' ? state : null;
  const hex = done?.hex ?? null;
  const differ = hex ? [...hex].filter((c, i) => c !== expected[i]).length : 0;
  const reading = state.step === 'reading';

  return (
    <div className="print" data-step={state.step} data-same={hex ? differ === 0 : undefined}>
      <div className="proof-intro">
        {title}
        <div>
          {children}
          {reading
            ? <button type="button" className="btn" onClick={() => abort.current?.abort()}><Icon name="stop" />Stop</button>
            : <button type="button" className={hex ? 'btn' : 'btn btn-primary'} onClick={() => void run()}><Icon name={hex ? 'retry' : 'download'} />{hex ? 'Check again' : `Download ${mb(size)} MB and compare`}</button>}
        </div>
      </div>
      <p className="print-label"><span>Computed in this browser</span><span className="numeric">{reading ? `${mb(state.bytes)} of ${mb(size)} MB read` : done ? done.at : 'Not yet'}</span></p>
      <p className="print-digits print-top" aria-hidden="true" key={hex ?? 'none'}>
        {[...expected].map((c, i) => <span key={i} data-off={hex && hex[i] !== c ? '' : undefined} style={hex ? { animationDelay: `${i * 16}ms` } : undefined}>{hex ? hex[i] : '·'}</span>)}
      </p>
      <canvas ref={canvas} aria-hidden="true" />
      <p className="print-digits" aria-hidden="true">{[...expected].map((c, i) => <span key={i}>{c}</span>)}</p>
      <p className="print-label"><span>Pinned in {source}</span><span>SHA-256</span></p>
      <p className="visually-hidden">Pinned fingerprint: {expected}</p>

      <div className="print-result" role="status">
        {hex && differ === 0 && <><h3>They match, all 64 characters</h3><p>Your browser just read {count(done?.bytes ?? 0)} bytes and got the pinned fingerprint.</p></>}
        {hex && differ > 0 && <><h3>They don’t match</h3><p>{differ} of 64 characters differ, so the file you received is not the one we pinned. LocalPad refuses to start a model with it.</p></>}
        {state.step === 'failed' && <><h3>The check didn’t finish</h3><p>{state.why}</p></>}
        {reading && <><h3>Reading the file</h3><p>The fingerprint is computed once the whole file is here.</p></>}
        {state.step === 'idle' && <><h3>Not checked yet</h3><p>The check downloads this one file from this site. It reads the file and never starts it.</p></>}
      </div>
    </div>
  );
}

export function CopyCommand({ command, name }: { command: string; name: string }) {
  const { notify } = useRuntime();
  const copy = useCallback(() => {
    navigator.clipboard?.writeText(command).then(() => notify('Command copied.'), () => notify('Copying didn’t work. Select the command instead.'));
  }, [command, notify]);
  return (
    <div className="proof-command">
      <code>{command}</code>
      <button type="button" className="icon-btn bare" aria-label={`Copy the command for ${name}`} onClick={copy}><Icon name="copy" /></button>
    </div>
  );
}
