'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import type { FormEvent } from 'react';
import { isAddress } from '@/lib/solana/base58';
import { draftHref } from '../discover/search';
import { Icon } from '../Icon';
import { Rosette } from '../Rosette';

const WRAPPED_SOL = 'So11111111111111111111111111111111111111112';
const lookupHref = (mint: string) => `/discover?q=${encodeURIComponent(mint)}`;

function statusOf(text: string): string {
  const whole: boolean = isAddress(text);
  if (whole) return text === WRAPPED_SOL ? 'This is the wrapped SOL mint, a complete Solana address.' : 'This is a complete Solana address.';
  if (/[^1-9A-HJ-NP-Za-km-z]/.test(text)) return /[0OIl]/.test(text) ? 'Solana addresses never use 0, O, I or l.' : 'Solana addresses use only letters and numbers.';
  if (text.length < 32) return 'Not a complete address yet. The mark changes with every character.';
  return 'This is not a Solana address. Check for a missing or extra character.';
}

/** Any text draws a mark. Only a complete address can be looked up. */
export function MarkAddress({ text, twin, twinShown, onText, onFocus, onTwin }: { text: string; twin: string; twinShown: boolean; onText: (text: string) => void; onFocus: () => void; onTwin: () => void }) {
  const router = useRouter();
  const valid = isAddress(text);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (valid) router.push(lookupHref(text));
  };
  return (
    <form className="mark-address" onSubmit={submit}>
      <label htmlFor="mark-mint">Draw the mark for any mint</label>
      <div className="mark-field">
        <span className="mark-coin" aria-hidden="true">{text && <Rosette seed={text} size={28} />}</span>
        <input
          id="mark-mint" className="input mono" type="text" value={text} placeholder="Paste a mint address" aria-describedby="mark-status"
          autoComplete="off" autoCapitalize="off" autoCorrect="off" spellCheck={false} enterKeyHint="search"
          onChange={(e) => onText(e.target.value.trim())} onFocus={onFocus}
        />
        {text && <button type="button" className="icon-btn bare" aria-label="Clear the address" onClick={() => onText('')}><Icon name="close" /></button>}
      </div>
      <p className="mark-status" id="mark-status" role="status">{text ? statusOf(text) : 'No address at hand? Use the mint of wrapped SOL.'}</p>
      <div className="mark-actions">
        {!text && <button type="button" className="btn btn-small" onClick={() => onText(WRAPPED_SOL)}>Draw wrapped SOL</button>}
        {valid && (
          <>
            <Link className="btn btn-small" href={lookupHref(text)}>Look it up<Icon name="arrow" size={16} /></Link>
            <Link className="btn btn-small btn-quiet" href={draftHref(text)}>Start a draft for it</Link>
          </>
        )}
        {text && (
          <button type="button" className="mark-twin" aria-pressed={twinShown} onClick={onTwin}>
            <Rosette seed={twin} size={34} />
            <span>{twinShown ? 'Last character changed' : 'Change the last character'}</span>
          </button>
        )}
      </div>
    </form>
  );
}
