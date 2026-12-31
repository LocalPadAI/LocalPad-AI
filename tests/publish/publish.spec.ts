import type { Page } from '@playwright/test';
import { newWallet } from '../unit/server/chain';
import { expect, openDraft, test } from './setup';

const panel = (page: Page) => page.getByRole('region', { name: 'Publish' });
const connect = (page: Page) => panel(page).getByRole('button', { name: 'Pretend Wallet' }).click();
const approve = (page: Page) => panel(page).getByRole('button', { name: 'Approve and publish' }).click();
const alert = (page: Page) => panel(page).getByRole('alert');
const published = (page: Page) => expect(panel(page).getByRole('link', { name: 'Open Lyra' })).toBeVisible();
const PIXELS = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

test('a creator publishes from a draft, and anyone can find and run the agent', async ({ page, chain, wallet, shot }) => {
  const mint = newWallet().address;
  await chain.create(mint, wallet.keys.address);

  await page.goto(`/agent/${mint}?network=devnet`);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('No agent for this mint.');
  await shot('00-unknown');
  await page.getByRole('link', { name: 'Start a draft for it' }).click();
  await page.getByRole('button', { name: /Open Lyra as an example/ }).click();
  await expect(page.getByLabel('Mint address')).toHaveValue(mint);
  await page.getByRole('radio', { name: 'Solana devnet' }).check();
  await page.getByRole('button', { name: 'Teach the agent' }).click();
  await page.getByRole('button', { name: 'Review draft' }).click();
  await expect(panel(page).getByRole('button', { name: 'Pretend Wallet' })).toBeVisible();
  await shot('01-wallet');

  chain.searchMs = process.env.SHOTS ? 6000 : 1500;
  await connect(page);
  await expect(panel(page).getByText('Checking who created this mint')).toBeVisible();
  await shot('02-waiting');
  await expect(panel(page).getByText('Solana devnet, signed by')).toBeVisible();
  chain.searchMs = 0;
  await shot('03-review');
  await approve(page);
  await published(page);
  expect(wallet.asked).toEqual(['connect', 'signIn', 'signMessage']);
  await shot('04-done');

  await panel(page).getByRole('link', { name: 'Open Lyra' }).click();
  await expect(page).toHaveURL(`/agent/${mint}?network=devnet`);
  // The picture of its link, on the network it was published on and nowhere else.
  const picture = await page.request.get(`/agent/${mint}/card?network=devnet`);
  expect([picture.status(), picture.headers()['content-type']]).toEqual([200, 'image/png']);
  expect((await page.request.get(`/agent/${mint}/card`)).status()).toBe(404);
  await page.getByRole('button', { name: 'Start with cached model' }).click();
  const question = page.getByLabel('Ask Lyra a question');
  await question.fill('How much does the dev hold?');
  await question.press('Enter');
  await expect(page.locator('.answer').last()).toHaveAttribute('data-status', 'done');
  await expect(page.locator('.answer-text')).toContainText('5%');
  await expect(page.locator('.answer').getByRole('button', { name: 'Dev wallet' })).toBeVisible();
  await shot('05-agent');

  await page.goto('/discover');
  const row = page.getByRole('listitem').filter({ has: page.getByTitle(mint) });
  await expect(row.getByRole('link', { name: 'Lyra' })).toHaveAttribute('href', `/agent/${mint}?network=devnet`);
  await page.getByRole('searchbox').fill(mint);
  await expect(page).toHaveURL(new RegExp(`q=${mint}`));
  await expect(page.locator('.index-row')).toHaveCount(1);
  await expect(row).toBeVisible();
});

test('a second revision shows what changed before it is approved', async ({ page, chain, wallet, shot }) => {
  const mint = newWallet().address;
  await chain.create(mint, wallet.keys.address);
  await openDraft(page, { mint });
  await connect(page);
  await approve(page);
  await published(page);

  await panel(page).getByRole('button', { name: 'Keep editing' }).click();
  await page.getByRole('button', { name: 'Options for Dev wallet' }).click();
  await page.getByRole('menuitem', { name: 'Edit' }).click();
  await page.getByLabel('Text', { exact: true }).fill('The dev holds 8% of the supply, locked for 12 months.');
  await page.getByRole('button', { name: 'Review draft' }).click();
  await connect(page);
  await expect(panel(page).getByText('Publish revision 2')).toBeVisible();
  const changes = panel(page).locator('.changes');
  await expect(changes).toContainText('One change since revision 1');
  await expect(changes.locator('del')).toContainText('5%');
  await expect(changes.locator('ins')).toContainText('8%');
  await shot('06-changes');
  await approve(page);
  await published(page);
  await expect(panel(page).getByRole('status')).toContainText('Revision 2');
  // The sign-in from the first revision was still good.
  expect(wallet.asked).toEqual(['connect', 'signIn', 'signMessage', 'connect', 'signMessage']);
});

