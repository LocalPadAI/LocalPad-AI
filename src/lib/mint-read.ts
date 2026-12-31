'use client';

import { useSyncExternalStore } from 'react';

/** The public facts returned by GET /api/mint/[network]/[mint]. */
export type MintRead = {
  network: string; mint: string; supply: string; decimals: number; mintAuthority: string | null; freezeAuthority: string | null;
  tokenProgram: string; name?: string; symbol?: string; uri?: string; slot: number; readAt: string; source: string;
};
const reads = new Map<string, MintRead>();
const listeners = new Set<() => void>();

export function rememberMintRead(read: MintRead) {
  reads.set(read.mint, read);
  listeners.forEach((l) => l());
}
export function useMintRead(mint: string | null): MintRead | null {
  return useSyncExternalStore((l) => { listeners.add(l); return () => void listeners.delete(l); }, () => (mint ? reads.get(mint) ?? null : null), () => null);
}

/** Runs only when someone presses the button. Sends the network and the mint, nothing else. */
export async function readMint(network: string, mint: string): Promise<{ ok: true; read: MintRead } | { ok: false; message: string }> {
  const response = await fetch(`/api/mint/${encodeURIComponent(network)}/${encodeURIComponent(mint)}`).catch(() => null);
  if (!response) return { ok: false, message: 'The network could not be reached.' };
  if (response.status === 503) return { ok: false, message: 'Reading from Solana is not set up on this site.' };
  if (response.status === 404) return { ok: false, message: 'That address is not a token mint on this network.' };
  if (!response.ok) return { ok: false, message: 'Solana did not answer. Try again in a moment.' };
  const read = (await response.json()) as MintRead;
  rememberMintRead(read);
  return { ok: true, read };
}
