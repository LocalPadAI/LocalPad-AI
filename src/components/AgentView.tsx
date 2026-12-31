'use client';

import { motion, useReducedMotion } from 'motion/react';
import { Dialog } from 'radix-ui';
import { useEffect, useState } from 'react';
import type { Agent } from '@/lib/agent';
import { formatBytes } from '@/lib/engine/profiles';
import { passages, type Capability } from '@/lib/manifest';
import { useKeepOffline } from '@/lib/offline';
import { usePageAction } from '@/lib/page-actions';
import { readMint, useMintRead } from '@/lib/mint-read';
import { shortAddress } from '@/lib/solana/base58';
import { store } from '@/lib/store/db';
import { Conversation, useSession, useSessionState } from './Conversation';
import { Icon } from './Icon';
import { InspectorPlace } from './Inspector';
import { WindingMark } from './LiveMark';
import { SourceSheet, type SourceTarget } from './Notes';
import { ReportAgent } from './ReportAgent';
import { LiveBand } from './LiveBand';
import { RunGate } from './RunGate';
import { useRuntime } from './Runtime';
import { SharedMark, SharedName, useArrival, useLeaveMark } from './SharedMark';
import { ShareSheet } from './ShareSheet';
import { StageThreads } from './ThreadBand';
import { useModel } from './useModel';

const CAN: Record<Capability, string> = { search_notes: 'Search its public notes', draft_text: 'Draft text', read_mint: 'Read its own mint when you press a button' };

const MOVE = { duration: 0.62, ease: [0.32, 0.72, 0, 1] } as const;

export function AgentView({ agent }: { agent: Agent }) {
  const { manifest } = agent;
  const { notify } = useRuntime();
  const { ready: live } = useModel(manifest.runtimeProfile);
  useKeepOffline(agent.source === 'draft' ? null : agent.href, live);
  const move = { layoutDependency: live, transition: useReducedMotion() ? { duration: 0 } : MOVE };
  const [saved, setSaved] = useState(false);
  const arrival = useArrival();
  const mark = useLeaveMark<HTMLDivElement>(agent.seed);
  const [place, setPlace] = useState<HTMLElement | null>(null);
  useEffect(() => { void store.saved.has(agent.key).then(setSaved).catch(() => {}); }, [agent.key]);

  const [sharing, setSharing] = useState(false);
  const toggle = async () => {
    const on = await store.saved.toggle(agent.key).catch(() => null);
    if (on === null) return notify('This browser is blocking storage, so nothing was saved');
    setSaved(on);
    notify(on ? `${manifest.name} saved on this device` : `${manifest.name} removed from saved`);
  };

  usePageAction({ id: 'share', label: `Share ${manifest.name}`, icon: 'share', run: () => setSharing(true) });
  usePageAction({ id: 'save', label: saved ? `Take ${manifest.name} off your saved list` : `Save ${manifest.name} on this device`, icon: 'save', run: () => void toggle() });

  return (
    <div className="agent-page">
      <section className="agent-column" data-live={live || undefined}>
        <header className="agent-head">
          {!live && <StageThreads className="stage-threads" />}
          <SharedMark seed={agent.seed} from={arrival}><motion.div layout {...move} className="agent-mark" data-mark ref={mark}><WindingMark seed={agent.seed} size={176} /></motion.div></SharedMark>
          <div className="agent-id" data-length={manifest.name.length > 22 ? 'long' : manifest.name.length > 11 ? 'medium' : undefined}>
            <SharedName seed={agent.seed} from={arrival}><motion.h1 layout {...move}>{manifest.name}</motion.h1></SharedName>
            <motion.p layout="position" {...move}><span className="mono">${manifest.symbol}</span><span>{agent.source === 'example' ? 'Example agent' : manifest.role}</span></motion.p>
          </div>
          <div className="agent-tools">
            <button type="button" className="icon-btn" aria-label={saved ? 'Remove from saved' : 'Save agent'} aria-pressed={saved} onClick={toggle}><Icon name="save" className={saved ? 'filled' : undefined} /></button>
            <button type="button" className="icon-btn" aria-label={`Share ${manifest.name}`} aria-haspopup="dialog" onClick={() => setSharing(true)}><Icon name="share" /></button>
            <ShareSheet agent={agent} open={sharing} onOpenChange={setSharing} />
            <Dialog.Root>
              <Dialog.Trigger className="btn btn-small details-toggle"><Icon name="note" />Details</Dialog.Trigger>
              <Dialog.Portal>
                <Dialog.Overlay className="overlay fade" />
                <Dialog.Content className="drawer slide" aria-describedby={undefined}>
                  <div className="source-head"><Dialog.Title>About {manifest.name}</Dialog.Title><Dialog.Close asChild><button type="button" className="icon-btn" aria-label="Close details"><Icon name="close" /></button></Dialog.Close></div>
                  <Details agent={agent} />
                </Dialog.Content>
              </Dialog.Portal>
            </Dialog.Root>
          </div>
        </header>
        {live && <LiveBand className="agent-band" agent={agent} />}
        <RunGate agent={agent} questions><InspectorPlace value={place}><Conversation agent={agent} /></InspectorPlace></RunGate>
      </section>
      <div className="agent-side">
        <div className="inspector-slot" ref={setPlace} />
        <aside className="agent-details" aria-label={`About ${manifest.name}`}><Details agent={agent} /></aside>
      </div>
    </div>
  );
}

