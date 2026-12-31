import { z } from 'zod';
import { canonicalize, manifestDigest, normalizeText, parsePublishable, sha256Hex, type PublicNetwork } from '@/lib/manifest';
import { toBase64 } from '@/lib/pump/bytes';
import { PUMP_PROGRAM, TOKEN_2022_PROGRAM, createLimitProblems, createV2Accounts } from '@/lib/pump/create-v2';
import { inspectCreateV2 } from '@/lib/pump/inspect';
import { parseTransaction } from '@/lib/pump/transaction';
import type { LaunchCost, LaunchStatus, PreparedLaunch } from '@/lib/pump/types';
import type { Session } from './auth';
import type { Db } from './db';
import { ApiError } from './http';
import type { RpcAccount } from './mint';
import { idempotencyKey } from './publish';
import { buildCreateV2 } from './pump/create';
import { findCreatorEvidence } from './pump/evidence';
import { getRpc, type Rpc } from './rpc';
import { DIGEST, contentPath, putContent } from './storage';

const link = z.url({ protocol: /^https$/ }).max(200);

export const prepareBody = z.strictObject({
  idempotencyKey,
  /** The first revision, for the mint key the browser just made. Name and symbol come from here. */
  manifest: z.unknown(),
  description: z.string().max(500),
  /** From POST /api/assets. */
  imageDigest: z.string().regex(DIGEST),
  links: z.strictObject({ twitter: link.optional(), telegram: link.optional() }),
});
export type PrepareBody = z.infer<typeof prepareBody>;

type LaunchRow = {
  owner: string; network: PublicNetwork; mint: string; request_hash: string; name: string; symbol: string; metadata_uri: string;
  state: 'reserved' | 'prepared' | 'confirmed'; prepared: PreparedLaunch | null; last_valid_block_height: string | number | null; tx_signature: string | null;
};

/** Blocks left on a prepared transaction for it to be worth offering again. About 12 seconds. */
const MIN_BLOCKS_LEFT = 30;

export async function prepareLaunch(db: Db, origin: string, session: Session, body: PrepareBody): Promise<PreparedLaunch> {
  const parsed = parsePublishable(body.manifest);
  if (!parsed.ok) throw new ApiError(422, 'invalid_manifest', parsed.errors.join('. '));
  const { manifest } = parsed;
  const network = manifest.network as PublicNetwork;
  const mint = manifest.mint!;
  const { name, symbol } = manifest;
  if (manifest.creator !== session.address || network !== session.network) throw new ApiError(403, 'not_creator', 'Sign in with the wallet and network named in this agent.');
  if (manifest.revision !== 1) throw new ApiError(422, 'bad_revision', 'A new token starts at revision 1.');
  if (network === 'mainnet-beta' && !origin.startsWith('https://')) throw new ApiError(503, 'origin_not_public', 'This site has no public address to put in the token yet.');
  const rpc = getRpc(network);

  const image = await db.query('select 1 from assets where digest = $1 and owner = $2', [body.imageDigest, session.address]);
  if (!image.count) throw new ApiError(422, 'unknown_image', 'Upload the image again.');
  const website = `${origin}/agent/${mint}${network === 'mainnet-beta' ? '' : `?network=${network}`}`;
  const metadata = canonicalize({
    name, symbol, description: normalizeText(body.description), image: `${origin}${contentPath(body.imageDigest)}`,
    showName: true, createdOn: origin, website, ...body.links,
  });
  const metadataBytes = new TextEncoder().encode(metadata);
  const metadataUri = `${origin}${contentPath(await sha256Hex(metadataBytes))}`;
  const tooLong = createLimitProblems({ name, symbol, uri: metadataUri });
  if (tooLong.length) throw new ApiError(422, 'too_long', tooLong.join(' '));

  const hash = await sha256Hex(canonicalize({ manifest: await manifestDigest(manifest), metadata: metadataUri }));
  const row = await reserve(db, session.address, body.idempotencyKey, { network, mint, hash, name, symbol, metadataUri });
  await requireNewMint(rpc, mint);

  if (row.prepared) {
    const height = await rpc<number>('getBlockHeight', [{ commitment: 'confirmed' }]);
    if (height + MIN_BLOCKS_LEFT <= Number(row.last_valid_block_height)) return row.prepared;
    // Otherwise a fresh transaction for the same mint. Even if both reached the chain, a mint can be created only once.
  }

  await putContent(metadataBytes);
  const latest = (await rpc<{ value: { blockhash: string; lastValidBlockHeight: number } }>('getLatestBlockhash', [{ commitment: 'confirmed' }])).value;
  const wire = await buildCreateV2({ mint, user: session.address, name, symbol, uri: metadataUri, blockhash: latest.blockhash });
  const inspection = await inspectCreateV2(wire, { mint, user: session.address, creator: session.address, name, symbol, uri: metadataUri });
  if (!inspection.ok) throw new ApiError(500, 'inspection_failed', `The transaction did not pass our own check, so it was not offered. ${inspection.problems[0]}.`);

  const prepared: PreparedLaunch = {
    network, mint, creator: session.address, name, symbol, metadataUri, website, transaction: toBase64(wire), ...latest,
    costs: await simulate(rpc, wire, mint, session.address),
  };
  await db.query(
    `update launches set state = 'prepared', prepared = $3, last_valid_block_height = $4, updated_at = now() where owner = $1 and idempotency_key = $2 and state <> 'confirmed' and coalesce(last_valid_block_height, 0) <= $4`,
    [session.address, body.idempotencyKey, JSON.stringify(prepared), latest.lastValidBlockHeight]);
  return prepared;
}

