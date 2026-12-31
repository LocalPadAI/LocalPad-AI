'use client';

import { DropdownMenu } from 'radix-ui';
import { useEffect, useRef, useState } from 'react';
import { Icon } from '@/components/Icon';
import { newNote, noteField } from '@/lib/draft';
import { LIMITS, type Note } from '@/lib/manifest';
import { DocumentImport } from './DocumentImport';
import { TextField, type Shown } from './Field';

const FIRST = 8;

/** The public notes, one row each. A row opens in place, and edits are saved as they are typed. */
export function NotesEditor({ notes, fits, onChange, shown, initialOpen }: { notes: Note[]; fits: (adding: Note[]) => string | null; onChange: (notes: Note[]) => void; shown: Shown; initialOpen: string | null }) {
  const [open, setOpen] = useState<string | null>(initialOpen);
  const [all, setAll] = useState(notes.findIndex((n) => n.id === initialOpen) >= FIRST);
  const [removed, setRemoved] = useState<{ note: Note; at: number } | null>(null);
  const focusNext = useRef<string | null>(null);

  // Rows appear and disappear under the pointer, so focus is placed after each change.
  useEffect(() => {
    const id = focusNext.current;
    if (!id) return;
    focusNext.current = null;
    const el = document.getElementById(id) ?? document.getElementById('add-note');
    el?.focus();
    el?.closest('.note-form')?.scrollIntoView({ block: 'nearest' });
  });

  const full = notes.length >= LIMITS.notes;
  const visible = all ? notes : notes.slice(0, FIRST);
  const edit = (id: string) => { focusNext.current = noteField(id, 'title'); setOpen(id); };
  const insert = (note: Note, at: number, thenEdit: boolean) => {
    if (full) return;
    if (at >= FIRST) setAll(true);
    setRemoved(null);
    if (thenEdit) edit(note.id);
    onChange([...notes.slice(0, at), note, ...notes.slice(at)]);
  };
  const add = (more: Note[]) => {
    focusNext.current = `note-open-${more[0]!.id}`;
    if (notes.length + more.length > FIRST) setAll(true);
    setOpen(null);
    setRemoved(null);
    onChange([...notes, ...more]);
  };
  const remove = (note: Note) => {
    const at = notes.findIndex((n) => n.id === note.id);
    const next = notes[at + 1] ?? notes[at - 1];
    focusNext.current = next ? `note-open-${next.id}` : 'add-note';
    if (open === note.id) setOpen(null);
    setRemoved(note.title.trim() || note.body.trim() ? { note, at } : null);
    onChange(notes.filter((n) => n.id !== note.id));
  };
  const move = (from: number, by: -1 | 1) => {
    const next = [...notes];
    const [note] = next.splice(from, 1);
    next.splice(from + by, 0, note!);
    if (from + by >= FIRST) setAll(true);
    onChange(next);
  };
  const done = (note: Note) => {
    if (!note.title.trim() && !note.body.trim()) return remove(note);
    focusNext.current = `note-open-${note.id}`;
    setOpen(null);
  };

  const error = shown('add-note');
  return (
    <div className="field notes-field" role="group" aria-labelledby="notes-label">
      <div className="field-top">
        <span className="field-label" id="notes-label">Public notes{notes.length > 1 && <span className="count numeric">{notes.length}</span>}</span>
        <DocumentImport room={LIMITS.notes - notes.length} fits={fits} onAdd={add} />
        <button type="button" className="add" id="add-note" disabled={full} aria-describedby={error ? 'add-note-error' : undefined} onClick={() => insert(newNote(), notes.length, true)}><Icon name="plus" size={15} />Add note</button>
      </div>
      {notes.length === 0
        ? <p className="note-box empty-notes">Answers come from notes. Add one with a fact people ask about, such as event times or where to get help.</p>
        : (
          <ul className="note-box">
            {visible.map((note, i) => (
              <li key={note.id} data-open={open === note.id || undefined}>
                {open === note.id
                  ? <NoteForm note={note} shown={shown} onChange={(patch) => onChange(notes.map((n) => (n.id === note.id ? { ...n, ...patch } : n)))} onDone={() => done(note)} onDelete={() => remove(note)} />
                  : <NoteRow note={note} first={i === 0} last={i === notes.length - 1} full={full} problem={shown(noteField(note.id, 'title')) ?? shown(noteField(note.id, 'body'))}
                      onEdit={() => edit(note.id)} onDuplicate={() => insert(newNote(note), i + 1, true)} onMove={(by) => move(i, by)} onDelete={() => remove(note)} />}
              </li>
            ))}
          </ul>
        )}
      {!all && notes.length > FIRST && <button type="button" className="add show-all" onClick={() => setAll(true)}>Show all {notes.length} notes<Icon name="down" size={15} /></button>}
      {error && <p className="field-error" id="add-note-error">{error}</p>}
      {full && !error && <p className="field-hint">That is all {LIMITS.notes} notes an agent can hold.</p>}
      <p className="undo" role="status">{removed && <><span>{removed.note.title.trim() || 'Note'} deleted.</span> <button type="button" onClick={() => { focusNext.current = `note-open-${removed.note.id}`; insert(removed.note, Math.min(removed.at, notes.length), false); }}>Undo</button></>}</p>
    </div>
  );
}

