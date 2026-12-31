import { NotHere } from '@/components/NotHere';
import { SiteFooter } from '@/components/SiteFooter';
import { SiteHeader } from '@/components/SiteHeader';

export default function NotFound() {
  return (
    <>
      <SiteHeader ruled />
      <main id="main" className="page"><div className="page-wash" />
        <NotHere />
      </main>
      <SiteFooter />
    </>
  );
}
