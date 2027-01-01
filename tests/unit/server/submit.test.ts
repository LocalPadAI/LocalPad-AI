import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { POST as assets } from '@/app/api/assets/route';
import { POST as confirm } from '@/app/api/launch/confirm/route';
import { GET as open } from '@/app/api/launch/open/route';
import { POST as prepare } from '@/app/api/launch/prepare/route';
import { POST as submit } from '@/app/api/launch/submit/route';
import { POST as publications } from '@/app/api/publications/route';
import { concat, fromBase64, toBase64 } from '@/lib/pump/bytes';
import { readBudget } from '@/lib/pump/budget';
import { attachSignature, parseTransaction } from '@/lib/pump/transaction';
import type { PreparedLaunch } from '@/lib/pump/types';
import { getConfig, publicConfig } from '@/server/config';
import type { Db } from '@/server/db';
import { DB_START_MS, FakeNet, approve, call, manifestFor, newWallet, openTestDb, signIn, type TestWallet } from './harness';

let db: Db;
let net: FakeNet;
let user: TestWallet;
let cookie: string;
let imageDigest: string;
let png: Uint8Array;
beforeAll(async () => {
  db = await openTestDb();
  png = await sharp({ create: { width: 64, height: 64, channels: 3, background: '#fff' } }).png().toBuffer();
}, DB_START_MS);
beforeEach(async () => {
  net = new FakeNet();
  vi.stubGlobal('fetch', net.fetch);
  user = newWallet();
  cookie = await signIn(user);
  imageDigest = ((await call(assets, { body: png, cookie })).body as unknown as { digest: string }).digest;
});
afterEach(() => vi.unstubAllEnvs());
afterAll(() => db.close());

type Launch = { key: TestWallet; body: ReturnType<typeof body>; prepared: PreparedLaunch };
const body = (mint: string, after: string | null = null) => ({ idempotencyKey: randomUUID(), network: 'devnet', mint, name: 'Lyra', symbol: 'LYRA', after, description: '', imageDigest, links: {} });
async function start(key = newWallet(), input = body(key.address)): Promise<Launch> {
  const r = await call(prepare, { body: input, cookie });
  expect(r.status, JSON.stringify(r.body)).toBe(200);
  return { key, body: input, prepared: r.body as unknown as PreparedLaunch };
}
function sign({ key, prepared }: Launch, wallet = user, mint = key): string {
  let wire = fromBase64(prepared.transaction)!;
  const { message } = parseTransaction(wire);
  wire = attachSignature(wire, prepared.creator, wallet.sign(message));
  return toBase64(attachSignature(wire, prepared.mint, mint.sign(message)));
}
const send = (l: Launch, transaction = sign(l), as = cookie) => call(submit, { body: { network: 'devnet', mint: l.prepared.mint, transaction }, cookie: as });
const check = async (l: Launch) => (await call(confirm, { body: { network: 'devnet', mint: l.prepared.mint }, cookie })).body as unknown as { state: string; signature: string | null };
const state = async (l: Launch) => (await db.query<{ state: string }>('select state from launches where mint = $1', [l.prepared.mint])).rows[0]!.state;
const pending = async () => ((await call(open, { cookie })).body as unknown as { launch: { mint: string; state: string } | null }).launch;

describe('sending a launch', () => {
  it('sends what was reviewed once, confirms it on chain, and the agent can be published', async () => {
    const l = await start();
    const sent = await send(l);
    expect(sent.status, JSON.stringify(sent.body)).toBe(200);
    expect(sent.body).toMatchObject({ mint: l.prepared.mint, accepted: true });
    expect(net.sent).toHaveLength(1);
    expect(await pending()).toMatchObject({ mint: l.prepared.mint, state: 'sent' });
    expect(await check(l)).toMatchObject({ state: 'confirmed', signature: (sent.body as unknown as { signature: string }).signature });
    expect(await pending()).toMatchObject({ state: 'confirmed' });
    expect((await call(publications, { body: await approve(user, manifestFor(l.body.mint, user.address)), cookie })).status).toBe(200);
    expect(await pending()).toBeNull();
    // A late repeat is answered from the record and not sent again.
    expect((await send(l)).status).toBe(200);
    expect(net.sent).toHaveLength(1);
  });

  it('asks for a measured amount of work at a bounded price', async () => {
    const t = parseTransaction(fromBase64((await start()).prepared.transaction)!);
    expect(readBudget(t.instructions.slice(0, -1))).toEqual({ units: 151_000, price: 400n });
  });

  it('refuses anything but the prepared message with both right signatures', async () => {
    const l = await start();
    const other = await start();
    const unsigned = l.prepared.transaction;
    for (const bad of [unsigned, sign(l, newWallet()), sign(l, user, newWallet())]) expect((await send(l, bad)).body.error).toBe('bad_signature');
    for (const bad of [sign(other), 'AAAA', '!', toBase64(concat(fromBase64(sign(l))!, Uint8Array.of(0)))]) expect((await send(l, bad)).body.error).toBe('outdated');
    expect(net.sent).toHaveLength(0);
    expect(await state(l)).toBe('prepared');
  });

  it('knows only the wallet that prepared it, and needs a sign-in', async () => {
    const l = await start();
    expect((await send(l, sign(l), await signIn(newWallet()))).body.error).toBe('unknown_launch');
    expect((await send(l, sign(l), '')).body.error).toBe('signed_out');
    expect(net.sent).toHaveLength(0);
  });

  it('is off unless its own flag is on, and off on mainnet unless mainnet is named', async () => {
    const l = await start();
    vi.stubEnv('LOCALPAD_BROADCAST_ENABLED', 'false');
    expect((await send(l)).body.error).toBe('disabled');
    vi.stubEnv('LOCALPAD_BROADCAST_ENABLED', 'true');
    const mainnet = { network: 'mainnet-beta', mint: l.prepared.mint, transaction: sign(l) };
    expect((await call(submit, { body: mainnet, cookie })).body.error).toBe('disabled');
    expect(publicConfig().broadcast).toEqual({ devnet: true, 'mainnet-beta': false });
    expect(getConfig({ LOCALPAD_BROADCAST_NETWORKS: 'devnet, mainnet-beta' }).broadcastNetworks).toHaveLength(2);
    expect(getConfig({ LOCALPAD_BROADCAST_NETWORKS: 'mainnet' }).broadcastNetworks).toEqual([]);
    expect(net.sent).toHaveLength(0);
  });

  it('does not send after the deadline, or a version that was prepared again', async () => {
    const l = await start();
    net.blockHeight = l.prepared.lastValidBlockHeight + 1;
    expect((await send(l)).body.error).toBe('launch_expired');
    const again = await start(l.key, l.body);
    expect(again.prepared.transaction).not.toBe(l.prepared.transaction);
    expect((await send(l)).body.error).toBe('outdated');
    expect((await send(again)).status).toBe(200);
  });
});

