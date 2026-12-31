import Link from 'next/link';
import type { ReactNode } from 'react';
import type { Checks } from '@/lib/checks';
import { pageCsp } from '@/lib/csp';
import lock from '@/lib/engine/model-lock.json';
import processor from '@/lib/engine/processor-lock.json';
import { DEFAULT_PROFILE, formatBytes, MODELS, PROCESSOR_MODEL } from '@/lib/engine/profiles';
import { LINKS } from '@/lib/links';
import { STACK, type Tech } from '@/lib/stack';
import { Icon } from '../Icon';
import { TechMark } from '../TechMark';
import { AnswerTest, type AnswerRecord } from './AnswerTest';
import { ContactTest } from './ContactTest';
import { CopyCommand, Fingerprint } from './Fingerprint';

const pinned = lock.profiles[DEFAULT_PROFILE.profile];
const hex = (sri: string) => Buffer.from(sri.replace(/^sha256-/, ''), 'base64').toString('hex');
const print = hex(pinned.integrity.model_lib);
const file = `/models/${pinned.wasm}`;
const upstream = `https://raw.githubusercontent.com/mlc-ai/binary-mlc-llm-libs/main/web-llm-models/${lock.modelLibrary}/${pinned.wasm}`;
const count = (n: number) => n.toLocaleString('en-US');
const total = formatBytes(pinned.bytes.total).replace(' ', '\u00a0');
/** Read from the policy the site really sends, so this page cannot drift from it. */
const allowed = pageCsp('', false).split('; ').find((d) => d.startsWith('connect-src'))!.split(' ').slice(1);
const onProcessor = formatBytes(PROCESSOR_MODEL.bytes.total).replace(' ', '\u00a0');
const HOSTS: Record<string, { name: string; why: string }> = {
  "'self'": { name: 'This site', why: 'Sends the pages, the public notes and the compiled model code.' },
  'https://huggingface.co': { name: 'Hugging Face', why: 'Sends the model files, once, after you agree.' },
  'https://*.hf.co': { name: 'Hugging Face’s file servers', why: 'It passes large downloads on to these.' },
};

/** A path in the public code. It is a link once the repository's address is set in links.ts. */
function Source({ path, children = path }: { path: string; children?: ReactNode }) {
  if (!LINKS.github) return <code>{children}</code>;
  const kind = path.split('/').at(-1)!.includes('.') ? 'blob' : 'tree';
  return <a className="text-link" href={`${LINKS.github.replace(/\/$/, '')}/${kind}/main/${path}`} target="_blank" rel="noreferrer"><code>{children}</code></a>;
}

