import type { SolanaSignInFeature, SolanaSignMessageFeature, SolanaSignTransactionFeature } from '@solana/wallet-standard-features';
import { getWallets } from '@wallet-standard/app';
import type { Wallet, WalletAccount } from '@wallet-standard/base';
import type { PublicNetwork } from '@/lib/manifest';
import { chainOf, type SignInInput } from './sign-in';

export type WalletErrorCode = 'rejected' | 'unsupported' | 'failed';
export class WalletError extends Error {
  override name = 'WalletError';
  constructor(readonly code: WalletErrorCode, message: string) { super(message); }
}

/** One account of one wallet the person chose to connect. Connecting proves nothing by itself. */
export type ConnectedWallet = { wallet: Wallet; account: WalletAccount; address: string };

type ConnectFeature = { 'standard:connect': { connect(input?: { silent?: boolean }): Promise<{ accounts: readonly WalletAccount[] }> } };
type Features = ConnectFeature & SolanaSignInFeature & SolanaSignMessageFeature & SolanaSignTransactionFeature;

const REQUIRED = ['standard:connect', 'solana:signIn', 'solana:signMessage'] as const;

/** Wallets that can sign in and approve a publication. The list grows as extensions load, so subscribe too. */
export function listWallets(): Wallet[] {
  return getWallets().get().filter((w) => REQUIRED.every((f) => f in w.features) && w.chains.some((c) => c.startsWith('solana:')));
}

export function onWalletsChange(listener: () => void): () => void {
  const { on } = getWallets();
  const stop = [on('register', listener), on('unregister', listener)];
  return () => stop.forEach((off) => off());
}

function feature<K extends keyof Features>(wallet: Wallet, name: K): Features[K] {
  const found = wallet.features[name];
  if (!found) throw new WalletError('unsupported', `${wallet.name} cannot do this. Try another wallet.`);
  return found as Features[K];
}

/** Wallets report a refusal in many ways. Everything else is a failure, with no wallet internals shown. */
async function ask<T>(wallet: Wallet, request: () => Promise<T>): Promise<T> {
  try {
    return await request();
  } catch (error) {
    if (error instanceof WalletError) throw error;
    const { code, message = '' } = (error ?? {}) as { code?: unknown; message?: string };
    if (code === 4001 || /reject|denied|declin|cancel/i.test(message)) throw new WalletError('rejected', 'You closed the request in your wallet. Nothing was signed.');
    throw new WalletError('failed', `${wallet.name} did not finish the request. Unlock it and try again.`);
  }
}

const only = <T>(wallet: Wallet, outputs: readonly T[]): T => {
  if (outputs.length !== 1) throw new WalletError('failed', `${wallet.name} gave an unexpected answer. Try again.`);
  return outputs[0]!;
};

export async function connect(wallet: Wallet, network: PublicNetwork): Promise<ConnectedWallet> {
  const { accounts } = await ask(wallet, () => feature(wallet, 'standard:connect').connect());
  const account = accounts.find((a) => a.chains.includes(chainOf(network)));
  if (!account) throw new WalletError('unsupported', `${wallet.name} has no account for this network. Switch network in the wallet and try again.`);
  return { wallet, account, address: account.address };
}

export async function signIn({ wallet }: ConnectedWallet, input: SignInInput) {
  return only(wallet, await ask(wallet, () => feature(wallet, 'solana:signIn').signIn(input)));
}

export async function signMessage({ wallet, account }: ConnectedWallet, message: Uint8Array) {
  return only(wallet, await ask(wallet, () => feature(wallet, 'solana:signMessage').signMessage({ account, message })));
}

/** Some wallets can sign in but not sign a transaction without sending it themselves. */
export const canSignTransaction = (wallet: Wallet) => 'solana:signTransaction' in wallet.features;

/** Signs and returns the transaction. Only LocalPad’s server sends it, after checking it again. */
export async function signTransaction({ wallet, account }: ConnectedWallet, transaction: Uint8Array, network: PublicNetwork): Promise<Uint8Array> {
  const { signedTransaction } = only(wallet, await ask(wallet, () => feature(wallet, 'solana:signTransaction').signTransaction({ account, transaction, chain: chainOf(network) })));
  return signedTransaction;
}