type RowProps = { note: Note; first: boolean; last: boolean; full: boolean; problem: string | null; onEdit: () => void; onDuplicate: () => void; onMove: (by: -1 | 1) => void; onDelete: () => void };
function NoteRow({ note, first, last, full, problem, onEdit, onDuplicate, onMove, onDelete }: RowProps) {
  const title = note.title.trim() || 'Untitled note';
  // Editing and deleting place focus themselves, so the menu must not take it back.
  const keepFocus = useRef(false);
  return (
    <div className="note-row">
      <button type="button" className="note-open" id={`note-open-${note.id}`} aria-expanded={false} onClick={onEdit}><span>{title}</span>{problem && <span className="field-error">{problem}</span>}</button>
      <DropdownMenu.Root modal={false}>
        <DropdownMenu.Trigger className="icon-btn bare" aria-label={`Options for ${title}`}><Icon name="more" size={23} /></DropdownMenu.Trigger>
        <DropdownMenu.Portal>
          <DropdownMenu.Content className="menu rise" align="end" sideOffset={4} collisionPadding={12} onCloseAutoFocus={(e) => { if (keepFocus.current) e.preventDefault(); keepFocus.current = false; }}>
            <DropdownMenu.Item onSelect={() => { keepFocus.current = true; onEdit(); }}>Edit</DropdownMenu.Item>
            <DropdownMenu.Item disabled={full} onSelect={() => { keepFocus.current = true; onDuplicate(); }}>Duplicate</DropdownMenu.Item>
            <DropdownMenu.Item disabled={first} onSelect={() => onMove(-1)}>Move up</DropdownMenu.Item>
            <DropdownMenu.Item disabled={last} onSelect={() => onMove(1)}>Move down</DropdownMenu.Item>
            <DropdownMenu.Separator className="menu-line" />
            <DropdownMenu.Item onSelect={() => { keepFocus.current = true; onDelete(); }}>Delete</DropdownMenu.Item>
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>
    </div>
  );
}

function NoteForm({ note, shown, onChange, onDone, onDelete }: { note: Note; shown: Shown; onChange: (patch: Partial<Note>) => void; onDone: () => void; onDelete: () => void }) {
  return (
    <div className="note-form" onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); onDone(); } }}>
      <TextField id={noteField(note.id, 'title')} label="Title" value={note.title} max={LIMITS.noteTitle} count shown={shown} onChange={(title) => onChange({ title })} placeholder="Office hours" />
      <TextField id={noteField(note.id, 'body')} label="Text" value={note.body} max={LIMITS.noteBody} count multiline rows={4} shown={shown} onChange={(body) => onChange({ body })} hint="Anyone can read this once it is published. Leave out anything private." />
      <div className="note-actions">
        <button type="button" className="btn btn-small" onClick={onDone}>Done</button>
        <button type="button" className="add" onClick={onDelete}>Delete note</button>
      </div>
    </div>
  );
}