export function ProofRecord({ checks, answers, origin }: { checks: Checks; answers: AnswerRecord; origin: string }) {
  return (
    <div className="wrap proof">
      <header className="proof-head">
        <h1>Check it <em>yourself</em></h1>
        <div>
          <p>LocalPad answers your questions inside your browser. It never sends them to us or to an agent’s creator. Here are three checks you can run, and our own results.</p>
          <p className="proof-jump"><a className="text-link" href="#contact">Who this page talks to</a><a className="text-link" href="#offline">Turn off the network</a><a className="text-link" href="#gaps">What we haven’t tested</a></p>
        </div>
      </header>

      <section className="proof-print" aria-labelledby="print">
        <Fingerprint url={file} expected={print} size={pinned.bytes.wasm} source={<Source path="src/lib/engine/model-lock.json">model-lock.json</Source>} title={<h2 id="print">Is this the model code its makers published?</h2>}>
          <p>The model runs through one compiled file that this site serves. Its <span className="nowrap">SHA-256</span> is a fingerprint: change one byte and you get a different one.</p>
        </Fingerprint>
        <div className="proof-without">
          <div>
            <h3>Or leave this page out of it</h3>
            <p>A dishonest page could fake a match. These commands use only your own terminal. The first reads our file, the second reads the original from MLC, who compiled it. Both gave the pinned fingerprint on {checks.upstreamCompared}.</p>
          </div>
          <div>
            <CopyCommand name="our file" command={`curl -s ${origin}${file} | shasum -a 256`} />
            <CopyCommand name="MLC’s file" command={`curl -s ${upstream} | shasum -a 256`} />
          </div>
        </div>
      </section>

      <section className="proof-contact" aria-labelledby="contact">
        <h2 id="contact">Who can this page talk to?</h2>
        <p className="proof-lead">Every page here arrives with a rule that your browser enforces. Scripts on the page can contact the addresses on this list and no others.</p>
        <dl className="contact-line">
          {allowed.map((token) => (
            <div key={token}><dt><code>{token}</code></dt><dd><strong>{HOSTS[token]?.name ?? 'Allowed'}</strong>{HOSTS[token]?.why}</dd></div>
          ))}
          <div className="contact-else"><dt>Anyone else</dt><dd><ContactTest /></dd></div>
        </dl>
        <p className="proof-aside">The rule can’t show what is sent to the addresses it allows. The next test can. The rule is set in <Source path="src/lib/csp.ts" />. The server’s routes are in <Source path="src/app/api" />, and none of them takes a question for an agent.</p>
      </section>

      <Offline checks={checks} />
      <Results checks={checks} />

      <section className="proof-answers" aria-labelledby="answers">
        <h2 id="answers">How often is it <em>right?</em></h2>
        {answers.items.length > 0 ? (
          <>
            <p className="proof-lead">We asked the real model questions with known answers, and some that the notes don’t cover.{answers.model === processor.modelId && ' It ran on one processor core, in a browser without a graphics chip.'}{answers.ranAt && ` ${day(answers.ranAt)}.`}</p>
            <p className="proof-lead">We wrote the questions. After a first run we fixed a search mistake and a marking mistake it showed, then asked all of them again. <Source path="QA.md">What changed</Source></p>
            <AnswerTest record={answers} />
          </>
        ) : (
          <p className="proof-lead">We don’t have a figure yet. The scored run with the real model isn’t finished. Until it is, open the note under an answer before you rely on it.</p>
        )}
      </section>

      <Gaps checks={checks} />
      <Parts />
    </div>
  );
}

function day(iso: string) {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
}
const wait = (seconds: number) => (seconds < 90 ? `${seconds}\u00a0s` : `${Math.round(seconds / 60)}\u00a0minutes`);

