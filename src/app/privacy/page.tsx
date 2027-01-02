import type { Metadata } from 'next';
import Link from 'next/link';
import { Ledger, Legal, Outside, type LegalSection } from '@/components/info/Legal';
import { formatBytes, MODELS } from '@/lib/engine/profiles';
import { publicConfig } from '@/server/config';

export const metadata: Metadata = { title: 'Privacy', description: 'What LocalPad keeps in your browser, what its server receives and which other companies are involved.' };

const sizes = MODELS.map((m) => m.bytes.total);
const size = `Between ${formatBytes(Math.min(...sizes)).replace(' ', '\u00a0')} and ${formatBytes(Math.max(...sizes)).replace(' ', '\u00a0')} for each model`;

export default function PrivacyPage() {
  // The server's own settings decide what this page says is open, so the two can't disagree.
  const config = publicConfig();
  const chain = config.rpc.devnet || config.rpc['mainnet-beta'];

  const sections: LegalSection[] = [
    {
      id: 'conversations', title: 'Your conversations', body: (
        <>
          <p>The AI model runs in your browser tab. Your questions and its answers are not sent to LocalPad, to the agent’s creator or to anyone else. Our server has no address that accepts a conversation.</p>
          <p>A conversation disappears when you close the tab, unless you press Save chat. A saved chat stays in your browser.</p>
        </>
      ),
    },
    {
      id: 'browser', title: 'Kept in your browser', body: (
        <>
          <p>LocalPad stores these on your device. They stay there unless you publish a draft.</p>
          <Ledger rows={[
            { name: 'Model files', text: `${size}, downloaded once after you agree. They are in the browser’s cache storage, under names that start with webllm. The model for processors is under localpad-processor-model.` },
            { name: 'A mark while the model starts', text: 'Only when it runs on your processor. If the device runs out of memory and the page closes, LocalPad can tell you so. It is in session storage, and goes when the start ends or the tab closes.' },
            { name: 'Your documents', text: 'The text of files you give an agent on its page, cut into passages. They are used only for your own questions, and never become part of the agent.' },
            { name: 'Pages for offline use', text: 'The agent pages you opened, with this site’s code and fonts. They hold no question or answer. They are in cache storage, under names that start with localpad-offline.' },
            { name: 'Your choice of model', text: 'In local storage, if you changed it.' },
            { name: 'Drafts', text: 'Agents you write in Studio, with their notes and images. Notes made from a file are part of the draft, so they become public if you publish it.' },
            { name: 'Saved and recent agents', text: 'Which agents you saved, and the last 12 you ran.' },
            { name: 'Saved chats', text: 'Only conversations where you pressed Save chat.' },
            { name: 'One unsaved draft', text: 'If you leave Studio in the middle of an edit, a copy goes to local storage. It moves back to your drafts the next time Studio opens.' },
          ]} />
          <p>Your documents are in a browser database named localpad-documents. Drafts, agents and saved chats are in one named localpad. You can delete each kind, or all of it, in <Link className="text-link" href="/device">Device settings</Link>.</p>
        </>
      ),
    },
    {
      id: 'server', title: 'What our server receives', body: (
        <>
          <Ledger rows={[
            { name: 'Page requests', text: 'The page you ask for, your IP address and what your browser says about itself. Every website receives this.' },
            { name: 'Agent searches', text: 'What you type when you search for agents, because the list of published agents is on our server.' },
            { name: 'Agent pages', text: 'The token address of a published agent you open.' },
            { name: 'Token checks', text: `The token address, when you press a button that reads it from Solana.${chain ? '' : ' This site isn’t connected to Solana yet, so the check stops there.'}` },
          ]} />
          <p>To stop floods of requests, the server counts some of them under a one-way code made from your IP address. Our code doesn’t store the address itself. If a request fails, it logs the page address and the error.</p>
        </>
      ),
    },
    {
      id: 'publishing', title: 'If you publish or report', body: (
        <>
          <p>{config.publish ? 'Publishing is open. Our server receives and keeps the following only if you use it.' : 'Publishing isn’t open yet, so our server collects none of this today. This is what it is built to keep once publishing opens.'}</p>
          <Ledger rows={[
            { name: 'Your wallet address', text: 'It is public, next to every agent you publish. We never receive your keys or recovery phrase.' },
            { name: 'Your signatures', text: 'One proves that the wallet is yours. Another approves each version of an agent, and is public so that anyone can check it.' },
            { name: 'The agent', text: 'Its name, instructions and notes become public. Each version stays, and a later one doesn’t erase it.' },
            { name: 'A token you prepare', text: 'Its name, description, links, image and the unsigned transaction. The image is redrawn on your device first, which removes its location and camera details. All of it is sent when you test a launch. The image, name, description and links get a public address then, even if you stop.' },
            { name: 'Reports', text: 'The agent, the reason and what you write. We store no name, wallet or IP address with it, and never your conversation.' },
          ]} />
          <p>Sign-in requests and request counts are temporary. Once they are more than a day old, the next sign-in on the site deletes them.</p>
        </>
      ),
    },
    {
      id: 'cookies', title: 'Cookies and tracking', body: (
        <>
          <p>Reading pages and running agents sets no cookie. Signing in with a wallet sets one, named <span className="mono">__Host-localpad</span>. It holds your wallet address, the Solana network and an end time, and stops working after 30 minutes.</p>
          <p>There are no analytics, ads or tracking scripts. Your browser is told to let this site’s code contact only LocalPad and Hugging Face.</p>
        </>
      ),
    },
    {
      id: 'others', title: 'Other companies', body: (
        <Ledger rows={[
          { name: 'Hugging Face', text: <>Your browser downloads the model files from huggingface.co and its file servers. They see your IP address, your browser and which files you ask for. <Outside href="https://huggingface.co/privacy">Hugging Face privacy policy</Outside></> },
          { name: 'Vercel', text: <>Hosts this site, so every request passes through it and it can keep its own logs. <Outside href="https://vercel.com/legal/privacy-policy">Vercel privacy policy</Outside></> },
          { name: 'Neon', text: <>Runs our database: published agents, reports, sign-in requests and request counts. <Outside href="https://neon.com/privacy-policy">Neon privacy policy</Outside></> },
          { name: 'Helius', text: <>Runs the Solana node our server asks about token addresses. It sees our server, not you.{chain ? '' : ' This isn’t connected yet.'} <Outside href="https://www.helius.dev/privacy-policy">Helius privacy policy</Outside></> },
          { name: 'Your wallet', text: 'A wallet extension is a separate product with its own privacy policy. It shares your address with LocalPad only after you connect it.' },
        ]} />
      ),
    },
    {
      id: 'changes', title: 'Changes', body: <p>When what LocalPad stores or sends changes, this page changes with it and gets a new date.</p>,
    },
  ];

  return <Legal title="Privacy" lede="Your questions stay on your device. This page lists what LocalPad keeps, what it receives and who else is involved." changed={{ date: '2027-01-02', label: '2 January 2027' }} sections={sections} />;
}
