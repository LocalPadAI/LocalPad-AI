import { expect, test, type Page } from '@playwright/test';

/** The model picker, the inspector and documents, with the simulated engine. It never runs a model. */
const COMPACT = 'Qwen3-0.6B-q4f32_1-MLC';
const F16 = 'Qwen3-0.6B-q4f16_1-MLC';
const BALANCED = 'Qwen3-1.7B-q4f32_1-MLC';
type Sim = { slow?: boolean; fail?: string; unsupported?: boolean; features?: string[]; limits?: Record<string, number>; free?: number };
const sim = (page: Page, value: Sim) => page.addInitScript((v) => { (globalThis as unknown as { __localpadSim: unknown }).__localpadSim = v; }, value);
const keep = (page: Page, ...ids: string[]) => page.addInitScript((v) => { if (!sessionStorage.getItem('seeded')) { localStorage.setItem('localpad-simulated-cache', v); sessionStorage.setItem('seeded', '1'); } }, ids.join(','));
const kept = (page: Page) => page.evaluate(() => localStorage.getItem('localpad-simulated-cache'));
const radio = (page: Page, name: RegExp) => page.getByRole('radio', { name });
const field = (page: Page) => page.getByRole('textbox', { name: 'Ask Lyra a question' });
const answer = (page: Page) => page.locator('.answer').last();
async function ask(page: Page, question: string) {
  await field(page).fill(question);
  await field(page).press('Enter');
  await expect(answer(page)).toHaveAttribute('aria-busy', 'false');
}

