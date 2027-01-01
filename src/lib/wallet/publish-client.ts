import type { PublishedAgent } from '@/lib/agent';
import type { PublicConfig } from '@/lib/flags';
import { manifestDigest, sha256Hex, type Manifest, type PublicNetwork } from '@/lib/manifest';
import { tokenMetadata, type TokenDetails } from '@/lib/pump/metadata';
import type { MintRead } from '@/lib/mint-read';
import { APPROVAL_MINUTES, buildPublicationMessage } from '@/lib/publication-message';
import { fromBase64, sameBytes, toBase64 } from '@/lib/pump/bytes';
import { inspectCreateV2 } from '@/lib/pump/inspect';
import type { MintKey } from '@/lib/pump/mint-key';
import { attachSignature, parseTransaction, sameMessage } from '@/lib/pump/transaction';
import type { CreatorEvidence, LaunchStatus, OpenLaunch, PreparedLaunch, SubmittedLaunch } from '@/lib/pump/types';
import { encodeBase58 } from '@/lib/solana/base58';
import { WalletError, signIn, signMessage, signTransaction, type ConnectedWallet } from './index';
import { signInFields, type SignInInput } from './sign-in';

/** `error` is a stable code for logic. `message` is written for the person and can be shown as it is. */
export type Failure = { ok: false; error: string; message: string };
export type Result<T> = ({ ok: true } & T) | Failure;

export type SignedInSession = { address: string; network: PublicNetwork; expiresAt: string };
export type PublicationProof = { digest: string; signature: string; signedMessage: string; creator: string; uri: string };
export type AgentDetail = { agent: PublishedAgent; proof: PublicationProof; revisions: { revision: number; digest: string; createdAt: string }[] };
export type UploadedAsset = { digest: string; uri: string; width: number; height: number; bytes: number };
export type PublicationRequest = { idempotencyKey: string; expectedRevision: number; manifest: Manifest; signedMessage: string; signature: string; creationSignature?: string };
export type LaunchRequest = TokenDetails & { idempotencyKey: string; after: string | null };
export type ReportReason = 'impersonation' | 'scam' | 'harmful' | 'other';

const fail = (error: string, message: string): Failure => ({ ok: false, error, message });

async function request<T extends object>(path: string, init?: RequestInit): Promise<Result<T>> {
  const response = await fetch(path, init).catch(() => null);
  if (!response) return fail('offline', 'LocalPad could not be reached. Check your connection and try again.');
  const body = (await response.json().catch(() => null)) as (T & { error?: string; message?: string }) | null;
  if (response.ok && body) return { ok: true, ...body };
  return fail(body?.error ?? 'server_error', body?.message ?? 'Something went wrong on our side. Try again in a moment.');
}

const post = <T extends object>(path: string, body: unknown) =>
  request<T>(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

/** Turns a wallet refusal into a normal result, so callers have one error path. */
async function guarded<T>(run: () => Promise<Result<T>>): Promise<Result<T>> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof WalletError) return fail(error.code, error.message);
    throw error;
  }
}

const target = (network: PublicNetwork, mint: string) => `${encodeURIComponent(network)}/${encodeURIComponent(mint)}`;

/** One per attempt at a thing. Keep it for retries, and make a new one when the content changes. */
export const newIdempotencyKey = (): string => crypto.randomUUID();

export const getConfig = () => request<PublicConfig>('/api/config');

export function listAgents(options: { q?: string; cursor?: string; network?: PublicNetwork } = {}) {
  const query = new URLSearchParams(Object.entries(options).filter(([, v]) => v));
  return request<{ configured: boolean; agents: PublishedAgent[]; nextCursor: string | null }>(`/api/agents?${query}`);
}

/** Also recomputes the digest, so a manifest that does not match its proof is never returned. */
export async function getAgent(network: PublicNetwork, mint: string): Promise<Result<AgentDetail>> {
  const result = await request<AgentDetail>(`/api/agents/${target(network, mint)}`);
  if (result.ok && (await manifestDigest(result.agent.manifest)) !== result.proof.digest) return fail('digest_mismatch', 'This agent does not match what its creator approved, so it was not opened.');
  return result;
}

export const readMint = (network: PublicNetwork, mint: string) => request<MintRead>(`/api/mint/${target(network, mint)}`);

/**
 * `ok` means the check ran. Read `status` for its outcome: only `proven` allows publishing. `signature`
 * names the creation, for a mint with too much history to search.
 */
export const getCreatorEvidence = (network: PublicNetwork, mint: string, signature?: string) =>
  request<CreatorEvidence>(`/api/mint/${target(network, mint)}/creator${signature ? `?signature=${encodeURIComponent(signature)}` : ''}`);

export const getSession = () => request<{ session: SignedInSession | null }>('/api/auth/session');
export const signOut = () => post<{ session: null }>('/api/auth/logout', {});

export const signInWith = (wallet: ConnectedWallet, network: PublicNetwork) => guarded<{ session: SignedInSession }>(async () => {
  const challenge = await post<{ input: SignInInput }>('/api/auth/challenge', { address: wallet.address, network });
  if (!challenge.ok) return challenge;
  const { nonce, issuedAt, expirationTime } = challenge.input;
  if (!/^[0-9a-f]{32}$/.test(nonce) || ![issuedAt, expirationTime].every((t) => Number.isFinite(Date.parse(t)) && new Date(t).toISOString() === t)) return fail('bad_challenge', 'The sign-in request was not valid, so your wallet was not asked.');
  const { account, signedMessage, signature } = await signIn(wallet, { ...signInFields(location.origin, wallet.address, network), nonce, issuedAt, expirationTime });
  if (account.address !== wallet.address) return fail('wrong_account', 'The wallet signed with another account. Choose the account you connected and try again.');
  return post('/api/auth/verify', {
    nonce, address: account.address, publicKey: toBase64(Uint8Array.from(account.publicKey)),
    signedMessage: toBase64(signedMessage), signature: toBase64(signature),
  });
});