function Details({ agent }: { agent: Agent }) {
  const { manifest } = agent;
  const { notify } = useRuntime();
  const { profile } = useModel(manifest.runtimeProfile);
  const [source, setSource] = useState<SourceTarget | null>(null);
  const copy = (text: string, what: string) => void navigator.clipboard.writeText(text).then(() => notify(`${what} copied`), () => notify('Copying was blocked by the browser'));
  return (
    <>
      <p className="details-job">{agent.source === 'example' ? agent.job : manifest.role}.</p>
      <dl className="facts">
        {manifest.mint
          ? <div className="stacked"><dt>Mint</dt><dd><button type="button" className="copy-line mono" onClick={() => copy(manifest.mint!, 'Mint')}>{manifest.mint}<Icon name="copy" size={16} /></button></dd></div>
          : <div><dt>Mint</dt><dd>None, this is an example</dd></div>}
        {manifest.creator && <div><dt>Creator</dt><dd><button type="button" className="copy-line mono" title={manifest.creator} onClick={() => copy(manifest.creator!, 'Creator address')}>{shortAddress(manifest.creator, 6)}<Icon name="copy" size={16} /></button></dd></div>}
        {manifest.mint && <div><dt>Network</dt><dd>{manifest.network === 'devnet' ? 'Solana devnet' : 'Solana'}</dd></div>}
        <div><dt>Version</dt><dd className="numeric">{manifest.revision}{agent.publishedAt ? `, ${new Date(agent.publishedAt).toLocaleDateString()}` : ''}</dd></div>
        <div><dt>Model</dt><dd>{profile.family}, {formatBytes(profile.bytes.total)}</dd></div>
      </dl>
      {manifest.mint && <p className="field-hint">The creator signed this configuration. That shows who wrote it, not that LocalPad endorses it.</p>}
      <h3>What it can do</h3>
      <ul className="can-list">{manifest.capabilities.map((c) => <li key={c}><Icon name="check" size={16} />{CAN[c]}</li>)}</ul>
      <p className="field-hint">It cannot browse, post, hold keys or ask your wallet for anything.</p>
      {manifest.mint && manifest.capabilities.includes('read_mint') && <MintReader network={manifest.network} mint={manifest.mint} />}
      <h3>Public notes</h3>
      <ul className="source-list">{passages(manifest).map((n) => <li key={n.id}><button type="button" onClick={() => setSource({ noteId: n.id })}>{n.title}<Icon name="right" size={16} /></button></li>)}</ul>
      <h3>On this device</h3>
      <LocalData agent={agent} />
      <p className="details-links">
        {agent.manifestHref && <a className="text-link" href={agent.manifestHref} target="_blank" rel="noreferrer">Public file (JSON)<Icon name="arrow-out" size={16} /></a>}
        {agent.source === 'published' && <ReportAgent agent={agent} />}
      </p>
      <SourceSheet manifest={manifest} target={source} onClose={() => setSource(null)} />
    </>
  );
}

