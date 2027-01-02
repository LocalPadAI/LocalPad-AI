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

test.use({ viewport: { width: 1000, height: 560 } });

test('a phone gets no threads behind its text', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await expect(page.locator('.threads')).toBeHidden();
});

test('the threads run live, rest offscreen and survive a lost context', async ({ page }) => {
  await allowSoftwareGL(page);
  await page.goto('/');
  const threads = page.locator('.threads');
  await expect(threads).toHaveAttribute('data-renderer', 'gl');
  await expect(threads).toHaveAttribute('data-ready', 'true', { timeout: 20_000 });
  await expect(threads.locator('canvas')).toHaveCount(1);
  await page.evaluate(() => scrollTo({ top: innerHeight * 3, behavior: 'instant' }));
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

test('the closing row opens the agents and the Studio', async ({ page }) => {
  await page.goto('/');
  const closing = page.locator('.closing');
  await expect(closing.getByRole('heading', { level: 2 })).toHaveText('Yours is next.');
  await expect(closing.getByRole('link', { name: 'Lyra' })).toHaveAttribute('href', '/examples/lyra');
  await expect(closing.getByRole('link', { name: 'Yours' })).toHaveAttribute('href', '/create');
  await expect(closing.getByRole('link', { name: 'Browse agents' })).toHaveAttribute('href', '/discover');
  await closing.getByRole('link', { name: 'Create an agent' }).click();
  await expect(page).toHaveURL(/\/create$/);
});

test('a button still works when it is pressed while its block rises', async ({ page }) => {
  await page.goto('/');
  const closing = page.locator('.closing');
  await expect(closing).toHaveAttribute('data-reveal', 'wait');
  const button = closing.getByRole('link', { name: 'Create an agent' });
  await button.evaluate((e) => e.scrollIntoView({ block: 'center', behavior: 'instant' }));
  await expect(closing).toHaveAttribute('data-reveal', 'in');
  const box = (await button.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + 4);
  await page.mouse.down();
  await page.waitForTimeout(400);
  await page.mouse.up();
  await expect(page).toHaveURL(/\/create$/);
});

test('software graphics get the still threads, so the page stays quick', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.threads')).toHaveAttribute('data-renderer', '2d');
  await expect(page.locator('.threads')).toHaveAttribute('data-ready', 'true');
});
