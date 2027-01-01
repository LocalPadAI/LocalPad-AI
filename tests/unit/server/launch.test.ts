import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { POST as assets } from '@/app/api/assets/route';
import { GET as getContent } from '@/app/api/content/[digest]/route';
import { POST as confirm } from '@/app/api/launch/confirm/route';
import { POST as prepare } from '@/app/api/launch/prepare/route';
import { POST as publications } from '@/app/api/publications/route';
import { fromBase64 } from '@/lib/pump/bytes';
import { inspectCreateV2 } from '@/lib/pump/inspect';
import { parseTransaction } from '@/lib/pump/transaction';
import type { LaunchStatus, PreparedLaunch } from '@/lib/pump/types';
import type { Db } from '@/server/db';
import { DB_START_MS, FakeNet, ORIGIN, approve, call, finalized, manifestFor, newWallet, openTestDb, signIn, type TestWallet } from './harness';

let db: Db;
let net: FakeNet;
let user: TestWallet;
let cookie: string;
let imageDigest: string;
let png: Uint8Array;
beforeAll(async () => {
  db = await openTestDb();
  png = await sharp({ create: { width: 1200, height: 800, channels: 3, background: '#fae9ce' } }).withExif({ IFD0: { Copyright: 'SECRET-LOCATION' } }).png().toBuffer();
}, DB_START_MS);
beforeEach(async () => {
  net = new FakeNet();
  vi.stubGlobal('fetch', net.fetch);
  user = newWallet();
  cookie = await signIn(user);
  imageDigest = ((await call(assets, { body: png, cookie })).body as unknown as { digest: string }).digest;
});
afterAll(() => db.close());

const request = (mint = newWallet().address, changes: object = {}) => ({
  idempotencyKey: randomUUID(), network: 'devnet', mint, name: 'Lyra', symbol: 'LYRA', after: null, description: 'A patient guide.', imageDigest, links: { twitter: 'https://x.com/lyra' }, ...changes,
});
const post = (body: unknown, as = cookie) => call(prepare, { body, cookie: as });
const prepared = async (body: unknown) => { const r = await post(body); expect(r.status, JSON.stringify(r.body)).toBe(200); return r.body as unknown as PreparedLaunch; };
const check = async (mint: string, signature?: string) => (await call(confirm, { body: { network: 'devnet', mint, ...(signature && { signature }) }, cookie })).body as unknown as LaunchStatus & { error?: string };
/** Pretends somebody signed and sent the prepared transaction and it was finalized. */
const land = (p: PreparedLaunch) => { const tx = finalized(fromBase64(p.transaction)!); net.creations.set(p.mint, tx); return tx.transaction.signatures[0]!; };

