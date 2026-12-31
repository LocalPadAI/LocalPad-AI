import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { execFile } from 'node:child_process';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { GET as getAgent } from '@/app/api/agents/[network]/[mint]/route';
import { GET as listAgents } from '@/app/api/agents/route';
import { GET as getContent } from '@/app/api/content/[digest]/route';
import { POST as publications } from '@/app/api/publications/route';
import { POST as reports } from '@/app/api/reports/route';
import { LYRA } from '@/fixtures';
import type { Manifest } from '@/lib/manifest';
import type { Db } from '@/server/db';
import { DB_START_MS, FakeNet, ORIGIN, approve, call, canonicalize, manifestDigest, manifestFor, newWallet, openTestDb, sha256Hex, signIn, type TestWallet } from './harness';

let db: Db;
let net: FakeNet;
let creator: TestWallet;
let cookie: string;
beforeAll(async () => { db = await openTestDb(); }, DB_START_MS);
beforeEach(async () => {
  net = new FakeNet();
  vi.stubGlobal('fetch', net.fetch);
  creator = newWallet();
  cookie = await signIn(creator);
});
afterAll(() => db.close());

/** A mint the creator really made on the fake chain. */
async function ownMint(owner = creator) { const mint = newWallet().address; await net.create(mint, owner.address); return mint; }
const send = (body: unknown, as = cookie) => call(publications, { body, cookie: as });
const read = (mint: string) => call(getAgent, { params: { network: 'devnet', mint } });
type Detail = { agent: { revision: number; digest: string; manifest: Manifest }; proof: { digest: string; signature: string; signedMessage: string; creator: string; uri: string }; revisions: { revision: number }[] };

describe('publishing', () => {
  it('stores the first revision with a proof that checks out', async () => {
    const mint = await ownMint();
    const manifest = manifestFor(mint, creator.address);
    const body = await approve(creator, manifest);
    const sent = await send(body);
    expect(sent.status, JSON.stringify(sent.body)).toBe(200);
    const detail = (await read(mint)).body as unknown as Detail;
    expect(sent.body).toEqual(detail);
    expect(detail.agent).toMatchObject({ mint, revision: 1, status: 'active', manifest });
    const digest = await manifestDigest(manifest);
    expect(detail.proof).toEqual({ digest, signature: body.signature, signedMessage: body.signedMessage, creator: creator.address, uri: `${ORIGIN}/api/content/${digest}` });
    expect(await sha256Hex(net.files.get(digest)!)).toBe(digest);
  });

  it('adds a second revision and keeps the first', async () => {
    const mint = await ownMint();
    await send(await approve(creator, manifestFor(mint, creator.address)));
    const second = await send(await approve(creator, manifestFor(mint, creator.address, { revision: 2, role: 'A new job' })));
    expect(second.status).toBe(200);
    expect(((await read(mint)).body as unknown as Detail).revisions.map((r) => r.revision)).toEqual([2, 1]);
  });

  it('needs a session for the same wallet and network', async () => {
    const mint = await ownMint();
    const body = await approve(creator, manifestFor(mint, creator.address));
    expect((await call(publications, { body })).body.error).toBe('signed_out');
    expect((await send(body, await signIn(newWallet()))).body.error).toBe('not_creator');
    expect((await send(body, await signIn(creator, 'mainnet-beta'))).body.error).toBe('not_creator');
  });
});

describe('who may publish', () => {
  it('refuses a wallet that did not create the mint, whatever the manifest says', async () => {
    const mint = await ownMint(newWallet());
    const { status, body } = await send(await approve(creator, manifestFor(mint, creator.address)));
    expect([status, body.error]).toEqual([403, 'not_creator']);
  });

  it('refuses a mint that does not exist or was made through another program', async () => {
    const missing = newWallet().address;
    expect((await send(await approve(creator, manifestFor(missing, creator.address)))).body.error).toBe('creator_unproven');
    const mint = newWallet().address;
    const tx = await net.create(mint, creator.address);
    tx.meta!.innerInstructions = [{ index: 0, instructions: tx.transaction.message.instructions }];
    tx.transaction.message.instructions = [];
    expect((await send(await approve(creator, manifestFor(mint, creator.address)))).body.error).toBe('creator_unproven');
  });

  it('refuses examples, unknown capabilities and unknown models', async () => {
    const mint = await ownMint();
    const good = await approve(creator, manifestFor(mint, creator.address));
    for (const manifest of [LYRA.manifest, { ...good.manifest, capabilities: ['sign_transaction'] }, { ...good.manifest, runtimeProfile: 'huge-v9' }, { ...good.manifest, secret: 'x' }, { ...good.manifest, mint: 'z'.repeat(44) }]) {
      const { status, body } = await send({ ...good, manifest });
      expect([status, body.error]).toEqual([422, 'invalid_manifest']);
    }
  });
});

