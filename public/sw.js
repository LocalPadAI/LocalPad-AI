/*
 * Lets an agent page you have opened load again without a connection. It keeps the page itself and
 * this site's own scripts, styles, fonts and marks, and nothing else: no question, answer, API reply
 * or file from another host ever reaches these caches.
 *
 * Pages always come from the network first, so nobody is left on an old version. The files of each
 * build are kept together and go when no kept page belongs to that build. src/lib/offline.ts is the
 * other half. To switch this off for everyone, publish a sw.js that deletes these caches in
 * `activate` and calls self.registration.unregister().
 */
const PAGES = 'localpad-offline-pages';
const FILES = 'localpad-offline-files-';
const BUILD = new URL(self.location.href).searchParams.get('build') ?? 'none';
const LOCAL = ['localhost', '127.0.0.1'].includes(self.location.hostname);
const AGENT_PAGE = /^\/(examples|agent)\/[\w-]+$/;

/** WebLLM keeps its own copy of the runtime, except on localhost, so only there is it kept here. The one for the processor always has its own store. */
const isFile = (url) => url.origin === self.location.origin && (/^\/(_next\/static|brand)\//.test(url.pathname) || /^\/icon\b/.test(url.pathname) || (LOCAL && /^\/models\/(?!wllama)/.test(url.pathname)));
/**
 * Opening a cache creates it, and a file that is still being written can bring back a cache that was
 * deleted meanwhile. So every use of one happens in here. Erasing takes the lock alone, which waits
 * for all of them, and deletes the page cache first. From then on this answers null.
 */
const whileKept = (name, use) => navigator.locks.request('localpad-offline', { mode: 'shared' }, async () => ((await caches.has(PAGES)) ? use(await caches.open(name)) : null));
/** The whole answer is read first, so a slow connection never holds up an erase. True when it was kept. */
async function write(name, address, response) {
  const { status, statusText, headers } = response;
  const whole = new Response(await response.blob(), { status, statusText, headers });
  return whileKept(name, async (cache) => { await cache.put(address, whole); return true; });
}

/** `run` only opens the sheet, so it is not part of the page's address. */
function pageKey(url) {
  const network = url.searchParams.get('network');
  return url.origin + url.pathname + (network ? `?network=${encodeURIComponent(network)}` : '');
}

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (request.mode === 'navigate' && url.origin === self.location.origin && !url.pathname.startsWith('/api/')) event.respondWith(page(request, url));
  else if (isFile(url)) event.respondWith(request.destination === 'worker' ? file(request).then(unnamed) : file(request));
});

/**
 * A worker takes its address from the response, and that one has lost the part after `#`, where Next.js
 * puts the worker's settings. A response without an address makes the browser use the one it asked for.
 * An isolated page also needs this header on it, and copies kept by older versions lack it.
 */
