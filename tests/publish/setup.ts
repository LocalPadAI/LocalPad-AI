import { createServer } from 'node:http';
import { mkdir, readFile } from 'node:fs/promises';
import { test as base, expect, type Page } from '@playwright/test';
import { createSignInMessage } from '@solana/wallet-standard-util';
import { FakeNet, newWallet, type TestWallet } from '../unit/server/chain';
import { attachSignature, parseTransaction } from '../../src/lib/pump/transaction';
import { RPC_URL } from './addresses';

/** The pretend chain, answering the dev server over HTTP. */
class Chain extends FakeNet {
  down = false;
  /** How long a creator search takes. The public node needs about 13 seconds. */
  searchMs = 0;

  async listen() {
    const server = createServer(async (request, response) => {
      const chunks: Buffer[] = [];
      for await (const chunk of request) chunks.push(chunk as Buffer);
      const { method, params } = JSON.parse(Buffer.concat(chunks).toString()) as { method: string; params: unknown[] };
      this.methods.push(method);
      if (method === 'getSignaturesForAddress' && this.searchMs) await new Promise((r) => setTimeout(r, this.searchMs));
      const body = this.down ? { error: { code: -32000, message: 'down' } } : await this.rpc(method, params).then((result) => ({ result }), (e: Error) => ({ error: { code: -32601, message: e.message } }));
      response.setHeader('content-type', 'application/json').end(JSON.stringify({ jsonrpc: '2.0', id: 1, ...body }));
    });
    const { hostname, port } = new URL(RPC_URL);
    await new Promise<void>((resolve, reject) => server.once('error', reject).listen(Number(port), hostname, resolve));
    return server;
  }
}

type Asked = 'connect' | 'signIn' | 'signMessage' | 'signTransaction';
/** A Wallet Standard wallet in the page whose throwaway key stays in this process. */
export class PretendWallet {
  keys: TestWallet = newWallet();
  asked: Asked[] = [];
  refuse = new Set<Asked>();
  /** Only the launch cases may sign and send. Everywhere else a transaction fails the case. */
  launches = false;

  private answer = (kind: Asked, payload: unknown) => {
    this.asked.push(kind);
    if (this.refuse.has(kind)) return null;
    if (kind === 'connect') return { address: this.keys.address, publicKey: [...this.keys.publicKey] };
    if (kind === 'signTransaction') {
      const wire = Uint8Array.from(payload as number[]);
      return { signedTransaction: [...attachSignature(wire, this.keys.address, this.keys.sign(parseTransaction(wire).message))] };
    }
    const message = kind === 'signIn' ? createSignInMessage(payload as Parameters<typeof createSignInMessage>[0]) : Uint8Array.from(payload as number[]);
    return { signedMessage: [...message], signature: [...this.keys.sign(message)] };
  };

  async install(page: Page) {
    await page.exposeFunction('pretendWallet', this.answer);
    await page.addInitScript(() => {
      type Answer = { address: string; publicKey: number[]; signedMessage: number[]; signature: number[]; signedTransaction: number[] };
      const ask = async (kind: string, payload?: unknown) => {
        const answer = await (window as unknown as { pretendWallet: (kind: string, payload?: unknown) => Promise<Answer | null> }).pretendWallet(kind, payload);
        if (!answer) throw Object.assign(new Error('User rejected the request.'), { code: 4001 });
        return answer;
      };
      const chains = ['solana:mainnet', 'solana:devnet'];
      let account: object;
      const signed = (a: Answer) => [{ account, signedMessage: Uint8Array.from(a.signedMessage), signature: Uint8Array.from(a.signature) }];
      const wallet = {
        version: '1.0.0', name: 'Pretend Wallet', chains, accounts: [],
        icon: `data:image/svg+xml;base64,${btoa('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 26 26"><rect width="26" height="26" fill="#6d5bd0"/><path d="M7 9h12v8H7z" fill="none" stroke="#fff" stroke-width="2"/></svg>')}`,
        features: {
          'standard:connect': { version: '1.0.0', connect: async () => { const a = await ask('connect'); account = { address: a.address, publicKey: Uint8Array.from(a.publicKey), chains, features: [] }; return { accounts: [account] }; } },
          'solana:signIn': { version: '1.0.0', signIn: async (input: unknown) => signed(await ask('signIn', input)) },
          'solana:signMessage': { version: '1.0.0', signMessage: async (input: { message: Uint8Array }) => signed(await ask('signMessage', [...input.message])) },
          'solana:signTransaction': { version: '1.0.0', supportedTransactionVersions: ['legacy', 0], signTransaction: async (input: { transaction: Uint8Array }) => [{ signedTransaction: Uint8Array.from((await ask('signTransaction', [...input.transaction])).signedTransaction) }] },
        },
      };
      const register = (api: { register: (w: unknown) => void }) => api.register(wallet);
      window.addEventListener('wallet-standard:app-ready', (e) => register((e as CustomEvent).detail));
      window.dispatchEvent(new CustomEvent('wallet-standard:register-wallet', { detail: register }));
    });
  }
}

