'use client';

import { useEffect, useRef, useState } from 'react';
import { Icon } from '@/components/Icon';
import { answerField, newAnswer } from '@/lib/draft';
import { LIMITS, type WrittenAnswer } from '@/lib/manifest';
import { TextField, type Shown } from './Field';

/** Answers the creator writes, one row each. A row opens in place, like a note. */
export function AnswersEditor({ answers, onChange, shown, initialOpen }: { answers: WrittenAnswer[]; onChange: (answers: WrittenAnswer[]) => void; shown: Shown; initialOpen: string | null }) {
  const [open, setOpen] = useState<string | null>(initialOpen);
  const [removed, setRemoved] = useState<{ answer: WrittenAnswer; at: number } | null>(null);
  const focusNext = useRef<string | null>(null);

  useEffect(() => {
    const id = focusNext.current;
    if (!id) return;
    focusNext.current = null;
    (document.getElementById(id) ?? document.getElementById('add-answer'))?.focus();
  });

  const full = answers.length >= LIMITS.answers;
  const edit = (id: string) => { focusNext.current = answerField(id, 'question'); setOpen(id); };
  const add = () => {
    const answer = newAnswer();
    setRemoved(null);
    edit(answer.id);
    onChange([...answers, answer]);
  };
  const remove = (answer: WrittenAnswer) => {
    const at = answers.indexOf(answer);
    const next = answers[at + 1] ?? answers[at - 1];
    focusNext.current = next ? `answer-open-${next.id}` : 'add-answer';
    if (open === answer.id) setOpen(null);
    setRemoved(answer.question.trim() || answer.answer.trim() ? { answer, at } : null);
    onChange(answers.filter((a) => a !== answer));
  };
  const done = (answer: WrittenAnswer) => {
    if (!answer.question.trim() && !answer.answer.trim()) return remove(answer);
    focusNext.current = `answer-open-${answer.id}`;
    setOpen(null);
  };
  const undo = () => {
    if (!removed || full) return;
    const at = Math.min(removed.at, answers.length);
    focusNext.current = `answer-open-${removed.answer.id}`;
    onChange([...answers.slice(0, at), removed.answer, ...answers.slice(at)]);
    setRemoved(null);
  };

  const error = shown('add-answer');
  return (
    <div className="field notes-field" role="group" aria-labelledby="answers-label" aria-describedby="answers-hint">
      <div className="field-top">
        <span className="field-label" id="answers-label">Your own answers<span className="optional">Optional</span></span>
        <button type="button" className="add" id="add-answer" disabled={full} onClick={add}><Icon name="plus" size={16} />Add answer</button>
      </div>
      <p className="field-hint" id="answers-hint">When someone asks one of these questions, they get your words exactly. The model isn’t used.</p>
      <p className="undo" role="status">{removed && <><span>Answer deleted.</span> <button type="button" onClick={undo}>Undo</button></>}</p>
      {answers.length > 0 && (
        <ul className="note-box">
          {answers.map((a) => {
            const title = a.question.trim() || 'New question';
            const problem = (['question', 'text', 'also'] as const).map((part) => shown(answerField(a.id, part))).find(Boolean);
            const change = (patch: Partial<WrittenAnswer>) => onChange(answers.map((x) => (x === a ? { ...x, ...patch } : x)));
            return (
              <li key={a.id} data-open={open === a.id || undefined}>
                {open === a.id ? (
                  <div className="note-form" onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); done(a); } }}>
                    <TextField id={answerField(a.id, 'question')} label="Question" value={a.question} max={LIMITS.answerQuestion} shown={shown} onChange={(question) => change({ question })} placeholder="Is the dev wallet locked?" />
                    <TextField id={answerField(a.id, 'text')} label="Your answer" value={a.answer} max={LIMITS.answerText} count multiline rows={3} shown={shown} onChange={(answer) => change({ answer })} hint="Public once the agent is published." />
                    <TextField id={answerField(a.id, 'also')} label="Other ways to ask it" optional value={a.also.join('\n')} multiline rows={2} shown={shown} onChange={(v) => change({ also: v === '' ? [] : v.split('\n') })} hint={`One on each line, up to ${LIMITS.also}.`} />
                    <div className="note-actions">
                      <button type="button" className="btn btn-small" onClick={() => done(a)}>Done</button>
                      <button type="button" className="add" onClick={() => remove(a)}>Delete answer</button>
                    </div>
                  </div>
                ) : (
                  <div className="note-row">
                    <button type="button" className="note-open" id={`answer-open-${a.id}`} aria-expanded={false} onClick={() => edit(a.id)}><span>{title}</span>{problem && <span className="field-error">{problem}</span>}</button>
                    <button type="button" className="icon-btn bare" aria-label={`Delete the answer to ${title}`} onClick={() => remove(a)}><Icon name="trash" size={20} /></button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {error && <p className="field-error">{error}</p>}
      {full && !error && <p className="field-hint">That is all {LIMITS.answers} answers an agent can hold.</p>}
    </div>
  );
}
