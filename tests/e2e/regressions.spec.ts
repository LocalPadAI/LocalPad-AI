/** One test for each fault that a review of the whole code found. */
import { expect, test, type Page } from '@playwright/test';
import { PretendWallet } from '../publish/setup';

const MODEL = 'Qwen3-0.6B-q4f32_1-MLC';
const MINT = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
const openLyra = async (page: Page) => { await page.goto('/create'); await page.getByRole('button', { name: /Open Lyra as an example/ }).click(); await expect(page.getByRole('heading', { level: 1, name: 'Teach Lyra.' })).toBeVisible(); };

test('two tabs: an edit survives a step change in the other tab', async ({ page, context }) => {
  await openLyra(page);
  const other = await context.newPage();
  await other.goto(page.url());
  await expect(other.getByLabel('Instructions')).toBeVisible();
  await page.bringToFront();
  await page.getByLabel('Instructions').fill('An hour of work.');
  await expect(page.getByText('Saved on this device')).toBeVisible();
  await other.bringToFront();
  await other.getByRole('button', { name: 'Review draft' }).click();
  await expect(other.getByRole('heading', { level: 1, name: 'Review Lyra.' })).toBeVisible();
  await other.waitForTimeout(700);
  await page.reload();
  await page.goto(page.url().replace(/step=\d/, 'step=2'));
  await expect(page.getByLabel('Instructions')).toHaveValue('An hour of work.', { timeout: 3000 });
});

test('removing a prompt keeps keyboard focus on the page', async ({ page }) => {
  await openLyra(page);
  const n = await page.getByRole('button', { name: /^Remove prompt/ }).count();
  await page.getByRole('button', { name: `Remove prompt ${n}` }).focus();
  await page.keyboard.press('Enter');
  await page.waitForTimeout(200);
  expect(await page.evaluate(() => document.activeElement?.tagName)).not.toBe('BODY');
});

test('the chat is not called saved after more was asked', async ({ page }) => {
  await page.addInitScript((id) => localStorage.setItem('localpad-simulated-cache', id), MODEL);
  await page.goto('/examples/lyra');
  await page.getByRole('button', { name: 'Start on this device' }).click();
  const q = page.getByLabel('Ask Lyra a question');
  await q.fill('How much does the dev hold?'); await q.press('Enter');
  await expect(page.locator('.answer').last()).toHaveAttribute('data-status', 'done');
  await page.getByRole('button', { name: 'Save chat' }).click();
  await expect(page.getByText('This conversation is saved in this browser.')).toBeVisible();
  await q.fill('Who can mint more tokens?'); await q.press('Enter');
  await expect(page.locator('.answer')).toHaveCount(2);
  await expect(page.locator('.answer').last()).toHaveAttribute('data-status', 'done');
  await expect(page.getByText('This conversation is saved in this browser.')).toHaveCount(0, { timeout: 2000 });
});

test('Save agent says so when storage is blocked', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(() => { IDBFactory.prototype.open = () => { throw new DOMException('blocked', 'SecurityError'); }; });
  await page.goto('/examples/lyra');
  await page.getByRole('button', { name: 'Save agent' }).click();
  await expect(page.getByText('This browser is blocking storage')).toBeVisible();
  expect(errors).toEqual([]);
});

