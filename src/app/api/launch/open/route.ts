import { requireSession } from '@/server/auth';
import { json, limit, requireDb, requireFlag, route } from '@/server/http';
import { openLaunch } from '@/server/launch';

/** A launch of this wallet that was sent and has no agent yet, so closing the page never loses a token. */
export const GET = route(async (request) => {
  requireFlag('publish'); // not `launch`: switching that off must not strand someone who already paid
  const session = requireSession(request);
  const db = await requireDb();
  await limit(db, 'open', session.address, 240, 3600);
  return json(await openLaunch(db, session));
});