function unnamed(response) {
  const headers = new Headers(response.headers);
  headers.set('cross-origin-embedder-policy', 'require-corp');
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

async function page(request, url) {
  try {
    return await fetch(request);
  } catch (error) {
    const answer = await whileKept(PAGES, async (pages) => (AGENT_PAGE.test(url.pathname) && (await pages.match(pageKey(url)))) || offlinePage(pages));
    if (!answer) throw error;
    return answer;
  }
}

/** Every file here carries a hash of its content or never changes in place, so a kept copy is the right one. */
async function file(request) {
  const kept = await find(request.url);
  if (kept) return kept;
  // WebKit refuses to pass on the request for a worker, so that one is asked for by its address.
  const response = await fetch(request.destination === 'worker' ? request.url : request);
  // Erasing deletes the page cache, and from then on nothing is kept until an agent page asks again.
  if (response.ok) await write(FILES + BUILD, request.url, response.clone()).catch(() => {});
  return response;
}

async function find(url) {
  for (const name of await caches.keys()) {
    if (!name.startsWith(FILES)) continue;
    const kept = await caches.match(url, { cacheName: name, ignoreVary: true });
    if (kept) return kept;
  }
  return undefined;
}

self.addEventListener('message', (event) => {
  const { type, path, files } = event.data ?? {};
  if (type !== 'keep' || typeof path !== 'string' || !Array.isArray(files)) return;
  event.waitUntil(keep(path, files).catch(() => 'failed').then((result) => event.ports[0]?.postMessage(result)));
});

/** Answers `kept` only when the page and every file it names are here. */
async function keep(path, files) {
  const url = new URL(path, self.location.origin);
  if (url.origin !== self.location.origin || !AGENT_PAGE.test(url.pathname)) return 'failed';
  const response = await fetch(pageKey(url), { cache: 'no-store', credentials: 'omit' });
  if (!response.ok || response.redirected) return 'failed';
  const html = await response.clone().text();
  // A tab from before a deployment would mix two builds. It keeps what it had.
  if (!html.includes(`data-build="${BUILD}"`)) return 'outdated';

  const store = FILES + BUILD;
  const have = await whileKept(store, async (cache) => new Set((await cache.keys()).map((r) => r.url)));
  if (!have) return 'failed'; // erased while this was running
  const wanted = new Set([...html.matchAll(/(?:src|href)=\\?"(\/[^"\\]+)/g)].map((m) => m[1]).concat(files));
  const add = async (ref, from) => {
    const at = new URL(ref, from);
    at.hash = '';
    if (!isFile(at)) return;
    let kept = have.has(at.href) ? await caches.match(at.href, { cacheName: store, ignoreVary: true }) : undefined;
    if (!kept) {
      have.add(at.href);
      kept = await fetch(at.href);
      if (!kept.ok) throw new Error(`${at.pathname}: ${kept.status}`);
      if (!(await write(store, at.href, kept.clone()))) throw new Error('Erased');
    }
    // Paths to files only: a drawing inside a data: address has url(#id) of its own.
    if (at.pathname.endsWith('.css')) await Promise.all([...(await kept.text()).matchAll(/url\(["']?([\w./-]+\.\w+)["']?\)/g)].map((m) => add(m[1], at.href)));
  };
  await Promise.all([...wanted].map((ref) => add(ref, self.location.origin)));

  if (!(await write(PAGES, pageKey(url), response))) return 'failed';
  // Files of a build that no kept page belongs to are never needed again.
  const kept = await whileKept(PAGES, async (pages) => {
    const builds = new Set([BUILD]);
    for (const request of await pages.keys()) {
      const build = /data-build="([^"]+)"/.exec(await (await pages.match(request)).text())?.[1];
      if (build) builds.add(build);
    }
    for (const name of await caches.keys()) if (name.startsWith(FILES) && !builds.has(name.slice(FILES.length))) await caches.delete(name);
    return true;
  });
  return kept ? 'kept' : 'failed';
}

/** Shown for a page that is not kept. It lists the ones that are. */
async function offlinePage(pages) {
  const items = [];
  for (const request of await pages.keys()) {
    const html = await (await pages.match(request)).text();
    const title = /<title>([^<]*)<\/title>/.exec(html)?.[1] ?? 'Agent';
    const { pathname, search } = new URL(request.url);
    items.push(`<li><a href="${(pathname + search).replace(/[&"<>]/g, (c) => `&#${c.charCodeAt(0)};`)}">${title.replace(' · LocalPad', '')}</a></li>`);
  }
  const body = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>No connection · LocalPad</title><style>
:root{color-scheme:dark}body{margin:0;min-height:100dvh;display:grid;place-content:center;padding:32px;box-sizing:border-box;background:#160e19;color:#bfaeb9;font:17px/1.55 Geist,system-ui,sans-serif}
main{width:min(560px,calc(100vw - 64px))}h1{margin:0 0 12px;color:#fae9ce;font-size:clamp(34px,6vw,52px);font-weight:400;line-height:1.05;letter-spacing:-.045em}p{margin:0}
ul{margin:32px 0 0;padding:0;list-style:none;border-bottom:1px solid #3f2c40}a{display:flex;align-items:center;min-height:60px;border-top:1px solid #3f2c40;color:#fae9ce;font-size:20px;text-decoration:none;overflow-wrap:anywhere}a:hover{text-decoration:underline}a:focus-visible{outline:2px solid #fae9ce;outline-offset:3px}
</style></head><body><main><h1>There’s no connection</h1><p>${items.length ? 'This page isn’t kept on this device. These agents are. They can answer here if their model was downloaded too.' : 'No agent page is kept on this device yet. Open one while you’re online.'}</p>${items.length ? `<ul>${items.join('')}</ul>` : ''}</main></body></html>`;
  return new Response(body, { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'" } });
}
