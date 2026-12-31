import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { AgentView } from '@/components/AgentView';
import { SiteFooter } from '@/components/SiteFooter';
import { SiteHeader } from '@/components/SiteHeader';
import { getFixture } from '@/fixtures';
import { agentFromFixture } from '@/lib/agent';

type Props = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const fixture = getFixture((await params).id);
  return fixture ? { title: fixture.manifest.name, description: `${fixture.job}. An example agent that runs in your browser.` } : {};
}

export default async function ExamplePage({ params }: Props) {
  const fixture = getFixture((await params).id);
  if (!fixture) notFound();
  return (
    <>
      <SiteHeader ruled />
      <main id="main" className="page"><div className="page-wash" /><AgentView agent={agentFromFixture(fixture)} /></main>
      <SiteFooter />
    </>
  );
}
