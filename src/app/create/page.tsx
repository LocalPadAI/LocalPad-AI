import type { Metadata } from 'next';
import { Suspense } from 'react';
import { SiteFooter } from '@/components/SiteFooter';
import { Studio } from '@/components/studio/Studio';
import { studioOpen } from '@/lib/flags';
import { publicConfig } from '@/server/config';

export const metadata: Metadata = { title: 'Creator studio', description: 'Write a public AI agent for a Solana token, test it in your browser and keep the draft on your device.' };

export default function CreatePage() {
  return (
    <>
      <Suspense><Studio open={studioOpen(publicConfig())} /></Suspense>
      <SiteFooter />
    </>
  );
}