type Mark = 'held' | 'failed' | 'open';
function Offline({ checks: { real } }: { checks: Checks }) {
  const later = real.offlineSwitch;
  const held = (ok: boolean): Mark => (ok ? 'held' : 'failed');
  const open = { mark: 'open' as const, text: 'Not finished' };
  const steps: { act: ReactNode; see: ReactNode; ours: { mark: Mark; text: string } }[] = [
    {
      act: <>Open <Link className="text-link" href="/discover">Discover</Link> and press Run beside Lyra.</>,
      see: <>A sheet that names the download and waits for you to agree.</>,
      ours: { mark: 'held', text: 'It waited' },
    },
    {
      act: <>Press Download &amp; run.</>,
      see: <>A field that says “Ask Lyra a question”.</>,
      ours: { mark: 'held', text: `Ready in about ${real.readySeconds}\u00a0s on a data-centre connection` },
    },
    {
      act: <>Turn off wifi and mobile data.</>,
      see: <>No change. Everything it needs is in the tab.</>,
      ours: { mark: 'held', text: 'All network access blocked' },
    },
    {
      act: <>Ask “Who can read this chat?”, or anything else.</>,
      see: <>An answer, with the note it came from.</>,
      ours: { mark: 'held', text: `Answered in ${wait(real.offline.seconds)}, with an imitated graphics chip` },
    },
    {
      act: <>Close Lyra, press Run beside Tide and ask “Can two tokens share a ticker?”</>,
      see: <>An answer from Tide’s notes. No second download.</>,
      ours: later ? { mark: held(Boolean(later.own.answer)), text: later.own.answer ? `Answered in ${wait(later.own.seconds)}` : 'No answer' } : open,
    },
    {
      act: <>Ask Tide “How much does the dev hold?”</>,
      see: <>“Tide’s notes don’t cover that.” Nothing carries over from Lyra.</>,
      ours: later ? { mark: held(later.keptApart), text: later.keptApart ? 'Nothing carried over' : 'Lyra’s notes showed up' } : open,
    },
  ];
  return (
    <section className="proof-offline" aria-labelledby="offline">
      <div className="proof-intro">
        <h2 id="offline">Turn off the <em>network,</em> then ask</h2>
        <p>With no connection, a question has nowhere to go. Your browser needs room for {total}, or {onProcessor} if the model runs on your processor. <Link className="text-link" href="/device">Check this device</Link></p>
      </div>
      <div className="steps-head" aria-hidden="true"><span>Do this</span><span>You should see</span><span>Our run, real model</span></div>
      <ol className="steps">
        {steps.map(({ act, see, ours }, i) => (
          <li key={i}>
            <p className="steps-act">{act}</p>
            <p className="steps-see"><span className="steps-name">You should see </span>{see}</p>
            <p className="steps-ours" data-mark={ours.mark}><span className="steps-name">Our run </span><Result mark={ours.mark} />{ours.text}</p>
          </li>
        ))}
      </ol>
      {later?.note && <p className="proof-aside">{later.note}</p>}
      <div className="proof-notes">
        <p><strong>Stay on Discover for the switch.</strong> Without a network, only agents whose own page you opened before can load again. Other pages can’t. Our own run used a script, and started from Lyra’s page. Read it in <Source path="tests/real/proof.spec.ts" />.</p>
        <p><strong>Prefer to stay online?</strong> Open your browser’s developer tools and choose Network. Once the model is ready, clear the list and ask. Your question adds nothing to it. The notes are searched in the tab, by <Source path="src/lib/retrieval.ts" />.</p>
      </div>
    </section>
  );
}

/** A mark and a word for people who can't see it. Shape carries the meaning, colour only helps. */
function Result({ mark }: { mark: Mark }) {
  return (
    <>
      <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        {mark === 'held' ? <path d="M1.5 7.5L5.2 11 12.5 3" /> : mark === 'failed' ? <path d="M2.5 2.5L11.5 11.5M11.5 2.5L2.5 11.5" /> : <circle cx="7" cy="7" r="5" strokeDasharray="2.2 3" />}
      </svg>
      <span className="visually-hidden">{mark === 'held' ? 'Passed: ' : mark === 'failed' ? 'Failed: ' : ''}</span>
    </>
  );
}

