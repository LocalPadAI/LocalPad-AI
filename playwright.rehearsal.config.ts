import { defineConfig } from '@playwright/test';

/**
 * The whole path from a draft to a launched token with a published agent, in a production build with a real
 * Postgres. docs/release.md says how to run it on this machine or on Solana's test network.
 */
const need = (name: string) => process.env[name] ?? (() => { throw new Error(`Set ${name}. See docs/release.md.`); })();
const origin = 'http://localhost:3600';
need('REHEARSAL_WALLET');

export default defineConfig({
  testDir: 'tests/rehearsal', testMatch: '*.spec.ts', timeout: 300_000, expect: { timeout: 150_000 }, workers: 1, reporter: [['list']],
  use: { baseURL: origin, launchOptions: process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {} },
  webServer: {
    command: 'npx next start -p 3600', url: `${origin}/api/config`, reuseExistingServer: false, timeout: 60_000,
    env: {
      NODE_ENV: 'production', LOCALPAD_ENGINE: 'simulated', LOCALPAD_ORIGIN: origin, DATABASE_URL: need('DATABASE_URL'), LOCALPAD_STORAGE: 'database', SESSION_SECRET: 'rehearsal-only-secret-of-enough-length',
      LOCALPAD_PUBLISH_ENABLED: 'true', LOCALPAD_LAUNCH_ENABLED: 'true', LOCALPAD_BROADCAST_ENABLED: 'true', LOCALPAD_BROADCAST_NETWORKS: 'devnet', SOLANA_RPC_DEVNET_URL: need('REHEARSAL_RPC'), SOLANA_RPC_MAINNET_URL: '',
    },
  },
});
