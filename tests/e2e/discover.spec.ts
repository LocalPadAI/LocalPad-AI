import { expect, test, type Page } from '@playwright/test';

/** Interface tests on the simulated engine. Published agents are stubbed at the network, never in the app. */
const MINT_A = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
const MINT_B = 'ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL';
const UNKNOWN = 'metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s';
const CREATOR = 'So11111111111111111111111111111111111111112';
const MODEL = 'Qwen3-0.6B-q4f32_1-MLC';

const published = (mint: string, name: string, role: string) => ({
  network: 'mainnet-beta', mint, creator: CREATOR, revision: 1, digest: 'a'.repeat(64), status: 'active', publishedAt: '2026-12-01T00:00:00.000Z',
  manifest: {
    schemaVersion: 1, revision: 1, network: 'mainnet-beta', mint, creator: CREATOR, name, symbol: 'HARBOR', role, instructions: 'Answer from the notes.',
    starterPrompts: ['Where is it?'], knowledge: [{ id: 'where', title: 'Where', body: 'The archive is on Pier 4.' }], capabilities: ['search_notes'], runtimeProfile: 'compact-v1',
  },
});
const HARBOR = [published(MINT_A, 'Harbor Archive', 'Answers archive questions'), published(MINT_B, 'Harbor Lights Community Newspaper', 'Edits the newspaper')];

/** Answers like the registry does: name and ticker by substring, mint in full. */
async function registry(page: Page, agents = HARBOR, configured = true) {
  await page.route(/\/api\/agents(\?|$)/, (route) => {
    const q = (new URL(route.request().url()).searchParams.get('q') ?? '').toLowerCase();
    const hit = agents.filter((a) => !q || a.mint.toLowerCase() === q || `${a.manifest.name} ${a.manifest.symbol}`.toLowerCase().includes(q));
    return route.fulfill({ json: { configured, agents: hit, nextCursor: null } });
  });
}
const search = (page: Page) => page.getByRole('searchbox', { name: /Search by name/ });
const row = (page: Page, name: string) => page.getByRole('listitem').filter({ has: page.getByRole('heading', { name, exact: true }) });
const ready = (page: Page) => page.addInitScript((id) => localStorage.setItem('localpad-simulated-cache', id), MODEL);

test('finds agents by name, ticker and full mint, and keeps the search in the address', async ({ page }) => {
  await registry(page);
  await page.goto('/discover');
  await expect(page.getByRole('heading', { name: 'Examples' })).toBeVisible();
  await search(page).fill('tid');
  await expect(row(page, 'Tide')).toBeVisible();
  await expect(row(page, 'Lyra')).toHaveCount(0);
  await expect(page).toHaveURL(/[?&]q=tid/);

  await search(page).fill('$harbor');
  await expect(row(page, 'Harbor Archive')).toBeVisible();
  await expect(page.getByText('More than one agent here uses $HARBOR')).toBeVisible();
  await expect(row(page, 'Harbor Archive').getByTitle(MINT_A)).toHaveText('Tokenk…3VQ5DA');
  await expect(row(page, 'Harbor Lights Community Newspaper').getByTitle(MINT_B)).toHaveText('AToken…JA8knL');

  await search(page).fill(MINT_B);
  await expect(row(page, 'Harbor Archive')).toHaveCount(0);
  await expect(row(page, 'Harbor Lights Community Newspaper')).toBeVisible();
  await page.reload();
  await expect(search(page)).toHaveValue(MINT_B);
  await expect(row(page, 'Harbor Lights Community Newspaper')).toBeVisible();
});

