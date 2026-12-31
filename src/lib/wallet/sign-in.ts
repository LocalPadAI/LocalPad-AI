import type { PublicNetwork } from '@/lib/manifest';

/** Every field is required, unlike the Wallet Standard type, so nothing is left for a wallet to fill in. */
export type SignInInput = {
  domain: string; address: string; statement: string; uri: string; version: string; chainId: string; nonce: string; issuedAt: string; expirationTime: string;
};

export const chainOf = (network: PublicNetwork) => (network === 'mainnet-beta' ? 'solana:mainnet' : 'solana:devnet');
