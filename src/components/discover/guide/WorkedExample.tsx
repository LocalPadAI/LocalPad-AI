'use client';

import { useState } from 'react';
import { LYRA } from '@/fixtures';
import { agentFromFixture } from '@/lib/agent';
import { quoteFor, retrieve, terms, type Excerpt } from '@/lib/retrieval';
import { Icon } from '../../Icon';
import { SourceSheet, type SourceTarget } from '../../Notes';
import { Rosette } from '../../Rosette';
import { ThreadBand } from '../../ThreadBand';
import { useRuntime } from '../../Runtime';

const agent = agentFromFixture(LYRA);
const { manifest } = agent;
/** The written answer is ours. The note, the match and the quote come from the code every agent uses. */
const QUESTIONS = [
  { text: 'When are office hours?', answer: 'Thursdays at 17:00 UTC. Bring a draft of fewer than 200 words for feedback.' },
  { text: 'What changed this week?', answer: null },
] as const;

export function WorkedExample() {
  const [picked, setPicked] = useState(0);
  const [source, setSource] = useState<SourceTarget | null>(null);
  const { openRun } = useRuntime();
  const { text, answer } = QUESTIONS[picked]!;
  const excerpts = retrieve(manifest, text);
  const hit = excerpts[0] ?? null;

  return (
    <section className="worked" aria-label="Worked example">
      <ol>
        <li className="worked-step">
          <div className="worked-text">
            <h2>Someone asks a question</h2>
            <p>They opened Lyra from a link. The question is typed in their tab and stays there.</p>
            <div className="worked-pick" role="group" aria-label="Question to follow">
              {QUESTIONS.map((q, i) => (
                <button key={q.text} type="button" aria-pressed={i === picked} onClick={() => setPicked(i)}><i>{i === picked && <Icon name="check" size={17} />}</i>{q.text}</button>
              ))}
            </div>
          </div>
          <div className="worked-stage">
            <div className="worked-agent">
              <Rosette seed={agent.seed} size={44} />
              <p><strong>{manifest.name}</strong><span className="mono">${manifest.symbol}</span></p>
              <span className="worked-label">Worked example</span>
            </div>
            <p className="said">{text}</p>
          </div>
        </li>
        <li className="worked-step">
          <div className="worked-text">
            <h2>The browser looks through the notes</h2>
            <p>Lyra has two public notes. Ordinary code compares their words with the question before any AI runs.</p>
            <p className="worked-result" aria-live="polite">{hit ? <>It picks “{hit.title}”.</> : 'Neither note covers this one.'}</p>
          </div>
          <div className="worked-stage">
            <ThreadBand className="worked-band" />
            <div className="worked-notes">
              {manifest.knowledge.map((note) => (
                <article key={note.id} data-picked={note.id === hit?.noteId}>
                  <h3><Matched text={note.title} question={text} /></h3>
                  <p>{note.body}</p>
                </article>
              ))}
            </div>
          </div>
        </li>
        <li className="worked-step">
          <div className="worked-text">
            <h2>{hit ? 'The model writes, the note backs it up' : 'Lyra says it doesn’t know'}</h2>
            <p>{hit
              ? 'The model on this device turns the note into an answer. LocalPad adds the original line and a link to the note, so you can check it.'
              : 'With no note to work from, the model isn’t asked at all. You see which topics the notes do cover.'}</p>
          </div>
          <div className="worked-stage">
            <div className="answer">
              <Rosette seed={agent.seed} size={36} />
              <div className="answer-body">
                {hit && answer
                  ? <Found excerpt={hit} question={text} answer={answer} onSource={() => setSource({ noteId: hit.noteId, excerpt: hit })} />
                  : (
                    <>
                      <p>{manifest.name}’s notes don’t cover that. They do cover:</p>
                      <div className="chips">{manifest.knowledge.map((n) => <Chip key={n.id} title={n.title} onClick={() => setSource({ noteId: n.id })} />)}</div>
                    </>
                  )}
              </div>
            </div>
          </div>
        </li>
      </ol>
      <div className="worked-foot">
        <p>{hit ? 'We wrote this answer for the page. The note search ran in your browser just now. Lyra’s own wording will differ.' : 'The note search ran in your browser just now. This is the reply Lyra gives when it finds nothing.'}</p>
        <button type="button" className="btn btn-primary" onClick={() => openRun(agent)}><Icon name="play" size={15} />Run Lyra yourself</button>
      </div>
      <SourceSheet manifest={manifest} target={source} onClose={() => setSource(null)} />
    </section>
  );
}

function Found({ excerpt, question, answer, onSource }: { excerpt: Excerpt; question: string; answer: string; onSource: () => void }) {
  return (
    <>
      <p>{answer}</p>
      <figure className="quote"><blockquote>{quoteFor(question, excerpt)}</blockquote><figcaption>From the note, word for word</figcaption></figure>
      <div className="chips"><Chip title={excerpt.title} onClick={onSource} /></div>
    </>
  );
}

function Chip({ title, onClick }: { title: string; onClick: () => void }) {
  return <button type="button" className="chip" onClick={onClick}><Icon name="source" size={16} /><span>{title}</span><Icon name="arrow-out" size={15} /></button>;
}

/** Marks the words the search matched, using the search's own word forms. */
function Matched({ text, question }: { text: string; question: string }) {
  const wanted = new Set(terms(question));
  return text.split(/(\s+)/).map((word, i) => (terms(word).some((t) => wanted.has(t)) ? <mark key={i}>{word}</mark> : word));
}