async function reserve(db: Db, owner: string, key: string, r: { network: PublicNetwork; mint: string; hash: string; name: string; symbol: string; metadataUri: string }): Promise<LaunchRow> {
  await db.query(
    `insert into launches (owner, idempotency_key, network, mint, request_hash, name, symbol, metadata_uri) values ($1, $2, $3, $4, $5, $6, $7, $8) on conflict do nothing`,
    [owner, key, r.network, r.mint, r.hash, r.name, r.symbol, r.metadataUri]);
  const row = (await db.query<LaunchRow>('select * from launches where owner = $1 and idempotency_key = $2', [owner, key])).rows[0];
  if (!row) throw new ApiError(409, 'mint_reserved', 'This mint is already reserved. Start again with a new one.');
  if (row.request_hash !== r.hash) throw new ApiError(409, 'key_reused', 'The token changed since it was prepared. Start a new launch to use the new details.');
  if (row.state === 'confirmed') throw mintExists();
  return row;
}

const mintExists = () => new ApiError(409, 'mint_exists', 'This token already exists, so it was not prepared again. Publish its agent instead.');

async function requireNewMint(rpc: Rpc, mint: string): Promise<void> {
  const { value } = await rpc<{ value: (RpcAccount | null)[] }>('getMultipleAccounts', [[PUMP_PROGRAM, TOKEN_2022_PROGRAM, mint], { encoding: 'base64', commitment: 'confirmed', dataSlice: { offset: 0, length: 0 } }]);
  const [pump, token, existing] = value;
  if (!pump?.executable || !token?.executable) throw new ApiError(503, 'pump_missing', 'Pump is not available on this network.');
  if (existing) throw mintExists();
}

type Simulation = { context: { slot: number }; value: { err: unknown; fee?: number | null; preBalances?: number[] | null; postBalances?: number[] | null } };

const PUMP_ERRORS: Record<number, string> = { 6043: 'Pump says the name is too long.', 6044: 'Pump says the symbol is too long.', 6045: 'Pump says the metadata link is too long.', 6046: 'Pump has paused new tokens.' };

