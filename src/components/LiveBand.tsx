'use client';

import { useEffect, useRef } from 'react';
import type { Agent } from '@/lib/agent';
import { useSession, useSessionState } from './Conversation';
import { still } from './flight';
import { ThreadBand } from './ThreadBand';

const LIGHTS = 5;
/** The width of one light as a share of the band. */
const WIDE = 0.2;
const RUN = 1150;

/**
 * The agent's threads, which show the model at work: a light leaves the left edge with the question,
 * and then one for each piece of the answer as it is written. A fast model streams, a slow one drips.
 * Each light is a window that moves over a brighter copy, which is held still, so only the compositor works.
 */
export function LiveBand({ agent, className }: { agent: Agent; className: string }) {
  const { messages } = useSessionState(useSession(agent));
  const last = messages.at(-1);
  const beat = last?.role === 'agent' && (last.status === 'waiting' || last.status === 'streaming') ? `${last.id}:${last.text.length}` : null;
  const band = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!beat || still()) return;
    const free = [...(band.current?.querySelectorAll<HTMLElement>('.band-light') ?? [])].find((l) => !l.getAnimations().length);
    const copy = free?.firstElementChild;
    if (!free || !copy) return; // all of them are on their way already
    free.animate([{ transform: 'translateX(-100%)', visibility: 'visible' }, { transform: `translateX(${100 / WIDE}%)`, visibility: 'visible' }], RUN);
    copy.animate([{ transform: `translateX(${WIDE * 100}%)` }, { transform: 'translateX(-100%)' }], RUN);
  }, [beat]);

  return (
    <div className={`live-band ${className}`} ref={band} aria-hidden="true">
      <ThreadBand seed={agent.seed} />
      {Array.from({ length: LIGHTS }, (_, i) => <i key={i} className="band-light"><ThreadBand seed={agent.seed} /></i>)}
    </div>
  );
}