function Results({ checks: { real, processor: cpu, standIn, updated } }: { checks: Checks }) {
  const later = real.offlineSwitch;
  return (
    <section className="proof-results" aria-labelledby="results">
      <h2 id="results">What we tested</h2>
      <div className="specimen">
        <figure>
          <figcaption>“{real.offline.question}”</figcaption>
          <blockquote>{real.offline.answer}</blockquote>
          <p>Written by the real model with all network access blocked. It cited the note “{real.offline.source}”. It took {count(real.offline.seconds)} seconds, because the test machine has no graphics card and had to imitate one.</p>
          {real.failed && <p>{real.failed.how} “{real.failed.answer}” {real.failed.since}</p>}
          {LINKS.github && (
            <div className="specimen-public">
              <h3>GitHub runs this test too</h3>
              <p>On {cpu.onGitHub.ranOn} one of its machines downloaded the model for processors and blocked the network. Lyra answered “{cpu.onGitHub.answer}” in {cpu.onGitHub.seconds} seconds. The test runs again every Monday, and everyone can see whether it passed.</p>
              <p className="specimen-links">
                <a className="text-link" href={`${LINKS.github}/actions/runs/${cpu.onGitHub.run}`} target="_blank" rel="noreferrer">That run</a>
                <a className="text-link" href={`${LINKS.github}/actions/workflows/real-model.yml`} target="_blank" rel="noreferrer">All runs</a>
              </p>
            </div>
          )}
        </figure>
        <div>
          <h3>With the real model</h3>
          <dl className="facts">
            <div><dt>Model</dt><dd>{real.model}</dd></div>
            <div><dt>Browser</dt><dd>{real.browser}</dd></div>
            <div><dt>First download</dt><dd className="numeric">{total}, ready in about {real.readySeconds} s</dd></div>
            <div><dt>Next start</dt><dd className="numeric">Under {real.cachedStartSeconds} s, no model file fetched</dd></div>
            <div><dt>Second agent, offline</dt><dd>{later ? (later.passed ? 'Passed' : 'Failed') : 'Not finished'}</dd></div>
            <div><dt>Requests holding the question</dt><dd className="numeric">{later ? count(later.requestsWithQuestion) : 'Not finished'}</dd></div>
          </dl>
          <p className="specimen-device">{real.device}</p>
          <h3>In a browser without a graphics chip</h3>
          <dl className="facts">
            <div><dt>Model</dt><dd>{cpu.model}</dd></div>
            <div><dt>Browser</dt><dd>{cpu.browser}</dd></div>
            <div><dt>First download</dt><dd className="numeric">{onProcessor}, stopped and resumed, ready in {cpu.readySeconds} s</dd></div>
            <div><dt>Next start</dt><dd className="numeric">{cpu.cachedStartSeconds} s, no model file fetched</dd></div>
            <div><dt>Lyra, offline</dt><dd className="numeric">First words after {cpu.offline.firstSeconds} s, whole answer after {cpu.offline.seconds} s</dd></div>
            <div><dt>Second agent, offline</dt><dd>{cpu.keptApart ? 'Passed' : 'Failed'}</dd></div>
            <div><dt>Requests holding the question</dt><dd className="numeric">{count(cpu.requestsWithQuestion)}</dd></div>
          </dl>
          <p className="specimen-device">{cpu.device} {cpu.others}</p>
        </div>
      </div>
      <div className="standin">
        <div>
          <h3>With a stand-in</h3>
          <p>These suites never run the model. A stand-in repeats lines from the notes, so they test the site around it. They say nothing about the quality of an answer.</p>
        </div>
        <ul>
          {standIn.map((s) => (
            <li key={s.name}>
              <p className="standin-count numeric" data-short={s.passed < s.total || undefined}>{s.passed}<span> of {s.total} passed</span></p>
              <div><h4>{s.name}</h4><p>{s.covers}</p></div>
            </li>
          ))}
        </ul>
      </div>
      <p className="proof-aside">Last updated {updated}. The full record is <Source path="QA.md" />, the raw log and pictures of the real run are in <Source path="docs/real-run" />, and every suite is under <Source path="tests" />.</p>
    </section>
  );
}

function Gaps({ checks }: { checks: Checks }) {
  const models = MODELS.filter((m) => !m.tested).map((m) => `${m.family}, ${m.label}`);
  const untested = models.length ? [{ what: 'The other models you can choose', note: `${models.join('. ')}. Their files are pinned and measured. We haven’t run them from start to finish.` }, ...checks.untested] : checks.untested;
  return (
    <section className="proof-gaps" id="gaps" aria-labelledby="gaps-title">
      <h2 id="gaps-title">What we <em>haven’t</em> tested</h2>
      <ul className="gaps-main">{untested.map((g) => <li key={g.what}><h3>{g.what}</h3>{g.note && <p>{g.note}</p>}</li>)}</ul>
      <div className="gaps-rest">
        <div>
          <h3>Switched off on this site</h3>
          <dl>{checks.off.map((g) => <div key={g.what}><dt>{g.what}</dt><dd>{g.note}</dd></div>)}</dl>
        </div>
        <div>
          <h3>Not done</h3>
          <dl>{checks.unwritten.map((g) => <div key={g.what}><dt>{g.what}</dt><dd>{g.note}</dd></div>)}</dl>
        </div>
      </div>
    </section>
  );
}

