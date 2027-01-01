import { sha256Hex } from '@/lib/manifest';
import { MAX_IMAGE_BYTES, deleteUnused, normalizeImage } from '@/server/assets';
import { requireSession } from '@/server/auth';
import { callerKey, json, limit, readBytes, requireDb, requireFlag, requireSameOrigin, route } from '@/server/http';
import { contentPath, putContent } from '@/server/storage';

/** The body is the image itself. */
export const POST = route(async (request) => {
  requireFlag('publish');
  requireSameOrigin(request);
  const { address } = requireSession(request);
  const db = await requireDb();
  await limit(db, 'asset', address, 20, 3600);
  await limit(db, 'asset-caller', callerKey(request), 60, 3600); // new wallets are free
  const image = await normalizeImage(await readBytes(request, MAX_IMAGE_BYTES));
  const known = await db.query('select 1 from assets where digest = $1 limit 1', [await sha256Hex(image.bytes)]);
  if (!known.count) {
    // Only new images count, so junk can't use up what everybody shares. One address can't either.
    await limit(db, 'asset-day', callerKey(request), 150, 24 * 3600);
    await limit(db, 'asset-all', 'everyone', 3000, 24 * 3600);
  }
  await deleteUnused(db);
  const digest = await putContent(image.bytes);
  await db.query(
    'insert into assets (digest, owner, width, height, bytes) values ($1, $2, $3, $4, $5) on conflict (digest, owner) do update set created_at = now()',
    [digest, address, image.width, image.height, image.bytes.length]);
  return json({ digest, uri: contentPath(digest), width: image.width, height: image.height, bytes: image.bytes.length }, { status: 201 });
});
