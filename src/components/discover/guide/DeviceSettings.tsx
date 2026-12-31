'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { FIXTURES } from '@/fixtures';
import { agentFromFixture } from '@/lib/agent';
import { dropSession } from '@/lib/chat/session';
import { engineHost, type EngineState } from '@/lib/engine/host';
import { modelChoice } from '@/lib/engine/choice';
import { usableBinding } from '@/lib/engine/compat';
import { inspect } from '@/lib/engine/inspect';
import { ALL_MODELS, formatBytes, MODELS, type ModelProfile } from '@/lib/engine/profiles';
import type { EngineErrorCode } from '@/lib/engine/types';
import { forgetOffline, offlinePages } from '@/lib/offline';
import { onStoreChange, store } from '@/lib/store/db';
import { ownDocuments } from '@/lib/store/documents';
import { Icon } from '../../Icon';
import { ContextLegend, ContextThread, Figures, Readings } from '../../Inspector';
import { ModelPicker } from '../../ModelPicker';
import { processorReason } from '../../ProcessorNote';
import { useEngine, useRuntime } from '../../Runtime';
import { ThreadProgress } from '../../ThreadBand';
import { useModel, useModelCheck } from '../../useModel';
import { Confirm } from './Confirm';
import { processorChecks, type Check } from './processor-checks';

/** Keeps the number and its unit on one line. */
const bytes = (n: number) => formatBytes(n).replace(' ', '\u00a0');
const lyra = agentFromFixture(FIXTURES[0]!);

export function DeviceSettings() {
  const engine = useEngine();
  const model = useModel();
  const { profile } = model;
  useModelCheck(model);

  return (
    <>
      <Verdict engine={engine} profile={profile} />
      <Checks engine={engine} profile={profile} />
      <ModelFiles engine={engine} profile={profile} />
      <RuntimeReport engine={engine} />
      <LocalRecords />
    </>
  );
}

/** Codes that mean the device itself falls short. Everything else is a failure that can pass. */
const SHORTFALL: readonly EngineErrorCode[] = ['insecure', 'no-webgpu', 'no-adapter', 'no-f16', 'limits', 'no-simd', 'low-memory'];
const short = (e: EngineState) => Boolean(e.error && SHORTFALL.includes(e.error.code));
/** Another model has everything it needs here, so only the chosen one is out of reach. */
const another = (e: EngineState, profile: ModelProfile) => MODELS.some((m) => m !== profile && e.models && !e.models[m.profile].problem);

type Part = { engine: EngineState; profile: ModelProfile };

function Verdict({ engine, profile }: Part) {
  const checking = engine.phase === 'idle' || engine.phase === 'checking';
  let title: ReactNode = 'Checking this browser';
  let text: ReactNode = 'Looking for WebGPU, a graphics adapter and a cached model. This takes a moment and downloads nothing.';
  if (short(engine) && another(engine, profile)) {
    title = <>{profile.family}, {profile.label} <em>can’t run here</em></>;
    text = <>{engine.error!.message} Another model fits this device. You can choose it below.</>;
  } else if (short(engine)) {
    title = <>This browser can’t <em>run agents</em></>;
    text = <>{engine.error!.message} {profile.runsOn === 'graphics' && 'The model needs it, so agents can’t answer here. '}Try a current version of Chrome or Edge on a computer with a graphics chip from the last few years.</>;
  } else if (engine.phase === 'error') {
    title = engine.error?.code === 'storage' ? <>This browser is <em>short of space</em></> : <>The model <em>didn’t start</em></>;
    text = <>{engine.error?.message} {engine.error?.code === 'storage' ? 'Free some disk space, then check again.' : 'You can check again, or run an agent to retry.'}</>;
  } else if (engine.phase === 'ready') {
    title = <>The model is <em>running here</em></>;
    text = `It’s loaded ${profile.runsOn === 'processor' ? 'and runs on your processor' : 'in graphics memory'} for this tab. Any agent you open now starts straight away.`;
  } else if (!checking) {
    title = <>This browser can <em>run agents</em></>;
    text = processorReason(engine) ?? 'It has what the model needs. The last test is starting the model, because a page can’t measure free graphics memory in advance.';
  }
  return (
    <div className="page-head device-head" aria-live="polite" aria-busy={checking}>
      <h1>{title}</h1>
      <p>{text}</p>
    </div>
  );
}

