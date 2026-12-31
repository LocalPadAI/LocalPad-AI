/**
 * The site asks browsers to isolate its pages, which is what lets the model use several cores. An
 * isolated page refuses a worker whose script came without the same header, and a copy kept from
 * before that header has none. So the offline worker is brought up to date before a model starts.
 */
const PATIENCE_MS = 4000;

export async function beforeWorker(build = process.env.LOCALPAD_BUILD ?? 'dev'): Promise<void> {
  const offline = navigator.serviceWorker;
  if (!globalThis.crossOriginIsolated || !offline?.controller || !navigator.onLine) return;
  const address = `/sw.js?build=${build}`;
  if (offline.controller.scriptURL.endsWith(address)) return;
  await new Promise<void>((resolve) => {
    const t = setTimeout(resolve, PATIENCE_MS);
    offline.addEventListener('controllerchange', () => { clearTimeout(t); resolve(); }, { once: true });
    offline.register(address, { updateViaCache: 'none' }).catch(() => { clearTimeout(t); resolve(); });
  });
}

/** After a worker failed to load: replaces the browser's own copy of its script, so trying again works. */
export async function refreshWorkerFiles(): Promise<void> {
  const names = performance.getEntriesByType('resource').map((e) => e.name.split('#')[0]!).filter((n) => n.startsWith(location.origin) && /\/_next\/static\/.*worker/.test(n));
  await Promise.all([...new Set(names)].map((n) => fetch(n, { cache: 'reload' }).catch(() => null)));
}
