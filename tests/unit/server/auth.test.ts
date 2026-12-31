import { createSignInMessage } from '@solana/wallet-standard-util';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { POST as challenge } from '@/app/api/auth/challenge/route';
import { POST as logout } from '@/app/api/auth/logout/route';
import { GET as session } from '@/app/api/auth/session/route';
import { POST as verify } from '@/app/api/auth/verify/route';
import { toBase64 } from '@/lib/pump/bytes';
import type { SignInInput } from '@/lib/wallet/sign-in';
import type { Db } from '@/server/db';
import { DB_START_MS, ORIGIN, answerChallenge, call, getChallenge, newWallet, openTestDb, signIn, type TestWallet } from './harness';

let db: Db;
beforeAll(async () => { db = await openTestDb(); }, DB_START_MS);
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); });
afterAll(() => db.close());

const attempt = (wallet: TestWallet, input: SignInInput, nonce?: string) => call(verify, { body: answerChallenge(wallet, input, nonce) });

describe('sign in', () => {
  it('binds every field and opens a short, HttpOnly session', async () => {
    const wallet = newWallet();
    const input = await getChallenge(wallet, 'mainnet-beta');
    expect(input).toMatchObject({ domain: 'localpad.test', uri: ORIGIN, chainId: 'solana:mainnet', address: wallet.address, version: '1' });
    expect(Date.parse(input.expirationTime) - Date.parse(input.issuedAt)).toBe(5 * 60_000);
    const { status, body, headers } = await attempt(wallet, input);
    expect(status).toBe(200);
    expect(body).toMatchObject({ session: { address: wallet.address, network: 'mainnet-beta' } });
    const cookie = headers.get('set-cookie')!;
    expect(cookie).toMatch(/HttpOnly; SameSite=Strict; Max-Age=1800$/);
    expect((await call(session, { cookie: cookie.split(';')[0]! })).body).toMatchObject({ session: { address: wallet.address } });
  });

  it('uses each nonce once, even when two requests race', async () => {
    const wallet = newWallet();
    const input = await getChallenge(wallet);
    const race = await Promise.all([attempt(wallet, input), attempt(wallet, input)]);
    expect(race.map((r) => r.status).sort()).toEqual([200, 401]);
    expect((await attempt(wallet, input)).body.error).toBe('sign_in_failed');
  });

  it('refuses an unknown or expired nonce', async () => {
    const wallet = newWallet();
    const input = await getChallenge(wallet);
    expect((await attempt(wallet, input, 'made-up')).status).toBe(401);
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 5 * 60_000 + 1000 });
    expect((await attempt(wallet, input)).status).toBe(401);
  });

  it.each([
    ['domain', { domain: 'evil.test' }], ['URI', { uri: 'https://evil.test' }], ['chain', { chainId: 'solana:mainnet' }], ['expiry', { expirationTime: '2099-01-01T00:00:00.000Z' }],
    ['issued time', { issuedAt: '2020-01-01T00:00:00.000Z' }], ['statement', { statement: 'Hello' }], ['address', { address: newWallet().address }], ['nonce', { nonce: 'f'.repeat(32) }],
  ])('refuses a message signed with another %s', async (_label, change) => {
    const wallet = newWallet();
    const input = await getChallenge(wallet);
    expect((await attempt(wallet, { ...input, ...change }, input.nonce)).body.error).toBe('sign_in_failed');
  });

  it('refuses a challenge that was issued for another site address', async () => {
    const wallet = newWallet();
    const input = await getChallenge(wallet);
    vi.stubEnv('LOCALPAD_ORIGIN', 'https://moved.test');
    expect((await call(verify, { body: answerChallenge(wallet, input), headers: { origin: 'https://moved.test' } })).status).toBe(401);
  });

  it('refuses another key, a key that does not match its address, and a broken signature', async () => {
    const wallet = newWallet();
    const thief = newWallet();
    const input = await getChallenge(wallet);
    expect((await call(verify, { body: { ...answerChallenge(thief, input), address: wallet.address } })).status).toBe(401);
    const second = await getChallenge(wallet);
    expect((await call(verify, { body: { ...answerChallenge(wallet, second), signature: toBase64(thief.sign(createSignInMessage(second))) } })).status).toBe(401);
  });
});

describe('sessions', () => {
  it('ends after 30 minutes, on tampering and on sign-out', async () => {
    const cookie = await signIn(newWallet());
    const [name, value] = cookie.split('=') as [string, string];
    const [payload, mac] = value.split('.') as [string, string];
    const forged = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(payload, 'base64url').toString()), address: newWallet().address })).toString('base64url');
    expect((await call(session, { cookie: `${name}=${forged}.${mac}` })).body).toEqual({ session: null });
    expect((await call(logout, { body: {} })).headers.get('set-cookie')).toMatch(/^localpad=; .*Max-Age=0$/);
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 30 * 60_000 + 1000 });
    expect((await call(session, { cookie })).body).toEqual({ session: null });
  });

  it('is Secure and host-bound in production, and needs a configured secret and origin there', async () => {
    const wallet = newWallet();
    const input = await getChallenge(wallet);
    const answer = answerChallenge(wallet, input);
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('DATABASE_URL', process.env.DATABASE_URL ?? '');
    const { sessionCookie } = await import('@/server/auth');
    expect(sessionCookie({ address: wallet.address, network: 'devnet', expiresAt: '' })).toMatch(/^__Host-localpad=.*; Secure; /);
    vi.stubEnv('SESSION_SECRET', 'short');
    expect((await call(challenge, { body: { address: wallet.address, network: 'devnet' } })).body.error).toBe('auth_unconfigured');
    expect((await call(session)).body).toEqual({ session: null });
    vi.stubEnv('LOCALPAD_ORIGIN', undefined);
    expect((await call(verify, { body: answer })).body.error).toBe('origin_unconfigured');
  });
});

describe('request guards', () => {
  it('needs the exact Origin on every POST', async () => {
    const body = { address: newWallet().address, network: 'devnet' };
    for (const origin of ['https://evil.test', 'null', 'https://localpad.test.evil.test', '']) {
      expect((await call(challenge, { body, headers: { origin } })).body.error).toBe('bad_origin');
    }
  });

  it('limits tries per caller', async () => {
    const body = { address: newWallet().address, network: 'devnet' };
    const headers = { 'x-forwarded-for': '203.0.113.9' };
    for (let i = 0; i < 20; i++) expect((await call(challenge, { body, headers })).status).toBe(200);
    const last = await call(challenge, { body, headers: { 'x-forwarded-for': 'spoofed, 203.0.113.9' } });
    expect(last.status).toBe(429);
    expect(last.headers.get('retry-after')).toBe('600');
    expect((await db.query<{ key: string }>('select key from rate_limits')).rows.map((r) => r.key).join()).not.toContain('203.0.113.9');
  });

  it('refuses unknown fields, wrong types and large bodies', async () => {
    const address = newWallet().address;
    expect((await call(challenge, { body: { address, network: 'devnet', extra: 1 } })).status).toBe(400);
    expect((await call(challenge, { body: { address, network: 'testnet' } })).body.error).toBe('bad_network');
    expect((await call(challenge, { body: { address: 'nope', network: 'devnet' } })).body.error).toBe('bad_address');
    expect((await call(challenge, { body: { address: 'x'.repeat(9000), network: 'devnet' } })).status).toBe(413);
  });
});