function readChecks(engine: EngineState, profile: ModelProfile): Check[] {
  if (profile.runsOn === 'processor') return processorChecks(engine, profile);
  const code = engine.error?.code;
  const waiting = (engine.phase === 'idle' || engine.phase === 'checking') && !engine.device;
  const order: EngineErrorCode[] = ['insecure', 'no-webgpu', 'no-adapter'];
  const failedAt = code ? order.indexOf(code) : -1;
  const step = (at: number): Check['state'] => (waiting ? 'unknown' : failedAt === at ? 'no' : failedAt > -1 && failedAt < at ? 'unknown' : 'yes');
  const skipped = waiting ? 'Checking' : 'Not checked';
  const device = engine.device;
  const f16 = device?.features.includes('shader-f16');
  const piece = device ? usableBinding(device) : 0;
  const free = engine.storage && Math.max(0, engine.storage.quota - engine.storage.usage);
  const missing = profile.bytes.total - (engine.models?.[profile.profile].stored ?? 0);
  const chip = device ? [device.vendor, device.architecture].filter(Boolean).join(' ') : '';
  const chipName = chip && chip[0]!.toUpperCase() + chip.slice(1);
  const say = (state: Check['state'], yes: string, no: string) => (state === 'yes' ? yes : state === 'no' ? no : skipped);
  const adapter = step(2);
  return [
    { name: 'Secure page', state: step(0), value: say(step(0), 'Yes', 'No'), detail: 'Browsers only allow local AI on https pages.' },
    { name: 'WebGPU', state: step(1), value: say(step(1), 'Available', 'Not offered here'), detail: 'Lets a web page use the graphics chip. The model needs it.' },
    { name: 'Graphics adapter', state: adapter, value: say(adapter, chipName || 'Found', 'None found'), detail: 'The chip that does the work. Some browsers hide its name.' },
    {
      name: 'Largest piece a shader can use', state: !device ? 'unknown' : piece >= profile.gpu.largestTensor.bytes ? 'yes' : 'no', value: device ? (piece ? bytes(piece) : 'Too small') : skipped,
      detail: `What WebLLM can use at once on this adapter. The largest part of the model takes ${bytes(profile.gpu.largestTensor.bytes)}.`,
    },
    {
      name: '16-bit shaders', state: !device ? 'unknown' : f16 ? 'yes' : profile.requiresF16 ? 'no' : 'unknown', value: device ? (f16 ? 'Supported' : 'Not supported') : skipped,
      detail: profile.requiresF16 ? 'The model you chose is compiled to use them.' : 'Optional. The chosen model works without them.',
    },
    {
      name: 'Storage free for this site', state: free === null ? 'unknown' : missing <= 0 || free >= missing ? 'yes' : 'no',
      value: waiting ? 'Checking' : free === null ? 'Not reported' : `About ${bytes(free)}`, detail: missing <= 0 ? 'An estimate from the browser. The model is already here.' : `An estimate from the browser. ${bytes(missing)} of the model is still to download.`,
    },
    { name: 'Graphics memory', state: 'unknown', value: 'Unknown', detail: `Browsers don’t reveal it. WebLLM says this model needs about ${bytes(profile.gpu.webllmNeedsMB * 1e6)}, and only starting it shows whether that fits.` },
  ];
}

