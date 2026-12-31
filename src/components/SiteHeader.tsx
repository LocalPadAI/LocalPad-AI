import Link from 'next/link';
import type { ReactNode } from 'react';
import { Icon } from './Icon';
import { NavLinks } from './NavLinks';
import { SearchButton } from './SearchButton';

export function Brand() {
  return (
    // eslint-disable-next-line @next/next/no-img-element -- the supplied SVG, unchanged
    <Link href="/" className="brand"><img src="/brand/LocalPad-Black.svg" alt="" width={34} height={35} />LocalPad</Link>
  );
}

export function SiteHeader({ ruled = false, end }: { ruled?: boolean; end?: ReactNode }) {
  return (
    <header className={ruled ? 'site-header ruled' : 'site-header'}>
      <Brand />
      <nav className="site-nav" aria-label="Main"><NavLinks /></nav>
      <div className="header-end"><SearchButton />{end ?? <Link href="/create" className="btn btn-small"><Icon name="plus" /><span>Create agent</span></Link>}</div>
    </header>
  );
}
