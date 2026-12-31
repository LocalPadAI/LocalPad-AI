import type { PublicNetwork } from '@/lib/manifest';
import { getConfig } from './config';
import { ApiError } from './http';

export type Rpc = <T>(method: string, params: unknown[]) => Promise<T>;

/** A node answers a short history only after searching its archive, which took 10 seconds on the public one. */
const timeout = (method: string) => (method === 'getSignaturesForAddress' ? 25_000 : 12_000);

/** The fixed Solana endpoint for a network. Nothing a visitor types can change where it points. */
export function getRpc(network: PublicNetwork): Rpc {
  const url = getConfig().rpc[network];
  if (!url) throw new ApiError(503, 'rpc_unconfigured', 'Reading from Solana is not set up on this site.');
  return async <T>(method: string, params: unknown[]) => {
    const failed = () => new ApiError(502, 'rpc_failed', 'Solana did not answer. Try again in a moment.');
    const body = await fetch(url, {
      method: 'POST', headers: { 'content-type': 'application/json' }, cache: 'no-store', signal: AbortSignal.timeout(timeout(method)),
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    }).then((r) => r.json() as Promise<{ result?: T; error?: unknown }>).catch(() => { throw failed(); });
    if (body.error || !('result' in body)) throw failed();
    return body.result as T;
  };
}
