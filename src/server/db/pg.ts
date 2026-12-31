import pg from 'pg';
import type { Db, Queryable } from './types';

const wrap = (q: Pick<pg.PoolClient, 'query'>): Queryable => ({
  query: async <T>(sql: string, params: unknown[] = []) => {
    const result = await q.query(sql, params);
    return { rows: result.rows as T[], count: result.rowCount ?? 0 };
  },
});

export function openPg(connectionString: string): Db {
  const pool = new pg.Pool({ connectionString, max: 5, connectionTimeoutMillis: 8000, idleTimeoutMillis: 10_000 });
  // An idle connection can drop at any time. Without a listener that would end the process.
  pool.on('error', () => {});
  return {
    ...wrap(pool),
    async tx(run) {
      const client = await pool.connect();
      try {
        await client.query('begin');
        const value = await run(wrap(client));
        await client.query('commit');
        return value;
      } catch (error) {
        await client.query('rollback').catch(() => {});
        throw error;
      } finally {
        client.release();
      }
    },
    close: () => pool.end(),
  };
}
