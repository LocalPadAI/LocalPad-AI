import { canonicalize, normalizeText, sha256Hex, type PublicNetwork } from '@/lib/manifest';

export type TokenDetails = {
  network: PublicNetwork; mint: string; name: string; symbol: string; description: string;
  /** SHA-256 of the stored image. */
  imageDigest: string;
  links: { twitter?: string | undefined; telegram?: string | undefined };
};

export const contentPath = (digest: string) => `/api/content/${digest}`;

/**
 * The public file a token points to, and the address it gets. The server stores it. The browser builds it again
 * from the draft, so a wallet is never asked to sign a link to anything else.
 */
export async function tokenMetadata(origin: string, t: TokenDetails): Promise<{ bytes: Uint8Array; uri: string; website: string }> {
  const website = `${origin}/agent/${t.mint}${t.network === 'mainnet-beta' ? '' : `?network=${t.network}`}`;
  const bytes = new TextEncoder().encode(canonicalize({
    name: t.name, symbol: t.symbol, description: normalizeText(t.description), image: `${origin}${contentPath(t.imageDigest)}`, showName: true, createdOn: origin, website,
    ...(t.links.twitter && { twitter: t.links.twitter }), ...(t.links.telegram && { telegram: t.links.telegram }),
  }));
  return { bytes, uri: `${origin}${contentPath(await sha256Hex(bytes))}`, website };
}
