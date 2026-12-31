'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';
import { ContextLegend, ContextThread, Readings } from '@/components/Inspector';
import { Icon } from '@/components/Icon';
import { useEngine, useRuntime } from '@/components/Runtime';
import { LYRA } from '@/fixtures';
import { agentFromFixture } from '@/lib/agent';
import { ChatSession } from '@/lib/chat/session';
import { engineHost } from '@/lib/engine/host';
import { inspect } from '@/lib/engine/inspect';
import { QUESTION } from './stops';

const lyra = agentFromFixture(LYRA);

/** The question of the drawing, on the visitor's own model, when one is loaded. Every figure is measured. */
export function RealRun() {
  const engine = useEngine();
  const { openRun } = useRuntime();
  const [session] = useState(() => new ChatSession(lyra, engineHost()));
  const { messages, busy } = useSyncExternalStore(session.subscribe, session.getState, session.getState);
  useEffect(() => () => session.erase(), [session]);

  const ready = engine.phase === 'ready';
  const last = messages.at(-1);
  const answer = last?.role === 'agent' ? last : null;
  const now = inspect(engine, session.id);
  const again = Boolean(answer) && !busy;
  return (
    <section className="tech-run" aria-labelledby="run-title">
      <div className="tech-run-text">
        <h2 id="run-title">Now on <em>your chip</em></h2>
        {ready
          ? <p>{engine.profile!.family} is loaded in this tab. Ask it the same question and see what your own device measures.</p>
          : <p>Start Lyra, and close its window once the model has loaded. The same question can then run here, with figures from your own device.</p>}
        {ready
          ? <button type="button" className="btn btn-primary" onClick={() => (busy ? session.stop() : void (again ? session.retry() : session.ask(QUESTION)))}>{busy ? 'Stop' : again ? 'Ask again' : `Ask “${QUESTION}”`}</button>
          : <button type="button" className="btn btn-primary" onClick={() => openRun(lyra)}><Icon name="play" size={15} />Run Lyra</button>}
      </div>
      <div className="tech-run-result">
        {now.simulated && ready && <p className="sim-notice">Simulated engine. It repeats the notes, and no model runs.</p>}
        <p className="tech-run-answer" aria-live="polite" aria-busy={busy}>
          {answer ? answer.error?.message ?? (answer.text || (answer.status === 'stopped' ? 'Stopped before the first word.' : 'Reading the prompt')) : <span>{ready ? 'The answer will appear here.' : 'No model is loaded in this tab.'}</span>}
        </p>
        {answer && now.context && <><ContextThread context={now.context} /><ContextLegend context={now.context} /></>}
        {ready && <Readings list={answer && !busy ? now.answer : now.answer.map((r) => ({ ...r, value: null, why: busy ? 'Measured when this answer ends.' : now.simulated ? r.why : 'Ask the question first.' }))} label="Measured on this device" />}
      </div>
    </section>
  );
}
