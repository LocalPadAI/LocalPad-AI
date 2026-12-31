import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { expect, it } from 'vitest';

it('asks for a worker’s script by its address, because WebKit fails to pass the request on', async () => {
  const on: Record<string, (event: unknown) => void> = {};
  const asked: unknown[] = [];
  const self = { location: new URL('https://site.test/sw.js?build=b'), addEventListener: (type: string, run: (event: unknown) => void) => { on[type] = run; } };
  runInNewContext(readFileSync('public/sw.js', 'utf8'), {
    self, URL, Response, Headers, caches: { keys: async () => [], has: async () => false },
    navigator: { locks: { request: (_name: string, ...rest: unknown[]) => (rest.at(-1) as () => unknown)() } },
    fetch: async (what: unknown) => { asked.push(what); return new Response('ok'); },
  });
  const load = async (path: string, destination: string) => {
    let answer: Promise<Response> | undefined;
    const request = { method: 'GET', mode: 'same-origin', destination, url: `https://site.test${path}` };
    on.fetch!({ request, respondWith: (r: Promise<Response>) => { answer = r; } });
    const response = await answer!;
    expect(await response.text()).toBe('ok');
    return { request, response };
  };
  const worker = await load('/_next/static/chunks/worker.js', 'worker');
  // An isolated page refuses a worker without it, and a copy kept by an older version has none.
  expect(worker.response.headers.get('cross-origin-embedder-policy')).toBe('require-corp');
  const { request: script } = await load('/_next/static/chunks/page.js', 'script');
  expect(asked).toEqual(['https://site.test/_next/static/chunks/worker.js', script]);
});
