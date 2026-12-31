import { decodeBase58, encodeBase58 } from '@/lib/solana/base58';
import { concat } from './bytes';

const P = 2n ** 255n - 19n;
const mod = (n: bigint) => ((n % P) + P) % P;

function power(base: bigint, exponent: bigint): bigint {
  let result = 1n;
  for (let b = mod(base), e = exponent; e > 0n; e >>= 1n, b = mod(b * b)) if (e & 1n) result = mod(result * b);
  return result;
}

const D = mod(-121665n * power(121666n, P - 2n));

/** True when the bytes are the y coordinate of an Ed25519 point. Program addresses must not be. */
export function isOnCurve(bytes: Uint8Array): boolean {
  let y = 0n;
  for (let i = 31; i >= 0; i--) y = (y << 8n) | BigInt(i === 31 ? bytes[i]! & 0x7f : bytes[i]!);
  const y2 = mod(y * y);
  // x² = (y² - 1) / (dy² + 1) has a root exactly when the product is a square.
  const product = mod((y2 - 1n) * (D * y2 + 1n));
  return product === 0n || power(product, (P - 1n) / 2n) === 1n;
}

export type Seed = string | { address: string };

export async function programAddress(program: string, ...seeds: Seed[]): Promise<string> {
  const parts = seeds.map((s) => (typeof s === 'string' ? new TextEncoder().encode(s) : decodeBase58(s.address)!));
  const tail = concat(decodeBase58(program)!, new TextEncoder().encode('ProgramDerivedAddress'));
  for (let bump = 255; bump >= 0; bump--) {
    const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', concat(...parts, Uint8Array.of(bump), tail) as BufferSource));
    if (!isOnCurve(hash)) return encodeBase58(hash);
  }
  throw new Error('No program address for these seeds');
}
