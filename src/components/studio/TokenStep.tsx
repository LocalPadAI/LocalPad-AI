'use client';

import { useId, useRef, useState, type DragEvent } from 'react';
import { Icon } from '@/components/Icon';
import { Avatar } from '@/components/Avatar';
import { ThreadBand } from '@/components/ThreadBand';
import { cleanSymbol, DRAFT_LIMITS } from '@/lib/draft';
import type { StudioOpen } from '@/lib/flags';
import { IMAGE_ACCEPT, prepareImage } from '@/lib/image';
import { LIMITS, normalizeText, PUBLIC_NETWORKS, type PublicNetwork } from '@/lib/manifest';
import { readMint, type MintRead } from '@/lib/mint-read';
import type { CreatorEvidence } from '@/lib/pump/types';
import { isAddress, shortAddress } from '@/lib/solana/base58';
import type { Draft } from '@/lib/store/db';
import { Segmented, TextField, type Shown } from './Field';
import { removeImage, saveImage, storageBlocked } from './files';
import { useDraftImage } from './useDraft';

type Update = (change: (d: Draft) => Draft) => void;
export const NETWORK_NAMES: Record<PublicNetwork, string> = { 'mainnet-beta': 'Solana', devnet: 'Solana devnet' };

export function TokenFields({ draft, update, shown, open }: { draft: Draft; update: Update; shown: Shown; open: StudioOpen }) {
  const { manifest: m, target, links } = draft;
  // Switching to a new token and back should not lose a pasted address.
  const [mint, setMint] = useState(target.kind === 'existing' ? target.mint : '');
  const setManifest = (patch: Partial<Draft['manifest']>) => update((d) => ({ ...d, manifest: { ...d.manifest, ...patch } }));
  const setLink = (patch: Partial<Draft['links']>) => update((d) => ({ ...d, links: { ...d.links, ...patch } }));
  const setExisting = (network: PublicNetwork, address: string) => { setMint(address); update((d) => ({ ...d, network, target: { kind: 'existing', network, mint: address.trim() } })); };
  const existing = target.kind === 'existing';
  // A draft can name a network this site can't read, for example after an import. Then the choice stays, so it can be changed.
  const networks = PUBLIC_NETWORKS.filter((n) => open.networks.includes(n) || n === draft.network).reverse().map((n) => [n, NETWORK_NAMES[n]] as const);
  return (
    <>
      <Segmented name="target" legend="Token" value={target.kind} options={[['new', 'New token'], ['existing', 'Existing mint']]}
        onChange={(kind) => (kind === 'existing' ? setExisting(draft.network, mint) : update((d) => ({ ...d, network: open.publish ? d.network : 'mainnet-beta', target: { kind: 'new' } })))} />
      {!existing && open.publish && !open.launch && <p className="field-hint">Creating a new token here isn’t open yet. To publish today, choose Existing mint. You can also keep writing and test the agent.</p>}
      {!existing && open.publish && networks.length > 1 && (
        <Segmented name="network" legend="Network" value={draft.network} options={networks} onChange={(network) => update((d) => ({ ...d, network }))} />
      )}
      {existing && (
        <>
          {networks.length > 1 && <Segmented name="network" legend="Network" value={target.network} options={networks} onChange={(n) => setExisting(n, mint)} />}
          <TextField id="mint" label="Mint address" mono value={mint} shown={shown} capitalize="off" onChange={(v) => setExisting(target.network, v)} hint="Compare the whole address with the one your token uses. Tickers are not unique." />
          <MintLookup key={`${target.network}:${target.mint}`} network={target.network} mint={target.mint} onUse={(name, symbol) => setManifest({ name, symbol })} />
        </>
      )}
      <div className="pair">
        <TextField id="name" label="Name" value={m.name} max={LIMITS.name} shown={shown} onChange={(name) => setManifest({ name })} hint={existing ? 'As written on the token.' : undefined} />
        <TextField id="symbol" label="Symbol" value={m.symbol} max={LIMITS.symbol} shown={shown} capitalize="characters" onChange={(symbol) => setManifest({ symbol })} hint={existing ? 'As written on the token.' : undefined} />
      </div>
      {!existing && (
        <>
          <TextField id="description" label="Description" optional multiline rows={3} value={draft.description} max={DRAFT_LIMITS.description} shown={shown} onChange={(description) => update((d) => ({ ...d, description }))} />
          <TextField id="website" label="Website" optional inputMode="url" capitalize="off" value={links.website} shown={shown} onChange={(website) => setLink({ website })} placeholder="https://" hint="Kept in this draft only. The token’s website will be the agent’s page on LocalPad." />
          <div className="pair">
            <TextField id="x" label="X" optional inputMode="url" capitalize="off" value={links.x} shown={shown} onChange={(x) => setLink({ x })} placeholder="@handle" />
            <TextField id="telegram" label="Telegram" optional inputMode="url" capitalize="off" value={links.telegram} shown={shown} onChange={(telegram) => setLink({ telegram })} placeholder="@handle" />
          </div>
        </>
      )}
    </>
  );
}

