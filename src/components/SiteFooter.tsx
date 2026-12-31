import Link from 'next/link';
import { LINKS, type PublicLink } from '@/lib/links';
import { Brand } from './SiteHeader';
import { TechMark } from './TechMark';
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
      <HairlineThread className="footer-thread" />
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

/** A few strands leave the line above and hang down to the name of a group. */
function Strands() {
  return (
    <svg className="footer-strands" viewBox="0 0 132 74" width="132" height="74" aria-hidden="true">
      {Array.from({ length: 8 }, (_, i) => <path key={i} d={`M${i * 5} 6C${58 + i * 7} 6 ${124 - (7 - i) * 3} ${10 + (7 - i) * 1.6} ${130 - (7 - i) * 0.35} 74`} />)}
    </svg>
  );
}
