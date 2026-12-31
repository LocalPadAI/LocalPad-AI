import type { Metadata } from 'next';
import Link from 'next/link';
import { Ledger, Legal, Outside, type LegalSection } from '@/components/info/Legal';
import { PROCESSOR_MODEL } from '@/lib/engine/profiles';
import { LINKS } from '@/lib/links';

export const metadata: Metadata = { title: 'Terms', description: 'The rules for using LocalPad: agents, answers, publishing, tokens, code and licences.' };

const APACHE = <Outside href="https://www.apache.org/licenses/LICENSE-2.0">Apache License 2.0</Outside>;
const OFL = <Outside href="https://openfontlicense.org">SIL Open Font License 1.1</Outside>;

const sections: LegalSection[] = [
  {
    id: 'using', title: 'Using LocalPad', body: (
      <>
        <p>LocalPad lets you run AI agents in your browser and write your own. By using the site you accept these terms. If you don’t accept them, please don’t use it.</p>
        <p>You need no account or wallet to run an agent. The model runs on your device, so it uses your storage, your battery and your connection for the first download.</p>
      </>
    ),
  },
  {
    id: 'answers', title: 'Answers can be wrong', body: (
      <>
        <p>Agents use a small AI model. It can misread a note, leave something out or make something up, and the notes themselves can be wrong or old. Open the source and check it before you rely on an answer.</p>
        <p>The example agents were written by LocalPad so you can try things out. They have no token.</p>
      </>
    ),
  },
  {
    id: 'advice', title: 'No financial advice', body: <p>Nothing on this site, and nothing an agent says, is financial, legal or tax advice. It is not a suggestion to buy, sell or hold a token.</p>,
  },
  {
    id: 'publishing', title: 'If you publish an agent', body: (
      <>
        <p>Studio tells you whether publishing is open. When you publish an agent:</p>
        <ul>
          <li>Its name, instructions and notes are public, together with your wallet address and signature.</li>
          <li>Each version is permanent. You can publish a new one, but you can’t change or erase an old one. Leave out anything private.</li>
          <li>You are responsible for what you publish, and you need the right to use it.</li>
          <li>Don’t pretend to be someone else, trick people out of money, or publish anything harmful or illegal.</li>
        </ul>
        <p>LocalPad can stop showing an agent, for example after a report. Copies that other people made can still exist.</p>
      </>
    ),
  },
  {
    id: 'tokens', title: 'Tokens and wallets', body: (
      <>
        <p>Tokens carry risk. A token can lose all of its value, and a transaction on Solana can’t be undone.</p>
        <p>LocalPad does not recommend a token by showing its agent. The creator check shows which wallet made the token. It says nothing about who that person is or what they plan.</p>
        <p>LocalPad doesn’t hold your keys or your funds, and never asks for a recovery phrase. Read what your wallet shows you before you approve it.</p>
      </>
    ),
  },
  {
    id: 'as-is', title: 'Offered as is', body: (
      <>
        <p>LocalPad is offered as is. It can have faults, be unavailable, change or stop, and we don’t promise that it fits a particular purpose. The <Link className="text-link" href="/roadmap">Roadmap</Link> lists what is untested or unfinished.</p>
        <p>As far as the law allows, LocalPad is not liable for losses that come from using the site, an agent’s answers or a token. These terms don’t take away rights that the law gives you.</p>
      </>
    ),
  },
  {
    id: 'licences', title: 'Code and licences', body: (
      <>
        {LINKS.github && (
          <>
            <p>LocalPad’s code is <Outside href={LINKS.github}>on GitHub</Outside> under the <Outside href={`${LINKS.github}/blob/HEAD/LICENSE`}>MIT licence</Outside>, so you can use, change and share it. The licence does not cover the LocalPad name and logo.</p>
            <p>You can report a fault as a <Outside href={`${LINKS.github}/issues`}>GitHub issue</Outside>. Everyone can read issues, so leave out private details and anything that would help someone attack the site.</p>
          </>
        )}
        <p>Work by others keeps its own licence:</p>
        <Ledger rows={[
          { name: 'Qwen3 0.6B and 1.7B', text: <>The AI models, by the Qwen team. {APACHE}</> },
          { name: 'Qwen3 0.6B for processors', text: <>The same model in another file format, <Outside href={PROCESSOR_MODEL.source}>converted by Unsloth</Outside>. {APACHE}</> },
          { name: 'WebLLM and MLC', text: <>Run the model in the browser. {APACHE}, with a <a className="text-link" href="/models/NOTICE.txt" target="_blank" rel="noreferrer">notice for the compiled files</a></> },
          { name: 'wllama and llama.cpp', text: <>Run the model on the processor. MIT licence, in the <a className="text-link" href="/models/NOTICE.txt" target="_blank" rel="noreferrer">same notice</a></> },
          { name: 'Geist and Gelasio', text: <>The typefaces. {OFL}</> },
          { name: 'Packages', text: 'React, Next.js and the other packages listed in the code keep their own licences.' },
        ]} />
      </>
    ),
  },
  {
    id: 'changes', title: 'Changes', body: <p>These terms can change as LocalPad does. The date on this page shows when they last did. How we handle data is on the <Link className="text-link" href="/privacy">Privacy page</Link>.</p>,
  },
];

export default function TermsPage() {
  return <Legal title="Terms" lede="The rules for using LocalPad, in plain words." changed={{ date: '2026-12-31', label: '31 December 2026' }} sections={sections} />;
}
