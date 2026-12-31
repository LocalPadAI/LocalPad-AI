import Link from 'next/link';
import { SiteFooter } from '@/components/SiteFooter';
import { SiteHeader } from '@/components/SiteHeader';

export default function NotFound() {
  return (
    <>
      <SiteHeader ruled />
      <main id="main" className="page"><div className="page-wash" />
        <section className="message-page">
          <h1>This page <em>isn’t here.</em></h1>
          <p>The address may be mistyped, or the agent was never registered with LocalPad.</p>
          <div className="run-actions"><Link href="/discover" className="btn btn-primary">Explore agents</Link><Link href="/" className="btn btn-quiet">Go home</Link></div>
        </section>
      </main>
      <SiteFooter />
    </>
  );
}
