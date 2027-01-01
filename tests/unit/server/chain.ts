import { generateKeyPairSync, sign as edSign } from 'node:crypto';
import { fromBase64 } from '@/lib/pump/bytes';
import { PUMP_PROGRAM, TOKEN_2022_PROGRAM, mayhemState } from '@/lib/pump/create-v2';
import { parseTransaction } from '@/lib/pump/transaction';
import { encodeBase58 } from '@/lib/solana/base58';
import { buildCreateV2 } from '@/server/pump/create';
import type { RpcTransaction } from '@/server/pump/evidence';

/* A pretend Solana, shared by the unit tests and tests/publish. It has no route handlers, so it can run on its own. */
export const RPC = 'https://rpc.test/';
export const STORE = 'https://store.test/files';

/** A throwaway key made for this test run. It never holds funds and never leaves the process. */
export function newWallet() {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const raw = new Uint8Array(publicKey.export({ format: 'der', type: 'spki' }).subarray(-32));
  return { address: encodeBase58(raw), publicKey: raw, sign: (message: Uint8Array) => new Uint8Array(edSign(null, message, privateKey)) };
}
export type TestWallet = ReturnType<typeof newWallet>;

/** One billion tokens with 6 decimals and no authorities, as a plain 82-byte mint. */
const MINT_DATA = (() => {
  const data = Buffer.alloc(82);
  data.writeBigUInt64LE(1_000_000_000_000_000n, 36);
  data.set([6, 1], 44);
  return data.toString('base64');
})();

/** A chain that answers the few RPC methods LocalPad calls, plus the file store. */
export class FakeNet {
  creations = new Map<string, RpcTransaction>();
  files = new Map<string, Uint8Array>();
  blockHeight = 1000;
  storageDown = false;
  simulationError: unknown = null;
  pumpDeployed = true;
  methods: string[] = [];
  /** What happens to a sent transaction: it lands, disappears, is refused by the node, or lands and fails. */
  fate: 'land' | 'drop' | 'refuse' | 'fail' = 'land';
  sent: string[] = [];
  statuses = new Map<string, { err: unknown; confirmationStatus: string }>();

  fetch = async (input: string | URL | Request, init: RequestInit = {}): Promise<Response> => {
    const url = String(input);
    if (url === RPC) {
      const { method, params } = JSON.parse(String(init.body)) as { method: string; params: unknown[] };
      this.methods.push(method);
      return Response.json({ jsonrpc: '2.0', id: 1, result: await this.rpc(method, params) });
    }
    if (url.startsWith(`${STORE}/`)) {
      if (this.storageDown) return new Response(null, { status: 503 });
      if (new Headers(init.headers).get('authorization') !== 'Bearer test-token') return new Response(null, { status: 401 });
      const digest = url.slice(STORE.length + 1);
      if (init.method === 'PUT') { this.files.set(digest, new Uint8Array(init.body as Uint8Array)); return new Response(null, { status: 201 }); }
      const file = this.files.get(digest);
      return file ? new Response(file as BodyInit) : new Response(null, { status: 404 });
    }
    throw new Error(`Unexpected request to ${url}`);
  };

  async rpc(method: string, params: unknown[]): Promise<unknown> {
    const account = (address: string) => {
      if (address === PUMP_PROGRAM || address === TOKEN_2022_PROGRAM) return this.pumpDeployed ? { executable: true, owner: 'loader', data: ['', 'base64'], lamports: 1 } : null;
      return this.creations.has(address) ? { executable: false, owner: TOKEN_2022_PROGRAM, data: [MINT_DATA, 'base64'], lamports: 1 } : null;
    };
    switch (method) {
      case 'getBlockHeight': return this.blockHeight;
      case 'getEpochInfo': return { blockHeight: this.blockHeight, absoluteSlot: this.blockHeight + 10 };
      case 'getRecentPrioritizationFees': return [{ slot: 1, prioritizationFee: 0 }, { slot: 2, prioritizationFee: 400 }];
      case 'getSignatureStatuses': return { value: (params[0] as string[]).map((s) => this.statuses.get(s) ?? null) };
      case 'sendTransaction': {
        const wire = fromBase64(params[0] as string)!;
        const t = parseTransaction(wire);
        this.sent.push(params[0] as string);
        if (this.fate === 'refuse') throw new Error('Transaction simulation failed');
        const id = encodeBase58(t.signatures[0]!);
        if (this.fate === 'fail') this.statuses.set(id, { err: { InstructionError: [2, { Custom: 1 }] }, confirmationStatus: 'finalized' });
        if (this.fate === 'land') {
          const tx = finalized(wire);
          tx.transaction.signatures = t.signatures.map((s) => encodeBase58(s));
          this.creations.set(t.keys[1]!, tx);
        }
        return id;
      }
      case 'getLatestBlockhash': return { value: { blockhash: newWallet().address, lastValidBlockHeight: this.blockHeight + 150 } };
      case 'getAccountInfo': return { value: account(params[0] as string) };
      case 'getMultipleAccounts': return { context: { slot: 7 }, value: (params[0] as string[]).map(account) };
      case 'getSignaturesForAddress':
        for (const [mint, tx] of this.creations) if (params[0] === mint || params[0] === await mayhemState(mint)) return [{ signature: tx.transaction.signatures[0], err: tx.meta?.err ?? null }];
        return [];
      case 'getTransaction': return [...this.creations.values()].find((t) => t.transaction.signatures[0] === params[0]) ?? null;
      case 'simulateTransaction': {
        const { keys } = parseTransaction(fromBase64(params[0] as string)!);
        const before = keys.map((_, i) => (i === 0 ? 50_000_000 : 0));
        const deposits = keys.map((_, i): number => (i === 1 ? 1_429_125 : i === 2 ? 860_050 : 0));
        const spent = 10_000 + deposits.reduce((a, b) => a + b, 0);
        return { context: { slot: 7 }, value: { err: this.simulationError, unitsConsumed: 120_000, fee: 10_000, preBalances: before, postBalances: before.map((b, i) => (i === 0 ? b - spent : b + deposits[i]!)) } };
      }
      default: throw new Error(`Unexpected RPC method ${method}`);
    }
  }

  /** Records a finalized create_v2 as getTransaction would return it. */
  async create(mint: string, user: string, fields: { name?: string; symbol?: string; uri?: string } = {}): Promise<RpcTransaction> {
    const wire = await buildCreateV2({ mint, user, name: 'Lyra', symbol: 'LYRA', uri: 'https://localpad.test/x', ...fields, blockhash: newWallet().address });
    const tx = finalized(wire);
    this.creations.set(mint, tx);
    return tx;
  }
}

export function finalized(wire: Uint8Array): RpcTransaction {
  const t = parseTransaction(wire);
  const signature = () => encodeBase58(crypto.getRandomValues(new Uint8Array(64)));
  return {
    slot: 42, blockTime: 1_798_675_430, version: 'legacy', meta: { err: null, innerInstructions: [], loadedAddresses: { writable: [], readonly: [] } },
    transaction: {
      signatures: t.signatures.map(signature),
      message: {
        accountKeys: t.keys, header: { numRequiredSignatures: t.header.signers },
        instructions: t.instructions.map((i) => ({ programIdIndex: t.keys.indexOf(i.program), accounts: i.accounts, data: encodeBase58(i.data) })),
      },
    },
  };
}
