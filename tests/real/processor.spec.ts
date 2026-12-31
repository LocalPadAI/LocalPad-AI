import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { cpus, loadavg } from 'node:os';
import { chromium, expect, test, type Page } from '@playwright/test';
import { ask, step } from './ask';

/**
 * The real model on the processor, in a browser without a WebGPU adapter. The download is stopped and
 * resumed, the model starts again from the cache, and then every outbound request is blocked before
 * the first question. At the end the files are removed.
 */
const BASE = process.env.BASE ?? 'http://localhost:3320';
const OUT = 'test-results/real-cpu';
const lock = JSON.parse(readFileSync('src/lib/engine/processor-lock.json', 'utf8')) as Record<string, string>;

let closing: (() => Promise<void>) | undefined;
test.afterEach(async () => closing?.()); // a browser left open would hang the runner after a failure

/** What the inspector says about the last answer. Only measured values appear there. */
async function figures(page: Page) {
  await page.locator('.inspector-toggle').click();
  const lines = (await page.locator('.inspector-panel').innerText()).split('\n').map((l) => l.trim()).filter(Boolean);
  await page.getByRole('button', { name: 'Close the inspector' }).click();
  return lines;
}

test('runs on the processor, answers from the notes with the network blocked, and keeps projects apart', async () => {
  mkdirSync(OUT, { recursive: true });
  const proxy = process.env.HTTPS_PROXY ? { server: process.env.HTTPS_PROXY, bypass: 'localhost,127.0.0.1' } : undefined;
  const context = await chromium.launchPersistentContext(process.env.PROFILE_DIR ?? `${OUT}/profile`, {
    viewport: { width: 1440, height: 900 }, executablePath: process.env.CHROMIUM_PATH, proxy,
  });
  closing = () => context.close();
  let page = await context.newPage();
  const requests: { url: string; body: string; range: string | null; afterBlock: boolean }[] = [];
  let blocked = false;
  context.on('request', (r) => requests.push({ url: r.url(), body: r.postData() ?? '', range: r.headers().range ?? null, afterBlock: blocked }));
  const downloads = () => requests.filter((r) => /\.gguf|\.wasm/.test(r.url) && !r.url.startsWith('blob:'));

  const log: Record<string, unknown> = {
    date: new Date().toISOString(), machine: { processor: cpus()[0]?.model ?? null, cores: cpus().length, system: process.platform, loadAtStart: loadavg()[0] },
    model: { id: lock.modelId, commit: lock.commit, sha256: lock.sha256, wllama: lock.wllama, llamaCpp: lock.llamaCpp },
  };
  const save = () => writeFileSync(`${OUT}/proof.json`, JSON.stringify(log, null, 2));

  await page.goto(`${BASE}/examples/lyra`);
  log.isolated = await page.evaluate(() => crossOriginIsolated); // without it the model gets one thread
  const start = page.getByRole('button', { name: /Download & run|Start with cached model|Resume download/ });
  await start.waitFor({ timeout: 60_000 });
  log.browser = `Chromium ${context.browser()?.version() ?? (await page.evaluate(() => navigator.userAgent)).match(/Chrome\/([\d.]+)/)?.[1]}, headless`;
  log.adapter = await page.evaluate(async () => Boolean(await (navigator as unknown as { gpu?: { requestAdapter(): Promise<unknown> } }).gpu?.requestAdapter()));
  expect(log.isolated).toBe(true);
  expect(log.adapter, 'this browser must not offer a graphics adapter').toBe(false);
  await expect(page.getByText('so the model will run on your processor. It’s slower.')).toBeVisible();
  await expect(page.locator('.sim-notice')).toHaveCount(0);
  expect(downloads(), 'nothing is downloaded before the button').toEqual([]);
  log.cachedAtStart = (await start.textContent())?.includes('cached');
  await page.screenshot({ path: `${OUT}/before-download.png` });

  let loading = Date.now();
  await start.click();
  if (!log.cachedAtStart) {
    // Pressed from inside the page, because a fast connection finishes between two looks from outside.
    await page.waitForFunction(() => {
      const here = /(\d+) MB of/.exec(document.querySelector('.run-stage')?.textContent ?? '')?.[1];
      const stop = [...document.querySelectorAll('button')].find((b) => b.textContent === 'Stop');
      if (!stop || Number(here ?? 0) < 60) return false;
      stop.click();
      return true;
    }, null, { polling: 50, timeout: 10 * 60_000 });
    await expect(page.getByRole('heading', { name: 'Stopped' })).toBeVisible();
    const before = downloads().length;
    step('stopped part way, resuming');
    await page.getByRole('button', { name: 'Resume download' }).click();
    await expect.poll(() => downloads().slice(before).find((r) => r.url.startsWith('https://huggingface.co'))?.range ?? null, { timeout: 60_000 }).toMatch(/^bytes=[1-9]/);
    log.resumedFrom = downloads().slice(before).find((r) => r.url.startsWith('https://huggingface.co'))!.range;
  }
  await page.getByLabel('Ask Lyra a question').waitFor({ timeout: 30 * 60_000 });
  log.firstLoadMs = Date.now() - loading;
  step('model loaded');

  // A second visit starts from the cache and asks for no model file again. It gets a tab of its own,
  // because Playwright goes on waiting for the threads of a page that was left, and then can't block the network.
  const afterLoad = downloads().length;
  await page.close();
  page = await context.newPage();
  await page.goto(`${BASE}/examples/lyra`);
  await page.getByRole('button', { name: 'Start with cached model' }).waitFor({ timeout: 60_000 });
  loading = Date.now();
  await page.getByRole('button', { name: 'Start with cached model' }).click();
  await page.getByLabel('Ask Lyra a question').waitFor({ timeout: 10 * 60_000 });
  log.cachedLoadMs = Date.now() - loading;
  log.modelRequests = { firstLoad: afterLoad, cachedReload: downloads().length - afterLoad };
  expect(downloads().length).toBe(afterLoad);

  step('started from the cache, blocking the network');
  // Block everything, including this app's own server.
  blocked = true;
  await context.route('**/*', (route) => route.abort());
  await context.setOffline(true);

  const first = await ask(page, 'Lyra', 'Who can read this chat?');
  log.lyra = { ...first, answer: undefined, inspector: await figures(page) };
  save();
  expect(first.text).toMatch(/only you/i);
  await expect(first.answer.locator('.chip')).toContainText('This chat');
  await expect(first.answer).not.toContainText('think>');
  await page.screenshot({ path: `${OUT}/lyra-offline.png` });

  // Stop while the prompt is being read. The next question must still be answered.
  await page.getByLabel('Ask Lyra a question').fill('Who can mint more tokens?');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(1500);
  const stopping = Date.now();
  await page.getByRole('button', { name: 'Stop', exact: true }).click();
  await expect(page.locator('.answer').last()).toHaveAttribute('data-status', 'stopped', { timeout: 120_000 });
  log.stopMs = Date.now() - stopping;

  // Client-side switch to another project: same loaded model, nothing of Lyra's.
  await page.evaluate(() => { history.pushState(null, '', '?run=tide'); });
  const sheet = page.getByRole('dialog');
  await expect(sheet.getByLabel('Ask Tide a question')).toBeVisible();
  await expect(sheet.locator('.answer')).toHaveCount(0);
  const foreign = await ask(page, 'Tide', 'How much does the dev hold?');
  log.tideAskedAboutLyra = { ...foreign, answer: undefined };
  save();
  expect(foreign.status).toBe('missing');
  await expect(foreign.answer).not.toContainText(/5%|12 months/);
  const own = await ask(page, 'Tide', 'Can two tokens share a ticker?');
  log.tide = { ...own, answer: undefined };
  await page.screenshot({ path: `${OUT}/tide-offline.png` });

  const words = /can.{0,3}read.{0,3}this|dev.{0,3}hold|share.{0,3}a.{0,3}ticker|mint.{0,3}more/i;
  const leaked = requests.filter((r) => words.test(r.url + r.body)).map((r) => r.url);
  log.requestsWithAQuestion = leaked;
  log.requestsAfterBlocking = requests.filter((r) => r.afterBlock && !r.url.startsWith('blob:') && !r.url.startsWith('data:')).map((r) => r.url);
  log.hosts = [...new Set(requests.map((r) => { try { return new URL(r.url).host; } catch { return r.url.slice(0, 20); } }))].filter(Boolean);
  log.modelRequestsAtEnd = downloads().length;
  save();
  expect(leaked).toEqual([]);
  expect(downloads().length).toBe(afterLoad);

  // Online again, the files can be removed, and nothing of the model stays.
  blocked = false;
  await context.unroute('**/*');
  await context.setOffline(false);
  await page.goto(`${BASE}/device`);
  await expect(page.getByRole('heading', { name: 'The model is on this device' })).toBeVisible({ timeout: 60_000 });
  await page.screenshot({ path: `${OUT}/device.png`, fullPage: true });
  if (!process.env.PROFILE_DIR) {
    await page.getByRole('button', { name: 'Remove model files' }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Remove files' }).click();
    await expect(page.getByRole('heading', { name: 'No model on this device' })).toBeVisible();
    log.modelFilesAfterRemoving = await page.evaluate(async () => {
      let n = 0;
      for (const name of await caches.keys()) n += (await (await caches.open(name)).keys()).filter((r) => /gguf|wllama/.test(r.url)).length;
      return n;
    });
    expect(log.modelFilesAfterRemoving).toBe(0);
  }
  save();
  console.log(JSON.stringify(log, null, 2));
});
