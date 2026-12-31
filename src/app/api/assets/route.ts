import { MAX_IMAGE_BYTES, normalizeImage } from '@/server/assets';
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
  const digest = await putContent(image.bytes);
  await db.query(
    'insert into assets (digest, owner, width, height, bytes) values ($1, $2, $3, $4, $5) on conflict do nothing',
    [digest, address, image.width, image.height, image.bytes.length]);
  return json({ digest, uri: contentPath(digest), width: image.width, height: image.height, bytes: image.bytes.length }, { status: 201 });
});
