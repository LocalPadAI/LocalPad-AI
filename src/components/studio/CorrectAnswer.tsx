'use client';

import { Dialog } from 'radix-ui';
import { useState } from 'react';
import { Icon } from '@/components/Icon';
import { LIMITS, normalizeText } from '@/lib/manifest';
import { TextField } from './Field';

export type Correction = { question: string; answer: string };

/** Replaces an answer from the test chat with the creator's own words, then asks the same question again. */
export function CorrectAnswer({ from, full, onSave, onClose }: { from: Correction | null; full: (question: string) => boolean; onSave: (c: Correction) => void; onClose: () => void }) {
  return (
    <Dialog.Root open={from !== null} onOpenChange={(open) => !open && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="overlay fade" />
        <Dialog.Content className="sheet rise">{from && <Form from={from} full={full} onSave={onSave} />}</Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function Form({ from, full, onSave }: { from: Correction; full: (question: string) => boolean; onSave: (c: Correction) => void }) {
  const [question, setQuestion] = useState(from.question);
  const [answer, setAnswer] = useState(from.answer);
  const [q, a] = [normalizeText(question), normalizeText(answer)];
  const long = (id: string) => {
    const [used, max] = id === 'correct-question' ? [q.length, LIMITS.answerQuestion] : [a.length, LIMITS.answerText];
    return used > max ? `${used} characters is too long. Shorten it to ${max}.` : null;
  };
  const none = full(q);
  const ready = q && a && !long('correct-question') && !long('correct-answer') && !none;
  return (
    <form className="sheet-pad correct-form" onSubmit={(e) => { e.preventDefault(); if (ready) onSave({ question: q, answer: a }); }}>
      <div className="source-head">
        <Dialog.Title>Write this answer yourself</Dialog.Title>
        <Dialog.Close asChild><button type="button" className="icon-btn" aria-label="Close without saving"><Icon name="close" /></button></Dialog.Close>
      </div>
      <Dialog.Description>Anyone who asks this gets your words exactly, without the model. You can change it later under Your own answers.</Dialog.Description>
      <TextField id="correct-question" label="Question" value={question} max={LIMITS.answerQuestion} shown={long} onChange={setQuestion} />
      <TextField id="correct-answer" label="Your answer" value={answer} max={LIMITS.answerText} count multiline rows={4} shown={long} onChange={setAnswer} />
      {none && <p className="field-error" role="alert">This agent already has all {LIMITS.answers} answers it can hold. Delete one first.</p>}
      <button type="submit" className="btn btn-primary" disabled={!ready}>Save and ask again</button>
    </form>
  );
}
