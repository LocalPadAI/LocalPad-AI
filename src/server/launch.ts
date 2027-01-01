import { z } from 'zod';
import { canonicalize, parseToken, sha256Hex, type PublicNetwork } from '@/lib/manifest';
import { fromBase64, toBase64 } from '@/lib/pump/bytes';
import { MAX_UNITS, maxPrice, type ComputeBudget } from '@/lib/pump/budget';
import { MAYHEM_PROGRAM, PUMP_PROGRAM, TOKEN_2022_PROGRAM, createLimitProblems, createV2Accounts } from '@/lib/pump/create-v2';
import { inspectCreateV2 } from '@/lib/pump/inspect';
import { tokenMetadata } from '@/lib/pump/metadata';
import { programAddress } from '@/lib/pump/pda';
import { parseTransaction, sameMessage, transactionId, type WireTransaction } from '@/lib/pump/transaction';
import type { LaunchCost, LaunchStatus, OpenLaunch, PreparedLaunch, SubmittedLaunch, UnprovenReason } from '@/lib/pump/types';
import type { Session } from './auth';
import type { Db } from './db';
import { getConfig } from './config';
import { ApiError, parseTarget } from './http';
import type { RpcAccount } from './mint';
import { idempotencyKey, verifyEd25519 } from './publish';
import { buildCreateV2 } from './pump/create';
import { findCreatorEvidence } from './pump/evidence';
import { getRpc, type Rpc } from './rpc';
import { DIGEST, getContent, putContent } from './storage';

const link = z.url({ protocol: /^https$/ }).max(200);

export const prepareBody = z.strictObject({
  idempotencyKey,
  network: z.string(),
  /** The address of the key the browser just made. */
  mint: z.string(),
  name: z.string().max(200),
  symbol: z.string().max(200),
  description: z.string().max(500),
  /** From POST /api/assets. */
  imageDigest: z.string().regex(DIGEST),
  links: z.strictObject({ twitter: link.optional(), telegram: link.optional() }),
  /** The latest launch this page knows of, from GET /api/launch/open. */
  after: z.string().max(64).nullable(),
});
export type PrepareBody = z.infer<typeof prepareBody>;

type LaunchRow = {
  owner: string; network: PublicNetwork; mint: string; request_hash: string; name: string; symbol: string; metadata_uri: string;
  state: 'reserved' | 'prepared' | 'sent' | 'expired' | 'failed' | 'confirmed'; prepared: PreparedLaunch | null;
  last_valid_block_height: string | number | null; tx_signature: string | null; signed_transaction: string | null; previous: string | null;
};

/** Blocks left on a prepared transaction for it to be worth offering again. About 12 seconds. */
const MIN_BLOCKS_LEFT = 30;

