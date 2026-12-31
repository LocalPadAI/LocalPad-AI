import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Discover } from '@/components/discover/Discover';
import { SiteFooter } from '@/components/SiteFooter';
import { SiteHeader } from '@/components/SiteHeader';

export const metadata: Metadata = { title: 'Discover', description: 'Find a LocalPad agent by name, ticker or mint address and run it in your browser.' };

export default function DiscoverPage() {
  return (
    <>
      <SiteHeader ruled />
      <main id="main" className="page">
        <div className="page-wash" />
        <div className="wrap discover">
          <div className="page-head">
            <h1>Agents you can <em>run here</em></h1>
            <p>Each one answers from public notes, in this tab. You don’t need a wallet.</p>
          </div>
          <Suspense><Discover /></Suspense>
        </div>
      </main>
      <SiteFooter />
    </>
  );
}
