import { rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { defineConfig } from '@playwright/test';
import { ORIGIN, RPC_URL } from './tests/publish/addresses';

/**
 * Publishing through the real interface, with a pretend wallet and a pretend Solana. Nothing leaves this
 * machine. It runs `next dev`, because the local database exists only in development, and Next allows one
 * dev server per checkout: stop yours first. SHOTS=<folder> also saves a picture of each state.
 */
const dataDir = path.join(tmpdir(), 'localpad-publish-test');
// Workers read this file too, while the server is using the folder.
if (process.env.TEST_WORKER_INDEX === undefined) rmSync(dataDir, { recursive: true, force: true });

export default defineConfig({
  testDir: 'tests/publish',
  timeout: 120_000,
  expect: { timeout: 20_000 }, // the first visit to a route compiles it
  workers: 1,
  reporter: [['list']],
  use: { baseURL: ORIGIN, launchOptions: process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {} },
  webServer: {
    command: `npx next dev -p ${new URL(ORIGIN).port}`, url: `${ORIGIN}/api/config`, reuseExistingServer: false, timeout: 120_000,
    env: {
      LOCALPAD_PUBLISH_ENABLED: 'true', LOCALPAD_LAUNCH_ENABLED: 'true', LOCALPAD_BROADCAST_ENABLED: 'true', LOCALPAD_BROADCAST_NETWORKS: 'devnet', LOCALPAD_ENGINE: 'simulated', LOCALPAD_ORIGIN: ORIGIN,
      LOCALPAD_DB: 'pglite', DATABASE_URL: '', LOCALPAD_STORAGE: 'fs', LOCALPAD_DATA_DIR: dataDir, SOLANA_RPC_DEVNET_URL: RPC_URL, SOLANA_RPC_MAINNET_URL: RPC_URL,
    },
  },
});
