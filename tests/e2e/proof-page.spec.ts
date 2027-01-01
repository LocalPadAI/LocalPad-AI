import { expect, test } from '@playwright/test';
import answers from '../../src/lib/answer-test.json' with { type: 'json' };
import { CHECKS } from '../../src/lib/checks';
import { LINKS } from '../../src/lib/links';

const PINNED = '613c4e8d7948cf355c033e8618b7925c31ef341fdc6ec38aefbb1054024b93f7';

test('the fingerprint is computed only on a press, and matches the pinned one', async ({ page }) => {
  const files: string[] = [];
  page.on('request', (r) => { if (r.url().endsWith('.wasm')) files.push(r.url()); });
  await page.goto('/proof');
  const check = page.locator('.print');
  await expect(check.getByText('Not checked yet')).toBeVisible();
  expect(files).toEqual([]);
  await check.getByRole('button', { name: 'Download 6.4 MB and compare' }).click();
  await expect(check.getByText('They match, all 64 characters')).toBeVisible({ timeout: 20_000 });
  await expect(check.locator('.print-top')).toHaveText(PINNED);
  await expect(check.getByText('6,440,711 bytes')).toBeVisible();
  expect(files).toHaveLength(1);
});

test('a changed file and a failed download are both reported', async ({ page }) => {
  await page.goto('/proof');
  const check = page.locator('.print');
  await page.route('**/*.wasm', (r) => r.fulfill({ body: 'not the model code' }));
  await check.getByRole('button', { name: 'Download 6.4 MB and compare' }).click();
  await expect(check.getByText('They don’t match')).toBeVisible();
  await page.unroute('**/*.wasm');
  await page.route('**/*.wasm', (r) => r.abort());
  await check.getByRole('button', { name: 'Check again' }).click();
  await expect(check.getByText('The check didn’t finish')).toBeVisible();
  await expect(check.locator('.print-top')).not.toHaveText(/[0-9a-f]/);
});

test('the browser refuses to contact another site, and says why', async ({ page }) => {
  await page.goto('/proof');
  const result = page.locator('.contact-test');
  // On a busy machine the button is on screen before the page's code runs, and a click then does nothing.
  await expect(async () => {
    await page.getByRole('button', { name: 'Try to contact example.com' }).click({ timeout: 1000 });
    await expect(result).not.toHaveAttribute('data-is', 'idle', { timeout: 1000 });
  }).toPass();
  await expect(result.getByText('Your browser refused.')).toBeVisible();
  await expect(result).toContainText('connect-src \'self\' https://huggingface.co');
});

test('results and gaps are shown as they are on file', async ({ page }) => {
  await page.goto('/proof');
  await page.getByRole('link', { name: 'What we haven’t tested' }).click();
  const gaps = page.locator('#gaps');
  await expect(gaps.getByRole('heading', { level: 2 })).toBeInViewport();
  for (const { what } of CHECKS.untested) await expect(gaps.getByRole('heading', { name: what })).toBeVisible();
  const steps = page.locator('.steps li');
  await expect(steps).toHaveCount(6);
  if (!CHECKS.real.offlineSwitch) await expect(steps.filter({ hasText: 'Not finished' })).toHaveCount(2);
  if (answers.items.length) await expect(page.locator('.answers-list li')).toHaveCount(answers.items.length);
  else await expect(page.getByText('We don’t have a figure yet.')).toBeVisible();
  if (LINKS.github) await expect(page.getByRole('link', { name: 'src/app/api' })).toHaveAttribute('href', `${LINKS.github}/tree/main/src/app/api`);
});

test('nothing scrolls sideways, from 320 to 1920', async ({ page }) => {
  await page.goto('/proof');
  for (const width of [320, 390, 768, 1024, 1440, 1920]) {
    await page.setViewportSize({ width, height: 800 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `${width}px`).toBeLessThanOrEqual(0);
  }
});
