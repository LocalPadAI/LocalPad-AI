import type { FullConfig } from '@playwright/test';

/** Without the stand-in, these tests would download the real model again and again. */
export default async function simulatedOnly(config: FullConfig) {
  const page = await fetch(config.projects[0]!.use.baseURL!).then((r) => r.text());
  if (!page.includes('data-engine="simulated"')) throw new Error('This build has no simulated engine. Run `npm run build:test` first, and start the server with LOCALPAD_ENGINE=simulated.');
}
