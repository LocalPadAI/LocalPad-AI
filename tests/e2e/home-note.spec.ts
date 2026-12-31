import { expect, test, type Page } from '@playwright/test';

const pad = (page: Page) => page.getByRole('region', { name: 'Change the note, change the answer.' });
const answer = (page: Page) => pad(page).getByRole('group', { name: 'Lyra' });
const field = (page: Page) => pad(page).getByLabel('Dev wallet');

async function open(page: Page) {
  await page.goto('/');
  await expect(answer(page)).toContainText('The dev holds 5% of the supply, locked for 12 months.');
  // The controls work once React has the page, which is when the threads are drawn.
  await expect.poll(() => pad(page).locator('canvas').last().evaluate((c: HTMLCanvasElement) => c.width), { timeout: 20_000 }).toBeGreaterThan(300);
  await pad(page).locator('.np-surface').scrollIntoViewIfNeeded();
}

test.describe('note pad', () => {
  test('the share and the lock change the note and the answer, and Reset brings them back', async ({ page }) => {
    await open(page);
    await pad(page).getByRole('slider').fill('20');
    await expect(field(page)).toHaveValue(/holds 20% of the supply/);
    await expect(answer(page).locator('mark')).toHaveText(/holds\s+20%\s+of\s+the\s+supply,/);
    await pad(page).getByRole('radio', { name: 'No lock' }).check({ force: true });
    await expect(field(page)).toHaveValue(/20% of the supply, not locked\./);
    await expect(answer(page)).toContainText(/not\s*locked/);
    await pad(page).getByRole('radio', { name: '24 months' }).check({ force: true });
    await expect(answer(page)).toContainText(/24\s*months/);
    await pad(page).getByRole('button', { name: 'Reset note' }).click();
    await expect(field(page)).toHaveValue(/5% of the supply, locked for 12 months/);
    await expect(answer(page)).toContainText(/5%/);
  });

  test('typing over the note changes the answer, and missing facts are written back in', async ({ page }) => {
    await open(page);
    await field(page).fill('We meet in the harbour cafe.');
    await pad(page).getByRole('textbox', { name: 'Ask your own question' }).fill('Which cafe?');
    await page.keyboard.press('Enter');
    await expect(answer(page)).toContainText('We meet in the harbour cafe.');
    await pad(page).getByRole('slider').fill('7');
    await pad(page).getByRole('radio', { name: '3 months', exact: true }).check({ force: true });
    await expect(field(page)).toHaveValue('We meet in the harbour cafe. The dev holds 7% of the supply. The dev’s share is locked for 3 months.');
  });

  test('a question the notes do not cover says so until the note covers it', async ({ page }) => {
    await open(page);
    await pad(page).getByRole('button', { name: 'Is there a listing date?' }).click();
    await expect(answer(page)).toContainText('Lyra’s notes don’t cover that.');
    await pad(page).getByRole('button', { name: /^Add/ }).click();
    await expect(answer(page).locator('.np-new')).toHaveText(['There', 'is', 'no', 'listing', 'date.']);
    await expect(answer(page)).toContainText('From Dev wallet, word for word');
  });

  test('Run Lyra opens the run sheet', async ({ page }) => {
    await open(page);
    await pad(page).getByRole('button', { name: 'Run Lyra' }).click();
    await expect(page.getByRole('dialog')).toContainText('Lyra');
  });

  test('on a phone the controls and the answer are on screen together', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 700 });
    await open(page);
    await pad(page).locator('.np-lock').evaluate((el) => window.scrollBy(0, el.getBoundingClientRect().top - 24));
    await pad(page).getByRole('radio', { name: '6 months' }).check({ force: true });
    await expect(answer(page)).toContainText(/for\s*6\s*months/);
    await expect(answer(page).locator('.np-words')).toBeInViewport({ ratio: 1 });
  });
});
