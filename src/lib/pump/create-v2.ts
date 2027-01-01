import { byteLength } from '@/lib/manifest';
import { Reader, sameBytes } from './bytes';
import { programAddress } from './pda';

export const PUMP_PROGRAM = '6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P';
export const MAYHEM_PROGRAM = 'MAyhSmzXzV1pTf7LsNkrNwkWKTo4ougAJ1PPg47MD4e';
export const SYSTEM_PROGRAM = '11111111111111111111111111111111';
export const TOKEN_PROGRAM = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
export const TOKEN_2022_PROGRAM = 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb';
export const ATA_PROGRAM = 'ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL';
export const METADATA_PROGRAM = 'metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s';

/**
 * Pump documents these as characters. The deployed program counts UTF-8 bytes: a simulated create_v2 with
 * 17 two-byte letters in the name fails with NameTooLong (6043), and 32 plain letters pass.
 */
export const CREATE_LIMITS = { name: 32, symbol: 13, uri: 200 } as const;

export function createLimitProblems(fields: { name: string; symbol: string; uri?: string }): string[] {
  const check = (label: string, value: string, max: number) =>
    byteLength(value) > max ? [`${label} is too long for Pump. It allows ${max} bytes, and accents, emoji and non-Latin letters use more than one each.`] : [];
  return [...check('Name', fields.name, CREATE_LIMITS.name), ...check('Symbol', fields.symbol, CREATE_LIMITS.symbol), ...check('Metadata link', fields.uri ?? '', CREATE_LIMITS.uri)];
}

const CREATE = Uint8Array.of(24, 30, 200, 40, 5, 28, 7, 119);
export const CREATE_V2 = Uint8Array.of(214, 144, 76, 236, 95, 139, 49, 180);

export type CreateArgs = {
  kind: 'create' | 'create_v2';
  name: string; symbol: string; uri: string;
  /** Null for coins made before Pump added the argument. */
  creator: string | null;
  mayhem: boolean; cashback: boolean; creatorFeeBps: bigint; holderReward: boolean;
  /** Bytes after the arguments this decoder knows. */
  extraBytes: number;
};

/** Null when the data is not a Pump creation instruction. Throws when it is one but cannot be read. */
export function decodeCreate(data: Uint8Array): CreateArgs | null {
  const head = data.subarray(0, 8);
  const kind = sameBytes(head, CREATE) ? 'create' : sameBytes(head, CREATE_V2) ? 'create_v2' : null;
  if (!kind) return null;
  const r = new Reader(data);
  r.take(8);
  const args = { kind, name: r.text(), symbol: r.text(), uri: r.text(), creator: kind === 'create' && r.left === 0 ? null : r.key() } as const;
  if (kind === 'create') return { ...args, mayhem: false, cashback: false, creatorFeeBps: 0n, holderReward: false, extraBytes: r.left };
  // The trailing options were added over time and the program treats a missing one as off.
  const flag = () => (r.left > 0 ? r.u8() !== 0 : false);
  const mayhem = r.u8() !== 0;
  const cashback = flag();
  const creatorFeeBps = r.left >= 8 ? r.u64() : 0n;
  return { ...args, mayhem, cashback, creatorFeeBps, holderReward: flag(), extraBytes: r.left };
}

/** Where the mint and the paying user sit in each creation instruction, from the Pump IDL. */
export const CREATE_ACCOUNTS = { create: { mint: 0, user: 7, count: 14 }, create_v2: { mint: 0, user: 5, count: 16 } } as const;

export const associatedToken = (owner: string, mint: string, tokenProgram: string) =>
  programAddress(ATA_PROGRAM, { address: owner }, { address: tokenProgram }, { address: mint });

export const mayhemState = (mint: string) => programAddress(MAYHEM_PROGRAM, 'mayhem-state', { address: mint });
export const metaplexMetadata = (mint: string) => programAddress(METADATA_PROGRAM, 'metadata', { address: METADATA_PROGRAM }, { address: mint });

export type AccountSlot = { label: string; address: string; writable: boolean };

/** The exact accounts of a SOL-paired create_v2 with no optional mode, derived without the SDK. */
export async function createV2Accounts(mint: string, user: string): Promise<AccountSlot[]> {
  const pump = (...seeds: Parameters<typeof programAddress>[1][]) => programAddress(PUMP_PROGRAM, ...seeds);
  const curve = await pump('bonding-curve', { address: mint });
  const solVault = await programAddress(MAYHEM_PROGRAM, 'sol-vault');
  const slot = (label: string, address: string, writable = false): AccountSlot => ({ label, address, writable });
  return [
    slot('Token mint', mint, true),
    slot('Mint authority', await pump('mint-authority')),
    slot('Bonding curve', curve, true),
    slot('Bonding curve tokens', await associatedToken(curve, mint, TOKEN_2022_PROGRAM), true),
    slot('Pump settings', await pump('global')),
    slot('Your wallet', user, true),
    slot('System program', SYSTEM_PROGRAM),
    slot('Token-2022 program', TOKEN_2022_PROGRAM),
    slot('Token account program', ATA_PROGRAM),
    slot('Mayhem program', MAYHEM_PROGRAM, true),
    slot('Mayhem settings', await programAddress(MAYHEM_PROGRAM, 'global-params')),
    slot('Mayhem vault', solVault, true),
    slot('Mayhem state', await mayhemState(mint), true),
    slot('Mayhem tokens', await associatedToken(solVault, mint, TOKEN_2022_PROGRAM), true),
    slot('Event authority', await pump('__event_authority')),
    slot('Pump program', PUMP_PROGRAM),
  ];
}
