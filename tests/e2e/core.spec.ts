import { expect, test, type Page } from '@playwright/test';

const CACHED = 'Qwen3-0.6B-q4f32_1-MLC';
const withModel = (page: Page) => page.addInitScript((id) => localStorage.setItem('localpad-simulated-cache', id), CACHED);
type Sim = { slow?: boolean; fail?: string; unsupported?: boolean };
const sim = (page: Page, value: Sim) => page.addInitScript((v) => { (globalThis as unknown as { __localpadSim: unknown }).__localpadSim = v; }, value);

async function startLyra(page: Page) {
  await page.goto('/examples/lyra');
  await page.getByRole('button', { name: 'Start on this device' }).click();
  await expect(page.getByLabel('Ask Lyra a question')).toBeVisible();
}

test.describe('home', () => {
  test('the first screen shows the product, and each question shows the note it came from', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(/Private AI agents\s*for Solana tokens\./);
    const chat = page.getByRole('region', { name: 'Example chat' });
    await expect(chat.getByRole('button', { name: 'Run locally' })).toBeInViewport({ ratio: 1 });
    await expect(chat.locator('blockquote')).toBeInViewport({ ratio: 1 });
    await expect(chat.getByText('We wrote the answers above as an example.')).toBeVisible();
    const used = chat.locator('li[data-used="true"]');
    await expect(used).toContainText('Dev wallet');
    await chat.getByRole('button', { name: 'Can the dev mint more tokens?' }).click();
    await expect(chat.locator('blockquote')).toHaveText('Nobody can mint more tokens, not even the dev.');
    await expect(used).toContainText('Minting');
    // The button under the pointer keeps the focus and offers the next question.
    await expect(chat.getByRole('button', { name: 'Who can read this chat?' })).toBeFocused();
    await chat.getByRole('button', { name: 'Is there a listing date?' }).click();
    await expect(chat.getByText('Lyra’s notes don’t cover that, so it won’t guess.')).toBeVisible();
    await expect(used).toHaveCount(0);
  });

  for (const [width, height] of [[390, 844], [375, 667]] as const) {
    test(`the headline and the main actions fit at ${width}x${height}`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await page.goto('/');
      await expect(page.getByRole('heading', { level: 1 })).toBeInViewport({ ratio: 1 });
      await expect(page.getByRole('link', { name: 'Try an agent' })).toBeInViewport({ ratio: 1 });
      await expect(page.getByRole('banner').getByRole('link', { name: 'Create agent' })).toBeInViewport({ ratio: 1 });
    });
  }

  test('nothing scrolls sideways at any supported width', async ({ page }) => {
    for (const width of [320, 390, 768, 1280, 1440]) {
      await page.setViewportSize({ width, height: 800 });
      for (const path of ['/', '/examples/lyra', '/discover', '/how-it-works', '/device', '/create']) {
        await page.goto(path);
        expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `${path} at ${width}`).toBeLessThanOrEqual(0);
      }
    }
  });
});

