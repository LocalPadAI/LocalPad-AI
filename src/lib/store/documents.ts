import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import { useEffect, useSyncExternalStore } from 'react';
import type { Note } from '@/lib/manifest';

/**
 * Documents a visitor adds to their own chats. They have a database of their own, apart from drafts
 * and agents, and no code that publishes or exports ever opens it.
 */
export type OwnDocument = { id: string; agentKey: string; name: string; addedAt: number; notes: Note[] };
interface Schema extends DBSchema { documents: { key: string; value: OwnDocument; indexes: { agent: string } } }

let opened: Promise<IDBPDatabase<Schema>> | null = null;
function db() {
  opened ??= openDB<Schema>('localpad-documents', 1, { upgrade: (d) => { d.createObjectStore('documents', { keyPath: 'id' }).createIndex('agent', 'agentKey'); } })
    .catch((e) => { opened = null; throw e; });
  return opened;
}

const NONE: readonly OwnDocument[] = [];
/** Read once per agent, so a question can search them without waiting for the database. */
const here = new Map<string, readonly OwnDocument[]>();
const listeners = new Set<() => void>();
const put = (agentKey: string, list: readonly OwnDocument[]) => {
  here.set(agentKey, list);
  listeners.forEach((l) => l());
};

export const ownDocuments = {
  /** What has been read for this agent so far. */
  peek: (agentKey: string): readonly OwnDocument[] => here.get(agentKey) ?? NONE,
  async load(agentKey: string): Promise<void> {
    if (here.has(agentKey)) return;
    const kept = await db().then((d) => d.getAllFromIndex('documents', 'agent', agentKey)).catch(() => []);
    if (!here.has(agentKey)) put(agentKey, kept.sort((a, b) => a.addedAt - b.addedAt));
  },
  /** Listed only once it is stored. False when the browser blocks storage: then it lasts as long as this tab. */
  async add(document: OwnDocument): Promise<boolean> {
    // Without this, a file added before the first read would hide the ones already kept.
    await ownDocuments.load(document.agentKey);
    const kept = await db().then((d) => d.put('documents', document)).then(() => true, () => false);
    put(document.agentKey, [...ownDocuments.peek(document.agentKey), document]);
    return kept;
  },
  async remove(document: OwnDocument): Promise<void> {
    put(document.agentKey, ownDocuments.peek(document.agentKey).filter((d) => d.id !== document.id));
    await db().then((d) => d.delete('documents', document.id)).catch(() => {});
  },
  count: async () => (await db()).count('documents'),
  async clear(): Promise<void> {
    for (const key of [...here.keys()]) put(key, NONE);
    await (await db()).clear('documents');
    listeners.forEach((l) => l());
  },
  subscribe(l: () => void) {
    listeners.add(l);
    return () => void listeners.delete(l);
  },
};

export function useOwnDocuments(agentKey: string): readonly OwnDocument[] {
  useEffect(() => void ownDocuments.load(agentKey), [agentKey]);
  return useSyncExternalStore(ownDocuments.subscribe, () => ownDocuments.peek(agentKey), () => NONE);
}
