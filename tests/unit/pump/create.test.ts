import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import { budgetInstructions, maxPrice, MAX_PRIORITY_LAMPORTS, priorityLamports } from '@/lib/pump/budget';
import { inspectCreateV2 } from '@/lib/pump/inspect';
import { buildCreateV2 } from '@/server/pump/create';
import { newWallet } from '../server/chain';

// Development packages: the app itself no longer loads them.
const require = createRequire(import.meta.url);
const { PUMP_SDK } = require('@pump-fun/pump-sdk') as typeof import('@pump-fun/pump-sdk');
const { ComputeBudgetProgram, PublicKey, Transaction } = require('@solana/web3.js') as typeof import('@solana/web3.js');

describe('buildCreateV2', () => {
  it.each([null, { units: 250_000, price: 12_345n }])('holds the same instructions as the official SDK, budget %o', async (budget) => {
    const [user, mint, blockhash] = [newWallet().address, newWallet().address, newWallet().address];
    const fields = { name: 'Lýra 星', symbol: 'LYRA', uri: 'https://localpad.test/api/content/abc' };
    const wire = await buildCreateV2({ mint, user, blockhash, budget, ...fields });
    const ours = Transaction.from(wire);
    const official = await PUMP_SDK.createV2Instruction({
      mint: new PublicKey(mint), creator: new PublicKey(user), user: new PublicKey(user), ...fields, mayhemMode: false, cashback: false, holderReward: false,
    });
    const create = ours.instructions.at(-1)!;
    expect(create.programId.toBase58()).toBe(official.programId.toBase58());
    expect(create.data.toString('hex')).toBe(official.data.toString('hex'));
    expect(create.keys.map((k) => k.pubkey.toBase58())).toEqual(official.keys.map((k) => k.pubkey.toBase58()));
    // The mint signs and the wallet pays wherever they appear, so those flags are wider in a compiled message.
    official.keys.forEach((k, i) => { if (k.isWritable) expect(create.keys[i]!.isWritable).toBe(true); if (k.isSigner) expect(create.keys[i]!.isSigner).toBe(true); });
    expect(ours.feePayer!.toBase58()).toBe(user);
    expect(ours.recentBlockhash).toBe(blockhash);
    expect(await inspectCreateV2(wire, { mint, user, creator: user, ...fields })).toMatchObject({ ok: true, problems: [] });
    if (!budget) return expect(ours.instructions).toHaveLength(1);
    const theirs = [ComputeBudgetProgram.setComputeUnitLimit({ units: budget.units }), ComputeBudgetProgram.setComputeUnitPrice({ microLamports: budget.price })];
    expect(budgetInstructions(budget).map((i) => Buffer.from(i.data).toString('hex'))).toEqual(theirs.map((i) => i.data.toString('hex')));
  });

  it('never prices a launch above the limit', () => {
    for (const units of [1, 77_777, 200_000, 400_000]) expect(priorityLamports({ units, price: maxPrice(units) })).toBeLessThanOrEqual(MAX_PRIORITY_LAMPORTS);
  });
});
