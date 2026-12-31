'use client';

import Link from 'next/link';
import { Dialog } from 'radix-ui';
import { createContext, use, useCallback, useEffect, useId, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { Agent } from '@/lib/agent';
import type { AgentMessage } from '@/lib/chat/session';
import { engineHost } from '@/lib/engine/host';
import { inspect, seconds, type Inspection, type Reading } from '@/lib/engine/inspect';
import { useMintRead } from '@/lib/mint-read';
import { INSPECT_EVENT, usePageAction } from '@/lib/page-actions';
import { useOffline, type OfflineState } from '@/lib/offline';
import { Icon } from './Icon';
import { useEngine } from './Runtime';

/** A value the browser or the runtime gave, or the reason there is none. */
export function Readings({ list, label }: { list: Reading[]; label: string }) {
  return (
    <dl className="readings" aria-label={label}>
      {list.map((r) => (
        <div key={r.id} data-blank={r.value === null || undefined}>
          <dt>{r.label}</dt>
          <dd>
            {r.value !== null && (r.href
              ? <a className={r.mono ? 'text-link mono' : 'text-link'} href={r.href} target="_blank" rel="noreferrer">{r.value}</a>
              : <span className={r.mono ? 'mono' : 'numeric'}>{r.value}</span>)}
            {r.value === null ? <span className="reading-why">{r.why}</span> : r.why && !NAMED.has(r.id) && <span className="reading-why">{r.why}</span>}
          </dd>
        </div>
      ))}
    </dl>
  );
}
/** Their note only explains a blank. */
const NAMED = new Set(['vendor', 'architecture', 'device', 'description']);

const W = 640;
const H = 44;
/** The model's context window as one thread. The prompt and the reply each open a lens as long as their tokens. */
export function ContextThread({ context }: { context: Inspection['context'] }) {
  const lens = (from: number, tokens: number, className: string) => {
    if (!context || !tokens) return null;
    const a = (from / context.window) * W;
    const w = Math.max(4, (tokens / context.window) * W);
    return (
      <g className={className}>
        {Array.from({ length: 14 }, (_, i) => {
          const y = (i / 13) * 2 - 1;
          return <path key={i} vectorEffect="non-scaling-stroke" d={`M${a.toFixed(1)} ${H / 2}C${(a + w * 0.3).toFixed(1)} ${(H / 2 + y * H * 0.62).toFixed(1)} ${(a + w * 0.7).toFixed(1)} ${(H / 2 + y * H * 0.62).toFixed(1)} ${(a + w).toFixed(1)} ${H / 2}`} />;
        })}
      </g>
    );
  };
  return (
    <svg className="context-thread" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true">
      <path className="context-free" d={`M0 ${H / 2}H${W}`} vectorEffect="non-scaling-stroke" />
      {context && lens(Math.max(0, context.used - context.prompt - context.reply), context.prompt, 'context-prompt')}
      {context && lens(context.used - context.reply, context.reply, 'context-reply')}
    </svg>
  );
}

export function ContextLegend({ context }: { context: Inspection['context'] }) {
  if (!context) return null;
  return <p className="context-legend"><span className="context-prompt">{context.prompt.toLocaleString('en-US')} tokens of prompt</span><span className="context-reply">{context.reply.toLocaleString('en-US')} of reply</span></p>;
}

const OFFLINE: Record<OfflineState, string> = {
  kept: 'Yes, this page and its code are kept', keeping: 'Keeping this page', failed: 'No, this page couldn’t be kept', off: 'No, this page isn’t kept here',
};

/** The figures someone looks for first, at a size that can be read from across a desk. Blank ones are left out. */
export function Figures({ list }: { list: Reading[] }) {
  const measured = list.filter((r) => r.value !== null);
  if (!measured.length) return null;
  return (
    <dl className="figures">
      {measured.map((r) => {
        const [, number, unit] = /^([\d.,]+)\s*(.*)$/.exec(r.value!) ?? [null, r.value, ''];
        return <div key={r.id}><dt>{r.label}</dt><dd className="numeric">{number}<span> {unit}</span></dd></div>;
      })}
    </dl>
  );
}

/**
 * The column beside a conversation. Where a page has one, the inspector takes its place, so the
 * answer and the field stay exactly where they are. Without one it opens as a sheet.
 */
export const InspectorPlace = createContext<HTMLElement | null>(null);

const onResize = (l: () => void) => { window.addEventListener('resize', l); return () => window.removeEventListener('resize', l); };

/** Counts the wait for the first word on this page's own clock. Null while nothing is being waited for. */
function useWait(last: AgentMessage | null): number | null {
  const waiting = last?.status === 'waiting' ? last.id : null;
  const [wait, setWait] = useState<{ id: string; seconds: number } | null>(null);
  useEffect(() => {
    if (!waiting) return;
    const started = performance.now();
    const t = setInterval(() => setWait({ id: waiting, seconds: Math.floor((performance.now() - started) / 1000) }), 500);
    return () => clearInterval(t);
  }, [waiting]);
  return waiting && wait?.id === waiting ? wait.seconds : null;
}

/** What is running and how fast, under the conversation it belongs to. Closed, it is one live line. */
export function Inspector({ agent, sessionId, last, children }: { agent: Agent; sessionId: string; last: AgentMessage | null; children?: ReactNode }) {
  const engine = useEngine();
  const place = use(InspectorPlace);
  const [open, setOpen] = useState(false);
  const beside = useSyncExternalStore(onResize, () => open && Boolean(place?.getClientRects().length), () => false);
  const root = useRef<HTMLDivElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const id = useId();
  const now = inspect(engine, sessionId);
  const wait = useWait(last);
  useEffect(() => { if (open) void engineHost().refresh(); }, [open]);

  // Only the conversation in front answers the shortcut and the command menu.
  useEffect(() => {
    const flip = () => {
      const front = document.querySelector('.run-sheet');
      if ((!front || front.contains(root.current)) && root.current?.getClientRects().length) setOpen((is) => !is);
    };
    window.addEventListener(INSPECT_EVENT, flip);
    return () => window.removeEventListener(INSPECT_EVENT, flip);
  }, []);
  usePageAction({ id: 'inspect', label: 'Show what the runtime measures', icon: 'device', run: () => window.dispatchEvent(new Event(INSPECT_EVENT)) });
  const close = useCallback(() => { setOpen(false); toggle.current?.focus(); }, []);

  const live = now.simulated ? now.summary
    : last?.status === 'waiting' ? (wait ? `Reading the prompt, ${wait} s so far` : 'Reading the prompt')
      : last?.status === 'streaming' && last.firstTokenMs !== null ? `First word after ${seconds(last.firstTokenMs / 1000)}, still writing` : now.summary;
  const panel = <Panel agent={agent} now={now} />;
  return (
    <div className="inspector" data-open={open || undefined} ref={root}>
      <div className="inspector-row">
        <button type="button" className="inspector-toggle" ref={toggle} aria-expanded={open} aria-controls={open ? id : undefined} onClick={() => setOpen(!open)}>
          {now.context ? <ContextThread context={now.context} /> : <Icon name="device" size={16} />}<span className="numeric">{live}</span><Icon name="right" size={14} className="inspector-arrow" />
        </button>
        {children}
      </div>
      {open && beside && place && createPortal(
        <div className="inspector-side" id={id} onKeyDown={(e) => { if (e.key === 'Escape') close(); }}>
          <div className="inspector-head"><h2>Runtime</h2><button type="button" className="icon-btn" aria-label="Close the inspector" onClick={close}><Icon name="close" /></button></div>
          {panel}
        </div>, place)}
      <Dialog.Root open={open && !beside} onOpenChange={setOpen}>
        <Dialog.Portal>
          <Dialog.Overlay className="overlay over-sheet inspector-veil fade" />
          <Dialog.Content className="sheet over-sheet inspector-sheet rise" id={id} aria-describedby={undefined} onCloseAutoFocus={(e) => { e.preventDefault(); toggle.current?.focus(); }}>
            <div className="inspector-head"><Dialog.Title>Runtime</Dialog.Title><Dialog.Close asChild><button type="button" className="icon-btn" aria-label="Close the inspector"><Icon name="close" /></button></Dialog.Close></div>
            {panel}
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </div>
  );
}

function Panel({ agent, now }: { agent: Agent; now: Inspection }) {
  const offline = useOffline();
  const read = useMintRead(agent.manifest.mint);
  const head = now.answer.filter((r) => (r.id === 'first' || r.id === 'reply') && r.value !== null);
  return (
    <div className="inspector-panel" role="region" aria-label="Runtime inspector" tabIndex={0}>
      <h3>Last answer</h3>
      <Figures list={head} />
      {now.context && <><ContextThread context={now.context} /><ContextLegend context={now.context} /></>}
      <Readings list={now.answer.filter((r) => !head.includes(r))} label="Last answer" />
      <h3>Model</h3>
      <Readings list={now.model} label="Model" />
      <h3>{now.hardware}</h3>
      <Readings list={now.graphics} label={now.hardware} />
      <dl className="readings">
        {agent.source !== 'draft' && <div><dt>Opens without a connection</dt><dd><span>{OFFLINE[offline]}</span></dd></div>}
        {agent.manifest.mint && <div><dt>Mint last read</dt><dd><span>{read ? new Date(read.readAt).toLocaleString() : 'Never'}</span></dd></div>}
      </dl>
      <p className="field-hint">These figures come from {now.runtime} and your browser, and stay in this tab. <Link className="text-link" href="/device">Device settings</Link></p>
    </div>
  );
}
