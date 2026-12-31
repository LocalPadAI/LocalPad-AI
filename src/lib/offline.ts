import { useEffect, useSyncExternalStore } from 'react';
import { dropCaches } from './drop-caches';
import { engineHost } from './engine/host';

/**
 * The page's half of public/sw.js. An agent page is kept after it was opened, and again once the
 * model has started, because more of the site's code has been fetched by then.
 */
const PAGES = 'localpad-offline-pages';
const PREFIX = 'localpad-offline-';
export const BUILD = process.env.LOCALPAD_BUILD ?? 'dev';

export type OfflineState = 'off' | 'keeping' | 'kept' | 'failed';
let state: OfflineState = 'off';
const listeners = new Set<() => void>();
const set = (next: OfflineState) => { state = next; listeners.forEach((l) => l()); };
const subscribe = (l: () => void) => { listeners.add(l); return () => void listeners.delete(l); };
export const useOffline = () => useSyncExternalStore(subscribe, () => state, () => 'off' as const);

/** Only a production build has files with fixed names, so nothing is kept during development. */
const available = () => process.env.NODE_ENV === 'production' && 'serviceWorker' in navigator && 'caches' in window;

async function worker(): Promise<ServiceWorker> {
  const registration = await navigator.serviceWorker.register(`/sw.js?build=${BUILD}`, { updateViaCache: 'none' });
  const next = registration.installing ?? registration.waiting ?? registration.active;
  if (!next) throw new Error('No worker');
  if (next.state !== 'activated') {
    await new Promise<void>((resolve, reject) => next.addEventListener('statechange', () => {
      if (next.state === 'activated') resolve();
      if (next.state === 'redundant') reject(new Error('Replaced'));
    }));
  }
  return next;
}

let turn = 0;
async function keepPage(path: string): Promise<void> {
  const mine = ++turn;
  set('keeping');
  try {
    await caches.open(PAGES); // the worker keeps files only while this exists
    const active = await worker();
    const loaded = [...performance.getEntriesByType('resource').map((e) => e.name), ...(await engineHost().files().catch(() => []))];
    const files = loaded.filter((n) => n.startsWith(location.origin));
    const result = await new Promise<string>((resolve) => {
      const { port1, port2 } = new MessageChannel();
      port1.onmessage = (e) => resolve(String(e.data));
      active.postMessage({ type: 'keep', path, files }, [port2]);
      setTimeout(() => resolve('failed'), 60_000);
    });
    // A refresh that fails leaves the copy from before.
    const kept = result === 'kept' || (await offlinePages()).includes(new URL(path, location.origin).href);
    if (mine === turn) set(kept ? 'kept' : 'failed');
  } catch {
    if (mine === turn) set('failed');
  }
}

/** Says at once whether an earlier visit left a copy, which is all that can be known without a connection. */
async function lookUp(path: string): Promise<void> {
  const mine = ++turn;
  const kept = (await offlinePages().catch((): string[] => [])).includes(new URL(path, location.origin).href);
  if (mine === turn) set(kept ? 'kept' : 'off');
}

/** Keeps this agent page. Offline it does nothing, and the copy that is already here stays. */
export function useKeepOffline(path: string | null, ready: boolean): void {
  useEffect(() => {
    if (!path || !available()) return;
    void lookUp(path);
    if (!navigator.onLine) return;
    const t = setTimeout(() => void keepPage(path), ready ? 400 : 2500);
    return () => clearTimeout(t);
  }, [path, ready]);
}

/** The addresses of the pages kept here. */
export async function offlinePages(): Promise<string[]> {
  if (!('caches' in window)) return [];
  return navigator.locks.request('localpad-offline', { mode: 'shared' }, async () => ((await caches.has(PAGES)) ? (await (await caches.open(PAGES)).keys()).map((r) => r.url) : []));
}

export async function forgetOffline(): Promise<void> {
  turn++;
  set('off');
  if (!('caches' in window)) return;
  // The worker shares this lock for each write, so none is under way here. It writes nothing once the page cache is gone.
  await navigator.locks.request('localpad-offline', async () => {
    await caches.delete(PAGES);
    await dropCaches((name) => name.startsWith(PREFIX));
  });
  for (const r of (await navigator.serviceWorker?.getRegistrations()) ?? []) if (r.active?.scriptURL.includes('/sw.js')) await r.unregister();
}
