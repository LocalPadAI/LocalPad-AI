'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

export function NavLinks() {
  const path = usePathname();
  // Studio keeps the two links of its reference, because its own controls need the rest of the row.
  const links = path.startsWith('/create')
    ? ([['/discover', 'Discover'], ['/create', 'Creator studio']] as const)
    : ([['/discover', 'Discover'], ['/how-it-works', 'How it works'], ['/technology', 'Technology'], ['/proof', 'Proof']] as const);
  return links.map(([href, label]) => <Link key={href} href={href} aria-current={path === href ? 'page' : undefined}>{label}</Link>);
}
