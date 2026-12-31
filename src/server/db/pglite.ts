import { mkdir, readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { PGlite, type Transaction } from '@electric-sql/pglite';
import type { Db, Queryable } from './types';

const wrap = (q: Pick<PGlite | Transaction, 'query'>): Queryable => ({
  query: async <T>(sql: string, params: unknown[] = []) => {
    const result = await q.query<T>(sql, params);
    return { rows: result.rows, count: result.rows.length || (result.affectedRows ?? 0) };
  },
});

/** Local development and tests only. Applies the same migrations as scripts/migrate.mjs when it opens. */
export async function openPglite(dataDir: string): Promise<Db> {
  if (!dataDir.startsWith('memory://')) await mkdir(path.dirname(dataDir), { recursive: true });
  const db = await PGlite.create(dataDir);
  await db.exec('create table if not exists schema_migrations (version text primary key, applied_at timestamptz not null default now())');
  const done = new Set((await db.query<{ version: string }>('select version from schema_migrations')).rows.map((r) => r.version));
  const dir = path.join(process.cwd(), 'migrations');
  for (const file of (await readdir(dir)).filter((f) => f.endsWith('.sql') && !done.has(f)).sort()) {
    const sql = await readFile(path.join(dir, file), 'utf8');
    await db.transaction(async (tx) => {
      await tx.exec(sql);
      await tx.query('insert into schema_migrations (version) values ($1)', [file]);
    });
  }
  return { ...wrap(db), tx: (run) => db.transaction((tx) => run(wrap(tx))) as never, close: () => db.close() };
}