export async function prepareLaunch(db: Db, origin: string, session: Session, body: PrepareBody): Promise<PreparedLaunch> {
  const { network, mint } = parseTarget(body);
  const token = parseToken(body);
  if (!token.ok) throw new ApiError(422, 'invalid_token', token.errors.join('. '));
  const { name, symbol } = token;
  if (network !== session.network) throw new ApiError(403, 'wrong_network', 'Sign in on the network this token is for.');
  if (network === 'mainnet-beta' && !origin.startsWith('https://')) throw new ApiError(503, 'origin_not_public', 'This site has no public address to put in the token yet.');
  const rpc = getRpc(network);

  const image = await db.query('select 1 from assets where digest = $1 and owner = $2', [body.imageDigest, session.address]);
  if (!image.count) throw new ApiError(422, 'unknown_image', 'Upload the image again.');
  const { bytes: metadataBytes, uri: metadataUri, website } = await tokenMetadata(origin, { ...body, network, mint, name, symbol });
  const tooLong = createLimitProblems({ name, symbol, uri: metadataUri });
  if (tooLong.length) throw new ApiError(422, 'too_long', tooLong.join(' '));

  const hash = await sha256Hex(canonicalize({ network, mint, metadata: metadataUri }));
  await requireNothingOnItsWay(db, session.address, network);
  // A token that appeared since the page looked is shown first. Otherwise someone could pay for a second by mistake.
  if ((await latestLaunch(db, session.address, network, mint)) !== body.after) throw unseen();
  const row = await reserve(db, session.address, body.idempotencyKey, { network, mint, hash, name, symbol, metadataUri, imageDigest: body.imageDigest });
  // From here on the row protects the image. Before it, a clean-up could have taken it.
  if (!(await getContent(body.imageDigest))) throw new ApiError(422, 'unknown_image', 'Upload the image again.');
  await requireNewMint(rpc, mint);

  if (row.prepared && row.state === 'prepared' && row.previous === body.after) {
    const height = await rpc<number>('getBlockHeight', [{ commitment: 'confirmed' }]);
    if (height + MIN_BLOCKS_LEFT <= Number(row.last_valid_block_height)) return row.prepared;
    // Otherwise a fresh transaction for the same mint. Even if both reached the chain, a mint can be created only once.
  }

  await putContent(metadataBytes);
  const latest = (await rpc<{ value: { blockhash: string; lastValidBlockHeight: number } }>('getLatestBlockhash', [{ commitment: 'confirmed' }])).value;
  const input = { mint, user: session.address, name, symbol, uri: metadataUri, blockhash: latest.blockhash };
  // The first run measures the work, so the transaction can ask for that much and bid for it.
  const wire = await buildCreateV2({ ...input, budget: await chooseBudget(rpc, network, (await simulate(rpc, await buildCreateV2(input), mint, session.address)).units) });
  const inspection = await inspectCreateV2(wire, { mint, user: session.address, creator: session.address, name, symbol, uri: metadataUri });
  if (!inspection.ok) throw new ApiError(500, 'inspection_failed', `The transaction did not pass our own check, so it was not offered. ${inspection.problems[0]}.`);

  const prepared: PreparedLaunch = {
    network, mint, creator: session.address, name, symbol, metadataUri, website, transaction: toBase64(wire), ...latest,
    costs: (await simulate(rpc, wire, mint, session.address)).costs,
  };
  const saved = await db.query(
    `update launches set state = 'prepared', prepared = $3, last_valid_block_height = $4, tx_signature = null, signed_transaction = null, previous = $5, updated_at = now()
     where owner = $1 and idempotency_key = $2 and state not in ('sent', 'confirmed') and coalesce(last_valid_block_height, 0) <= $4`,
    [session.address, body.idempotencyKey, JSON.stringify(prepared), latest.lastValidBlockHeight, body.after]);
  if (!saved.count) throw new ApiError(409, 'launch_changed', 'This launch moved on in another tab. Connect your wallet again to see where it is.');
  return prepared;
}

