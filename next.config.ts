import { fileURLToPath } from 'node:url';
import type { NextConfig } from 'next';
import { WORKER_CSP } from './src/lib/csp';

const root = fileURLToPath(new URL('.', import.meta.url));

const config: NextConfig = {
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
      { key: 'Referrer-Policy', value: 'no-referrer' },
      { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
      { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
    ];
    return [
      { source: '/(.*)', headers: shared },
      // A worker takes the policy of its own script, so the model worker is limited here.
      { source: '/_next/static/(.*)', headers: [{ key: 'Content-Security-Policy', value: WORKER_CSP }] },
      { source: '/models/(.*)', headers: [{ key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }] },
    ];
  },
};

export default config;
