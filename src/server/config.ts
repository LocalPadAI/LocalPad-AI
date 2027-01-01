import { randomBytes } from 'node:crypto';
import type { PublicConfig } from '@/lib/flags';
import { PUBLIC_NETWORKS, type PublicNetwork } from '@/lib/manifest';
import { processState } from './state';

export type StorageConfig = { kind: 'fs' } | { kind: 'http'; url: string; token: string } | { kind: 'database' } | { kind: 'none' };

export type ServerConfig = {
  production: boolean;
  publish: boolean;
  launch: boolean;
  broadcast: boolean;
  /** Sending must be allowed for each network by name. Real SOL is never the default. */
  broadcastNetworks: readonly PublicNetwork[];
  origin: string | null;
  sessionSecret: string | null;
  databaseUrl: string | null;
  pglite: boolean;
  /** Holds the local database and local files. Development only. */
  dataDir: string;
  rpc: Record<PublicNetwork, string | null>;
  storage: StorageConfig;
};

const MIN_SECRET_LENGTH = 32;

/** Read on every call, so a test or a restart never sees a stale flag. */
export function getConfig(env: Record<string, string | undefined> = process.env): ServerConfig {
  const production = env.NODE_ENV === 'production';
  const on = (name: string) => env[name] === 'true' || env[name] === '1';
  const publish = on('LOCALPAD_PUBLISH_ENABLED');
  const launch = publish && on('LOCALPAD_LAUNCH_ENABLED');
  const databaseUrl = env.DATABASE_URL || null;
  const secret = env.SESSION_SECRET && env.SESSION_SECRET.length >= MIN_SECRET_LENGTH ? env.SESSION_SECRET : null;
  return {
    production,
    publish,
    launch,
    broadcast: launch && on('LOCALPAD_BROADCAST_ENABLED'),
    broadcastNetworks: PUBLIC_NETWORKS.filter((n) => (env.LOCALPAD_BROADCAST_NETWORKS || 'devnet').split(',').some((v) => v.trim() === n)),
    origin: readOrigin(env.LOCALPAD_ORIGIN || (env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${env.VERCEL_PROJECT_PRODUCTION_URL}` : undefined)),
    sessionSecret: secret ?? (production ? null : (processState.devSecret ??= randomBytes(32).toString('hex'))),
    databaseUrl,
    pglite: !production && !databaseUrl && env.LOCALPAD_DB === 'pglite',
    dataDir: env.LOCALPAD_DATA_DIR || '.data',
    rpc: { devnet: env.SOLANA_RPC_DEVNET_URL || null, 'mainnet-beta': env.SOLANA_RPC_MAINNET_URL || null },
    storage: readStorage(env, production),
  };
}

function readOrigin(value: string | undefined): string | null {
  return value && URL.canParse(value) ? new URL(value).origin : null;
}

/** Local files are for development. A production host may drop its disk between requests. */
function readStorage(env: Record<string, string | undefined>, production: boolean): StorageConfig {
  const { LOCALPAD_STORAGE: kind, LOCALPAD_STORAGE_URL: url, LOCALPAD_STORAGE_TOKEN: token } = env;
  if (kind === 'http' && url && token) return { kind, url: url.replace(/\/+$/, ''), token };
  if (kind === 'database' && (env.DATABASE_URL || (!production && env.LOCALPAD_DB === 'pglite'))) return { kind };
  if (!production && (kind === undefined || kind === '' || kind === 'fs')) return { kind: 'fs' };
  return { kind: 'none' };
}

export const hasRegistry = (c: ServerConfig) => c.databaseUrl !== null || c.pglite;

export function publicConfig(c: ServerConfig = getConfig()): PublicConfig {
  const rpc = { devnet: c.rpc.devnet !== null, 'mainnet-beta': c.rpc['mainnet-beta'] !== null };
  const ready = hasRegistry(c) && c.storage.kind !== 'none' && c.sessionSecret !== null
    && (c.origin !== null || !c.production) && (rpc.devnet || rpc['mainnet-beta']);
  const sends = (n: PublicNetwork) => c.broadcast && ready && rpc[n] && c.broadcastNetworks.includes(n);
  return { publish: c.publish && ready, launch: c.launch && ready, broadcast: { devnet: sends('devnet'), 'mainnet-beta': sends('mainnet-beta') }, registry: hasRegistry(c), rpc };
}
