'use client';

import { Dialog } from 'radix-ui';
import { useRef } from 'react';
import { passages, type Manifest, type Note } from '@/lib/manifest';
import type { Excerpt } from '@/lib/retrieval';
import { Icon } from './Icon';

/** Notes are other people's text. They are shown as plain text, never as markup. */
export function NotesList({ manifest }: { manifest: Manifest }) {
  if (!passages(manifest).length) return <p>{manifest.name} has no public notes yet.</p>;
  return (
    <ul className="notes-list">
      {manifest.knowledge.map((n) => <li key={n.id}><h3>{n.title}</h3><p className="plain">{n.body}</p></li>)}
      {manifest.answers?.map((a) => <li key={a.id}><h3>{a.question}</h3><p className="plain">{a.answer}</p><p className="field-hint">{WRITTEN}</p></li>)}
    </ul>
  );
}

/** Said wherever a written answer is shown, so nobody takes it for the model's. */
const WRITTEN = 'Written by the creator. Shown word for word when someone asks this.';

export type SourceTarget = { noteId: string; excerpt?: Excerpt };

/** Opens a note at the exact words an answer was built from. `own` are the visitor's private documents. */
export function SourceSheet({ manifest, own = [], target, onClose }: { manifest: Manifest; own?: readonly Note[]; target: SourceTarget | null; onClose: () => void }) {
  const mine = own.find((n) => n.id === target?.noteId);
  const written = !mine && manifest.answers?.some((a) => a.id === target?.noteId);
  const note = mine ?? passages(manifest).find((n) => n.id === target?.noteId);
  const range = target?.excerpt;
  const opener = useRef<Element | null>(null);
  return (
    <Dialog.Root open={Boolean(target)} onOpenChange={(open) => !open && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="overlay over-sheet fade" />
        <Dialog.Content
          className="sheet source-sheet over-sheet rise" aria-describedby={undefined}
          onOpenAutoFocus={() => { opener.current = document.activeElement; }}
          onCloseAutoFocus={(e) => { e.preventDefault(); if (opener.current instanceof HTMLElement) opener.current.focus(); }}
        >
          <div className="sheet-pad">
            <div className="source-head">
              <div>
                <Dialog.Title>{note?.title ?? 'Note'}</Dialog.Title>
                <p className="field-hint">{!note ? 'This passage is no longer here.' : mine ? 'From your own document, kept on this device' : written ? `Answer written by ${manifest.name}’s creator, revision ${manifest.revision}` : `Public note from ${manifest.name}, revision ${manifest.revision}`}</p>
              </div>
              <Dialog.Close asChild><button type="button" className="icon-btn" aria-label="Close note"><Icon name="close" /></button></Dialog.Close>
            </div>
            {note && (
              <p className="plain source-body">
                {range && note.body.slice(range.start, range.end) === range.text
                  ? <>{note.body.slice(0, range.start)}<mark>{range.text}</mark>{note.body.slice(range.end)}</>
                  : note.body}
              </p>
            )}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
