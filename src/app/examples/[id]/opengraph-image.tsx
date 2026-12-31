import { notFound } from 'next/navigation';
import { getFixture } from '@/fixtures';
import { agentFromFixture } from '@/lib/agent';
import { agentCard, CARD_SIZE } from '@/lib/agent-card';

export const size = CARD_SIZE;
export const contentType = 'image/png';
export const alt = 'The agent’s engraved mark with threads running through it, and its name';

export default async function Image({ params }: { params: Promise<{ id: string }> }) {
  const fixture = getFixture((await params).id);
  if (!fixture) notFound();
  return agentCard(agentFromFixture(fixture));
}
