import type { NextRequest } from 'next/server';
import { agentFromPublished } from '@/lib/agent';
import { agentCard } from '@/lib/agent-card';
import { PUBLIC_NETWORKS, type PublicNetwork } from '@/lib/manifest';
import { isAddress } from '@/lib/solana/base58';
import { getConfig } from '@/server/config';
import { getAgentDetail } from '@/server/registry';

/** The link picture of a published agent. A route of its own, because a file convention gets no `?network`. */
export async function GET(request: NextRequest, { params }: { params: Promise<{ mint: string }> }) {
  const { mint } = await params;
  const network = request.nextUrl.searchParams.get('network') ?? 'mainnet-beta';
  if (!isAddress(mint) || !(PUBLIC_NETWORKS as readonly string[]).includes(network)) return new Response(null, { status: 404 });
  const found = await getAgentDetail(getConfig().origin ?? request.nextUrl.origin, network as PublicNetwork, mint).catch(() => 'unavailable' as const);
  if (found === 'unavailable') return new Response(null, { status: 503 });
  if (!found || 'withdrawn' in found) return new Response(null, { status: 404 });
  // Short, so the picture of a removed agent goes away as well.
  return agentCard(agentFromPublished(found.agent), { 'Cache-Control': 'public, max-age=300, s-maxage=300' });
}
