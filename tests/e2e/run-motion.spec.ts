import { expect, test, type Page } from '@playwright/test';

/** What moves in the run experience, and what has to stay true while it does. */
type Sim = { slow?: boolean };
const cached = (page: Page) => page.addInitScript(() => localStorage.setItem('localpad-simulated-cache', 'Qwen3-0.6B-q4f32_1-MLC'));
const sim = (page: Page, value: Sim) => page.addInitScript((v) => { (globalThis as unknown as { __localpadSim: Sim }).__localpadSim = v; }, value);

test('the examples show their artwork everywhere, at 36px in a chat on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await cached(page);
  const src = '/brand/agents/Mono-Tide.svg';
  await page.goto('/discover');
  await expect(page.locator('.index-rosette img')).toHaveCount(4);
  await expect(page.locator('.index-rosette svg')).toHaveCount(0);
  await page.getByRole('button', { name: 'Search LocalPad' }).click();
  await expect(page.getByRole('option', { name: /Tide/ }).locator('img')).toHaveAttribute('src', src);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Run Tide locally' }).click();
  const sheet = page.getByRole('dialog', { name: 'Tide' });
  await expect(sheet.locator('.run-rosette img')).toHaveAttribute('src', src);
  await sheet.getByRole('button', { name: 'Start on this device' }).click();
  await sheet.getByRole('button', { name: 'What is a mint address?' }).click();
  const answer = sheet.locator('.answer');
  await expect(answer).toHaveAttribute('data-status', 'done');
  const picture = answer.locator('.answer-mark img');
  await expect(picture).toHaveAttribute('src', src);
  expect(await picture.evaluate((el) => [(el as HTMLElement).offsetWidth, (el as HTMLElement).offsetHeight])).toEqual([36, 36]);
  await page.goto('/examples/tide');
  await expect(page.locator('.agent-mark img')).toHaveAttribute('src', src);

  // A copy of Lyra shows Lyra's. A blank draft has a mark of its own.
  await page.goto('/create');
  await page.getByRole('button', { name: /Open Lyra as an example/ }).click();
  await expect(page.locator('.panel-head img')).toHaveAttribute('src', '/brand/agents/Mono-Lyra.svg');
});

test('a question typed on the first screen is asked once, after consent, and stays out of the address', async ({ page }) => {
  await page.goto('/');
  const field = page.getByLabel('Ask Lyra yourself');
  await field.fill('Who can mint more tokens?');
  await field.press('Enter');
  const sheet = page.getByRole('dialog', { name: 'Lyra' });
  await expect(sheet.getByText('Lyra answers this once the model is ready.')).toBeVisible();
  await expect(page).toHaveURL(/\/\?run=lyra$/);
  await expect(sheet.locator('.answer')).toHaveCount(0);
  await sheet.getByRole('button', { name: 'Download & run' }).click();
  await expect(sheet.locator('.said')).toHaveText('Who can mint more tokens?');
  await expect(sheet.locator('.answer')).toHaveAttribute('data-status', 'done');

  // Closing drops nothing into the next run.
  await page.keyboard.press('Escape');
  await expect(sheet).toHaveCount(0);
  await expect(page.locator('[data-away]')).toHaveCount(0);
  await page.getByRole('button', { name: 'Run locally' }).click();
  await expect(sheet.locator('.said')).toHaveCount(1);
});

test('closing before consent forgets the question', async ({ page }) => {
  await cached(page);
  await page.goto('/discover');
  await page.getByRole('link', { name: 'Lyra' }).focus();
  await page.getByRole('button', { name: 'Start with “Who can read this chat?”' }).click();
  await expect(page.getByText('Lyra answers this once the model is ready.')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByRole('button', { name: 'Run Lyra locally' }).click();
  await page.getByRole('button', { name: 'Start on this device' }).click();
  await expect(page.getByLabel('Ask Lyra a question')).toBeFocused();
  await page.waitForTimeout(1000);
  await expect(page.locator('.said')).toHaveCount(0);
});

test('the braid never runs ahead of the bytes', async ({ page }) => {
  await sim(page, { slow: true });
  await page.goto('/examples/lyra');
  await page.getByRole('button', { name: 'Download & run' }).click();
  const bar = page.getByRole('progressbar', { name: 'Model download' });
  await expect(bar).toHaveAttribute('data-unknown', 'false');
  for (let i = 0; i < 6; i++) {
    const [now, drawn] = await bar.evaluate((el) => [Number(el.getAttribute('aria-valuenow')), Number(el.querySelectorAll('stop')[1]!.getAttribute('offset')) * 100]);
    expect(drawn).toBeLessThanOrEqual(now! + 1);
    await page.waitForTimeout(250);
  }
});

test('an answer is written into space that is already there', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await cached(page);
  await page.goto('/examples/lyra');
  await page.getByRole('button', { name: 'Start on this device' }).click();
  await page.getByRole('button', { name: 'How much does the dev hold?' }).click();
  const log = page.getByRole('log');
  await expect(page.locator('.answer')).toHaveAttribute('data-status', 'done');
  expect(await log.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(1);

  await page.getByLabel('Ask Lyra a question').fill('How much does the dev hold again?');
  await page.keyboard.press('Enter');
  await expect(page.locator('.answer').last()).toHaveAttribute('data-status', 'done');
  const [said, top] = await log.evaluate((el) => [[...el.querySelectorAll('.said')].at(-1)!.getBoundingClientRect().top, el.getBoundingClientRect().top + parseFloat(getComputedStyle(el).paddingTop)]);
  expect(Math.abs(said! - top!)).toBeLessThan(4);
});

test('with reduced motion nothing travels, and everything still arrives', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await cached(page);
  await page.goto('/discover');
  await page.evaluate(() => {
    new MutationObserver((all) => {
      for (const m of all) for (const n of m.addedNodes) if (n instanceof Element && /flight-/.test(n.getAttribute('class') ?? '')) document.body.dataset.flew = '';
    }).observe(document.body, { childList: true });
  });
  await page.getByRole('button', { name: 'Run Lyra locally' }).click();
  await page.getByRole('button', { name: 'Start on this device' }).click();
  await page.getByRole('button', { name: 'How much does the dev hold?' }).click();
  const answer = page.locator('.answer');
  await expect(answer.getByRole('button', { name: 'Dev wallet' })).toBeVisible();
  await expect(answer.locator('blockquote')).toHaveCSS('opacity', '1');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.locator('body')).not.toHaveAttribute('data-flew');
  await expect(page.locator('[data-away]')).toHaveCount(0);
});