test.describe('run', () => {
  test('nothing is fetched before consent, then it runs, and Back closes it with focus restored', async ({ page }) => {
    const external: string[] = [];
    page.on('request', (r) => { if (!r.url().startsWith(new URL(page.url() === 'about:blank' ? r.url() : page.url()).origin) && r.url().startsWith('http')) external.push(r.url()); });
    await page.goto('/');
    const opener = page.getByRole('button', { name: 'Run locally' }).first();
    await opener.click();
    const sheet = page.getByRole('dialog');
    await expect(sheet.getByText('353 MB')).toBeVisible();
    await expect(sheet.getByText('huggingface.co')).toBeVisible();
    await expect(page).toHaveURL(/\?run=lyra$/);
    expect(external).toEqual([]);
    await sheet.getByRole('button', { name: 'Download & run' }).click();
    await expect(sheet.getByLabel('Ask Lyra a question')).toBeVisible();
    await page.goBack();
    await expect(sheet).toHaveCount(0);
    await expect(opener).toBeFocused();
  });

  test('running another agent from the palette replaces the sheet', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: 'Run locally' }).first().click();
    await expect(page.getByRole('dialog').getByRole('heading', { name: 'Lyra', exact: true })).toBeVisible();
    await page.keyboard.press('ControlOrMeta+k');
    await page.getByRole('combobox').fill('Tide');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('dialog').getByRole('heading', { name: 'Tide', exact: true })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });

  test('a deep link opens the sheet, and Escape closes it', async ({ page }) => {
    await page.goto('/?run=lyra');
    await expect(page.getByRole('dialog').getByRole('heading', { name: 'Lyra', exact: true })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page).not.toHaveURL(/run=/);
  });

  test('a download can be stopped and resumed', async ({ page }) => {
    await sim(page, { slow: true });
    await page.goto('/examples/lyra');
    await page.getByRole('button', { name: 'Download & run' }).click();
    await expect(page.getByText(/MB of 353 MB/)).toBeVisible();
    await page.getByRole('button', { name: 'Stop' }).click();
    await expect(page.getByRole('heading', { name: 'Stopped' })).toBeVisible();
    await page.evaluate(() => { (globalThis as unknown as { __localpadSim: unknown }).__localpadSim = {}; });
    await page.getByRole('button', { name: 'Resume download' }).click();
    await expect(page.getByLabel('Ask Lyra a question')).toBeVisible();
  });

  for (const [code, copy] of [['network', 'The download failed'], ['storage', 'There is not enough storage'], ['memory', 'The model did not start']] as const) {
    test(`a ${code} failure is explained and can be retried`, async ({ page }) => {
      await sim(page, { fail: code });
      await page.goto('/examples/lyra');
      await page.getByRole('button', { name: 'Download & run' }).click();
      await expect(page.getByRole('heading', { name: copy })).toBeVisible();
      await page.evaluate(() => { (globalThis as unknown as { __localpadSim: unknown }).__localpadSim = {}; });
      await page.getByRole('button', { name: 'Try again' }).click();
      await expect(page.getByLabel('Ask Lyra a question')).toBeVisible();
    });
  }

  test('losing the graphics device mid-answer is reported, and the model restarts', async ({ page }) => {
    await withModel(page);
    await startLyra(page);
    await page.evaluate(() => { (globalThis as unknown as { __localpadSim: unknown }).__localpadSim = { fail: 'device-lost' }; });
    await page.getByRole('button', { name: 'How much does the dev hold?' }).click();
    await expect(page.getByRole('heading', { name: 'The model stopped running' }).or(page.locator('.answer[data-status=error]'))).toBeVisible();
    await page.evaluate(() => { (globalThis as unknown as { __localpadSim: unknown }).__localpadSim = {}; });
    await page.getByRole('button', { name: /Try again|Start on this device/ }).first().click();
    await expect(page.getByLabel('Ask Lyra a question')).toBeVisible();
  });

  test('without WebGPU the notes are still readable', async ({ page }) => {
    await sim(page, { unsupported: true });
    await page.goto('/examples/lyra');
    await expect(page.getByRole('heading', { name: 'This browser can’t run Lyra' })).toBeVisible();
    await page.getByRole('button', { name: 'Read the notes' }).click();
    await expect(page.getByText('The dev holds 5% of the supply, locked for 12 months.')).toBeVisible();
  });
});

