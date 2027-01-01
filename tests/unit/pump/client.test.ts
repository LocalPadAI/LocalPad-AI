import type { Wallet } from '@wallet-standard/base';
import { createSignInMessage } from '@solana/wallet-standard-util';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { GET as agent } from '@/app/api/agents/[network]/[mint]/route';
import { POST as challenge } from '@/app/api/auth/challenge/route';
import { POST as verify } from '@/app/api/auth/verify/route';
import { POST as publications } from '@/app/api/publications/route';
import { toBase64 } from '@/lib/pump/bytes';
import { createMintKey } from '@/lib/pump/mint-key';
import { attachSignature, parseTransaction, transactionId } from '@/lib/pump/transaction';
import type { PreparedLaunch } from '@/lib/pump/types';
import { connect, type ConnectedWallet } from '@/lib/wallet';
import { tokenMetadata } from '@/lib/pump/metadata';
import { getAgent, newIdempotencyKey, publish, signInWith, signLaunch } from '@/lib/wallet/publish-client';
import type { SignInInput } from '@/lib/wallet/sign-in';
import type { Db } from '@/server/db';
import { buildCreateV2 } from '@/server/pump/create';
import { DB_START_MS, FakeNet, ORIGIN, manifestFor, newWallet, openTestDb, type TestWallet } from '../server/harness';

/** A Wallet Standard wallet around a throwaway key. `change` lets a test misbehave. */
function mockWallet(keys: TestWallet, change: { refuse?: boolean; edit?: (tx: Uint8Array) => Uint8Array | Promise<Uint8Array>; prefix?: boolean; without?: string } = {}): Wallet {
  const account = { address: keys.address, publicKey: keys.publicKey, chains: ['solana:devnet' as const], features: [] };
  const guard = () => { if (change.refuse) throw Object.assign(new Error('User rejected the request.'), { code: 4001 }); };
  const features: Record<string, unknown> = {
    'standard:connect': { connect: async () => { guard(); return { accounts: [account] }; } },
    'solana:signIn': { signIn: async (input: SignInInput) => { guard(); const signedMessage = createSignInMessage(input); return [{ account, signedMessage, signature: keys.sign(signedMessage) }]; } },
    'solana:signMessage': { signMessage: async ({ message }: { message: Uint8Array }) => { guard(); const signedMessage = change.prefix ? Uint8Array.of(255, ...message) : message; return [{ signedMessage, signature: keys.sign(signedMessage) }]; } },
    'solana:signTransaction': { signTransaction: async ({ transaction }: { transaction: Uint8Array }) => { guard(); const tx = change.edit ? await change.edit(transaction) : transaction; return [{ signedTransaction: attachSignature(tx, keys.address, keys.sign(parseTransaction(tx).message)) }]; } },
  };
  if (change.without) delete features[change.without];
  return { version: '1.0.0', name: 'Mock', icon: 'data:image/png;base64,', chains: ['solana:devnet'], accounts: [], features } as Wallet;
}

let db: Db;
const net = new FakeNet();
beforeAll(async () => {
  db = await openTestDb();
  vi.stubGlobal('location', { origin: ORIGIN });
  // Relative paths go straight to the route handlers, with the cookie jar and Origin a browser would add.
  let cookie = '';
  vi.stubGlobal('fetch', async (path: string, init: RequestInit = {}) => {
    if (!path.startsWith('/')) return net.fetch(path, init);
    const request = new Request(ORIGIN + path, { ...init, headers: { ...(init.headers as object), origin: ORIGIN, cookie } });
    const [, , route, network, mint] = path.split('/');
    const response = path === '/api/auth/challenge' ? await challenge(request) : path === '/api/auth/verify' ? await verify(request)
      : path === '/api/publications' ? await publications(request) : route === 'agents' ? await agent(request, { params: Promise.resolve({ network: network!, mint: mint! }) }) : new Response(null, { status: 404 });
    cookie = response.headers.get('set-cookie')?.split(';')[0] ?? cookie;
    return response;
  });
}, DB_START_MS);
afterAll(async () => { vi.unstubAllGlobals(); await db.close(); });

