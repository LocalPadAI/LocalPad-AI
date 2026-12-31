import type { Metadata } from 'next';
import Link from 'next/link';
import { WorkedExample } from '@/components/discover/guide/WorkedExample';
import { Fine } from '@/components/Fine';
import { Icon } from '@/components/Icon';
import { SiteFooter } from '@/components/SiteFooter';
import { SiteHeader } from '@/components/SiteHeader';
import lock from '@/lib/engine/model-lock.json';
import { DEFAULT_PROFILE, formatBytes, PROCESSOR_MODEL } from '@/lib/engine/profiles';

export const metadata: Metadata = { title: 'How it works', description: 'One question to an example agent, followed from start to finish. What is downloaded, what stays on your device and what is public.' };

const pinned = lock.profiles[DEFAULT_PROFILE.profile];
/** Keeps the number and its unit on one line. */
const size = (bytes: number) => formatBytes(bytes).replace(' ', '\u00a0');
const total = size(pinned.bytes.total);
const remote = size(pinned.bytes.total - pinned.bytes.wasm);
const local = size(pinned.bytes.wasm);

export default function HowItWorksPage() {
  return (
    <>
      <SiteHeader ruled />
      <main id="main" className="page">
        <div className="page-wash" />
        <div className="wrap guide">
          <div className="page-head">
            <h1>Follow <em>one question</em></h1>
            <p>Lyra is an example agent for a made-up token. Here’s what happens when someone asks it something.</p>
          </div>

          <WorkedExample />

          <section className="guide-download" aria-labelledby="download">
            <div>
              <h2 id="download">What is downloaded</h2>
              <p className="guide-figure numeric">{total}</p>
            </div>
            <div className="guide-download-text">
              <p>That’s the default AI model, fetched after you press Download &amp; run. It stays in this browser, and every LocalPad agent uses the same copy. You can choose another model before the download. If your browser offers no graphics chip, you get a version for the processor instead. It’s {size(PROCESSOR_MODEL.bytes.total)}, and it’s slower.</p>
              <dl className="facts">
                <div><dt>Model</dt><dd>{DEFAULT_PROFILE.family}</dd></div>
                <div><dt>License</dt><dd>{DEFAULT_PROFILE.license}</dd></div>
                <div><dt>From huggingface.co</dt><dd className="numeric">{remote}</dd></div>
                <div><dt>Runtime, from this site</dt><dd className="numeric">{local}</dd></div>
                <div><dt>Version</dt><dd><a className="text-link" href={`${DEFAULT_PROFILE.source}/tree/${pinned.commit}`} target="_blank" rel="noreferrer">Pinned to <span className="mono">{pinned.commit.slice(0, 7)}</span></a></dd></div>
              </dl>
            </div>
          </section>

          <section className="guide-creator" aria-labelledby="creator">
            <h2 id="creator">The creator can’t see anything you type</h2>
            <p>Questions, answers and saved chats never reach the creator or LocalPad. The creator’s notes, instructions and settings are public, and you can read all of them. <a className="text-link" href="/api/examples/lyra" target="_blank" rel="noreferrer">Open Lyra’s public manifest</a> to see a complete one.</p>
          </section>

          <section className="guide-close" aria-labelledby="close">
            <div className="guide-close-head">
              <h2 id="close">When the tab closes</h2>
              <p>The agent stops. Nothing keeps running in the background.</p>
            </div>
            <dl className="guide-ledger">
              <div><dt>Your conversation</dt><dd>Gone, unless you chose Save chat</dd></div>
              <div><dt>The model in memory</dt><dd>Released</dd></div>
              <div><dt>The model files</dt><dd>Kept, so the next start needs no download</dd></div>
              <div><dt>Drafts and saved agents</dt><dd>Kept in this browser</dd></div>
            </dl>
            <div className="guide-remove">
              <p>To delete the model files, open Device settings and press Remove model files. The browser can also clear them by itself when the disk is nearly full.</p>
              <Link href="/device" className="btn"><Icon name="device" />Device settings</Link>
            </div>
          </section>

          <section className="guide-network" aria-labelledby="network">
            <h2 id="network">What uses the network</h2>
            <div className="guide-map">
              <div className="guide-tab">
                <h3>Your tab</h3>
                <p>Your questions, the note search, the model and its answers.</p>
              </div>
              <Fan />
              <dl>
                <div><dt className="mono">huggingface.co</dt><dd>Sends the model files, once.</dd></div>
                <div><dt className="mono">This site</dt><dd>Sends the pages, public notes and the list of published agents. It receives what you type when you search for agents.</dd></div>
                <div><dt className="mono">Solana</dt><dd>Answers when you press the button that reads a mint. It gets the mint address, through this site.</dd></div>
              </dl>
            </div>
          </section>

          <section className="guide-wrong" aria-labelledby="wrong">
            <h2 id="wrong">Answers can be wrong</h2>
            <div>
              <p>This is a small model. It can misread a note, and a note can be out of date. LocalPad flags days, times and numbers that aren’t in the notes, but it can’t catch every mistake.</p>
              <p>Open the source before you rely on an answer. An agent can’t hold keys, move funds or ask your wallet to sign.</p>
              <p className="guide-links"><Link className="text-link" href="/discover">Find an agent</Link><Link className="text-link" href="/create">Write your own</Link></p>
            </div>
          </section>
        </div>
      </main>
      <SiteFooter />
    </>
  );
}

/** Threads leave the tab, cross in one knot, and the same threads reach the three places it talks to. */
function Fan() {
  const ends = [50, 150, 250];
  const each = 5;
  const last = ends.length * each - 1;
  return (
    <Fine className="guide-fan" viewBox="0 0 240 300">
      {ends.flatMap((end, group) => Array.from({ length: each }, (_, i) => {
        // The thread that leaves lowest arrives highest, so all of them cross.
        const y = (150 + (last / 2 - group * each - i) * 5.4).toFixed(2);
        const to = (end + (i - (each - 1) / 2) * 5).toFixed(2);
        return <path key={`${group}-${i}`} vectorEffect="non-scaling-stroke" d={`M0 ${y}C40 ${y} 56 150 86 150S152 ${to} 240 ${to}`} />;
      }))}
    </Fine>
  );
}