test('explains an unknown mint and offers a draft, and names a bad address as one', async ({ page }) => {
  await registry(page);
  await page.goto('/discover');
  await search(page).fill(`  ${UNKNOWN} `);
  await expect(page.getByRole('heading', { name: 'No agent is registered for this mint' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Start a draft for it' })).toHaveAttribute('href', `/create?mint=${UNKNOWN}`);

  await search(page).fill(`${UNKNOWN.slice(0, -1)}0`);
  await expect(page.getByRole('heading', { name: 'That isn’t a Solana address' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Start a draft for it' })).toHaveCount(0);
  await page.locator('#main').getByRole('button', { name: 'Clear search', exact: true }).last().click();
  await expect(search(page)).toBeFocused();
  await expect(row(page, 'Lyra')).toBeVisible();
});

test('says when nothing is published, and recovers when the registry fails', async ({ page }) => {
  await registry(page, [], false);
  await page.goto('/discover');
  await expect(page.getByText('No agents have been published yet.')).toBeVisible();

  await page.unroute(/\/api\/agents(\?|$)/);
  await page.route(/\/api\/agents(\?|$)/, (route) => route.abort());
  await page.reload();
  await expect(page.getByText('The published agents didn’t load.')).toBeVisible();
  await expect(row(page, 'Lyra')).toBeVisible();
  await page.unroute(/\/api\/agents(\?|$)/);
  await registry(page);
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(row(page, 'Harbor Archive')).toBeVisible();
});

test('loads the next page once and keeps the first', async ({ page }) => {
  await page.route(/\/api\/agents(\?|$)/, (route) => {
    const next = new URL(route.request().url()).searchParams.get('cursor') === 'two';
    return route.fulfill({ json: { configured: true, agents: [HARBOR[next ? 1 : 0]], nextCursor: next ? null : 'two' } });
  });
  await page.goto('/discover');
  await page.getByRole('button', { name: 'Load more' }).click();
  await expect(row(page, 'Harbor Lights Community Newspaper')).toBeVisible();
  await expect(row(page, 'Harbor Archive')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Load more' })).toHaveCount(0);
});

test('saved and recently opened start empty, then fill from what was saved and run', async ({ page }) => {
  await registry(page, []);
  await ready(page);
  await page.goto('/discover?view=saved');
  await expect(page.getByRole('heading', { name: 'You haven’t saved an agent yet' })).toBeVisible();
  await page.getByRole('button', { name: 'Recently opened' }).click();
  await expect(page.getByRole('heading', { name: 'You haven’t opened an agent yet' })).toBeVisible();
  await expect(page).toHaveURL(/view=recent/);

  await page.getByRole('button', { name: 'Show all agents' }).click();
  await page.getByRole('link', { name: 'Tide' }).click();
  await page.getByRole('button', { name: 'Save agent' }).click();
  await expect(page.getByRole('button', { name: 'Remove from saved' })).toBeVisible();

  await page.goto('/discover?view=saved');
  await expect(row(page, 'Tide')).toBeVisible();
  await expect(row(page, 'Lyra')).toHaveCount(0);
  await search(page).fill('lyra');
  await expect(page.getByRole('heading', { name: 'Nothing you saved matches “lyra”' })).toBeVisible();
  await page.getByRole('button', { name: 'Search all agents' }).click();

  const run = page.getByRole('button', { name: 'Run Lyra locally' });
  await run.click();
  await page.getByRole('button', { name: 'Start with cached model' }).click();
  await expect(page.getByRole('textbox', { name: 'Ask Lyra a question' })).toBeVisible();
  await page.getByRole('dialog').getByRole('button', { name: 'Close', exact: true }).click();
  await expect(run).toBeFocused();
  await search(page).fill('');
  await page.getByRole('button', { name: 'Recently opened' }).click();
  await expect(row(page, 'Lyra')).toBeVisible();
  await page.keyboard.press('Control+k');
  const menu = page.getByRole('dialog', { name: 'Find an agent or a page' });
  await expect(menu.getByRole('group', { name: 'Saved' }).getByRole('option')).toHaveText(/Tide/);
  await expect(menu.getByRole('option').first()).toHaveText(/Lyra/);
  await expect(menu.getByRole('option').first()).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('ArrowDown');
  await expect(menu.getByRole('option', { selected: true })).toHaveText(/Tide/);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Clear this list' }).click();
  await expect(page.getByRole('heading', { name: 'You haven’t opened an agent yet' })).toBeVisible();
});

test('the command menu searches, runs and opens by keyboard, and gives focus back', async ({ page }) => {
  await registry(page);
  const scripts: Promise<string>[] = [];
  page.on('response', (r) => { if (r.request().resourceType() === 'script') scripts.push(r.text().catch(() => '')); });
  await page.goto('/discover', { waitUntil: 'networkidle' });
  expect((await Promise.all(scripts)).some((s) => s.includes('cmdk-input')), 'cmdk is not loaded with the page').toBe(false);

  const from = page.getByRole('link', { name: 'Echo' });
  await from.focus();
  await page.keyboard.press('Control+k');
  const menu = page.getByRole('dialog', { name: 'Find an agent or a page' });
  const input = menu.getByRole('combobox');
  await expect(input).toBeFocused();
  expect((await Promise.all(scripts)).some((s) => s.includes('cmdk-input')), 'cmdk is loaded on first open').toBe(true);
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
  await expect(from).toBeFocused();

  await page.keyboard.press('Control+k');
  await expect(input).toBeFocused();
  await page.keyboard.type('folio');
  await expect(menu.getByRole('option', { selected: true })).toContainText('Folio');
  await page.keyboard.press('Enter');
  const sheet = page.getByRole('dialog', { name: 'Folio' });
  await expect(sheet).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(sheet).toHaveCount(0);
  await expect(from).toBeFocused();

  await page.keyboard.press('Control+k');
  await page.keyboard.type('harbor');
  await expect(menu.getByRole('option', { name: /AToken…JA8knL/ }).first()).toBeVisible();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type('remove');
  await expect(menu.getByRole('option')).toHaveCount(1);
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/device$/);

  await page.keyboard.press('Control+k');
  await page.keyboard.type('tide');
  await expect(menu.getByRole('option', { selected: true })).toContainText('Tide');
  await page.keyboard.press('Control+Enter');
  await expect(page).toHaveURL(/\/examples\/tide$/);
});

test('the command menu offers a draft for an unknown mint', async ({ page }) => {
  await registry(page);
  await page.goto('/discover');
  await page.getByRole('button', { name: 'Open the command menu' }).click();
  const menu = page.getByRole('dialog', { name: 'Find an agent or a page' });
  await menu.getByRole('combobox').fill(UNKNOWN);
  await expect(menu.getByText('No agent is registered for this mint.')).toBeVisible();
  await expect(menu.getByRole('option', { name: 'Start a draft for this mint' })).toBeVisible();
});

test('the worked example runs the real note search', async ({ page }) => {
  await page.goto('/how-it-works');
  await expect(page.getByText('It picks “Office hours”.')).toBeVisible();
  await page.getByRole('button', { name: 'Office hours', exact: true }).click();
  const note = page.getByRole('dialog', { name: 'Office hours' });
  await expect(note.locator('mark')).toContainText('Thursdays at 17:00 UTC');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'What changed this week?' }).click();
  await expect(page.getByText('Lyra’s notes don’t cover that. They do cover:')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Open Lyra’s public manifest' })).toHaveAttribute('href', '/api/examples/lyra');
});

test('device settings remove the model files after a confirmation', async ({ page }) => {
  await page.goto('/discover');
  await page.evaluate((id) => localStorage.setItem('localpad-simulated-cache', id), MODEL);
  await page.goto('/device');
  await expect(page.getByRole('heading', { name: 'This browser can run agents' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'The model is on this device' })).toBeVisible();
  await page.getByRole('button', { name: 'Remove model files' }).click();
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByRole('button', { name: 'Remove model files' })).toBeFocused();
  await page.getByRole('button', { name: 'Remove model files' }).click();
  await page.getByRole('button', { name: 'Remove files' }).click();
  const after = page.getByRole('heading', { name: 'No model on this device' });
  await expect(after).toBeVisible();
  await expect(after).toBeFocused();
  expect(await page.evaluate(() => localStorage.getItem('localpad-simulated-cache'))).toBeNull();
});

test('device settings unload the model and erase what is kept here', async ({ page }) => {
  await page.goto('/examples/lyra');
  await page.getByRole('button', { name: 'Save agent' }).click();
  await expect(page.getByRole('button', { name: 'Remove from saved' })).toBeVisible();
  await page.getByRole('button', { name: 'Download & run' }).click();
  await expect(page.getByRole('textbox', { name: 'Ask Lyra a question' })).toBeVisible();
  await page.getByRole('contentinfo').getByRole('link', { name: 'Device settings' }).click();
  await expect(page.getByRole('heading', { name: 'The model is running here' })).toBeVisible();
  await page.getByRole('button', { name: 'Unload from memory' }).click();
  await expect(page.getByRole('heading', { name: 'The model is on this device' })).toBeVisible();

  await page.getByRole('button', { name: 'Erase saved' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Erase saved' }).click();
  await expect(page.getByRole('button', { name: 'Erase saved' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Erase recents' })).toBeVisible();

  await page.getByRole('button', { name: 'Erase everything' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Erase everything' }).click();
  await expect(page.getByRole('button', { name: 'Erase recents' })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'No model on this device' })).toBeVisible();
});

test('a browser without WebGPU gets an explanation and a list of what works', async ({ page }) => {
  await page.addInitScript(() => Object.assign(window, { __localpadSim: { unsupported: true } }));
  await page.goto('/device');
  await expect(page.getByRole('heading', { name: 'This browser can’t run agents' })).toBeVisible();
  await expect(page.getByText('Not offered here')).toBeVisible();
  await expect(page.getByText('Write, import and export drafts')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Run Lyra' })).toHaveCount(0);
});

test('no page scrolls sideways on a small phone, even with long names', async ({ page }) => {
  await registry(page, [published(MINT_A, 'W'.repeat(32), 'W'.repeat(60))]);
  await page.setViewportSize({ width: 320, height: 640 });
  for (const path of ['/', '/discover', '/how-it-works', '/device']) {
    await page.goto(path);
    await page.waitForLoadState('networkidle');
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), path).toBeLessThanOrEqual(0);
  }
});
