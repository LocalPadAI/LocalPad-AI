import type { PublicNetwork } from './manifest';

/** What GET /api/config tells the browser. A flag is true only when the server can actually do it. */
export type PublicConfig = {
  publish: boolean;
  launch: boolean;
  /** Networks on which a signed launch is actually sent. */
  broadcast: Record<PublicNetwork, boolean>;
  registry: boolean;
  rpc: Record<PublicNetwork, boolean>;
};
