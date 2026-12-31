import { expect, type Page } from '@playwright/test';

/** A real answer can take many minutes where no hardware helps. */
const ANSWER = 25 * 60_000;

export const step = (text: string) => console.log(`${new Date().toISOString().slice(11, 19)} ${text}`);

export async function ask(page: Page, name: string, question: string) {
  await page.getByLabel(`Ask ${name} a question`).fill(question);
  const started = Date.now();
  await page.keyboard.press('Enter');
  const answer = page.locator('.answer').last();
  await expect(page.locator('.said').last()).toContainText(question);
  await expect(answer).toHaveAttribute('data-status', /streaming|done|missing|error|stopped/, { timeout: ANSWER });
  const firstText = Date.now() - started;
  await expect(answer).toHaveAttribute('data-status', /done|missing|error|stopped/, { timeout: ANSWER });
  const status = await answer.getAttribute('data-status');
  if (status === 'error' || status === 'stopped') throw new Error(`${question} ended as ${status}: ${await answer.textContent()}`);
  // A missing-note reply has no model text, so there is nothing to wait for.
  const text = status === 'missing' ? '' : ((await answer.locator('.answer-text').textContent({ timeout: 5_000 })) ?? '');
  step(`${name}: ${text || status} (${Math.round((Date.now() - started) / 1000)} s)`);
  return { question, status, text, firstTextMs: firstText, totalMs: Date.now() - started, answer };
}
