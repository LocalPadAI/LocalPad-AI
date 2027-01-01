import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';

const CACHED = 'Qwen3-0.6B-q4f32_1-MLC';

async function openLyra(page: Page) {
  await page.addInitScript((id) => localStorage.setItem('localpad-simulated-cache', id), CACHED);
  await page.goto('/create');
  await page.getByRole('button', { name: /Open Lyra as an example/ }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Teach Lyra.' })).toBeVisible();
}
const panel = (page: Page) => page.getByRole('region', { name: 'Test chat with Lyra' });
async function ask(page: Page, question: string) {
  const field = panel(page).getByRole('textbox', { name: 'Ask Lyra a question' });
  await field.fill(question);
  await field.press('Enter');
  await expect(panel(page).locator('.answer').last()).toHaveAttribute('data-status', /done|missing/);
}
const answers = (page: Page) => panel(page).locator('.answer-text');
async function sayEight(page: Page) {
  await page.getByRole('button', { name: 'Options for Dev wallet' }).click();
  await page.getByRole('menuitem', { name: 'Edit' }).click();
  await page.getByLabel('Text', { exact: true }).fill('The dev holds 8% of the supply, locked for 12 months.');
}

test('an edited note changes the answer only after a fresh test', async ({ page }) => {
  await openLyra(page);
  await page.getByRole('button', { name: 'Start on this device' }).click();
  await ask(page, 'How much does the dev hold?');
  await expect(answers(page)).toContainText('5%');

  await sayEight(page);
  await expect(panel(page).getByText('These answers used your notes before the last edit.')).toBeVisible();
  await expect(answers(page)).toContainText('5%');
  // Nothing can be asked of the old notes.
  await expect(panel(page).getByRole('textbox')).toHaveCount(0);
  await expect(panel(page).getByRole('button', { name: 'Again' })).toHaveCount(0);

  await panel(page).locator('.stale').getByRole('button', { name: 'Start fresh test' }).click();
  await expect(panel(page).locator('.said')).toHaveCount(0);
  // The model is still loaded: the composer is back at once, without a download step.
  await ask(page, 'How much does the dev hold?');
  await expect(answers(page)).toContainText('8%');
  await expect(answers(page)).not.toContainText('5%');
  await panel(page).locator('.chip').first().click();
  const sheet = page.getByRole('dialog', { name: 'Dev wallet' });
  await expect(sheet).toContainText('8% of the supply');
  await expect(sheet).toContainText('revision 2');
});

test('undoing an edit brings the old conversation back into use', async ({ page }) => {
  await openLyra(page);
  await page.getByRole('button', { name: 'Start on this device' }).click();
  await ask(page, 'How much does the dev hold?');
  await page.getByLabel('Role').fill('Archivist');
  await expect(panel(page).getByText('These answers used your settings before the last edit.')).toBeVisible();
  await page.getByLabel('Role').fill('Token guide');
  await expect(panel(page).getByRole('textbox')).toBeVisible();
  // A prompt is only a suggestion, so changing one leaves the answers current.
  await page.getByRole('textbox', { name: 'Prompt 1' }).fill('Say hello');
  await expect(panel(page).locator('.stale')).toHaveCount(0);
});

test('a reload keeps every edit, even one made just before it', async ({ page }) => {
  await openLyra(page);
  await page.getByLabel('Role').fill('Night editor');
  await expect(page.getByText('Saved on this device')).toBeVisible();
  await page.getByLabel('Instructions').fill('Typed right before the reload.');
  await page.reload();
  await expect(page.getByLabel('Role')).toHaveValue('Night editor');
  await expect(page.getByLabel('Instructions')).toHaveValue('Typed right before the reload.');
  await page.goto('/create');
  await page.getByRole('button', { name: /^Lyra/ }).click();
  await expect(page.getByLabel('Role')).toHaveValue('Night editor');
});

test('Back moves between steps', async ({ page }) => {
  await openLyra(page);
  await page.getByRole('button', { name: 'Review draft' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Review Lyra.' })).toBeFocused();
  await page.goBack();
  await expect(page.getByRole('heading', { level: 1, name: 'Teach Lyra.' })).toBeVisible();
  await page.goBack();
  await expect(page.getByRole('heading', { level: 1, name: 'Create an agent.' })).toBeVisible();
});

test('publishing is off, export and import carry the draft and its image', async ({ page }) => {
  await openLyra(page);
  await page.getByRole('button', { name: /^Step 2 of 3/ }).click();
  await page.getByRole('menuitemradio', { name: /Token/ }).click();
  // A large PNG drawn here, so the resize to 512 is exercised too.
  const png = await page.evaluate(() => {
    const canvas = Object.assign(document.createElement('canvas'), { width: 1400, height: 700 });
    const context = canvas.getContext('2d')!;
    context.fillStyle = '#d9afbb';
    context.fillRect(0, 0, 1400, 700);
    return canvas.toDataURL('image/png').split(',')[1]!;
  });
  await page.locator('input[type=file]').setInputFiles({ name: 'token.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
  await expect(page.getByRole('img', { name: 'Token image for Lyra' })).toBeVisible();
  await expect(page.getByText(/512 × 256/)).toBeVisible();
  await page.getByLabel('Description').fill('A writing club');
  await page.getByRole('button', { name: 'Teach the agent' }).click();
  await page.getByRole('button', { name: 'Review draft' }).click();

  await expect(page.getByText('Publishing isn’t open yet.', { exact: true })).toBeVisible();
  const publish = page.getByRole('button', { name: 'Publish', exact: true });
  await expect(publish).toBeDisabled();
  await expect(publish).toHaveAccessibleDescription(/Publishing isn’t open yet\. Nothing here has left this device\./);
  await expect(page.locator('.digest')).toHaveText(/^[0-9a-f]{64}$/);

  const waiting = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export draft (JSON)' }).click();
  const download = await waiting;
  expect(download.suggestedFilename()).toBe('lyra.localpad.json');
  const text = await readFile((await download.path())!, 'utf8');
  const id = new URL(page.url()).searchParams.get('draft')!;
  expect(text).not.toContain(id);
  expect(JSON.parse(text)).toMatchObject({ format: 'localpad-draft/1', draft: { description: 'A writing club', manifest: { name: 'Lyra' } }, image: expect.stringMatching(/^data:image\/webp;base64,/) });

  await page.goto('/create');
  await page.locator('input[type=file]').setInputFiles({ name: 'lyra.localpad.json', mimeType: 'application/json', buffer: Buffer.from(text) });
  await expect(page.getByRole('heading', { level: 1, name: 'Teach Lyra.' })).toBeVisible();
  expect(new URL(page.url()).searchParams.get('draft')).not.toBe(id);
  await page.getByRole('button', { name: 'Review draft' }).click();
  await expect(page.getByRole('img', { name: 'Token image' })).toBeVisible();
  await expect(page.getByText('A writing club')).toBeVisible();
});

test('a file that is not a draft is explained', async ({ page }) => {
  await page.goto('/create');
  await page.locator('input[type=file]').setInputFiles({ name: 'a.json', mimeType: 'application/json', buffer: Buffer.from('{"hello":1}') });
  await expect(page.locator('#import-error')).toContainText('This is not a LocalPad draft. Choose a file made with Export draft.');
});

test('errors sit next to the field and the review leads back to it', async ({ page }) => {
  await page.goto('/create');
  await page.getByRole('button', { name: /Blank agent/ }).click();
  await page.getByRole('button', { name: 'Teach the agent' }).click();
  const name = page.getByLabel('Name');
  await expect(name).toBeFocused();
  await expect(name).toHaveAccessibleDescription('Enter a name.');
  await name.fill('é'.repeat(20));
  await expect(name).toHaveAccessibleDescription(/40 bytes and Solana allows 32/);
  await name.fill('Moss');
  await expect(name).not.toHaveAttribute('aria-invalid', 'true');
  await page.getByLabel('Symbol').fill('$MOSS');
  await page.getByLabel('Website').fill('http://example.com');
  await page.getByLabel('Website').blur();
  await expect(page.getByLabel('Website')).toHaveAccessibleDescription('Use an address that starts with https://.');
  await page.locator('input[type=file]').setInputFiles({ name: 'a.png', mimeType: 'image/png', buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>') });
  await expect(page.getByText('LocalPad cannot use this kind of file. Choose a PNG, JPEG, WebP or GIF.')).toBeVisible();
  await page.getByLabel('Website').fill('');
  await page.getByRole('button', { name: 'Teach the agent' }).click();
  await page.getByRole('button', { name: 'Add note', exact: true }).click();
  await page.getByLabel('Title').fill('Opening');
  await page.getByRole('button', { name: 'Review draft' }).click();
  await expect(page.getByRole('heading', { name: '4 things to finish' })).toBeVisible();
  await page.getByRole('button', { name: /Write the note’s text/ }).click();
  await expect(page.getByLabel('Text', { exact: true })).toBeFocused();
});

test('an existing mint keeps a local draft when Solana cannot be read', async ({ page }) => {
  const mint = '9hHkb8oGLbcwWdXAGEAA2tEpkHQxQGWeCiXWe9LFpump';
  await page.route('**/api/mint/**', (r) => r.fulfill({ status: 503, json: { error: 'rpc_unconfigured' } }));
  await page.goto(`/create?mint=${mint}`);
  await page.getByRole('button', { name: /Community editor/ }).click();
  await expect(page.getByLabel('Mint address')).toHaveValue(mint);
  await page.getByRole('button', { name: 'Look up mint' }).click();
  await expect(page.getByText('Creator checks are not set up on this site.')).toBeVisible();
  await expect(page.getByText('You can still write, test and export this draft.')).toBeVisible();
  await expect(page.getByText('Holding the token does not make you its creator.')).toBeVisible();
  await page.getByLabel('Mint address').fill(mint.slice(0, 20));
  await expect(page.getByRole('button', { name: 'Look up mint' })).toBeDisabled();
});

test('a deleted note and a deleted draft', async ({ page }) => {
  await openLyra(page);
  await page.getByRole('button', { name: 'Options for This chat' }).click();
  await page.getByRole('menuitem', { name: 'Delete' }).click();
  await expect(page.getByRole('button', { name: 'About Lyra', exact: true })).toBeFocused();
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByRole('button', { name: 'This chat', exact: true })).toBeFocused();
  await page.goto('/create');
  await page.getByRole('button', { name: 'Delete Lyra' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete draft' }).click();
  await expect(page.getByText(/No drafts yet/)).toBeVisible();
});

test('blocked storage is said out loud and the draft still works', async ({ page }) => {
  await page.addInitScript(() => { IDBFactory.prototype.open = () => { throw new DOMException('blocked', 'SecurityError'); }; });
  await openLyra(page);
  await expect(page.locator('.header-status')).toHaveText('Not saved: storage is blocked');
  await page.getByLabel('Role').fill('Archivist');
  await page.getByRole('button', { name: 'Review draft' }).click();
  await expect(page.getByText('Archivist')).toBeVisible();
});

test('no draft text appears in any request', async ({ page }) => {
  const marker = 'zebra-quartz-7319';
  const seen: string[] = [];
  page.on('request', (r) => seen.push(`${r.url()} ${r.postData() ?? ''} ${JSON.stringify(r.headers())}`));
  await openLyra(page);
  await page.getByLabel('Instructions').fill(`Answer kindly. ${marker}`);
  await page.getByRole('button', { name: 'Dev wallet', exact: true }).click();
  await page.getByLabel('Text', { exact: true }).fill(`The dev holds 8%. ${marker}`);
  await page.getByRole('button', { name: 'Start on this device' }).click();
  await ask(page, `How much does the dev hold? ${marker}`);
  await page.getByRole('button', { name: 'Review draft' }).click();
  await expect(page.getByText('Publishing isn’t open yet.', { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.locator('.review-notes')).toContainText(marker);
  expect(seen.length).toBeGreaterThan(3);
  expect(seen.filter((r) => r.includes(marker))).toEqual([]);
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });
  test('Edit and Test keep their state', async ({ page }) => {
    await openLyra(page);
    await expect(panel(page)).toBeHidden();
    const view = page.getByRole('group', { name: 'Show' });
    await view.getByRole('button', { name: 'Test' }).click();
    await page.getByRole('button', { name: 'Start on this device' }).click();
    await ask(page, 'How much does the dev hold?');
    await panel(page).getByRole('textbox').fill('half a question');
    await view.getByRole('button', { name: 'Edit' }).click();
    await expect(panel(page)).toBeHidden();
    await page.getByRole('button', { name: 'Dev wallet', exact: true }).click();
    await view.getByRole('button', { name: 'Test' }).click();
    await expect(answers(page)).toContainText('5%');
    await expect(panel(page).getByRole('textbox')).toHaveValue('half a question');
    await view.getByRole('button', { name: 'Edit' }).click();
    await page.getByLabel('Text', { exact: true }).fill('The dev holds 8% of the supply.');
    await expect(view.getByRole('button', { name: /Test.*answers are out of date/ })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  });
});

test('a creator can suggest the larger model, and the test chat then offers it', async ({ page }) => {
  await openLyra(page);
  await page.getByText('Balanced', { exact: true }).click();
  await expect(page.getByRole('radio', { name: 'Balanced' })).toBeChecked();
  await expect(panel(page).getByText('Qwen3 1.7B, Balanced')).toBeVisible();
});
