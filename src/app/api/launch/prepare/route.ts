import { requireSession } from '@/server/auth';
import { json, limit, readJson, requireDb, requireFlag, requireSameOrigin, route } from '@/server/http';
import { prepareBody, prepareLaunch } from '@/server/launch';

export const POST = route(async (request) => {
  requireFlag('launch');
  const origin = requireSameOrigin(request);
  const session = requireSession(request);
  const db = await requireDb();
  await limit(db, 'prepare', session.address, 30, 3600);
  return json(await prepareLaunch(db, origin, session, await readJson(request, prepareBody, 200 * 1024)));
});
