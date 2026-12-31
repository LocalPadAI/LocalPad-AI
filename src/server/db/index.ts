import { getConfig } from '../config';
import { processState } from '../state';
import type { Db } from './types';

export type { Db, Queryable } from './types';

/** The registry database, or null when none is configured. Reads must treat null as an empty registry. */
export async function getDb(): Promise<Db | null> {
  const { databaseUrl, pglite, dataDir } = getConfig();
  const key = databaseUrl ?? (pglite ? 'pglite' : null);
  if (!key) return null;
  if (processState.db?.key !== key) {
    const open = databaseUrl ? import('./pg').then((m) => m.openPg(databaseUrl)) : import('./pglite').then((m) => m.openPglite(`${dataDir}/pglite`));
    processState.db = { key, open };
    open.catch(() => { delete processState.db; });
  }
  return processState.db.open;
}
