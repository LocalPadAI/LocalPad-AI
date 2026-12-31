import { expect, test, type Page } from '@playwright/test';

const pad = (page: Page) => page.getByRole('region', { name: 'Change the note, change the answer.' });
const answer = (page: Page) => pad(page).getByRole('group', { name: 'Lyra' });
const field = (page: Page) => pad(page).getByLabel('Office hours');

async function open(page: Page) {
  await page.goto('/');
  await expect(answer(page)).toContainText('Writing feedback takes place on Thursdays at 17:00 UTC.');
  // The controls work once React has the page, which is when the threads are drawn.
  await expect.poll(() => pad(page).locator('canvas').last().evaluate((c: HTMLCanvasElement) => c.width), { timeout: 20_000 }).toBeGreaterThan(300);
  await pad(page).locator('.np-surface').scrollIntoViewIfNeeded();
}

test.describe('note pad', () => {
  test('the day and the time change the note and the answer, and Reset brings them back', async ({ page }) => {
    await open(page);
    await pad(page).getByRole('radio', { name: 'Friday' }).check({ force: true });
    await expect(field(page)).toHaveValue(/on Fridays at 17:00 UTC/);
    await expect(answer(page).locator('mark')).toHaveText(/^\s*Fridays\s+at\s+17:00\s+UTC\.\s*$/);
    await pad(page).getByRole('slider').fill('570');
    await expect(answer(page).locator('mark .np-new')).toHaveText(['Fridays', 'at', '09:30', 'UTC.']);
    await pad(page).getByRole('button', { name: 'Reset note' }).click();
    await expect(field(page)).toHaveValue(/Thursdays at 17:00 UTC/);
    await expect(answer(page).locator('mark .np-new')).toHaveText(['Thursdays', 'at', '17:00', 'UTC.']);
  });

  test('typing over the note changes the answer, and a missing day is written back in', async ({ page }) => {
    await open(page);
    await field(page).fill('We meet in the harbour cafe.');
    await pad(page).getByRole('textbox', { name: 'Ask your own question' }).fill('Which cafe?');
    await page.keyboard.press('Enter');
    await expect(answer(page)).toContainText('We meet in the harbour cafe.');
    await pad(page).getByRole('radio', { name: 'Sunday' }).check({ force: true });
    await expect(field(page)).toHaveValue('We meet in the harbour cafe. Office hours are on Sundays.');
  });

  test('a question the notes do not cover says so until the note covers it', async ({ page }) => {
    await open(page);
    await pad(page).getByRole('button', { name: 'Is there a fee?' }).click();
    await expect(answer(page)).toContainText('Lyra’s notes don’t cover that.');
    await pad(page).getByRole('button', { name: /^Add/ }).click();
    await expect(answer(page).locator('.np-new')).toHaveText(['There', 'is', 'no', 'fee', 'to', 'join.']);
    await expect(answer(page)).toContainText('From Office hours, word for word');
  });

  test('Run Lyra opens the run sheet', async ({ page }) => {
    await open(page);
    await pad(page).getByRole('button', { name: 'Run Lyra' }).click();
    await expect(page.getByRole('dialog')).toContainText('Lyra');
  });

  test('on a phone the controls and the answer are on screen together', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 700 });
    await open(page);
    await pad(page).locator('.np-days').evaluate((el) => window.scrollBy(0, el.getBoundingClientRect().top - 24));
    await pad(page).getByRole('radio', { name: 'Tuesday' }).check({ force: true });
    await expect(answer(page).locator('mark .np-new').first()).toHaveText('Tuesdays');
    await expect(answer(page).locator('.np-words')).toBeInViewport({ ratio: 1 });
  });
});
