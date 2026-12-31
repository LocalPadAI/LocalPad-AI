import { mkdirSync, writeFileSync } from 'node:fs';
import { chromium, expect, test, type Page } from '@playwright/test';

/**
 * Proof before launch. After the model is loaded every outbound request is blocked, and the app must
 * still answer a question nobody has asked before, then switch to another project without mixing them.
 */
const BASE = process.env.BASE ?? 'http://localhost:3220';
const OUT = 'test-results/real';
const ANSWER = 25 * 60_000;

const step = (text: string) => console.log(`${new Date().toISOString().slice(11, 19)} ${text}`);

async function ask(page: Page, name: string, question: string) {
  await page.getByLabel(`Ask ${name} a question`).fill(question);
  const started = Date.now();
  await page.keyboard.press('Enter');
  const answer = page.locator('.answer').last();
  await expect(page.locator('.said').last()).toContainText(question);
  await expect(answer).toHaveAttribute('data-status', /streaming|done|missing|error|stopped/, { timeout: ANSWER });
  const firstText = Date.now() - started;
  await expect(answer).toHaveAttribute('data-status', /done|missing|error|stopped/, { timeout: ANSWER });
  const status = await answer.getAttribute('data-status');
  if (status === 'error' || status === 'stopped') throw new Error(`${question} ended as ${status}: ${await answer.textContent()}`);
  // A missing-note reply has no model text, so there is nothing to wait for.
  const text = status === 'missing' ? '' : ((await answer.locator('.answer-text').textContent({ timeout: 5_000 })) ?? '');
  step(`${name}: ${text || status} (${Math.round((Date.now() - started) / 1000)} s)`);
  return { question, status, text, firstTextMs: firstText, totalMs: Date.now() - started, answer };
}

let closing: (() => Promise<void>) | undefined;
test.afterEach(async () => closing?.()); // a browser left open would hang the runner after a failure

test('answers from the notes with the network blocked, and keeps projects apart', async () => {
  mkdirSync(OUT, { recursive: true });
  const proxy = process.env.HTTPS_PROXY ? { server: process.env.HTTPS_PROXY, bypass: 'localhost,127.0.0.1' } : undefined;
  const context = await chromium.launchPersistentContext(process.env.PROFILE_DIR ?? `${OUT}/profile`, {
    viewport: { width: 1440, height: 900 }, executablePath: process.env.CHROMIUM_PATH, proxy,
    args: (process.env.CHROMIUM_ARGS ?? '--enable-unsafe-webgpu').split(' ').filter(Boolean),
  });
  closing = () => context.close();
  const page = await context.newPage();
  const requests: { url: string; body: string; afterBlock: boolean }[] = [];
  let blocked = false;
  context.on('request', (r) => requests.push({ url: r.url(), body: r.postData() ?? '', afterBlock: blocked }));

  const log: Record<string, unknown> = { date: new Date().toISOString() };
  await page.goto(`${BASE}/examples/lyra`);
  const start = page.getByRole('button', { name: /Download & run|Start with cached model/ });
  await start.waitFor({ timeout: 60_000 });
  log.cachedAtStart = (await start.textContent())?.includes('cached');
  log.adapter = await page.evaluate(async () => {
    const info = (await (navigator as unknown as { gpu: { requestAdapter(): Promise<{ info: Record<string, string> } | null> } }).gpu.requestAdapter())?.info;
    return info ? `${info.vendor} ${info.architecture} ${info.device} ${info.description}` : null;
  });
  const loading = Date.now();
  await start.click();
  await page.getByLabel('Ask Lyra a question').waitFor({ timeout: 30 * 60_000 });
  step('model loaded');
  log.loadMs = Date.now() - loading;
  await expect(page.locator('.sim-notice')).toHaveCount(0);
  const weightRequests = () => requests.filter((r) => /params_shard|\.wasm/.test(r.url)).length;
  const weightsAfterLoad = weightRequests();
  // Fetch the second project's page code while online, so that only the model is under test offline.
  await page.goto(`${BASE}/examples/lyra`);
  await page.getByRole('button', { name: 'Start with cached model' }).click({ timeout: 60_000 });
  await page.getByLabel('Ask Lyra a question').waitFor({ timeout: 10 * 60_000 });
  const weightsAfterReload = weightRequests();
  log.weightRequests = { firstLoad: weightsAfterLoad, cachedReload: weightsAfterReload - weightsAfterLoad };

  step('reloaded from cache, blocking the network');
  // Block everything, including this app's own server.
  blocked = true;
  await context.route('**/*', (route) => route.abort());
  await context.setOffline(true);

  const marker = `zebra${Math.random().toString(36).slice(2, 10)}`;
  const first = await ask(page, 'Lyra', `When are office hours? ${marker}`);
  log.lyra = { ...first, answer: undefined };
  expect(first.text).toMatch(/Thursday/);
  expect(first.text).toContain('17:00');
  await expect(first.answer.locator('.chip')).toContainText('Office hours');
  await page.screenshot({ path: `${OUT}/lyra-offline.png` });

  // Client-side switch to another project: same loaded model, nothing of Lyra's.
  await page.evaluate(() => { history.pushState(null, '', '?run=tide'); });
  const sheet = page.getByRole('dialog');
  await expect(sheet.getByLabel('Ask Tide a question')).toBeVisible();
  await expect(sheet.locator('.answer')).toHaveCount(0);
  const foreign = await ask(page, 'Tide', 'When are office hours?');
  log.tideAskedAboutLyra = { ...foreign, answer: undefined };
  expect(foreign.status).toBe('missing');
  await expect(foreign.answer).not.toContainText(/Thursday|17:00/);
  const own = await ask(page, 'Tide', process.env.TIDE_QUESTION ?? 'What is the total supply?');
  log.tide = { ...own, answer: undefined };
  await page.screenshot({ path: `${OUT}/tide-offline.png` });

  const leaked = requests.filter((r) => (r.url + r.body).includes(marker));
  const after = requests.filter((r) => r.afterBlock && !r.url.startsWith('blob:') && !r.url.startsWith('data:'));
  log.requestsAfterBlocking = after.map((r) => r.url);
  log.hosts = [...new Set(requests.map((r) => { try { return new URL(r.url).host; } catch { return r.url.slice(0, 20); } }))];
  writeFileSync(`${OUT}/proof.json`, JSON.stringify(log, null, 2));
  console.log(JSON.stringify(log, null, 2));
  expect(leaked).toEqual([]);
  expect(weightRequests()).toBe(weightsAfterReload);
});
