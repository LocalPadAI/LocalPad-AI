'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

export function NavLinks() {
  const path = usePathname();
  const links = [['/discover', 'Discover'], path.startsWith('/create') ? ['/create', 'Creator studio'] : ['/how-it-works', 'How it works']] as const;
  return links.map(([href, label]) => <Link key={href} href={href} aria-current={path === href ? 'page' : undefined}>{label}</Link>);
}
