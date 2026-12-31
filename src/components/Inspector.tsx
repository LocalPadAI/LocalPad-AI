'use client';

import Link from 'next/link';
import { useEffect, useId, useState, type ReactNode } from 'react';
import type { Agent } from '@/lib/agent';
import { engineHost } from '@/lib/engine/host';
import { inspect, type Inspection, type Reading } from '@/lib/engine/inspect';
import { useMintRead } from '@/lib/mint-read';
import { useOffline, type OfflineState } from '@/lib/offline';
import { Icon } from './Icon';
import { useEngine } from './Runtime';

/** A value the browser or WebLLM gave, or the reason there is none. */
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

/** What is running and how fast, under the conversation it belongs to. Closed, it shows the last answer's figures. */
export function Inspector({ agent, children }: { agent: Agent; children?: ReactNode }) {
  const engine = useEngine();
  const offline = useOffline();
  const read = useMintRead(agent.manifest.mint);
  const [open, setOpen] = useState(false);
  const id = useId();
  const now = inspect(engine);
  useEffect(() => { if (open) void engineHost().refresh(); }, [open]);
  return (
    <div className="inspector" data-open={open || undefined}>
      <div className="inspector-row">
        <button type="button" className="inspector-toggle" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>
          <Icon name="device" size={16} /><span className="numeric">{now.summary}</span><Icon name="down" size={14} className="inspector-arrow" />
        </button>
        {children}
      </div>
      {open && (
        <div className="inspector-panel" id={id} role="region" aria-label="Runtime inspector" tabIndex={0}>
          <h3>Last answer</h3>
          {now.context && <><ContextThread context={now.context} /><ContextLegend context={now.context} /></>}
          <Readings list={now.answer} label="Last answer" />
          <h3>Model</h3>
          <Readings list={now.model} label="Model" />
          <h3>Graphics</h3>
          <Readings list={now.graphics} label="Graphics" />
          <dl className="readings">
            {agent.source !== 'draft' && <div><dt>Opens without a connection</dt><dd><span>{OFFLINE[offline]}</span></dd></div>}
            {agent.manifest.mint && <div><dt>Mint last read</dt><dd><span>{read ? new Date(read.readAt).toLocaleString() : 'Never'}</span></dd></div>}
          </dl>
          <p className="field-hint">These figures come from WebLLM and your browser, and stay in this tab. <Link className="text-link" href="/device">Device settings</Link></p>
        </div>
      )}
    </div>
  );
}