type Lookup = { read: MintRead | null; readError: string | null; evidence: CreatorEvidence | null; evidenceError: string | null };

async function findCreator(network: string, mint: string): Promise<{ evidence: CreatorEvidence } | { error: string }> {
  const response = await fetch(`/api/mint/${encodeURIComponent(network)}/${encodeURIComponent(mint)}/creator`).catch(() => null);
  if (!response) return { error: 'The network could not be reached, so the creator was not checked.' };
  if (response.status === 503) return { error: 'Creator checks are not set up on this site.' };
  if (!response.ok) return { error: 'The creator could not be checked. Try again in a moment.' };
  return { evidence: (await response.json()) as CreatorEvidence };
}

function MintLookup({ network, mint, onUse }: { network: PublicNetwork; mint: string; onUse: (name: string, symbol: string) => void }) {
  const [busy, setBusy] = useState(false);
  const [found, setFound] = useState<Lookup | null>(null);
  const run = async () => {
    setBusy(true);
    const [read, creator] = await Promise.all([readMint(network, mint), findCreator(network, mint)]);
    setFound({
      read: read.ok ? read.read : null, readError: read.ok ? null : read.message,
      evidence: 'evidence' in creator ? creator.evidence : null, evidenceError: 'error' in creator ? creator.error : null,
    });
    setBusy(false);
  };
  const read = found?.read;
  return (
    <div className="lookup">
      <div className="lookup-run">
        <button type="button" className="btn" disabled={busy || !isAddress(mint)} onClick={run}><Icon name="search" size={16} />{busy ? 'Looking up' : 'Look up mint'}</button>
        <p className="field-hint">Sends the network and the address. Nothing else in your draft.</p>
      </div>
      <div role="status">
        {found && (
          <dl className="facts">
            {read && <div><dt>Token</dt><dd>{read.name ? `${read.name}${read.symbol ? `, ${read.symbol}` : ''}` : 'This mint carries no name'}</dd></div>}
            {found.readError && <div><dt>Token</dt><dd>{found.readError}</dd></div>}
            {found.evidence?.status === 'proven' && <div><dt>Creator</dt><dd className="mono" title={found.evidence.creator}>{shortAddress(found.evidence.creator, 6)}</dd></div>}
            {found.evidence?.status === 'unproven' && <div><dt>Creator</dt><dd>Not confirmed. {found.evidence.message}</dd></div>}
            {found.evidenceError && <div><dt>Creator</dt><dd>{found.evidenceError}</dd></div>}
          </dl>
        )}
      </div>
      {read?.name && <button type="button" className="add" onClick={() => onUse(read.name ?? '', read.symbol ?? '')}>Use this name and symbol</button>}
      {found && found.evidence?.status !== 'proven' && <p className="field-hint">You can still write, test and export this draft.</p>}
    </div>
  );
}

