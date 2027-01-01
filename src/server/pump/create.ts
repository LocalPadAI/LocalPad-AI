import { Writer } from '@/lib/pump/bytes';
import { CREATE_V2, PUMP_PROGRAM, createV2Accounts } from '@/lib/pump/create-v2';
import { budgetInstructions, type ComputeBudget } from '@/lib/pump/budget';
import { decodeBase58 } from '@/lib/solana/base58';

/**
 * Builds an unsigned, SOL-paired create_v2 with every optional mode off and no first buy. Returns a legacy
 * wire transaction with two empty signature slots. Written by hand so that no Solana package runs here.
 * tests/unit/pump/create.test.ts compares it with the official SDK.
 */
export async function buildCreateV2(input: { mint: string; user: string; name: string; symbol: string; uri: string; blockhash: string; budget?: ComputeBudget | null }): Promise<Uint8Array> {
  const { mint, user } = input;
  const slots = await createV2Accounts(mint, user);
  const budget = input.budget ? budgetInstructions(input.budget) : [];
  const key = (address: string) => {
    const bytes = decodeBase58(address);
    if (bytes?.length !== 32) throw new Error('That is not a Solana address');
    return bytes;
  };

  const others = [...new Map(slots.filter((s) => s.address !== user && s.address !== mint).map((s) => [s.address, s])).values()];
  const programs = budget.length ? [budget[0]!.program] : []; // Pump itself is already one of the accounts
  const readonly = [...others.filter((s) => !s.writable).map((s) => s.address), ...programs];
  const keys = [user, mint, ...others.filter((s) => s.writable).map((s) => s.address), ...readonly];
  const at = (address: string) => keys.indexOf(address);

  // The four options are mayhem, cashback, a custom creator fee and holder rewards. All are off.
  const data = new Writer().raw(CREATE_V2).text(input.name).text(input.symbol).text(input.uri).raw(key(user)).u8(0).u8(0).u64(0n).u8(0).bytes();
  const instructions = [...budget.map((b) => ({ ...b, accounts: [] as number[] })), { program: PUMP_PROGRAM, accounts: slots.map((s) => at(s.address)), data }];

  const wire = new Writer().compact(2).raw(new Uint8Array(128)).u8(2).u8(0).u8(readonly.length).compact(keys.length);
  for (const k of keys) wire.raw(key(k));
  wire.raw(key(input.blockhash)).compact(instructions.length);
  for (const i of instructions) wire.u8(at(i.program)).compact(i.accounts.length).raw(Uint8Array.from(i.accounts)).compact(i.data.length).raw(i.data);
  return wire.bytes();
}
