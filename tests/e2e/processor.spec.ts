import { expect, test, type Page } from '@playwright/test';

/** A browser without a graphics adapter, with the simulated engine. It never runs a model. tests/real/processor.spec.ts does. */
const PROCESSOR = 'Qwen3-0.6B-Q4_K_M';
const COMPACT = 'Qwen3-0.6B-q4f32_1-MLC';
type Sim = { noAdapter?: boolean; memoryGB?: number; diedLoading?: boolean; slow?: boolean; fail?: string; free?: number };
const sim = (page: Page, value: Sim) => page.addInitScript((v) => { (globalThis as unknown as { __localpadSim: unknown }).__localpadSim = { noAdapter: true, ...v }; }, value);
const keep = (page: Page, ...ids: string[]) => page.addInitScript((v) => { if (!sessionStorage.getItem('seeded')) { localStorage.setItem('localpad-simulated-cache', v); sessionStorage.setItem('seeded', '1'); } }, ids.join(','));
const kept = (page: Page) => page.evaluate(() => localStorage.getItem('localpad-simulated-cache'));
const REASON = 'No graphics chip found, so the model will run on your processor. It’s slower.';
const body = (page: Page) => page.locator('.run-body');
const field = (page: Page, name = 'Lyra') => page.getByRole('textbox', { name: `Ask ${name} a question` });

for (const [size, viewport] of Object.entries({ desktop: { width: 1440, height: 900 }, phone: { width: 390, height: 844 } })) {
  test.describe(size, () => {
    test.use({ viewport });

    test('says before the download that the processor runs the model, and how large it is', async ({ page }) => {
      const external: string[] = [];
      page.on('request', (r) => { if (!r.url().startsWith('http://localhost') && r.url().startsWith('http')) external.push(r.url()); });
      await sim(page, {});
      await page.goto('/examples/lyra');
      await expect(body(page).getByText(REASON)).toBeVisible();
      await expect(body(page).getByText('407 MB', { exact: true })).toBeVisible();
      await expect(body(page).getByText('Memory it takes')).toBeVisible();
      await expect(body(page).getByText(/graphics memory/i)).toHaveCount(0);
      expect(external).toEqual([]);
      expect(await kept(page)).toBeNull();
      await page.getByRole('button', { name: 'Download & run' }).click();
      await expect(field(page)).toBeVisible({ timeout: 15_000 });
      expect(await kept(page)).toBe(PROCESSOR);
      await field(page).fill('Who can read this chat?');
      await field(page).press('Enter');
      await expect(page.locator('.answer').last()).toContainText('Only you can read this chat');
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    });

    test('Device settings describe the processor, not a missing graphics chip', async ({ page }) => {
      await sim(page, { memoryGB: 8 });
      await page.goto('/device');
      await expect(page.getByRole('heading', { name: 'This browser can run agents' })).toBeVisible();
      await expect(page.getByText(REASON)).toBeVisible();
      const row = (name: string) => page.locator('.check-list > div').filter({ has: page.locator('dt', { hasText: name }) }).first();
      await expect(row('Graphics adapter')).toContainText('None found');
      await expect(row('WebAssembly SIMD')).toContainText('Supported');
      await expect(row('Memory of this device')).toContainText('8 GB');
      await expect(page.locator('.check-list [data-state=no]')).toHaveCount(0);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    });
  });
}

test('the other models are listed with the reason why they can’t run', async ({ page }) => {
  await sim(page, {});
  await page.goto('/examples/lyra');
  await page.getByRole('button', { name: 'Change', exact: true }).click();
  await expect(page.getByRole('radio')).toHaveCount(4);
  await expect(page.getByRole('radio', { name: /Compact, for processors/ })).toBeChecked();
  for (const other of await page.getByRole('radio', { name: /Compact(?!, for)|Balanced/ }).all()) await expect(other).toBeDisabled();
  await expect(page.getByText('No graphics adapter is available to this browser.')).toHaveCount(3);
});

