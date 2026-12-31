import { z } from 'zod';
import { sessionCookie, verifyChallenge } from '@/server/auth';
import { callerKey, json, limit, readJson, requireDb, requireFlag, requireSameOrigin, route } from '@/server/http';
import { fromBase64 } from '@/lib/pump/bytes';

const bytes = z.base64().max(4096).transform((v) => fromBase64(v)!);
const body = z.strictObject({ nonce: z.string().max(64), address: z.string().max(64), publicKey: bytes, signedMessage: bytes, signature: bytes });

export const POST = route(async (request) => {
  requireFlag('publish');
  const origin = requireSameOrigin(request);
  const db = await requireDb();
  await limit(db, 'verify', callerKey(request), 20, 600);
  const session = await verifyChallenge(db, origin, await readJson(request, body));
  return json({ session }, { headers: { 'set-cookie': sessionCookie(session) } });
});
