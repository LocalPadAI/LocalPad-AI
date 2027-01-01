import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { GET as listAgents } from '@/app/api/agents/route';
import { POST as assets } from '@/app/api/assets/route';
import { POST as verify } from '@/app/api/auth/verify/route';
import { POST as confirm } from '@/app/api/launch/confirm/route';
import { POST as prepare } from '@/app/api/launch/prepare/route';
import { POST as publications } from '@/app/api/publications/route';
import { POST as reports } from '@/app/api/reports/route';
import { createDraft, newNote, toPublishable, validateDraft } from '@/lib/draft';
import { normalizeText } from '@/lib/manifest';
import { mayhemState, metaplexMetadata } from '@/lib/pump/create-v2';
import type { Db } from '@/server/db';
import { callerKey } from '@/server/http';
import { getConfig } from '@/server/config';
import { DB_START_MS, FakeNet, answerChallenge, approve, call, getChallenge, manifestFor, newWallet, openTestDb, signIn, type TestWallet } from '../server/harness';

let db: Db; let net: FakeNet; let user: TestWallet; let cookie: string;
beforeAll(async () => { db = await openTestDb(); }, DB_START_MS);
beforeEach(async () => { net = new FakeNet(); vi.stubGlobal('fetch', net.fetch); user = newWallet(); cookie = await signIn(user); });
afterAll(() => db.close());
const ownMint = async () => { const mint = newWallet().address; await net.create(mint, user.address); return mint; };

describe('text', () => {
  it('a duplicated note with an emoji at the cut can be published', async () => {
    const mint = await ownMint();
    const d = createDraft('lyra', { mint, network: 'devnet' });
    const note = { id: 'a', title: `${'a'.repeat(84)}🎉`, body: 'Body.' };
    d.manifest.knowledge = [note, newNote(note)];
    expect(validateDraft(d)).toEqual([]); // Studio sees nothing wrong
    const next = toPublishable(d, 'devnet', mint, user.address, 1);
    expect(next.ok).toBe(true);
    if (!next.ok) return;
    const sent = await call(publications, { body: await approve(user, next.manifest), cookie });
    expect(sent.status, JSON.stringify(sent.body)).toBe(200);
  });
  it('normalizing twice changes nothing', () => {
    const typed = 'Cafe\u200b\u0301';
    expect(normalizeText(normalizeText(typed))).toBe(normalizeText(typed));
  });
  it('Studio and the publish check agree on that text', () => {
    const d = createDraft('lyra', { mint: newWallet().address });
    d.manifest.name = 'Cafe\u200b\u0301';
    expect(validateDraft(d)).toEqual([]);
    const r = toPublishable(d, 'devnet', newWallet().address, user.address, 1);
    expect(r.ok ? [] : r.errors).toEqual([]);
  });
  it.each([['\u061c', 'arabic letter mark'], ['\u0085', 'C1 next line'], ['\u009b', 'C1 CSI']])('%j is removed', (c) => { expect(normalizeText(`a${c}b`)).toBe('ab'); });
});

describe('null characters', () => {
  it('report detail', async () => {
    const mint = await ownMint();
    await call(publications, { body: await approve(user, manifestFor(mint, user.address)), cookie });
    expect((await call(reports, { body: { network: 'devnet', mint, revision: 1, reason: 'scam', detail: 'a\u0000b' } })).status).not.toBe(500);
  });
  it('search', async () => { expect((await call(listAgents, { path: '/api/agents?q=%00' })).status).toBe(200); });
  it('nonce', async () => {
    const w = newWallet(); const a = answerChallenge(w, await getChallenge(w));
    expect((await call(verify, { body: { ...a, nonce: 'x\u0000' } })).status).toBeLessThan(500);
  });
  it('short signature', async () => {
    const w = newWallet(); const a = answerChallenge(w, await getChallenge(w));
    expect((await call(verify, { body: { ...a, signature: 'AAAA' } })).status).toBe(401);
  });
});