describe('the approval', () => {
  it('refuses a manifest changed after approval', async () => {
    const mint = await ownMint();
    const body = await approve(creator, manifestFor(mint, creator.address));
    expect((await send({ ...body, manifest: { ...body.manifest, instructions: 'Say something else.' } })).body.error).toBe('approval_mismatch');
  });

  it.each([
    ['site', { origin: 'https://evil.test' }], ['network', { network: 'mainnet-beta' }], ['mint', { mint: newWallet().address }], ['revision', { revision: 2 }], ['digest', { digest: 'a'.repeat(64) }],
  ] as const)('refuses an approval for another %s', async (_label, approval) => {
    const mint = await ownMint();
    expect((await send(await approve(creator, manifestFor(mint, creator.address), { approval }))).body.error).toBe('approval_mismatch');
  });

  it('refuses an expired or far-off approval, a changed signature and another signer', async () => {
    const mint = await ownMint();
    const manifest = manifestFor(mint, creator.address);
    const at = (ms: number) => ({ approval: { expiresAt: new Date(Date.now() + ms).toISOString() } });
    expect((await send(await approve(creator, manifest, at(-1000)))).body.error).toBe('approval_expired');
    expect((await send(await approve(creator, manifest, at(3600_000)))).body.error).toBe('approval_expired');
    const good = await approve(creator, manifest);
    const flipped = good.signature.slice(0, -1) + (good.signature.endsWith('2') ? '3' : '2');
    expect((await send({ ...good, signature: flipped })).body.error).toBe('bad_signature');
    expect((await send(await approve(newWallet(), manifest))).body.error).toBe('bad_signature');
    expect((await read(mint)).status).toBe(404);
  });
});

describe('repeats and races', () => {
  it('answers a repeated request with the first result', async () => {
    const mint = await ownMint();
    const body = await approve(creator, manifestFor(mint, creator.address));
    const [a, b] = await Promise.all([send(body), send(body)]);
    const again = await send(body);
    expect([a.status, b.status, again.status]).toEqual([200, 200, 200]);
    expect(b.body).toEqual(a.body);
    expect(again.body).toEqual(a.body);
    expect((await db.query('select 1 from revisions where mint = $1', [mint])).count).toBe(1);
  });

  it('refuses the same key with another body', async () => {
    const mint = await ownMint();
    const key = randomUUID();
    await send(await approve(creator, manifestFor(mint, creator.address), { key }));
    const { status, body } = await send(await approve(creator, manifestFor(mint, creator.address, { role: 'Other' }), { key }));
    expect([status, body.error]).toEqual([409, 'key_reused']);
  });

  it('lets exactly one of several concurrent publications win', async () => {
    const mint = await ownMint();
    const race = async (revision: number) => {
      const bodies = await Promise.all(['a', 'b', 'c'].map((role) => approve(creator, manifestFor(mint, creator.address, { revision, role }))));
      return (await Promise.all(bodies.map((b) => send(b)))).map((r) => r.body.error ?? r.status).sort();
    };
    expect(await race(1)).toEqual([200, 'stale_revision', 'stale_revision']);
    expect(await race(2)).toEqual([200, 'stale_revision', 'stale_revision']);
    expect((await db.query('select 1 from revisions where mint = $1', [mint])).count).toBe(2);
  });

  it('refuses a stale or skipped revision', async () => {
    const mint = await ownMint();
    await send(await approve(creator, manifestFor(mint, creator.address)));
    expect((await send(await approve(creator, manifestFor(mint, creator.address, { role: 'Late' })))).body.error).toBe('stale_revision');
    expect((await send(await approve(creator, manifestFor(mint, creator.address, { revision: 3 })))).body.error).toBe('stale_revision');
    expect((await send(await approve(creator, manifestFor(mint, creator.address, { revision: 3 }), { expectedRevision: 1 }))).body.error).toBe('bad_revision');
  });

  it('publishes on retry after an interruption, with the same request', async () => {
    const mint = await ownMint();
    const body = await approve(creator, manifestFor(mint, creator.address));
    net.storageDown = true;
    expect((await send(body)).body.error).toBe('storage_unavailable');
    expect((await read(mint)).body.error).toBe('not_registered');
    net.storageDown = false;
    expect((await send(body)).status).toBe(200);
  });
});

