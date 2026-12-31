import type { Metadata } from 'next';
import { headers } from 'next/headers';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { cache } from 'react';
import { AgentView } from '@/components/AgentView';
import { SiteFooter } from '@/components/SiteFooter';
import { SiteHeader } from '@/components/SiteHeader';
import { agentFromPublished } from '@/lib/agent';
import { PUBLIC_NETWORKS, type PublicNetwork } from '@/lib/manifest';
import { isAddress } from '@/lib/solana/base58';
import { getConfig } from '@/server/config';
import { getAgentDetail } from '@/server/registry';

type Props = { params: Promise<{ mint: string }>; searchParams: Promise<{ network?: string | string[] }> };

const load = cache(async (network: PublicNetwork, mint: string) => {
  const origin = getConfig().origin ?? `http://${(await headers()).get('host') ?? 'localhost'}`;
  return getAgentDetail(origin, network, mint).catch(() => 'unavailable' as const);
});

async function resolve({ params, searchParams }: Props) {
  const { mint } = await params;
  const { network = 'mainnet-beta' } = await searchParams;
  if (!isAddress(mint) || !(PUBLIC_NETWORKS as readonly unknown[]).includes(network)) return null;
  return load(network as PublicNetwork, mint);
}

export async function generateMetadata(props: Props): Promise<Metadata> {
  const found = await resolve(props);
  if (!found || found === 'unavailable' || 'withdrawn' in found) return { title: 'Agent' };
  const { manifest } = found.agent;
  const title = `${manifest.name} ($${manifest.symbol})`;
  const description = `${manifest.role}. An agent for a Solana token that runs in your browser.`;
  const image = { url: `/agent/${manifest.mint}/card${manifest.network === 'devnet' ? '?network=devnet' : ''}`, width: 1200, height: 630, alt: `The engraved mark of ${manifest.name}, drawn from its mint` };
  return { title, description, openGraph: { siteName: 'LocalPad', type: 'website', images: [image] } };
}

export default async function AgentPage(props: Props) {
  const found = await resolve(props);
  if (!found) notFound();
  if (found === 'unavailable') return <Message title="The registry did not answer." text="This agent may exist, but LocalPad could not look it up. Load the page again in a moment." />;
  if ('withdrawn' in found) return <Message title="This agent was removed." text="LocalPad no longer shows it. The token itself is not affected." />;
  return (
    <>
      <SiteHeader ruled />
      <main id="main" className="page"><div className="page-wash" /><AgentView agent={agentFromPublished(found.agent)} /></main>
      <SiteFooter />
    </>
  );
}

function Message({ title, text }: { title: string; text: string }) {
  return (
    <>
      <SiteHeader ruled />
      <main id="main" className="page"><div className="page-wash" />
        <section className="message-page"><h1>{title}</h1><p>{text}</p><div className="run-actions"><Link href="/discover" className="btn btn-primary">Explore agents</Link></div></section>
      </main>
      <SiteFooter />
    </>
  );
}
