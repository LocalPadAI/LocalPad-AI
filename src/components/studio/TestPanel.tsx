'use client';

import { useEffect, useRef } from 'react';
import { Conversation, useSession, useSessionState } from '@/components/Conversation';
import { DeviceBadge } from '@/components/DeviceBadge';
import { Icon } from '@/components/Icon';
import { Rosette } from '@/components/Rosette';
import { RunGate } from '@/components/RunGate';
import { ThreadBand } from '@/components/ThreadBand';
import type { Agent } from '@/lib/agent';

/**
 * A live chat with one frozen version of the draft. After an edit that could change an answer, the
 * old conversation stays readable but nothing more can be asked of it.
 */
export function TestPanel({ agent, stale, onFresh }: { agent: Agent; stale: 'notes' | 'settings' | null; onFresh: () => void }) {
  const { manifest } = agent;
  const { messages } = useSessionState(useSession(agent));
  const panel = useRef<HTMLElement>(null);
  const asked = useRef(false);

  useEffect(() => {
    if (!asked.current) return;
    asked.current = false;
    // On a touch screen, focusing the field would open the keyboard over the panel.
    const target = matchMedia('(pointer: coarse)').matches ? panel.current : panel.current?.querySelector<HTMLElement>('.composer textarea');
    target?.focus({ preventScroll: true });
  }, [manifest.revision]);
  const fresh = () => { asked.current = true; onFresh(); };

  return (
    <section className="panel test-panel" ref={panel} aria-label={`Test chat with ${manifest.name}`} tabIndex={-1} data-stale={stale !== null || undefined}>
      <header className="panel-head">
        <Rosette seed={agent.seed} size={52} />
        <div className="panel-id"><h2>{manifest.name}</h2><p>{manifest.symbol ? <>${manifest.symbol}<span aria-hidden="true">  ·  </span></> : ''}Preview</p></div>
        <DeviceBadge agent={agent} />
        <button type="button" className="icon-btn bare" aria-label="Start fresh test" disabled={!messages.length} onClick={fresh}><Icon name="retry" /></button>
      </header>
      <ThreadBand className="band" seed={agent.seed} />
      <RunGate agent={agent} compact>
        <Conversation key={manifest.revision} agent={agent} footnote="Only you can see this test chat." />
      </RunGate>
      <div role="status" className="stale-region">
        {stale && (
          <div className="stale">
            <p>{stale === 'notes' ? 'These answers used your notes before the last edit.' : 'These answers used your settings before the last edit.'}</p>
            <button type="button" className="btn btn-primary btn-small" onClick={fresh}>Start fresh test</button>
          </div>
        )}
      </div>
    </section>
  );
}
