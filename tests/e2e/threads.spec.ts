import { expect, test, type Page } from '@playwright/test';

/** There is no graphics card here, and the page refuses to draw live in software. This lets it, with more time, because a slow machine needs it. */
const allowSoftwareGL = (page: Page) => { test.slow(); return page.addInitScript(letSoftwareDraw); };
const letSoftwareDraw = () => {
  localStorage.setItem('localpad-gl', 'always');
  const original = HTMLCanvasElement.prototype.getContext as (type: string, options?: Record<string, unknown>) => unknown;
  HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, options?: Record<string, unknown>) {
    return original.call(this, type, options && { ...options, failIfMajorPerformanceCaveat: false });
  } as typeof HTMLCanvasElement.prototype.getContext;
};

test.use({ viewport: { width: 700, height: 660 } });

test('the threads run live, rest offscreen and survive a lost context', async ({ page }) => {
  await allowSoftwareGL(page);
  await page.goto('/');
  const threads = page.locator('.threads');
  await expect(threads).toHaveAttribute('data-renderer', 'gl');
  await expect(threads).toHaveAttribute('data-ready', 'true', { timeout: 20_000 });
  await expect(threads.locator('canvas')).toHaveCount(1);
  await page.evaluate(() => scrollTo({ top: innerHeight * 2.5, behavior: 'instant' }));
  await expect(threads).toHaveAttribute('data-offscreen', 'true');
  await page.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }));
  await expect(threads).toHaveAttribute('data-offscreen', 'false');
  await threads.locator('canvas').evaluate((c: HTMLCanvasElement) => c.getContext('webgl2')!.getExtension('WEBGL_lose_context')!.loseContext());
  await expect(threads).toHaveAttribute('data-renderer', '2d');
  await expect(threads.locator('canvas')).toHaveCount(2);
});

test('without WebGL the same threads are drawn once', async ({ page }) => {
  await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext as (type: string, options?: unknown) => unknown;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, options?: unknown) {
      return type === 'webgl2' ? null : original.call(this, type, options);
    } as typeof HTMLCanvasElement.prototype.getContext;
  });
  await page.goto('/');
  await expect(page.locator('.threads')).toHaveAttribute('data-renderer', '2d');
  await expect(page.locator('.threads')).toHaveAttribute('data-ready', 'true');
});

test('reduced motion gets the still threads, and following the setting needs no reload', async ({ page }) => {
  await allowSoftwareGL(page);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await expect(page.locator('.threads')).toHaveAttribute('data-renderer', '2d');
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await expect(page.locator('.threads')).toHaveAttribute('data-renderer', 'gl');
});

test('the closing knot can be held and let go, and its actions work', async ({ page }) => {
  await allowSoftwareGL(page);
  await page.goto('/');
  const closing = page.locator('.closing');
  await closing.scrollIntoViewIfNeeded();
  await expect(closing.locator('.closing-threads')).toHaveAttribute('data-renderer', 'gl');
  await expect(closing.getByRole('heading', { level: 2 })).toHaveText(/Your token could\s*answer back\./);
  await expect(closing.getByRole('link', { name: 'Browse agents' })).toHaveAttribute('href', '/discover');

  const grip = closing.locator('.knot-grip');
  await grip.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
  const box = (await grip.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await expect(grip).toHaveAttribute('data-held', 'true');
  await page.mouse.move(box.x + 120, box.y - 60, { steps: 4 });
  await page.mouse.up();
  await expect(grip).not.toHaveAttribute('data-held', /.*/);

  await closing.getByRole('link', { name: 'Create an agent' }).click();
  await expect(page).toHaveURL(/\/create$/);
});

test('software graphics get the still threads, so the page stays quick', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.threads')).toHaveAttribute('data-renderer', '2d');
  await expect(page.locator('.threads')).toHaveAttribute('data-ready', 'true');
});
