import type { PublicNetwork } from '@/lib/manifest';

/** Every field is required, unlike the Wallet Standard type, so nothing is left for a wallet to fill in. */
export type SignInInput = {
  domain: string; address: string; statement: string; uri: string; version: string; chainId: string; nonce: string; issuedAt: string; expirationTime: string;
};

const STATEMENT = 'Sign in to LocalPad. This proves you control this wallet. It moves no funds.';

/** Everything but the nonce and the times. Browser and server each work it out, so neither can change it for the other. */
export const signInFields = (origin: string, address: string, network: PublicNetwork) =>
  ({ domain: new URL(origin).host, address, statement: STATEMENT, uri: origin, version: '1', chainId: chainOf(network) });

export const chainOf = (network: PublicNetwork) => (network === 'mainnet-beta' ? 'solana:mainnet' : 'solana:devnet');
