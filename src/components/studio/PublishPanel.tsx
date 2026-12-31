'use client';

import type { Wallet } from '@wallet-standard/base';
import Link from 'next/link';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Icon } from '@/components/Icon';
import type { PublishedAgent } from '@/lib/agent';
import { agentFromPublished } from '@/lib/agent';
import { cleanLinks, toPublishable } from '@/lib/draft';
import { diffManifests, normalizeText, type Manifest } from '@/lib/manifest';
import { createMintKey } from '@/lib/pump/mint-key';
import type { PreparedLaunch, UnprovenReason } from '@/lib/pump/types';
import { shortAddress } from '@/lib/solana/base58';
import type { Draft, StoredImage } from '@/lib/store/db';
import { connect, listWallets, onWalletsChange, WalletError, type ConnectedWallet } from '@/lib/wallet';
import {
  approvePublication, getAgent, getConfig, getCreatorEvidence, getSession, newIdempotencyKey, prepareLaunch, signInWith, submitPublication, uploadAsset,
  type PublicationRequest,
} from '@/lib/wallet/publish-client';
import { TextField } from './Field';
import { NETWORK_NAMES } from './TokenStep';

export type PublishPanelProps = {
  draft: Draft;
  /** Cleaned and valid, still with network `fixture`. */
  manifest: Manifest;
  image: StoredImage | null;
  onPublished: () => void;
};

type Stage =
  | { at: 'wallet' }
  | { at: 'review'; wallet: ConnectedWallet; next: Manifest; current: PublishedAgent | null; key: string; approved?: PublicationRequest }
  | { at: 'costs'; prepared: PreparedLaunch }
  | { at: 'done'; agent: PublishedAgent };

/** Refusals of the approval itself. After anything else the same approval can be sent again. */
const NEEDS_APPROVAL = new Set(['approval_expired', 'approval_mismatch', 'bad_signature', 'bad_revision', 'key_reused', 'invalid_manifest', 'not_creator', 'creator_unproven', 'delisted']);

/** The creation may exist and was only not found. Its transaction settles that. */
const NOT_FOUND = new Set<UnprovenReason>(['history_too_long', 'archival_missing', 'no_creation']);

const FINDING = 'Checking who created this mint';
const PUBLISHING = 'Publishing';
/** Solana answers a creator search slowly, so these two waits say how long they can last. */
const SLOW: Record<string, string> = {
  [FINDING]: 'Solana has to search its history for the creation. This can take 15 seconds.',
  [PUBLISHING]: 'The creator is checked once more first. This can take 15 seconds.',
};

const noWallets: Wallet[] = [];
let known: Wallet[] = noWallets;
function currentWallets(): Wallet[] {
  const next = listWallets();
  if (next.length !== known.length || next.some((w, i) => w !== known[i])) known = next;
  return known;
}
const sol = (lamports: number) => `${(lamports / 1e9).toLocaleString('en-US', { minimumFractionDigits: 9 })} SOL`;

