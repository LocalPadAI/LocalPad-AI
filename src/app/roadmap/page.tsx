import type { Metadata } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { Loom } from '@/components/info/Loom';
import { SiteFooter } from '@/components/SiteFooter';
import { SiteHeader } from '@/components/SiteHeader';
import { FIXTURES } from '@/fixtures';
import { PROFILES, formatBytes } from '@/lib/engine/profiles';
import { LINKS } from '@/lib/links';

export const metadata: Metadata = { title: 'Roadmap', description: 'What works in LocalPad today, what is next and what comes later, including the parts that are untested or not written.' };

type Item = { title: string; text: ReactNode };
const NUMBERS = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight'];
const examples = NUMBERS[FIXTURES.length] ?? String(FIXTURES.length);
const { 'compact-f16-v1': half, 'balanced-v1': larger } = PROFILES;

const STATES: readonly { id: string; title: string; items: readonly Item[] }[] = [
  {
    id: 'done', title: 'Works now', items: [
      { title: 'Run an agent in your browser', text: 'Download the model once, then ask. Answers show the note they came from. You can stop the download and pick it up later, save a chat, or erase it.' },
      { title: 'With or without a graphics chip', text: 'Where the browser offers no graphics chip, the model runs on your processor. It’s slower.' },
      { title: 'Answers with the network off', text: 'An open agent keeps answering when the connection drops. We blocked all traffic, asked the real model a question and got an answer from its notes.' },
      { title: 'Opening an agent without a connection', text: 'LocalPad keeps the agent pages you open. With the model downloaded, they load again and answer while you’re offline. We reloaded Lyra with the network off, and the real model answered.' },
      { title: 'Your own documents', text: 'Give an agent a PDF, text or Markdown file. It is read and searched in your browser, and never uploaded. In Studio, a file can become public notes once you have read them through.' },
      { title: 'See what the model is doing', text: <>Open the line under a chat for measured speed, sizes and what your browser says about your hardware. <Link className="text-link" href="/technology">Technology</Link> explains the parts.</> },
      { title: 'Ordinary questions', text: 'Agents also chat and explain crypto terms. Such an answer is labelled, because it doesn’t come from the notes. What the notes don’t say about a token stays unanswered.' },
      { title: 'A larger model', text: `${larger.family} gives better answers and is a ${formatBytes(larger.bytes.total).replace(' ', '\u00a0')} download. Visitors can choose it, and creators can suggest it for their agent.` },
      { title: 'Discover', text: `${examples} example agents to try, with search, saved agents and the ones you opened last.` },
      { title: 'Studio', text: 'Write an agent’s job and notes, test it after each change, undo, import and export. If the model answers badly, write that answer yourself. Drafts stay in your browser.' },
      { title: 'Publishing agents', text: 'If you created a Pump token, you can publish an agent for it. You prove it with your wallet and approve each version with a signature. It sends no transaction and costs nothing. This is new, and we haven’t tried it with real wallet apps yet.' },
      { title: 'Control over your device', text: <>See whether your browser can run the model and what LocalPad keeps there. Delete any of it in <Link className="text-link" href="/device">Device settings</Link>.</> },
      { title: 'Public code', text: <>Read it, run it yourself or check what this site says about itself. It is on {LINKS.github ? <a className="text-link" href={LINKS.github} target="_blank" rel="noreferrer">GitHub</a> : 'GitHub'} under the MIT licence.</> },
    ],
  },
  {
    id: 'next', title: 'Next', items: [
      { title: 'Publishing with real wallets', text: 'Our tests use a pretend wallet. Phantom, Solflare and Backpack come next.' },
      { title: 'A model for less graphics memory', text: `You can already choose ${half.family} in 16-bit if your browser offers what it needs. We haven’t run it from start to finish, so it is marked as untested.` },
      { title: 'Tests on real phones and laptops', text: 'So far the real model has only run on a cloud machine without a graphics card. Its speed on your device is unknown. Safari, Firefox, Edge, Android and iPhone are untested.' },
    ],
  },
  {
    id: 'later', title: 'Later', items: [
      { title: 'Launching tokens', text: 'This is built and switched off. We ran it on our own computer against a copy of the real Pump program. It has never sent anything to Solana.' },
      { title: 'An independent review', text: 'Someone outside the project has to check publishing and launching before real money moves. Nobody has done that yet.' },
    ],
  },
];

/** From the commit history. Newest first. */
const SHIPPED: readonly { date: string; label: string; changes: readonly string[] }[] = [
  {
    date: '2027-01-02', label: '2 January 2027', changes: [
      'Publishing opened for Pump tokens that already exist.',
    ],
  },
  {
    date: '2026-12-31', label: '31 December 2026', changes: [
      'Agents also run on the processor, in browsers that offer no graphics chip.',
      'A choice of models with a check of your browser, measured figures under each chat, your own documents, and agent pages that open offline.',
      'A Technology page that follows one question through your device.',
      'A Proof page with checks you can run, this roadmap, and Terms and Privacy pages.',
      'The code went public on GitHub.',
      'Pages stay up when the connection drops before all of their code has arrived.',
      'A new home page with parts you can use: a note you can edit, marks drawn from a token address and a count of the page’s own requests.',
      'Discover, Studio, How it works and Device settings.',
      'Wallet sign-in, signed agents and launch preparation, all switched off.',
      'The first version: a model that runs in the browser and answers from an agent’s notes.',
    ],
  },
];

export default function RoadmapPage() {
  return (
    <>
      <SiteHeader ruled />
      <main id="main" className="page">
        <div className="page-wash" />
        <div className="wrap roadmap">
          <div className="page-head">
            <h1>What works and <em>what doesn’t yet</em></h1>
            <p>The woven part works today. The loose threads are unfinished, and none of them has a date.</p>
          </div>

          <Loom>
            {STATES.map(({ id, title, items }) => (
              <section key={id} data-state={id} aria-labelledby={id}>
                <h2 id={id}>{title}</h2>
                <ul>
                  {items.map((item) => <li key={item.title}><h3>{item.title}</h3><p>{item.text}</p></li>)}
                </ul>
              </section>
            ))}
          </Loom>

          <section className="shipped" aria-labelledby="shipped">
            <div>
              <h2 id="shipped">Shipped so far</h2>
              <p>Dates come from the project’s commit history. Test results are on the <Link className="text-link" href="/proof">Proof page</Link>.</p>
            </div>
            <dl>
              {SHIPPED.map(({ date, label, changes }) => (
                <div key={date}>
                  <dt><time dateTime={date}>{label}</time></dt>
                  <dd><ul>{changes.map((c) => <li key={c}>{c}</li>)}</ul></dd>
                </div>
              ))}
            </dl>
          </section>
        </div>
      </main>
      <SiteFooter />
    </>
  );
}
