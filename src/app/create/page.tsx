import type { Metadata } from 'next';
import { Suspense } from 'react';
import { SiteFooter } from '@/components/SiteFooter';
import { Studio } from '@/components/studio/Studio';

export const metadata: Metadata = { title: 'Creator studio', description: 'Write a public AI agent for a Solana token, test it in your browser and keep the draft on your device.' };

export default function CreatePage() {
  return (
    <>
      <Suspense><Studio /></Suspense>
      <SiteFooter />
    </>
  );
}
