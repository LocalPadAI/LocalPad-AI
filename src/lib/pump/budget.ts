import { Reader, Writer } from './bytes';
import type { WireInstruction } from './transaction';

export const COMPUTE_BUDGET_PROGRAM = 'ComputeBudget111111111111111111111111111111';
const SET_LIMIT = 2;
const SET_PRICE = 3;

/** `price` is in millionths of a lamport for each compute unit, as Solana counts it. */
export type ComputeBudget = { units: number; price: bigint };

/** The most work and the most extra fee a launch may ask for. The extra fee stays under 0.001 SOL. */
export const MAX_UNITS = 400_000;
export const MAX_PRIORITY_LAMPORTS = 1_000_000;

export const priorityLamports = ({ units, price }: ComputeBudget): number => Number((BigInt(units) * price + 999_999n) / 1_000_000n);

/** The highest price at which `units` stay under the limit above. */
export const maxPrice = (units: number): bigint => (BigInt(MAX_PRIORITY_LAMPORTS) * 1_000_000n) / BigInt(units);

export const budgetInstructions = ({ units, price }: ComputeBudget): Pick<WireInstruction, 'program' | 'data'>[] => [
  { program: COMPUTE_BUDGET_PROGRAM, data: new Writer().u8(SET_LIMIT).u32(units).bytes() },
  { program: COMPUTE_BUDGET_PROGRAM, data: new Writer().u8(SET_PRICE).u64(price).bytes() },
];

/** Null unless the two instructions are exactly a limit and then a price. */
export function readBudget(instructions: WireInstruction[]): ComputeBudget | null {
  const [limit, price] = instructions;
  if (instructions.length !== 2 || !limit || !price) return null;
  if (instructions.some((i) => i.program !== COMPUTE_BUDGET_PROGRAM || i.accounts.length)) return null;
  if (limit.data.length !== 5 || limit.data[0] !== SET_LIMIT || price.data.length !== 9 || price.data[0] !== SET_PRICE) return null;
  return { units: new Reader(limit.data.subarray(1)).u32(), price: new Reader(price.data.subarray(1)).u64() };
}
