import { expect, test, type Page } from '@playwright/test';

/** The only suite that lets the service worker run. The engine is simulated. The network is really off. */
test.use({ serviceWorkers: 'allow' });

const cacheNames = (page: Page) => page.evaluate(async () => (await caches.keys()).filter((n) => n.startsWith('localpad-offline-')));
async function startLyra(page: Page) {
  await page.goto('/examples/lyra');
  await page.getByRole('button', { name: /^(Download & run|Start with cached model)$/ }).first().click();
  await expect(page.getByRole('textbox', { name: 'Ask Lyra a question' })).toBeVisible();
}
async function untilKept(page: Page) {
  await page.getByRole('button', { name: 'Simulated engine, nothing to measure' }).click();
  await expect(page.getByText('Yes, this page and its code are kept')).toBeVisible({ timeout: 15_000 });
}

test('an agent page reloads and answers with the network off', async ({ page, context }) => {
  const errors: string[] = [];
  await startLyra(page);
  await untilKept(page);
  await context.setOffline(true);
  page.on('console', (m) => { if (/Content Security Policy|Refused to/i.test(m.text())) errors.push(m.text()); });
  await page.reload();
  await page.getByRole('button', { name: 'Start with cached model' }).click();
  const field = page.getByRole('textbox', { name: 'Ask Lyra a question' });
  await field.fill('How much does the dev hold?');
  await field.press('Enter');
  await expect(page.locator('.answer').last()).toContainText('5% of the supply');
  await expect(page.locator('.answer').last()).toHaveAttribute('aria-busy', 'false');
  await page.getByRole('button', { name: 'Simulated engine, nothing to measure' }).click();
  await expect(page.getByText('Yes, this page and its code are kept')).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  expect(await page.evaluate(() => getComputedStyle(document.querySelector('h1')!).fontFamily)).toMatch(/geist/i);
  expect(await page.locator('.agent-mark img').evaluate((el: HTMLImageElement) => el.naturalWidth)).toBeGreaterThan(0);
  expect(errors).toEqual([]);
});

test('a page that is not kept lists the agents that are', async ({ page, context }) => {
  await startLyra(page);
  await untilKept(page);
  await context.setOffline(true);
  await page.goto('/discover');
  await expect(page.getByRole('heading', { name: 'There’s no connection' })).toBeVisible();
  await page.getByRole('link', { name: 'Lyra' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Lyra' })).toBeVisible();
});

test('no question, answer or API reply is ever kept, and online pages come from the server', async ({ page }) => {
  await startLyra(page);
  const field = page.getByRole('textbox', { name: 'Ask Lyra a question' });
  await field.fill('How much does the zebra dev hold?');
  await field.press('Enter');
  await untilKept(page);
  const all = await page.evaluate(async () => {
    const out: { url: string; text: string }[] = [];
    for (const name of (await caches.keys()).filter((n) => n.startsWith('localpad-offline-'))) {
      const cache = await caches.open(name);
      for (const request of await cache.keys()) out.push({ url: request.url, text: /\.(woff2|wasm)$/.test(request.url) ? '' : await (await cache.match(request))!.text() });
    }
    return out;
  });
  expect(all.length).toBeGreaterThan(5);
  expect(all.filter((e) => /zebra/i.test(e.url + e.text))).toEqual([]);
  expect(all.filter((e) => new URL(e.url).pathname.startsWith('/api/'))).toEqual([]);
  expect(all.filter((e) => !/^\/(_next\/static|brand|icon|examples\/lyra)/.test(new URL(e.url).pathname)).map((e) => e.url)).toEqual([]);

  // A page is always asked for again while there is a connection.
  const served = await page.reload();
  expect(served!.status()).toBe(200);
  const nonce = await page.evaluate(() => (document.querySelector('script[nonce]') as HTMLScriptElement).nonce);
  await page.reload();
  expect(await page.evaluate(() => (document.querySelector('script[nonce]') as HTMLScriptElement).nonce)).not.toBe(nonce);
});

test('a worker keeps the settings in its address, with and without a connection', async ({ page, context }) => {
  // Next.js hands the engine's worker its settings after the #. Losing them stops every model from starting.
  await context.route('**/_next/static/probe.js', (route) => route.fulfill({ contentType: 'text/javascript', body: 'postMessage(location.hash)' }));
  await startLyra(page);
  await untilKept(page);
  const hash = () => page.evaluate(() => new Promise((resolve, reject) => {
    const worker = new Worker('/_next/static/probe.js#settings');
    worker.onmessage = (e) => resolve(e.data);
    worker.onerror = () => reject(new Error('The worker did not start'));
  }));
  expect(await hash()).toBe('#settings');
  await context.setOffline(true);
  expect(await hash()).toBe('#settings');
});

test('files of an earlier build go once a page is kept again', async ({ page }) => {
  await page.goto('/how-it-works');
  await page.evaluate(async () => { const c = await caches.open('localpad-offline-files-oldbuild'); await c.put('/_next/static/old.js', new Response('old')); });
  await startLyra(page);
  await untilKept(page);
  const names = await cacheNames(page);
  expect(names).toHaveLength(2);
  expect(names.join()).not.toContain('oldbuild');
});

test('erasing everything removes the kept pages and the worker', async ({ page, context }) => {
  await startLyra(page);
  await untilKept(page);
  await page.goto('/device');
  await expect(page.getByRole('button', { name: 'Erase pages' })).toBeVisible();
  await page.getByRole('button', { name: 'Erase everything' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Erase everything' }).click();
  await expect(page.getByText('Everything was erased from this browser')).toBeVisible();
  expect(await cacheNames(page)).toEqual([]);
  expect(await page.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length)).toBe(0);
  await context.setOffline(true);
  await expect(page.goto('/examples/lyra')).rejects.toThrow();
});
