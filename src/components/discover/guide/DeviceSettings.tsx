'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { FIXTURES } from '@/fixtures';
import { agentFromFixture } from '@/lib/agent';
import { dropSession } from '@/lib/chat/session';
import { engineHost, type EngineState } from '@/lib/engine/host';
import { DEFAULT_PROFILE, formatBytes } from '@/lib/engine/profiles';
import type { EngineErrorCode } from '@/lib/engine/types';
import { onStoreChange, store } from '@/lib/store/db';
import { Icon } from '../../Icon';
import { useEngine, useRuntime } from '../../Runtime';
import { ThreadProgress } from '../../ThreadBand';
import { Confirm } from './Confirm';

const profile = DEFAULT_PROFILE;
/** Keeps the number and its unit on one line. */
const bytes = (n: number) => formatBytes(n).replace(' ', '\u00a0');
const size = bytes(profile.bytes.total);
const lyra = agentFromFixture(FIXTURES[0]!);

export function DeviceSettings() {
  const engine = useEngine();
  useEffect(() => {
    if (engine.phase === 'idle') void engineHost().check(profile);
  }, [engine.phase]);

  return (
    <>
      <Verdict engine={engine} />
      <Checks engine={engine} />
      <ModelFiles engine={engine} />
      <LocalRecords />
    </>
  );
}

/** Codes that mean the device itself falls short. Everything else is a failure that can pass. */
const SHORTFALL: readonly EngineErrorCode[] = ['insecure', 'no-webgpu', 'no-adapter', 'no-f16', 'limits'];
const short = (e: EngineState) => Boolean(e.error && SHORTFALL.includes(e.error.code));

function Verdict({ engine }: { engine: EngineState }) {
  const checking = engine.phase === 'idle' || engine.phase === 'checking';
  let title: ReactNode = 'Checking this browser';
  let text: ReactNode = 'Looking for WebGPU, a graphics adapter and a cached model. This takes a moment and downloads nothing.';
  if (short(engine)) {
    title = <>This browser can’t <em>run agents</em></>;
    text = <>{engine.error!.message} The model needs it, so agents can’t answer here. Try a current version of Chrome or Edge on a computer with a graphics chip from the last few years.</>;
  } else if (engine.phase === 'error') {
    title = engine.error?.code === 'storage' ? <>This browser is <em>short of space</em></> : <>The model <em>didn’t start</em></>;
    text = <>{engine.error?.message} {engine.error?.code === 'storage' ? `The model needs ${size}. Free some disk space, then check again.` : 'You can check again, or run an agent to retry.'}</>;
  } else if (engine.phase === 'ready') {
    title = <>The model is <em>running here</em></>;
    text = 'It’s loaded in graphics memory for this tab. Any agent you open now starts straight away.';
  } else if (!checking) {
    title = <>This browser can <em>run agents</em></>;
    text = 'It has what the model needs. The last test is starting the model, because a page can’t measure free graphics memory in advance.';
  }
  return (
    <div className="page-head device-head" aria-live="polite" aria-busy={checking}>
      <h1>{title}</h1>
      <p>{text}</p>
    </div>
  );
}

type Check = { name: string; state: 'yes' | 'no' | 'unknown'; value: string; detail: string };

