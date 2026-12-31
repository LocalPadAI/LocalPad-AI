import { expect, test, type Page } from '@playwright/test';

/** What surrounds a conversation: the inspector's place, the way between pages, offline, sharing, the command menu. */
type Sim = { slow?: boolean };
const cached = (page: Page) => page.addInitScript(() => localStorage.setItem('localpad-simulated-cache', 'Qwen3-0.6B-q4f32_1-MLC'));
const sim = (page: Page, value: Sim) => page.addInitScript((v) => { (globalThis as unknown as { __localpadSim: Sim }).__localpadSim = v; }, value);
const field = (page: Page) => page.getByRole('textbox', { name: 'Ask Lyra a question' });
const inspector = (page: Page) => page.getByRole('region', { name: 'Runtime inspector' });
async function start(page: Page, path = '/examples/lyra') {
  await cached(page);
  await page.goto(path);
  await page.getByRole('button', { name: 'Start with cached model' }).click();
  await expect(field(page)).toBeVisible();
}
async function ask(page: Page, question: string) {
  const before = await page.locator('.answer').count();
  await field(page).fill(question);
  await field(page).press('Enter');
  await expect(page.locator('.answer')).toHaveCount(before + 1);
  await expect(page.locator('.answer').last()).toHaveAttribute('aria-busy', 'false');
}
/** A box once it has stopped moving. */
async function resting(page: Page, selector: string) {
  const read = async () => JSON.stringify(await page.locator(selector).last().boundingBox());
  let last = '';
  await expect.poll(async () => { const now = await read(); const same = now === last; last = now; return same; }, { intervals: [150] }).toBe(true);
  return JSON.parse(last) as { x: number; y: number; width: number; height: number };
}

