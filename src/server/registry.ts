import type { PublishedAgent } from '@/lib/agent';
import { normalizeText, type Manifest, type PublicNetwork } from '@/lib/manifest';
import { isAddress } from '@/lib/solana/base58';
import { getDb, type Queryable } from './db';
import { ApiError } from './http';

export type AgentStatus = 'active' | 'delisted' | 'blocked';
export type RevisionRef = { revision: number; digest: string; createdAt: string };
export type PublicationProof = { digest: string; signature: string; signedMessage: string; creator: string; uri: string };
export type AgentDetail = { agent: PublishedAgent; proof: PublicationProof; revisions: RevisionRef[] };
export type AgentPage = { configured: boolean; agents: PublishedAgent[]; nextCursor: string | null };

type Row = {
  id: string | number; network: PublicNetwork; mint: string; creator: string; status: AgentStatus;
  revision: string | number; digest: string; uri: string; manifest: string; signature: string; signed_bytes: Uint8Array; created_at: Date;
};

const PAGE = 24;
const CURRENT = `select a.id, a.network, a.mint, a.creator, a.status, r.revision, r.digest, r.uri, r.manifest, r.signature, r.signed_bytes, r.created_at
  from agents a join revisions r on r.network = a.network and r.mint = a.mint and r.revision = a.current_revision`;

const toAgent = (r: Row): PublishedAgent => ({
  network: r.network, mint: r.mint, creator: r.creator, revision: Number(r.revision), digest: r.digest,
  manifest: JSON.parse(r.manifest) as Manifest, publishedAt: new Date(r.created_at).toISOString(), status: r.status === 'active' ? 'active' : 'delisted',
});

const unavailable = () => new ApiError(503, 'registry_unavailable', 'The registry did not answer. Try again in a moment.');

/** Active agents, newest first. An exact mint finds one agent. A shared ticker finds every agent that uses it. */
export async function listAgents(options: { q?: string; cursor?: string; network?: PublicNetwork }): Promise<AgentPage> {
  const db = await getDb().catch(() => { throw unavailable(); });
  if (!db) return { configured: false, agents: [], nextCursor: null };
  const q = normalizeText((options.q ?? '').slice(0, 64));
  const like = `%${q.replace(/^\$/, '').replace(/[\\%_]/g, '\\$&')}%`;
  const cursor = /^\d{1,18}$/.test(options.cursor ?? '') ? options.cursor : null;
  const { rows } = await db.query<Row>(
    `${CURRENT} where a.status = 'active'
       and ($1::text is null or a.network = $1)
       and ($2::bigint is null or a.id < $2::bigint)
       and case when $3::boolean then a.mint = $4 else a.name ilike $5 or a.symbol ilike $5 end
     order by a.id desc limit ${PAGE + 1}`,
    [options.network ?? null, cursor, isAddress(q), q, like],
  ).catch(() => { throw unavailable(); });
  const page = rows.slice(0, PAGE);
  return { configured: true, agents: page.map(toAgent), nextCursor: rows.length > PAGE ? String(page.at(-1)!.id) : null };
}

/** One agent with its proof, or its status when it is no longer shown. Null when the mint has no agent. */
export async function getAgentDetail(origin: string, network: PublicNetwork, mint: string, db?: Queryable): Promise<AgentDetail | { withdrawn: 'delisted' | 'blocked' } | null> {
  const source = db ?? await getDb().catch(() => { throw unavailable(); });
  if (!source) return null;
  try {
    const row = (await source.query<Row>(`${CURRENT} where a.network = $1 and a.mint = $2`, [network, mint])).rows[0];
    if (!row) return null;
    if (row.status !== 'active') return { withdrawn: row.status };
    const revisions = (await source.query<{ revision: string | number; digest: string; created_at: Date }>(
      'select revision, digest, created_at from revisions where network = $1 and mint = $2 order by revision desc limit 100', [network, mint])).rows;
    return {
      agent: toAgent(row),
      proof: { digest: row.digest, signature: row.signature, signedMessage: new TextDecoder().decode(row.signed_bytes), creator: row.creator, uri: `${origin}${row.uri}` },
      revisions: revisions.map((r) => ({ revision: Number(r.revision), digest: r.digest, createdAt: new Date(r.created_at).toISOString() })),
    };
  } catch (error) {
    throw db ? error : unavailable();
  }
}

export async function isBlocked(digest: string): Promise<boolean> {
  const db = await getDb().catch(() => { throw unavailable(); });
  return db ? (await db.query('select 1 from blocked_content where digest = $1', [digest])).count > 0 : false;
}
