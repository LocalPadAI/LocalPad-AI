import { ApiError, json, linkOrigin, parseTarget, route } from '@/server/http';
import { getAgentDetail } from '@/server/registry';

export const GET = route<{ network: string; mint: string }>(async (request, params) => {
  const { network, mint } = parseTarget(params);
  const detail = await getAgentDetail(linkOrigin(request), network, mint);
  if (!detail) throw new ApiError(404, 'not_registered', 'This mint has no agent on LocalPad.');
  if ('withdrawn' in detail) throw new ApiError(410, 'delisted', 'This agent was removed from LocalPad.');
  return json(detail);
});