describe('the registry', () => {
  it('keeps revisions immutable in the database', async () => {
    const mint = await ownMint();
    await send(await approve(creator, manifestFor(mint, creator.address)));
    await expect(db.query("update revisions set uri = 'x' where mint = $1", [mint])).rejects.toThrow('immutable');
    await expect(db.query('delete from revisions where mint = $1', [mint])).rejects.toThrow('immutable');
    await expect(db.query('truncate revisions cascade')).rejects.toThrow('immutable');
    await expect(db.query(
      `insert into revisions (network, mint, revision, digest, uri, manifest, signature, signed_bytes, creation_signature) values ('devnet', $1, 2, $2, 'x', '{}', 'x', '', 'x')`, [mint, 'a'.repeat(64)])).rejects.toThrow();
  });

  it('keeps two mints with one ticker apart, and finds either by its exact address', async () => {
    const symbol = `T${randomUUID().slice(0, 6)}`;
    const other = newWallet();
    const mints = [await ownMint(), await ownMint(other)] as const;
    await send(await approve(creator, manifestFor(mints[0], creator.address, { symbol, name: 'First' })));
    await send(await approve(other, manifestFor(mints[1], other.address, { symbol, name: 'Second' })), await signIn(other));
    const search = async (q: string) => ((await call(listAgents, { path: `/api/agents?q=${encodeURIComponent(q)}` })).body as unknown as { agents: { mint: string }[] }).agents.map((a) => a.mint);
    expect((await search(`$${symbol.toLowerCase()}`)).sort()).toEqual([...mints].sort());
    expect(await search(mints[1])).toEqual([mints[1]]);
    expect(await search('100%_nothing')).toEqual([]);
    expect(((await read(mints[0])).body as unknown as Detail).agent.manifest.name).toBe('First');
  });

  it('pages without gaps or repeats', async () => {
    const name = `Page ${randomUUID().slice(0, 8)}`;
    for (let i = 0; i < 26; i++) await send(await approve(creator, manifestFor(await ownMint(), creator.address, { name })));
    type Page = { agents: { mint: string }[]; nextCursor: string | null };
    const page = async (cursor = '') => (await call(listAgents, { path: `/api/agents?network=devnet&q=${encodeURIComponent(name)}&cursor=${cursor}` })).body as unknown as Page;
    const first = await page();
    const second = await page(first.nextCursor!);
    expect([first.agents.length, second.agents.length, second.nextCursor]).toEqual([24, 2, null]);
    expect(new Set([...first.agents, ...second.agents].map((a) => a.mint)).size).toBe(26);
  });

  it('withdraws a delisted agent and blocks content', async () => {
    const mint = await ownMint();
    await send(await approve(creator, manifestFor(mint, creator.address)));
    const { proof } = (await read(mint)).body as unknown as Detail;
    const content = () => call(getContent, { params: { digest: proof.digest } });
    await db.query("update agents set status = 'delisted' where mint = $1", [mint]);
    expect((await read(mint))).toMatchObject({ status: 410, body: { error: 'delisted' } });
    expect((await call(listAgents, { path: `/api/agents?q=${mint}` })).body).toMatchObject({ agents: [] });
    expect((await send(await approve(creator, manifestFor(mint, creator.address, { revision: 2 })))).status).toBe(410);
    const served = await content();
    expect(served.status).toBe(200);
    expect(served.headers.get('cache-control')).toContain('immutable');
    expect(served.headers.get('x-content-type-options')).toBe('nosniff');
    await db.query("insert into blocked_content (digest, reason) values ($1, 'test')", [proof.digest]);
    expect((await content()).status).toBe(410);
  });

  it('takes a report about a real agent, and only a few per caller', async () => {
    const mint = await ownMint();
    await send(await approve(creator, manifestFor(mint, creator.address)));
    const headers = { 'x-forwarded-for': '198.51.100.7' };
    const report = { network: 'devnet', mint, revision: 1, reason: 'scam', detail: 'It asks for a seed phrase.' };
    expect((await call(reports, { body: report, headers })).status).toBe(201);
    expect((await call(reports, { body: { ...report, mint: newWallet().address }, headers })).status).toBe(404);
    expect((await call(reports, { body: { ...report, reason: 'boring' }, headers })).status).toBe(400);
    for (let i = 0; i < 2; i++) await call(reports, { body: report, headers });
    expect((await call(reports, { body: report, headers })).status).toBe(429);
    expect((await db.query('select 1 from reports where mint = $1', [mint])).count).toBe(3);
  });
});

describe('scripts/verify-publication.mjs', () => {
  it('verifies a real answer and rejects a tampered one', async () => {
    const mint = await ownMint();
    await send(await approve(creator, manifestFor(mint, creator.address)));
    const detail = (await read(mint)).body as unknown as Detail;
    let answer = detail;
    const server = createServer((req, res) => {
      if (req.url!.startsWith('/api/agents/')) res.end(JSON.stringify({ ...answer, proof: { ...answer.proof, uri: `/api/content/${answer.proof.digest}` } }));
      else res.end(canonicalize(answer.agent.manifest));
    }).listen(0, '127.0.0.1');
    await new Promise((r) => server.once('listening', r));
    const run = (...extra: string[]) => new Promise<{ code: number; out: string }>((resolve) => {
      execFile(process.execPath, ['scripts/verify-publication.mjs', `http://127.0.0.1:${(server.address() as AddressInfo).port}`, 'devnet', mint, ...extra], (error, out) => resolve({ code: Number(error?.code ?? 0), out }));
    });
    expect(await run('--signed-origin', ORIGIN)).toMatchObject({ code: 0, out: expect.stringContaining('Verified') });
    expect(await run()).toMatchObject({ code: 1, out: expect.stringContaining('FAIL  The signed text') });
    const manifest = { ...detail.agent.manifest, role: 'Changed' };
    answer = { ...detail, agent: { ...detail.agent, manifest }, proof: { ...detail.proof, digest: await manifestDigest(manifest) } };
    expect((await run('--signed-origin', ORIGIN)).code).toBe(1);
    server.close();
  });
});