export const test = base.extend<{ wallet: PretendWallet; shot: (name: string) => Promise<void> }, { chain: Chain }>({
  chain: [async ({}, provide) => {
    const chain = new Chain();
    const server = await chain.listen();
    await provide(chain);
    server.closeAllConnections();
    server.close();
  }, { scope: 'worker' }],
  wallet: async ({ page, context, chain }, provide, { testId }) => {
    // Each case is its own caller, or the rate limits would see one very busy visitor.
    await context.setExtraHTTPHeaders({ 'x-forwarded-for': testId });
    chain.down = false;
    chain.searchMs = 0;
    chain.fate = 'land';
    chain.methods.length = 0;
    chain.sent.length = 0;
    const wallet = new PretendWallet();
    await wallet.install(page);
    await page.addInitScript(() => localStorage.setItem('localpad-simulated-cache', 'Qwen3-0.6B-q4f32_1-MLC'));
    await provide(wallet);
    if (wallet.launches) return;
    expect(wallet.asked).not.toContain('signTransaction');
    expect(chain.methods).not.toContain('sendTransaction');
  },
  shot: async ({ page }, provide) => {
    const dir = process.env.SHOTS;
    await provide(async (name) => {
      if (!dir) return;
      await mkdir(dir, { recursive: true });
      const before = page.viewportSize();
      for (const [width, height] of [[1440, 960], [390, 844]] as const) {
        await page.setViewportSize({ width, height });
        const step = page.locator('.wallet-step');
        if (await step.count()) await step.evaluate((e) => e.scrollIntoView({ block: 'center' }));
        await page.waitForTimeout(500);
        await page.screenshot({ path: `${dir}/${name}-${width}.png` });
      }
      if (before) await page.setViewportSize(before);
    });
  },
});
export { expect };

/** Lyra as an exported devnet draft, opened through Import draft and taken to the review step. */
export async function openDraft(page: Page, from: { mint: string } | { image: string }) {
  const { name, symbol, role, instructions, starterPrompts, knowledge, capabilities, runtimeProfile } = JSON.parse(await readFile('src/fixtures/lyra.json', 'utf8')) as Record<string, unknown>;
  const file = {
    format: 'localpad-draft/1', exportedAt: new Date().toISOString(), image: 'image' in from ? from.image : null,
    draft: {
      target: 'mint' in from ? { kind: 'existing', network: 'devnet', mint: from.mint } : { kind: 'new' }, network: 'devnet',
      description: 'A small writing club.', links: { website: '', x: '', telegram: '' },
      manifest: { schemaVersion: 1, revision: 1, network: 'fixture', mint: null, creator: null, name, symbol, role, instructions, starterPrompts, knowledge, capabilities, runtimeProfile },
    },
  };
  await page.goto('/create');
  await page.locator('input[type=file]').setInputFiles({ name: 'lyra.localpad.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(file)) });
  await page.getByRole('button', { name: 'Review draft' }).click();
}