function Checks({ engine, profile }: Part) {
  const busy = engine.phase === 'checking' || engine.phase === 'fetching' || engine.phase === 'compiling' || engine.phase === 'ready';
  const lacking = short(engine) && !another(engine, profile);

  return (
    <section className="device-checks" aria-labelledby="checks">
      <div className="device-side">
        <h2 id="checks">What we found</h2>
        {engine.kind === 'simulated' && <p className="sim-notice">Simulated engine. These results don’t describe your hardware.</p>}
        {lacking && (
          <div className="device-without">
            <p>Without the model you can still:</p>
            <ul>
              <li>Read every agent’s notes, instructions and settings</li>
              <li>Save agents and search Discover</li>
              <li>Write, import and export drafts</li>
            </ul>
            <p>LocalPad never switches to a remote AI.</p>
          </div>
        )}
        <button type="button" className="btn btn-small" disabled={busy} onClick={() => void engineHost().check(profile)}><Icon name="retry" size={16} />Check again</button>
      </div>
      <dl className="check-list">
        {readChecks(engine, profile).map((c) => (
          <div key={c.name} data-state={c.state}>
            <dt>{c.name}<span>{c.detail}</span></dt>
            <dd>{c.state === 'yes' && <Icon name="check" size={17} />}{c.value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function ModelFiles({ engine, profile }: Part) {
  const size = bytes(profile.bytes.total);
  const { openRun, notify } = useRuntime();
  const { phase, cached } = engine;
  const loading = phase === 'fetching' || phase === 'compiling';
  const state = phase === 'fetching' ? 'Downloading the model'
    : phase === 'compiling' ? 'Loading the model'
      : phase === 'ready' ? 'The model is loaded'
        : cached ? 'The model is on this device'
          : cached === false ? 'No model on this device' : 'Looking for the model';
  const about = phase === 'ready' ? 'Unloading frees its memory. The files stay, so the next start needs no download.'
    : loading ? 'Finished parts are kept if you stop.'
      : short(engine) ? (cached ? 'This browser can’t run the model, so you can remove the files.' : 'This browser can’t run the model, so LocalPad won’t download it.')
      : cached ? 'Agents start from these files without a download. Removing them affects every LocalPad agent in this browser.'
        : `The first agent you run asks before it downloads ${size}. After that every agent shares the files.`;
  // Deleting takes a moment, and the pressed button gets the focus back before it disappears.
  const settle = () => requestAnimationFrame(() => { if (document.activeElement === document.body) document.getElementById('model')?.focus(); });
  const remove = (m: ModelProfile) => void engineHost().removeModel(m).then(() => { notify('Model files removed'); settle(); }, () => notify('The files couldn’t be removed. Reload the page and try again.'));
  const others = ALL_MODELS.filter((m) => m !== profile && (engine.models?.[m.profile].stored ?? 0) > 0);
  const partly = !cached && !loading && (engine.models?.[profile.profile].stored ?? 0) > 0;
  const unload = () => void engineHost().unload().then(() => notify('Model unloaded from memory'));

  return (
    <section className="device-model" aria-labelledby="model">
      <div className="device-model-text">
        <div aria-live="polite"><h2 id="model" tabIndex={-1}>{state}</h2></div>
        <p>{about}</p>
        {loading && <ThreadProgress fraction={engine.fraction} label={state} />}
        <div className="device-model-actions">
          {loading && <button type="button" className="btn" onClick={() => engineHost().stop()}>Stop</button>}
          {phase === 'ready' && <button type="button" className="btn" onClick={unload}>Unload from memory</button>}
          {(cached || partly) && !loading && (
            <Confirm
              trigger={<button type="button" className="btn"><Icon name="trash" />Remove model files</button>}
              title="Remove the model files?" action="Remove files" onConfirm={() => remove(profile)} fallback="model"
            >
              <p>This deletes {bytes(cached ? profile.bytes.total : engine.models![profile.profile].stored)} from this browser{phase === 'ready' ? ' and stops the model' : ''}. Running an agent again means downloading it again. Drafts, saved agents and chats stay.</p>
            </Confirm>
          )}
          {cached === false && !loading && !short(engine) && <button type="button" className="btn" onClick={() => openRun(lyra)}><Icon name="play" size={15} />Run Lyra</button>}
        </div>
      </div>
      <div className="device-model-choice">
        <ModelPicker selected={profile} />
        {others.length > 0 && !loading && (
          <ul className="other-files" aria-label="Files of other models">
            {others.map((m) => (
              <li key={m.modelId}>
                <span>{m.family}, {m.label} is also here, {bytes(engine.models![m.profile].stored)}</span>
                <Confirm trigger={<button type="button" className="btn btn-small" aria-label={`Remove ${m.family}, ${m.label}`}>Remove</button>} title={`Remove ${m.family}, ${m.label}?`} action="Remove files" onConfirm={() => remove(m)} fallback="model">
                  <p>This deletes {bytes(engine.models![m.profile].stored)} from this browser. The model you chose stays.</p>
                </Confirm>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

/** The full inspector. The same figures sit under every conversation in short form. */
function RuntimeReport({ engine }: { engine: EngineState }) {
  const now = inspect(engine);
  // Measured figures stand on their own above. What is missing is listed here, with the reason.
  const blank = now.answer.filter((r) => r.value === null);
  const groups = ([['Last answer', blank], ['Model', now.model], [now.hardware, now.graphics]] as const).filter(([, list]) => list.length);
  return (
    <section className="device-report" aria-labelledby="report">
      <div className="device-data-head">
        <h2 id="report">What the runtime <em>reports</em></h2>
        <p>These figures come from {now.runtime} and your browser. A blank means nothing was measured, and says why. Nothing here is sent.</p>
      </div>
      {now.simulated && <p className="sim-notice">Simulated engine. No model runs, so there are no speeds to show.</p>}
      {!now.simulated && (
        <div className="report-window">
          <ContextThread context={now.context} />
          {now.context ? <ContextLegend context={now.context} /> : <p className="context-legend">The model’s context window. Ask an agent something, and the part it used opens here.</p>}
        </div>
      )}
      {now.answer.some((r) => r.value !== null) && <Figures list={now.answer} />}
      {groups.map(([title, list]) => (
        <div className="report-group" key={title}>
          <h3>{title}</h3>
          <Readings list={list} label={title} />
        </div>
      ))}
    </section>
  );
}

type Counts = { drafts: number; saved: number; recents: number; chats: number; documents: number; pages: number };

function useCounts(): Counts | 'blocked' | null {
  const [counts, setCounts] = useState<Counts | 'blocked' | null>(null);
  useEffect(() => {
    let turn = 0;
    const load = async () => {
      const mine = ++turn;
      const next = await Promise.all([store.drafts.list(), store.saved.list(), store.recents.list(), store.transcripts.list(), ownDocuments.count(), offlinePages()])
        .then(([d, s, r, t, documents, p]) => ({ drafts: d.length, saved: s.length, recents: r.length, chats: t.length, documents, pages: p.length }), () => 'blocked' as const);
      if (mine === turn) setCounts(next);
    };
    void load();
    const off = [onStoreChange(() => void load()), ownDocuments.subscribe(() => void load())];
    return () => { turn = -1; off.forEach((stop) => stop()); };
  }, []);
  return counts;
}

const erase = {
  drafts: async () => { for (const d of await store.drafts.list()) await store.drafts.remove(d.id); },
  saved: async () => { for (const s of await store.saved.list()) await store.saved.toggle(s.key); },
  recents: () => store.recents.clear(),
  pages: () => forgetOffline(),
  chats: async () => { for (const t of await store.transcripts.list()) { dropSession(t.agentKey); await store.transcripts.remove(t.agentKey); } },
  documents: () => ownDocuments.clear(),
};

function LocalRecords() {
  const { notify } = useRuntime();
  const counts = useCounts();
  const act = useCallback((work: () => Promise<unknown>, done: string) => void work().then(() => notify(done), () => notify('That didn’t work. Reload the page and try again.')), [notify]);
  const everything = async () => {
    const open = [...FIXTURES.map((f) => `example:${f.id}`), ...(await store.recents.list()).map((r) => r.key), ...(await store.transcripts.list()).map((t) => t.agentKey), ...(await store.drafts.list()).map((d) => `draft:${d.id}`)];
    open.forEach(dropSession);
    await store.clearAll();
    await ownDocuments.clear();
    await forgetOffline();
    await engineHost().removeAllModels();
    modelChoice.set(null);
  };

  const rows = [
    { id: 'drafts', name: 'Drafts', about: 'Agents you’re writing, with their notes and images.', action: 'Erase drafts', title: 'Erase every draft?', warn: 'Drafts exist only in this browser. Export the ones you want to keep first.', done: 'Drafts erased' },
    { id: 'saved', name: 'Saved agents', about: 'Your bookmarks. The agents themselves are public.', action: 'Erase saved', title: 'Erase your saved agents?', warn: 'This empties the Saved list in Discover. The agents stay where they are.', done: 'Saved agents erased' },
    { id: 'recents', name: 'Recently opened', about: 'The last agents you ran, up to 12.', action: 'Erase recents', title: 'Erase recently opened?', warn: 'This empties the Recently opened list in Discover.', done: 'Recently opened erased' },
    { id: 'chats', name: 'Saved chats', about: 'Only conversations where you pressed Save chat.', action: 'Erase chats', title: 'Erase every saved chat?', warn: 'Saved chats exist only in this browser, so they can’t be brought back.', done: 'Saved chats erased' },
    { id: 'documents', name: 'Your documents', about: 'Files you added to a chat. No agent’s creator can see them.', action: 'Erase documents', title: 'Erase your documents?', warn: 'The copies LocalPad keeps are deleted. The original files on your computer stay. Passages quoted in saved chats stay until you erase those chats.', done: 'Documents erased' },
    { id: 'pages', name: 'Pages kept for offline', about: 'Agents that open without a connection, once their model is here too.', action: 'Erase pages', title: 'Erase the pages kept for offline?', warn: 'These agents need a connection the next time you open them. Chats and models stay.', done: 'Offline pages erased' },
  ] as const;

  return (
    <section className="device-data" aria-labelledby="data">
      <div className="device-data-head">
        <h2 id="data" tabIndex={-1}>Kept in this browser</h2>
        <p>None of this is sent to LocalPad. Another browser or device won’t have it.</p>
      </div>
      {counts === 'blocked'
        ? <p className="notice">This browser is blocking storage, so LocalPad has nothing saved here. Private windows and strict cookie settings can cause this.</p>
        : (
          <>
            <ul className="data-list">
              {rows.map((r) => {
                const n = counts?.[r.id] ?? 0;
                return (
                  <li key={r.id} data-empty={!n}>
                    <span className="data-count numeric">{counts ? n : ''}</span>
                    <div><h3>{r.name}</h3><p>{r.about}</p></div>
                    {n > 0 && (
                      <Confirm trigger={<button type="button" className="btn btn-small">{r.action}</button>} title={r.title} action={r.action} onConfirm={() => act(erase[r.id], r.done)} fallback="data">
                        <p>{r.warn}</p>
                      </Confirm>
                    )}
                  </li>
                );
              })}
            </ul>
            <div className="device-everything">
              <p>Start over: erase the lists above, your settings and every model file. {Boolean(counts?.drafts) && <Link className="text-link" href="/create">Export drafts first</Link>}</p>
              <Confirm
                trigger={<button type="button" className="btn"><Icon name="trash" />Erase everything</button>}
                title="Erase everything LocalPad keeps here?" action="Erase everything" onConfirm={() => act(everything, 'Everything was erased from this browser')} fallback="data"
              >
                <p>Drafts, saved agents, recents, saved chats, your documents, offline pages, settings and every model are deleted from this browser. You can’t undo this. Published agents aren’t affected.</p>
              </Confirm>
            </div>
          </>
        )}
    </section>
  );
}