for (const [size, viewport] of Object.entries({ desktop: { width: 1440, height: 900 }, phone: { width: 390, height: 844 } })) {
  test.describe(size, () => {
    test.use({ viewport });

    test('a model is chosen before the download, and remembered', async ({ page }) => {
      await sim(page, { features: ['shader-f16'] });
      await page.goto('/examples/lyra');
      await page.getByRole('button', { name: 'Change', exact: true }).click();
      await expect(radio(page, /Qwen3 0.6B\s*Compact\b(?!,)/)).toBeChecked();
      await radio(page, /Qwen3 1.7B/).check();
      await page.getByRole('button', { name: 'Continue with Qwen3 1.7B' }).click();
      const body = page.locator('.run-body');
      await expect(body.getByText('986 MB', { exact: true })).toBeVisible();
      await expect(body.getByText('You chose Qwen3 1.7B, Balanced on this device.')).toBeVisible();
      await expect(body.getByText('Not tested yet')).toHaveCount(0);
      expect(await kept(page)).toBeNull(); // choosing downloads nothing
      await page.reload();
      await expect(body.getByText('986 MB', { exact: true })).toBeVisible();
      await page.getByRole('button', { name: 'Download & run' }).click();
      await expect(field(page)).toBeVisible({ timeout: 15_000 });
      expect(await kept(page)).toBe(BALANCED);
    });

    test('changing the model unloads the old one and keeps its files', async ({ page }) => {
      await sim(page, { features: ['shader-f16'] });
      await page.goto('/examples/lyra');
      await page.getByRole('button', { name: 'Download & run' }).click();
      await expect(field(page)).toBeVisible();
      await page.getByRole('contentinfo').getByRole('link', { name: 'Device settings' }).click();
      await expect(page.getByRole('heading', { name: 'The model is running here' })).toBeVisible();
      await radio(page, /Compact, 16-bit/).check();
      await expect(page.getByRole('heading', { name: 'No model on this device' })).toBeVisible();
      await expect(page.getByRole('status').filter({ hasText: 'was unloaded' })).toBeVisible();
      expect(await kept(page)).toBe(COMPACT);
      await expect(page.getByText('Qwen3 0.6B, Compact is also here, 353 MB')).toBeVisible();

      await page.getByRole('contentinfo').getByRole('link', { name: 'Discover' }).click();
      await page.locator('a[href="/examples/lyra"]').first().click();
      await page.getByRole('button', { name: 'Download & run' }).click();
      await expect(field(page)).toBeVisible();
      expect(await kept(page)).toBe(`${COMPACT},${F16}`);
    });

    test('the inspector opens under a chat and shows no speeds for the simulated engine', async ({ page }) => {
      await keep(page, COMPACT);
      await page.goto('/examples/lyra');
      await page.getByRole('button', { name: 'Start on this device' }).click();
      await ask(page, 'How much does the dev hold?');
      const toggle = page.getByRole('button', { name: 'Simulated engine, nothing to measure' });
      await expect(toggle).toHaveAttribute('aria-expanded', 'false');
      await toggle.press('Enter');
      const inspector = page.getByRole('region', { name: 'Runtime inspector' });
      await expect(inspector.getByText('Simulated engine. No model ran.')).toHaveCount(4);
      await expect(inspector.getByText(COMPACT)).toBeVisible();
      await expect(inspector.getByRole('link', { name: '9b4f0b05b0' })).toHaveAttribute('href', /tree\/9b4f0b05b08c692ea86fe151ea878406ad22f428$/);
      await expect(inspector).not.toContainText(/tokens\/s|\d+ ms/);
      // Beside the chat the same button closes it. On a phone it is a sheet over the chat.
      if (size === 'phone') await page.keyboard.press('Escape');
      else await toggle.press('Enter');
      await expect(inspector).toHaveCount(0);
    });

    test('a file becomes notes in Studio only after it was read through', async ({ page }) => {
      const sent: string[] = [];
      page.on('request', (r) => { if (/old library|handbook/i.test(`${decodeURIComponent(r.url())}${r.postData() ?? ''}`)) sent.push(r.url()); });
      await page.goto('/create');
      await page.getByRole('button', { name: /Open Lyra as an example/ }).click();
      const input = page.getByLabel('Add notes from a PDF, text or Markdown file');
      await input.setInputFiles({ name: 'photo.png', mimeType: 'image/png', buffer: Buffer.from('x') });
      await expect(page.getByText('photo.png isn’t a .pdf, .txt or .md file.')).toBeVisible();
      await input.setInputFiles({ name: 'handbook.md', mimeType: 'text/markdown', buffer: Buffer.from('# Meeting place\n\nWe meet in the old library.\n\n# Private\n\nThe door code is 4417.\n') });
      const review = page.getByRole('dialog', { name: '2 notes from handbook.md' });
      await expect(review.getByText('We meet in the old library.')).toBeVisible();
      await expect(page.getByRole('button', { name: 'Meeting place', exact: true })).toHaveCount(0);
      await review.getByRole('checkbox', { name: 'Private' }).uncheck();
      await review.getByRole('button', { name: 'Add this note' }).click();
      await expect(review).toHaveCount(0);
      const added = page.getByRole('button', { name: 'Meeting place', exact: true });
      await expect(added).toBeFocused();
      await expect(page.getByRole('button', { name: 'Private', exact: true })).toHaveCount(0);
      expect(sent).toEqual([]);
    });

    test('a private document answers, is marked as yours, survives a reload and can be erased', async ({ page }) => {
      const sent: string[] = [];
      page.on('request', (r) => { if (/4417|rehearsal/i.test(`${decodeURIComponent(r.url())}${r.postData() ?? ''}`)) sent.push(r.url()); });
      await keep(page, COMPACT);
      await page.goto('/examples/lyra');
      await page.getByRole('button', { name: 'Start on this device' }).click();
      await page.getByRole('button', { name: 'Add a document' }).click();
      const dialog = page.getByRole('dialog', { name: 'Your documents' });
      await dialog.getByLabel('Choose a file').setInputFiles({ name: 'my-club.md', mimeType: 'text/markdown', buffer: Buffer.from('# Rehearsal room\n\nThe rehearsal room code is 4417.\n') });
      await expect(dialog.getByText('1 passage')).toBeVisible();
      await page.keyboard.press('Escape');

      await page.reload();
      await page.getByRole('button', { name: 'Start on this device' }).click();
      await expect(page.getByRole('button', { name: 'Your documents: 1' })).toBeVisible();
      await ask(page, 'What is the rehearsal room code?');
      await expect(answer(page)).toContainText('From your document, word for word');
      await answer(page).getByRole('button', { name: /Rehearsal room\s*Yours/ }).click();
      await expect(page.getByRole('dialog', { name: 'Rehearsal room' })).toContainText('From your own document, kept on this device');
      await page.keyboard.press('Escape');
      await ask(page, 'How much does the dev hold?');
      await expect(answer(page)).toContainText('From the note, word for word');
      const manifest = await (await page.request.get('/api/examples/lyra')).text();
      expect(manifest).not.toContain('4417');

      // Another agent never sees it.
      await page.goto('/examples/tide');
      await page.getByRole('button', { name: 'Start on this device' }).click();
      await expect(page.getByRole('button', { name: 'Add a document' })).toBeVisible();

      await page.goto('/device');
      await page.getByRole('button', { name: 'Erase documents' }).click();
      await page.getByRole('alertdialog').getByRole('button', { name: 'Erase documents' }).click();
      await expect(page.getByRole('button', { name: 'Erase documents' })).toHaveCount(0);
      expect(sent).toEqual([]);
    });
  });
}

