'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { Agent } from '@/lib/agent';
import { firstQuestion, useFirstQuestion } from '@/lib/chat/first-question';
import { engineHost, type EngineState } from '@/lib/engine/host';
import { DEFAULT_PROFILE, formatBytes, MODELS, type ModelProfile, type Resolved } from '@/lib/engine/profiles';
import { downloaded, spoken } from '@/lib/engine/spoken';
import { useOnline } from '@/lib/online';
import { sendThread } from './flight';
import { memoryKind, memoryNeed, ModelPicker } from './ModelPicker';
import { NotesList } from './Notes';
import { ProcessorNote } from './ProcessorNote';
import { useEngine } from './Runtime';
import { ThreadProgress } from './ThreadBand';
import { useModel, useModelCheck } from './useModel';

type Props = { agent: Agent; children: ReactNode; compact?: boolean; questions?: boolean };

/** Says how the start is going. It stays in place when the conversation takes over, so the end is heard as well. */
export function RunGate(props: Props) {
  const engine = useEngine();
  const { profile, ready } = useModel(props.agent.manifest.runtimeProfile);
  const name = props.agent.manifest.name;
  // A model that already ran when this page opened is not news.
  const [quiet, setQuiet] = useState(ready);
  if (quiet && !ready) setQuiet(false);
  const text = quiet ? '' : spoken(ready ? { ...engine, phase: 'ready' } : engine, profile, name);
  return <><p className="visually-hidden" role="status" data-said="start">{text}</p><Gate {...props} /></>;
}

/**
 * Everything between "Run locally" and a conversation: what will be downloaded, from where, and how
 * it is going. Nothing large is fetched until the button here is pressed.
 */
function Gate({ agent, children, compact = false, questions = false }: Props) {
  const engine = useEngine();
  const model = useModel(agent.manifest.runtimeProfile);
  const { profile, ready } = model;
  const [view, setView] = useState<'stage' | 'notes' | 'models'>('stage');
  // Only a start that happened here earns the hand-over; a model that was already running does not.
  const [was, setWas] = useState(ready);
  const [justReady, setJustReady] = useState(false);
  if (was !== ready) { setWas(ready); setJustReady(ready); }

  useModelCheck(model);

  if (ready) return <>{engine.kind === 'simulated' && <SimulatedNotice />}{justReady && <HandOver />}{children}</>;
  if (view === 'notes') {
    return (
      <div className="run-body">
        <NotesList manifest={agent.manifest} />
        <div className="run-actions"><button type="button" className="btn" onClick={() => setView('stage')}>Back to running {agent.manifest.name}</button></div>
      </div>
    );
  }
  if (view === 'models') {
    return (
      <div className="run-body" data-view="models">
        <div><h3>Choose a model</h3><p>LocalPad remembers it on this device and uses it for every agent. Nothing is downloaded until you press the button on the next screen.</p></div>
        <ModelPicker selected={profile} />
        <div className="run-actions"><button type="button" className="btn btn-primary" onClick={() => setView('stage')}>Continue with {profile.family}</button></div>
      </div>
    );
  }
  return (
    <div className="run-body" data-compact={compact} data-phase={engine.phase} data-questions={(questions && ASKABLE.has(engine.phase)) || undefined}>
      {engine.kind === 'simulated' && <SimulatedNotice />}
      <div className="run-stage"><div key={engine.phase}><Stage engine={engine} agent={agent} profile={profile} onModels={() => setView('models')} /></div></div>
      {!questions && ASKABLE.has(engine.phase) && <WaitingQuestion agent={agent} />}
      <ModelNote {...model} />
      <Unconnected engine={engine} name={agent.manifest.name} />
      <Actions engine={engine} profile={profile} onNotes={() => setView('notes')} onModels={() => setView('models')} />
      {questions && ASKABLE.has(engine.phase) && <FirstQuestions agent={agent} />}
    </div>
  );
}

/** Says so whenever the model that runs is not the one the agent suggests. */
function ModelNote({ profile, suggested, because }: Resolved) {
  if (because === 'processor') return <ProcessorNote />;
  if (because === 'untested') return <p className="field-hint">This agent suggests {suggested.family}. We haven’t tested that model from start to finish, so {profile.family} runs unless you choose it.</p>;
  if (because === 'chosen' && profile !== suggested) return <p className="field-hint">You chose {profile.family}, {profile.label} on this device. This agent suggests {suggested.family}, {suggested.label}.</p>;
  return null;
}

