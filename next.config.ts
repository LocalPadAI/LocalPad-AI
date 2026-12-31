import { fileURLToPath } from 'node:url';
import type { NextConfig } from 'next';
import { WORKER_CSP } from './src/lib/csp';

const root = fileURLToPath(new URL('.', import.meta.url));

// Names one build, so src/lib/offline.ts never mixes the files of two. Set once, because the build starts more processes.
process.env.LOCALPAD_BUILD ??= (process.env.VERCEL_GIT_COMMIT_SHA ?? Date.now().toString(36)).slice(0, 12);

const config: NextConfig = {
  // The stand-in engine for interface tests is left out of every build that doesn't ask for it.
  env: { LOCALPAD_BUILD: process.env.LOCALPAD_BUILD, LOCALPAD_TEST_ENGINE: process.env.LOCALPAD_ENGINE === 'simulated' ? '1' : '' },
  turbopack: { root },
  outputFileTracingRoot: root,
  poweredByHeader: false,
  reactStrictMode: true,
  typescript: { tsconfigPath: 'tsconfig.build.json' }, // Vercel does not receive the tests folder
  devIndicators: false,
  agentRules: false,
  experimental: { agentUpgrade: false },
  serverExternalPackages: ['@electric-sql/pglite', 'pg', 'sharp', '@pump-fun/pump-sdk', '@solana/web3.js', '@coral-xyz/anchor'],
  async headers() {
    const shared = [
      { key: 'X-Content-Type-Options', value: 'nosniff' },
      { key: 'X-Frame-Options', value: 'DENY' },
      { key: 'Referrer-Policy', value: 'no-referrer' },
      { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
      { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
      // Together with the line above it lets the model use several cores. src/lib/engine/start-worker.ts is the other half.
      { key: 'Cross-Origin-Embedder-Policy', value: 'require-corp' },
    ];
    return [
      { source: '/(.*)', headers: shared },
      // A worker takes the policy of its own script, so the model worker is limited here.
      { source: '/_next/static/(.*)', headers: [{ key: 'Content-Security-Policy', value: WORKER_CSP }] },
      { source: '/sw.js', headers: [{ key: 'Cache-Control', value: 'no-cache, no-store, must-revalidate' }, { key: 'Content-Security-Policy', value: "default-src 'none'; connect-src 'self'" }] },
      { source: '/brand/agents/(.*)', headers: [{ key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }] },
      { source: '/models/(.*)', headers: [{ key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }] },
    ];
  },
};

export default config;
