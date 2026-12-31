import { createPublicKey, verify } from 'node:crypto';
import { z } from 'zod';
import { canonicalize, manifestDigest, parsePublishable, sha256Hex, type PublicNetwork } from '@/lib/manifest';
import { sameBytes } from '@/lib/pump/bytes';
import { decodeBase58, encodeBase58 } from '@/lib/solana/base58';
import { APPROVAL_MINUTES, approvalExpiry, buildPublicationMessage } from '@/lib/publication-message';
import type { Session } from './auth';
import type { Db, Queryable } from './db';
import { ApiError } from './http';
import { findCreatorEvidence } from './pump/evidence';
import { getAgentDetail, type AgentDetail, type AgentStatus } from './registry';
import { getRpc } from './rpc';
import { contentPath, putContent } from './storage';

export const idempotencyKey = z.string().regex(/^[A-Za-z0-9_-]{16,64}$/);

/** The transaction that created a mint, when its creator names it. It is checked like one we found. */
export const creationSignature = z.string().regex(/^[1-9A-HJ-NP-Za-km-z]{64,88}$/);

export const publicationBody = z.strictObject({
  idempotencyKey,
  /** The revision this one replaces. 0 when the mint has no agent yet. */
  expectedRevision: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER - 1),
  manifest: z.unknown(),
  /** The approval text exactly as the wallet signed it. */
  signedMessage: z.string().max(2000),
  /** base58, 64 bytes. */
  signature: z.string().max(96),
  creationSignature: creationSignature.optional(),
});
export type PublicationBody = z.infer<typeof publicationBody>;

const SPKI_ED25519 = Buffer.from('302a300506032b6570032100', 'hex');

export function verifyEd25519(address: string, message: Uint8Array, signature: Uint8Array): boolean {
  const raw = decodeBase58(address);
  if (raw?.length !== 32 || signature.length !== 64) return false;
  try {
    return verify(null, message, createPublicKey({ key: Buffer.concat([SPKI_ED25519, raw]), format: 'der', type: 'spki' }), signature);
  } catch {
    return false;
  }
}

/** Same key and same body: the first answer again. Same key and another body: refused. */
async function replay(q: Queryable, owner: string, key: string, hash: string): Promise<AgentDetail | null> {
  const row = (await q.query<{ request_hash: string; response: AgentDetail }>('select request_hash, response from publication_requests where owner = $1 and idempotency_key = $2', [owner, key])).rows[0];
  if (row && row.request_hash !== hash) throw new ApiError(409, 'key_reused', 'That request was already used for something else. Review the agent and publish again.');
  return row?.response ?? null;
}