for (const [size, viewport] of Object.entries({ desktop: { width: 1440, height: 900 }, phone: { width: 390, height: 844 } })) {
  test.describe(size, () => {
    test.use({ viewport });

    for (const [where, path] of [['page', '/examples/lyra'], ['run sheet', '/discover?run=lyra']] as const) {
      test(`on the ${where}, the inspector leaves the answer and the field usable`, async ({ page }) => {
        await start(page, path);
        await ask(page, 'How much does the dev hold?');
        const answer = await resting(page, '.answer');
        const composer = await resting(page, '.composer');
        const toggle = page.locator('.inspector-toggle');
        await toggle.click();
        await expect(inspector(page)).toBeVisible();
        const panel = await resting(page, '.inspector-panel');
        if (size === 'desktop') {
          const now = { answer: await resting(page, '.answer'), composer: await resting(page, '.composer') };
          expect(now.answer.width).toBeCloseTo(answer.width, 0);
          expect(now.answer.height).toBeCloseTo(answer.height, 0);
          expect(now.composer.width).toBeCloseTo(composer.width, 0);
          expect(panel.x).toBeGreaterThanOrEqual(now.composer.x + now.composer.width);
          await ask(page, 'Is there a listing date?'); // the chat goes on beside it
          await expect(inspector(page)).toBeVisible();
        } else {
          expect((await resting(page, '.answer')).y).toBeLessThan(panel.y - 24);
        }
        await page.getByRole('button', { name: 'Close the inspector' }).click();
        await expect(inspector(page)).toHaveCount(0);
        await expect(toggle).toBeFocused();
        expect((await resting(page, '.composer')).width).toBeCloseTo(composer.width, 0);
      });
    }

    test('without a connection the chat says so and goes on', async ({ page, context }) => {
      await start(page);
      await context.setOffline(true);
      await expect(page.getByRole('status').filter({ hasText: 'You’re offline. Lyra still answers.' })).toBeVisible();
      await ask(page, 'How much does the dev hold?');
      await expect(page.locator('.answer')).toContainText('5% of the supply');
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await context.setOffline(false);
      await expect(page.getByText('You’re online again.')).toBeVisible();
      await expect(page.locator('.offline-line')).toHaveCount(0, { timeout: 12_000 });
    });

    test('the card is saved as an image, drawn without a request', async ({ page }) => {
      await page.goto('/examples/lyra', { waitUntil: 'networkidle' });
      const sent: string[] = [];
      page.on('request', (r) => { if (/^https?:/.test(r.url())) sent.push(r.url()); });
      await page.getByRole('button', { name: 'Share Lyra' }).click();
      const dialog = page.getByRole('dialog', { name: 'Share Lyra' });
      await expect(dialog.getByRole('img', { name: /Card for Lyra/ })).toBeVisible();
      const save = dialog.getByRole('button', { name: 'Save image' });
      await expect(save).toBeEnabled({ timeout: 20_000 });
      const [download] = await Promise.all([page.waitForEvent('download'), save.click()]);
      expect(download.suggestedFilename()).toBe('lyra-localpad.png');
      const chunks: Buffer[] = [];
      for await (const c of await download.createReadStream()) chunks.push(c as Buffer);
      const png = Buffer.concat(chunks);
      expect([png.toString('latin1', 1, 4), png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual(['PNG', 1200, 1500]);
      // The page may still be fetching its own code and links early. Nothing else leaves.
      expect(sent.filter((u) => !u.includes('/_next/static/') && !u.includes('_rsc='))).toEqual([]);
      await page.keyboard.press('Escape');
      await expect(dialog).toHaveCount(0);
    });

    test('a mistyped address leads to the page that was meant', async ({ page }) => {
      const response = await page.goto('/exmaples/lyra');
      expect(response!.status()).toBe(404);
      await expect(page.getByRole('heading', { level: 1, name: 'This page isn’t here.' })).toBeVisible();
      await page.getByRole('link', { name: 'Open Lyra' }).click();
      await expect(page).toHaveURL(/\/examples\/lyra$/);
    });

    test('every page has a way to search and get around', async ({ page }) => {
      await page.goto('/terms');
      await page.getByRole('button', { name: 'Search LocalPad' }).click();
      const menu = page.getByRole('dialog', { name: 'Find an agent or a page' });
      await menu.getByRole('combobox').fill('proof');
      await menu.getByRole('option', { name: 'Proof' }).click();
      await expect(page).toHaveURL(/\/proof$/);
    });
  });
}

test('an agent’s mark is carried to its page, and flies home after Back', async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as { pairs: string[]; flights: number };
    w.pairs = [];
    w.flights = 0;
    const real = document.startViewTransition?.bind(document);
    if (real) {
      document.startViewTransition = ((update: never) => {
        const t = real(update);
        void t.ready.then(() => { for (const a of document.getAnimations()) w.pairs.push((a.effect as KeyframeEffect).pseudoElement ?? ''); }, () => {});
        return t;
      }) as typeof document.startViewTransition;
    }
    new MutationObserver((all) => { for (const m of all) for (const n of m.addedNodes) if (n instanceof Element && n.classList.contains('flight-mark')) w.flights += 1; }).observe(document, { childList: true, subtree: true });
  });
  await page.goto('/discover', { waitUntil: 'networkidle' });
  await page.getByRole('link', { name: 'Lyra', exact: true }).click();
  await expect(page).toHaveURL(/\/examples\/lyra$/);
  await expect.poll(() => page.evaluate(() => (window as unknown as { pairs: string[] }).pairs.join(' '))).toContain('::view-transition-group(mark-page-lyra)');
  await page.goBack();
  await expect(page.getByRole('button', { name: 'Run Lyra locally' })).toBeVisible();
  await expect.poll(() => page.evaluate(() => (window as unknown as { flights: number }).flights)).toBe(1);
  await expect(page.locator('[data-away], .flight-mark')).toHaveCount(0);
});

