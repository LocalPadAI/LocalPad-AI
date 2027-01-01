import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import type { AddressLookupTableAccount as LookupTable, TransactionInstruction } from '@solana/web3.js';
import { describe, expect, it } from 'vitest';
import { concat, fromBase64 } from '@/lib/pump/bytes';
import { createLimitProblems, createV2Accounts } from '@/lib/pump/create-v2';
import { inspectCreateV2 } from '@/lib/pump/inspect';
import { createMintKey } from '@/lib/pump/mint-key';
import { isOnCurve, programAddress } from '@/lib/pump/pda';
import { attachSignature, parseTransaction, sameMessage, transactionId } from '@/lib/pump/transaction';
import { buildCreateV2 } from '@/server/pump/create';
import { newWallet } from '../server/harness';

const require = createRequire(import.meta.url);
const { PUMP_SDK, PUMP_PROGRAM_ID } = require('@pump-fun/pump-sdk') as typeof import('@pump-fun/pump-sdk');
const { AddressLookupTableAccount, ComputeBudgetProgram, PublicKey, SystemProgram, TransactionMessage } = require('@solana/web3.js') as typeof import('@solana/web3.js');

const user = newWallet().address;
const mint = newWallet().address;
const blockhash = newWallet().address;
const reviewed = { mint, user, creator: user, name: 'Lyra', symbol: 'LYRA', uri: 'https://localpad.test/api/content/abc' };
const key = (a: string) => new PublicKey(a);
type Options = Parameters<typeof PUMP_SDK.createV2Instruction>[0];

const creation = (changes: Partial<Options> = {}) => PUMP_SDK.createV2Instruction({
  mint: key(mint), name: reviewed.name, symbol: reviewed.symbol, uri: reviewed.uri, creator: key(user), user: key(user), mayhemMode: false, ...changes,
});
function compile(instructions: TransactionInstruction[], { payer = user, version = 'legacy' as 'legacy' | 0, tables = [] as LookupTable[] } = {}) {
  const message = new TransactionMessage({ payerKey: key(payer), recentBlockhash: blockhash, instructions });
  const m = version === 0 ? message.compileToV0Message(tables) : message.compileToLegacyMessage();
  return concat(Uint8Array.of(m.header.numRequiredSignatures), new Uint8Array(64 * m.header.numRequiredSignatures), m.serialize());
}
const inspect = async (instructions: TransactionInstruction[], options?: Parameters<typeof compile>[1]) => inspectCreateV2(compile(instructions, options), reviewed);
const transfer = () => SystemProgram.transfer({ fromPubkey: key(user), toPubkey: key(newWallet().address), lamports: 1 });

