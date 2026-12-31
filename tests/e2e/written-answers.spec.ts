import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

const CACHED = 'Qwen3-0.6B-q4f32_1-MLC';
const OWN = 'Yes. The whole wallet is locked for 12 months.';
const pdf = (name: string) => ({ name, mimeType: 'application/pdf', buffer: readFileSync(`tests/fixtures/pdf/${name}`) });

async function openLyra(page: Page) {
  await page.addInitScript((id) => localStorage.setItem('localpad-simulated-cache', id), CACHED);
  await page.goto('/create');
  await page.getByRole('button', { name: /Open Lyra as an example/ }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Teach Lyra.' })).toBeVisible();
}
const panel = (page: Page) => page.getByRole('region', { name: 'Test chat with Lyra' });
const last = (page: Page) => panel(page).locator('.answer').last();
async function ask(page: Page, question: string) {
  const field = panel(page).getByRole('textbox', { name: 'Ask Lyra a question' });
  await field.fill(question);
  await field.press('Enter');
  await expect(last(page)).toHaveAttribute('data-status', /done|missing/);
}

test('a wrong answer is replaced with the creator’s own words, and asked again', async ({ page }) => {
  await openLyra(page);
  await page.getByRole('button', { name: 'Start with cached model' }).click();
  await ask(page, 'Is the dev wallet locked?');
  await expect(last(page)).not.toContainText('not by the model');
  await last(page).getByRole('button', { name: 'Write this answer yourself' }).click();
  const sheet = page.getByRole('dialog', { name: 'Write this answer yourself' });
  await expect(sheet.getByLabel('Question')).toHaveValue('Is the dev wallet locked?');
  await sheet.getByLabel('Your answer').fill(OWN);
  await sheet.getByRole('button', { name: 'Save and ask again' }).click();
  await expect(sheet).toHaveCount(0);
  await expect(panel(page).locator('.said')).toHaveCount(1);
  await expect(last(page).locator('.answer-text')).toHaveText(OWN);
  await expect(last(page)).toContainText('Written by Lyra’s creator, not by the model');
  await expect(last(page).getByRole('button', { name: 'Again' })).toHaveCount(0);
  await expect(page.locator('[id^="answer-open-"]')).toHaveText('Is the dev wallet locked?');

  // The same question in other clothes gets it too. A different one goes to the model.
  await ask(page, 'hey is the dev wallet currently locked');
  await expect(last(page).locator('.answer-text')).toHaveText(OWN);
  await ask(page, 'Why is the dev wallet locked?');
  await expect(last(page)).not.toContainText('not by the model');

  // Correcting it once more changes that answer and adds no second one.
  await ask(page, 'Is the dev wallet locked?');
  await last(page).getByRole('button', { name: 'Change this answer' }).click();
  await sheet.getByLabel('Your answer').fill('Yes, until next December.');
  await sheet.getByRole('button', { name: 'Save and ask again' }).click();
  await expect(last(page).locator('.answer-text')).toHaveText('Yes, until next December.');
  await expect(page.locator('[id^="answer-open-"]')).toHaveCount(1);

  await page.reload();
  await expect(page.locator('[id^="answer-open-"]')).toHaveCount(1);
  await page.getByRole('button', { name: 'Review draft' }).click();
  await expect(page.getByRole('heading', { name: 'One answer of your own' })).toBeVisible();
  await expect(page.getByText('Yes, until next December.')).toBeVisible();
});

test('two answers for the same question are caught, and a deleted one can come back', async ({ page }) => {
  await openLyra(page);
  for (const question of ['Is the wallet locked?', 'is the wallet locked']) {
    await page.getByRole('button', { name: 'Add answer', exact: true }).click();
    await page.getByLabel('Question', { exact: true }).fill(question);
    await page.getByLabel('Your answer').fill('Yes.');
    await page.getByRole('button', { name: 'Done' }).click();
  }
  await page.getByRole('button', { name: 'Review draft' }).click();
  await page.getByRole('button', { name: /Another answer already covers this question/ }).click();
  await expect(page.getByLabel('Question', { exact: true })).toBeFocused();
  await page.getByRole('button', { name: 'Delete answer', exact: true }).click();
  await expect(page.locator('[id^="answer-open-"]')).toHaveCount(1);
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.locator('[id^="answer-open-"]')).toHaveCount(2);
});

test('a PDF becomes notes that name their page, and a page without text is pointed out', async ({ page }) => {
  await openLyra(page);
  const sent: string[] = [];
  const { host } = new URL(page.url());
  page.on('request', (r) => { if (/harbour|deposit/i.test(`${decodeURIComponent(r.url())}${r.postData() ?? ''}`) || (r.url().startsWith('http') && new URL(r.url()).host !== host)) sent.push(r.url()); });
  const input = page.getByLabel('Add notes from a PDF, text or Markdown file');
  await input.setInputFiles(pdf('scan.pdf'));
  await expect(page.getByText('scan.pdf has no text that can be read. Its pages are probably pictures.')).toBeVisible();
  await input.setInputFiles(pdf('locked.pdf'));
  await expect(page.getByText('locked.pdf is locked with a password.')).toBeVisible();
  await input.setInputFiles({ name: 'broken.pdf', mimeType: 'application/pdf', buffer: Buffer.from('hello') });
  await expect(page.getByText('broken.pdf couldn’t be read. It may be damaged.')).toBeVisible();
  await input.setInputFiles(pdf('handbook.pdf'));
  const review = page.getByRole('dialog', { name: '3 notes from handbook.pdf' });
  await expect(review.getByText('Page 3 has no text that can be read, so it’s left out.')).toBeVisible();
  await review.getByRole('button', { name: 'Add 3 notes' }).click();
  await expect(page.getByRole('button', { name: 'Winter storage, page 4', exact: true })).toBeVisible();
  expect(sent).toEqual([]);
});

test('a visitor’s own PDF answers with its page, and stays on the device', async ({ page }) => {
  await page.addInitScript((id) => localStorage.setItem('localpad-simulated-cache', id), CACHED);
  await page.goto('/examples/lyra');
  await page.getByRole('button', { name: 'Start with cached model' }).click();
  await page.getByRole('button', { name: 'Add a document' }).click();
  const dialog = page.getByRole('dialog', { name: 'Your documents' });
  await dialog.getByLabel('Choose a file').setInputFiles(pdf('handbook.pdf'));
  await expect(dialog.getByText('3 passages')).toBeVisible();
  await expect(dialog.getByRole('status')).toContainText('Page 3 has no text that can be read');
  await page.keyboard.press('Escape');
  const field = page.getByRole('textbox', { name: 'Ask Lyra a question' });
  await field.fill('How much is winter storage for boats?');
  await field.press('Enter');
  await page.locator('.answer').last().getByRole('button', { name: /Winter storage, page 4\s*Yours/ }).click();
  await expect(page.getByRole('dialog', { name: 'Winter storage, page 4' })).toContainText('Storage costs 12 euros a month.');
});
