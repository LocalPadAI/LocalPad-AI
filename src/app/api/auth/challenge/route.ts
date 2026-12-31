import { z } from 'zod';
import { createChallenge } from '@/server/auth';
import { callerKey, json, limit, parseNetwork, readJson, requireDb, requireFlag, requireSameOrigin, route, ApiError } from '@/server/http';
import { isAddress } from '@/lib/solana/base58';

const body = z.strictObject({ address: z.string().max(64), network: z.string().max(32) });

export const POST = route(async (request) => {
  const config = requireFlag('publish');
  const origin = requireSameOrigin(request);
  if (!config.sessionSecret) throw new ApiError(503, 'auth_unconfigured', 'Sign-in is not set up on this site.');
  const db = await requireDb();
  await limit(db, 'challenge', callerKey(request), 20, 600);
  const { address, network } = await readJson(request, body);
  if (!isAddress(address)) throw new ApiError(400, 'bad_address', 'That is not a Solana address.');
  return json({ input: await createChallenge(db, origin, address, parseNetwork(network)) });
});
