import { z } from 'zod';
import { requireSession } from '@/server/auth';
import { json, limit, parseTarget, readJson, requireDb, requireFlag, requireSameOrigin, route } from '@/server/http';
import { confirmLaunch } from '@/server/launch';

const body = z.strictObject({ network: z.string().max(32), mint: z.string().max(64), signature: z.string().regex(/^[1-9A-HJ-NP-Za-km-z]{64,88}$/).optional() });

/** Seconds. Finding the creation of a mint can take a while on a slow archive. */
export const maxDuration = 60;

export const POST = route(async (request) => {
  requireFlag('publish'); // not `launch`: switching that off must not strand someone who already paid
  requireSameOrigin(request);
  const session = requireSession(request);
  const db = await requireDb();
  await limit(db, 'confirm', session.address, 240, 3600);
  const { signature, ...target } = await readJson(request, body);
  return json(await confirmLaunch(db, session, { ...parseTarget(target), signature }));
});
