import { expect, test } from '@playwright/test';

const waiting = '[data-reveal="wait"]';

test('blocks wait below the screen, rise when reached, and a jump to the end leaves no gap', async ({ page }) => {
  await page.goto('/');
  const title = page.getByRole('heading', { name: 'Yours is next.' });
  const closing = page.locator('.closing');
  await expect(closing).toHaveAttribute('data-reveal', 'wait');
  await expect(closing).toHaveCSS('opacity', '0');
  await page.evaluate(() => scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' }));
  await expect(page.locator(waiting)).toHaveCount(0);
  await expect(page.locator('[data-reveal]')).toHaveCount(0); // finished, and nothing is left on the page
  await expect(closing).toHaveCSS('opacity', '1');
  await expect(title).toBeVisible();
});

test('the keyboard reaches a block that has not been scrolled to', async ({ page }) => {
  await page.goto('/');
  const link = page.locator('.closing').getByRole('link', { name: 'Create an agent' });
  await expect(page.locator('.closing')).toHaveAttribute('data-reveal', 'wait');
  await link.focus();
  await expect(page.locator('.closing')).toHaveCSS('opacity', '1');
  await expect(link).toBeInViewport();
});

test('moving to another page starts again there', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('navigation').first().getByRole('link', { name: 'Technology' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'The whole AI is in your tab' })).toBeVisible();
  await expect(page.locator('.tech-local > [data-reveal="wait"]').first()).toBeAttached();
});

test('with reduced motion, and without script, nothing is hidden', async ({ page, browser }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await expect(page.locator('.threads')).toHaveAttribute('data-ready', 'true');
  await expect(page.locator('[data-reveal]')).toHaveCount(0);
  const context = await browser.newContext({ javaScriptEnabled: false });
  const plain = await context.newPage();
  await plain.goto('/');
  await expect(plain.locator('.closing')).toHaveCSS('opacity', '1');
  await context.close();
});
