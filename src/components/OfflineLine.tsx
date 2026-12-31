'use client';

import { useEffect, useState } from 'react';
import { useOnline } from '@/lib/online';
import { Fine } from './Fine';
import { useEngine } from './Runtime';

/**
 * The connection dropped and the agent still answers. This is the one moment that shows what running
 * locally means, so it is said out loud, and the thread to the network is seen to part.
 */
export function OfflineLine({ name }: { name: string }) {
  const online = useOnline();
  const { kind } = useEngine();
  const [was, setWas] = useState(online);
  const [back, setBack] = useState(false);
  if (was !== online) { setWas(online); setBack(online); }
  useEffect(() => {
    if (!back) return;
    const t = setTimeout(() => setBack(false), 5000);
    return () => clearTimeout(t);
  }, [back]);

  const shown = !online || back;
  return (
    <div className="offline-region" role="status">
      {shown && (
        <div className="offline-line" data-back={back || undefined}>
          <p>
            {online ? <strong>You’re online again.</strong> : <strong>You’re offline. {name} <em>still answers.</em></strong>}
            <span>{online ? 'This chat didn’t need the connection.' : kind === 'simulated' ? 'The simulated engine runs in this tab too.' : 'The model is in this tab, so a question has nowhere else to go.'}</span>
          </p>
          <Parted />
        </div>
      )}
    </div>
  );
}

const STRANDS = [-2, -1, 0, 1, 2];
/** The strands from this device end loose, and the network hangs on the other half. */
function Parted() {
  return (
    <Fine className="parted" viewBox="0 0 190 56">
      <g className="parted-here">
        {STRANDS.map((s) => <path key={s} d={`M0 ${28 + s * 7.6}C26 ${28 + s * 7.6} 34 28 58 28S84 ${28 + s * 2} ${98 - Math.abs(s + 0.6) * 3.1} ${28 + s * 5.4 + (s % 2) * 1.6}`} />)}
      </g>
      <g className="parted-there">
        {STRANDS.map((s) => <path key={s} d={`M${112 + Math.abs(s - 0.4) * 2.7} ${28 + s * 4.6 - (s % 2) * 1.4}C124 ${28 + s * 1.6} 132 28 146 28`} />)}
        <circle cx="167" cy="28" r="20" /><ellipse cx="167" cy="28" rx="8.4" ry="20" /><path d="M147 28H187M150 18H184M150 38H184" />
      </g>
    </Fine>
  );
}
