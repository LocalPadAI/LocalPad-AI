'use client';

import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { getFixture } from '@/fixtures';
import { agentFromFixture, agentFromPublished, type Agent, type PublishedAgent } from '@/lib/agent';
import { onStoreChange, store } from '@/lib/store/db';

type Page = { configured: boolean; agents: PublishedAgent[]; nextCursor: string | null };

async function fetchPage(q: string, cursor: string | null, signal?: AbortSignal): Promise<Page> {
  const params = new URLSearchParams();
  if (q) params.set('q', q);
  if (cursor) params.set('cursor', cursor);
  const response = await fetch(`/api/agents?${params}`, { signal, headers: { accept: 'application/json' } });
  if (!response.ok) throw new Error(`Registry answered ${response.status}`);
  const body = (await response.json()) as Partial<Page>;
  if (!Array.isArray(body.agents)) throw new Error('Registry answer has no list');
  return { configured: body.configured !== false, agents: body.agents, nextCursor: body.nextCursor ?? null };
}

export type Published = {
  status: 'loading' | 'ready' | 'error';
  configured: boolean;
  agents: Agent[];
  hasMore: boolean;
  more: 'idle' | 'loading' | 'error';
  loadMore: () => void;
  retry: () => void;
};
type Loaded = { key: string; ok: boolean; configured: boolean; agents: Agent[]; cursor: string | null; more: 'idle' | 'loading' | 'error' };

/** Published agents that match a query. Results of an older query are never shown under a newer one. */
export function usePublished(query: string, enabled = true): Published {
  const q = query.trim().replace(/^\$/, ''); // people type $LYRA, tickers are stored without the sign
  const [attempt, setAttempt] = useState(0);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const key = `${attempt}:${q}`;

  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    fetchPage(q, null, controller.signal).then(
      (page) => setLoaded({ key, ok: true, configured: page.configured, agents: page.agents.map(agentFromPublished), cursor: page.nextCursor, more: 'idle' }),
      () => { if (!controller.signal.aborted) setLoaded({ key, ok: false, configured: true, agents: [], cursor: null, more: 'idle' }); },
    );
    return () => controller.abort();
  }, [q, key, enabled]);

  const current = loaded?.key === key ? loaded : null;
  const cursor = current?.cursor ?? null;
  const loadMore = useCallback(() => {
    if (!cursor) return;
    const patch = (change: (l: Loaded) => Loaded) => setLoaded((l) => (l?.key === key ? change(l) : l));
    patch((l) => ({ ...l, more: 'loading' }));
    fetchPage(q, cursor).then(
      (page) => patch((l) => {
        const seen = new Set(l.agents.map((a) => a.key));
        return { ...l, agents: [...l.agents, ...page.agents.map(agentFromPublished).filter((a) => !seen.has(a.key))], cursor: page.nextCursor, more: 'idle' };
      }),
      () => patch((l) => ({ ...l, more: 'error' })),
    );
  }, [cursor, key, q]);

  return {
    status: current ? (current.ok ? 'ready' : 'error') : 'loading',
    configured: current?.configured ?? true, agents: current?.agents ?? [], hasMore: Boolean(cursor), more: current?.more ?? 'idle',
    loadMore, retry: () => setAttempt((n) => n + 1),
  };
}

export type StoredItem = { key: string; agent: Agent | null; gone: boolean };
export type Stored = { status: 'loading' | 'ready' | 'blocked'; items: StoredItem[] };

const resolved = new Map<string, Agent>();

/** The store keeps identities only, so published agents are read again from the registry. */
async function resolveRef(key: string): Promise<StoredItem> {
  const [space, id] = key.split(':') as [string, string | undefined];
  if (space === 'example') {
    const fixture = getFixture(id ?? '');
    return { key, agent: fixture ? agentFromFixture(fixture) : null, gone: !fixture };
  }
  const known = resolved.get(key);
  if (known) return { key, agent: known, gone: false };
  try {
    const response = await fetch(`/api/agents/${encodeURIComponent(space)}/${encodeURIComponent(id ?? '')}`, { headers: { accept: 'application/json' } });
    if (!response.ok) return { key, agent: null, gone: response.status === 404 || response.status === 410 };
    const agent = agentFromPublished(((await response.json()) as { agent: PublishedAgent }).agent);
    resolved.set(key, agent);
    return { key, agent, gone: false };
  } catch {
    return { key, agent: null, gone: false };
  }
}

export function useStored(name: 'saved' | 'recents', enabled = true): Stored {
  const [state, setState] = useState<Stored>({ status: 'loading', items: [] });
  useEffect(() => {
    if (!enabled) return;
    let turn = 0;
    const load = async () => {
      const mine = ++turn;
      const next: Stored = await store[name].list()
        .then(async (refs) => ({ status: 'ready' as const, items: await Promise.all(refs.map((r) => resolveRef(r.key))) }))
        .catch(() => ({ status: 'blocked' as const, items: [] }));
      if (mine === turn) setState(next);
    };
    void load();
    const off = onStoreChange((changed) => { if (changed === name) void load(); });
    return () => { turn = -1; off(); };
  }, [name, enabled]);
  return state;
}

const never = () => () => {};
/** `⌘K` on Apple systems, `Ctrl K` elsewhere. */
export function useShortcutLabel(): string {
  return useSyncExternalStore(never, () => (/mac|iphone|ipad/i.test(navigator.platform) ? '⌘K' : 'Ctrl K'), () => 'Ctrl K');
}
