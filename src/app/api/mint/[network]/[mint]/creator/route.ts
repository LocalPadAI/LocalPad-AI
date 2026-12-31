import { json, limitInMemory, parseTarget, route } from '@/server/http';
import { findCreatorEvidence } from '@/server/pump/evidence';
import { getRpc } from '@/server/rpc';

/** Seconds. Finding the creation of a mint can take a while on a slow archive. */
export const maxDuration = 60;

export const GET = route<{ network: string; mint: string }>(async (request, params) => {
  const { network, mint } = parseTarget(params);
  const rpc = getRpc(network);
  limitInMemory('creator', request, 10, 60);
  return json(await findCreatorEvidence(rpc, mint));
});
