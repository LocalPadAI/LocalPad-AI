import { defineConfig } from '@playwright/test';

/**
 * The real model on the processor, in a browser that offers no WebGPU adapter. Needs no graphics
 * hardware, and downloads 407 MB the first time.
 *   npm run build && npm run test:real:cpu
 * CHROMIUM_PATH picks a browser, and PROFILE_DIR keeps the downloaded model between runs.
 */
export default defineConfig({
  testDir: 'tests/real',
  testMatch: 'processor.spec.ts',
  outputDir: 'test-results/real-cpu-run', // apart, so a run doesn't clear the results of another
  timeout: 60 * 60_000,
  workers: 1,
  reporter: [['list']],
  webServer: { command: 'npx next start -p 3320', url: 'http://localhost:3320', reuseExistingServer: true, timeout: 60_000 },
});
