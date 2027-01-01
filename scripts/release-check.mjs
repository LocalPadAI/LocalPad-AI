// Checks the settings of a release before its flags are switched on. It reads and never changes anything.
//   node --env-file=.env.release scripts/release-check.mjs
import { readdir } from 'node:fs/promises';
import pg from 'pg';

const env = process.env;
const results = [];
const check = async (name, run) => {
  try {
    results.push([true, name, (await run()) ?? '']);
  } catch (error) {
    results.push([false, name, error.message]);
  }
};
const fail = (message) => { throw new Error(message); };
const on = (name) => env[name] === 'true' || env[name] === '1';
const GENESIS = { 'mainnet-beta': '5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d', devnet: 'EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG' };
const RPC = { 'mainnet-beta': env.SOLANA_RPC_MAINNET_URL, devnet: env.SOLANA_RPC_DEVNET_URL };
const PUMP = '6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P';
const sends = (env.LOCALPAD_BROADCAST_NETWORKS || 'devnet').split(',').map((n) => n.trim());

async function rpc(url, method, params = []) {
  const response = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }), signal: AbortSignal.timeout(25_000) })
    .catch(() => fail('It did not answer.'));
  const body = await response.json().catch(() => fail(`It answered ${response.status} without JSON.`));
  // The address of a paid node holds its key, so it is never printed.
  return body.error ? fail(`${method} failed: ${body.error.message}`) : body.result;
}

await check('SESSION_SECRET', () => (env.SESSION_SECRET?.length >= 32 ? 'long enough' : fail('Set one of at least 32 characters: openssl rand -hex 32')));
await check('LOCALPAD_ORIGIN', async () => {
  const url = URL.canParse(env.LOCALPAD_ORIGIN ?? '') ? new URL(env.LOCALPAD_ORIGIN) : fail('Set it to the public address of the site.');
  if (url.protocol !== 'https:') fail('It must start with https://');
  if (url.origin !== env.LOCALPAD_ORIGIN) fail(`Write it as ${url.origin}`);
  const response = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(15_000) }).catch(() => fail('The site did not answer.'));
  return response.status >= 300 && response.status < 400 ? fail(`It redirects to ${response.headers.get('location')}. Use that address, or sign-in will be refused.`) : 'answers without a redirect';
});
await check('LOCALPAD_STORAGE', () => (env.LOCALPAD_STORAGE === 'database' ? 'in the database' : env.LOCALPAD_STORAGE === 'http' && env.LOCALPAD_STORAGE_URL && env.LOCALPAD_STORAGE_TOKEN ? 'a separate store' : fail('Set it to database, or to http with its URL and token.')));

let db;
await check('DATABASE_URL', async () => {
  if (!env.DATABASE_URL) fail('Set it to a Postgres database.');
  db = new pg.Client({ connectionString: env.DATABASE_URL, connectionTimeoutMillis: 10_000 });
  await db.connect();
  const { rows: [{ version, tls }] } = await db.query("select current_setting('server_version') as version, coalesce((select ssl from pg_stat_ssl where pid = pg_backend_pid()), false) as tls");
  const local = ['localhost', '127.0.0.1'].includes(new URL(env.DATABASE_URL).hostname);
  return tls || local ? `Postgres ${version}` : fail('The connection is not encrypted. Add sslmode=verify-full to it.');
});
if (db) {
  await check('Migrations', async () => {
    const done = new Set((await db.query('select version from schema_migrations').catch(() => fail('Run npm run db:migrate first.'))).rows.map((r) => r.version));
    const missing = (await readdir(new URL('../migrations/', import.meta.url))).filter((f) => f.endsWith('.sql') && !done.has(f));
    return missing.length ? fail(`Not applied: ${missing.join(', ')}. Run npm run db:migrate.`) : `${done.size} applied`;
  });
  await check('Published revisions can’t be changed', async () => {
    const { rowCount } = await db.query("select 1 from pg_trigger where tgname in ('revisions_immutable', 'revisions_no_truncate') and tgenabled <> 'D'");
    return rowCount === 2 ? 'both guards are on' : fail('A guard on the revisions table is missing or switched off.');
  });
  await db.end();
}

for (const network of ['devnet', 'mainnet-beta']) {
  if (!RPC[network]) { results.push([!(on('LOCALPAD_BROADCAST_ENABLED') && sends.includes(network)), `Solana ${network}`, 'not set, so this network is off']); continue; }
  await check(`Solana ${network}`, async () => {
    if ((await rpc(RPC[network], 'getGenesisHash')) !== GENESIS[network]) fail('This address belongs to another network.');
    const { value } = await rpc(RPC[network], 'getAccountInfo', [PUMP, { encoding: 'base64', dataSlice: { offset: 0, length: 0 } }]);
    if (!value?.executable) fail('Pump is not there.');
    await rpc(RPC[network], 'getEpochInfo', [{ commitment: 'finalized' }]);
    // Publishing has to find old transactions. Nodes without an archive can't.
    const first = await rpc(RPC[network], 'getSignaturesForAddress', [PUMP, { limit: 1 }]);
    if (!first.length) fail('It returns no history.');
    return new URL(RPC[network]).hostname.startsWith('api.') && RPC[network].includes('.solana.com') ? 'the right network, but this is the shared public node. Use your own before you open' : 'the right network, with Pump and history';
  });
}
await check('Flags', () => {
  const [publish, launch, send] = ['PUBLISH', 'LAUNCH', 'BROADCAST'].map((n) => on(`LOCALPAD_${n}_ENABLED`));
  if ((launch && !publish) || (send && !launch)) fail('Launching needs publishing, and sending needs launching.');
  const unknown = sends.filter((n) => !(n in GENESIS));
  if (unknown.length) fail(`LOCALPAD_BROADCAST_NETWORKS has an unknown network: ${unknown.join(', ')}`);
  return `publishing ${publish ? 'ON' : 'off'}, launching ${launch ? 'ON' : 'off'}, sending ${send ? `ON for ${sends.join(' and ')}${sends.includes('mainnet-beta') ? ', which spends real SOL' : ''}` : 'off'}`;
});

for (const [ok, name, note] of results) console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${note ? `: ${note}` : ''}`);
process.exit(results.every(([ok]) => ok) ? 0 : 1);