const WHERE: Record<Tech['where'], string> = { device: 'On your device', network: 'Over the network', site: 'Behind this site' };
function Parts() {
  const files: { name: string; from: string; bytes: number; print: ReactNode }[] = [
    { name: `Weights, in ${pinned.shards} parts`, from: 'huggingface.co', bytes: pinned.bytes.weights, print: 'Pinned to the commit. LocalPad doesn’t fingerprint these in your browser.' },
    { name: 'Tokenizer', from: 'huggingface.co', bytes: pinned.bytes.tokenizer, print: <code>{hex(pinned.integrity.tokenizer['tokenizer.json'])}</code> },
    { name: 'Compiled model code', from: 'This site', bytes: pinned.bytes.wasm, print: <code>{print}</code> },
    { name: 'Settings and file index', from: 'huggingface.co', bytes: pinned.bytes.metadata, print: <><code>{hex(pinned.integrity.config)}</code> for the settings. The index is only pinned.</> },
  ];
  return (
    <section className="proof-parts" aria-labelledby="parts">
      <h2 id="parts">What it is made of</h2>
      {(['device', 'network', 'site'] as const).map((where) => (
        <div className="parts-group" key={where}>
          <h3>{WHERE[where]}</h3>
          <ul>
            {STACK.filter((t) => t.where === where).map((t) => (
              <li key={t.id}>
                <span className="parts-mark">{t.mark && <TechMark name={t.mark} size={20} />}</span>
                <a className="parts-name" href={t.href} target="_blank" rel="noreferrer">{t.name}<Icon name="arrow-out" size={16} /></a>
                <span className="parts-version">{t.version}</span>
                <span className="parts-does">{t.does}</span>
              </li>
            ))}
          </ul>
        </div>
      ))}
      <div className="parts-files">
        <div>
          <h3>The model, file by file</h3>
          <p>{DEFAULT_PROFILE.modelId}, {count(pinned.bytes.total)} bytes in all. Every address contains one commit, so a later change on Hugging Face can’t swap the files.</p>
          <p><a className="text-link" href={`${DEFAULT_PROFILE.source}/tree/${pinned.commit}`} target="_blank" rel="noreferrer">See the files at this commit</a></p>
          <p className="parts-commit"><code>{pinned.commit}</code></p>
        </div>
        <ul>
          {files.map((f) => (
            <li key={f.name}>
              <h4>{f.name}</h4><p className="parts-from">{f.from}</p><p className="parts-bytes numeric">{count(f.bytes)} bytes</p>
              <p className="parts-print">{typeof f.print === 'string' ? f.print : <><span>SHA-256 </span>{f.print}</>}</p>
            </li>
          ))}
        </ul>
      </div>
      <p className="proof-aside">Where a fingerprint is listed, LocalPad compares it before the model starts and stops if it differs. That happens in <Source path="src/lib/engine/webllm.ts" />.</p>
      <p className="proof-aside">Browsers without a graphics chip get another file, <a className="text-link" href={`${PROCESSOR_MODEL.source}/tree/${processor.commit}`} target="_blank" rel="noreferrer">{processor.file}</a>, converted by Unsloth. It has {count(processor.bytes)} bytes, and its SHA-256 is <code>{processor.sha256}</code>. LocalPad checks all of it while it downloads, piece by piece, and keeps only the pieces that match. That happens in <Source path="src/lib/engine/processor-download.ts" />.</p>
      <p className="proof-aside">Names and marks belong to their owners. LocalPad is independent and not endorsed by them.</p>
    </section>
  );
}
