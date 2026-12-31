import type { Manifest, PublicNetwork } from './manifest';
import type { Fixture } from '@/fixtures';

/** Everything the interface needs to show and run an agent, wherever it came from. */
export type Agent = {
  /** Stable identity: `example:lyra`, `mainnet-beta:<mint>` or `draft:<id>`. Never the ticker. */
  key: string;
  source: 'example' | 'published' | 'draft';
  /** Picks the artwork or seeds the rosette. The mint for published agents, the fixture id for examples. */
  seed: string;
  href: string;
  manifestHref: string | null;
  job: string;
  manifest: Manifest;
  digest?: string;
  publishedAt?: string;
};

export function agentFromFixture(f: Fixture): Agent {
  return { key: `example:${f.id}`, source: 'example', seed: f.id, href: `/examples/${f.id}`, manifestHref: `/api/examples/${f.id}`, job: f.job, manifest: f.manifest };
}

export type PublishedAgent = { network: PublicNetwork; mint: string; creator: string; revision: number; digest: string; manifest: Manifest; publishedAt: string; status: 'active' | 'delisted' };

export function agentFromPublished(p: PublishedAgent): Agent {
  const query = p.network === 'mainnet-beta' ? '' : `?network=${p.network}`;
  return {
    key: `${p.network}:${p.mint}`, source: 'published', seed: p.mint, href: `/agent/${p.mint}${query}`,
    manifestHref: `/api/agents/${p.network}/${p.mint}`, job: p.manifest.role, manifest: p.manifest, digest: p.digest, publishedAt: p.publishedAt,
  };
}
