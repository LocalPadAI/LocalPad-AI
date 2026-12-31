import { json, limitInMemory, parseTarget, route } from '@/server/http';
import { readMint } from '@/server/mint';
import { getRpc } from '@/server/rpc';

export const GET = route<{ network: string; mint: string }>(async (request, params) => {
  const { network, mint } = parseTarget(params);
  const rpc = getRpc(network);
  limitInMemory('mint', request, 30, 60);
  return json(await readMint(rpc, network, mint));
});
