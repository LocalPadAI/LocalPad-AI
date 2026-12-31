'use client';

import { usePathname, useSearchParams } from 'next/navigation';
import { createContext, Suspense, use, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { agentFromFixture, agentFromPublished, type Agent, type PublishedAgent } from '@/lib/agent';
import { engineHost, type EngineState } from '@/lib/engine/host';
import { pushUrl, replaceUrl } from '@/lib/history';
import { getFixture } from '@/fixtures';
import { late } from './late';

const { fetchCode: loadRunSheet, useLate: useRunSheet } = late(() => import('./RunSheet').then((m) => m.RunSheet));

type Runtime = {
  /** Opens the run sheet. `origin` names the rosette it grows from, so only that one is shared. */
  openRun: (agent: Agent, origin?: string) => void;
  closeRun: () => void;
  /** The rosette the sheet took over, or null when the sheet is closed. */
  origin: string | null;
  /** A short confirmation, shown and announced. */
  notify: (message: string) => void;
};
const RuntimeContext = createContext<Runtime | null>(null);

export function useRuntime(): Runtime {
  const value = use(RuntimeContext);
  if (!value) throw new Error('useRuntime needs RuntimeProvider');
  return value;
}

const serverState = { phase: 'idle', kind: null, profile: null, cached: null, fraction: null, step: null, error: null, device: null, storage: null, generating: false, loadMs: null } as EngineState;
export function useEngine(): EngineState {
  return useSyncExternalStore(
    useCallback((l: () => void) => engineHost().subscribe(l), []),
    () => engineHost().getState(),
    () => serverState,
  );
}

/** `?run=lyra` or `?run=mainnet-beta:<mint>`. The key is an identity, never a ticker. */
const paramFor = (agent: Agent) => (agent.source === 'example' ? agent.seed : agent.key);

async function resolveRun(param: string): Promise<Agent | null> {
  const fixture = getFixture(param);
  if (fixture) return agentFromFixture(fixture);
  const [network, mint] = param.split(':');
  if (!network || !mint) return null;
  const response = await fetch(`/api/agents/${encodeURIComponent(network)}/${encodeURIComponent(mint)}`).catch(() => null);
  if (!response?.ok) return null;
  return agentFromPublished(((await response.json()) as { agent: PublishedAgent }).agent);
}

export function RuntimeProvider({ children }: { children: ReactNode }) {
  const [origin, setOrigin] = useState<string | null>(null);
  const [toast, setToast] = useState<{ id: number; text: string } | null>(null);
  const [known] = useState(() => new Map<string, Agent>());
  const pushed = useRef(false);

  const openRun = useCallback((agent: Agent, from?: string) => {
    known.set(paramFor(agent), agent);
    setOrigin(from ?? null);
    const url = new URL(location.href);
    url.searchParams.set('run', paramFor(agent));
    // Changing agent inside an open sheet replaces it, so closing never lands on the previous one.
    if (new URLSearchParams(location.search).has('run')) return replaceUrl(url);
    pushed.current = true;
    pushUrl(url);
  }, [known]);
  const closeRun = useCallback(() => {
    if (pushed.current) {
      pushed.current = false;
      history.back();
      return;
    }
    const url = new URL(location.href);
    url.searchParams.delete('run');
    replaceUrl(url);
  }, []);
  const notify = useCallback((text: string) => setToast({ id: Date.now(), text }), []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3200);
    return () => clearTimeout(t);
  }, [toast]);

  // Decorative motion stops while the model is loading or answering.
  useEffect(() => {
    const host = engineHost();
    const sync = () => {
      const s = host.getState();
      document.documentElement.toggleAttribute('data-busy', s.generating || s.phase === 'fetching' || s.phase === 'compiling');
      // Someone who starts a model may go offline on purpose, and should still be able to switch agents.
      if (s.phase === 'fetching' || s.phase === 'compiling') void loadRunSheet().catch(() => {});
    };
    const hidden = () => document.documentElement.toggleAttribute('data-hidden', document.hidden);
    document.addEventListener('visibilitychange', hidden);
    const off = host.subscribe(sync);
    return () => {
      off();
      document.removeEventListener('visibilitychange', hidden);
    };
  }, []);

  // Fetched early, so opening another agent still works after the connection drops.
  useEffect(() => {
    const early = setTimeout(() => void loadRunSheet().catch(() => {}), 1200);
    return () => clearTimeout(early);
  }, []);

  const sheetFailed = useCallback(() => {
    closeRun();
    notify('That agent couldn’t open. Check your connection and try again.');
  }, [closeRun, notify]);

  const value = useMemo(() => ({ openRun, closeRun, origin, notify }), [openRun, closeRun, origin, notify]);
  return (
    <RuntimeContext value={value}>
      {children}
      <Suspense><RunHost known={known} onClosed={() => setOrigin(null)} onFail={sheetFailed} /></Suspense>
      <div className="toast-region" role="status" aria-live="polite">{toast && <p className="toast" key={toast.id}>{toast.text}</p>}</div>
    </RuntimeContext>
  );
}

function RunHost({ known, onClosed, onFail }: { known: Map<string, Agent>; onClosed: () => void; onFail: () => void }) {
  const param = useSearchParams().get('run');
  const path = usePathname();
  const { Part: RunSheet } = useRunSheet(Boolean(param), onFail);
  const [resolved, setResolved] = useState<{ param: string; agent: Agent | null } | null>(null);
  const [mounted, setMounted] = useState(false);
  const local = param ? (known.get(param) ?? (getFixture(param) ? agentFromFixture(getFixture(param)!) : null)) : null;

  if (param && !mounted) setMounted(true);
  useEffect(() => {
    if (!param) return;
    if (local) return;
    let live = true;
    void resolveRun(param).then((agent) => live && setResolved({ param, agent }));
    return () => { live = false; };
  }, [param, local]);

  const agent = local ?? (resolved?.param === param ? resolved.agent : null);
  const missing = Boolean(param && !local && resolved?.param === param && !resolved.agent);
  if (!RunSheet || (!mounted && !param)) return null;
  return <RunSheet key={path} agent={param ? agent : null} missing={missing} mint={param?.split(':')[1] ?? null} open={Boolean(param)} onClosed={onClosed} />;
}
