import { defineConfig } from '@playwright/test';

/**
 * The real model on a real WebGPU device. Slow, and downloads 353 MB the first time.
 *   npm run build && npm run test:real
 * CHROMIUM_PATH picks a browser, CHROMIUM_ARGS adds flags (space separated), PROFILE_DIR keeps the
 * downloaded model between runs.
 */
export default defineConfig({
  testDir: 'tests/real',
  testMatch: 'proof.spec.ts',
  timeout: 100 * 60_000,
  workers: 1,
  reporter: [['list']],
  webServer: { command: 'npx next start -p 3220', url: 'http://localhost:3220', reuseExistingServer: true, timeout: 60_000 },
});