describe('a launch that does not arrive', () => {
  it('blocks every other launch until it can no longer land', async () => {
    const waiting = await start();
    const ready = await start();
    net.fate = 'drop';
    await send(waiting);
    const fresh = body(newWallet().address);
    expect((await call(prepare, { body: fresh, cookie })).body.error).toBe('launch_on_its_way');
    expect((await call(prepare, { body: waiting.body, cookie })).body.error).toBe('launch_on_its_way');
    expect((await send(ready)).body.error).toBe('launch_unseen'); // prepared before, so the database decides
    expect(net.sent).toHaveLength(3); // the first send and a retry by each of the two checks above
    expect(new Set(net.sent).size).toBe(1);

    net.blockHeight = waiting.prepared.lastValidBlockHeight + 1;
    expect((await call(prepare, { body: fresh, cookie })).status).toBe(200);
    expect(await state(waiting)).toBe('expired');
    expect(await pending()).toBeNull();
  });

  it('is sent again while it is still valid, and found when it lands late', async () => {
    const l = await start();
    net.fate = 'drop';
    await send(l);
    expect((await check(l)).state).toBe('pending');
    net.fate = 'land';
    expect((await check(l)).state).toBe('pending');
    expect((await check(l)).state).toBe('confirmed');
  });

  it('is found even when it landed and nobody asked until after the deadline', async () => {
    const l = await start();
    await send(l);
    net.blockHeight = l.prepared.lastValidBlockHeight + 500;
    expect((await call(prepare, { body: l.body, cookie })).body.error).toBe('mint_exists');
    expect((await check(l)).state).toBe('confirmed');
  });

  it('records a refusal before believing it', async () => {
    const l = await start();
    net.fate = 'refuse';
    expect((await send(l)).body).toMatchObject({ accepted: false });
    expect((await check(l)).state).toBe('pending');
    net.blockHeight = l.prepared.lastValidBlockHeight + 1;
    expect((await check(l)).state).toBe('expired');
  });

  it('says so when it ran and failed, and the same mint can be tried again', async () => {
    const l = await start();
    net.fate = 'fail';
    await send(l);
    expect((await check(l)).state).toBe('failed');
    net.fate = 'land';
    net.blockHeight += 200;
    const again = await start(l.key, l.body);
    expect((await send(again)).status).toBe(200);
    expect((await check(again)).state).toBe('confirmed');
  });

  it('never calls a launch expired on the word of a node that is behind', async () => {
    const l = await start();
    net.fate = 'drop';
    await send(l);
    net.blockHeight = l.prepared.lastValidBlockHeight + 1;
    const answer = net.rpc.bind(net);
    net.rpc = async (method, params) => {
      if (method === 'getAccountInfo') expect(params[1]).toMatchObject({ minContextSlot: net.blockHeight + 10, commitment: 'finalized' });
      return answer(method, params);
    };
    expect((await check(l)).state).toBe('expired');
  });

  it('lets only one of two launches through when both are sent at once', async () => {
    const [a, b] = [await start(), await start()];
    net.fate = 'drop';
    const answers = await Promise.all([send(a), send(b)]);
    expect(answers.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(new Set(net.sent).size).toBe(1);
  });
});

describe('never two tokens by mistake', () => {
  const latest = async () => ((await call(open, { cookie })).body as unknown as { latest: string | null }).latest;

  it('a launch tested in another tab before the first one was sent can never follow it', async () => {
    const [a, b] = [await start(), await start()];
    await send(a);
    expect((await check(a)).state).toBe('confirmed');
    expect((await send(b)).body.error).toBe('launch_unseen');
    await call(publications, { body: await approve(user, manifestFor(a.body.mint, user.address)), cookie });
    expect((await send(b)).body.error).toBe('launch_unseen');
    expect(new Set(net.sent).size).toBe(1);
  });

  it('a test run is refused when a token appeared since the page looked', async () => {
    const a = await start();
    expect(await latest()).toBeNull();
    await send(a);
    const late = body(newWallet().address);
    expect((await call(prepare, { body: late, cookie })).body.error).toBe('launch_unseen'); // settles the first one on the way
    expect(await state(a)).toBe('confirmed');
    expect((await call(prepare, { body: late, cookie })).body.error).toBe('launch_unseen');
  });

  it('someone who has seen the first token can launch a second one, once', async () => {
    const a = await start();
    await send(a);
    await check(a);
    expect(await latest()).toBe(a.prepared.mint);
    const key = newWallet();
    const b = await start(key, body(key.address, await latest()));
    const other = newWallet();
    const c = await start(other, body(other.address, a.prepared.mint));
    expect((await send(b)).status).toBe(200);
    expect((await check(b)).state).toBe('confirmed');
    expect((await send(c)).body.error).toBe('launch_unseen');
    expect(await latest()).toBe(b.prepared.mint);
  });

  it('a token that exists but can’t be read stays pending, so nobody is told to start again', async () => {
    const a = await start();
    await send(a);
    const answer = net.rpc.bind(net);
    net.rpc = async (method, params) => {
      if (method === 'getTransaction') return null;
      if (method === 'getSignaturesForAddress') return Array.from({ length: 1000 }, (_, i) => ({ signature: `${i}`, err: null }));
      return answer(method, params);
    };
    expect((await check(a)).state).toBe('pending');
    expect(await state(a)).toBe('sent');
    net.rpc = answer;
    expect((await check(a)).state).toBe('confirmed');
  });

  it('still shows what was paid for when launching is switched off', async () => {
    const a = await start();
    await send(a);
    vi.stubEnv('LOCALPAD_LAUNCH_ENABLED', 'false');
    expect(await pending()).toMatchObject({ mint: a.prepared.mint });
    expect((await check(a)).state).toBe('confirmed');
  });

  it('a failed launch stays failed, so nobody reads that nothing was paid', async () => {
    const a = await start();
    net.fate = 'fail';
    await send(a);
    expect((await check(a)).state).toBe('failed');
    net.blockHeight += 500;
    expect((await check(a)).state).toBe('failed');
  });

  it('a token that a wallet sent by itself doesn’t block the next launch', async () => {
    const a = await start();
    await net.rpc('sendTransaction', [sign(a)]);
    expect((await check(a)).state).toBe('confirmed');
    const key = newWallet();
    const b = await start(key, body(key.address, await latest()));
    expect((await send(b)).status).toBe(200);
  });

  it('junk uploads don’t use up the limit that everybody shares', async () => {
    const hits = async () => (await db.query<{ hits: number }>("select hits from rate_limits where key = 'asset-all:everyone'")).rows[0]!.hits;
    const before = await hits();
    expect((await call(assets, { body: new Uint8Array([1]), cookie })).status).toBe(415);
    expect((await call(assets, { body: png, cookie })).status).toBe(201);
    expect(await hits()).toBe(before);
  });

  it('deletes images nobody launched with, and keeps the others', async () => {
    vi.stubEnv('LOCALPAD_STORAGE', 'database');
    const upload = async (background: string) => ((await call(assets, { body: new Uint8Array(await sharp({ create: { width: 9, height: 9, channels: 3, background } }).png().toBuffer()), cookie })).body as unknown as { digest: string }).digest;
    const [used, unused] = [await upload('#123456'), await upload('#654321')];
    const key = newWallet();
    await send(await start(key, { ...body(key.address), imageDigest: used }));
    await db.query("update assets set created_at = now() - interval '2 days' where owner = $1", [user.address]);
    await upload('#abcdef');
    const left = (await db.query<{ digest: string }>('select digest from content where digest = any($1)', [[used, unused]])).rows.map((r) => r.digest);
    expect(left).toEqual([used]);
  });
});

describe('files in the database', () => {
  it('keeps them and serves the same bytes', async () => {
    vi.stubEnv('LOCALPAD_STORAGE', 'database');
    const { putContent, getContent } = await import('@/server/storage');
    const bytes = new TextEncoder().encode(`{"n":"${randomUUID()}"}`);
    const digest = await putContent(bytes);
    expect(await putContent(bytes)).toBe(digest);
    expect(Buffer.from((await getContent(digest))!)).toEqual(Buffer.from(bytes));
    expect(net.files.has(digest)).toBe(false);
    await expect(db.query('insert into content (digest, bytes) values ($1, $2)', ['a'.repeat(64), Buffer.from('x')])).rejects.toThrow();
  });
});