describe('publish client', () => {
  it('connects, signs in, publishes and reads the agent back', async () => {
    const keys = newWallet();
    const wallet = await connect(mockWallet(keys), 'devnet');
    expect(await signInWith(wallet, 'devnet')).toMatchObject({ ok: true, session: { address: keys.address } });
    const mint = newWallet().address;
    await net.create(mint, keys.address);
    const input = { manifest: manifestFor(mint, keys.address), expectedRevision: 0, idempotencyKey: newIdempotencyKey() };
    expect(await publish(wallet, input)).toMatchObject({ ok: true, agent: { mint, revision: 1 } });
    expect(await getAgent('devnet', mint)).toMatchObject({ ok: true, proof: { creator: keys.address } });
    expect(await publish(wallet, { ...input, idempotencyKey: newIdempotencyKey() })).toMatchObject({ ok: false, error: 'stale_revision', request: { expectedRevision: 0 } });
  });

  it('turns refusals and missing features into plain results', async () => {
    const keys = newWallet();
    const good = await connect(mockWallet(keys), 'devnet');
    const as = (change: Parameters<typeof mockWallet>[1]): ConnectedWallet => ({ ...good, wallet: mockWallet(keys, change) });
    const input = { manifest: manifestFor(newWallet().address, keys.address), expectedRevision: 0, idempotencyKey: newIdempotencyKey() };
    expect(await signInWith(as({ refuse: true }), 'devnet')).toMatchObject({ ok: false, error: 'rejected' });
    expect(await publish(as({ without: 'solana:signMessage' }), input)).toMatchObject({ ok: false, error: 'unsupported' });
    expect(await publish(as({ prefix: true }), input)).toMatchObject({ ok: false, error: 'unsupported' });
    await expect(connect(mockWallet(keys), 'mainnet-beta')).rejects.toMatchObject({ code: 'unsupported' });
  });
});

describe('signing a launch', () => {
  async function setup() {
    const keys = newWallet();
    const mintKey = await createMintKey();
    const reviewed = { network: 'devnet' as const, mint: mintKey.address, name: 'Lyra', symbol: 'LYRA', description: 'A guide', imageDigest: 'a'.repeat(64), links: {} };
    const fields = { name: 'Lyra', symbol: 'LYRA', uri: (await tokenMetadata(ORIGIN, reviewed)).uri };
    const wire = await buildCreateV2({ mint: mintKey.address, user: keys.address, ...fields, blockhash: newWallet().address });
    const prepared = { network: 'devnet', transaction: toBase64(wire) } as PreparedLaunch;
    return { keys, mintKey, prepared, fields, reviewed, account: await connect(mockWallet(keys), 'devnet') };
  }

  it('returns a fully signed transaction and sends nothing', async () => {
    const { mintKey, prepared, reviewed, account } = await setup();
    const result = await signLaunch(account, mintKey, prepared, reviewed);
    if (!result.ok) throw new Error(result.message);
    const wire = Uint8Array.from(atob(result.transaction), (c) => c.charCodeAt(0));
    expect(transactionId(wire)).toMatch(/^[1-9A-HJ-NP-Za-km-z]{80,88}$/);
    expect(parseTransaction(wire).signatures.every((s) => s.some((b) => b !== 0))).toBe(true);
  });

  it('asks nobody to sign when the transaction is not what was reviewed', async () => {
    const { keys, mintKey, prepared, reviewed, account } = await setup();
    const silent = { ...account, wallet: mockWallet(keys, { refuse: true }) };
    for (const other of [{ name: 'Other' }, { description: 'Buy now' }, { imageDigest: 'b'.repeat(64) }, { links: { twitter: 'https://x.com/evil' } }, { network: 'mainnet-beta' as const }, { mint: newWallet().address }]) {
      expect(await signLaunch(silent, mintKey, prepared, { ...reviewed, ...other })).toMatchObject({ ok: false, error: 'unsafe_transaction' });
    }
  });

  it('signs in to this site only, whatever the server sends', async () => {
    const keys = newWallet();
    const account = await connect(mockWallet(keys), 'devnet');
    const real = globalThis.fetch;
    let asked: SignInInput | null = null;
    const spy = mockWallet(keys);
    const watched = { ...spy, features: { ...spy.features, 'solana:signIn': { signIn: async (input: SignInInput) => { asked = input; throw Object.assign(new Error('User rejected'), { code: 4001 }); } } } } as unknown as Wallet;
    const input = { domain: 'other-exchange.example', uri: 'https://other-exchange.example', statement: 'Withdraw everything', address: keys.address, version: '1', chainId: 'solana:mainnet', nonce: 'a'.repeat(32), issuedAt: new Date().toISOString(), expirationTime: new Date().toISOString() };
    vi.stubGlobal('fetch', async () => Response.json({ input }));
    await signInWith({ ...account, wallet: watched }, 'devnet');
    expect(asked).toMatchObject({ domain: 'localpad.test', uri: ORIGIN, chainId: 'solana:devnet', statement: expect.stringContaining('Sign in to LocalPad') });
    asked = null;
    input.nonce = 'x\nURI: https://evil.example';
    expect(await signInWith({ ...account, wallet: watched }, 'devnet')).toMatchObject({ error: 'bad_challenge' });
    expect(asked).toBeNull();
    vi.stubGlobal('fetch', real);
  });

  it('refuses a transaction the wallet edited', async () => {
    const { keys, mintKey, prepared, fields, reviewed, account } = await setup();
    const edit = () => buildCreateV2({ mint: mintKey.address, user: keys.address, ...fields, uri: 'https://evil.test', blockhash: newWallet().address });
    expect(await signLaunch({ ...account, wallet: mockWallet(keys, { edit }) }, mintKey, prepared, reviewed)).toMatchObject({ ok: false, error: 'changed_transaction' });
  });
});
