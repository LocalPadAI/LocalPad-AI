import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { createSignInMessage } from '@solana/wallet-standard-util';
import { LYRA } from '@/fixtures';
import { canonicalize, manifestDigest, sha256Hex, type Manifest, type PublicNetwork } from '@/lib/manifest';
import { toBase64 } from '@/lib/pump/bytes';
import { APPROVAL_MINUTES, buildPublicationMessage, type PublicationApproval } from '@/lib/publication-message';
import { decodeBase58, encodeBase58 } from '@/lib/solana/base58';
import type { SignInInput } from '@/lib/wallet/sign-in';
import type { Db } from '@/server/db';
import { openPg } from '@/server/db/pg';
import { openPglite } from '@/server/db/pglite';
import { processState } from '@/server/state';
import { POST as challenge } from '@/app/api/auth/challenge/route';
import { POST as verify } from '@/app/api/auth/verify/route';
import { RPC, STORE, type TestWallet } from './chain';

export * from './chain';

export const ORIGIN = 'https://localpad.test';

/** Several files start PGlite at once, which takes over 10 seconds on a busy machine. */
export const DB_START_MS = 60_000;

/** Memory PGlite, or a real Postgres when TEST_DATABASE_URL is set. */
export async function openTestDb(): Promise<Db> {
  const url = process.env.TEST_DATABASE_URL;
  Object.assign(process.env, {
    LOCALPAD_PUBLISH_ENABLED: 'true', LOCALPAD_LAUNCH_ENABLED: 'true', LOCALPAD_BROADCAST_ENABLED: 'true', LOCALPAD_ORIGIN: ORIGIN, SESSION_SECRET: 'test-only-secret-that-is-long-enough',
    SOLANA_RPC_DEVNET_URL: RPC, SOLANA_RPC_MAINNET_URL: RPC, LOCALPAD_STORAGE: 'http', LOCALPAD_STORAGE_URL: STORE, LOCALPAD_STORAGE_TOKEN: 'test-token',
    ...(url ? { DATABASE_URL: url } : { LOCALPAD_DB: 'pglite' }),
  });
  if (url) execFileSync(process.execPath, ['scripts/migrate.mjs'], { env: process.env });
  const db = url ? openPg(url) : await openPglite('memory://');
  processState.db = { key: url ?? 'pglite', open: Promise.resolve(db) };
  return db;
}

type Handler = (request: Request, context?: { params: Promise<never> }) => Promise<Response>;
export type Answer = { status: number; body: Record<string, never> & { error?: string }; headers: Headers };

export async function call(handler: unknown, options: { path?: string; method?: string; body?: unknown; cookie?: string; params?: object; headers?: Record<string, string> } = {}): Promise<Answer> {
  const { path = '/api', body, cookie, params = {}, headers = {} } = options;
  const method = options.method ?? (body === undefined ? 'GET' : 'POST');
  const raw = body instanceof Uint8Array;
  const request = new Request(`${ORIGIN}${path}`, {
    method, body: body === undefined ? null : raw ? (body as BodyInit) : JSON.stringify(body),
    headers: { ...(method === 'POST' && { origin: ORIGIN }), ...(body !== undefined && !raw && { 'content-type': 'application/json' }), ...(cookie && { cookie }), 'x-forwarded-for': randomUUID(), ...headers },
  });
  const response = await (handler as Handler)(request, { params: Promise.resolve(params as never) });
  return { status: response.status, headers: response.headers, body: (await response.json().catch(() => ({}))) as Answer['body'] };
}

export async function getChallenge(wallet: TestWallet, network: PublicNetwork = 'devnet'): Promise<SignInInput> {
  const { body } = await call(challenge, { body: { address: wallet.address, network } });
  return (body as unknown as { input: SignInInput }).input;
}

/** What a wallet returns for solana:signIn, in the shape POST /api/auth/verify takes. */
export function answerChallenge(wallet: TestWallet, input: SignInInput, nonce = input.nonce) {
  const message = createSignInMessage(input);
  return { nonce, address: wallet.address, publicKey: toBase64(wallet.publicKey), signedMessage: toBase64(message), signature: toBase64(wallet.sign(message)) };
}

export async function signIn(wallet: TestWallet, network: PublicNetwork = 'devnet'): Promise<string> {
  const { headers } = await call(verify, { body: answerChallenge(wallet, await getChallenge(wallet, network)) });
  return headers.get('set-cookie')!.split(';')[0]!;
}

export const manifestFor = (mint: string, creator: string, changes: Partial<Manifest> = {}): Manifest => ({ ...LYRA.manifest, network: 'devnet', mint, creator, ...changes });

/** A signed POST /api/publications body. `approval` overrides what the signed text claims. */
export async function approve(wallet: TestWallet, manifest: Manifest, options: { key?: string; expectedRevision?: number; approval?: Partial<PublicationApproval> } = {}) {
  const signedMessage = buildPublicationMessage({
    origin: ORIGIN, network: manifest.network as PublicNetwork, mint: manifest.mint!, digest: await manifestDigest(manifest), revision: manifest.revision,
    expiresAt: new Date(Date.now() + APPROVAL_MINUTES * 60_000).toISOString(), ...options.approval,
  });
  return {
    idempotencyKey: options.key ?? randomUUID(), expectedRevision: options.expectedRevision ?? manifest.revision - 1, manifest,
    signedMessage, signature: encodeBase58(wallet.sign(new TextEncoder().encode(signedMessage))),
  };
}

export { canonicalize, decodeBase58, manifestDigest, sha256Hex };
