'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { closestPage } from '@/lib/closest';
import { EXAMPLES, openPalette } from './discover/search';
import { Icon } from './Icon';
import { LostMark } from './LostMark';

const PAGES = [
  { href: '/discover', label: 'Discover' }, { href: '/create', label: 'Creator studio' }, { href: '/how-it-works', label: 'How it works' },
  { href: '/technology', label: 'Technology' }, { href: '/proof', label: 'Proof' }, { href: '/roadmap', label: 'Roadmap' },
  { href: '/device', label: 'Device settings' }, { href: '/terms', label: 'Terms' }, { href: '/privacy', label: 'Privacy' },
  ...EXAMPLES.map((a) => ({ href: a.href, label: a.manifest.name })),
];

/** For an address that leads nowhere. When it is close to a real one, that one comes first. */
export function NotHere() {
  const path = usePathname();
  const meant = closestPage(path, PAGES);
  return (
    <section className="message-page lost">
      <div>
        <h1>This page <em>isn’t here.</em></h1>
        <p>{meant ? <>Nothing is at this address, but it’s close to <Link className="text-link" href={meant.href}>{meant.label}</Link>.</> : 'The address may be mistyped, or the agent was never registered with LocalPad.'}</p>
        <div className="run-actions">
          {meant ? <Link href={meant.href} className="btn btn-primary">Open {meant.label}<Icon name="arrow" /></Link> : <Link href="/discover" className="btn btn-primary">Explore agents</Link>}
          <button type="button" className="btn" onClick={openPalette}><Icon name="search" />Search</button>
          <Link href="/" className="btn btn-quiet">Go home</Link>
        </div>
      </div>
      <figure><LostMark seed={path} /><figcaption>LocalPad draws a mark from any address. This one has no agent.</figcaption></figure>
    </section>
  );
}
