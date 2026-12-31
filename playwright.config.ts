import { defineConfig } from '@playwright/test';

/**
 * Interface tests. They run a production build made with `npm run build:test`, whose
 * simulated engine only repeats notes. tests/real covers the actual model. The service worker is only allowed in offline.spec.ts. Set BASE to point at a server you already run.
 */
const BASE = process.env.BASE ?? 'http://localhost:3210';
export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 30_000,
  fullyParallel: true,
  workers: 3,
  retries: 0,
  globalSetup: './tests/simulated-only.ts',
  reporter: [['list']],
  use: { baseURL: BASE, trace: 'off', serviceWorkers: 'block', launchOptions: process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {} },
  webServer: process.env.BASE ? undefined : { command: 'npx next start -p 3210', url: BASE, env: { LOCALPAD_ENGINE: 'simulated' }, reuseExistingServer: false, timeout: 60_000 },
});
