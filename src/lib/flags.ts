import { PUBLIC_NETWORKS, type PublicNetwork } from './manifest';

/** What GET /api/config tells the browser. A flag is true only when the server can actually do it. */
export type PublicConfig = {
  publish: boolean;
  launch: boolean;
  /** Networks on which a signed launch is actually sent. */
  broadcast: Record<PublicNetwork, boolean>;
  registry: boolean;
  rpc: Record<PublicNetwork, boolean>;
};

/** What Studio offers. The networks are the ones this site can read, or all where it reads none and a draft can't leave anyway. */
export type StudioOpen = { publish: boolean; launch: boolean; networks: readonly PublicNetwork[] };
export function studioOpen(c: PublicConfig): StudioOpen {
  const networks = PUBLIC_NETWORKS.filter((n) => c.rpc[n]);
  return { publish: c.publish, launch: c.launch, networks: networks.length ? networks : PUBLIC_NETWORKS };
}
