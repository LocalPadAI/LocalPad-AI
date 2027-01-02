import { describe, expect, it } from 'vitest';
import { studioOpen } from '@/lib/flags';

const config = (rpc: { devnet: boolean; 'mainnet-beta': boolean }) => ({ publish: true, launch: false, broadcast: { devnet: false, 'mainnet-beta': false }, registry: true, rpc });

describe('what Studio offers', () => {
  it('offers only the networks the site can read', () => {
    expect(studioOpen(config({ devnet: false, 'mainnet-beta': true }))).toEqual({ publish: true, launch: false, networks: ['mainnet-beta'] });
  });
  it('offers every network for drafts when the site reads none', () => {
    expect(studioOpen(config({ devnet: false, 'mainnet-beta': false })).networks).toEqual(['devnet', 'mainnet-beta']);
  });
});