export async function publish(db: Db, origin: string, session: Session, body: PublicationBody): Promise<AgentDetail> {
  const parsed = parsePublishable(body.manifest);
  if (!parsed.ok) throw new ApiError(422, 'invalid_manifest', parsed.errors.join('. '));
  const { manifest } = parsed;
  const network = manifest.network as PublicNetwork;
  const mint = manifest.mint!;
  if (manifest.creator !== session.address || network !== session.network) throw new ApiError(403, 'not_creator', 'Sign in with the wallet and network named in this agent.');

  const hash = await sha256Hex(canonicalize({ ...body, manifest }));
  const earlier = await replay(db, session.address, body.idempotencyKey, hash);
  if (earlier) return earlier;

  if (manifest.revision !== body.expectedRevision + 1) throw new ApiError(422, 'bad_revision', 'The revision number does not follow the last one.');
  const digest = await manifestDigest(manifest);
  checkApproval(body, { origin, network, mint, digest, revision: manifest.revision }, session.address);

  // Checked before the slow work for a quick answer, and again by the update itself, which decides.
  const current = (await db.query<AgentState>(STATE, [network, mint])).rows[0];
  refuseIfMoved(current, body.expectedRevision);

  // A creation found before saves the slow search. It is still fetched and checked again.
  const known = await db.query<{ signature: string }>(
    `select creation_signature as signature from revisions where network = $1 and mint = $2 and revision = 1
     union all select tx_signature from launches where network = $1 and mint = $2 and tx_signature is not null limit 1`, [network, mint]);
  const evidence = await findCreatorEvidence(getRpc(network), mint, known.rows[0]?.signature ?? body.creationSignature);
  if (evidence.status !== 'proven') throw new ApiError(403, 'creator_unproven', `${evidence.message} You can keep the draft on this device.`);
  if (evidence.creator !== session.address) throw new ApiError(403, 'not_creator', 'Another wallet created this mint. Holding its tokens does not give edit rights.');

  const text = canonicalize(manifest);
  const uri = contentPath(await putContent(new TextEncoder().encode(text)));

  return db.tx(async (q) => {
    // A repeat of this request waits here until the first one commits, then returns its answer.
    const claim = await q.query("insert into publication_requests (owner, idempotency_key, request_hash, response) values ($1, $2, $3, 'null') on conflict do nothing", [session.address, body.idempotencyKey, hash]);
    if (!claim.count) return (await replay(q, session.address, body.idempotencyKey, hash))!;

    const moved = body.expectedRevision === 0
      ? await q.query('insert into agents (network, mint, creator, name, symbol, current_revision) values ($1, $2, $3, $4, $5, 1) on conflict do nothing', [network, mint, session.address, manifest.name, manifest.symbol])
      : await q.query(
        `update agents set current_revision = $6, name = $4, symbol = $5, updated_at = now()
         where network = $1 and mint = $2 and creator = $3 and current_revision = $7 and status = 'active'`,
        [network, mint, session.address, manifest.name, manifest.symbol, manifest.revision, body.expectedRevision]);
    if (!moved.count) {
      refuseIfMoved((await q.query<AgentState>(STATE, [network, mint])).rows[0], body.expectedRevision);
      throw new ApiError(403, 'not_creator', 'This agent belongs to another wallet.');
    }
    await q.query(
      `insert into revisions (network, mint, revision, digest, uri, manifest, signature, signed_bytes, creation_signature) values ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [network, mint, manifest.revision, digest, uri, text, body.signature, Buffer.from(body.signedMessage), evidence.signature]);
    const detail = (await getAgentDetail(origin, network, mint, q)) as AgentDetail;
    await q.query('update publication_requests set response = $3 where owner = $1 and idempotency_key = $2', [session.address, body.idempotencyKey, JSON.stringify(detail)]);
    return detail;
  });
}

type AgentState = { current_revision: string | number; status: AgentStatus };
const STATE = 'select current_revision, status from agents where network = $1 and mint = $2';

function refuseIfMoved(agent: AgentState | undefined, expected: number): void {
  if (agent && agent.status !== 'active') throw new ApiError(410, 'delisted', 'This agent was removed from LocalPad and cannot be updated.');
  const revision = Number(agent?.current_revision ?? 0);
  if (revision !== expected) throw new ApiError(409, 'stale_revision', `Revision ${revision} is already published. Load it, check your changes against it, and publish again.`);
}

function checkApproval(body: PublicationBody, approval: { origin: string; network: PublicNetwork; mint: string; digest: string; revision: number }, address: string): void {
  const expiresAt = approvalExpiry(body.signedMessage);
  const signed = new TextEncoder().encode(body.signedMessage);
  if (!expiresAt || !sameBytes(new TextEncoder().encode(buildPublicationMessage({ ...approval, expiresAt })), signed)) {
    throw new ApiError(422, 'approval_mismatch', 'The approval does not match this agent. Review it and approve it again.');
  }
  const left = Date.parse(expiresAt) - Date.now();
  // One spare minute covers a computer clock that runs slightly ahead.
  if (!(left > 0) || left > (APPROVAL_MINUTES + 1) * 60_000) throw new ApiError(422, 'approval_expired', 'The approval has expired. Approve it again.');
  const signature = decodeBase58(body.signature);
  if (!signature || encodeBase58(signature) !== body.signature || !verifyEd25519(address, signed, signature)) throw new ApiError(422, 'bad_signature', 'The signature does not belong to this wallet and agent.');
}