/** Without a connection a start works only from files that are already here, and it is better to know before pressing. */
function Unconnected({ engine: { phase, cached }, name }: { engine: EngineState; name: string }) {
  const online = useOnline();
  if (online || (phase !== 'consent' && phase !== 'stopped')) return null;
  return cached
    ? <p className="field-hint">You’re offline. {name} can still start, because the model is already here.</p>
    : <p className="notice warn"><strong>You’re offline</strong>The model has to be downloaded once before {name} can run here. Connect first, then press the button.</p>;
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

/** Reasons that can belong to one model, while a smaller one still runs. */
const MODEL_ONLY: ReadonlySet<string> = new Set(['no-f16', 'limits']);

const ERROR_TITLE: Record<string, string> = {
  network: 'The download failed', storage: 'There is not enough storage', integrity: 'A model file did not match', 'device-lost': 'The model stopped running',
};

function SimulatedNotice() {
  return <p className="sim-notice">Simulated engine. Replies repeat the notes, and no model is running.</p>;
}

function Stage({ engine, agent, profile, onModels }: { engine: EngineState; agent: Agent; profile: ModelProfile; onModels: () => void }) {
  const name = agent.manifest.name;
  const total = formatBytes(profile.bytes.total);
  const here = engine.models?.[profile.profile].stored ?? 0;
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
            <div><dt>Model</dt><dd>{profile.family}, {profile.label}<button type="button" className="change" onClick={onModels}>Change</button></dd></div>
            <div><dt>Download</dt><dd className="numeric">{engine.cached ? 'None, already on this device' : here ? `${formatBytes(profile.bytes.total - here)} left of ${total}` : total}</dd></div>
            <div><dt>{profile.runsOn === 'processor' ? 'Memory it takes' : 'Graphics memory it needs'}</dt><dd className="numeric">About {memoryNeed(profile)}</dd></div>
            <div><dt>From</dt><dd>{engine.cached ? 'This browser’s storage' : 'huggingface.co'}</dd></div>
            {engine.storage && !engine.cached && engine.storage.quota - engine.storage.usage < 5e9 && <div><dt>Storage free here</dt><dd className="numeric">{formatBytes(engine.storage.quota - engine.storage.usage)}</dd></div>}
          </dl>
          {!profile.tested && <p className="notice warn"><strong>Not tested yet</strong>We haven’t run {profile.family}, {profile.label} from start to finish. It may fail to start or answer badly.</p>}
        </>
      );
    case 'fetching': {
      const done = downloaded(engine, profile);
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
          <p>{engine.step === 'shaders' ? 'Building shaders for your graphics hardware.' : engine.step === 'start' ? 'Starting.' : `Loading weights into ${memoryKind(profile)}.`}</p>
          <ThreadProgress key="prepare" fraction={engine.fraction} label="Preparing the model" tighten />
          <p className="field-hint">Nothing is being downloaded.</p>
        </>
      );
    case 'stopped':
      return <><h3>Stopped</h3><p>{engine.cached ? 'The model is on this device but not loaded.' : 'The download is not finished. Starting again picks up from the parts that were saved.'}</p></>;
    case 'error':
      return <><h3>{ERROR_TITLE[engine.error?.code ?? ''] ?? 'The model did not start'}</h3><p>{engine.error?.message}</p>{profile.runsOn === 'graphics' && (engine.error?.code === 'memory' || engine.error?.code === 'device-lost') ? <p className="field-hint">Closing other tabs that use graphics can free enough memory.</p> : null}</>;
    case 'unsupported':
      return (
        <>
          <h3>{engine.error && MODEL_ONLY.has(engine.error.code) && profile !== DEFAULT_PROFILE ? `This device can’t run ${profile.family}, ${profile.label}` : `This browser can’t run ${name}`}</h3>
          <p>{engine.error?.message}{(profile === DEFAULT_PROFILE || profile.runsOn === 'processor') && ' Try a current version of Chrome or Edge on a computer with a graphics chip from the last few years.'}</p>
          <p className="field-hint">You can still read everything {name} knows. LocalPad never switches to a remote AI.</p>
        </>
      );
  }
}

function Actions({ engine, profile, onNotes, onModels }: { engine: EngineState; profile: ModelProfile; onNotes: () => void; onModels: () => void }) {
  const start = () => void engineHost().start(profile);
  const { phase, cached } = engine;
  const loading = phase === 'fetching' || phase === 'compiling';
  const other = (phase === 'unsupported' || phase === 'error') && MODELS.some((m) => m !== profile && !engine.models?.[m.profile].problem && engine.models);
  return (
    <div className="run-actions">
      {phase === 'consent' && <button type="button" className="btn btn-primary" onClick={start}>{cached ? 'Start with cached model' : 'Download & run'}</button>}
      {loading && <button type="button" className="btn" onClick={() => engineHost().stop()}>Stop</button>}
      {phase === 'stopped' && <button type="button" className="btn btn-primary" onClick={start}>{cached ? 'Start with cached model' : 'Resume download'}</button>}
      {phase === 'error' && <button type="button" className="btn btn-primary" onClick={start}>Try again</button>}
      {other && <button type="button" className={phase === 'unsupported' ? 'btn btn-primary' : 'btn'} onClick={onModels}>Choose another model</button>}
      <button type="button" className={phase === 'unsupported' && !other ? 'btn btn-primary' : 'btn btn-quiet'} onClick={onNotes}>Read project notes</button>
    </div>
  );
}
