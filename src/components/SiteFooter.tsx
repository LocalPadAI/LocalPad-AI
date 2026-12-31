import Link from 'next/link';
import { LINKS, type PublicLink } from '@/lib/links';
import { Brand } from './SiteHeader';
import { TechMark } from './TechMark';
import { Fine } from './Fine';
import { HairlineThread } from './ThreadBand';

type Group = { title: string; links: readonly { href: string; label: string }[] };

const PAGES: readonly Group[] = [
  { title: 'Use', links: [{ href: '/discover', label: 'Discover' }, { href: '/create', label: 'Create agent' }, { href: '/device', label: 'Device settings' }] },
  { title: 'Understand', links: [{ href: '/how-it-works', label: 'How it works' }, { href: '/technology', label: 'Technology' }, { href: '/proof', label: 'Proof' }, { href: '/roadmap', label: 'Roadmap' }] },
  { title: 'Legal', links: [{ href: '/terms', label: 'Terms' }, { href: '/privacy', label: 'Privacy' }] },
];
const OUTSIDE: readonly { title: string; links: readonly (readonly [PublicLink, string])[] }[] = [
  { title: 'Follow', links: [['x', 'X'], ['telegram', 'Telegram'], ['github', 'GitHub'], ['security', 'Security']] },
];

/** Groups of `lib/links.ts` that have at least one address. */
const outside = (): Group[] =>
  OUTSIDE.map(({ title, links }) => ({ title, links: links.flatMap(([key, label]) => { const href = LINKS[key]; return href ? [{ href, label }] : []; }) }))
    .filter((group) => group.links.length > 0);

export function SiteFooter() {
  const groups = [...PAGES, ...outside()];
  return (
    <footer className="site-footer">
      <HairlineThread className="footer-thread" parts="footer" />
      <div className="footer-brand">
        <Brand />
        <p>AI agents for Solana tokens. They run in your browser, so your questions stay on your device.</p>
      </div>
      <nav className="footer-nav" aria-label="Footer">
        {groups.map(({ title, links }) => (
          <div key={title}>
            <Strands />
            <p id={`footer-${title.toLowerCase()}`}>{title}</p>
            <ul aria-labelledby={`footer-${title.toLowerCase()}`}>
              {links.map(({ href, label }) => (
                <li key={href}>
                  {href.startsWith('/') ? <Link href={href} prefetch={false}>{label}</Link> : <a href={href} target={href.startsWith('https:') ? '_blank' : undefined} rel="noreferrer">{href === LINKS.x && <TechMark name="x" size={16} />}{href === LINKS.telegram && <TechMark name="telegram" size={17} />}{href === LINKS.github && <TechMark name="github" size={17} />}{label}</a>}
                </li>
              ))}
            </ul>
          </div>
        ))}
      </nav>
    </footer>
  );
}

const HANG = 5;
/** A few strands leave the line above, one after the other, and end as one line over the name of a group. */
function Strands() {
  return (
    <Fine className="footer-strands" viewBox="0 0 132 74">
      {Array.from({ length: HANG }, (_, i) => <path key={i} vectorEffect="non-scaling-stroke" d={`M${i * 13} 6.5C${60 + i * 11} 6.5 131.5 ${26 - i * 5} 131.5 58V74`} />)}
    </Fine>
  );
}
