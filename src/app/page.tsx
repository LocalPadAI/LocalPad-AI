import Link from 'next/link';
import { BuiltWith } from '@/components/home/BuiltWith';
import { Closing } from '@/components/home/Closing';
import { LiveChat } from '@/components/home/LiveChat';
import { Marks } from '@/components/home/Marks';
import { NotePad } from '@/components/home/NotePad';
import { RequestMonitor } from '@/components/home/RequestMonitor';
import { StudioShowcase } from '@/components/home/StudioShowcase';
import { Icon } from '@/components/Icon';
import { SiteFooter } from '@/components/SiteFooter';
import { SiteHeader } from '@/components/SiteHeader';
import { ThreadField } from '@/components/ThreadField';

const FACTS = [
  { title: 'Private by design', text: 'Questions are never sent to us or to the agent’s creator.' },
  { title: 'Answers you can trace', text: 'Facts about a token come with the line in the notes that says so.' },
  { title: 'Open code, open model', text: 'Both are public, so anyone can check how it works.' },
];

export default function Home() {
  return (
    <>
      <div className="hero">
        <ThreadField />
        <SiteHeader />
        <main id="main" className="hero-main">
          <section className="hero-copy">
            <p className="hero-tag"><Icon name="solana" size={16} />For Solana tokens</p>
            <h1>Private AI agents<br />for Solana tokens.</h1>
            <p className="lede">Holders ask. The agent answers from the project’s own notes, right in their browser. Nobody else sees the chat.</p>
            <div className="hero-actions">
              <Link href="/discover" className="btn btn-primary">Try an agent<Icon name="arrow" /></Link>
              <Link href="/proof" className="btn btn-quiet">Check it yourself</Link>
            </div>
          </section>
          <LiveChat />
        </main>
        <ul className="hero-facts">
          {FACTS.map((fact) => <li key={fact.title}><h2>{fact.title}</h2><p>{fact.text}</p></li>)}
        </ul>
      </div>
      <BuiltWith />
      <RequestMonitor />
      <NotePad />
      <Marks />
      <StudioShowcase />
      <Closing />
      <SiteFooter />
    </>
  );
}
