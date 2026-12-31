import type { CreatorEvidence, UnprovenReason } from '@/lib/pump/types';
import { CREATE_ACCOUNTS, PUMP_PROGRAM, decodeCreate, mayhemState, metaplexMetadata } from '@/lib/pump/create-v2';
import { decodeBase58 } from '@/lib/solana/base58';
import type { Rpc } from '../rpc';

const REASONS: Record<UnprovenReason, string> = {
  no_creation: 'No official Pump creation was found for this mint.',
  history_too_long: 'This mint has too much history to find its creation from here.',
  archival_missing: 'The network no longer has the transaction that created this mint.',
  unsupported_version: 'The creation uses a transaction version LocalPad cannot check yet.',
  failed_transaction: 'The transaction that should have created this mint failed.',
  cpi_creation: 'This mint was created through another program, so its creator cannot be confirmed.',
  mint_not_signed: 'The mint did not sign its own creation.',
  creator_not_recorded: 'This coin was made before Pump recorded a creator, so its creator cannot be confirmed.',
  creator_not_signer: 'The creator named in the creation is not the wallet that signed it.',
  holder_reward: 'This coin gives its creator role to its holders, so no wallet can claim it.',
  unreadable: 'The creation of this mint could not be read.',
};

export const unproven = (reason: UnprovenReason): CreatorEvidence => ({ status: 'unproven', reason, message: REASONS[reason] });

type CompiledInstruction = { programIdIndex: number; accounts: number[]; data: string };
/** The part of getTransaction with encoding "json" that this check reads. */
export type RpcTransaction = {
  slot: number;
  blockTime?: number | null;
  version?: 'legacy' | number;
  meta: { err: unknown; innerInstructions?: { index: number; instructions: CompiledInstruction[] }[] | null; loadedAddresses?: { writable: string[]; readonly: string[] } | null } | null;
  transaction: { signatures: string[]; message: { accountKeys: string[]; header: { numRequiredSignatures: number }; instructions: CompiledInstruction[] } };
};

/**
 * Pure check of one finalized transaction. Proven only when the official program was called directly,
 * the mint and the user both signed, and the creator written into the coin is that same user.
 */
export function evaluateCreation(tx: RpcTransaction, mint: string): CreatorEvidence {
  try {
    if (![undefined, 'legacy', 0, 1].includes(tx.version)) return unproven('unsupported_version');
    if (!tx.meta) return unproven('archival_missing');
    const { accountKeys, header, instructions } = tx.transaction.message;
    const keys = [...accountKeys, ...(tx.meta.loadedAddresses?.writable ?? []), ...(tx.meta.loadedAddresses?.readonly ?? [])];
    const signed = new Set(accountKeys.slice(0, header.numRequiredSignatures));

    const creations = (list: CompiledInstruction[]) => list.flatMap((ix) => {
      if (keys[ix.programIdIndex] !== PUMP_PROGRAM) return [];
      const data = decodeBase58(ix.data);
      const args = data && decodeCreate(data);
      if (!args) return [];
      const slots = CREATE_ACCOUNTS[args.kind];
      return keys[ix.accounts[slots.mint]!] === mint ? [{ args, user: keys[ix.accounts[slots.user]!], complete: ix.accounts.length >= slots.count }] : [];
    });

    const direct = creations(instructions);
    const nested = creations((tx.meta.innerInstructions ?? []).flatMap((i) => i.instructions));
    if (!direct.length && !nested.length) return unproven('no_creation');
    if (tx.meta.err !== null) return unproven('failed_transaction');
    if (nested.length) return unproven('cpi_creation');
    const [creation] = direct;
    if (!creation || direct.length > 1 || !creation.complete || tx.transaction.signatures.length !== header.numRequiredSignatures) return unproven('unreadable');
    const { args, user } = creation;
    if (!signed.has(mint)) return unproven('mint_not_signed');
    if (!args.creator) return unproven('creator_not_recorded');
    if (args.holderReward) return unproven('holder_reward');
    if (!user || !signed.has(user) || args.creator !== user) return unproven('creator_not_signer');
    return {
      status: 'proven', mint, creator: user, signature: tx.transaction.signatures[0]!, slot: tx.slot,
      createdAt: tx.blockTime ? new Date(tx.blockTime * 1000).toISOString() : null, instruction: args.kind, name: args.name, symbol: args.symbol, uri: args.uri,
    };
  } catch {
    return unproven('unreadable');
  }
}

const PAGE = 1000;
const MAX_PAGES = 10;
const CANDIDATES = 5;

/** The oldest few successful signatures of an address, oldest first. */
async function oldestSignatures(rpc: Rpc, address: string, maxPages: number): Promise<{ signatures: string[]; complete: boolean }> {
  let before: string | undefined;
  let oldest: { signature: string; err: unknown }[] = [];
  for (let page = 0; page < maxPages; page++) {
    const list = await rpc<{ signature: string; err: unknown }[]>('getSignaturesForAddress', [address, { limit: PAGE, commitment: 'finalized', ...(before && { before }) }]);
    oldest = [...oldest, ...list.filter((s) => s.err === null)].slice(-CANDIDATES);
    if (list.length < PAGE) return { signatures: oldest.reverse().map((s) => s.signature), complete: true };
    before = list.at(-1)!.signature;
  }
  return { signatures: [], complete: false };
}

/**
 * Finds the creation of a mint. A mint can be created only once, so any finalized creation that passes the
 * check is the real one, whichever way it was found. `hint` is a signature somebody claims created it.
 */
export async function findCreatorEvidence(rpc: Rpc, mint: string, hint?: string | null): Promise<CreatorEvidence> {
  let worst: CreatorEvidence = unproven('no_creation');
  const check = async (signature: string): Promise<CreatorEvidence | null> => {
    const tx = await rpc<RpcTransaction | null>('getTransaction', [signature, { encoding: 'json', commitment: 'finalized', maxSupportedTransactionVersion: 1 }]);
    const evidence = tx ? evaluateCreation(tx, mint) : unproven('archival_missing');
    if (evidence.status === 'unproven' && ['no_creation', 'archival_missing', 'failed_transaction'].includes(evidence.reason)) {
      if (evidence.reason === 'archival_missing') worst = evidence;
      return null;
    }
    return evidence;
  };
  if (hint) {
    const found = await check(hint);
    if (found) return found;
    worst = unproven('no_creation');
  }
  // These two accounts are written when a coin is created and then hardly ever, so their history is short
  // even for a coin with millions of trades. The mint itself is the fallback.
  const creationOnly = await Promise.all([mayhemState(mint), metaplexMetadata(mint)]);
  const short = await Promise.all(creationOnly.map((address) => oldestSignatures(rpc, address, 1)));
  for (const signature of short.flatMap((s) => s.signatures)) {
    const found = await check(signature);
    if (found) return found;
  }
  const { signatures, complete } = await oldestSignatures(rpc, mint, MAX_PAGES);
  for (const signature of signatures) {
    const found = await check(signature);
    if (found) return found;
  }
  return complete ? worst : unproven('history_too_long');
}
