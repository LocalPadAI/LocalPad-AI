'use client';

import { useState } from 'react';

export type Verdict = 'right' | 'wrong' | 'missed' | 'declined';
export type AnswerItem = { agent: string; question: string; covered: boolean; expected: string; answer: string; verdict: Verdict };
export type AnswerRecord = { ranAt: string | null; model: string | null; device: string | null; items: AnswerItem[] };

const VERDICTS: readonly { id: Verdict; label: string; means: string }[] = [
  { id: 'right', label: 'Right', means: 'The notes had the answer and it gave it.' },
  { id: 'wrong', label: 'Wrong', means: 'It gave an answer that the notes don’t support.' },
  { id: 'missed', label: 'Missed', means: 'The notes had the answer, but it said they don’t cover it.' },
  { id: 'declined', label: 'Rightly declined', means: 'The notes don’t cover it, and it said so.' },
];
const good = (v: Verdict) => v === 'right' || v === 'declined';

/** Every question and answer of the run, with the bad ones as easy to find as the good ones. */
export function AnswerTest({ record }: { record: AnswerRecord }) {
  const [only, setOnly] = useState<Verdict | null>(null);
  const { items } = record;
  const tally = (v: Verdict) => items.filter((i) => i.verdict === v).length;
  const shown = only ? items.filter((i) => i.verdict === only) : items;
  const inNotes = items.filter((i) => i.covered);
  const outside = items.length - inNotes.length;
  const chosen = VERDICTS.find((v) => v.id === only);

  return (
    <div className="answers">
      <div className="answers-sum">
        <p><strong className="numeric">{inNotes.filter((i) => i.verdict === 'right').length} of {inNotes.length}</strong> questions that the notes answer were answered right.</p>
        {outside > 0 && <p><strong className="numeric">{items.filter((i) => !i.covered && i.verdict === 'declined').length} of {outside}</strong> questions that the notes don’t cover were rightly declined.</p>}
      </div>
      <div className="answers-strip" aria-hidden="true">{items.map((i, n) => <i key={n} data-good={good(i.verdict)} data-dim={only !== null && i.verdict !== only} />)}</div>
      <div className="answers-pick" role="group" aria-label="Show">
        <button type="button" aria-pressed={only === null} onClick={() => setOnly(null)}>All <span className="numeric">{items.length}</span></button>
        {VERDICTS.map((v) => <button type="button" key={v.id} aria-pressed={only === v.id} disabled={!tally(v.id)} onClick={() => setOnly(v.id)}>{v.label} <span className="numeric">{tally(v.id)}</span></button>)}
      </div>
      <p className="answers-means" role="status">{chosen ? chosen.means : 'Every question and every answer, in the order they were asked.'}</p>
      <ul className="answers-list">
        {shown.map((i) => (
          <li key={items.indexOf(i)} data-good={good(i.verdict)}>
            <p className="answers-verdict">{VERDICTS.find((v) => v.id === i.verdict)?.label}</p>
            <div className="answers-question"><h3>{i.question}</h3><p>Asked {i.agent.charAt(0).toUpperCase() + i.agent.slice(1)}</p></div>
            <dl>
              <div><dt>It said</dt><dd>{i.answer.trim() || 'That its notes don’t cover this.'}</dd></div>
              <div><dt>Expected</dt><dd>{i.expected.trim() || 'That its notes don’t cover this.'}</dd></div>
            </dl>
          </li>
        ))}
      </ul>
    </div>
  );
}
