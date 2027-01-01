'use client';

import { useState, type FormEvent, type MouseEvent } from 'react';
import { Avatar } from '@/components/Avatar';
import { Icon } from '@/components/Icon';
import { useRuntime } from '@/components/Runtime';
import { LYRA } from '@/fixtures';
import { agentFromFixture } from '@/lib/agent';
import { firstQuestion } from '@/lib/chat/first-question';
import { quoteFor, retrieve } from '@/lib/retrieval';

const agent = agentFromFixture(LYRA);
const { manifest } = agent;
/** We wrote these answers, and the panel says so. The note and the quoted line come from the search every agent uses. */
const ANSWERS: Record<string, string> = {
  'Is the dev’s share locked?': 'Yes. The dev’s share is locked for 12 months.',
  'Can the dev mint more tokens?': 'No. Nobody can mint more tokens, not even the dev.',
  'Who can read this chat?': 'Only you. The chat stays on your device.',
  'Is there a listing date?': '',
};
const QUESTIONS = Object.keys(ANSWERS);

/** The notes on paper beside the chat: the ones its four questions use. */
const shown = LYRA.manifest.knowledge.slice(0, 3);

/** The product on the first screen: Lyra's notes beside a short written conversation, and a field that runs the real agent. */
export function LiveChat() {
  const [at, setAt] = useState(0);
  const [draft, setDraft] = useState('');
  const { openRun } = useRuntime();
  const question = QUESTIONS[at]!;
  const answer = ANSWERS[question];
  const hit = answer ? retrieve(manifest, question)[0] : undefined;
  const run = (text?: string) => {
    if (text) firstQuestion.choose(agent.key, text); else firstQuestion.drop();
    openRun(agent, 'hero');
  };
  // A plain form, so a press before the page's code has loaded opens the run link instead.
  const press = (e: MouseEvent) => { e.preventDefault(); run(); };
  const submit = (e: FormEvent) => { e.preventDefault(); if (draft.trim()) run(draft.trim()); };

  return (
    <section className="lc" aria-label="Example chat">
      <div className="lc-notes">
        <h2>Public notes</h2>
        <ul>{shown.map((n) => <li key={n.id} data-used={n.id === hit?.noteId}><strong>{n.title}</strong><p>{n.body}</p></li>)}</ul>
      </div>
      <div className="lc-chat">
        <header>
          <span className="lc-mark" data-run-origin="hero"><Avatar seed={agent.seed} size={44} /></span>
          <p><strong>{manifest.name}</strong><span className="mono">${manifest.symbol}</span></p>
          <form action="/"><button name="run" value={agent.seed} className="btn btn-small" onClick={press}><Icon name="play" size={16} />Run locally</button></form>
        </header>
        <div aria-live="polite"><div className="lc-talk" key={question}>
          <p className="said">{question}</p>
          <div className="lc-answer">
            {hit
              ? <><p>{answer}</p><figure className="quote"><blockquote>{quoteFor(question, hit)}</blockquote><figcaption>From “{hit.title}”, word for word</figcaption></figure></>
              : <p>{manifest.name}’s notes don’t cover that, so it won’t guess.</p>}
          </div>
        </div></div>
        <div className="lc-picks" role="group" aria-label="Questions to try">
          {/* Keyed by place, so the pressed button keeps the focus while the next question moves into it. */}
          {[1, 2, 3].map((by) => {
            const next = (at + by) % QUESTIONS.length;
            return <button key={by} type="button" onClick={() => setAt(next)}>{QUESTIONS[next]}</button>;
          })}
        </div>
        <form className="lc-ask" onSubmit={submit}>
          <input value={draft} onChange={(e) => setDraft(e.target.value)} maxLength={160} placeholder="Ask Lyra yourself" aria-label="Ask Lyra yourself" autoComplete="off" />
          <button className="send" aria-label="Run Lyra with this question" disabled={!draft.trim()}><Icon name="arrow-up" size={20} /></button>
        </form>
        <p className="lc-foot">We wrote the answers above as an example. Yours come from the model on your device.</p>
      </div>
    </section>
  );
}
