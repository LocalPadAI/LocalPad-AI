import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { sha256Hex } from '@/lib/manifest';
import { getConfig } from './config';
import { getDb, type Db } from './db';
import { ApiError } from './http';

export const DIGEST = /^[0-9a-f]{64}$/;
const localFile = (name: string) => path.join(/* turbopackIgnore: true */ getConfig().dataDir, 'content', name);

export { contentPath } from '@/lib/pump/metadata';

/** Stores public bytes under their own SHA-256 and reads them back before saying they are stored. */
export async function putContent(bytes: Uint8Array): Promise<string> {
  const digest = await sha256Hex(bytes);
  const { storage } = getConfig();
  if (storage.kind === 'none') throw new ApiError(503, 'storage_unconfigured', 'This site has nowhere to store public files yet.');
  if (await getContent(digest)) return digest;
  if (storage.kind === 'fs') {
    await mkdir(localFile(''), { recursive: true });
    const partial = localFile(`${digest}.${randomUUID()}`);
    await writeFile(partial, bytes);
    await rename(partial, localFile(digest));
  } else if (storage.kind === 'database') {
    const db = await database();
    await db.query('insert into content (digest, bytes) values ($1, $2) on conflict do nothing', [digest, Buffer.from(bytes)]).catch(() => { throw unavailable(); });
  } else {
    const response = await fetch(`${storage.url}/${digest}`, {
      method: 'PUT', body: bytes as BodyInit, headers: { authorization: `Bearer ${storage.token}`, 'content-type': 'application/octet-stream' }, signal: AbortSignal.timeout(15_000),
    }).catch(() => null);
    if (!response?.ok) throw unavailable();
  }
  if (!(await getContent(digest))) throw unavailable();
  return digest;
}

/** Null when the bytes are missing or are not what their name says. */
export async function getContent(digest: string): Promise<Uint8Array | null> {
  const { storage } = getConfig();
  if (!DIGEST.test(digest) || storage.kind === 'none') return null;
  let bytes: Uint8Array | null;
  if (storage.kind === 'fs') {
    bytes = await readFile(localFile(digest)).catch(() => null);
  } else if (storage.kind === 'database') {
    const db = await database();
    const { rows } = await db.query<{ bytes: Uint8Array }>('select bytes from content where digest = $1', [digest]).catch(() => { throw unavailable(); });
    bytes = rows[0] ? new Uint8Array(rows[0].bytes) : null;
  } else {
    const response = await fetch(`${storage.url}/${digest}`, { headers: { authorization: `Bearer ${storage.token}` }, cache: 'no-store', signal: AbortSignal.timeout(15_000) }).catch(() => null);
    if (!response || (!response.ok && response.status !== 404)) throw unavailable();
    bytes = response.ok ? new Uint8Array(await response.arrayBuffer()) : null;
  }
  return bytes && (await sha256Hex(bytes)) === digest ? bytes : null;
}

async function database(): Promise<Db> {
  const db = await getDb().catch(() => null);
  if (!db) throw unavailable();
  return db;
}

const unavailable = () => new ApiError(502, 'storage_unavailable', 'The file store did not answer. Nothing was lost. Try again in a moment.');

/** Only the two kinds LocalPad writes get a real type. Anything else downloads as plain bytes. */
export function contentType(bytes: Uint8Array): string {
  const ascii = (from: number, to: number) => String.fromCharCode(...bytes.subarray(from, to));
  if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'image/webp';
  if (bytes[0] === 0x7b) return 'application/json; charset=utf-8';
  return 'application/octet-stream';
}