function MintReader({ network, mint }: { network: string; mint: string }) {
  const read = useMintRead(mint);
  const [state, setState] = useState<{ busy: boolean; error: string | null }>({ busy: false, error: null });
  const run = async () => {
    setState({ busy: true, error: null });
    const result = await readMint(network, mint);
    setState({ busy: false, error: result.ok ? null : result.message });
  };
  return (
    <div className="mint-read">
      <h3>Read from Solana</h3>
      <p className="field-hint">Sends this network and mint address, and nothing you typed.</p>
      <button type="button" className="btn btn-small" onClick={run} disabled={state.busy}><Icon name="network" />{state.busy ? 'Reading' : 'Read mint now'}</button>
      {state.error && <p className="field-error" role="alert">{state.error}</p>}
      {read && (
        <dl className="facts">
          <div><dt>Supply</dt><dd className="numeric">{formatSupply(read.supply, read.decimals)}</dd></div>
          <div><dt>Mint authority</dt><dd>{read.mintAuthority ? shortAddress(read.mintAuthority) : 'Revoked'}</dd></div>
          <div><dt>Freeze authority</dt><dd>{read.freezeAuthority ? shortAddress(read.freezeAuthority) : 'None'}</dd></div>
          <div><dt>Read</dt><dd className="numeric">{new Date(read.readAt).toLocaleTimeString()}, slot {read.slot.toLocaleString()}</dd></div>
          <div><dt>Source</dt><dd>{read.source}</dd></div>
        </dl>
      )}
    </div>
  );
}

export function formatSupply(raw: string, decimals: number): string {
  const padded = raw.padStart(decimals + 1, '0');
  const whole = padded.slice(0, padded.length - decimals);
  const rest = decimals ? padded.slice(-decimals).replace(/0+$/, '') : '';
  return `${BigInt(whole).toLocaleString()}${rest ? `.${rest}` : ''}`;
}

function LocalData({ agent }: { agent: Agent }) {
  const session = useSession(agent);
  const { messages, busy } = useSessionState(session);
  const { notify } = useRuntime();
  /** The last message of the saved copy. Null when nothing is saved. */
  const [kept, setKept] = useState<string | null>(null);
  const current = kept !== null && kept === messages.at(-1)?.id;
  useEffect(() => { void store.transcripts.get(agent.key).then((t) => setKept(t?.messages.at(-1)?.id ?? null)).catch(() => {}); }, [agent.key]);
  const save = async () => {
    const ok = await store.transcripts.put({ agentKey: agent.key, revision: agent.manifest.revision, savedAt: Date.now(), messages }).then(() => true, () => false);
    if (!ok) return notify('This browser is blocking storage, so the chat was not saved');
    setKept(messages.at(-1)!.id);
    notify('Conversation saved in this browser');
  };
  const erase = async () => {
    session.erase();
    await store.transcripts.remove(agent.key).catch(() => {});
    setKept(null);
    notify(`Your conversation with ${agent.manifest.name} is erased`);
  };
  return (
    <>
      <p className="field-hint">{current ? 'This conversation is saved in this browser.' : kept ? 'The saved copy is older than what you see here. Saving again replaces it.' : 'This conversation disappears when the tab closes, unless you save it.'}</p>
      <div className="local-tools">
        <button type="button" className="btn btn-small" disabled={!messages.length || busy} onClick={save}><Icon name="download" />{kept ? 'Save again' : 'Save chat'}</button>
        <button type="button" className="btn btn-small" disabled={!messages.length && !kept} onClick={erase}><Icon name="trash" />Erase chat</button>
      </div>
    </>
  );
}