describe('inspectCreateV2', () => {
  it('accepts what the server builds, as legacy and v0', async () => {
    const wire = await buildCreateV2({ ...reviewed, blockhash });
    expect(wire.length).toBeLessThanOrEqual(1232);
    expect(await inspectCreateV2(wire, reviewed)).toMatchObject({ ok: true, problems: [], summary: { feePayer: user, mint, creator: user, name: 'Lyra', blockhash, signers: [user, mint] } });
    expect(await inspect([await creation()], { version: 0 })).toMatchObject({ ok: true, problems: [] });
  });

  it('accepts the transaction that mainnet simulated successfully', async () => {
    const sim = JSON.parse(readFileSync('tests/fixtures/create-v2-simulation.json', 'utf8'));
    expect(sim.result.value.err).toBeNull();
    expect(await inspectCreateV2(fromBase64(sim.transaction)!, { ...sim, creator: sim.user })).toMatchObject({ ok: true, problems: [] });
  });

  it('refuses a transfer, before or after the creation', async () => {
    for (const list of [[transfer(), await creation()], [await creation(), transfer()]]) {
      const { ok, problems } = await inspect(list);
      expect(ok).toBe(false);
      expect(problems.join()).toMatch(/does more than create[\s\S]*another program: 1{32}/);
    }
    expect(await inspect([transfer()])).toMatchObject({ ok: false, summary: null });
  });

  it('refuses any other instruction, even a harmless one or a second Pump call', async () => {
    expect((await inspect([await creation(), await creation()])).ok).toBe(false);
  });

  it('allows a small priority fee in front and nothing else from that program', async () => {
    const budget = (units: number, microLamports: number) => [ComputeBudgetProgram.setComputeUnitLimit({ units }), ComputeBudgetProgram.setComputeUnitPrice({ microLamports })];
    const [limit, price] = budget(300_000, 1000) as [TransactionInstruction, TransactionInstruction];
    expect(await inspect([limit, price, await creation()])).toMatchObject({ ok: true, problems: [] });
    expect((await inspect([...budget(300_000, 4_000_000), await creation()])).problems).toEqual(['The priority fee is higher than LocalPad allows']);
    expect((await inspect([...budget(1_400_000, 1), await creation()])).problems).toEqual(['The priority fee is higher than LocalPad allows']);
    for (const list of [[limit, await creation()], [price, limit, await creation()], [limit, price, limit, await creation()], [limit, price, transfer(), await creation()], [await creation(), limit, price]]) {
      expect((await inspect(list)).ok).toBe(false);
    }
  });

  it.each([
    ['Mayhem mode', { mayhemMode: true }], ['Cashback', { cashback: true }], ['Holder rewards', { holderReward: true }],
  ] as const)('refuses %s', async (label, change) => {
    const { ok, problems } = await inspect([await creation(change)]);
    expect(ok).toBe(false);
    expect(problems.join()).toContain(label);
  });

  it('refuses another quote mint', async () => {
    expect((await inspect([await creation({ quoteMint: key('EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v') })])).ok).toBe(false);
  });

  it('refuses another fee payer, signer or creator', async () => {
    const other = newWallet().address;
    expect((await inspect([await creation()], { payer: other })).problems.join()).toMatch(/pay the fee[\s\S]*signers are not exactly/);
    expect((await inspect([await creation({ creator: key(other) })])).problems).toEqual(['The creator is not the one you reviewed']);
    expect((await inspect([await creation({ user: key(other) })])).ok).toBe(false);
  });

  it('refuses text that differs from the review, including invisible differences', async () => {
    expect((await inspect([await creation({ name: 'Lyrа' })])).problems).toContain('The name is not the one you reviewed');
    expect((await inspect([await creation({ name: '\ufeffLyra' })])).problems).toContain('The name is not the one you reviewed');
    expect((await inspect([await creation({ uri: 'https://evil.test' })])).problems).toEqual(['The metadata link is not the one you reviewed']);
  });

  it('refuses a swapped account, extra accounts and extra data', async () => {
    const swapped = await creation(); swapped.keys[2]!.pubkey = key(newWallet().address);
    expect((await inspect([swapped])).problems.join()).toContain('bonding curve account is not the expected one');
    const extra = await creation(); extra.keys.push({ pubkey: key(newWallet().address), isSigner: false, isWritable: true });
    expect((await inspect([extra])).problems.join()).toContain('extra or missing accounts');
    const longer = await creation(); longer.data = Buffer.concat([longer.data, Buffer.from([0])]);
    expect((await inspect([longer])).problems.join()).toContain('unexpected length');
    const writable = await creation(); writable.keys[4]!.isWritable = true;
    expect((await inspect([writable])).problems.join()).toContain('could be changed');
  });

  it('refuses lookup tables, leftover bytes and nonsense', async () => {
    const table = new AddressLookupTableAccount({ key: key(newWallet().address), state: { deactivationSlot: 2n ** 64n - 1n, lastExtendedSlot: 0, lastExtendedSlotStartIndex: 0, addresses: [PUMP_PROGRAM_ID, ...(await creation()).keys.map((k) => k.pubkey)] } });
    expect((await inspect([await creation()], { version: 0, tables: [table] })).problems).toContain('The transaction loads accounts from a lookup table');
    const wire = compile([await creation()]);
    expect((await inspectCreateV2(concat(wire, Uint8Array.of(0)), reviewed)).ok).toBe(false);
    expect((await inspectCreateV2(wire.subarray(0, 300), reviewed)).ok).toBe(false);
    expect((await inspectCreateV2(new Uint8Array(), reviewed)).ok).toBe(false);
  });

  it('counts limits in bytes, as the deployed program does', () => {
    expect(createLimitProblems({ name: 'a'.repeat(32), symbol: 'b'.repeat(13), uri: 'u'.repeat(200) })).toEqual([]);
    expect(createLimitProblems({ name: 'é'.repeat(17), symbol: 'é'.repeat(7), uri: 'u'.repeat(201) })).toHaveLength(3);
  });
});

describe('addresses and signatures', () => {
  it('derives the same program addresses as web3.js', async () => {
    for (let i = 0; i < 20; i++) {
      const address = newWallet().address;
      expect(isOnCurve(key(address).toBytes())).toBe(true);
      expect(await programAddress(PUMP_PROGRAM_ID.toBase58(), 'bonding-curve', { address })).toBe(PublicKey.findProgramAddressSync([Buffer.from('bonding-curve'), key(address).toBuffer()], PUMP_PROGRAM_ID)[0].toBase58());
    }
    expect((await createV2Accounts(mint, user)).map((s) => s.address)).toEqual((await creation()).keys.map((k) => k.pubkey.toBase58()));
  });

  it('attaches a mint signature that verifies and changes nothing else', async () => {
    const mintKey = await createMintKey();
    const wire = await buildCreateV2({ ...reviewed, mint: mintKey.address, blockhash });
    const { message } = parseTransaction(wire);
    const signed = attachSignature(wire, mintKey.address, await mintKey.sign(message));
    expect(sameMessage(wire, signed)).toBe(true);
    expect(transactionId(signed)).toBeNull();
    const publicKey = await crypto.subtle.importKey('raw', key(mintKey.address).toBytes() as BufferSource, 'Ed25519', true, ['verify']);
    expect(await crypto.subtle.verify('Ed25519', publicKey, parseTransaction(signed).signatures[1] as BufferSource, message as BufferSource)).toBe(true);
    expect(() => attachSignature(wire, newWallet().address, new Uint8Array(64))).toThrow();
    expect(sameMessage(wire, await buildCreateV2({ ...reviewed, name: 'Other', mint: mintKey.address, blockhash }))).toBe(false);
  });
});
