import { expect, test, type Page } from '@playwright/test';

/** What moves in the run experience, and what has to stay true while it does. */
type Sim = { slow?: boolean };
const cached = (page: Page) => page.addInitScript(() => localStorage.setItem('localpad-simulated-cache', 'Qwen3-0.6B-q4f32_1-MLC'));
const sim = (page: Page, value: Sim) => page.addInitScript((v) => { (globalThis as unknown as { __localpadSim: Sim }).__localpadSim = v; }, value);

test('arrow keys and a swipe change the agent in the strip', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Next agent' }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('button', { name: 'Try Tide' })).toBeVisible();
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowLeft');
  await expect(page.getByRole('button', { name: 'Try Folio' })).toBeVisible();

  const strip = (await page.locator('.strip-agent').boundingBox())!;
  const y = strip.y + strip.height / 2;
  await page.mouse.move(strip.x + 180, y);
  await page.mouse.down();
  await page.mouse.move(strip.x + 90, y, { steps: 6 });
  await page.mouse.up();
  await expect(page.locator('.hero-actions button')).toHaveText('Try Lyra'); // names the agent that is shown instead, if it fails
  await expect(page.getByRole('region', { name: 'Example agents' }).getByRole('status')).toHaveText('Lyra. Answers what buyers ask.');
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 664 }, hasTouch: true, isMobile: true });

  test('a swipe changes the mark in the knot without running it, and a tap runs it', async ({ page }) => {
    await page.goto('/');
    const mark = page.locator('.strip-rosette');
    await expect(page.locator('.threads')).toHaveAttribute('data-ready', 'true');
    // The threads meet behind the mark, wherever the layout has put it.
    const knot = await page.locator('.threads').evaluate((el) => (parseFloat(getComputedStyle(el).getPropertyValue('--held')) / 100) * el.clientHeight);
    const box = (await mark.boundingBox())!;
    const y = box.y + box.height / 2;
    expect(Math.abs(knot - y)).toBeLessThan(3);
    await expect(page.getByRole('link', { name: 'Explore agents' })).toBeInViewport({ ratio: 1 });

    const touch = await page.context().newCDPSession(page);
    const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', x?: number) => touch.send('Input.dispatchTouchEvent', { type, touchPoints: x === undefined ? [] : [{ x, y }] });
    await send('touchStart', 250);
    for (let x = 230; x >= 130; x -= 20) await send('touchMove', x);
    await send('touchEnd');
    await expect(page.getByRole('region', { name: 'Example agents' }).getByRole('status')).toHaveText('Tide. Explains token mechanics.');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    // A phone ignores a tap in the moment after a swipe, so wait until the mark has come to rest.
    await expect.poll(() => page.locator('.strip-coin').nth(1).evaluate((el) => Math.abs(parseFloat((el as HTMLElement).style.getPropertyValue('--o'))))).toBeLessThan(0.001);
    await page.touchscreen.tap(195, y);
    await expect(page.getByRole('dialog').getByRole('heading', { name: 'Tide', exact: true })).toBeVisible();
  });
});

test('a question in the strip is asked once, after consent', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await page.getByRole('button', { name: 'Next agent' }).click();
  await page.getByRole('button', { name: 'Start with “What is a mint address?”' }).click();
  const sheet = page.getByRole('dialog', { name: 'Tide' });
  await expect(sheet.getByText('Tide answers this once the model is ready.')).toBeVisible();
  await expect(sheet.locator('.answer')).toHaveCount(0);
  await sheet.getByRole('button', { name: 'Download & run' }).click();
  await expect(sheet.locator('.said')).toHaveText('What is a mint address?');
  await expect(sheet.locator('.answer')).toHaveAttribute('data-status', 'done');

  // Closing drops nothing into the next run.
  await page.keyboard.press('Escape');
  await expect(sheet).toHaveCount(0);
  await expect(page.locator('[data-away]')).toHaveCount(0);
  await page.getByRole('button', { name: 'Run locally' }).first().click();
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
  await page.getByRole('button', { name: 'Start with cached model' }).click();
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
  await page.getByRole('button', { name: 'Start with cached model' }).click();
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
  await page.getByRole('button', { name: 'Start with cached model' }).click();
  await page.getByRole('button', { name: 'How much does the dev hold?' }).click();
  const answer = page.locator('.answer');
  await expect(answer.getByRole('button', { name: 'Dev wallet' })).toBeVisible();
  await expect(answer.locator('blockquote')).toHaveCSS('opacity', '1');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.locator('body')).not.toHaveAttribute('data-flew');
  await expect(page.locator('[data-away]')).toHaveCount(0);
});
