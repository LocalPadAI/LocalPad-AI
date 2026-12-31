'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { Agent } from '@/lib/agent';
import { firstQuestion, useFirstQuestion } from '@/lib/chat/first-question';
import { engineHost, type EngineState } from '@/lib/engine/host';
import { formatBytes, resolveProfile, type ModelProfile } from '@/lib/engine/profiles';
import { sendThread } from './flight';
import { NotesList } from './Notes';
import { useEngine } from './Runtime';
import { ThreadProgress } from './ThreadBand';

/**
 * Everything between "Run locally" and a conversation: what will be downloaded, from where, and how
 * it is going. Nothing large is fetched until the button here is pressed.
 */
export function RunGate({ agent, children, compact = false, questions = false }: { agent: Agent; children: ReactNode; compact?: boolean; questions?: boolean }) {
  const engine = useEngine();
  const { profile, substituted } = resolveProfile(agent.manifest.runtimeProfile);
  const [notes, setNotes] = useState(false);
  const ready = engine.phase === 'ready' && engine.profile?.modelId === profile.modelId;
  // Only a start that happened here earns the hand-over; a model that was already running does not.
  const [was, setWas] = useState(ready);
  const [justReady, setJustReady] = useState(false);
  if (was !== ready) { setWas(ready); setJustReady(ready); }

  useEffect(() => {
    if (engine.phase === 'idle') void engineHost().check(profile);
  }, [engine.phase, profile]);

  if (ready) return <>{engine.kind === 'simulated' && <SimulatedNotice />}{justReady && <HandOver />}{children}</>;
  if (notes) {
    return (
      <div className="run-body">
        <NotesList manifest={agent.manifest} />
        <div className="run-actions"><button type="button" className="btn" onClick={() => setNotes(false)}>Back to running {agent.manifest.name}</button></div>
      </div>
    );
  }
  return (
    <div className="run-body" data-compact={compact} data-phase={engine.phase} data-questions={(questions && ASKABLE.has(engine.phase)) || undefined}>
      {engine.kind === 'simulated' && <SimulatedNotice />}
      <div className="run-stage" aria-live="polite"><div key={engine.phase}><Stage engine={engine} agent={agent} profile={profile} /></div></div>
      {!questions && ASKABLE.has(engine.phase) && <WaitingQuestion agent={agent} />}
      {substituted && <p className="field-hint">This agent asks for the larger Balanced model. This release has only verified Compact, so Compact will run.</p>}
      <Actions engine={engine} profile={profile} onNotes={() => setNotes(true)} />
      {questions && ASKABLE.has(engine.phase) && <FirstQuestions agent={agent} />}
    </div>
  );
}

const ASKABLE: ReadonlySet<EngineState['phase']> = new Set(['idle', 'checking', 'consent', 'fetching', 'compiling', 'stopped']);

/** The moment the model is ready: a thread leaves the agent's mark and lands on the field where the first question goes. */
function HandOver() {
  const here = useRef<HTMLElement>(null);
  useEffect(() => {
    const panel = here.current?.parentElement;
    const field = panel?.querySelector<HTMLElement>('.composer');
    const mark = panel?.querySelector('[data-mark], .panel-head > svg');
    if (!panel || !field) return;
    if (mark) {
      const a = mark.getBoundingClientRect();
      const b = field.getBoundingClientRect();
      sendThread({ x: a.left + a.width / 2, y: a.bottom }, { x: b.left + 24, y: b.top + 1 }, { duration: 560, bow: 0.2, spread: 7 });
    }
    // The button that was pressed is gone, so the field takes its focus. A touch keyboard stays closed.
    const active = document.activeElement;
    const lost = !active || active === document.body || active === panel;
    if (lost && matchMedia('(pointer: fine)').matches) field.querySelector('textarea')?.focus({ preventScroll: true });
  }, []);
  return <i ref={here} hidden />;
}

/** On the agent's own page a first question can be picked while the model is still on its way. */
function FirstQuestions({ agent }: { agent: Agent }) {
  const chosen = useFirstQuestion(agent.key);
  return (
    <div className="first-questions">
      <h3>Pick a first question</h3>
      <ul>
        {agent.manifest.starterPrompts.map((p) => (
          <li key={p}><button type="button" aria-pressed={chosen === p} onClick={() => (chosen === p ? firstQuestion.drop() : firstQuestion.choose(agent.key, p))}><span>{p}</span></button></li>
        ))}
      </ul>
      <p className="field-hint" role="status">{chosen ? `${agent.manifest.name} answers it once the model is ready.` : ''}</p>
    </div>
  );
}

function WaitingQuestion({ agent }: { agent: Agent }) {
  const chosen = useFirstQuestion(agent.key);
  if (!chosen) return null;
  return <div className="waiting-question"><p>{chosen}</p><p className="field-hint">{agent.manifest.name} answers this once the model is ready.</p></div>;
}

