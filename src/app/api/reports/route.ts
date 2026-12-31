import { z } from 'zod';
import { normalizeText } from '@/lib/manifest';
import { ApiError, callerKey, json, limit, parseTarget, readJson, requireDb, requireSameOrigin, route } from '@/server/http';

const body = z.strictObject({
  network: z.string().max(32), mint: z.string().max(64), revision: z.number().int().min(1),
  reason: z.enum(['impersonation', 'scam', 'harmful', 'other']), detail: z.string().max(1000).nullish(),
});

export const POST = route(async (request) => {
  requireSameOrigin(request);
  const db = await requireDb();
  await limit(db, 'report', callerKey(request), 5, 3600);
  const { revision, reason, detail, ...target } = await readJson(request, body);
  const { network, mint } = parseTarget(target);
  const { count } = await db.query(
    `insert into reports (network, mint, revision, reason, detail) select network, mint, $3::bigint, $4::text, $5::text from agents where network = $1 and mint = $2`,
    [network, mint, revision, reason, normalizeText(detail ?? '')]);
  if (!count) throw new ApiError(404, 'not_registered', 'This mint has no agent on LocalPad.');
  return json({ received: true }, { status: 201 });
});
