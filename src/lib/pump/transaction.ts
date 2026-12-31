import { encodeBase58 } from '@/lib/solana/base58';
import { Reader, concat, sameBytes } from './bytes';

export const MAX_WIRE_BYTES = 1232;
const SIGNATURE_BYTES = 64;

export type WireInstruction = { program: string; accounts: number[]; data: Uint8Array };
export type WireTransaction = {
  version: 'legacy' | 0;
  signatures: Uint8Array[];
  /** The bytes every signer signs. */
  message: Uint8Array;
  header: { signers: number; readonlySigners: number; readonlyOthers: number };
  keys: string[];
  blockhash: string;
  instructions: WireInstruction[];
  lookupTables: number;
};

const many = <T>(r: Reader, read: () => T): T[] => Array.from({ length: r.compact() }, read);

/** Reads a legacy or v0 wire transaction. Throws on anything else, including bytes left over. */
export function parseTransaction(wire: Uint8Array): WireTransaction {
  if (wire.length > MAX_WIRE_BYTES) throw new RangeError('The transaction is too large');
  const r = new Reader(wire);
  const signatures = many(r, () => r.take(SIGNATURE_BYTES));
  const message = wire.subarray(r.offset);
  let version: 'legacy' | 0 = 'legacy';
  if (message[0]! >= 0x80) {
    if (r.u8() !== 0x80) throw new RangeError('The transaction version is not supported');
    version = 0;
  }
  const header = { signers: r.u8(), readonlySigners: r.u8(), readonlyOthers: r.u8() };
  const keys = many(r, () => r.key());
  const blockhash = r.key();
  const instructions = many(r, () => ({ program: keys[r.u8()] ?? 'unknown', accounts: many(r, () => r.u8()), data: r.take(r.compact()) }));
  const lookupTables = version === 0 ? many(r, () => { r.key(); many(r, () => r.u8()); many(r, () => r.u8()); }).length : 0;
  if (r.left) throw new RangeError('The transaction has bytes left over');
  return { version, signatures, message, header, keys, blockhash, instructions, lookupTables };
}

export const isSigner = (t: WireTransaction, index: number) => index < t.header.signers;
export const isWritable = (t: WireTransaction, index: number) =>
  isSigner(t, index) ? index < t.header.signers - t.header.readonlySigners : index < t.keys.length - t.header.readonlyOthers;

/** Puts one signature in its signer's place and leaves every other byte alone. */
export function attachSignature(wire: Uint8Array, signer: string, signature: Uint8Array): Uint8Array {
  const t = parseTransaction(wire);
  const index = t.keys.indexOf(signer);
  if (index < 0 || !isSigner(t, index) || t.signatures.length !== t.header.signers) throw new Error(`${signer} does not sign this transaction`);
  if (signature.length !== SIGNATURE_BYTES) throw new Error('A signature is 64 bytes');
  const start = wire.length - t.message.length - (t.signatures.length - index) * SIGNATURE_BYTES;
  return concat(wire.subarray(0, start), signature, wire.subarray(start + SIGNATURE_BYTES));
}

/** False when a wallet changed what was reviewed instead of only signing it, or returned something unreadable. */
export function sameMessage(a: Uint8Array, b: Uint8Array): boolean {
  try {
    return sameBytes(parseTransaction(a).message, parseTransaction(b).message);
  } catch {
    return false;
  }
}

/** The transaction id: the fee payer's signature. Null while it is unsigned. */
export function transactionId(wire: Uint8Array): string | null {
  const first = parseTransaction(wire).signatures[0];
  return first?.some((b) => b !== 0) ? encodeBase58(first) : null;
}
