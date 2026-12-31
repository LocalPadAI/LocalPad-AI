'use client';

import { Dialog } from 'radix-ui';
import { useRef, useState } from 'react';
import type { Agent } from '@/lib/agent';
import { DOCUMENT, DocumentError, OWN_PIECES, readFile, toNote } from '@/lib/documents';
import { ownDocuments, useOwnDocuments } from '@/lib/store/documents';
import { Icon } from './Icon';

/** A visitor's own files for one agent. They stay on this device and never join the agent's public notes. */
export function OwnDocuments({ agent }: { agent: Agent }) {
  const { manifest } = agent;
  const documents = useOwnDocuments(agent.key);
  const [problem, setProblem] = useState<string | null>(null);
  const [said, setSaid] = useState('');
  const input = useRef<HTMLInputElement>(null);

  const add = async (files: File[]) => {
    setProblem(null);
    setSaid('');
    for (const file of files) {
      if (/\.pdf$/i.test(file.name)) setSaid(`Reading ${file.name}`);
      try {
        const { pieces, skipped } = await readFile(file);
        const held = ownDocuments.peek(agent.key).reduce((n, d) => n + d.notes.length, 0);
        if (held + pieces.length > OWN_PIECES) throw new DocumentError(`${file.name} is too long. All your documents here can hold ${OWN_PIECES} passages, and this one adds ${pieces.length}.`);
        const kept = await ownDocuments.add({ id: crypto.randomUUID(), agentKey: agent.key, name: file.name, addedAt: Date.now(), notes: pieces.map((p) => toNote(p, 'own')) });
        setSaid([kept ? `${file.name} added on this device.` : `${file.name} lasts until this tab closes, because the browser blocks storage.`, skipped].filter(Boolean).join(' '));
      } catch (cause) {
        setSaid('');
        setProblem(cause instanceof DocumentError ? cause.message : `${file.name} couldn’t be read.`);
      }
    }
  };
  return (
    <Dialog.Root onOpenChange={() => { setProblem(null); setSaid(''); }}>
      <Dialog.Trigger className="own-open"><Icon name="note" size={16} />{documents.length ? `Your documents: ${documents.length}` : 'Add a document'}</Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="overlay over-sheet fade" />
        <Dialog.Content className="sheet over-sheet rise">
          <div className="sheet-pad own-documents">
            <div className="source-head">
              <Dialog.Title>Your documents</Dialog.Title>
              <Dialog.Close asChild><button type="button" className="icon-btn" aria-label="Close your documents"><Icon name="close" /></button></Dialog.Close>
            </div>
            <Dialog.Description>{manifest.name} searches these together with its public notes when you ask something. They stay in this browser. The creator, other visitors and LocalPad can’t see them.</Dialog.Description>
            {documents.length > 0 && (
              <ul className="own-list">
                {documents.map((d) => (
                  <li key={d.id}>
                    <span>{d.name}<small>{d.notes.length === 1 ? '1 passage' : `${d.notes.length} passages`}</small></span>
                    <button type="button" className="icon-btn bare" aria-label={`Remove ${d.name}`} onClick={() => void ownDocuments.remove(d).then(() => { setSaid(`${d.name} removed.`); input.current?.focus(); })}><Icon name="trash" /></button>
                  </li>
                ))}
              </ul>
            )}
            <div className="file-pick">
              <input ref={input} type="file" id="own-file" className="visually-hidden" accept={DOCUMENT.accept} multiple onChange={(e) => { const files = [...(e.target.files ?? [])]; e.target.value = ''; void add(files); }} />
              <label htmlFor="own-file" className="btn"><Icon name="upload" />Choose a file</label>
              <span className="field-hint">PDF up to 20 MB, or plain text or Markdown up to 1 MB</span>
            </div>
            <p className="field-hint own-said" role="status">{said}</p>
            <p className="field-error" role="alert">{problem}</p>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