async function reserve(db: Db, owner: string, key: string, r: { network: PublicNetwork; mint: string; hash: string; name: string; symbol: string; metadataUri: string; imageDigest: string }): Promise<LaunchRow> {
  await db.query(
    `insert into launches (owner, idempotency_key, network, mint, request_hash, name, symbol, metadata_uri, image_digest) values ($1, $2, $3, $4, $5, $6, $7, $8, $9) on conflict do nothing`,
    [owner, key, r.network, r.mint, r.hash, r.name, r.symbol, r.metadataUri, r.imageDigest]);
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

type Simulation = { context: { slot: number }; value: { err: unknown; unitsConsumed?: number | null; fee?: number | null; preBalances?: number[] | null; postBalances?: number[] | null } };

const PUMP_ERRORS: Record<number, string> = { 6043: 'Pump says the name is too long.', 6044: 'Pump says the symbol is too long.', 6045: 'Pump says the metadata link is too long.', 6046: 'Pump has paused new tokens.' };

/** Every number comes from the simulated balances. If the simulation fails or is incomplete, nothing is offered. */
async function simulate(rpc: Rpc, wire: Uint8Array, mint: string, user: string): Promise<{ costs: PreparedLaunch['costs']; units: number }> {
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
  return { costs: { items, totalLamports, balanceLamports: before[wallet]!, slot: context.slot, simulatedAt: new Date().toISOString() }, units: value.unitsConsumed ?? MAX_UNITS };
}

/** Millionths of a lamport for each unit. A bid of zero is often left behind when mainnet is busy. */
const MAINNET_FLOOR = 20_000n;

/** Bids what three quarters of recent blocks would have accepted, within the limit the browser enforces too. */
async function chooseBudget(rpc: Rpc, network: PublicNetwork, used: number): Promise<ComputeBudget> {
  const units = Math.min(MAX_UNITS, Math.ceil(used * 1.25) + 1000);
  const contested = await programAddress(MAYHEM_PROGRAM, 'sol-vault'); // the one account every launch writes to
  const recent = await rpc<{ prioritizationFee: number }[]>('getRecentPrioritizationFees', [[contested]]).catch(() => []);
  const sorted = recent.map((r) => r.prioritizationFee).sort((a, b) => a - b);
  const market = BigInt(sorted[Math.floor(sorted.length * 0.75)] ?? 0);
  const wanted = network === 'mainnet-beta' && market < MAINNET_FLOOR ? MAINNET_FLOOR : market;
  const most = maxPrice(units);
  return { units, price: wanted > most ? most : wanted };
}

/** Both signatures must be there and must be right, so nothing broken or half signed is ever recorded or sent. */
const fullySigned = (t: WireTransaction) =>
  t.signatures.length === t.header.signers && t.signatures.every((signature, i) => verifyEd25519(t.keys[i]!, t.message, signature));

/**
 * Sends a launch. It accepts only the exact message this server prepared and tested for this wallet, and
 * writes the signature down before sending, so a crash or a lost answer can always be settled on chain.
 */
export async function submitLaunch(db: Db, session: Session, target: { network: PublicNetwork; mint: string; transaction: string }): Promise<SubmittedLaunch> {
  const { network, mint } = target;
  const row = (await db.query<LaunchRow>('select * from launches where network = $1 and mint = $2 and owner = $3', [network, mint, session.address])).rows[0];
  if (!row?.prepared) throw new ApiError(404, 'unknown_launch', 'No launch was prepared for this mint with this wallet.');
  if (row.state === 'confirmed') return { mint, signature: row.tx_signature!, accepted: true };
  const outdated = () => new ApiError(409, 'outdated', 'The launch was prepared again since you signed. Check the costs and sign the new one.');
  const expected = fromBase64(row.prepared.transaction)!;
  const wire = fromBase64(target.transaction);
  if (!wire || !sameMessage(expected, wire) || !['prepared', 'sent'].includes(row.state)) throw outdated();
  const signature = transactionId(wire);
  if (!signature || !fullySigned(parseTransaction(wire))) throw new ApiError(422, 'bad_signature', 'The transaction is not signed by this wallet and the new mint.');

  const rpc = getRpc(network);
  if (row.state === 'prepared') {
    const height = await rpc<number>('getBlockHeight', [{ commitment: 'confirmed' }]);
    if (height > Number(row.last_valid_block_height)) throw new ApiError(409, 'launch_expired', 'This took longer than Solana allows, so nothing was sent. Check the costs and sign again.');
  }
  const { count } = await db.query(
    `update launches set state = 'sent', signed_transaction = $4, tx_signature = $5, sent_at = case when state = 'sent' then sent_at else now() end, updated_at = now()
     where network = $1 and mint = $2 and owner = $3 and state in ('prepared', 'sent') and prepared->>'transaction' = $6`,
    [network, mint, session.address, toBase64(wire), signature, row.prepared.transaction],
  ).catch((error: { code?: string }) => { throw error.code === '23505' ? unseen() : error; });
  if (!count) throw outdated();
  // A refusal is not proof that it can't land, because the browser holds the same signed bytes. The chain decides.
  const accepted = await rpc<string>('sendTransaction', [toBase64(wire), { encoding: 'base64', preflightCommitment: 'confirmed', maxRetries: 5 }]).then(() => true, () => false);
  return { mint, signature, accepted };
}

const onItsWay = () => new ApiError(409, 'launch_on_its_way', 'This wallet already has a launch on its way. Connect it again to see where it is, and wait for it before starting another.');

const unseen = () => new ApiError(409, 'launch_unseen', 'This wallet has another launch that this page didn’t know about, so nothing was sent. Connect the wallet again to see it.');

/** The newest launch that is on its way or became a token, other than this one. */
async function latestLaunch(db: Db, owner: string, network: PublicNetwork, except = ''): Promise<string | null> {
  return (await db.query<{ mint: string }>(
    "select mint from launches where owner = $1 and network = $2 and mint <> $3 and state in ('sent', 'confirmed') order by sent_at desc nulls last, updated_at desc limit 1", [owner, network, except])).rows[0]?.mint ?? null;
}

/** Settles every earlier launch first. Only one that can't land any more makes room for the next. */
async function requireNothingOnItsWay(db: Db, owner: string, network: PublicNetwork): Promise<void> {
  const { rows } = await db.query<LaunchRow>("select * from launches where owner = $1 and network = $2 and state = 'sent'", [owner, network]);
  for (const row of rows) if ((await settle(db, row)).state === 'pending') throw onItsWay();
}

/** `launch` still needs its agent. `latest` is what a new launch has to name, so nobody starts one without having been told. */
export async function openLaunch(db: Db, session: Session): Promise<{ launch: OpenLaunch | null; latest: string | null }> {
  const latest = await latestLaunch(db, session.address, session.network);
  const row = (await db.query<LaunchRow>(
    `select l.* from launches l where l.owner = $1 and l.network = $2 and l.state in ('sent', 'confirmed')
       and not exists (select 1 from agents a where a.network = l.network and a.mint = l.mint)
     order by l.state = 'sent' desc, l.updated_at desc limit 1`, [session.address, session.network])).rows[0];
  return { latest, launch: row ? { network: row.network, mint: row.mint, name: row.name, symbol: row.symbol, state: row.state as OpenLaunch['state'], signature: row.tx_signature! } : null };
}

/** Looks at the finalized chain, never at what the browser claims. Safe to call any number of times. */
export async function confirmLaunch(db: Db, session: Session, target: { network: PublicNetwork; mint: string; signature?: string | undefined }): Promise<LaunchStatus> {
  const { network, mint } = target;
  const row = (await db.query<LaunchRow>('select * from launches where network = $1 and mint = $2 and owner = $3', [network, mint, session.address])).rows[0];
  if (!row) throw new ApiError(404, 'unknown_launch', 'No launch was prepared for this mint with this wallet.');
  const status = await settle(db, row, target.signature);
  const published = status.state === 'confirmed' && (await db.query('select 1 from agents where network = $1 and mint = $2', [network, mint])).count > 0;
  return { ...status, published };
}

const WRONG_CREATION = new Set<UnprovenReason>(['cpi_creation', 'mint_not_signed', 'creator_not_recorded', 'creator_not_signer', 'holder_reward']);

async function settle(db: Db, row: LaunchRow, hint?: string): Promise<LaunchStatus> {
  const { network, mint } = row;
  const answer = (state: LaunchStatus['state'], signature: string | null = null): LaunchStatus => ({ state, mint, signature, published: false });
  if (row.state === 'confirmed') return answer('confirmed', row.tx_signature);
  /** Only ends the attempt that was looked at. A newer one in the same row is left alone. */
  const end = (state: 'expired' | 'failed') => db.query(
    "update launches set state = $3, updated_at = now() where network = $1 and mint = $2 and state = 'sent' and tx_signature = $4", [network, mint, state, row.tx_signature]);

  const rpc = getRpc(network);
  // Read before the search: if the deadline has passed by now and the search finds nothing, nothing can land later.
  // The slot goes with the next reads, so a node that is behind answers with an error and not with "not there".
  const { blockHeight, absoluteSlot } = await rpc<{ blockHeight: number; absoluteSlot: number }>('getEpochInfo', [{ commitment: 'finalized' }]);
  const { value: account } = await rpc<{ value: RpcAccount | null }>('getAccountInfo', [mint, { encoding: 'base64', commitment: 'finalized', minContextSlot: absoluteSlot, dataSlice: { offset: 0, length: 0 } }]);
  if (!account) {
    if (row.state === 'failed') return answer('failed', row.tx_signature); // it cost a fee, so it must never read as expired
    const sent = row.state === 'sent' && row.tx_signature && row.signed_transaction ? { signature: row.tx_signature, wire: row.signed_transaction } : null;
    if (sent) {
      const { value: [status] } = await rpc<{ value: ({ err: unknown; confirmationStatus?: string | null } | null)[] }>('getSignatureStatuses', [[sent.signature], { searchTransactionHistory: true }]);
      if (status?.err && status.confirmationStatus === 'finalized') {
        await end('failed');
        return answer('failed', sent.signature);
      }
    }
    if (row.last_valid_block_height !== null && blockHeight > Number(row.last_valid_block_height)) {
      await end('expired');
      return answer('expired');
    }
    // Nodes drop transactions when they are busy. The same signed bytes can only ever land once. The node tests
    // them again first, so a launch that would fail now isn't sent just to cost a fee.
    const { broadcast, broadcastNetworks } = getConfig();
    if (sent && broadcast && broadcastNetworks.includes(network)) await rpc('sendTransaction', [sent.wire, { encoding: 'base64', preflightCommitment: 'confirmed', maxRetries: 0 }]).catch(() => {});
    return answer('pending', sent?.signature ?? null);
  }
  const evidence = await findCreatorEvidence(rpc, mint, row.tx_signature ?? hint);
  if (evidence.status !== 'proven') {
    // The account is final, but the node may not find or read its creation. Only a creation that was read and is
    // wrong ends the launch. "Can't tell" must never send someone off to pay for another token.
    const lagging = !WRONG_CREATION.has(evidence.reason);
    if (!lagging) await end('failed');
    return answer(lagging ? 'pending' : 'mismatch');
  }
  const { creator, name, symbol, uri, signature } = evidence;
  if (creator !== row.owner || name !== row.name || symbol !== row.symbol || uri !== row.metadata_uri) {
    await end('failed');
    return answer('mismatch', signature);
  }
  // One that reached the chain without us was never in the line of launches, so it gets a name that no launch can follow.
  await db.query("update launches set state = 'confirmed', tx_signature = $3, previous = case when state = 'sent' then previous else 'self:' || mint end, sent_at = coalesce(sent_at, now()), updated_at = now() where network = $1 and mint = $2 and state <> 'confirmed'", [network, mint, signature]);
  return answer('confirmed', signature);
}