/** Runs only when the server says publishing is on. Every wallet request here is one the person started. */
export default function PublishPanel({ draft, manifest, image, onPublished }: PublishPanelProps) {
  const wallets = useSyncExternalStore(onWalletsChange, currentWallets, () => noWallets);
  const [stage, setStage] = useState<Stage>({ at: 'wallet' });
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reviewed, setReviewed] = useState(manifest);
  /** Asked for only when the search for the creation came back empty. */
  const [creation, setCreation] = useState<string | null>(null);
  const live = useRef(true);
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);
  // The button that led here is gone after each step, so focus goes to the new one.
  const root = useRef<HTMLDivElement>(null);
  const shownStage = useRef(stage.at);
  useEffect(() => {
    if (shownStage.current === stage.at) return;
    shownStage.current = stage.at;
    root.current?.focus({ preventScroll: true });
  }, [stage.at]);
  // A review only counts for the exact content that was reviewed.
  if (reviewed !== manifest) {
    setReviewed(manifest);
    if (stage.at !== 'done') setStage({ at: 'wallet' });
  }

  const run = async (label: string, work: () => Promise<Stage | string>) => {
    setBusy(label);
    setError(null);
    const result = await work().catch((e: unknown) => (e instanceof WalletError ? e.message : 'Something went wrong. Nothing was published. Try again.'));
    if (!live.current) return;
    setBusy(null);
    if (typeof result === 'string') setError(result);
    else setStage(result);
  };

  const begin = (choice: Wallet) => run('Waiting for your wallet', async () => {
    const wallet = await connect(choice, draft.network);
    const session = await getSession();
    if (!session.ok) return session.message;
    if (session.session?.address !== wallet.address || session.session.network !== draft.network) {
      const signedIn = await signInWith(wallet, draft.network);
      if (!signedIn.ok) return signedIn.message;
    }
    return draft.target.kind === 'existing' ? reviewExisting(wallet, draft.target.mint) : priceNew(wallet);
  });

  const reviewExisting = async (wallet: ConnectedWallet, mint: string): Promise<Stage | string> => {
    setBusy(FINDING);
    const evidence = await getCreatorEvidence(draft.network, mint, creation?.trim());
    if (!evidence.ok) return evidence.message;
    if (evidence.status !== 'proven') {
      if (NOT_FOUND.has(evidence.reason)) setCreation((c) => c ?? '');
      return `${evidence.message} You can keep the draft on this device.`;
    }
    if (evidence.creator !== wallet.address) return `This mint was created by ${shortAddress(evidence.creator, 6)}. Connect that wallet to publish. Holding the token does not give edit rights.`;
    const found = await getAgent(draft.network, mint);
    if (!found.ok && found.error !== 'not_registered') return found.message;
    const current = found.ok ? found.agent : null;
    const next = toPublishable(draft, draft.network, mint, wallet.address, (current?.revision ?? 0) + 1);
    return next.ok ? { at: 'review', wallet, next: next.manifest, current, key: newIdempotencyKey() } : next.errors.join('. ');
  };

  const priceNew = async (wallet: ConnectedWallet): Promise<Stage | string> => {
    const config = await getConfig();
    if (!config.ok) return config.message;
    if (!config.launch) return 'Creating new tokens isn’t open yet. If your token already exists, go back to Token and choose it.';
    if (!image) return 'Add an image on the Token step first. A new token needs one.';
    setBusy('Uploading the image');
    const asset = await uploadAsset(image.blob);
    if (!asset.ok) return asset.message;
    setBusy('Testing the launch without sending it');
    const mint = await createMintKey();
    const first = toPublishable(draft, draft.network, mint.address, wallet.address, 1);
    if (!first.ok) return first.errors.join('. ');
    const links = cleanLinks(draft.links);
    const prepared = await prepareLaunch({
      idempotencyKey: newIdempotencyKey(), manifest: first.manifest, description: normalizeText(draft.description), imageDigest: asset.digest,
      links: { ...(links.x && { twitter: links.x }), ...(links.telegram && { telegram: links.telegram }) },
    });
    return prepared.ok ? { at: 'costs', prepared } : prepared.message;
  };

  const approve = (review: Extract<Stage, { at: 'review' }>) => run(review.approved ? PUBLISHING : 'Waiting for your approval', async () => {
    let approved = review.approved;
    if (!approved) {
      const result = await approvePublication(review.wallet, { manifest: review.next, expectedRevision: review.current?.revision ?? 0, idempotencyKey: review.key });
      if (!result.ok) return result.message;
      approved = result.request;
      setStage({ ...review, approved });
      setBusy(PUBLISHING);
    }
    const sent = await submitPublication({ ...approved, ...(creation?.trim() && { creationSignature: creation.trim() }) });
    if (sent.ok) {
      onPublished();
      return { at: 'done', agent: sent.agent };
    }
    // Someone published in between, so the review is rebuilt against what is live now.
    const next = sent.error === 'stale_revision' ? await reviewExisting(review.wallet, review.next.mint!)
      : sent.error === 'signed_out' ? { at: 'wallet' as const }
        : NEEDS_APPROVAL.has(sent.error) ? { ...review, approved: undefined, key: newIdempotencyKey() } : null;
    if (next) setStage(typeof next === 'string' ? { at: 'wallet' } : next);
    return sent.message;
  });

  return (
    <div className="wallet-step" ref={root} tabIndex={-1}>
      {stage.at === 'wallet' && (
        <>
          <p className="publish-reason"><strong>{draft.target.kind === 'existing' ? 'Connect the creator’s wallet' : 'Connect the wallet that will create the token'}</strong> You’ll sign in with a message. It costs nothing and moves nothing.</p>
          {creation !== null && draft.target.kind === 'existing' && (
            <TextField id="creation" label="Creation transaction" value={creation} mono shown={() => null} capitalize="off" onChange={setCreation} hint="Open the token in a Solana explorer, copy the signature of its first transaction, then choose your wallet again. It gets the same check." />
          )}
          {wallets.length ? (
            <ul className="wallet-list">{wallets.map((w) => (
              <li key={w.name}><button type="button" disabled={busy !== null} onClick={() => void begin(w)}>
                {/* eslint-disable-next-line @next/next/no-img-element -- a data URL supplied by the wallet */}
                <img src={w.icon} alt="" width={26} height={26} />{w.name}<Icon name="arrow" size={16} />
              </button></li>
            ))}</ul>
          ) : <p className="field-hint">No Solana wallet with sign-in was found in this browser. Install or unlock one and it will appear here.</p>}
        </>
      )}

      {stage.at === 'review' && (
        <>
          <p className="publish-reason"><strong>{stage.current ? `Publish revision ${stage.next.revision}` : 'Publish this agent'}</strong> {NETWORK_NAMES[draft.network]}, signed by {shortAddress(stage.wallet.address, 6)}.</p>
          {stage.current && <Changes before={stage.current.manifest} after={stage.next} />}
          <p className="field-hint">{stage.approved ? 'You already approved this revision, so your wallet won’t ask again.' : 'Your wallet will show the mint, the revision and the SHA-256 of what you reviewed. This is a message, not a transaction.'}</p>
          <div className="publish-actions">
            <button type="button" className="btn btn-primary" disabled={busy !== null} onClick={() => void approve(stage)}>{stage.approved ? 'Send again' : 'Approve and publish'}</button>
            <button type="button" className="btn btn-quiet" disabled={busy !== null} onClick={() => setStage({ at: 'wallet' })}>Use another wallet</button>
          </div>
        </>
      )}

      {stage.at === 'costs' && (
        <>
          <p className="publish-reason"><strong>What this launch would cost</strong> From a test run on {NETWORK_NAMES[stage.prepared.network]} at slot {stage.prepared.costs.slot.toLocaleString('en-US')}. Nothing was sent.</p>
          <dl className="facts costs">
            {stage.prepared.costs.items.map((c) => <div key={`${c.label}${c.address}`}><dt>{c.label}</dt><dd className="numeric">{sol(c.lamports)}</dd></div>)}
            <div className="total"><dt>Total</dt><dd className="numeric">{sol(stage.prepared.costs.totalLamports)}</dd></div>
          </dl>
          <p className="field-hint">Sending transactions is switched off in this release, so your wallet won’t be asked to sign.</p>
          <div className="publish-actions"><button type="button" className="btn" onClick={() => setStage({ at: 'wallet' })}>Back</button></div>
        </>
      )}

      {stage.at === 'done' && (
        <>
          <p className="publish-reason" role="status"><strong>{stage.agent.manifest.name} is published</strong> Revision {stage.agent.revision}. Anyone with the link can run it.</p>
          <div className="publish-actions"><Link className="btn btn-primary" href={agentFromPublished(stage.agent).href}>Open {stage.agent.manifest.name}<Icon name="arrow" size={16} /></Link></div>
        </>
      )}

      {busy && <div className="wallet-wait" role="status"><p className="waiting"><span>{busy}</span></p>{SLOW[busy] && <p className="field-hint">{SLOW[busy]}</p>}</div>}
      {error && <p className="field-error" role="alert">{error}</p>}
    </div>
  );
}

function Changes({ before, after }: { before: Manifest; after: Manifest }) {
  const changes = diffManifests(before, after).filter((c) => c.field !== 'revision');
  if (!changes.length) return <p className="field-hint">Nothing changed since revision {before.revision}.</p>;
  return (
    <details className="changes" open={changes.length < 4}>
      <summary>{changes.length === 1 ? 'One change' : `${changes.length} changes`} since revision {before.revision}</summary>
      <ul>{changes.map((c) => <Change key={c.field} {...c} />)}</ul>
    </details>
  );
}

function Change({ field, before, after }: { field: string; before: string | null; after: string | null }) {
  // A note's text starts with its title. When that stayed the same, the heading already says it.
  const title = field.startsWith('Note: ') ? `${field.slice(6)}\n` : '';
  const same = title && before?.startsWith(title) && after?.startsWith(title) ? title.length : 0;
  return (
    <li>
      <h3>{field}</h3>
      {before && <p className="plain"><span className="visually-hidden">Before: </span><del>{before.slice(same)}</del></p>}
      {after && <p className="plain"><span className="visually-hidden">After: </span><ins>{after.slice(same)}</ins></p>}
    </li>
  );
}
