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
import type { MintKey } from '@/lib/pump/mint-key';
import type { TokenDetails } from '@/lib/pump/metadata';
import type { OpenLaunch, PreparedLaunch, UnprovenReason } from '@/lib/pump/types';
import { shortAddress } from '@/lib/solana/base58';
import type { Draft, StoredImage } from '@/lib/store/db';
import { canSignTransaction, connect, listWallets, onWalletsChange, WalletError, type ConnectedWallet } from '@/lib/wallet';
import {
  approvePublication, confirmLaunch, getAgent, getConfig, getCreatorEvidence, getOpenLaunch, getSession, newIdempotencyKey, prepareLaunch, signInWith, signLaunch,
  storedImage, submitLaunch, submitPublication, uploadAsset,
  type PublicationRequest,
} from '@/lib/wallet/publish-client';
import { TextField } from './Field';
import { NETWORK_NAMES } from './TokenStep';

export type PublishPanelProps = {
  draft: Draft;
  /** Cleaned and valid, still with network `fixture`. */
  manifest: Manifest;
  image: StoredImage | null;
  /** This draft now belongs to a token that exists. Called before its agent is published, so a lost answer can't lead to a second token. */
  onLaunched: (mint: string) => void;
  onPublished: () => void;
};

type Stage =
  | { at: 'wallet' }
  | { at: 'review'; wallet: ConnectedWallet; token: { name: string; symbol: string }; next: Manifest; current: PublishedAgent | null; key: string; approved?: PublicationRequest }
  /** Signed in, nothing uploaded yet. `after` is the latest launch this wallet was told about. */
  | { at: 'ready'; wallet: ConnectedWallet; after: string | null }
  | { at: 'costs'; wallet: ConnectedWallet; mintKey: MintKey; token: TokenDetails; picture: string; prepared: PreparedLaunch; sends: boolean }
  | { at: 'found'; wallet: ConnectedWallet; launch: OpenLaunch; latest: string | null }
  /** `unsure` holds the signed transaction while nobody has said that it arrived. `resumed` means another page started it. */
  | { at: 'sending'; wallet: ConnectedWallet; launch: OpenLaunch; accepted: boolean; resumed: boolean; unsure: string | null }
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

/** How often to ask whether a launch is final. It normally takes under half a minute. */
const POLL_MS = 3000;
const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));

/** Why a launch ended without a token, in the words of the person who paid for it. */
const ENDED = {
  expired: 'Solana didn’t take the launch in time. No token was created and nothing was paid. You can try again.',
  failed: 'Solana ran the launch and it failed. No token was created. Only the network fee was paid. You can try again.',
  mismatch: 'A token was created at this address, but it isn’t the one you reviewed. Its costs were paid. Don’t use it. Start again with a new one.',
} as const;
const NEVER_ARRIVED = 'The launch never reached LocalPad, so no token was created and nothing was paid. You can try again.';
const CHANGED = 'The draft changed in the meantime, so this stopped. Nothing was launched or published. Connect your wallet to review it again.';
/** These belong to what was already sent, whatever happens to the draft. */
const KEPT = new Set<Stage['at']>(['sending', 'done']);
const explorer = (signature: string, network: string) => `https://explorer.solana.com/tx/${signature}${network === 'devnet' ? '?cluster=devnet' : ''}`;

const noWallets: Wallet[] = [];
let known: Wallet[] = noWallets;
function currentWallets(): Wallet[] {
  const next = listWallets();
  if (next.length !== known.length || next.some((w, i) => w !== known[i])) known = next;
  return known;
}
const sol = (lamports: number) => `${(lamports / 1e9).toLocaleString('en-US', { minimumFractionDigits: 9 })} SOL`;

