'use client';

import { useEffect, useRef, useState } from 'react';
import { Conversation, useSession, useSessionState } from '@/components/Conversation';
import { Icon } from '@/components/Icon';
import { LiveBand } from '@/components/LiveBand';
import { Rosette } from '@/components/Rosette';
import { RunGate } from '@/components/RunGate';
import type { Agent } from '@/lib/agent';
import { CorrectAnswer, type Correction } from './CorrectAnswer';

/**
 * A live chat with one frozen version of the draft. After an edit that could change an answer, the
 * old conversation stays readable but nothing more can be asked of it.
 */
export function TestPanel({ agent, stale, onFresh, full, onCorrect }: { agent: Agent; stale: 'notes' | 'settings' | null; onFresh: () => void; full: (question: string) => boolean; onCorrect: (c: Correction) => void }) {
  const { manifest } = agent;
  const { messages } = useSessionState(useSession(agent));
  const panel = useRef<HTMLElement>(null);
  const asked = useRef(false);
  const [correcting, setCorrecting] = useState<Correction | null>(null);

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
        <p className="on-device">On device</p>
        <button type="button" className="icon-btn bare" aria-label="Start fresh test" disabled={!messages.length} onClick={fresh}><Icon name="retry" /></button>
      </header>
      <LiveBand className="band" agent={agent} />
      <RunGate agent={agent} compact>
        <Conversation key={manifest.revision} agent={agent} footnote="Only you can see this test chat." onCorrect={setCorrecting} />
      </RunGate>
      <CorrectAnswer from={correcting} full={full} onClose={() => setCorrecting(null)} onSave={(c) => { setCorrecting(null); asked.current = true; onCorrect(c); }} />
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