describe('limits', () => {
  it('one address cannot upload without end by making wallets', async () => {
    const headers = { 'x-forwarded-for': '198.51.100.9' };
    let ok = 0;
    for (let w = 0; w < 4; w++) {
      const wallet = newWallet(); const c = await signIn(wallet);
      for (let i = 0; i < 20; i++) {
        const png = await sharp({ create: { width: 8, height: 8, channels: 3, background: { r: w * 20, g: i * 10, b: 9 } } }).png().toBuffer();
        if ((await call(assets, { body: new Uint8Array(png), cookie: c, headers })).status === 201) ok++;
      }
    }
    expect(ok).toBeLessThan(80);
  });
  it('the agent list has a limit', async () => {
    const headers = { 'x-forwarded-for': '198.51.100.10' };
    const s = new Set<number>();
    for (let i = 0; i < 400; i++) s.add((await call(listAgents, { path: `/api/agents?q=a${i}`, headers })).status);
    expect([...s]).toContain(429);
  });
  it('one IPv6 network is one caller', () => {
    const k = (ip: string) => callerKey(new Request('https://x.test', { headers: { 'x-forwarded-for': ip } }));
    expect(k('2001:db8:1:2::1')).toBe(k('2001:db8:1:2:ffff::9'));
  });
  it('without a session secret the caller code cannot be recomputed by anyone', async () => {
    const { createHmac } = await import('node:crypto');
    const old = process.env.SESSION_SECRET; vi.stubEnv('NODE_ENV', 'production'); delete process.env.SESSION_SECRET;
    const key = callerKey(new Request('https://x.test', { headers: { 'x-forwarded-for': '203.0.113.5' } }));
    process.env.SESSION_SECRET = old; vi.unstubAllEnvs();
    expect(key).not.toBe(createHmac('sha256', 'localpad').update('caller:203.0.113.5').digest('base64url').slice(0, 22));
  });
});

describe('creator search', () => {
  it('somebody else’s transactions cannot stop the creator from publishing', async () => {
    const mint = await ownMint();
    const real = net.creations.get(mint)!.transaction.signatures[0]!;
    const watched = new Set([mint, await mayhemState(mint), await metaplexMetadata(mint)]);
    // 10,000 cheap transfers that name the three addresses as read-only accounts.
    const history = [...Array.from({ length: 10_000 }, (_, i) => ({ signature: `spam${i}`, err: null })), { signature: real, err: null }];
    const rpc = net.rpc.bind(net);
    net.rpc = async (method, params) => {
      if (method !== 'getSignaturesForAddress' || !watched.has(params[0] as string)) return rpc(method, params);
      const { limit, before } = params[1] as { limit: number; before?: string };
      const from = before ? history.findIndex((h) => h.signature === before) + 1 : 0;
      return history.slice(from, from + limit);
    };
    const body = await approve(user, manifestFor(mint, user.address));
    expect((await call(publications, { body, cookie })).body).toMatchObject({ error: 'creator_unproven', message: expect.stringContaining('too much history') });
    const sent = await call(publications, { body: { ...body, creationSignature: real }, cookie });
    expect(sent.status, JSON.stringify(sent.body)).toBe(200);
  });
});

describe('launch', () => {
  const upload = async () => ((await call(assets, { body: new Uint8Array(await sharp({ create: { width: 8, height: 8, channels: 3, background: '#fae9ce' } }).png().toBuffer()), cookie })).body as unknown as { digest: string }).digest;
  it('two overlapping prepares never shorten the deadline', async () => {
    const mint = newWallet().address;
    const body = { idempotencyKey: randomUUID(), network: 'devnet', mint, name: 'Lyra', symbol: 'LYRA', after: null, description: '', imageDigest: await upload(), links: {} };
    const rpc = net.rpc.bind(net);
    let n = 0; let release!: () => void; const gate = new Promise<void>((r) => { release = r; });
    net.rpc = async (method, params) => {
      if (method === 'getLatestBlockhash') net.blockHeight += 25; // blocks pass
      const out = await rpc(method, params);
      if (method === 'simulateTransaction' && n++ === 0) await gate; // the first one is slow
      return out;
    };
    const slow = call(prepare, { body, cookie });
    await new Promise((r) => setTimeout(r, 300));
    const fast = (await call(prepare, { body, cookie })).body as unknown as { lastValidBlockHeight: number };
    release(); await slow;
    net.blockHeight = fast.lastValidBlockHeight; // the second transaction can still land
    expect(((await call(confirm, { body: { network: 'devnet', mint }, cookie })).body as unknown as { state: string }).state).toBe('pending');
  });
});

describe('config', () => {
  it('an empty LOCALPAD_ORIGIN falls back to the Vercel domain, as .env.example says', () => {
    expect(getConfig({ NODE_ENV: 'production', LOCALPAD_ORIGIN: '', VERCEL_PROJECT_PRODUCTION_URL: 'localpad.example' }).origin).toBe('https://localpad.example');
  });
});
