import { requireSession } from '@/server/auth';
import { json, limit, readJson, requireDb, requireFlag, requireSameOrigin, route } from '@/server/http';
import { publicationBody, publish } from '@/server/publish';

/** Seconds. Finding the creation of a mint can take a while on a slow archive. */
export const maxDuration = 60;

export const POST = route(async (request) => {
  requireFlag('publish');
  const origin = requireSameOrigin(request);
  const session = requireSession(request);
  const db = await requireDb();
  await limit(db, 'publish', session.address, 30, 3600);
  return json(await publish(db, origin, session, await readJson(request, publicationBody, 200 * 1024)));
});
