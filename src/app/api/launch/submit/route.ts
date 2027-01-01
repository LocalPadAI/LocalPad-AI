import { z } from 'zod';
import { requireSession } from '@/server/auth';
import { json, limit, parseTarget, readJson, requireBroadcast, requireDb, requireSameOrigin, route } from '@/server/http';
import { submitLaunch } from '@/server/launch';

const body = z.strictObject({ network: z.string().max(32), mint: z.string().max(64), transaction: z.string().max(1700) });

export const maxDuration = 60;

/** The only route that sends a transaction. It sends nothing but the launch this server prepared for this wallet. */
export const POST = route(async (request) => {
  requireSameOrigin(request);
  const { transaction, ...rest } = await readJson(request, body);
  const target = parseTarget(rest);
  requireBroadcast(target.network);
  const session = requireSession(request);
  const db = await requireDb();
  await limit(db, 'submit', session.address, 30, 3600);
  return json(await submitLaunch(db, session, { ...target, transaction }));
});
