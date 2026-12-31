import { expect, test, type Page } from '@playwright/test';

/** Playwright cannot load stack.ts, which reads a JSON file, so the names and hosts are written out. */
const PROJECTS: [name: string, host: string][] = [
  ['Qwen3 0.6B', 'huggingface.co'], ['WebLLM', 'github.com'], ['WebGPU', 'w3.org'], ['WebAssembly', 'webassembly.org'], ['Hugging Face', 'huggingface.co'],
  ['Solana', 'solana.com'], ['Pump', 'github.com'], ['Next.js', 'nextjs.org'], ['PostgreSQL', 'postgresql.org'],
];

const hood = (page: Page) => page.getByRole('region', { name: /technologies\. .* see your question\./ });
const ring = (page: Page) => hood(page).getByRole('slider', { name: 'Where the question is' });

async function open(page: Page) {
  await page.goto('/');
  await hood(page).scrollIntoViewIfNeeded();
  await expect(hood(page).locator('.hood-figure')).toHaveAttribute('data-drawn', 'true');
}

test.describe('under the hood', () => {
  test('every technology is named and links to its project, and the section links to the proof', async ({ page }) => {
    await open(page);
    for (const [name, host] of PROJECTS) {
      const link = hood(page).getByRole('link', { name: `${name}, at ${host}`, exact: true });
      await expect(link).toHaveAttribute('href', new RegExp(`^https://(www\\.)?${host.replace('.', '\\.')}`));
    }
    await expect(hood(page).getByRole('link', { name: 'See how we checked this' })).toHaveAttribute('href', '/proof');
  });

  test('arrow keys take the question through the device and back', async ({ page }) => {
    await open(page);
    await ring(page).focus();
    for (const stop of ['WebLLM', 'WebAssembly', 'WebGPU', 'Qwen3', 'You read']) {
      await page.keyboard.press('ArrowRight');
      await expect(ring(page)).toHaveAttribute('aria-valuetext', stop);
    }
    await expect(hood(page).getByRole('status')).toContainText('stayed on your device');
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
    page.on('request', (r) => { if (/office|hours/i.test(decodeURIComponent(r.url()) + (r.postData() ?? ''))) sent.push(r.url()); });
    await hood(page).getByRole('button', { name: 'Follow the question' }).click();
    await expect(ring(page)).toHaveAttribute('aria-valuetext', 'WebAssembly', { timeout: 12_000 });
    await hood(page).getByRole('button', { name: 'Pause' }).click();
    await page.waitForTimeout(4500);
    await expect(ring(page)).toHaveAttribute('aria-valuetext', 'WebAssembly');
    expect(sent).toEqual([]);
  });

  test('with reduced motion the ring is at the next stop at once', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await open(page);
    await ring(page).focus();
    await page.keyboard.press('ArrowRight');
    await expect(ring(page)).toHaveAttribute('aria-valuetext', 'WebLLM', { timeout: 500 });
  });
});