test('closing a wallet request changes nothing and says so', async ({ page, chain, wallet, shot }) => {
  const mint = newWallet().address;
  await chain.create(mint, wallet.keys.address);
  await openDraft(page, { mint });
  wallet.refuse = new Set(['signIn', 'signMessage']);
  await connect(page);
  await expect(alert(page)).toHaveText('You closed the request in your wallet. Nothing was signed.');
  wallet.refuse.delete('signIn');
  await connect(page);
  await approve(page);
  await expect(alert(page)).toHaveText('You closed the request in your wallet. Nothing was signed.');
  await shot('07-rejected');
  expect(await page.request.get(`/api/agents/devnet/${mint}`).then((r) => r.status())).toBe(404);
  await page.reload();
  await expect(page.getByRole('heading', { level: 1, name: 'Review Lyra.' })).toBeVisible();
  await expect(page.getByText(mint)).toBeVisible();
  wallet.refuse.clear();
  await connect(page);
  await approve(page);
  await published(page);
});

test('a wallet that did not create the mint is told who did', async ({ page, chain, wallet, shot }) => {
  const mint = newWallet().address;
  const creator = newWallet().address;
  await chain.create(mint, creator);
  await openDraft(page, { mint });
  await connect(page);
  await expect(alert(page)).toContainText(`This mint was created by ${creator.slice(0, 6)}…${creator.slice(-6)}.`);
  await shot('08-not-creator');
  await expect(panel(page).getByRole('button', { name: 'Approve and publish' })).toHaveCount(0);
  expect(wallet.asked).not.toContain('signMessage');
});

test('one approval survives a failed check and a lost answer', async ({ page, chain, wallet, shot }) => {
  const mint = newWallet().address;
  await chain.create(mint, wallet.keys.address);
  await openDraft(page, { mint });
  await connect(page);
  await expect(panel(page).getByRole('button', { name: 'Approve and publish' })).toBeVisible();
  chain.down = true;
  await approve(page);
  await expect(alert(page)).toHaveText('Solana did not answer. Try again in a moment.');
  await expect(panel(page)).toContainText('You already approved this revision, so your wallet won’t ask again.');
  await shot('09-send-again');
  chain.down = false;
  // This one is published, but the browser never hears about it.
  await page.route('**/api/publications', async (route) => { await route.fetch(); await route.abort(); }, { times: 1 });
  const again = panel(page).getByRole('button', { name: 'Send again' });
  await again.click();
  await expect(alert(page)).toContainText('LocalPad could not be reached.');
  await again.click();
  await published(page);
  expect(wallet.asked.filter((kind) => kind === 'signMessage')).toHaveLength(1);
});

test('an ended sign-in or a newer revision leads back to a fresh review', async ({ page, context, chain, wallet }) => {
  const mint = newWallet().address;
  await chain.create(mint, wallet.keys.address);
  await openDraft(page, { mint });
  await connect(page);
  await expect(panel(page).getByRole('button', { name: 'Approve and publish' })).toBeVisible();
  await context.clearCookies();
  await approve(page);
  await expect(alert(page)).toHaveText('Your sign-in has ended. Sign in with your wallet again.');
  await connect(page);
  await expect(panel(page).getByText('Publish this agent')).toBeVisible();

  const other = await context.newPage();
  await wallet.install(other);
  await openDraft(other, { mint });
  await connect(other);
  await approve(other);
  await published(other);

  await approve(page);
  await expect(alert(page)).toContainText('Revision 1 is already published.');
  await expect(panel(page).getByText('Publish revision 2')).toBeVisible();
  await approve(page);
  await published(page);
});

test('a new token stops at its itemized cost with nothing signed', async ({ page, chain, wallet, shot }) => {
  chain.methods.length = 0;
  await openDraft(page, { image: PIXELS });
  await connect(page);
  const costs = panel(page).locator('.wallet-step .facts');
  await expect(costs).toContainText('Solana network fee');
  await expect(costs.locator('> div').last()).toHaveText(/Total0\.002299175 SOL/);
  await expect(panel(page)).toContainText('your wallet won’t be asked to sign');
  await shot('10-costs');
  expect(chain.methods).toContain('simulateTransaction');
  expect(wallet.asked).toEqual(['connect', 'signIn']);
});

test('a visitor can report a published agent', async ({ page, chain, wallet, shot }) => {
  const mint = newWallet().address;
  await chain.create(mint, wallet.keys.address);
  await openDraft(page, { mint });
  await connect(page);
  await approve(page);
  await published(page);
  await page.goto(`/agent/${mint}?network=devnet`);
  await page.getByRole('button', { name: 'Report this agent' }).click();
  const dialog = page.getByRole('dialog', { name: 'Report Lyra' });
  await dialog.getByLabel('Tries to trick people out of money').check();
  await dialog.getByLabel('Details, if they help').fill('It asks for a seed phrase.');
  await shot('11-report');
  await dialog.getByRole('button', { name: 'Send report' }).click();
  await expect(dialog.getByText('Thank you. The report was received.')).toBeVisible();
  await shot('12-reported');
});