describe('images', () => {
  it('redraws an upload as a small WebP without its metadata', async () => {
    const { status, body } = await call(assets, { body: png, cookie });
    expect(status).toBe(201);
    expect(body).toMatchObject({ width: 512, height: 341, uri: `/api/content/${imageDigest}` });
    const file = Buffer.from(net.files.get(imageDigest)!);
    expect(file.includes('SECRET-LOCATION')).toBe(false);
    expect((await sharp(file).metadata()).exif).toBeUndefined();
    expect((await call(getContent, { params: { digest: imageDigest } })).headers.get('content-type')).toBe('image/webp');
  });

  it('refuses SVG, broken files, huge files and huge dimensions', async () => {
    const send = async (body: Uint8Array) => (await call(assets, { body, cookie })).status;
    expect(await send(new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"/>'))).toBe(415);
    expect(await send(png.slice(0, 200))).toBe(422);
    expect(await send(new Uint8Array(4 * 1024 * 1024 + 1))).toBe(413);
    expect(await send(await sharp({ create: { width: 6000, height: 5000, channels: 3, background: '#000' } }).png().toBuffer())).toBe(422);
    expect((await call(assets, { body: png })).body.error).toBe('signed_out');
  });
});

describe('preparing a launch', () => {
  it('returns an unsigned transaction that passes the independent check', async () => {
    const body = request();
    const p = await prepared(body);
    const wire = fromBase64(p.transaction)!;
    expect(parseTransaction(wire).signatures.every((s) => s.every((b) => b === 0))).toBe(true);
    expect(await inspectCreateV2(wire, { mint: p.mint, user: user.address, creator: user.address, name: 'Lyra', symbol: body.symbol, uri: p.metadataUri })).toMatchObject({ ok: true, problems: [] });
    expect(net.methods).not.toContain('sendTransaction');
  });

  it('puts the agent link in the token metadata', async () => {
    const p = await prepared(request());
    const metadata = JSON.parse(new TextDecoder().decode(net.files.get(p.metadataUri.split('/').at(-1)!)));
    expect(metadata).toMatchObject({ name: 'Lyra', website: `${ORIGIN}/agent/${p.mint}?network=devnet`, image: `${ORIGIN}/api/content/${imageDigest}`, twitter: 'https://x.com/lyra' });
    expect(p.website).toBe(metadata.website);
  });

  it('itemizes costs that add up to what the simulation took', async () => {
    const { costs } = await prepared(request());
    expect(costs.items.map((i) => [i.kind, i.lamports])).toEqual([['network_fee', 10_000], ['account_deposit', 1_429_125], ['account_deposit', 860_050]]);
    expect(costs).toMatchObject({ totalLamports: 2_299_175, balanceLamports: 50_000_000, slot: 7 });
  });

  it('refuses when the simulation fails or Pump is missing', async () => {
    net.simulationError = { InstructionError: [0, { Custom: 6046 }] };
    expect((await post(request())).body).toMatchObject({ error: 'simulation_failed', message: expect.stringContaining('paused') });
    net.simulationError = 'InvalidAccountForFee';
    expect((await post(request())).body).toMatchObject({ message: expect.stringContaining('enough SOL') });
    net.pumpDeployed = false;
    expect((await post(request())).body.error).toBe('pump_missing');
  });

  it('counts name and symbol limits in bytes', async () => {
    const mint = newWallet().address;
    expect((await post(request(mint, { name: 'é'.repeat(17) }))).body.error).toBe('too_long');
  });

  it('refuses another network, a name like ours, an unknown image and an unsafe link', async () => {
    const mint = newWallet().address;
    expect((await post(request(mint, { network: 'mainnet-beta' }))).body.error).toBe('wrong_network');
    for (const name of ['LocalPad Support', 'ＬocalＰad', 'Local-Pad', 'ly​ra']) expect((await post(request(mint, { name }))).body.error).toBe('invalid_token');
    expect((await post(request(mint, { imageDigest: 'a'.repeat(64) }))).body.error).toBe('unknown_image');
    expect((await post(request(mint, { links: { twitter: 'javascript:alert(1)' } }))).status).toBe(400);
  });

  it('offers the same transaction again while it is valid, then a fresh one for the same mint', async () => {
    const body = request();
    const first = await prepared(body);
    expect(await prepared(body)).toEqual(first);
    net.blockHeight += 200;
    const second = await prepared(body);
    expect(second.mint).toBe(first.mint);
    expect(second.transaction).not.toBe(first.transaction);
  });

  it('reserves a mint for one launch', async () => {
    const body = request();
    await prepared(body);
    expect((await post({ ...body, idempotencyKey: randomUUID() })).body.error).toBe('mint_reserved');
    expect((await post({ ...body, description: 'Other' })).body.error).toBe('key_reused');
  });
});

describe('confirming a launch', () => {
  it('moves from pending to confirmed only when the chain is final, and stays there', async () => {
    const p = await prepared(request());
    expect(await check(p.mint)).toMatchObject({ state: 'pending', signature: null });
    const signature = land(p);
    const done = { state: 'confirmed', mint: p.mint, signature, published: false };
    expect(await check(p.mint, signature)).toEqual(done);
    expect(await check(p.mint)).toEqual(done);
  });

  it('says when a launch can no longer land, so preparing again is safe', async () => {
    const p = await prepared(request());
    net.blockHeight = p.lastValidBlockHeight;
    expect((await check(p.mint)).state).toBe('pending');
    net.blockHeight += 1;
    expect((await check(p.mint)).state).toBe('expired');
  });

  it('does not accept a claimed signature or a mint made differently', async () => {
    const p = await prepared(request());
    const other = await net.create(newWallet().address, user.address);
    expect((await check(p.mint, other.transaction.signatures[0])).state).toBe('pending');
    await net.create(p.mint, user.address, { name: 'Not Lyra' });
    expect((await check(p.mint)).state).toBe('mismatch');
    const q = await prepared(request());
    await net.create(q.mint, newWallet().address, { symbol: q.symbol, uri: q.metadataUri });
    expect((await check(q.mint)).state).toBe('mismatch');
  });

  it('knows only launches prepared by the same wallet', async () => {
    const p = await prepared(request());
    expect((await call(confirm, { body: { network: 'devnet', mint: p.mint }, cookie: await signIn(newWallet()) })).body.error).toBe('unknown_launch');
  });

  it('recovers when the token exists but publishing failed, without creating it twice', async () => {
    const body = request();
    const p = await prepared(body);
    land(p);
    const publication = await approve(user, manifestFor(body.mint, user.address));
    net.storageDown = true;
    expect((await call(publications, { body: publication, cookie })).body.error).toBe('storage_unavailable');
    expect(await check(p.mint)).toMatchObject({ state: 'confirmed', published: false });
    expect((await post(body)).body.error).toBe('mint_exists');
    net.storageDown = false;
    expect((await call(publications, { body: publication, cookie })).status).toBe(200);
    expect(await check(p.mint)).toMatchObject({ state: 'confirmed', published: true });
    expect((await db.query('select 1 from launches where mint = $1', [p.mint])).count).toBe(1);
  });
});
