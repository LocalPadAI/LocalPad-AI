import { json, limitInMemory, parseNetwork, route } from '@/server/http';
import { listAgents } from '@/server/registry';

export const GET = route(async (request) => {
  limitInMemory('agents', request, 120, 60);
  const params = new URL(request.url).searchParams;
  const network = params.get('network');
  return json(await listAgents({ q: params.get('q') ?? '', cursor: params.get('cursor') ?? '', ...(network && { network: parseNetwork(network) }) }));
});
