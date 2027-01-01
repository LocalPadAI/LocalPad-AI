import type { PublicNetwork } from '@/lib/manifest';

export type UnprovenReason =
  | 'no_creation' | 'history_too_long' | 'archival_missing' | 'unsupported_version' | 'failed_transaction' | 'cpi_creation'
  | 'mint_not_signed' | 'creator_not_recorded' | 'creator_not_signer' | 'holder_reward' | 'unreadable';

/** Authorship, not endorsement: it shows who signed the creation of a mint, never that anyone vouches for it. */
export type CreatorEvidence =
  | { status: 'proven'; mint: string; creator: string; signature: string; slot: number; createdAt: string | null; instruction: 'create' | 'create_v2'; name: string; symbol: string; uri: string }
  | { status: 'unproven'; reason: UnprovenReason; message: string };

export type LaunchCost = { kind: 'network_fee' | 'account_deposit' | 'program_charge'; label: string; address: string | null; lamports: number };

export type PreparedLaunch = {
  network: PublicNetwork;
  mint: string;
  creator: string;
  name: string;
  symbol: string;
  metadataUri: string;
  website: string;
  /** Unsigned wire transaction, base64. Inspect it before anyone signs. */
  transaction: string;
  blockhash: string;
  lastValidBlockHeight: number;
  /** From a simulation on the chosen network, never an estimate. */
  costs: { items: LaunchCost[]; totalLamports: number; balanceLamports: number; slot: number; simulatedAt: string };
};

/**
 * `pending`: not finalized yet, keep checking. `expired`: it can no longer land, so preparing again is safe.
 * `failed`: it ran on Solana and did nothing except pay the network fee. `mismatch`: the mint exists but was not created as prepared.
 */
export type LaunchStatus = { state: 'pending' | 'expired' | 'failed' | 'confirmed' | 'mismatch'; mint: string; signature: string | null; published: boolean };

/** A launch that was sent and has no published agent yet. */
export type OpenLaunch = { network: PublicNetwork; mint: string; name: string; symbol: string; state: 'sent' | 'confirmed'; signature: string };

/** `accepted` is false when the node refused the transaction. It was recorded first, so its outcome is still checked on chain. */
export type SubmittedLaunch = { mint: string; signature: string; accepted: boolean };
