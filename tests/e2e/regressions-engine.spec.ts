/** One test for each fault that a review of the engine and the offline pages found. */
import { expect, test, type Page } from '@playwright/test';
const CACHED = 'Qwen3-0.6B-q4f32_1-MLC';
const pages = (page: Page) => page.evaluate(async () => (await caches.has('localpad-offline-pages')) ? (await (await caches.open('localpad-offline-pages')).keys()).length : -1);

test.describe('without a worker', () => {
  test.use({ serviceWorkers: 'block' });
  test('a failed lookup is not reported as an unknown mint', async ({ page }) => {
    await page.route('**/api/agents/**', (r) => r.fulfill({ status: 503, contentType: 'application/json', body: '{"error":"x"}' }));
    await page.goto('/?run=mainnet-beta:So11111111111111111111111111111111111111112');
    await page.waitForTimeout(2500);
    await expect(page.getByText(/No agent is registered/i)).toHaveCount(0);
  });
  test('a reply that is not JSON does not leave the sheet opening forever', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.route('**/api/agents/**', (r) => r.fulfill({ status: 200, contentType: 'text/html', body: '<p>portal' }));
    await page.goto('/?run=mainnet-beta:So11111111111111111111111111111111111111112');
    await page.waitForTimeout(4000);
    await expect(page.getByText('Opening agent')).toHaveCount(0);
    expect(errors).toEqual([]);
  });
  test('a device that can’t run agents still says so after files are removed', async ({ page }) => {
    await page.addInitScript((id) => { if (!sessionStorage.getItem('s')) { localStorage.setItem('localpad-simulated-cache', id); sessionStorage.setItem('s', '1'); } (globalThis as never as { __localpadSim: unknown }).__localpadSim = { unsupported: true }; }, CACHED);
    await page.goto('/device'); await page.waitForTimeout(2500);
    const remove = page.getByRole('button', { name: /remove|erase|delete/i });
    await remove.first().click(); await page.waitForTimeout(400);
    const dialog = page.getByRole('alertdialog').or(page.getByRole('dialog'));
    if (await dialog.count()) await dialog.getByRole('button', { name: /remove|erase|delete/i }).last().click();
    await page.waitForTimeout(1500);
    await expect(page.getByText(/can run agents/i)).toHaveCount(0);
  });
});

test.describe('with a worker', () => {
  test.use({ serviceWorkers: 'allow' });
  test('a copy that is here is not called missing when a refresh of it fails', async ({ page, context }) => {
    await page.goto('/examples/lyra');
    await expect.poll(() => pages(page), { timeout: 15_000 }).toBe(1);
    await context.route((u) => u.pathname === '/examples/lyra', (r) => (r.request().headers()['upgrade-insecure-requests'] || r.request().isNavigationRequest() ? r.fallback() : r.fulfill({ status: 503, body: 'x' })));
    await page.reload(); await page.waitForTimeout(3500);
    const button = page.getByRole('button', { name: /^Start with cached model$|^Download & run$/ }).first(); await button.click();
    await page.waitForTimeout(1500);
    await page.getByRole('button', { name: 'Simulated engine, nothing to measure' }).click();
    await page.waitForTimeout(800);
    await expect(page.getByText('Yes, this page and its code are kept')).toBeVisible();
  });
  test('erasing while a page is being kept leaves nothing', async ({ page, context }) => {
    await context.route('**/_next/static/**', async (r) => { if (r.request().serviceWorker()) await new Promise((f) => setTimeout(f, 1500)); await r.fallback(); });
    await page.goto('/examples/lyra');
    await expect.poll(() => page.evaluate(async () => (await caches.keys()).some((n) => n.startsWith('localpad-offline-files'))), { timeout: 15_000, intervals: [50] }).toBe(true);
    // The same calls as forgetOffline() in src/lib/offline.ts, from a second tab as /device would make them.
    const other = await context.newPage(); await other.goto('/device');
    await other.evaluate(async () => {
      await navigator.locks.request('localpad-offline', async () => {
        await caches.delete('localpad-offline-pages');
        for (const n of await caches.keys()) if (n.startsWith('localpad-offline-')) await caches.delete(n);
      });
      for (const r of await navigator.serviceWorker.getRegistrations()) if (r.active?.scriptURL.includes('/sw.js')) await r.unregister();
    });
    await other.waitForTimeout(5000);
    const left = await other.evaluate(() => caches.keys());
    expect(left.filter((n) => n.startsWith('localpad-offline-'))).toEqual([]);
  });
});

for (const reducedMotion of ['no-preference', 'reduce'] as const) {
  test(`a first question searches the visitor’s documents (${reducedMotion})`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion });
    await page.addInitScript((id) => localStorage.setItem('localpad-simulated-cache', id), 'Qwen3-0.6B-q4f32_1-MLC');
    await page.goto('/examples/lyra');
    await page.evaluate(() => new Promise<void>((resolve, reject) => {
      const open = indexedDB.open('localpad-documents', 1);
      open.onupgradeneeded = () => open.result.createObjectStore('documents', { keyPath: 'id' }).createIndex('agent', 'agentKey');
      open.onsuccess = () => {
        const t = open.result.transaction('documents', 'readwrite');
        t.objectStore('documents').put({ id: 'x', agentKey: 'example:lyra', name: 'mine.txt', addedAt: 1, notes: ['Who can read this chat', 'What the dev holds'].map((title, i) => ({ id: `own-${i}`, title, body: 'Who can read this chat? My cousin can read this chat. How much does the dev hold? The dev holds a boat.' })) });
        t.oncomplete = () => { open.result.close(); resolve(); }; t.onerror = () => reject(t.error);
      };
      open.onerror = () => reject(open.error);
    }));
    await page.reload();
    await page.locator('.first-questions button').filter({ hasText: /read this chat|dev hold/i }).first().click();
    await page.getByRole('button', { name: 'Start with cached model' }).click();
    await expect(page.locator('.answer').last()).toHaveAttribute('aria-busy', 'false', { timeout: 10_000 });
    const answer = await page.locator('.answer').last().innerText();
    expect(answer).toMatch(/Yours/);
  });
}
