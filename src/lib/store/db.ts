import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { Message } from '@/lib/chat/session';
import type { Manifest, PublicNetwork } from '@/lib/manifest';

/** What Studio edits. It may be incomplete, so it is looser than a manifest. */
export type Draft = {
  id: string;
  createdAt: number;
  updatedAt: number;
  target: { kind: 'new' } | { kind: 'existing'; network: PublicNetwork; mint: string };
  network: PublicNetwork;
  description: string;
  links: { website: string; x: string; telegram: string };
  imageId: string | null;
  /** Always has network `fixture` and null addresses. The real ones are set at publication. */
  manifest: Manifest;
  step: 1 | 2 | 3;
};
export type StoredImage = { id: string; blob: Blob; width: number; height: number };
/** A pointer to an agent, never its content. */
export type AgentRef = { key: string; at: number };
export type Transcript = { agentKey: string; revision: number; savedAt: number; messages: Message[] };

interface Schema extends DBSchema {
  drafts: { key: string; value: Draft; indexes: { updated: number } };
  images: { key: string; value: StoredImage };
  recents: { key: string; value: AgentRef };
  saved: { key: string; value: AgentRef };
  transcripts: { key: string; value: Transcript };
  settings: { key: string; value: unknown };
}
type StoreName = 'drafts' | 'images' | 'recents' | 'saved' | 'transcripts' | 'settings';

let opened: Promise<IDBPDatabase<Schema>> | null = null;
function db() {
  opened ??= openDB<Schema>('localpad', 1, {
    upgrade(d) {
      d.createObjectStore('drafts', { keyPath: 'id' }).createIndex('updated', 'updatedAt');
      d.createObjectStore('images', { keyPath: 'id' });
      d.createObjectStore('recents', { keyPath: 'key' });
      d.createObjectStore('saved', { keyPath: 'key' });
      d.createObjectStore('transcripts', { keyPath: 'agentKey' });
      d.createObjectStore('settings');
    },
    // A newer version of the site waits until this tab lets go, and a browser can also drop the connection.
    blocking(_current, _wanted, event) { opened = null; (event.target as IDBDatabase).close(); },
    terminated() { opened = null; },
  }).catch((e) => {
    opened = null;
    throw e;
  });
  return opened;
}

const listeners = new Set<(store: StoreName) => void>();
export function onStoreChange(listener: (store: StoreName) => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}
const changed = (store: StoreName) => listeners.forEach((l) => l(store));

const RECENT_LIMIT = 12;
/** One unsaved draft, written synchronously as the page goes away, when IndexedDB may not finish. */
export const PENDING_DRAFT = 'localpad-draft-pending';

export const store = {
  drafts: {
    async list(): Promise<Draft[]> { return (await (await db()).getAllFromIndex('drafts', 'updated')).reverse(); },
    async get(id: string) { return (await db()).get('drafts', id); },
    async put(draft: Draft) { await (await db()).put('drafts', draft); changed('drafts'); },
    async remove(id: string) {
      const d = await db();
      const draft = await d.get('drafts', id);
      if (draft?.imageId) await d.delete('images', draft.imageId);
      await d.delete('drafts', id);
      await d.delete('transcripts', `draft:${id}`);
      if (localStorage.getItem(PENDING_DRAFT)?.includes(id)) localStorage.removeItem(PENDING_DRAFT);
      changed('drafts');
    },
  },
  images: {
    async get(id: string) { return (await db()).get('images', id); },
    async put(image: StoredImage) { await (await db()).put('images', image); },
    async remove(id: string) { await (await db()).delete('images', id); },
  },
  recents: {
    async list(): Promise<AgentRef[]> { return (await (await db()).getAll('recents')).sort((a, b) => b.at - a.at); },
    async add(key: string) {
      const d = await db();
      await d.put('recents', { key, at: Date.now() });
      const all = (await d.getAll('recents')).sort((a, b) => b.at - a.at);
      for (const old of all.slice(RECENT_LIMIT)) await d.delete('recents', old.key);
      changed('recents');
    },
    async clear() { await (await db()).clear('recents'); changed('recents'); },
  },
  saved: {
    async list(): Promise<AgentRef[]> { return (await (await db()).getAll('saved')).sort((a, b) => b.at - a.at); },
    async has(key: string) { return Boolean(await (await db()).get('saved', key)); },
    async toggle(key: string): Promise<boolean> {
      const d = await db();
      const on = !(await d.get('saved', key));
      if (on) await d.put('saved', { key, at: Date.now() });
      else await d.delete('saved', key);
      changed('saved');
      return on;
    },
  },
  transcripts: {
    async get(agentKey: string) { return (await db()).get('transcripts', agentKey); },
    async put(t: Transcript) { await (await db()).put('transcripts', t); changed('transcripts'); },
    async remove(agentKey: string) { await (await db()).delete('transcripts', agentKey); changed('transcripts'); },
    async list() { return (await db()).getAll('transcripts'); },
  },
  settings: {
    async get<T>(key: string) { return (await (await db()).get('settings', key)) as T | undefined; },
    async set(key: string, value: unknown) { await (await db()).put('settings', value, key); changed('settings'); },
  },
  /** Everything LocalPad keeps here, except model files. */
  async clearAll() {
    const d = await db();
    for (const name of ['drafts', 'images', 'recents', 'saved', 'transcripts', 'settings'] as const) {
      await d.clear(name);
      changed(name);
    }
    localStorage.removeItem(PENDING_DRAFT);
  },
};
