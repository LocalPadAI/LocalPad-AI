import type { PublicNetwork } from './manifest';

/** What GET /api/config tells the browser. A flag is true only when the server can actually do it. */
export type PublicConfig = {
  publish: boolean;
  launch: boolean;
  broadcast: boolean;
  registry: boolean;
  rpc: Record<PublicNetwork, boolean>;
};