test('a model chosen on another day for the graphics chip gives way, and the choice is kept', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('localpad-model', 'balanced-v1'));
  await sim(page, {});
  await page.goto('/examples/lyra');
  await expect(body(page).getByText('Qwen3 0.6B, Compact, for processors')).toBeVisible();
  await expect(body(page).getByText('407 MB', { exact: true })).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('localpad-model'))).toBe('balanced-v1');
});

test('a graphics chip still gets the same model and says nothing about the processor', async ({ page }) => {
  await page.goto('/examples/lyra');
  await expect(body(page).getByText('353 MB', { exact: true })).toBeVisible();
  await expect(page.getByText(/processor/i)).toHaveCount(0);
  await page.getByRole('button', { name: 'Change', exact: true }).click();
  await expect(page.getByRole('radio')).toHaveCount(3);
});

test('the download stops and resumes, and a second agent needs none', async ({ page }) => {
  await sim(page, { slow: true });
  await page.goto('/examples/lyra');
  await page.getByRole('button', { name: 'Download & run' }).click();
  await expect(body(page)).toContainText(/\d+ MB of 407 MB/);
  await page.getByRole('button', { name: 'Stop' }).click();
  await expect(page.getByRole('heading', { name: 'Stopped' })).toBeVisible();
  await page.evaluate(() => { (globalThis as unknown as { __localpadSim: object }).__localpadSim = { noAdapter: true }; });
  await page.getByRole('button', { name: 'Resume download' }).click();
  await expect(field(page)).toBeVisible({ timeout: 15_000 });
  await page.evaluate(() => history.pushState(null, '', '?run=tide'));
  await expect(page.getByRole('dialog').getByRole('textbox', { name: 'Ask Tide a question' })).toBeVisible();
});

test('too little memory while starting gives a reason and a way to try again', async ({ page }) => {
  await sim(page, { fail: 'memory' });
  await page.goto('/examples/lyra');
  await page.getByRole('button', { name: 'Download & run' }).click();
  const stage = page.locator('.run-stage');
  await expect(stage.getByText('The browser could not give the model enough memory. Close other tabs and programs, then try again.')).toBeVisible();
  await expect(stage.getByText(/graphics/i)).toHaveCount(0);
  await page.evaluate(() => { (globalThis as unknown as { __localpadSim: object }).__localpadSim = { noAdapter: true }; });
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(field(page)).toBeVisible({ timeout: 15_000 });
});

test('a phone that reports 2 GB is not asked to download, and can still read the notes', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await sim(page, { memoryGB: 2 });
  await page.goto('/examples/lyra');
  await expect(page.getByRole('heading', { name: 'This browser can’t run Lyra' })).toBeVisible();
  await expect(body(page)).toContainText('This device reports 2 GB in all');
  await expect(page.getByRole('button', { name: 'Download & run' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Read project notes' }).click();
  await expect(page.getByText('Only you can read this chat, because it stays on your device.')).toBeVisible();
  await page.goto('/device');
  await expect(page.getByRole('heading', { name: 'This browser can’t run agents' })).toBeVisible();
});

test('a start that closed the page is mentioned on the next visit', async ({ page }) => {
  await sim(page, { diedLoading: true });
  await page.goto('/examples/lyra');
  await expect(page.getByText('The last start didn’t finish')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Download & run' })).toBeVisible();
});

test('the files can be removed, and erasing everything takes both kinds', async ({ page }) => {
  await keep(page, PROCESSOR, COMPACT);
  await sim(page, {});
  await page.goto('/device');
  await expect(page.getByRole('heading', { name: 'The model is on this device' })).toBeVisible();
  await expect(page.getByText('Qwen3 0.6B, Compact is also here, 353 MB')).toBeVisible();
  await page.getByRole('button', { name: 'Remove model files' }).click();
  await expect(page.getByRole('alertdialog')).toContainText('407 MB');
  await page.getByRole('alertdialog').getByRole('button', { name: 'Remove files' }).click();
  await expect(page.getByRole('heading', { name: 'No model on this device' })).toBeVisible();
  expect(await kept(page)).toBe(COMPACT);
  await page.getByRole('button', { name: 'Erase everything' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Erase everything' }).click();
  await expect.poll(() => kept(page)).toBeNull();
});
