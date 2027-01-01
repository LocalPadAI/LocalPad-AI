import { encodeBase58 } from '@/lib/solana/base58';

/** Reads little-endian Solana data and throws when the data ends early. */
export class Reader {
  offset = 0;
  constructor(readonly bytes: Uint8Array) {}
  get left() { return this.bytes.length - this.offset; }
  take(length: number): Uint8Array {
    if (length > this.left) throw new RangeError('The data ends early');
    this.offset += length;
    return this.bytes.subarray(this.offset - length, this.offset);
  }
  u8() { return this.take(1)[0]!; }
  u16() { const b = this.take(2); return b[0]! | (b[1]! << 8); }
  u32() { return this.u16() + this.u16() * 0x10000; }
  u64() { return BigInt(this.u32()) + (BigInt(this.u32()) << 32n); }
  key() { return encodeBase58(this.take(32)); }
  text() { return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(this.take(this.u32())); }
  /** Solana's compact-u16. Longer spellings of the same number are rejected, as the network does. */
  compact(): number {
    let value = 0;
    for (let i = 0; i < 3; i++) {
      const byte = this.u8();
      value |= (byte & 0x7f) << (7 * i);
      if (byte < 0x80) {
        if ((i > 0 && byte === 0) || value > 0xffff) break;
        return value;
      }
    }
    throw new RangeError('A length is not valid');
  }
}

/** Writes what Reader reads. */
export class Writer {
  private out: number[] = [];
  raw(bytes: Uint8Array) { for (const b of bytes) this.out.push(b); return this; }
  u8(value: number) { this.out.push(value & 0xff); return this; }
  u32(value: number) { for (let i = 0; i < 4; i++) this.out.push((value >>> (8 * i)) & 0xff); return this; }
  u64(value: bigint) { for (let i = 0n; i < 8n; i++) this.out.push(Number((value >> (8n * i)) & 0xffn)); return this; }
  text(value: string) { const bytes = new TextEncoder().encode(value); return this.u32(bytes.length).raw(bytes); }
  compact(value: number) {
    for (; value >= 0x80; value >>= 7) this.out.push((value & 0x7f) | 0x80);
    this.out.push(value);
    return this;
  }
  bytes() { return Uint8Array.from(this.out); }
}

export function concat(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let offset = 0;
  for (const p of parts) { out.set(p, offset); offset += p.length; }
  return out;
}

export function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  return a.length === b.length && a.every((v, i) => v === b[i]);
}

export function toBase64(bytes: Uint8Array): string {
  let text = '';
  for (const b of bytes) text += String.fromCharCode(b);
  return btoa(text);
}

export function fromBase64(text: string): Uint8Array | null {
  try {
    return Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
  } catch {
    return null;
  }
}
