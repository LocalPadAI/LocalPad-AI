'use client';

import { Dialog } from 'radix-ui';
import { useState, type FormEvent } from 'react';
import type { Agent } from '@/lib/agent';
import { Icon } from './Icon';

const REASONS = [['impersonation', 'Pretends to be someone else'], ['scam', 'Tries to trick people out of money'], ['harmful', 'Harmful or illegal content'], ['other', 'Something else']] as const;

/** Sends the reason and the agent's public identity. Conversations are never attached. */
export function ReportAgent({ agent }: { agent: Agent }) {
  const [state, setState] = useState<'idle' | 'sending' | 'sent' | 'failed'>('idle');
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    setState('sending');
    const response = await fetch('/api/reports', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ network: agent.manifest.network, mint: agent.manifest.mint, revision: agent.manifest.revision, reason: form.get('reason'), detail: form.get('detail') }),
    }).catch(() => null);
    setState(response?.ok ? 'sent' : 'failed');
  };
  return (
    <Dialog.Root onOpenChange={() => setState('idle')}>
      <Dialog.Trigger className="text-link">Report this agent</Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="overlay over-sheet fade" />
        <Dialog.Content className="sheet over-sheet rise">
          <div className="sheet-pad">
            <div className="source-head"><Dialog.Title>Report {agent.manifest.name}</Dialog.Title><Dialog.Close asChild><button type="button" className="icon-btn" aria-label="Close"><Icon name="close" /></button></Dialog.Close></div>
            <Dialog.Description className="field-hint">Your conversation is not included.</Dialog.Description>
            {state === 'sent' ? <p className="report-done" role="status">Thank you. The report was received.</p> : (
              <form className="report-form" onSubmit={submit}>
                <fieldset><legend className="field-label">What is wrong?</legend>{REASONS.map(([value, label], i) => <label key={value} className="radio"><input type="radio" name="reason" value={value} defaultChecked={i === 0} />{label}</label>)}</fieldset>
                <div className="field"><label htmlFor="report-detail">Details, if they help</label><textarea id="report-detail" name="detail" className="input" maxLength={1000} rows={3} /></div>
                {state === 'failed' && <p className="field-error" role="alert">The report was not sent. Try again in a moment.</p>}
                <button type="submit" className="btn btn-primary" disabled={state === 'sending'}>{state === 'sending' ? 'Sending' : 'Send report'}</button>
              </form>
            )}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