test('a model that cannot run here is disabled, with its own reason', async ({ page }) => {
  await sim(page, { features: ['shader-f16'], limits: { maxStorageBufferBindingSize: 2 ** 30 - 4 }, free: 400e6 });
  await page.goto('/device');
  await expect(radio(page, /Compact, 16-bit/)).toBeEnabled();
  await expect(radio(page, /Qwen3 1.7B/)).toBeDisabled();
  await expect(page.getByText('One part of this model takes 156 MB. On this adapter WebLLM can use 134 MB at a time.')).toBeVisible();
});

test('a lack of storage counts only what is still missing', async ({ page }) => {
  await sim(page, { features: ['shader-f16'], free: 500e6 });
  await page.goto('/device');
  await expect(page.getByText('986 MB still has to be downloaded, and this browser reports 500 MB free for this site.')).toBeVisible();
  await expect(radio(page, /Qwen3 1.7B/)).toBeDisabled();
  await expect(page.getByRole('heading', { name: 'This browser can run agents' })).toBeVisible();
});

test('a remembered model that no longer fits is never swapped silently', async ({ page }) => {
  await page.addInitScript(() => { if (!localStorage.getItem('localpad-model')) localStorage.setItem('localpad-model', 'compact-f16-v1'); });
  await page.goto('/examples/lyra');
  await expect(page.getByRole('heading', { name: 'This device can’t run Qwen3 0.6B, Compact, 16-bit' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Download & run' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Choose another model' }).click();
  await radio(page, /Qwen3 0.6B\s*Compact\b(?!,)/).check();
  await page.getByRole('button', { name: 'Continue with Qwen3 0.6B' }).click();
  await expect(page.getByRole('button', { name: 'Download & run' })).toBeVisible();
});

test('erasing everything forgets the model choice and every download', async ({ page }) => {
  await sim(page, { features: ['shader-f16'] });
  await keep(page, COMPACT, BALANCED);
  await page.goto('/device');
  await radio(page, /Qwen3 1.7B/).check();
  await expect(page.getByRole('heading', { name: 'The model is on this device' })).toBeVisible();
  await page.getByRole('button', { name: 'Erase everything' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Erase everything' }).click();
  await expect(page.getByText('Everything was erased from this browser')).toBeVisible();
  expect(await kept(page)).toBeNull();
  expect(await page.evaluate(() => localStorage.getItem('localpad-model'))).toBeNull();
  await expect(radio(page, /Qwen3 0.6B\s*Compact\b(?!,)/)).toBeChecked();
});

test('an agent chats, labels what no note is behind, and does not guess about the token', async ({ page }) => {
  await page.goto('/examples/lyra');
  await page.getByRole('button', { name: 'Download & run' }).click();
  const last = page.locator('.answer').last();
  for (const [question, label, text] of [
    ['are u live as an agent now', 'Ready-made answer by LocalPad', 'Yes, I’m live.'],
    ['what does FDV mean?', 'Ready-made answer by LocalPad', 'fully diluted valuation'],
    ['tell me a joke', 'General answer by the AI, not from the notes', 'This is a test reply'],
  ] as const) {
    await ask(page, question);
    await expect(last.locator('.draft-label')).toHaveText(label);
    await expect(last.locator('.answer-text')).toContainText(text);
    await expect(last.locator('.quote')).toHaveCount(0);
  }
  await ask(page, 'who founded lyra?');
  await expect(last).toHaveAttribute('data-status', 'missing');
});