test('without motion, or without view transitions, pages simply change', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.addInitScript(() => { delete (Document.prototype as Partial<Document>).startViewTransition; });
  await page.goto('/discover');
  await page.getByRole('link', { name: 'Lyra', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Lyra' })).toBeVisible();
  await page.goBack();
  await expect(page.locator('.index-rosette').first()).toBeVisible();
  await expect(page.locator('[data-away], .flight-mark')).toHaveCount(0);
});

test('the keyboard stops an answer, recalls a question and opens the inspector', async ({ page }) => {
  await sim(page, { slow: true });
  await start(page, '/discover?run=lyra');
  await field(page).fill('How much does the dev hold?');
  await field(page).press('Enter');
  await expect(page.getByRole('button', { name: 'Stop' })).toBeVisible();
  await field(page).press('Escape');
  await expect(page.locator('.answer')).toHaveAttribute('data-status', 'stopped');
  await expect(page.getByRole('dialog', { name: 'Lyra' })).toBeVisible();
  await field(page).press('ArrowUp');
  await expect(field(page)).toHaveValue('How much does the dev hold?');
  await page.keyboard.press('Control+.');
  await expect(inspector(page)).toBeVisible();
  await page.keyboard.press('Control+.');
  await expect(inspector(page)).toHaveCount(0);
});

test('the command menu offers what the page can do, and lists the shortcuts', async ({ page }) => {
  await page.goto('/examples/lyra');
  await expect(page.getByRole('button', { name: 'Share Lyra' })).toBeVisible();
  await page.keyboard.press('Control+k');
  const menu = page.getByRole('dialog', { name: 'Find an agent or a page' });
  await menu.getByRole('group', { name: 'On this page' }).getByRole('option', { name: 'Share Lyra' }).click();
  await expect(page.getByRole('dialog', { name: 'Share Lyra' })).toBeVisible();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+/');
  await expect(page.getByRole('dialog', { name: 'Keyboard shortcuts' }).getByText('Stop the answer')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.goto('/terms');
  await expect(async () => { // a press before the page listens is lost
    if (!(await menu.isVisible())) await page.keyboard.press('Control+k');
    await expect(menu.getByRole('combobox')).toBeFocused({ timeout: 2000 });
  }).toPass();
  await expect(menu.getByRole('group', { name: 'On this page' })).toHaveCount(0);
});

test('each agent has its own link picture', async ({ page, request }) => {
  await page.goto('/examples/tide');
  const url = (await page.locator('meta[property="og:image"]').getAttribute('content'))!;
  const { pathname, search } = new URL(url);
  const image = await request.get(pathname + search, { timeout: 25_000 });
  expect(image.status()).toBe(200);
  const png = await image.body();
  expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1200, 630]);
  expect((await request.get('/agent/not-a-mint/card')).status()).toBe(404);
});

test('a screen reader hears each answer, also the same one twice', async ({ page }) => {
  await start(page);
  await page.evaluate(() => {
    const w = window as unknown as { said: string[] };
    w.said = [];
    new MutationObserver((all) => { for (const m of all) { for (const n of m.addedNodes) w.said.push(n.textContent ?? ''); if (m.type === 'characterData') w.said.push(m.target.textContent ?? ''); } })
      .observe(document.querySelector('.chat > p[role="status"]')!, { childList: true, subtree: true, characterData: true });
  });
  await ask(page, 'How much does the dev hold?');
  await ask(page, 'How much does the dev hold?');
  const said = await page.evaluate(() => (window as unknown as { said: string[] }).said.filter(Boolean));
  expect(said).toHaveLength(2);
  expect(said[0]).toBe(said[1]);
});

test('a screen reader hears the start of a download in a few sentences, not in figures', async ({ page }) => {
  await sim(page, { slow: true });
  await page.goto('/examples/lyra');
  await expect(page.getByRole('button', { name: 'Download & run' })).toBeVisible();
  await page.evaluate(() => {
    const w = window as unknown as { said: string[] };
    w.said = [];
    const live = [...document.querySelectorAll('main [aria-live], main [role="status"]')];
    for (const el of live) new MutationObserver(() => { const t = el.textContent ?? ''; if (t && w.said.at(-1) !== t) w.said.push(t); }).observe(el, { childList: true, subtree: true, characterData: true });
  });
  await page.getByRole('button', { name: 'Download & run' }).click();
  await expect(field(page)).toBeVisible({ timeout: 20_000 });
  const said = await page.evaluate(() => (window as unknown as { said: string[] }).said);
  expect(said[0]).toBe('Downloading the model, 353 MB.');
  expect(said.at(-1)).toBe('Lyra is ready. You can ask a question.');
  expect(said.length).toBeLessThanOrEqual(6);
  expect(new Set(said).size).toBe(said.length);
});

test('erasing documents says what stays in saved chats', async ({ page }) => {
  await start(page);
  await page.getByRole('button', { name: 'Add a document' }).click();
  await page.getByRole('dialog', { name: 'Your documents' }).getByLabel('Choose a file').setInputFiles({ name: 'club.md', mimeType: 'text/markdown', buffer: Buffer.from('# Room\n\nThe room is on the second floor.\n') });
  await expect(page.getByText('1 passage')).toBeVisible();
  await page.goto('/device');
  await page.getByRole('button', { name: 'Erase documents' }).click();
  await expect(page.getByRole('alertdialog')).toContainText('Passages quoted in saved chats stay until you erase those chats.');
});
