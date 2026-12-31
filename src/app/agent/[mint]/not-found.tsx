'use client';

import Link from 'next/link';
import { useParams, useSearchParams } from 'next/navigation';
import { SiteFooter } from '@/components/SiteFooter';
import { SiteHeader } from '@/components/SiteHeader';
import { isAddress } from '@/lib/solana/base58';

export default function NoAgent() {
  const mint = String(useParams().mint ?? '');
  const network = useSearchParams().get('network');
  const valid = isAddress(mint);
  return (
    <>
      <SiteHeader ruled />
      <main id="main" className="page"><div className="page-wash" />
        <section className="message-page">
          <h1>No agent <em>for this mint.</em></h1>
          <p>{valid ? 'The token may exist, but its creator has not published an agent on LocalPad.' : 'That is not a complete Solana address. Check it and try again.'}</p>
          {valid && <p className="mono missing-mint">{mint}</p>}
          <div className="run-actions">
            {valid && <Link href={`/create?mint=${mint}${network === 'devnet' ? '&network=devnet' : ''}`} className="btn btn-primary">Start a draft for it</Link>}
            <Link href="/discover" className={valid ? 'btn btn-quiet' : 'btn btn-primary'}>Explore agents</Link>
          </div>
        </section>
      </main>
      <SiteFooter />
    </>
  );
}
