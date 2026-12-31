'use client';

import { Dialog } from 'radix-ui';
import { useId, useRef, useState } from 'react';
import { Icon } from '@/components/Icon';
import { DOCUMENT, DocumentError, readFile, toNote, type Piece } from '@/lib/documents';
import { LIMITS, type Note } from '@/lib/manifest';

type Review = { name: string; pieces: Piece[]; skipped: string | null; keep: boolean[] };

/**
 * Turns a file into notes that are read before they are added. The file is opened in this browser
 * and never uploaded. What it became is public once the agent is published.
 */
export function DocumentImport({ room, fits, onAdd }: { room: number; fits: (adding: Note[]) => string | null; onAdd: (notes: Note[]) => void }) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const added = useRef(false);
  const [review, setReview] = useState<Review | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const read = async (file: File) => {
    setProblem(null);
    setBusy(true);
    try {
      const { pieces, skipped } = await readFile(file);
      setReview({ name: file.name, pieces, skipped, keep: pieces.map((_, i) => i < room) });
    } catch (cause) {
      setProblem(cause instanceof DocumentError ? cause.message : `${file.name} couldn’t be read.`);
    } finally {
      setBusy(false);
    }
  };
  const chosen = review ? review.pieces.filter((_, i) => review.keep[i]) : [];
  const over = review && chosen.length ? fits(chosen.map((p) => ({ id: 'note-00000000', ...p }))) : null;
  const add = () => {
    added.current = true;
    onAdd(chosen.map((p) => toNote(p)));
    setReview(null);
  };
  return (
    <>
      <input ref={input} type="file" id={id} className="visually-hidden file-input" accept={DOCUMENT.accept} disabled={!room || busy} aria-label="Add notes from a PDF, text or Markdown file" onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ''; if (file) void read(file); }} />
      <label htmlFor={id} className="add" data-disabled={!room || busy || undefined}><Icon name="upload" size={16} />{busy ? 'Reading the file' : 'Add from a file'}</label>
      {problem && <p className="field-error file-problem" role="alert">{problem}</p>}
      <Dialog.Root open={review !== null} onOpenChange={(open) => !open && setReview(null)}>
        <Dialog.Portal>
          <Dialog.Overlay className="overlay fade" />
          <Dialog.Content
            className="sheet import-sheet rise"
            onCloseAutoFocus={(e) => { e.preventDefault(); if (!added.current) input.current?.focus(); added.current = false; }}
          >
            {review && (
              <>
                <div className="import-head">
                  <div className="source-head">
                    <Dialog.Title>{review.pieces.length === 1 ? 'One note' : `${review.pieces.length} notes`} from {review.name}</Dialog.Title>
                    <Dialog.Close asChild><button type="button" className="icon-btn" aria-label="Close without adding"><Icon name="close" /></button></Dialog.Close>
                  </div>
                  <Dialog.Description>The file was read in this browser and wasn’t uploaded. Notes are public once you publish, so leave out anything private.</Dialog.Description>
                  {review.skipped && <p className="field-error import-skipped">{review.skipped}</p>}
                </div>
                <ul className="import-list" tabIndex={0} aria-label="Notes in the file">
                  {review.pieces.map((p, i) => (
                    <li key={i} data-off={!review.keep[i] || undefined}>
                      <input type="checkbox" id={`${id}-${i}`} checked={review.keep[i]} onChange={(e) => setReview({ ...review, keep: review.keep.map((k, j) => (j === i ? e.target.checked : k)) })} />
                      <label htmlFor={`${id}-${i}`}>{p.title}</label>
                      <p className="plain">{p.body}</p>
                    </li>
                  ))}
                </ul>
                <div className="import-foot">
                  <p role="status" className={over ? 'field-error' : 'field-hint'}>{over ?? `${chosen.length} of ${review.pieces.length} chosen. This agent has room for ${room} more, out of ${LIMITS.notes}. You can edit them afterwards.`}</p>
                  <button type="button" className="btn btn-primary" disabled={!chosen.length || Boolean(over)} onClick={add}>{chosen.length === 1 ? 'Add this note' : `Add ${chosen.length} notes`}</button>
                </div>
              </>
            )}
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </>
  );
}
