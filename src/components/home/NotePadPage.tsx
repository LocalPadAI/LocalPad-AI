'use client';

import { Fragment, useId, type Dispatch, type ReactNode, type SetStateAction } from 'react';
import { Icon } from '../Icon';
import { caretAt, lockIn, LOCKS, MOST, ORIGINAL, shareIn, TITLES, withLock, withShare, type Found, type NoteId, type Notes } from './NotePadLogic';

type Props = { notes: Notes; onChange: Dispatch<SetStateAction<Notes>>; found: Found | null };

/** Two of Lyra's notes on one page. The first has quick controls, and both can be typed over. */
export function NotePadPage({ notes, onChange, found }: Props) {
  const name = useId();
  const set = (id: NoteId, next: (body: string) => string) => onChange((n) => ({ ...n, [id]: next(n[id]) }));
  const share = shareIn(notes.dev);
  const lock = lockIn(notes.dev);
  const pristine = notes.dev === ORIGINAL.dev && notes.chat === ORIGINAL.chat;

  return (
    <div className="np-page" data-end-page="" data-measure="">
      <Editor id="dev" body={notes.dev} found={found} onChange={(v) => set('dev', () => v)} resting>
        <button type="button" className="np-reset" aria-disabled={pristine} onClick={() => !pristine && onChange(ORIGINAL)}><Icon name="retry" size={16} />Reset note</button>
      </Editor>

      <div className="np-controls">
        <label className="np-share">
          <span className="visually-hidden">The dev’s share of the supply</span>
          <input type="range" min={0} max={MOST} value={Math.min(MOST, share ?? 0)} aria-valuetext={share === null ? 'No share in the note' : `${share}%`} onChange={(e) => { const v = Number(e.target.value); set('dev', (b) => withShare(b, v)); }} />
          <output className="numeric">{share === null ? 'Not set' : `${share}%`}</output>
        </label>
        <fieldset className="np-lock">
          <legend className="visually-hidden">How long it is locked</legend>
          {LOCKS.map((m) => (
            <label key={m}>
              <input type="radio" name={name} value={m} checked={m === lock} aria-label={m ? `${m} months` : 'No lock'} onChange={() => set('dev', (b) => withLock(b, m))} />
              <span aria-hidden="true">{m ? `${m} mo` : 'No lock'}</span>
            </label>
          ))}
        </fieldset>
      </div>

      <Editor id="chat" body={notes.chat} found={found} onChange={(v) => set('chat', () => v)} />
    </div>
  );
}

/** A textarea over its own text. The copy underneath carries the marks and gives the threads a line to hold. */
function Editor({ id, body, found, onChange, resting = false, children }: { id: NoteId; body: string; found: Found | null; onChange: (body: string) => void; resting?: boolean; children?: ReactNode }) {
  const field = useId();
  const mark = found?.noteId === id ? found.mark : null;
  const caret = resting ? caretAt(body) : -1;
  const cuts = [...new Set([0, ...(mark ?? []), ...(caret >= 0 ? [caret] : []), body.length])].sort((a, b) => a - b);
  const runs: { start: number; text: string; marked: boolean }[] = [];
  cuts.slice(0, -1).forEach((start, i) => runs.push({ start, text: body.slice(start, cuts[i + 1]), marked: !!mark && start >= mark[0] && start < mark[1] }));

  return (
    <div className="np-note" data-note={id}>
      <div className="np-note-head"><h3><label htmlFor={field}>{TITLES[id]}</label></h3>{children}</div>
      <div className="np-editor">
        <p className="np-copy" aria-hidden="true" data-end-text="">
          {runs.map((r) => (
            <Fragment key={r.start}>
              {r.start === caret && <i className="np-caret" />}
              {r.marked ? <mark key={r.text} data-end="note">{r.text}</mark> : r.text}
            </Fragment>
          ))}
          {caret === body.length && <i className="np-caret" />}
          {'\u200b'}
        </p>
        <textarea id={field} value={body} maxLength={400} rows={1} spellCheck={false} onChange={(e) => onChange(e.target.value)} />
      </div>
    </div>
  );
}
