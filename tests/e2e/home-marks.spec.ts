import { expect, test, type Page } from '@playwright/test';

const WRAPPED_SOL = 'So11111111111111111111111111111111111111112';
const section = (page: Page) => page.getByRole('region', { name: 'Every token gets its own mark' });
const mark = (page: Page) => section(page).locator('.mark-stage');
const address = (page: Page) => section(page).getByLabel('Draw the mark for any mint');
const pixels = async (page: Page) => (await mark(page).screenshot()).toString('base64');

test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await section(page).scrollIntoViewIfNeeded();
});

test('choosing an agent by pointer, focus or click changes the mark and what Run opens', async ({ page }) => {
  await expect(mark(page)).toHaveAttribute('data-seed', 'lyra');
  await expect(mark(page).locator('img')).toHaveCount(4);
  await expect(mark(page).locator('svg')).toHaveCount(0);
  const lyra = await pixels(page);
  await section(page).getByRole('button', { name: 'Tide', exact: true }).hover();
  await expect(mark(page)).toHaveAttribute('data-seed', 'tide');
  await expect.poll(() => pixels(page)).not.toBe(lyra);
  await section(page).getByRole('button', { name: 'Echo', exact: true }).focus();
  await expect(mark(page)).toHaveAttribute('data-seed', 'echo');
  await page.keyboard.press('Tab');
  await expect(section(page).getByRole('button', { name: 'Run Echo' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog').getByRole('heading', { name: 'Echo', exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(section(page).getByRole('button', { name: 'Run Echo' })).toBeFocused();
});

test('typing draws a mark at once, and only a complete address can be looked up', async ({ page }) => {
  const artwork = mark(page).locator('.mark-wheel');
  await expect(artwork).toHaveCSS('opacity', '1');
  await address(page).fill('So1111');
  await expect(mark(page)).toHaveAttribute('data-seed', 'So1111');
  await expect(artwork).toHaveCSS('opacity', '0');
  await expect(mark(page).locator('svg ellipse').first()).toBeVisible();
  await expect(section(page).getByRole('status')).toContainText('Not a complete address yet');
  await expect(section(page).getByRole('link')).toHaveCount(0);
  await address(page).fill('So0l');
  await expect(section(page).getByRole('status')).toContainText('never use 0, O, I or l');

  await section(page).getByRole('button', { name: 'Clear the address' }).click();
  await expect(mark(page)).toHaveAttribute('data-seed', 'lyra');
  await expect(artwork).toHaveCSS('opacity', '1');
  await section(page).getByRole('button', { name: 'Draw wrapped SOL' }).click();
  await expect(address(page)).toHaveValue(WRAPPED_SOL);
  await expect(section(page).getByRole('status')).toContainText('wrapped SOL mint');
  await expect(section(page).getByRole('link', { name: 'Look it up' })).toHaveAttribute('href', `/discover?q=${WRAPPED_SOL}`);
  await expect(section(page).getByRole('link', { name: 'Start a draft for it' })).toHaveAttribute('href', `/create?mint=${WRAPPED_SOL}`);

  await section(page).getByRole('button', { name: 'Change the last character' }).click();
  await expect(mark(page)).toHaveAttribute('data-seed', `${WRAPPED_SOL.slice(0, -1)}3`);
  await expect(address(page)).toHaveValue(WRAPPED_SOL);
});
