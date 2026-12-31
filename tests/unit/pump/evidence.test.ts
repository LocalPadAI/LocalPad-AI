import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PUMP_PROGRAM, mayhemState } from '@/lib/pump/create-v2';
import { evaluateCreation, findCreatorEvidence, type RpcTransaction } from '@/server/pump/evidence';
import { decodeBase58, encodeBase58 } from '@/lib/solana/base58';
import type { Rpc } from '@/server/rpc';

/** Real finalized mainnet transactions, recorded with getTransaction. Logs and token balances removed. */
const recorded = (name: string): RpcTransaction => JSON.parse(readFileSync(`tests/fixtures/${name}.json`, 'utf8'));
const reason = (tx: RpcTransaction, mint: string) => { const e = evaluateCreation(tx, mint); return e.status === 'unproven' ? e.reason : e.status; };

const V0_MINT = '9hHkb8oGLbcwWdXAGEAA2tEpkHQxQGWeCiXWe9LFpump';
const V0_CREATOR = 'Gg2nzV6GfAArc1n8JwqnKWU1C73LvUZFvrvej5uNH6YP';
const pumpInstruction = (tx: RpcTransaction) => {
  const { accountKeys, instructions } = tx.transaction.message;
  const keys = [...accountKeys, ...tx.meta!.loadedAddresses!.writable, ...tx.meta!.loadedAddresses!.readonly];
  return instructions.find((i) => keys[i.programIdIndex] === PUMP_PROGRAM)!;
};

describe('creator evidence on recorded transactions', () => {
  it('proves the creator of a v0 create_v2, with accounts from a lookup table', () => {
    expect(evaluateCreation(recorded('create-v2-v0'), V0_MINT)).toMatchObject({ status: 'proven', creator: V0_CREATOR, instruction: 'create_v2', slot: 487987067, mint: V0_MINT });
  });

  it('proves legacy and v1 transactions, and the older create instruction', () => {
    expect(reason(recorded('create-v2-legacy-tx'), 'a2B6Lj89z3PrUV95G46SED8a8wu9VRvyRzKMv26KYNg')).toBe('proven');
    expect(reason(recorded('create-v2-v1'), 'wpWDyZmCMdEmNwMmbvuXwtktJrVF2uDCGwvXi33vx2k')).toBe('proven');
    expect(evaluateCreation(recorded('create-old-instruction'), 'CySkztfbEzJvedYvWbSdWzU8F8sd9TEbHZqhgNpapump')).toMatchObject({ status: 'proven', instruction: 'create' });
  });

  it('refuses a mint created through another program', () => {
    expect(reason(recorded('create-v2-cpi'), 'bFLzL3MT9ffuGNcajAE8wMSBubnFwEYoL7M6dKkpump')).toBe('cpi_creation');
  });

  it('refuses a creator who did not sign', () => {
    expect(reason(recorded('create-v2-other-creator'), '6TS3DEG8CoQQnLNxMGn1o5YN86D1fLYW1N9HMgjuQsty')).toBe('creator_not_signer');
  });

  it('refuses a coin from before Pump recorded creators', () => {
    expect(reason(recorded('create-without-creator'), '61V8vBaqAGMpgDQi4JcAwo1dmBGHsyhzodcPqnEVpump')).toBe('creator_not_recorded');
  });

  it('refuses a transaction that created a different mint', () => {
    expect(reason(recorded('create-v2-v0'), V0_CREATOR)).toBe('no_creation');
  });
});

describe('altered recordings', () => {
  const altered = (change: (tx: RpcTransaction) => void) => { const tx = recorded('create-v2-v0'); change(tx); return reason(tx, V0_MINT); };

  it('needs the official program, a success, both signers and a known version', () => {
    expect(altered((tx) => { tx.transaction.message.accountKeys[13] = V0_CREATOR.replace('G', 'H'); })).toBe('no_creation');
    expect(altered((tx) => { tx.meta!.err = { InstructionError: [2, 'Custom'] }; })).toBe('failed_transaction');
    expect(altered((tx) => { tx.transaction.message.header.numRequiredSignatures = 1; tx.transaction.signatures.pop(); })).toBe('mint_not_signed');
    expect(altered((tx) => { tx.version = 2; })).toBe('unsupported_version');
    expect(altered((tx) => { tx.meta = null; })).toBe('archival_missing');
    expect(altered((tx) => { pumpInstruction(tx).data = encodeBase58(decodeBase58(pumpInstruction(tx).data)!.subarray(0, 40)); })).toBe('unreadable');
  });

  it('refuses a user account that is not a signer, so a named holder proves nothing', () => {
    expect(altered((tx) => { pumpInstruction(tx).accounts[5] = 6; })).toBe('creator_not_signer');
  });
});

describe('finding the creation', () => {
  const tx = recorded('create-v2-v0');
  const signature = tx.transaction.signatures[0]!;
  const rpcOver = (history: Record<string, { signature: string; err: unknown }[]>, transactions: Record<string, unknown> = { [signature]: tx }) => {
    const calls: string[] = [];
    const rpc = (async (method: string, params: [string, { before?: string; limit?: number }]) => {
      calls.push(`${method}:${params[0]}`);
      if (method === 'getTransaction') return transactions[params[0]] ?? null;
      const list = history[params[0]] ?? [];
      const from = params[1].before ? list.findIndex((s) => s.signature === params[1].before) + 1 : 0;
      return list.slice(from, from + params[1].limit!);
    }) as Rpc;
    return { rpc, calls };
  };
  const noise = (n: number) => Array.from({ length: n }, (_, i) => ({ signature: `s${i}`, err: null }));

  it('uses the short history of the creation-only account', async () => {
    const { rpc, calls } = rpcOver({ [await mayhemState(V0_MINT)]: [{ signature, err: null }] });
    expect(await findCreatorEvidence(rpc, V0_MINT)).toMatchObject({ status: 'proven' });
    expect(calls).not.toContain(`getSignaturesForAddress:${V0_MINT}`);
  });

  it('pages back through the mint, past failed attempts', async () => {
    const { rpc } = rpcOver({ [V0_MINT]: [...noise(1500), { signature, err: null }, { signature: 'first-try', err: 'failed' }] });
    expect(await findCreatorEvidence(rpc, V0_MINT)).toMatchObject({ status: 'proven', signature });
  });

  it('gives up with a reason', async () => {
    expect(await findCreatorEvidence(rpcOver({ [V0_MINT]: noise(10_001) }).rpc, V0_MINT)).toMatchObject({ reason: 'history_too_long' });
    expect(await findCreatorEvidence(rpcOver({}).rpc, V0_MINT)).toMatchObject({ reason: 'no_creation' });
    expect(await findCreatorEvidence(rpcOver({ [V0_MINT]: [{ signature, err: null }] }, {}).rpc, V0_MINT)).toMatchObject({ reason: 'archival_missing' });
  });

  it('checks a hinted signature instead of trusting it', async () => {
    const { rpc } = rpcOver({}, { hint: tx });
    expect(await findCreatorEvidence(rpc, V0_CREATOR, 'hint')).toMatchObject({ reason: 'no_creation' });
    expect(await findCreatorEvidence(rpc, V0_MINT, 'hint')).toMatchObject({ status: 'proven' });
  });
});
