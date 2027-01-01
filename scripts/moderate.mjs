// For the site's operator. Needs DATABASE_URL.
//   node scripts/moderate.mjs reports [days]                    open reports, most reported first
//   node scripts/moderate.mjs delist <network> <mint> <reason>  hide an agent and refuse new versions
//   node scripts/moderate.mjs restore <network> <mint>          show it again
//   node scripts/moderate.mjs block <sha256> <reason>           stop serving one stored file
//   node scripts/moderate.mjs unblock <sha256>
import pg from 'pg';

const [command, ...args] = process.argv.slice(2);
const stop = (message) => { console.error(message); process.exit(2); };
if (!process.env.DATABASE_URL) stop('Set DATABASE_URL.');
const clean = (text) => String(text).replace(/[\u0000-\u001f\u007f-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, ' '); // a report must not be able to write to the terminal

const COMMANDS = {
  async reports(db, [days = '30']) {
    const { rows } = await db.query(
      `select r.network, r.mint, a.name, a.symbol, a.status, count(*)::int as total, array_agg(distinct r.reason) as reasons, (array_agg(r.detail order by r.created_at desc) filter (where r.detail <> ''))[1:3] as details
       from reports r join agents a on a.network = r.network and a.mint = r.mint where r.created_at > now() - make_interval(days => $1::int)
       group by r.network, r.mint, a.name, a.symbol, a.status order by total desc limit 100`, [days]);
    for (const r of rows) console.log(`${r.total} × ${clean(r.name)} ($${clean(r.symbol)}), ${r.status}, ${r.reasons.join(', ')}\n    ${r.network} ${r.mint}${(r.details ?? []).map((d) => `\n    “${clean(d)}”`).join('')}`);
    if (!rows.length) console.log('No reports.');
  },
  async delist(db, [network, mint, ...reason]) {
    if (!reason.length) stop('Say why: delist <network> <mint> <reason>');
    return db.query("update agents set status = 'delisted', status_reason = $3, updated_at = now() where network = $1 and mint = $2", [network, mint, reason.join(' ')]);
  },
  restore: (db, [network, mint]) => db.query("update agents set status = 'active', status_reason = null, updated_at = now() where network = $1 and mint = $2", [network, mint]),
  async block(db, [digest, ...reason]) {
    if (!/^[0-9a-f]{64}$/.test(digest ?? '') || !reason.length) stop('Use: block <sha256> <reason>');
    return db.query('insert into blocked_content (digest, reason) values ($1, $2) on conflict (digest) do update set reason = excluded.reason', [digest, reason.join(' ')]);
  },
  unblock: (db, [digest]) => db.query('delete from blocked_content where digest = $1', [digest]),
};

const run = Object.hasOwn(COMMANDS, command ?? '') ? COMMANDS[command] : stop('Use reports, delist, restore, block or unblock.');
const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
await db.connect();
try {
  const result = await run(db, args);
  if (result) {
    console.log(result.rowCount ? 'Done.' : 'Nothing matched, so nothing changed.');
    if (!result.rowCount) process.exitCode = 1;
  }
} finally {
  await db.end();
}