test('a removed agent in Saved is called removed', async ({ page }) => {
  await page.route(/\/api\/agents\/mainnet-beta\//, (r) => r.fulfill({ status: 410, json: { error: 'delisted', message: 'This agent was removed from LocalPad.' } }));
  await page.goto('/discover?view=saved');
  await expect(page.getByText('You haven’t saved an agent yet')).toBeVisible();
  await page.evaluate((key) => new Promise<void>((resolve, reject) => {
    const open = indexedDB.open('localpad');
    open.onsuccess = () => { const tx = open.result.transaction('saved', 'readwrite'); tx.objectStore('saved').put({ key, at: Date.now() }); tx.oncomplete = () => { open.result.close(); resolve(); }; tx.onerror = () => reject(tx.error); };
  }), `mainnet-beta:${MINT}`).catch(async () => { throw new Error('store missing'); });
  await page.reload();
  await expect(page.locator('.index-row')).toHaveCount(1);
  await expect(page.getByText('This agent is no longer listed.')).toBeVisible({ timeout: 2000 });
});

test('choosing a wallet moves focus to the next step', async ({ page }) => {
  const wallet = new PretendWallet(); await wallet.install(page);
  const mint = MINT; const creator = wallet.keys.address;
  await page.route('**/api/config', (r) => r.fulfill({ json: { publish: true, launch: false, broadcast: false, registry: true, rpc: { devnet: true, 'mainnet-beta': true } } }));
  await page.route('**/api/auth/session', (r) => r.fulfill({ json: { session: { address: creator, network: 'mainnet-beta', expiresAt: new Date(Date.now() + 1e6).toISOString() } } }));
  await page.route('**/creator', (r) => r.fulfill({ json: { status: 'proven', mint, creator, signature: 'x', slot: 1, createdAt: null, instruction: 'create_v2', name: 'Lyra', symbol: 'LYRA', uri: '' } }));
  await page.route(/\/api\/agents\/mainnet-beta\//, (r) => r.fulfill({ status: 404, json: { error: 'not_registered', message: '' } }));
  await page.goto(`/create?mint=${mint}`);
  await page.getByRole('button', { name: /Open Lyra as an example/ }).click();
  await page.getByRole('button', { name: 'Teach the agent' }).click();
  await page.getByRole('button', { name: 'Review draft' }).click();
  await page.getByRole('button', { name: 'Pretend Wallet' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: 'Approve and publish' })).toBeVisible();
  await page.waitForTimeout(200);
  expect(await page.evaluate(() => document.activeElement?.tagName)).not.toBe('BODY');
});

test('a creation the search missed can be named by its transaction', async ({ page }) => {
  const wallet = new PretendWallet(); await wallet.install(page);
  const creator = wallet.keys.address; const signature = '5'.repeat(88);
  const asked: (string | null)[] = [];
  await page.route('**/api/config', (r) => r.fulfill({ json: { publish: true, launch: false, broadcast: false, registry: true, rpc: { devnet: true, 'mainnet-beta': true } } }));
  await page.route('**/api/auth/session', (r) => r.fulfill({ json: { session: { address: creator, network: 'mainnet-beta', expiresAt: new Date(Date.now() + 1e6).toISOString() } } }));
  await page.route(/\/creator(\?|$)/, (r) => {
    const claimed = new URL(r.request().url()).searchParams.get('signature');
    asked.push(claimed);
    return r.fulfill({ json: claimed ? { status: 'proven', mint: MINT, creator, signature, slot: 1, createdAt: null, instruction: 'create_v2', name: 'Lyra', symbol: 'LYRA', uri: '' } : { status: 'unproven', reason: 'history_too_long', message: 'This mint has too much history to search.' } });
  });
  await page.route(/\/api\/agents\/mainnet-beta\//, (r) => r.fulfill({ status: 404, json: { error: 'not_registered', message: '' } }));
  await page.goto(`/create?mint=${MINT}`);
  await page.getByRole('button', { name: /Open Lyra as an example/ }).click();
  await page.getByRole('button', { name: 'Teach the agent' }).click();
  await page.getByRole('button', { name: 'Review draft' }).click();
  await page.getByRole('button', { name: 'Pretend Wallet' }).click();
  await page.getByLabel('Creation transaction').fill(signature);
  await page.getByRole('button', { name: 'Pretend Wallet' }).click();
  await expect(page.getByRole('button', { name: 'Approve and publish' })).toBeVisible();
  expect(asked).toEqual([null, signature]);
});

test('a double click starts one draft', async ({ page }) => {
  await page.goto('/create');
  await page.getByRole('button', { name: /Blank agent/ }).dblclick();
  await page.waitForTimeout(800);
  await page.goto('/create');
  await expect(page.locator('.draft-list li').first()).toBeVisible();
  expect(await page.locator('.draft-list li').count()).toBe(1);
});

test('the website is not listed as public when it is never sent', async ({ page }) => {
  await openLyra(page);
  await page.goto(page.url().replace(/step=\d/, 'step=1'));
  await page.getByLabel('Website').fill('https://my-club.example');
  await page.getByLabel('Website').blur();
  await expect(page.getByText('Saved on this device')).toBeVisible();
  await page.goto(page.url().replace(/step=\d/, 'step=3'));
  await expect(page.getByText('This is what would become public. Publishing isn’t open yet.')).toBeVisible();
  await expect(page.getByText('https://my-club.example/')).toHaveCount(0, { timeout: 1500 });
});