const ERROR_TITLE: Record<string, string> = {
  network: 'The download failed', storage: 'There is not enough storage', integrity: 'A model file did not match', 'device-lost': 'The model stopped running',
};

function SimulatedNotice() {
  return <p className="sim-notice">Simulated engine. Replies repeat the notes, and no model is running.</p>;
}

function Stage({ engine, agent, profile }: { engine: EngineState; agent: Agent; profile: ModelProfile }) {
  const name = agent.manifest.name;
  const total = formatBytes(profile.bytes.total);
  switch (engine.phase) {
    case 'idle':
    case 'checking':
      return <><h3>Checking this device</h3><p>Looking for WebGPU, free storage and a cached model.</p><ThreadProgress fraction={null} label="Checking this device" /></>;
    case 'consent':
    case 'ready':
      return (
        <>
          <h3>{engine.cached ? `${name} is ready to start` : `Run ${name} on this device`}</h3>
          <p>
            {engine.cached
              ? 'The model is already in this browser, so nothing is downloaded. Your questions are answered in this tab.'
              : `${name} needs an AI model. It downloads once and stays in this browser, and every LocalPad agent can use it. Your questions are answered in this tab and are not sent anywhere.`}
          </p>
          <dl className="facts">
            <div><dt>Model</dt><dd>{profile.family}, {profile.label}</dd></div>
            <div><dt>Download</dt><dd className="numeric">{engine.cached ? 'None, already on this device' : total}</dd></div>
            <div><dt>From</dt><dd>{engine.cached ? 'This browser’s storage' : 'huggingface.co'}</dd></div>
            {engine.storage && !engine.cached && <div><dt>Storage free here</dt><dd className="numeric">{formatBytes(engine.storage.quota - engine.storage.usage)}</dd></div>}
          </dl>
        </>
      );
    case 'fetching': {
      const done = engine.fraction === null ? null : profile.bytes.total - profile.bytes.weights * (1 - engine.fraction);
      return (
        <>
          <h3>Downloading the model</h3>
          <p className="numeric">{done === null ? `${total} from huggingface.co` : `${formatBytes(done)} of ${total}`}</p>
          <ThreadProgress key="download" fraction={done === null ? null : done / profile.bytes.total} label="Model download" />
          <p className="field-hint">You can stop at any time. Finished parts are kept.</p>
        </>
      );
    }
    case 'compiling':
      return (
        <>
          <h3>Preparing the model</h3>
          <p>{engine.step === 'shaders' ? 'Building shaders for your graphics hardware.' : engine.step === 'start' ? 'Starting.' : 'Loading weights into graphics memory.'}</p>
          <ThreadProgress key="prepare" fraction={engine.fraction} label="Preparing the model" tighten />
          <p className="field-hint">Nothing is being downloaded.</p>
        </>
      );
    case 'stopped':
      return <><h3>Stopped</h3><p>{engine.cached ? 'The model is on this device but not loaded.' : 'The download is not finished. Starting again picks up from the parts that were saved.'}</p></>;
    case 'error':
      return <><h3>{ERROR_TITLE[engine.error?.code ?? ''] ?? 'The model did not start'}</h3><p>{engine.error?.message}</p>{engine.error?.code === 'memory' || engine.error?.code === 'device-lost' ? <p className="field-hint">Closing other tabs that use graphics can free enough memory.</p> : null}</>;
    case 'unsupported':
      return (
        <>
          <h3>This browser can’t run {name}</h3>
          <p>{engine.error?.message} Try a current version of Chrome or Edge on a computer with a graphics chip from the last few years.</p>
          <p className="field-hint">You can still read everything {name} knows. LocalPad never switches to a remote AI.</p>
        </>
      );
  }
}

function Actions({ engine, profile, onNotes }: { engine: EngineState; profile: ModelProfile; onNotes: () => void }) {
  const start = () => void engineHost().start(profile);
  const { phase, cached } = engine;
  const loading = phase === 'fetching' || phase === 'compiling';
  return (
    <div className="run-actions">
      {phase === 'consent' && <button type="button" className="btn btn-primary" onClick={start}>{cached ? 'Start with cached model' : 'Download & run'}</button>}
      {loading && <button type="button" className="btn" onClick={() => engineHost().stop()}>Stop</button>}
      {phase === 'stopped' && <button type="button" className="btn btn-primary" onClick={start}>{cached ? 'Start with cached model' : 'Resume download'}</button>}
      {phase === 'error' && <button type="button" className="btn btn-primary" onClick={start}>Try again</button>}
      <button type="button" className={phase === 'unsupported' ? 'btn btn-primary' : 'btn btn-quiet'} onClick={onNotes}>Read project notes</button>
    </div>
  );
}
