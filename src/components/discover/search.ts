import type { Agent } from '@/lib/agent';
import { FIXTURES } from '@/fixtures';
import { agentFromFixture } from '@/lib/agent';
import { isAddress } from '@/lib/solana/base58';

export const EXAMPLES: readonly Agent[] = FIXTURES.map(agentFromFixture);

const plain = (text: string) => text.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();

/** Name or ticker by substring, mint only in full. A partial mint would match look-alikes. */
export function matches(agent: Agent, query: string): boolean {
  const raw = query.trim();
  if (!raw) return true;
  if (agent.manifest.mint === raw) return true;
  const q = plain(raw);
  const ticker = q.replace(/^\$/, '');
  if (!ticker) return true;
  return (!q.startsWith('$') && plain(agent.manifest.name).includes(q)) || plain(agent.manifest.symbol).includes(ticker);
}

export type QueryKind = 'empty' | 'text' | 'mint' | 'bad-address';

/** Tells a mint from a word, and from something that was meant to be an address but is not one. */
export function queryKind(query: string): QueryKind {
  const q = query.trim();
  if (!q) return 'empty';
  if (isAddress(q)) return 'mint';
  if (/^[A-Za-z0-9]{32,}$/.test(q)) return 'bad-address';
  if (/^[A-Za-z0-9]{24,31}$/.test(q) && /\d/.test(q) && /[a-z]/.test(q) && /[A-Z]/.test(q)) return 'bad-address';
  return 'text';
}

export const draftHref = (mint: string) => `/create?mint=${encodeURIComponent(mint)}`;

/** The compact window event keeps cmdk out of every page that only shows the hint. */
export const PALETTE_EVENT = 'localpad:palette';
export const openPalette = () => window.dispatchEvent(new Event(PALETTE_EVENT));
