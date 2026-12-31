import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { createSignInMessage, verifySignIn } from '@solana/wallet-standard-util';
import type { PublicNetwork } from '@/lib/manifest';
import { sameBytes } from '@/lib/pump/bytes';
import { encodeBase58, isAddress } from '@/lib/solana/base58';
import { chainOf, type SignInInput } from '@/lib/wallet/sign-in';
import { getConfig } from './config';
import type { Db } from './db';
import { ApiError } from './http';

const CHALLENGE_MS = 5 * 60_000;
export const SESSION_SECONDS = 30 * 60;
const STATEMENT = 'Sign in to LocalPad. This proves you control this wallet. It moves no funds.';

export type Session = { address: string; network: PublicNetwork; expiresAt: string };

/** The fields that never vary between challenges. They are checked again when the signature comes back. */
const expected = (origin: string, address: string, network: PublicNetwork) =>
  ({ domain: new URL(origin).host, address, statement: STATEMENT, uri: origin, version: '1', chainId: chainOf(network) });

export async function createChallenge(db: Db, origin: string, address: string, network: PublicNetwork): Promise<SignInInput> {
  const now = Date.now();
  const expiresAt = new Date(now + CHALLENGE_MS);
  const input: SignInInput = { ...expected(origin, address, network), nonce: randomBytes(16).toString('hex'), issuedAt: new Date(now).toISOString(), expirationTime: expiresAt.toISOString() };
  const yesterday = new Date(now - 24 * 3600_000);
  await db.query('delete from challenges where expires_at < $1', [yesterday]);
  await db.query('delete from rate_limits where window_start < $1', [yesterday]);
  await db.query('insert into challenges (nonce, address, network, input, expires_at) values ($1, $2, $3, $4, $5)', [input.nonce, address, network, JSON.stringify(input), expiresAt]);
  return input;
}

export type SignInProof = { nonce: string; address: string; publicKey: Uint8Array; signedMessage: Uint8Array; signature: Uint8Array };

/** Spends the nonce first, so one challenge allows one attempt however many requests race for it. */
export async function verifyChallenge(db: Db, origin: string, proof: SignInProof): Promise<Session> {
  const failed = () => new ApiError(401, 'sign_in_failed', 'The sign-in could not be confirmed. Start again and sign the new message.');
  if (!/^[0-9a-f]{32}$/.test(proof.nonce)) throw failed(); // Postgres refuses some characters with an error
  const now = new Date();
  const { rows } = await db.query<{ network: PublicNetwork; input: SignInInput }>(
    'update challenges set consumed_at = $2 where nonce = $1 and consumed_at is null and expires_at > $2 returning network, input', [proof.nonce, now]);
  const challenge = rows[0];
  if (!challenge) throw failed();
  const { input, network } = challenge;
  const want = expected(origin, proof.address, network);
  const valid = (Object.keys(want) as (keyof typeof want)[]).every((k) => input[k] === want[k])
    && isAddress(proof.address)
    && encodeBase58(proof.publicKey) === proof.address
    && proof.signature.length === 64 // the verifier throws on any other length
    && sameBytes(createSignInMessage(input), proof.signedMessage)
    && verifySignIn(input, { account: { address: proof.address, publicKey: proof.publicKey, chains: [], features: [] }, signedMessage: proof.signedMessage, signature: proof.signature });
  if (!valid) throw failed();
  return { address: proof.address, network, expiresAt: new Date(now.getTime() + SESSION_SECONDS * 1000).toISOString() };
}

// __Host- makes the browser refuse the cookie unless it is Secure, for the whole site and for this host only.
const cookieName = () => (getConfig().production ? '__Host-localpad' : 'localpad');

function sign(payload: string): Buffer {
  const { sessionSecret } = getConfig();
  if (!sessionSecret) throw new ApiError(503, 'auth_unconfigured', 'Sign-in is not set up on this site.');
  return createHmac('sha256', sessionSecret).update(`session:${payload}`).digest();
}

export function sessionCookie(session: Session | null): string {
  const attributes = `Path=/; HttpOnly; SameSite=Strict${getConfig().production ? '; Secure' : ''}`;
  if (!session) return `${cookieName()}=; ${attributes}; Max-Age=0`;
  const payload = Buffer.from(JSON.stringify(session)).toString('base64url');
  return `${cookieName()}=${payload}.${sign(payload).toString('base64url')}; ${attributes}; Max-Age=${SESSION_SECONDS}`;
}

export function readSession(request: Request): Session | null {
  if (!getConfig().sessionSecret) return null;
  const prefix = `${cookieName()}=`;
  const [payload, mac] = request.headers.get('cookie')?.split(/;\s*/).find((c) => c.startsWith(prefix))?.slice(prefix.length).split('.') ?? [];
  if (!payload || !mac) return null;
  const given = Buffer.from(mac, 'base64url');
  const wanted = sign(payload);
  if (given.length !== wanted.length || !timingSafeEqual(given, wanted)) return null;
  const session = JSON.parse(Buffer.from(payload, 'base64url').toString()) as Session;
  return Date.parse(session.expiresAt) > Date.now() ? session : null;
}

export function requireSession(request: Request): Session {
  const session = readSession(request);
  if (!session) throw new ApiError(401, 'signed_out', 'Your sign-in has ended. Sign in with your wallet again.');
  return session;
}