/** Runs only when the server says publishing is on. Every wallet request here is one the person started. */
export default function PublishPanel({ draft, manifest, image, onLaunched, onPublished }: PublishPanelProps) {
  const wallets = useSyncExternalStore(onWalletsChange, currentWallets, () => noWallets);
  const [stage, setStage] = useState<Stage>({ at: 'wallet' });
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** The token this panel launched or took up. Writing its address into the draft doesn't change what was reviewed. */
  const [own, setOwn] = useState<string | null>(null);
  const target = draft.target.kind === 'existing' && draft.target.mint !== own ? draft.target.mint : null;
  const content = JSON.stringify([manifest, draft.network, target, draft.description, draft.links, draft.imageId]);
  const [reviewed, setReviewed] = useState(content);
  /** What is on screen now, for work that started earlier. Another tab can change the draft at any time. */
  /** A launch or approval has left this page. What happens to the draft no longer stops it. */
  const [gone, setGone] = useState(false);
  const now = useRef({ draft, image, content });
  useEffect(() => { now.current = { draft, image, content }; });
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
  if (reviewed !== content) {
    setReviewed(content);
    if (!gone && !KEPT.has(stage.at) && stage.at !== 'wallet') {
      setStage({ at: 'wallet' });
      setError(CHANGED);
    }
  }

  const run = async (label: string, work: () => Promise<Stage | string>) => {
    const from = now.current.content;
    setBusy(label);
    setError(null);
    const result = await work().catch((e: unknown) => (e instanceof WalletError ? e.message : 'Something went wrong. Nothing was published. Try again.'));
    if (!live.current) return;
    setBusy(null);
    setGone(false);
    if (typeof result === 'string') setError(result);
    else if (now.current.content !== from && !KEPT.has(result.at)) {
      setStage({ at: 'wallet' });
      setError(CHANGED);
    } else setStage(result);
  };

  const begin = (choice: Wallet) => run('Waiting for your wallet', async () => {
    const wallet = await connect(choice, draft.network);
    const session = await getSession();
    if (!session.ok) return session.message;
    if (session.session?.address !== wallet.address || session.session.network !== draft.network) {
      const signedIn = await signInWith(wallet, draft.network);
      if (!signedIn.ok) return signedIn.message;
    }
    if (draft.target.kind === 'existing') return reviewExisting(wallet, draft.target.mint);
    // The page may have been closed after a launch was sent. Offering that token first avoids paying for a second one.
    const open = await getOpenLaunch();
    if (!open.ok) return open.message;
    if (open.launch?.state === 'sent') return { at: 'sending', wallet, launch: open.launch, accepted: true, resumed: true, unsure: null };
    if (open.launch) return { at: 'found', wallet, launch: open.launch, latest: open.latest };
    const config = await getConfig();
    if (!config.ok) return config.message;
    if (!config.launch) return 'Creating new tokens isn’t open yet. If your token already exists, go back to Token and choose it.';
    if (config.broadcast[draft.network] && !canSignTransaction(wallet.wallet)) return `${wallet.wallet.name} can’t sign a launch. Try another wallet.`;
    return { at: 'ready', wallet, after: open.latest };
  });

  const reviewExisting = async (wallet: ConnectedWallet, mint: string, signature = creation?.trim()): Promise<Stage | string> => {
    const { draft } = now.current;
    setBusy(FINDING);
    const evidence = await getCreatorEvidence(draft.network, mint, signature);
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
    return next.ok ? { at: 'review', wallet, token: { name: evidence.name, symbol: evidence.symbol }, next: next.manifest, current, key: newIdempotencyKey() } : next.errors.join('. ');
  };

  const price = ({ wallet, after }: Extract<Stage, { at: 'ready' }>) => run('Uploading the image', async () => {
    const { draft, image } = now.current;
    const config = await getConfig();
    if (!config.ok) return config.message;
    if (!image) return 'Add an image on the Token step first. A new token needs one.';
    const mintKey = await createMintKey();
    const first = toPublishable(draft, draft.network, mintKey.address, wallet.address, 1);
    if (!first.ok) return first.errors.join('. ');
    const asset = await uploadAsset(image.blob);
    if (!asset.ok) return asset.message;
    const picture = await storedImage(asset);
    if (!picture) return 'The stored image could not be checked, so nothing was prepared. Try again.';
    setBusy('Testing the launch without sending it');
    const links = cleanLinks(draft.links);
    const token: TokenDetails = {
      network: draft.network, mint: mintKey.address, name: first.manifest.name, symbol: first.manifest.symbol, description: normalizeText(draft.description), imageDigest: asset.digest,
      links: { ...(links.x && { twitter: links.x }), ...(links.telegram && { telegram: links.telegram }) },
    };
    const prepared = await prepareLaunch({ ...token, idempotencyKey: newIdempotencyKey(), after });
    if (prepared.ok) return { at: 'costs', wallet, mintKey, token, picture: URL.createObjectURL(picture), prepared, sends: config.broadcast[draft.network] };
    if (prepared.error === 'launch_unseen' || prepared.error === 'launch_on_its_way' || prepared.error === 'signed_out') setStage({ at: 'wallet' });
    return prepared.message;
  });

  const launch = ({ wallet, mintKey, token, prepared }: Extract<Stage, { at: 'costs' }>) => run('Waiting for your wallet', async () => {
    const from = now.current.content;
    const signed = await signLaunch(wallet, mintKey, prepared, token);
    if (!signed.ok) return signed.message;
    // Nothing has left this page yet. Someone who went back or changed the draft no longer wants this launch.
    if (!live.current || now.current.content !== from) return CHANGED;
    setBusy('Sending it to Solana');
    setGone(true);
    const sent = await submitLaunch(token.network, token.mint, signed.transaction);
    // With no answer at all it may have been sent, so that is settled before anything else is offered.
    const unsure = !sent.ok && (sent.error === 'offline' || sent.error === 'server_error');
    if (!sent.ok && !unsure) {
      if (['launch_expired', 'outdated', 'launch_unseen', 'launch_on_its_way', 'signed_out'].includes(sent.error)) setStage({ at: 'wallet' });
      return sent.message;
    }
    return {
      at: 'sending', wallet, launch: { network: token.network, mint: token.mint, name: token.name, symbol: token.symbol, state: 'sent', signature: sent.ok ? sent.signature : '' },
      accepted: !sent.ok || sent.accepted, resumed: false, unsure: unsure ? signed.transaction : null,
    };
  });

  // Follows a launch until the chain is final. Only then does the agent get its own approval.
  useEffect(() => {
    if (stage.at !== 'sending') return;
    let on = true;
    const { wallet, launch, unsure } = stage;
    const { network, mint, name } = launch;
    const leave = (message: string, next: Stage = { at: 'wallet' }) => { setError(message); setStage(next); };
    void (async () => {
      for (let tries = 0; on; tries++) {
        await pause(tries < 40 ? POLL_MS : POLL_MS * 5);
        if (!on) return;
        if (unsure) {
          // Sending the same signed transaction again is safe, and its answer tells whether the first one arrived.
          const again = await submitLaunch(network, mint, unsure);
          if (!on) return;
          if (again.ok) { setStage({ ...stage, unsure: null, accepted: again.accepted, launch: { ...launch, signature: again.signature } }); return; }
          if (again.error === 'launch_expired' || again.error === 'launch_unseen') { leave(NEVER_ARRIVED); return; }
          // Anything else says nothing about the first try, so the chain is asked.
        }
        const status = await confirmLaunch(network, mint);
        if (!on) return;
        if (!status.ok) {
          if (status.error === 'signed_out') { leave(`Your sign-in has ended. That doesn’t stop the launch of ${name}. Connect the same wallet to see how it went, before you start another.`); return; }
          if (status.error === 'unknown_launch') { leave(`Another wallet is signed in now. Connect the wallet that launched ${name} to see how it went.`); return; }
          continue;
        }
        if (status.state === 'pending') continue;
        if (status.state !== 'confirmed') { leave(ENDED[status.state]); return; }
        const created: Stage = { at: 'found', wallet, launch: { ...launch, state: 'confirmed', signature: status.signature ?? launch.signature }, latest: mint };
        // A launch from another page may belong to another draft, so its name is shown and the choice is the person's.
        if (stage.resumed || now.current.draft.network !== network) { setStage(created); return; }
        setOwn(mint);
        onLaunched(mint);
        const from = now.current.content;
        const next = await reviewExisting(wallet, mint, created.launch.signature);
        if (!on) return;
        if (typeof next === 'string') leave(`${name} was created and is yours. ${next}`, created);
        else if (now.current.content !== from) setStage(created);
        else setStage(next);
        return;
      }
    })();
    return () => { on = false; setBusy(null); };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one watch per launch; it reads the current draft through `now`
  }, [stage]);

  const approve = (review: Extract<Stage, { at: 'review' }>) => run(review.approved ? PUBLISHING : 'Waiting for your approval', async () => {
    const from = now.current.content;
    let approved = review.approved;
    if (!approved) {
      const result = await approvePublication(review.wallet, { manifest: review.next, expectedRevision: review.current?.revision ?? 0, idempotencyKey: review.key });
      if (!result.ok) return result.message;
      if (!live.current || now.current.content !== from) return CHANGED;
      approved = result.request;
      setStage({ ...review, approved });
      setBusy(PUBLISHING);
    }
    if (now.current.draft.target.kind === 'new') {
      setOwn(review.next.mint);
      onLaunched(review.next.mint!);
    }
    setGone(true);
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
          <p className="publish-reason"><strong>{stage.current ? `Publish revision ${stage.next.revision}` : 'Publish this agent'}</strong> For {stage.token.name} (${stage.token.symbol}) on {NETWORK_NAMES[draft.network]}, signed by {shortAddress(stage.wallet.address, 6)}.</p>
          <OtherName token={stage.token} agent={stage.next} />
          {stage.current && <Changes before={stage.current.manifest} after={stage.next} />}
          <p className="field-hint">{stage.approved ? 'You already approved this revision, so your wallet won’t ask again.' : 'Your wallet will show the mint, the revision and the SHA-256 of what you reviewed. This is a message, not a transaction.'}</p>
          <div className="publish-actions">
            <button type="button" className="btn btn-primary" disabled={busy !== null} onClick={() => void approve(stage)}>{stage.approved ? 'Send again' : 'Approve and publish'}</button>
            <button type="button" className="btn btn-quiet" disabled={busy !== null} onClick={() => setStage({ at: 'wallet' })}>Use another wallet</button>
          </div>
        </>
      )}

      {stage.at === 'ready' && (
        <>
          <p className="publish-reason"><strong>Test the launch first</strong> This uploads the token’s image, name, description and links. They get public addresses, even if you stop afterwards. The agent’s notes stay here. Nothing goes to Solana.</p>
          <div className="publish-actions">
            <button type="button" className="btn btn-primary" disabled={busy !== null} onClick={() => void price(stage)}>Test the launch</button>
            <button type="button" className="btn btn-quiet" disabled={busy !== null} onClick={() => setStage({ at: 'wallet' })}>Use another wallet</button>
          </div>
        </>
      )}

      {stage.at === 'costs' && (
        <>
          <p className="publish-reason"><strong>{stage.sends ? 'What this launch costs' : 'What this launch would cost'}</strong> From a test run on {NETWORK_NAMES[stage.prepared.network]} at slot {stage.prepared.costs.slot.toLocaleString('en-US')}. Nothing was sent.</p>
          {/* eslint-disable-next-line @next/next/no-img-element -- checked bytes that are already here */}
          <p className="launch-token"><img src={stage.picture} alt="" width={44} height={44} /><span>{stage.token.name}<small>${stage.token.symbol}</small></span></p>
          <dl className="facts costs">
            {stage.prepared.costs.items.map((c) => <div key={`${c.label}${c.address}`}><dt>{c.label}</dt><dd className="numeric">{sol(c.lamports)}</dd></div>)}
            <div className="total"><dt>Total</dt><dd className="numeric">{sol(stage.prepared.costs.totalLamports)}</dd></div>
          </dl>
          {stage.sends ? (
            <>
              <p className="field-hint">{draft.network === 'devnet' ? 'This is Solana’s test network. Its coins have no value.' : 'This spends real SOL and can’t be undone.'} LocalPad takes no fee and buys no tokens for you. Your wallet will ask you to sign, then the agent needs one more approval.</p>
              {stage.prepared.costs.balanceLamports < stage.prepared.costs.totalLamports && <p className="field-error">This wallet holds {sol(stage.prepared.costs.balanceLamports)}, which isn’t enough.</p>}
              <div className="publish-actions">
                <button type="button" className="btn btn-primary" disabled={busy !== null || stage.prepared.costs.balanceLamports < stage.prepared.costs.totalLamports} onClick={() => void launch(stage)}>Create ${stage.prepared.symbol}</button>
                <button type="button" className="btn btn-quiet" disabled={busy !== null} onClick={() => setStage({ at: 'wallet' })}>Back</button>
              </div>
            </>
          ) : (
            <>
              <p className="field-hint">Sending transactions is switched off on this network, so your wallet won’t be asked to sign.</p>
              <div className="publish-actions"><button type="button" className="btn" onClick={() => setStage({ at: 'wallet' })}>Back</button></div>
            </>
          )}
        </>
      )}

      {stage.at === 'sending' && (
        <>
          {stage.unsure
            ? <p className="publish-reason"><strong>{stage.launch.name} may be on its way</strong> LocalPad’s server didn’t answer, so it isn’t certain yet. Keep this page open. It asks again with what you signed, and you can’t pay twice.</p>
            : <p className="publish-reason"><strong>{stage.launch.name} is on its way</strong> Solana needs about half a minute to make it final. You can close this page: connect the same wallet later and it continues here.</p>}
          {!stage.accepted && <p className="field-hint">The first try wasn’t accepted. LocalPad keeps checking until it’s certain, so you can’t pay twice.</p>}
          <dl className="facts">
            <div className="stacked"><dt>Mint address</dt><dd className="mono digest">{stage.launch.mint}</dd></div>
          </dl>
          {stage.launch.signature && <p className="field-hint"><a className="text-link" href={explorer(stage.launch.signature, stage.launch.network)} target="_blank" rel="noreferrer">See it on Solana Explorer</a></p>}
          <div className="wallet-wait" role="status"><p className="waiting"><span>Waiting for Solana</span></p></div>
        </>
      )}

      {stage.at === 'found' && (
        <>
          <p className="publish-reason"><strong>You already created {stage.launch.name}</strong> The token ${stage.launch.symbol} exists and has no agent yet. {target === null && draft.target.kind === 'new' ? 'Publish this draft as its agent, or create another token.' : 'Publish this draft as its agent.'}</p>
          <OtherName token={stage.launch} agent={manifest} />
          <dl className="facts">
            <div className="stacked"><dt>Mint address</dt><dd className="mono digest">{stage.launch.mint}</dd></div>
          </dl>
          <div className="publish-actions">
            <button type="button" className="btn btn-primary" disabled={busy !== null} onClick={() => void run(FINDING, () => reviewExisting(stage.wallet, stage.launch.mint, stage.launch.signature))}>Use ${stage.launch.symbol}</button>
            {draft.target.kind === 'new' && <button type="button" className="btn btn-quiet" disabled={busy !== null} onClick={() => setStage({ at: 'ready', wallet: stage.wallet, after: stage.latest })}>Create another token</button>}
          </div>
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

/** The agent of a token can have a name of its own. It is also how a draft ends up on the wrong token. */
function OtherName({ token, agent }: { token: { name: string; symbol: string }; agent: { name: string; symbol: string } }) {
  if (token.name === agent.name && token.symbol === agent.symbol) return null;
  return <p className="field-error">Check that this is the right draft. The token is {token.name} (${token.symbol}), and the draft is {agent.name} (${agent.symbol}).</p>;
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