test.describe('conversation', () => {
  test('answers cite the note and open the exact excerpt', async ({ page }) => {
    await withModel(page);
    await startLyra(page);
    await page.getByRole('button', { name: 'How much does the dev hold?' }).click();
    const answer = page.locator('.answer').last();
    await expect(answer).toHaveAttribute('data-status', 'done');
    await expect(answer).toContainText('5% of the supply');
    await answer.getByRole('button', { name: 'Dev wallet' }).click();
    await expect(page.getByRole('dialog').locator('mark')).toContainText('5% of the supply');
    await page.keyboard.press('Escape');
    await expect(answer.getByRole('button', { name: 'Dev wallet' })).toBeFocused();
  });

  test('says when the notes do not cover something', async ({ page }) => {
    await withModel(page);
    await startLyra(page);
    await page.getByLabel('Ask Lyra a question').fill('Who won the football match yesterday?');
    await page.keyboard.press('Enter');
    await expect(page.locator('.answer').last()).toContainText('Lyra’s notes don’t cover that');
  });

  test('generation can be stopped, then tried again', async ({ page }) => {
    await withModel(page);
    await startLyra(page);
    await page.evaluate(() => { (globalThis as unknown as { __localpadSim: unknown }).__localpadSim = { slow: true }; });
    await page.getByRole('button', { name: 'How much does the dev hold?' }).click();
    await page.getByRole('button', { name: 'Stop' }).click();
    await expect(page.locator('.answer').last()).toHaveAttribute('data-status', 'stopped');
    await page.evaluate(() => { (globalThis as unknown as { __localpadSim: unknown }).__localpadSim = {}; });
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect(page.locator('.answer').last()).toHaveAttribute('data-status', 'done');
    await expect(page.locator('.said')).toHaveCount(1);
  });

  test('switching project keeps the model and carries nothing over', async ({ page }) => {
    await withModel(page);
    await startLyra(page);
    await page.getByRole('button', { name: 'How much does the dev hold?' }).click();
    await expect(page.locator('.answer').last()).toHaveAttribute('data-status', 'done');
    await page.evaluate(() => history.pushState(null, '', '?run=tide'));
    const sheet = page.getByRole('dialog');
    await expect(sheet.getByLabel('Ask Tide a question')).toBeVisible();
    await expect(sheet.locator('.answer')).toHaveCount(0);
    await sheet.getByLabel('Ask Tide a question').fill('How much does the dev hold?');
    await page.keyboard.press('Enter');
    await expect(sheet.locator('.answer').last()).toHaveAttribute('data-status', 'missing');
    await expect(sheet.locator('.answer').last()).not.toContainText(/5%|12 months/);
  });

  test('a question never leaves the browser', async ({ page }) => {
    const marker = 'zebra-4417-marker';
    const seen: string[] = [];
    page.on('request', (r) => seen.push(r.url() + (r.postData() ?? '')));
    await withModel(page);
    await startLyra(page);
    await page.getByLabel('Ask Lyra a question').fill(`How much does the dev hold? ${marker}`);
    await page.keyboard.press('Enter');
    await expect(page.locator('.answer').last()).toHaveAttribute('data-status', /done|missing/);
    expect(seen.filter((s) => s.includes(marker))).toEqual([]);
    expect(page.url()).not.toContain(marker);
  });

  test('a saved chat returns after a reload and can be erased', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await withModel(page);
    await startLyra(page);
    await page.getByRole('button', { name: 'How much does the dev hold?' }).click();
    await expect(page.locator('.answer').last()).toHaveAttribute('data-status', 'done');
    await page.getByRole('button', { name: 'Save chat' }).click();
    await expect(page.getByText('This conversation is saved in this browser.')).toBeVisible();
    await page.reload();
    await page.getByRole('button', { name: 'Start on this device' }).click();
    await expect(page.locator('.said')).toHaveText('How much does the dev hold?');
    await page.getByRole('button', { name: 'Erase chat' }).click();
    await expect(page.locator('.said')).toHaveCount(0);
  });
});

test('reduced motion stops the drifting threads', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  const running = await page.evaluate(() => document.getAnimations().filter((a) => a.playState === 'running' && (a.effect?.getTiming().iterations ?? 1) === Infinity).length);
  expect(running).toBe(0);
});

test('Run locally works before the page’s own code has loaded', async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  await page.goto('/');
  await page.getByRole('button', { name: 'Run locally' }).click();
  await expect(page).toHaveURL(/\/\?run=lyra$/);
  await context.close();
});

test('a connection lost before the agent panel has loaded leaves the page standing', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/discover');
  await expect(page.getByRole('button', { name: 'Run Lyra locally' })).toBeVisible();
  await page.route('**/_next/static/**', (route) => route.abort());
  await page.getByRole('button', { name: 'Run Lyra locally' }).click();
  await expect(page.getByText('That agent couldn’t open.')).toBeVisible();
  await expect(page).toHaveURL(/\/discover$/);
  await page.keyboard.press('ControlOrMeta+k');
  await expect(page.getByText('The command menu couldn’t open.')).toBeVisible();
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();

  await page.unroute('**/_next/static/**');
  await page.getByRole('button', { name: 'Run Lyra locally' }).click();
  await expect(page.getByRole('dialog').getByRole('heading', { name: 'Lyra', exact: true })).toBeVisible();
  expect(errors).toEqual([]);
});
