import type { PublicNetwork } from './manifest';

export type PublicationApproval = { origin: string; network: PublicNetwork; mint: string; digest: string; revision: number; expiresAt: string };

/** How far ahead an approval may expire. The server refuses anything later. */
export const APPROVAL_MINUTES = 10;

/**
 * The text a creator signs to publish one revision. Browser and server both build it here, and the server
 * compares the bytes, so what the wallet shows is exactly what is approved. Documented in
 * docs/publication-proof.md: changing one character breaks every published proof.
 */
export function buildPublicationMessage(a: PublicationApproval): string {
  return [
    'LocalPad: approve this public agent',
    '',
    `Site: ${a.origin}`,
    `Network: ${a.network}`,
    `Mint: ${a.mint}`,
    `Revision: ${a.revision}`,
    `Content SHA-256: ${a.digest}`,
    `Expires: ${a.expiresAt}`,
    '',
    'Signing makes this revision public. It is not a transaction and moves no funds.',
  ].join('\n');
}

/** The expiry stated in a message. Every other field is rebuilt from trusted values, never read back. */
export function approvalExpiry(message: string): string | null {
  return /^Expires: (\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z)$/m.exec(message)?.[1] ?? null;
}
