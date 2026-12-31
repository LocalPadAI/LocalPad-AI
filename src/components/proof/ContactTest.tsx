'use client';

import { useState } from 'react';

const TARGET = 'https://example.com/';
type Outcome = { is: 'refused'; rule: string } | { is: 'sent' } | { is: 'unclear' };

/** Really asks the browser to contact another site. Its own report says whether the page's policy stopped it. */
async function tryContact(): Promise<Outcome> {
  let stop = () => {};
  const refused = new Promise<Outcome>((resolve) => {
    const heard = (e: SecurityPolicyViolationEvent) => {
      if (!e.blockedURI.startsWith('https://example.com')) return;
      const rule = e.originalPolicy.split(';').map((d) => d.trim()).find((d) => d.startsWith('connect-src'));
      resolve({ is: 'refused', rule: rule ?? e.effectiveDirective });
    };
    document.addEventListener('securitypolicyviolation', heard);
    stop = () => document.removeEventListener('securitypolicyviolation', heard);
  });
  const settled = fetch(TARGET, { mode: 'no-cors', cache: 'no-store', credentials: 'omit', signal: AbortSignal.timeout(8000) }).then(
    (): Outcome => ({ is: 'sent' }),
    // The refusal and the report of it arrive separately.
    () => new Promise<Outcome>((r) => setTimeout(() => r({ is: 'unclear' }), 500)),
  );
  const outcome = await Promise.race([refused, settled]);
  stop();
  return outcome;
}

export function ContactTest() {
  const [state, setState] = useState<Outcome | 'idle' | 'trying'>('idle');
  const run = async () => { setState('trying'); setState(await tryContact()); };
  const is = typeof state === 'string' ? state : state.is;
  return (
    <div className="contact-test" data-is={is}>
      <div role="status">
        {is === 'idle' && <p>Press the button. This page will try to send an empty request to example.com, a public test address.</p>}
        {is === 'trying' && <p>Trying</p>}
        {typeof state === 'object' && state.is === 'refused' && <p><strong>Your browser refused.</strong> Nothing was sent. The reason it gave: <code>{state.rule}</code></p>}
        {is === 'sent' && <p><strong>The request went out.</strong> The rule isn’t in force in this browser. An extension can remove it.</p>}
        {is === 'unclear' && <p><strong>No clear result.</strong> The request failed, but your browser didn’t say that the rule stopped it.</p>}
      </div>
      <button type="button" className="btn" disabled={is === 'trying'} onClick={() => void run()}>{is === 'idle' || is === 'trying' ? 'Try to contact example.com' : 'Try again'}</button>
    </div>
  );
}
