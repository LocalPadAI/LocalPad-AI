import { expect, test, type Page } from '@playwright/test';

const SECRET = 'zebra quartz 7319 stays here';
const monitor = (page: Page) => page.getByRole('region', { name: 'Type something private.' });
const field = (page: Page) => page.getByRole('textbox', { name: 'Something private' });

/** A development server reloads files when someone edits them, and the monitor rightly counts them. Tests turn that off once the page is up. */
test.beforeEach(async ({ page }) => {
  let ready = false;
  await page.routeWebSocket(/_next/, (socket) => {
    socket.connectToServer().onMessage((message) => { if (!ready) socket.send(message); });
  });
  await page.goto('/');
  // The list shows once the page is running. Some parts are then fetched early, so wait until that is over too.
  await expect(monitor(page).getByRole('listitem').first()).toBeVisible({ timeout: 20_000 });
  let last = Date.now();
  page.on('request', () => { last = Date.now(); });
  await field(page).scrollIntoViewIfNeeded();
  await expect.poll(() => Date.now() - last, { timeout: 20_000 }).toBeGreaterThan(2500);
  ready = true;
});

test('typing sends nothing, and one real request moves the number', async ({ page }) => {
  const sent: string[] = [];
  page.on('request', (r) => sent.push(`${r.url()} ${r.postData() ?? ''}`));
  await field(page).pressSequentially(SECRET, { delay: 15 });
  const status = monitor(page).getByRole('status');
  await expect(status).toHaveText('0 requests since you started typing');
  await expect(monitor(page).getByText(`${SECRET.length} characters in this tab`)).toBeVisible();
  expect(sent).toEqual([]);

  await monitor(page).getByRole('button', { name: 'Send one request' }).click();
  await expect(status).toHaveText('1 request since you started typing');
  await expect(monitor(page).getByRole('listitem').first()).toContainText('/api/config');
  expect(sent).toHaveLength(1);
  expect(sent[0]).not.toContain('zebra');

  // The text is in the field and nowhere else.
  const kept = await page.evaluate(() => document.body.innerHTML + JSON.stringify({ ...localStorage, ...sessionStorage }) + location.href);
  expect(kept).not.toContain('zebra');
  await monitor(page).getByRole('button', { name: 'Clear' }).click();
  await expect(field(page)).toHaveValue('');
  await expect(field(page)).toBeFocused();
  await expect(status).toHaveText('');
});

test('the button works before anything is typed', async ({ page }) => {
  await monitor(page).getByRole('button', { name: 'Send one request' }).click();
  await expect(monitor(page).getByRole('status')).toHaveText('1 request since you pressed the button');
  await field(page).fill('a');
  await expect(monitor(page).getByRole('status')).toHaveText('0 requests since you started typing');
});

test('the three Studio pictures load and take turns in front', async ({ page }) => {
  const studio = page.getByRole('region', { name: 'Build one in three steps' });
  await studio.scrollIntoViewIfNeeded();
  for (const [step, sentence] of [['Agent', 'Write its instructions and notes'], ['Review', 'Read everything that becomes public.'], ['Token', 'Name a new token']] as const) {
    const button = studio.getByRole('button', { name: step });
    await button.focus();
    await page.keyboard.press('Enter');
    await expect(button).toHaveAttribute('aria-expanded', 'true');
    await expect(studio.locator('[aria-expanded=true]')).toHaveCount(1);
    await expect(studio.getByText(sentence)).toBeVisible();
    const image = studio.getByRole('img', { name: `The ${step} step` });
    await expect(image).toHaveCount(1);
    await expect.poll(() => image.evaluate((i: HTMLImageElement) => i.naturalWidth)).toBeGreaterThan(0);
  }
  await expect(studio.getByRole('link', { name: 'Create an agent' })).toHaveAttribute('href', '/create');
});