/** The stored picture, if it really has the digest that goes into the token. The server redraws what was uploaded. */
export async function storedImage({ uri, digest }: UploadedAsset): Promise<Blob | null> {
  const blob = await fetch(uri).then((r) => (r.ok ? r.blob() : null)).catch(() => null);
  return blob && (await sha256Hex(new Uint8Array(await blob.arrayBuffer()))) === digest ? blob : null;
}

export const uploadAsset = (image: Blob) => request<UploadedAsset>('/api/assets', { method: 'POST', headers: { 'content-type': image.type || 'application/octet-stream' }, body: image });

/** Asks the wallet to approve exactly this revision. Keep the result: sending it again is always safe. */
export const approvePublication = (wallet: ConnectedWallet, input: { manifest: Manifest; expectedRevision: number; idempotencyKey: string }) => guarded<{ request: PublicationRequest }>(async () => {
  const { manifest } = input;
  if (manifest.network === 'fixture' || !manifest.mint) return fail('invalid_manifest', 'Example agents cannot be published.');
  const signedMessage = buildPublicationMessage({
    origin: location.origin, network: manifest.network, mint: manifest.mint, digest: await manifestDigest(manifest),
    revision: manifest.revision, expiresAt: new Date(Date.now() + APPROVAL_MINUTES * 60_000).toISOString(),
  });
  const bytes = new TextEncoder().encode(signedMessage);
  const signed = await signMessage(wallet, bytes);
  if (!sameBytes(signed.signedMessage, bytes)) return fail('unsupported', 'This wallet changes messages before signing them. Try another wallet.');
  return { ok: true, request: { ...input, signedMessage, signature: encodeBase58(signed.signature) } };
});

export const submitPublication = (approved: PublicationRequest) => post<AgentDetail>('/api/publications', approved);

/** Approve and send. If sending fails, `request` comes back so it can go to submitPublication without signing again. */
export async function publish(wallet: ConnectedWallet, input: { manifest: Manifest; expectedRevision: number; idempotencyKey: string }): Promise<({ ok: true } & AgentDetail) | (Failure & { request?: PublicationRequest })> {
  const approved = await approvePublication(wallet, input);
  if (!approved.ok) return approved;
  const result = await submitPublication(approved.request);
  return result.ok ? result : { ...result, request: approved.request };
}

export const prepareLaunch = (input: LaunchRequest) => post<PreparedLaunch>('/api/launch/prepare', input);

/**
 * Signs a prepared launch without sending it. The transaction is inspected first, the mint key signs next so
 * the wallet has no reason to edit it, and the result is refused if the wallet changed anything.
 */
export const signLaunch = (wallet: ConnectedWallet, mintKey: MintKey, prepared: PreparedLaunch, reviewed: TokenDetails) => guarded<{ transaction: string }>(async () => {
  const wire = fromBase64(prepared.transaction);
  if (!wire) return fail('unreadable', 'The transaction could not be read, so nothing was signed.');
  if (prepared.network !== reviewed.network || reviewed.mint !== mintKey.address) return fail('unsafe_transaction', 'Nothing was signed, because this launch is for another network or token than the one you reviewed.');
  // The link is worked out here from the draft. Comparing with the server's own would prove nothing.
  const { uri } = await tokenMetadata(location.origin, reviewed);
  const check = await inspectCreateV2(wire, { mint: reviewed.mint, user: wallet.address, creator: wallet.address, name: reviewed.name, symbol: reviewed.symbol, uri });
  if (!check.ok) return fail('unsafe_transaction', `Nothing was signed, because the transaction is not what you reviewed. ${check.problems[0]}.`);
  const withMint = attachSignature(wire, mintKey.address, await mintKey.sign(parseTransaction(wire).message));
  const signed = await signTransaction(wallet, withMint, reviewed.network);
  if (!sameMessage(wire, signed)) return fail('changed_transaction', 'The wallet changed the transaction, so it was not used.');
  return { ok: true, transaction: toBase64(signed) };
});

/** Sends a launch signed by signLaunch. Sending the same one again is safe: Solana accepts it only once. */
export const submitLaunch = (network: PublicNetwork, mint: string, transaction: string) => post<SubmittedLaunch>('/api/launch/submit', { network, mint, transaction });

/** A launch of the signed-in wallet that was sent and has no published agent yet, and the latest one of all for LaunchRequest.after. */
export const getOpenLaunch = () => request<{ launch: OpenLaunch | null; latest: string | null }>('/api/launch/open');

/** Reads the finalized chain. Call it again while the state is `pending`. */
export const confirmLaunch = (network: PublicNetwork, mint: string, signature?: string) => post<LaunchStatus>('/api/launch/confirm', { network, mint, ...(signature && { signature }) });

export const report = (input: { network: PublicNetwork; mint: string; revision: number; reason: ReportReason; detail?: string }) => post<{ received: true }>('/api/reports', input);
