import { createPrivateKey, sign } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { encodeBase58 } from '../../src/lib/solana/base58';
import { PretendWallet, openDraft } from '../publish/setup';

const PIXELS = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

/** A test-network key in the format of `solana-keygen`. Never use one that holds real SOL. */
function testKey(file: string) {
  const bytes = Uint8Array.from(JSON.parse(readFileSync(file, 'utf8')) as number[]);
  const key = createPrivateKey({ key: Buffer.concat([Buffer.from('302e020100300506032b657004220420', 'hex'), bytes.subarray(0, 32)]), format: 'der', type: 'pkcs8' });
  const publicKey = bytes.slice(32);
  return { address: encodeBase58(publicKey), publicKey, sign: (message: Uint8Array) => new Uint8Array(sign(null, message, key)) };
}

test('a token is launched, its agent is published, changed and checked by the independent verifier', async ({ page, baseURL }) => {
  const wallet = new PretendWallet();
  wallet.keys = testKey(process.env.REHEARSAL_WALLET!);
  await wallet.install(page);
  await page.addInitScript(() => localStorage.setItem('localpad-simulated-cache', 'Qwen3-0.6B-q4f32_1-MLC'));
  const panel = page.getByRole('region', { name: 'Publish' });
  const connect = () => panel.getByRole('button', { name: 'Pretend Wallet' }).click();

  await openDraft(page, { image: PIXELS });
  await connect();
  await panel.getByRole('button', { name: 'Test the launch' }).click();
  await expect(panel.locator('.costs')).toContainText('Solana network fee');
  console.log((await panel.locator('.costs').innerText()).replaceAll('\n', '  '));
  const started = Date.now();
  await panel.getByRole('button', { name: 'Create $LYRA' }).click();
  await expect(panel.getByText('Lyra is on its way')).toBeVisible();
  const mint = await panel.locator('.digest').last().innerText();
  await expect(panel.getByText('Publish this agent')).toBeVisible();
  console.log(`Mint ${mint}, final after ${Math.round((Date.now() - started) / 1000)} seconds`);
  await panel.getByRole('button', { name: 'Approve and publish' }).click();
  await expect(panel.getByRole('link', { name: 'Open Lyra' })).toBeVisible();

  await panel.getByRole('button', { name: 'Keep editing' }).click();
  await page.getByRole('button', { name: 'Options for Dev wallet' }).click();
  await page.getByRole('menuitem', { name: 'Edit' }).click();
  await page.getByLabel('Text', { exact: true }).fill('The dev holds 8% of the supply, locked for 12 months.');
  await page.getByRole('button', { name: 'Review draft' }).click();
  await connect();
  await panel.getByRole('button', { name: 'Approve and publish' }).click();
  await expect(panel.getByRole('status')).toContainText('Revision 2');
  expect(wallet.asked).toEqual(['connect', 'signIn', 'signTransaction', 'signMessage', 'connect', 'signMessage']);

  const verdict = execFileSync(process.execPath, ['scripts/verify-publication.mjs', baseURL!, 'devnet', mint], { encoding: 'utf8' });
  console.log(verdict.trim());

  await page.goto(`/agent/${mint}?network=devnet`);
  await page.getByRole('button', { name: 'Start on this device' }).click();
  const question = page.getByLabel('Ask Lyra a question');
  await question.fill('How much does the dev hold?');
  await question.press('Enter');
  await expect(page.locator('.answer-text')).toContainText('8%');
});
