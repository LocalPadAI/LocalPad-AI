import type { ReactNode } from 'react';
import { SiteFooter } from '@/components/SiteFooter';
import { SiteHeader } from '@/components/SiteHeader';

export type LegalSection = { id: string; title: string; body: ReactNode };

/** Terms and Privacy: one column to read, and a list of its sections beside it. */
export function Legal({ title, lede, changed, sections }: { title: string; lede: string; changed: { date: string; label: string }; sections: readonly LegalSection[] }) {
  return (
    <>
      <SiteHeader ruled />
      <main id="main" className="page">
        <div className="page-wash" />
        <div className="wrap">
          <div className="page-head"><h1>{title}</h1><p>{lede}</p></div>
          <div className="legal">
            <nav aria-label="On this page">
              <ul>{sections.map((s) => <li key={s.id}><a href={`#${s.id}`}>{s.title}</a></li>)}</ul>
              <p>Last changed <time dateTime={changed.date}>{changed.label}</time></p>
            </nav>
            <div className="legal-text">
              {sections.map((s) => <section key={s.id} aria-labelledby={s.id}><h2 id={s.id}>{s.title}</h2>{s.body}</section>)}
            </div>
          </div>
        </div>
      </main>
      <SiteFooter />
    </>
  );
}

/** What it is on the left, what happens to it on the right. */
export function Ledger({ rows }: { rows: readonly { name: string; text: ReactNode }[] }) {
  return <dl className="legal-ledger">{rows.map(({ name, text }) => <div key={name}><dt>{name}</dt><dd>{text}</dd></div>)}</dl>;
}

export function Outside({ href, children }: { href: string; children: ReactNode }) {
  return <a className="text-link" href={href} target="_blank" rel="noreferrer">{children}</a>;
}