/** The right-hand panel of the token step: the image for a new token, or who may publish for an existing one. */
export function TokenPanel({ draft, seed, update }: { draft: Draft; seed: string; update: Update }) {
  const name = normalizeText(draft.manifest.name);
  const symbol = cleanSymbol(draft.manifest.symbol);
  return (
    <section className="panel token-panel" aria-label={draft.target.kind === 'new' ? 'Token image' : 'Who can publish'}>
      <header className="panel-head">
        <Avatar seed={seed} size={52} />
        <div className="panel-id"><h2>{name || 'Your agent'}</h2><p>{symbol ? <>${symbol}<span aria-hidden="true">  ·  </span></> : ''}{draft.target.kind === 'new' ? 'New token' : 'Existing mint'}</p></div>
      </header>
      {draft.target.kind === 'new' ? <ImagePicker draft={draft} update={update} /> : (
        <>
          <ThreadBand className="band" seed={seed} />
          <div className="panel-text">
            <h3>Who can publish this agent</h3>
            <p>Only the original creator who signed the token’s creation can publish an agent for it. LocalPad checks that signature on Solana, then asks for the same wallet.</p>
            <p>Holding the token does not make you its creator. Neither does having the same name or ticker.</p>
            <p>If the creation cannot be confirmed, the draft stays yours to test and export here.</p>
          </div>
        </>
      )}
    </section>
  );
}

function ImagePicker({ draft, update }: { draft: Draft; update: Update }) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const stored = useDraftImage(draft.imageId);
  const [state, setState] = useState<{ busy: boolean; error: string | null }>({ busy: false, error: null });
  const [over, setOver] = useState(false);
  const take = async (file: File | undefined) => {
    if (!file) return;
    setState({ busy: true, error: null });
    const result = await prepareImage(file).catch(() => ({ ok: false as const, message: 'This image could not be read. Try another file.' }));
    if (!result.ok) return setState({ busy: false, error: result.message });
    const imageId = await saveImage(result.image);
    // The old one goes only when the new one is really kept.
    if (draft.imageId && !storageBlocked()) void removeImage(draft.imageId);
    update((d) => ({ ...d, imageId }));
    setState({ busy: false, error: null });
  };
  const drop = (e: DragEvent) => { e.preventDefault(); setOver(false); void take(e.dataTransfer.files[0]); };
  const clear = () => {
    if (draft.imageId) void removeImage(draft.imageId);
    update((d) => ({ ...d, imageId: null }));
    input.current?.focus();
  };
  return (
    <div className="image-pick" data-over={over || undefined} onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={drop}>
      <div className="image-frame">
        {/* eslint-disable-next-line @next/next/no-img-element -- a local file that never reaches the server */}
        {stored ? <img src={stored.url} alt={`Token image for ${draft.manifest.name || 'this agent'}`} /> : <ThreadBand className="band" seed="lyra" />}
      </div>
      <div className="image-actions">
        <input ref={input} id={id} type="file" className="visually-hidden" accept={IMAGE_ACCEPT} aria-describedby={`${id}-hint`} disabled={state.busy} onChange={(e) => { void take(e.target.files?.[0]); e.target.value = ''; }} />
        <label htmlFor={id} className="btn"><Icon name="upload" size={16} />{state.busy ? 'Preparing image' : stored ? 'Replace image' : 'Choose token image'}</label>
        {stored && <button type="button" className="btn btn-quiet" onClick={clear}>Remove</button>}
      </div>
      {state.error && <p className="field-error" role="alert">{state.error}</p>}
      <p className="field-hint" id={`${id}-hint`}>PNG, JPEG, WebP or GIF, up to 10 MB. It is resized to {512} pixels on this device and its metadata is removed. Animations become a still image.</p>
      {stored && <p className="field-hint numeric">{stored.image.width} × {stored.image.height}, {Math.max(1, Math.round(stored.image.blob.size / 1024))} KB</p>}
    </div>
  );
}
