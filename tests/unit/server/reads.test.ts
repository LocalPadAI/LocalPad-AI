import { readFileSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { GET as agent } from '@/app/api/agents/[network]/[mint]/route';
import { GET as agents } from '@/app/api/agents/route';
import { POST as assets } from '@/app/api/assets/route';
import { POST as challenge } from '@/app/api/auth/challenge/route';
import { GET as session } from '@/app/api/auth/session/route';
import { POST as verify } from '@/app/api/auth/verify/route';
import { GET as config } from '@/app/api/config/route';
import { GET as content } from '@/app/api/content/[digest]/route';
import { GET as example } from '@/app/api/examples/[id]/route';
import { POST as confirm } from '@/app/api/launch/confirm/route';
import { POST as prepare } from '@/app/api/launch/prepare/route';
import { GET as creator } from '@/app/api/mint/[network]/[mint]/creator/route';
import { GET as mint } from '@/app/api/mint/[network]/[mint]/route';
import { POST as publications } from '@/app/api/publications/route';
import { POST as reports } from '@/app/api/reports/route';
import { getConfig, publicConfig } from '@/server/config';
import { getContent, putContent } from '@/server/storage';
import { call } from './harness';

const MINT = '9hHkb8oGLbcwWdXAGEAA2tEpkHQxQGWeCiXWe9LFpump';
const USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

describe('with nothing configured', () => {
  it.each(['test', 'production'])('every read answers cleanly (%s)', async (mode) => {
    vi.stubEnv('NODE_ENV', mode);
    const params = { network: 'devnet', mint: MINT };
    expect((await call(config)).body).toEqual({ publish: false, launch: false, broadcast: { devnet: false, 'mainnet-beta': false }, registry: false, rpc: { devnet: false, 'mainnet-beta': false } });
    expect((await call(agents)).body).toEqual({ configured: false, agents: [], nextCursor: null });
    expect(await call(agent, { params })).toMatchObject({ status: 404, body: { error: 'not_registered' } });
    expect(await call(agent, { params: { ...params, mint: 'nope' } })).toMatchObject({ status: 400, body: { error: 'bad_address' } });
    expect(await call(agent, { params: { ...params, network: 'fixture' } })).toMatchObject({ status: 400 });
    expect(await call(mint, { params })).toMatchObject({ status: 503, body: { error: 'rpc_unconfigured' } });
    expect(await call(creator, { params })).toMatchObject({ status: 503, body: { error: 'rpc_unconfigured' } });
    expect((await call(session)).body).toEqual({ session: null });
    expect((await call(content, { params: { digest: 'a'.repeat(64) } })).status).toBe(404);
    expect((await call(content, { params: { digest: '../../etc/passwd' } })).status).toBe(400);
    expect((await call(example, { params: { id: 'lyra' } })).body).toMatchObject({ name: 'Lyra', network: 'fixture', mint: null });
    expect((await call(example, { params: { id: 'nobody' } })).status).toBe(404);
  });

  it('every write is refused as disabled', async () => {
    for (const handler of [challenge, verify, assets, publications, prepare, confirm]) expect(await call(handler, { body: {} })).toMatchObject({ status: 403, body: { error: 'disabled' } });
    vi.stubEnv('LOCALPAD_PUBLISH_ENABLED', 'true');
    for (const handler of [prepare]) expect(await call(handler, { body: {} })).toMatchObject({ status: 403, body: { error: 'disabled' } });
    vi.stubEnv('LOCALPAD_ORIGIN', 'https://localpad.test');
    expect(await call(reports, { body: {} })).toMatchObject({ status: 503, body: { error: 'registry_unconfigured' } });
  });
});

describe('configuration', () => {
  const env = { LOCALPAD_PUBLISH_ENABLED: 'true', LOCALPAD_LAUNCH_ENABLED: 'true', LOCALPAD_BROADCAST_ENABLED: 'true', DATABASE_URL: 'postgres://x', SOLANA_RPC_DEVNET_URL: 'https://rpc.test' };

  it('chains the flags: launch needs publish, broadcast needs launch', () => {
    expect(getConfig(env)).toMatchObject({ publish: true, launch: true, broadcast: true });
    expect(getConfig({ ...env, LOCALPAD_LAUNCH_ENABLED: 'false' })).toMatchObject({ publish: true, launch: false, broadcast: false });
    expect(getConfig({ ...env, LOCALPAD_PUBLISH_ENABLED: undefined })).toMatchObject({ publish: false, launch: false, broadcast: false });
  });

  it('offers nothing in production that it cannot do safely', () => {
    const production = { ...env, NODE_ENV: 'production' };
    expect(getConfig({ NODE_ENV: 'production', LOCALPAD_DB: 'pglite', LOCALPAD_STORAGE: 'fs' })).toMatchObject({ pglite: false, storage: { kind: 'none' }, sessionSecret: null });
    expect(publicConfig(getConfig(production))).toMatchObject({ publish: false, registry: true });
    const ready = { ...production, SESSION_SECRET: 'x'.repeat(32), LOCALPAD_ORIGIN: 'https://localpad.test/', LOCALPAD_STORAGE: 'http', LOCALPAD_STORAGE_URL: 'https://s.test/', LOCALPAD_STORAGE_TOKEN: 't' };
    expect(publicConfig(getConfig(ready))).toMatchObject({ publish: true, launch: true });
    expect(JSON.stringify(publicConfig(getConfig(ready)))).not.toMatch(/test|postgres/);
  });
});

describe('local file storage', () => {
  it('writes by digest and refuses bytes that no longer match', async () => {
    vi.stubEnv('LOCALPAD_STORAGE', 'fs');
    const bytes = crypto.getRandomValues(new Uint8Array(40));
    const digest = await putContent(bytes);
    try {
      expect([...(await getContent(digest))!]).toEqual([...bytes]);
      const { writeFile } = await import('node:fs/promises');
      await writeFile(`.data/content/${digest}`, 'changed');
      expect(await getContent(digest)).toBeNull();
    } finally {
      await rm(`.data/content/${digest}`, { force: true });
    }
  });
});

describe('reading a mint', () => {
  /** Real mainnet accounts, recorded with getMultipleAccounts. */
  const recorded = JSON.parse(readFileSync('tests/fixtures/mint-accounts.json', 'utf8')) as Record<string, { context: { slot: number }; value: ({ owner: string } | null)[] }>;
  const answer = (result: unknown) => {
    const sent: unknown[] = [];
    vi.stubEnv('SOLANA_RPC_MAINNET_URL', 'https://rpc.test/?key=private');
    vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => { sent.push(JSON.parse(String(init.body))); return Response.json({ jsonrpc: '2.0', id: 1, result }); });
    return sent;
  };
  const read = (address: string) => call(mint, { params: { network: 'mainnet-beta', mint: address } });

  it('reads a Token-2022 mint with its own metadata', async () => {
    const sent = answer(recorded[MINT]);
    const { status, body } = await read(MINT);
    expect(status).toBe(200);
    expect(body).toMatchObject({ mint: MINT, supply: '1000000000000000', decimals: 6, mintAuthority: null, freezeAuthority: null, tokenProgram: 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb', name: 'No Risk No Rarri', symbol: 'RISK' });
    expect(JSON.stringify(body)).not.toContain('private');
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ method: 'getMultipleAccounts', params: [[MINT, expect.any(String)], expect.any(Object)] });
  });

  it('reads a classic SPL mint with Metaplex metadata', async () => {
    answer(recorded[USDC]);
    expect((await read(USDC)).body).toMatchObject({ decimals: 6, symbol: 'USDC', name: 'USD Coin', tokenProgram: 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA', mintAuthority: expect.any(String), freezeAuthority: expect.any(String) });
  });

  it('says when an address is not a mint, and when Solana does not answer', async () => {
    answer({ context: { slot: 1 }, value: [null, null] });
    expect(await read(MINT)).toMatchObject({ status: 404, body: { error: 'not_a_mint' } });
    answer({ context: { slot: 1 }, value: [{ ...recorded[USDC]!.value[1] }, null] });
    expect((await read(MINT)).status).toBe(404);
    vi.stubGlobal('fetch', async () => { throw new Error('down'); });
    expect(await read(MINT)).toMatchObject({ status: 502, body: { error: 'rpc_failed' } });
  });
});
