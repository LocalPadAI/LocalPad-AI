import { createHmac, randomBytes } from 'node:crypto';
import { isIPv6 } from 'node:net';
import { PUBLIC_NETWORKS, type PublicNetwork } from '@/lib/manifest';
import { isAddress } from '@/lib/solana/base58';
import type { z } from 'zod';
import { getConfig, type ServerConfig } from './config';
import { getDb, type Db } from './db';
import { processState } from './state';

export class ApiError extends Error {
  constructor(readonly status: number, readonly code: string, message: string, readonly headers: Record<string, string> = {}) { super(message); }
}

export function json(body: unknown, init: ResponseInit = {}): Response {
  return Response.json(body, { ...init, headers: { 'cache-control': 'no-store', ...init.headers } });
}

/** Wraps a handler so every failure is one clean JSON shape. Request bodies never reach the log. */
export function route<P = Record<never, never>>(handler: (request: Request, params: P) => Promise<Response>) {
  return async (request: Request, context?: { params: Promise<P> }): Promise<Response> => {
    try {
      return await handler(request, ((await context?.params) ?? {}) as P);
    } catch (error) {
      if (error instanceof ApiError) return json({ error: error.code, message: error.message }, { status: error.status, headers: error.headers });
      console.error(`${request.method} ${new URL(request.url).pathname} failed:`, error instanceof Error ? `${error.name}: ${error.message}` : 'unknown error');
      return json({ error: 'server_error', message: 'Something went wrong on our side. Try again in a moment.' }, { status: 500 });
    }
  };
}

export function parseNetwork(value: string): PublicNetwork {
  if (!(PUBLIC_NETWORKS as readonly string[]).includes(value)) throw new ApiError(400, 'bad_network', 'That network is not supported.');
  return value as PublicNetwork;
}

export function parseTarget({ network, mint }: { network: string; mint: string }): { network: PublicNetwork; mint: string } {
  if (!isAddress(mint)) throw new ApiError(400, 'bad_address', 'That is not a Solana address.');
  return { network: parseNetwork(network), mint };
}

export type Flag = 'publish' | 'launch';

export function requireFlag(flag: Flag): ServerConfig {
  const config = getConfig();
  if (!config[flag]) throw new ApiError(403, 'disabled', flag === 'launch' ? 'Launching tokens is not open yet.' : 'Publishing is not open yet.');
  return config;
}

export function requireBroadcast(network: PublicNetwork): void {
  const { broadcast, broadcastNetworks } = getConfig();
  if (!broadcast || !broadcastNetworks.includes(network)) throw new ApiError(403, 'disabled', 'Sending launches is not open on this network yet.');
}

export async function requireDb(): Promise<Db> {
  const db = await getDb().catch(() => { throw new ApiError(503, 'registry_unavailable', 'The registry did not answer. Try again in a moment.'); });
  if (!db) throw new ApiError(503, 'registry_unconfigured', 'This site has no registry yet.');
  return db;
}

/** Good enough for links in public answers. The Host header is only a claim, so nothing is authorized by it. */
export function linkOrigin(request: Request): string {
  const url = new URL(request.url);
  return getConfig().origin ?? `${url.protocol}//${request.headers.get('host') ?? url.host}`;
}

/** Every POST must come from this site. Browsers always send Origin on a POST, so a missing one is refused. */
export function requireSameOrigin(request: Request): string {
  const config = getConfig();
  if (!config.origin && config.production) throw new ApiError(503, 'origin_unconfigured', 'This site is not set up for sign-in yet.');
  const origin = linkOrigin(request);
  if (request.headers.get('origin') !== origin) throw new ApiError(403, 'bad_origin', 'That request came from another site.');
  return origin;
}

export async function readBytes(request: Request, max: number): Promise<Uint8Array> {
  const tooLarge = () => new ApiError(413, 'too_large', 'That is too large to send.');
  if (Number(request.headers.get('content-length') ?? 0) > max) throw tooLarge();
  const chunks: Uint8Array[] = [];
  let size = 0;
  const reader = request.body?.getReader();
  for (let part = await reader?.read(); part?.value; part = await reader?.read()) {
    size += part.value.length;
    if (size > max) {
      await reader?.cancel();
      throw tooLarge();
    }
    chunks.push(part.value);
  }
  return Buffer.concat(chunks);
}

export async function readJson<T>(request: Request, schema: z.ZodType<T>, max = 8 * 1024): Promise<T> {
  if (!request.headers.get('content-type')?.startsWith('application/json')) throw new ApiError(415, 'bad_type', 'The request must be JSON.');
  const bytes = await readBytes(request, max);
  let value: unknown;
  try {
    value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch {
    throw new ApiError(400, 'bad_request', 'The request could not be read.');
  }
  const parsed = schema.safeParse(value);
  if (!parsed.success) throw new ApiError(400, 'bad_request', 'The request is missing something or has something extra.');
  return parsed.data;
}

/** A keyed hash of the caller's address, so the limiter never stores the address itself. */
export function callerKey(request: Request): string {
  // The last entry is the one our own proxy added. Earlier entries are whatever the caller claimed.
  const ip = request.headers.get('x-forwarded-for')?.split(',').at(-1)?.trim() || 'local';
  const key = getConfig().sessionSecret ?? (processState.devSecret ??= randomBytes(32).toString('hex'));
  return createHmac('sha256', key).update(`caller:${isIPv6(ip) && !ip.includes('.') ? prefix64(ip) : ip}`).digest('base64url').slice(0, 22);
}

/** One IPv6 customer holds at least a /64, so that half of the address is the caller. */
function prefix64(ip: string): string {
  const [head, tail] = ip.split('::').map((half) => half.split(':').filter(Boolean)) as [string[], string[]?];
  return [...head, ...new Array<string>(tail ? 8 - head.length - tail.length : 0).fill('0'), ...(tail ?? [])].slice(0, 4).join(':');
}

const tooMany = (seconds: number) => new ApiError(429, 'too_many', 'Too many tries. Wait a little and try again.', { 'retry-after': String(seconds) });

/** Counts in the database, so the limit holds across server instances. */
export async function limit(db: Db, name: string, subject: string, max: number, seconds: number): Promise<void> {
  const now = new Date();
  const start = new Date(now.getTime() - seconds * 1000);
  const { rows } = await db.query<{ hits: number }>(
    `insert into rate_limits as r (key, window_start, hits) values ($1, $2, 1)
     on conflict (key) do update set
       hits = case when r.window_start <= $3 then 1 else r.hits + 1 end,
       window_start = case when r.window_start <= $3 then $2 else r.window_start end
     returning hits`,
    [`${name}:${subject}`, now, start],
  );
  if (rows[0]!.hits > max) throw tooMany(seconds);
}

/** For public chain reads, which must work without a database. Per process only. */
export function limitInMemory(name: string, request: Request, max: number, seconds: number): void {
  const hits = (processState.hits ??= new Map());
  const key = `${name}:${callerKey(request)}`;
  const now = Date.now();
  if (hits.size > 10_000) hits.clear();
  const entry = hits.get(key);
  if (!entry || now - entry.start > seconds * 1000) hits.set(key, { start: now, count: 1 });
  else if (++entry.count > max) throw tooMany(seconds);
}
