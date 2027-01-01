import { ApiError, route } from '@/server/http';
import { isBlocked } from '@/server/registry';
import { DIGEST, contentType, getContent } from '@/server/storage';

export const GET = route<{ digest: string }>(async (_request, { digest }) => {
  if (!DIGEST.test(digest)) throw new ApiError(400, 'bad_digest', 'That is not a content address.');
  if (await isBlocked(digest)) throw new ApiError(410, 'blocked', 'This file is no longer available.');
  const bytes = await getContent(digest);
  if (!bytes) throw new ApiError(404, 'not_found', 'There is no file with that address.');
  return new Response(bytes as BodyInit, {
    headers: {
      'content-type': contentType(bytes),
      'content-length': String(bytes.length),
      // Short at the edge, so a blocked file is gone everywhere within minutes.
      'cache-control': 'public, max-age=31536000, s-maxage=300, immutable',
      etag: `"${digest}"`,
      'x-content-type-options': 'nosniff',
      'content-security-policy': "default-src 'none'; sandbox",
      // Wallets and explorers load token images and metadata from their own pages.
      'access-control-allow-origin': '*',
      'cross-origin-resource-policy': 'cross-origin',
    },
  });
});
