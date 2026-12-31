import { z } from 'zod';
import { creationSignature } from '@/server/publish';
import { ApiError, json, limitInMemory, parseTarget, route } from '@/server/http';
import { findCreatorEvidence } from '@/server/pump/evidence';
import { getRpc } from '@/server/rpc';

/** Seconds. Finding the creation of a mint can take a while on a slow archive. */
export const maxDuration = 60;

export const GET = route<{ network: string; mint: string }>(async (request, params) => {
  const { network, mint } = parseTarget(params);
  const rpc = getRpc(network);
  limitInMemory('creator', request, 10, 60);
  const claimed = z.optional(creationSignature).safeParse(new URL(request.url).searchParams.get('signature') ?? undefined);
  if (!claimed.success) throw new ApiError(400, 'bad_signature', 'That is not a transaction signature. Copy it from a Solana explorer.');
  return json(await findCreatorEvidence(rpc, mint, claimed.data));
});
