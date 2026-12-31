'use client';

import { Icon } from '@/components/Icon';
import type { Shown } from './Field';
import { Check, TextField } from './Field';
import { AnswersEditor } from './AnswersEditor';
import { NotesEditor } from './NotesEditor';
import { overLimit } from '@/lib/documents';
import { formatBytes, PROCESSOR_MODEL, PROFILES } from '@/lib/engine/profiles';
import { LIMITS, type Capability, type Manifest } from '@/lib/manifest';

const ABILITIES: [Capability, string, string][] = [
  ['search_notes', 'Search its notes', 'Finds the note behind each answer. Without this, it can only write drafts.'],
  ['draft_text', 'Draft text', 'Writes posts and announcements when someone asks. Each one is labelled as a draft.'],
  ['read_mint', 'Read its own mint', 'Adds a button that reads the token’s supply and authorities from Solana. It works once the token exists.'],
];

export function AgentStep({ manifest, name, onChange, shown, openNote, openAnswer }: { manifest: Manifest; name: string; onChange: (patch: Partial<Manifest>) => void; shown: Shown; openNote: string | null; openAnswer: string | null }) {
  const prompts = manifest.starterPrompts;
  const setPrompt = (i: number, value: string) => onChange({ starterPrompts: prompts.map((p, at) => (at === i ? value : p)) });
  const abilityError = shown('can-search_notes');
  return (
    <>
      <TextField id="role" label="Role" value={manifest.role} max={LIMITS.role} shown={shown} onChange={(role) => onChange({ role })} placeholder="Community editor" />
      <TextField id="instructions" label="Instructions" value={manifest.instructions} max={LIMITS.instructions} multiline rows={3} shown={shown} onChange={(instructions) => onChange({ instructions })} placeholder="Say what to do, what to keep exact and what to avoid." />
      <NotesEditor notes={manifest.knowledge} fits={(adding) => overLimit(manifest, adding)} onChange={(knowledge) => onChange({ knowledge })} shown={shown} initialOpen={openNote} />
      <AnswersEditor answers={manifest.answers ?? []} onChange={(answers) => onChange({ answers })} shown={shown} initialOpen={openAnswer} />

      <div className="field" role="group" aria-labelledby="prompts-label">
        <div className="field-top">
          <span className="field-label" id="prompts-label">Welcome prompts</span>
          <button type="button" className="add" disabled={prompts.length >= LIMITS.prompts} onClick={() => onChange({ starterPrompts: [...prompts, ''] })}><Icon name="plus" size={16} />Add prompt</button>
        </div>
        <p className="field-hint">Visitors can tap one of these to start.</p>
        {prompts.map((p, i) => (
          <TextField
            key={i} id={`prompt-${i}`} label={`Prompt ${i + 1}`} hideLabel value={p} max={LIMITS.prompt} shown={shown} onChange={(v) => setPrompt(i, v)} placeholder="How much does the dev hold?"
            end={prompts.length > 1 && <button type="button" className="icon-btn bare" aria-label={`Remove prompt ${i + 1}`} onClick={() => { onChange({ starterPrompts: prompts.filter((_, at) => at !== i) }); requestAnimationFrame(() => document.getElementById(`prompt-${Math.max(0, i - 1)}`)?.focus()); }}><Icon name="close" size={16} /></button>}
          />
        ))}
      </div>

      <fieldset className="field choices">
        <legend className="field-label">What {name} can do</legend>
        {ABILITIES.map(([id, label, hint]) => (
          <Check key={id} id={`can-${id}`} label={label} hint={hint} checked={manifest.capabilities.includes(id)}
            onChange={(on) => onChange({ capabilities: on ? [...manifest.capabilities, id] : manifest.capabilities.filter((c) => c !== id) })} />
        ))}
        {abilityError && <p className="field-error" role="alert">{abilityError}</p>}
      </fieldset>

      <fieldset className="field choices">
        <legend className="field-label">Model</legend>
        {(['compact-v1', 'balanced-v1'] as const).map((id) => {
          const p = PROFILES[id];
          return (
            <div className="choice" key={id}>
              <input id={id} type="radio" name="model" checked={manifest.runtimeProfile === id && p.tested} disabled={!p.tested} onChange={() => onChange({ runtimeProfile: id })} aria-describedby={`${id}-hint`} />
              <label htmlFor={id}>{p.label}</label>
              <p className="field-hint" id={`${id}-hint`}>{p.tested ? `${p.family}. Visitors download ${formatBytes(p.bytes.total)} once and reuse it for every agent. Without a graphics chip they get a version of ${formatBytes(PROCESSOR_MODEL.bytes.total)} for the processor. They can choose another model on their own device.` : `${p.family}. We haven’t tested it from start to finish, so agents can’t suggest it yet. Visitors can still choose it themselves.`}</p>
            </div>
          );
        })}
      </fieldset>
    </>
  );
}