function readChecks(engine: EngineState, free: number | null | undefined): Check[] {
  const code = engine.error?.code;
  const waiting = (engine.phase === 'idle' || engine.phase === 'checking') && !engine.device;
  const order: EngineErrorCode[] = ['insecure', 'no-webgpu', 'no-adapter'];
  const failedAt = code ? order.indexOf(code) : -1;
  const step = (at: number): Check['state'] => (waiting ? 'unknown' : failedAt === at ? 'no' : failedAt > -1 && failedAt < at ? 'unknown' : 'yes');
  const skipped = waiting ? 'Checking' : 'Not checked';
  const device = engine.device;
  const chip = device ? [device.vendor, device.architecture].filter(Boolean).join(' ') : '';
  const chipName = chip && chip[0]!.toUpperCase() + chip.slice(1);
  const say = (state: Check['state'], yes: string, no: string) => (state === 'yes' ? yes : state === 'no' ? no : skipped);
  const adapter = step(2);
  return [
    { name: 'Secure page', state: step(0), value: say(step(0), 'Yes', 'No'), detail: 'Browsers only allow local AI on https pages.' },
    { name: 'WebGPU', state: step(1), value: say(step(1), 'Available', 'Not offered here'), detail: 'Lets a web page use the graphics chip. The model needs it.' },
    { name: 'Graphics adapter', state: code === 'limits' ? 'no' : adapter, value: code === 'limits' ? 'Too small' : say(adapter, chipName || 'Found', 'None found'), detail: 'The chip that does the work. Some browsers hide its name.' },
    {
      name: '16-bit shaders', state: device ? (device.shaderF16 ? 'yes' : 'unknown') : 'unknown', value: device ? (device.shaderF16 ? 'Supported' : 'Not supported') : skipped,
      detail: 'Optional. The model LocalPad uses today works without them.',
    },
    {
      name: 'Storage free for this site', state: typeof free === 'number' ? (free > profile.bytes.total || engine.cached ? 'yes' : 'no') : 'unknown',
      value: free === undefined ? 'Checking' : free === null ? 'Not reported' : `About ${bytes(free)}`, detail: `An estimate from the browser. The model takes ${size}.`,
    },
  ];
}

