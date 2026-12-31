import { encodeBase58 } from '@/lib/solana/base58';

export type MintKey = { address: string; sign(message: Uint8Array): Promise<Uint8Array> };

/**
 * One key for one new mint. The private half is non-extractable: it cannot be read, saved or sent, and it
 * is gone when the page closes. Throws in a browser without Ed25519 support.
 */
export async function createMintKey(): Promise<MintKey> {
  const pair = (await crypto.subtle.generateKey({ name: 'Ed25519' }, false, ['sign', 'verify'])) as CryptoKeyPair;
  return {
    address: encodeBase58(new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey))),
    sign: async (message) => new Uint8Array(await crypto.subtle.sign('Ed25519', pair.privateKey, message as BufferSource)),
  };
}