/** Every number comes from the simulated balances. If the simulation fails or is incomplete, nothing is offered. */
async function simulate(rpc: Rpc, wire: Uint8Array, mint: string, user: string): Promise<PreparedLaunch['costs']> {
  const { context, value } = await rpc<Simulation>('simulateTransaction', [toBase64(wire), { encoding: 'base64', commitment: 'confirmed', sigVerify: false }]);
  const failed = (message: string) => new ApiError(422, 'simulation_failed', `A test run of this launch failed, so nothing was offered to sign. ${message}`.trim());
  if (value.err) {
    const code = /"Custom":(\d+)/.exec(JSON.stringify(value.err))?.[1];
    // Code 1 comes from the System program: the wallet cannot cover the deposits.
    if (code === '1' || /InsufficientFunds|AccountNotFound|InvalidAccountForFee/.test(JSON.stringify(value.err))) throw failed('This wallet does not hold enough SOL.');
    throw failed(PUMP_ERRORS[Number(code)] ?? '');
  }
  const { keys } = parseTransaction(wire);
  const { fee, preBalances: before, postBalances: after } = value;
  if (typeof fee !== 'number' || before?.length !== keys.length || after?.length !== keys.length) throw failed('The network did not report the costs.');

  const labels = new Map((await createV2Accounts(mint, user)).map((s) => [s.address, s.label]));
  const items: LaunchCost[] = [{ kind: 'network_fee', label: 'Solana network fee', address: null, lamports: fee }];
  keys.forEach((address, i) => {
    const lamports = after[i]! - before[i]!;
    if (address === user || lamports <= 0) return;
    const label = labels.get(address) ?? 'Account';
    items.push(before[i] === 0 ? { kind: 'account_deposit', label: `${label} deposit`, address, lamports } : { kind: 'program_charge', label: `Paid to ${label.toLowerCase()}`, address, lamports });
  });
  const wallet = keys.indexOf(user);
  const totalLamports = before[wallet]! - after[wallet]!;
  if (items.reduce((n, i) => n + i.lamports, 0) !== totalLamports) throw failed('The costs do not add up.');
  return { items, totalLamports, balanceLamports: before[wallet]!, slot: context.slot, simulatedAt: new Date().toISOString() };
}

/** Looks at the finalized chain, never at what the browser claims. Safe to call any number of times. */
export async function confirmLaunch(db: Db, session: Session, target: { network: PublicNetwork; mint: string; signature?: string | undefined }): Promise<LaunchStatus> {
  const { network, mint } = target;
  const row = (await db.query<LaunchRow>('select * from launches where network = $1 and mint = $2 and owner = $3', [network, mint, session.address])).rows[0];
  if (!row) throw new ApiError(404, 'unknown_launch', 'No launch was prepared for this mint with this wallet.');
  const published = async () => (await db.query('select 1 from agents where network = $1 and mint = $2', [network, mint])).count > 0;
  if (row.state === 'confirmed') return { state: 'confirmed', mint, signature: row.tx_signature, published: await published() };

  const rpc = getRpc(network);
  // Read before the search: if the deadline has passed by now and the search finds nothing, nothing can land later.
  const height = await rpc<number>('getBlockHeight', [{ commitment: 'finalized' }]);
  const { value: account } = await rpc<{ value: RpcAccount | null }>('getAccountInfo', [mint, { encoding: 'base64', commitment: 'finalized', dataSlice: { offset: 0, length: 0 } }]);
  if (!account) {
    const expired = row.last_valid_block_height !== null && height > Number(row.last_valid_block_height);
    return { state: expired ? 'expired' : 'pending', mint, signature: null, published: false };
  }
  const evidence = await findCreatorEvidence(rpc, mint, target.signature);
  if (evidence.status !== 'proven') {
    // The account is final but its history can lag behind it on the RPC node.
    const lagging = evidence.reason === 'no_creation' || evidence.reason === 'archival_missing';
    return { state: lagging ? 'pending' : 'mismatch', mint, signature: null, published: false };
  }
  const { creator, name, symbol, uri, signature } = evidence;
  if (creator !== row.owner || name !== row.name || symbol !== row.symbol || uri !== row.metadata_uri) return { state: 'mismatch', mint, signature, published: false };
  await db.query("update launches set state = 'confirmed', tx_signature = $3, updated_at = now() where network = $1 and mint = $2 and state <> 'confirmed'", [network, mint, signature]);
  return { state: 'confirmed', mint, signature, published: await published() };
}
