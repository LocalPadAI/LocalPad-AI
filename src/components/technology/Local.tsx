import Link from 'next/link';
import { Icon } from '@/components/Icon';
import { LINKS } from '@/lib/links';

const EVENTS: { when: string; goes: string | null; to: string }[] = [
  { when: 'Ask a question', goes: null, to: 'The search, the prompt and the model all run in the tab.' },
  { when: 'Add your own document', goes: null, to: 'It’s cut into passages and kept in this browser, apart from the agent’s public notes.' },
  { when: 'Look at the speed figures', goes: null, to: 'They’re measured in the tab and gone when it closes.' },
  { when: 'Open a page', goes: 'The address of the page', to: 'To this site’s server.' },
  { when: 'Download a model', goes: 'A request for the files', to: 'To Hugging Face, which sees your network address as any site does.' },
  { when: 'Read a mint', goes: 'The mint address', to: 'To Solana, through this site. Only when you press the button.' },
];

export function Local() {
  return (
    <section className="tech-local" aria-labelledby="local">
      <div className="tech-head">
        <h2 id="local">What leaves <em>when you…</em></h2>
        <p>There’s no route on our server that accepts a question for an agent. LocalPad also never falls back to a remote AI when your device can’t run the model.</p>
      </div>
      <dl className="leaves">
        {EVENTS.map((e) => (
          <div key={e.when} data-out={e.goes !== null || undefined}>
            <dt>{e.when}</dt>
            <dd><strong>{e.goes ?? 'Nothing'}</strong><i aria-hidden="true" /><span>{e.to}</span></dd>
          </div>
        ))}
      </dl>
      <div className="tech-offline">
        <h3>And without a connection</h3>
        <div>
          <p>A model you downloaded stays in the browser’s storage. LocalPad also keeps the agent pages you open, with the site’s own code, so an agent can load and answer with the network off. Chats are never part of that copy.</p>
          <p>The page always comes from the network when there is one, so a kept copy can’t hold you on an old version. A browser may clear all of it when the disk is nearly full.</p>
        </div>
      </div>
      <p className="tech-links">
        <Link className="btn" href="/proof">Check it yourself<Icon name="arrow" /></Link>
        <Link className="text-link" href="/how-it-works">Follow one question in detail</Link>
        <Link className="text-link" href="/privacy">Privacy</Link>
        {LINKS.github && <a className="text-link" href={LINKS.github} target="_blank" rel="noreferrer">Read the code</a>}
      </p>
      <p className="tech-aside">Names and marks belong to their owners. LocalPad is independent and not endorsed by them.</p>
    </section>
  );
}
