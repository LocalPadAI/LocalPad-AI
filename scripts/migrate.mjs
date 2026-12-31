// Applies migrations/*.sql to DATABASE_URL, each once, in one transaction per file.
import { readFile, readdir } from 'node:fs/promises';
import pg from 'pg';

const url = process.env.DATABASE_URL;
if (!url) {
  console.error('Set DATABASE_URL to the Postgres database to migrate. The local pglite database migrates itself.');
  process.exit(1);
}

const dir = new URL('../migrations/', import.meta.url);
const client = new pg.Client({ connectionString: url });
await client.connect();
try {
  await client.query('select pg_advisory_lock(7201401)');
  await client.query('create table if not exists schema_migrations (version text primary key, applied_at timestamptz not null default now())');
  const done = new Set((await client.query('select version from schema_migrations')).rows.map((r) => r.version));
  const pending = (await readdir(dir)).filter((f) => f.endsWith('.sql') && !done.has(f)).sort();
  for (const file of pending) {
    await client.query('begin');
    try {
      await client.query(await readFile(new URL(file, dir), 'utf8'));
      await client.query('insert into schema_migrations (version) values ($1)', [file]);
      await client.query('commit');
    } catch (error) {
      await client.query('rollback');
      throw new Error(`${file} failed: ${error.message}`, { cause: error });
    }
    console.log(`Applied ${file}`);
  }
  if (!pending.length) console.log('The database is up to date.');
} finally {
  await client.end();
}
