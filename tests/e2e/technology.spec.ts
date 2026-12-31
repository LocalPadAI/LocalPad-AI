import { expect, test, type Page } from '@playwright/test';

/** Playwright cannot load stack.ts, which reads a JSON file, so the names and hosts are written out. */
const PROJECTS: [name: string, host: string][] = [
  ['Qwen3 0.6B', 'huggingface.co'], ['WebLLM', 'github.com'], ['WebGPU', 'w3.org'], ['WebAssembly', 'webassembly.org'], ['Hugging Face', 'huggingface.co'], ['Next.js', 'nextjs.org'],
];

const hood = (page: Page) => page.getByRole('region', { name: 'The way of a question' });
const ring = (page: Page) => hood(page).getByRole('slider', { name: 'Where the question is' });

async function open(page: Page) {
  await page.goto('/technology');
  await hood(page).scrollIntoViewIfNeeded();
  await expect(hood(page).locator('.hood-figure')).toHaveAttribute('data-drawn', 'true');
}

for (const width of [1440, 390]) {
  test(`Built with stands right under the hero at ${width}, names only what runs, and links on`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.goto('/');
    const built = page.getByRole('region', { name: 'Built with parts you can inspect' });
    // On a phone the short introduction stands between the two. Wider, it is part of the hero.
    expect(await built.evaluate((e) => { let above = e.previousElementSibling; while (above && getComputedStyle(above).display === 'none') above = above.previousElementSibling; return above?.className; })).toBe(width > 800 ? 'hero' : 'hero-more');
    for (const [name, host] of PROJECTS) {
      await expect(built.getByRole('link', { name, exact: true })).toHaveAttribute('href', new RegExp(`^https://(www\\.)?${host.replace('.', '\\.')}`));
    }
    await expect(built.getByRole('listitem')).toHaveCount(PROJECTS.length);
    await expect(built).not.toContainText(/Solana|Pump|PostgreSQL|partner|powered by/i);
    await expect(built.getByText('LocalPad is independent and not endorsed by them.')).toBeVisible();
    await built.getByRole('link', { name: 'See how they fit together' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'The whole AI is in your tab' })).toBeVisible();
  });
}

test('the technology page gives the real figures and never scrolls sideways', async ({ page }) => {
  for (const width of [320, 390, 768, 1024, 1440, 1920]) {
    await page.setViewportSize({ width, height: 844 });
    await page.goto('/technology');
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `at ${width}`).toBeLessThanOrEqual(0);
  }
  await expect(page.getByRole('row', { name: /^Layers 28 28/ })).toBeVisible();
  await expect(page.getByRole('row', { name: /^Tokens it knows 151,936 151,936/ })).toBeVisible();
  await expect(page.getByRole('row', { name: /^Learned numbers 596 million 1\.72 billion/ })).toBeVisible();
  for (const href of ['/proof', '/how-it-works', '/privacy', '/device']) await expect(page.getByRole('main').locator(`a[href="${href}"]`).first()).toBeVisible();
});

test('the same question runs for real once a model is loaded, and says when nothing was measured', async ({ page }) => {
  await page.goto('/technology');
  const run = page.getByRole('region', { name: 'Now on your chip' });
  await expect(run.getByText('No model is loaded in this tab.')).toBeVisible();
  await run.getByRole('button', { name: 'Run Lyra' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Download & run' }).click();
  await expect(page.getByRole('textbox', { name: 'Ask Lyra a question' })).toBeVisible();
  await page.keyboard.press('Escape');
  await run.getByRole('button', { name: 'Ask “Who can read this chat?”' }).click();
  await expect(run.getByText(/Only you can read this chat/)).toBeVisible();
  await expect(run.getByText('Simulated engine. It repeats the notes, and no model runs.')).toBeVisible();
  await expect(run).not.toContainText('tokens/s');
});

test.describe('the way of a question', () => {
  test('every project is named and links to its home, and the whole prompt can be read', async ({ page }) => {
    await open(page);
    for (const [name, host] of PROJECTS) {
      const link = hood(page).getByRole('link', { name: `${name}, at ${host}`, exact: true });
      await expect(link).toHaveAttribute('href', new RegExp(`^https://(www\\.)?${host.replace('.', '\\.')}`));
    }
    await hood(page).getByText('Read the whole prompt').click();
    await expect(hood(page).locator('details')).toContainText('Only you can read this chat, because it stays on your device.');
  });

  test('arrow keys take the question through the device and back', async ({ page }) => {
    await open(page);
    await ring(page).focus();
    for (const stop of ['Notes', 'Prompt', 'WebLLM', 'WebAssembly', 'WebGPU', 'Qwen3', 'You read']) {
      await page.keyboard.press('ArrowRight');
      await expect(ring(page)).toHaveAttribute('aria-valuetext', stop);
    }
    await expect(hood(page).getByRole('status')).toContainText('never left your device');
    await page.keyboard.press('Home');
    await expect(ring(page)).toHaveAttribute('aria-valuetext', 'You ask');
  });

  test('the ring can be dragged, and settles on the nearest stop', async ({ page }) => {
    await open(page);
    const from = (await ring(page).boundingBox())!;
    const to = (await hood(page).locator('[data-tech="webgpu"] .hood-eye').boundingBox())!;
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(to.x + to.width * 0.6, to.y + to.height * 0.6, { steps: 6 });
    await page.mouse.up();
    await expect(ring(page)).toHaveAttribute('aria-valuetext', 'WebGPU');
    await expect.poll(async () => { const b = (await ring(page).boundingBox())!; return Math.abs(b.x + b.width / 2 - to.x - to.width / 2); }).toBeLessThan(3);
  });

  test('the button follows the question, can be paused, and sends nothing', async ({ page }) => {
    await open(page);
    await page.waitForLoadState('networkidle').catch(() => {});
    const sent: string[] = [];
    page.on('request', (r) => { if (/who can read|this chat/i.test(decodeURIComponent(r.url()) + (r.postData() ?? ''))) sent.push(r.url()); });
    await hood(page).getByRole('button', { name: 'Follow the question' }).click();
    await expect(ring(page)).toHaveAttribute('aria-valuetext', 'WebLLM', { timeout: 20_000 });
    await hood(page).getByRole('button', { name: 'Pause' }).click();
    await page.waitForTimeout(4500);
    await expect(ring(page)).toHaveAttribute('aria-valuetext', 'WebLLM');
    expect(sent).toEqual([]);
  });

  test('with reduced motion the ring is at the next stop at once', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await open(page);
    await ring(page).focus();
    await page.keyboard.press('ArrowRight');
    await expect(ring(page)).toHaveAttribute('aria-valuetext', 'Notes', { timeout: 500 });
  });
});
