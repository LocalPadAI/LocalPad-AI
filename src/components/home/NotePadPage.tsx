'use client';

import { Fragment, useId, type Dispatch, type ReactNode, type SetStateAction } from 'react';
import { Icon } from '../Icon';
import { caretAt, clock, dayIn, DAYS, ORIGINAL, timeIn, TITLES, withDay, withTime, type Found, type NoteId, type Notes } from './NotePadLogic';

type Props = { notes: Notes; onChange: Dispatch<SetStateAction<Notes>>; found: Found | null };

/** Lyra's two notes on one page. The first has quick controls, and both can be typed over. */
export function NotePadPage({ notes, onChange, found }: Props) {
  const name = useId();
  const set = (id: NoteId, next: (body: string) => string) => onChange((n) => ({ ...n, [id]: next(n[id]) }));
  const day = dayIn(notes.hours);
  const time = timeIn(notes.hours);
  const pristine = notes.hours === ORIGINAL.hours && notes.welcome === ORIGINAL.welcome;

  return (
    <div className="np-page" data-end-page="" data-measure="">
      <Editor id="hours" body={notes.hours} found={found} onChange={(v) => set('hours', () => v)} resting>
        <button type="button" className="np-reset" aria-disabled={pristine} onClick={() => !pristine && onChange(ORIGINAL)}><Icon name="retry" size={16} />Reset note</button>
      </Editor>

      <div className="np-controls">
        <fieldset className="np-days">
          <legend className="visually-hidden">Day in the note</legend>
          {DAYS.map((d) => (
            <label key={d}>
              <input type="radio" name={name} value={d} checked={d === day} aria-label={d} onChange={() => set('hours', (b) => withDay(b, d))} />
              <span aria-hidden="true">{d.slice(0, 3)}</span>
            </label>
          ))}
        </fieldset>
        <label className="np-time">
          <span className="visually-hidden">Time in the note</span>
          <input type="range" min={0} max={1410} step={30} value={time ?? 720} aria-valuetext={time === null ? 'No time in the note' : `${clock(time)} UTC`} onChange={(e) => { const v = Number(e.target.value); set('hours', (b) => withTime(b, v)); }} />
          <output className="numeric">{time === null ? 'Not set' : clock(time)}</output>
        </label>
      </div>

      <Editor id="welcome" body={notes.welcome} found={found} onChange={(v) => set('welcome', () => v)} />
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
