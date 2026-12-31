'use client';

import type { ReactNode } from 'react';
import { normalizeText } from '@/lib/manifest';
import type { Problem } from '@/lib/draft';

/** Which problems to show: limits at once, missing or malformed values after the field was left or a step was submitted. */
export type Shown = (field: string) => string | null;
export function problemsToShow(problems: Problem[], visited: ReadonlySet<string>, all: boolean): Shown {
  return (field) => problems.find((p) => p.field === field && (all || p.kind === 'limit' || visited.has(field)))?.message ?? null;
}

type TextProps = {
  id: string; label: string; value: string; onChange: (value: string) => void; shown: Shown;
  hint?: ReactNode; optional?: boolean; max?: number; count?: boolean; multiline?: boolean; rows?: number; placeholder?: string; hideLabel?: boolean;
  inputMode?: 'url' | 'text'; mono?: boolean; capitalize?: 'off' | 'sentences' | 'characters'; end?: ReactNode;
};

/** Label above, control, then the hint or the error. The count appears once it matters, or always with `count`. */
export function TextField({ id, label, value, onChange, shown, hint, optional, max, count, multiline, rows, placeholder, hideLabel, inputMode, mono, capitalize, end }: TextProps) {
  const error = shown(id);
  const used = max ? normalizeText(value).length : 0;
  const counting = max !== undefined && (count || used > max * 0.8);
  const describedBy = [error ? `${id}-error` : hint ? `${id}-hint` : '', counting ? `${id}-count` : ''].filter(Boolean).join(' ') || undefined;
  const shared = {
    id, value, placeholder, className: mono ? 'input mono-input' : 'input', 'aria-invalid': error ? true : undefined, 'aria-describedby': describedBy,
    autoComplete: 'off', autoCapitalize: capitalize, spellCheck: mono || inputMode === 'url' ? false : undefined,
    onChange: (e: { target: { value: string } }) => onChange(e.target.value),
  } as const;
  return (
    <div className="field">
      <div className={hideLabel ? 'visually-hidden' : 'field-top'}>
        <label className="field-label" htmlFor={id}>{label}{optional && <span className="optional">Optional</span>}</label>
        {!hideLabel && counting && <Count id={id} used={used} max={max} />}
      </div>
      {multiline ? <textarea {...shared} rows={rows} /> : end ? <div className="input-row"><input {...shared} type="text" inputMode={inputMode} />{end}</div> : <input {...shared} type="text" inputMode={inputMode} />}
      {error ? <p className="field-error" id={`${id}-error`}>{error}</p> : hint ? <p className="field-hint" id={`${id}-hint`}>{hint}</p> : null}
    </div>
  );
}

function Count({ id, used, max }: { id: string; used: number; max: number }) {
  return <span className="count numeric" id={`${id}-count`} data-over={used > max || undefined}>{used}<span aria-hidden="true"> / </span><span className="visually-hidden"> of </span>{max}<span className="visually-hidden"> characters</span></span>;
}

export function Check({ id, label, hint, checked, onChange }: { id: string; label: string; hint: string; checked: boolean; onChange: (on: boolean) => void }) {
  return (
    <div className="choice">
      <input id={id} type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} aria-describedby={`${id}-hint`} />
      <label htmlFor={id}>{label}</label>
      <p className="field-hint" id={`${id}-hint`}>{hint}</p>
    </div>
  );
}

/** Two short options side by side. Radio buttons underneath, so arrow keys work. */
export function Segmented<T extends string>({ name, legend, value, options, onChange }: { name: string; legend: string; value: T; options: readonly (readonly [T, string])[]; onChange: (value: T) => void }) {
  return (
    <fieldset className="field segmented-field">
      <legend className="field-label">{legend}</legend>
      <div className="segmented">
        {options.map(([v, label]) => (
          <label key={v}><input type="radio" name={name} value={v} checked={value === v} onChange={() => onChange(v)} /><span>{label}</span></label>
        ))}
      </div>
    </fieldset>
  );
}
