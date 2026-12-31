import type { PublicNetwork } from '@/lib/manifest';
import type { MintRead } from '@/lib/mint-read';
import { Reader, fromBase64 } from '@/lib/pump/bytes';
import { TOKEN_2022_PROGRAM, TOKEN_PROGRAM, metaplexMetadata } from '@/lib/pump/create-v2';
import { ApiError } from './http';
import type { Rpc } from './rpc';

export type RpcAccount = { data: [string, 'base64']; owner: string; lamports: number; executable: boolean };
export const accountBytes = (a: RpcAccount) => fromBase64(a.data[0]) ?? new Uint8Array();

const MINT_BYTES = 82;
/** Token-2022 pads a mint to the size of a token account, then writes one type byte. */
const TYPE_OFFSET = 165;
const TYPE_MINT = 1;
const EXTENSION = { metadataPointer: 18, tokenMetadata: 19 } as const;

type TokenText = { name: string; symbol: string; uri: string };
export type ParsedMint = { supply: string; decimals: number; mintAuthority: string | null; freezeAuthority: string | null; metadata: TokenText | null };

/** Null for anything that is not an initialized SPL Token or Token-2022 mint. */
export function parseMint(owner: string, data: Uint8Array, mint: string): ParsedMint | null {
  const extended = owner === TOKEN_2022_PROGRAM && data.length > TYPE_OFFSET;
  if (owner !== TOKEN_PROGRAM && owner !== TOKEN_2022_PROGRAM) return null;
  if (extended ? data[TYPE_OFFSET] !== TYPE_MINT : data.length !== MINT_BYTES) return null;
  const r = new Reader(data);
  const optionalKey = () => { const set = r.u32() === 1; const key = r.key(); return set ? key : null; };
  const mintAuthority = optionalKey();
  const supply = r.u64().toString();
  const decimals = r.u8();
  if (r.u8() !== 1) return null;
  return { supply, decimals, mintAuthority, freezeAuthority: optionalKey(), metadata: extended ? readExtension(data.subarray(TYPE_OFFSET + 1), mint) : null };
}

/** Metadata held by the mint itself, used only when the mint points at itself for it. */
function readExtension(data: Uint8Array, mint: string): TokenText | null {
  const r = new Reader(data);
  let pointsHere = false;
  let metadata: TokenText | null = null;
  try {
    while (r.left >= 4) {
      const type = r.u16();
      const body = new Reader(r.take(r.u16()));
      if (type === 0) break;
      if (type === EXTENSION.metadataPointer) { body.take(32); pointsHere = body.key() === mint; }
      if (type === EXTENSION.tokenMetadata) { body.take(32); if (body.key() === mint) metadata = { name: body.text(), symbol: body.text(), uri: body.text() }; }
    }
  } catch { /* a broken extension leaves the mint readable without a name */ }
  return pointsHere ? metadata : null;
}

/** Metaplex metadata for classic SPL mints: key, update authority, mint, then strings padded with zeros. */
export function parseMetaplex(data: Uint8Array, mint: string): TokenText | null {
  try {
    const r = new Reader(data);
    if (r.u8() !== 4) return null;
    r.take(32);
    if (r.key() !== mint) return null;
    const text = () => r.text().replace(/\0+$/, '');
    return { name: text(), symbol: text(), uri: text() };
  } catch {
    return null;
  }
}

export async function readMint(rpc: Rpc, network: PublicNetwork, mint: string): Promise<MintRead> {
  const { context, value } = await rpc<{ context: { slot: number }; value: (RpcAccount | null)[] }>(
    'getMultipleAccounts', [[mint, await metaplexMetadata(mint)], { encoding: 'base64', commitment: 'finalized' }]);
  const [account, metaplex] = value;
  const parsed = account && parseMint(account.owner, accountBytes(account), mint);
  if (!parsed) throw new ApiError(404, 'not_a_mint', 'That address is not a token mint on this network.');
  const { metadata, ...facts } = parsed;
  const text = metadata ?? (metaplex ? parseMetaplex(accountBytes(metaplex), mint) : null);
  return { network, mint, ...facts, tokenProgram: account.owner, ...text, slot: context.slot, readAt: new Date().toISOString(), source: `Solana ${network}, finalized` };
}