function Checks({ engine }: { engine: EngineState }) {
  const [free, setFree] = useState<number | null>();
  useEffect(() => {
    let live = true;
    const estimate = navigator.storage?.estimate ? navigator.storage.estimate() : Promise.reject(new Error('unavailable'));
    estimate.then((e) => live && setFree(e.quota ? Math.max(0, e.quota - (e.usage ?? 0)) : null), () => live && setFree(null));
    return () => { live = false; };
  }, [engine.cached, engine.phase]);
  const busy = engine.phase === 'checking' || engine.phase === 'fetching' || engine.phase === 'compiling' || engine.phase === 'ready';
  const lacking = short(engine);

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
        {readChecks(engine, free).map((c) => (
          <div key={c.name} data-state={c.state}>
            <dt>{c.name}<span>{c.detail}</span></dt>
            <dd>{c.state === 'yes' && <Icon name="check" size={17} />}{c.value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function ModelFiles({ engine }: { engine: EngineState }) {
  const { openRun, notify } = useRuntime();
  const { phase, cached } = engine;
  const loading = phase === 'fetching' || phase === 'compiling';
  const state = phase === 'fetching' ? 'Downloading the model'
    : phase === 'compiling' ? 'Loading the model'
      : phase === 'ready' ? 'The model is loaded'
        : cached ? 'The model is on this device'
          : cached === false ? 'No model on this device' : 'Looking for the model';
  const about = phase === 'ready' ? 'Unloading frees graphics memory. The files stay, so the next start needs no download.'
    : loading ? 'Finished parts are kept if you stop.'
      : short(engine) ? (cached ? 'This browser can’t run the model, so you can remove the files.' : 'This browser can’t run the model, so LocalPad won’t download it.')
      : cached ? 'Agents start from these files without a download. Removing them affects every LocalPad agent in this browser.'
        : `The first agent you run asks before it downloads ${size}. After that every agent shares the files.`;
  const remove = () => void engineHost().removeModel(profile).then(() => notify('Model files removed'), () => notify('The files couldn’t be removed. Reload the page and try again.'));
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
          {cached && !loading && (
            <Confirm
              trigger={<button type="button" className="btn"><Icon name="trash" />Remove model files</button>}
              title="Remove the model files?" action="Remove files" onConfirm={remove} fallback="model"
            >
              <p>This deletes {size} from this browser{phase === 'ready' ? ' and stops the model' : ''}. Running an agent again means downloading it again. Drafts, saved agents and chats stay.</p>
            </Confirm>
          )}
          {cached === false && !loading && !short(engine) && <button type="button" className="btn" onClick={() => openRun(lyra)}><Icon name="play" size={15} />Run Lyra</button>}
        </div>
      </div>
      <dl className="facts">
        <div><dt>Model</dt><dd>{profile.family}, {profile.label}</dd></div>
        <div><dt>Size</dt><dd className="numeric">{size}</dd></div>
        <div><dt>License</dt><dd>{profile.license}</dd></div>
        <div><dt>Source</dt><dd><a className="text-link" href={profile.source} target="_blank" rel="noreferrer">huggingface.co</a></dd></div>
        {engine.loadMs !== null && <div><dt>Last start took</dt><dd className="numeric">{(engine.loadMs / 1000).toFixed(1)} s</dd></div>}
      </dl>
    </section>
  );
}

type Counts = { drafts: number; saved: number; recents: number; chats: number };

function useCounts(): Counts | 'blocked' | null {
  const [counts, setCounts] = useState<Counts | 'blocked' | null>(null);
  useEffect(() => {
    let turn = 0;
    const load = async () => {
      const mine = ++turn;
      const next = await Promise.all([store.drafts.list(), store.saved.list(), store.recents.list(), store.transcripts.list()])
        .then(([d, s, r, t]) => ({ drafts: d.length, saved: s.length, recents: r.length, chats: t.length }), () => 'blocked' as const);
      if (mine === turn) setCounts(next);
    };
    void load();
    const off = onStoreChange(() => void load());
    return () => { turn = -1; off(); };
  }, []);
  return counts;
}

const erase = {
  drafts: async () => { for (const d of await store.drafts.list()) await store.drafts.remove(d.id); },
  saved: async () => { for (const s of await store.saved.list()) await store.saved.toggle(s.key); },
  recents: () => store.recents.clear(),
  chats: async () => { for (const t of await store.transcripts.list()) { dropSession(t.agentKey); await store.transcripts.remove(t.agentKey); } },
};

function LocalRecords() {
  const { notify } = useRuntime();
  const counts = useCounts();
  const act = useCallback((work: () => Promise<unknown>, done: string) => void work().then(() => notify(done), () => notify('That didn’t work. Reload the page and try again.')), [notify]);
  const everything = async () => {
    const open = [...FIXTURES.map((f) => `example:${f.id}`), ...(await store.recents.list()).map((r) => r.key), ...(await store.transcripts.list()).map((t) => t.agentKey), ...(await store.drafts.list()).map((d) => `draft:${d.id}`)];
    open.forEach(dropSession);
    await store.clearAll();
    await engineHost().removeModel(profile);
  };

  const rows = [
    { id: 'drafts', name: 'Drafts', about: 'Agents you’re writing, with their notes and images.', action: 'Erase drafts', title: 'Erase every draft?', warn: 'Drafts exist only in this browser. Export the ones you want to keep first.', done: 'Drafts erased' },
    { id: 'saved', name: 'Saved agents', about: 'Your bookmarks. The agents themselves are public.', action: 'Erase saved', title: 'Erase your saved agents?', warn: 'This empties the Saved list in Discover. The agents stay where they are.', done: 'Saved agents erased' },
    { id: 'recents', name: 'Recently opened', about: 'The last agents you ran, up to 12.', action: 'Erase recents', title: 'Erase recently opened?', warn: 'This empties the Recently opened list in Discover.', done: 'Recently opened erased' },
    { id: 'chats', name: 'Saved chats', about: 'Only conversations where you pressed Save chat.', action: 'Erase chats', title: 'Erase every saved chat?', warn: 'Saved chats exist only in this browser, so they can’t be brought back.', done: 'Saved chats erased' },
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
              <p>Start over: erase the lists above, your settings and the model files. {Boolean(counts?.drafts) && <Link className="text-link" href="/create">Export drafts first</Link>}</p>
              <Confirm
                trigger={<button type="button" className="btn"><Icon name="trash" />Erase everything</button>}
                title="Erase everything LocalPad keeps here?" action="Erase everything" onConfirm={() => act(everything, 'Everything was erased from this browser')} fallback="data"
              >
                <p>Drafts, saved agents, recents, saved chats, settings and the model files are deleted from this browser. You can’t undo this. Published agents aren’t affected.</p>
              </Confirm>
            </div>
          </>
        )}
    </section>
  );
}
