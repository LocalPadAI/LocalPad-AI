'use client';

import { AlertDialog } from 'radix-ui';
import { useEffect, useRef, useState } from 'react';
import { Icon } from '@/components/Icon';
import { Avatar } from '@/components/Avatar';
import { useRuntime } from '@/components/Runtime';
import { cleanSymbol, createDraft, draftSeed, DRAFT_LIMITS, importDraft, type TemplateId } from '@/lib/draft';
import { dataUrlToBlob, prepareImage } from '@/lib/image';
import { normalizeText } from '@/lib/manifest';
import type { PublicNetwork } from '@/lib/manifest';
import { isAddress, shortAddress } from '@/lib/solana/base58';
import type { StudioOpen } from '@/lib/flags';
import type { Draft } from '@/lib/store/db';
import { listDrafts, removeDraft, saveDraft, saveImage } from './files';

const STARTS: [TemplateId, string, string][] = [
  ['blank', 'Blank agent', 'Name its token, then write the role, instructions and notes.'],
  ['editor', 'Community editor', 'Drafts updates from your notes and keeps dates exact.'],
  ['guide', 'Documentation guide', 'Answers how-to questions from your docs.'],
  ['lyra', 'Open Lyra as an example', 'Copies a finished agent for you to change and test.'],
];

export function StudioHome({ mint, network, open, onOpen }: { mint: string | null; network: PublicNetwork; open: StudioOpen; onOpen: (draft: Draft) => void }) {
  const { notify } = useRuntime();
  const [drafts, setDrafts] = useState<Draft[] | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const [reading, setReading] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const validMint = isAddress(mint) ? mint : null;

  useEffect(() => {
    let live = true;
    void listDrafts().then((list) => live && setDrafts(list));
    return () => { live = false; };
  }, []);

  const starting = useRef(false);
  const start = async (id: TemplateId) => {
    if (starting.current) return; // a double click
    starting.current = true;
    const draft = createDraft(id, { mint: validMint, network });
    await saveDraft(draft);
    onOpen(draft);
  };
  const take = async (chosen: File | undefined) => {
    if (!chosen) return;
    setReading(true);
    setErrors([]);
    const failed = (list: string[]) => { setErrors(list); setReading(false); };
    if (chosen.size > DRAFT_LIMITS.fileBytes) return failed(['The file is larger than 3 MB. LocalPad drafts are smaller than that.']);
    const result = importDraft(await chosen.text().catch(() => ''));
    if (!result.ok) return failed(result.errors);
    let { draft } = result;
    if (result.image) {
      const blob = dataUrlToBlob(result.image);
      const image = blob && (await prepareImage(blob).catch(() => null));
      if (!image?.ok) return failed([`The draft is fine but its image is not. ${image ? image.message : 'It cannot be read.'}`]);
      draft = { ...draft, imageId: await saveImage(image.image) };
    }
    await saveDraft(draft);
    onOpen(draft);
  };
  const remove = async (draft: Draft) => {
    await removeDraft(draft.id);
    setDrafts(await listDrafts());
    notify(`${normalizeText(draft.manifest.name) || 'Draft'} deleted from this device`);
  };

  return (
    <div className="studio studio-home">
      <div className="studio-edit">
        <h1>Create an <em>agent.</em></h1>
        <p className="studio-intro">{validMint ? <>For the mint <span className="mono" title={validMint}>{shortAddress(validMint, 6)}</span>. Choose how to start.</> : 'Choose how to start. You can change everything later.'}</p>
        {!open.launch && <p className="studio-intro">{open.publish ? 'You can publish an agent for a Pump token you created. Creating a new token here isn’t open yet.' : 'You can write, test and export an agent. Publishing it, or creating a token, isn’t open yet.'}</p>}
        {mint && !validMint && <p className="field-error home-error" role="alert">The link that brought you here has a mint address that is not valid. You can paste the right one in the first step.</p>}
        <ul className="start-list">
          {STARTS.map(([id, label, hint]) => (
            <li key={id}><button type="button" onClick={() => void start(id)}><span><strong>{label}</strong><span>{hint}</span></span><Icon name="arrow" size={20} /></button></li>
          ))}
          <li>
            <button type="button" disabled={reading} onClick={() => file.current?.click()} aria-describedby={errors.length ? 'import-error' : undefined}><span><strong>{reading ? 'Reading the file' : 'Import draft'}</strong><span>Opens a JSON file made with Export draft.</span></span><Icon name="upload" size={20} /></button>
            <input ref={file} type="file" hidden accept="application/json,.json" aria-label="Draft file" onChange={(e) => { void take(e.target.files?.[0]); e.target.value = ''; }} />
          </li>
        </ul>
        {errors.length > 0 && <div className="notice warn" role="alert" id="import-error"><strong>That file was not imported</strong>{errors.map((e) => <p key={e}>{e}</p>)}</div>}
      </div>
      <section className="studio-side" aria-labelledby="drafts-title">
        <h2 id="drafts-title">Drafts on this device</h2>
        {drafts === null ? <p className="drafts-empty">Looking for drafts</p>
          : drafts.length === 0 ? <p className="drafts-empty">No drafts yet. What you start is saved in this browser and is not sent anywhere.</p>
            : <ul className="draft-list">{drafts.map((d) => <DraftRow key={d.id} draft={d} onOpen={() => onOpen(d)} onDelete={() => void remove(d)} />)}</ul>}
      </section>
    </div>
  );
}

function DraftRow({ draft, onOpen, onDelete }: { draft: Draft; onOpen: () => void; onDelete: () => void }) {
  const name = normalizeText(draft.manifest.name) || 'Untitled agent';
  const symbol = cleanSymbol(draft.manifest.symbol);
  return (
    <li>
      <button type="button" className="draft-open" onClick={onOpen}>
        <Avatar seed={draftSeed(draft.id)} size={44} />
        <span className="draft-id"><strong>{name}</strong><span>{symbol && <span className="mono">${symbol}</span>}<span className="numeric">Edited {ago(draft.updatedAt)}</span></span></span>
      </button>
      <AlertDialog.Root>
        <AlertDialog.Trigger className="icon-btn bare" aria-label={`Delete ${name}`}><Icon name="trash" /></AlertDialog.Trigger>
        <AlertDialog.Portal>
          <AlertDialog.Overlay className="overlay fade" />
          <AlertDialog.Content className="sheet rise">
            <div className="sheet-pad">
              <AlertDialog.Title>Delete {name}?</AlertDialog.Title>
              <AlertDialog.Description className="confirm-text">This removes the draft, its notes and its image from this device. There is no other copy unless you exported one.</AlertDialog.Description>
              <div className="run-actions">
                <AlertDialog.Action className="btn btn-primary" onClick={onDelete}>Delete draft</AlertDialog.Action>
                <AlertDialog.Cancel className="btn">Keep draft</AlertDialog.Cancel>
              </div>
            </div>
          </AlertDialog.Content>
        </AlertDialog.Portal>
      </AlertDialog.Root>
    </li>
  );
}

function ago(at: number): string {
  const minutes = Math.round((Date.now() - at) / 60_000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  if (minutes < 60 * 24) return `${Math.round(minutes / 60)} h ago`;
  return new Date(at).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}
