import { CREATE_ACCOUNTS, PUMP_PROGRAM, createLimitProblems, createV2Accounts, decodeCreate } from './create-v2';
import { COMPUTE_BUDGET_PROGRAM, MAX_PRIORITY_LAMPORTS, MAX_UNITS, priorityLamports, readBudget } from './budget';
import { isSigner, isWritable, parseTransaction, type WireTransaction } from './transaction';

/** What the person reviewed on screen. The transaction must match it exactly. */
export type ExpectedCreate = { mint: string; user: string; creator: string; name: string; symbol: string; uri: string };
export type CreateSummary = { name: string; symbol: string; uri: string; creator: string; mint: string; feePayer: string; signers: string[]; programs: string[]; blockhash: string; bytes: number };
export type Inspection = { ok: boolean; problems: string[]; summary: CreateSummary | null };

/**
 * Checks an unsigned create_v2 transaction byte by byte before anyone is asked to sign it. It shares no
 * code with the Pump SDK that built the transaction, so a bad server response cannot vouch for itself.
 */
export async function inspectCreateV2(wire: Uint8Array, expected: ExpectedCreate): Promise<Inspection> {
  let t: WireTransaction;
  try {
    t = parseTransaction(wire);
  } catch (error) {
    return { ok: false, problems: [`The transaction could not be read. ${error instanceof Error ? error.message : ''}`.trim()], summary: null };
  }
  const problems: string[] = [];
  const need = (condition: boolean, problem: string) => { if (!condition) problems.push(problem); };

  const signers = t.keys.slice(0, t.header.signers);
  need(t.keys[0] === expected.user, 'Someone other than your wallet is set to pay the fee');
  need(signers.length === 2 && signers.includes(expected.user) && signers.includes(expected.mint), 'The signers are not exactly your wallet and the new mint');
  need(t.signatures.length === t.header.signers, 'The number of signatures does not match the signers');
  need(t.lookupTables === 0, 'The transaction loads accounts from a lookup table');
  need(new Set(t.keys).size === t.keys.length, 'An account is listed twice');
  // A limit on the work and a price for it may come first. They move at most MAX_PRIORITY_LAMPORTS, as a fee.
  const extra = t.instructions.slice(0, -1);
  const budget = extra.length ? readBudget(extra) : null;
  need(!extra.length || budget !== null, 'The transaction does more than create the token');
  if (budget) need(budget.units > 0 && budget.units <= MAX_UNITS && priorityLamports(budget) <= MAX_PRIORITY_LAMPORTS, 'The priority fee is higher than LocalPad allows');
  for (const { program } of t.instructions.slice(budget ? 2 : 0)) need(program === PUMP_PROGRAM, `The transaction calls another program: ${program}`);

  const ix = t.instructions.find((i) => i.program === PUMP_PROGRAM);
  let args: ReturnType<typeof decodeCreate> = null;
  try {
    args = ix ? decodeCreate(ix.data) : null;
  } catch { /* reported below, as an instruction that is not a readable create_v2 */ }
  if (!ix || args?.kind !== 'create_v2') {
    problems.push('The transaction does not hold a Pump token creation that can be read');
    return { ok: false, problems, summary: null };
  }

  for (const [label, key] of [['name', 'name'], ['symbol', 'symbol'], ['metadata link', 'uri'], ['creator', 'creator']] as const) {
    need(args[key] === expected[key], `The ${label} is not the one you reviewed`);
  }
  problems.push(...createLimitProblems(args));
  need(!args.mayhem, 'Mayhem mode is on');
  need(!args.cashback, 'Cashback is on');
  need(args.creatorFeeBps === 0n, 'A custom creator fee is set');
  need(!args.holderReward, 'Holder rewards are on, which would replace the creator');
  // 8 + strings + creator + mayhem + cashback + fee + holder reward. Anything else is not what the SDK builds.
  need(args.extraBytes === 0 && ix.data.length === 63 + [args.name, args.symbol, args.uri].reduce((n, s) => n + new TextEncoder().encode(s).length, 0), 'The creation instruction has an unexpected length');

  need(ix.accounts.length === CREATE_ACCOUNTS.create_v2.count, 'The creation has extra or missing accounts');
  const slots = await createV2Accounts(expected.mint, expected.user);
  slots.forEach((slot, i) => {
    const index = ix.accounts[i];
    need(index !== undefined && t.keys[index] === slot.address, `The ${slot.label.toLowerCase()} account is not the expected one`);
    if (index !== undefined && t.keys[index] === slot.address && !slot.writable) need(!isWritable(t, index), `The ${slot.label.toLowerCase()} account could be changed`);
  });
  const known = new Set([...slots.map((s) => s.address), ...(budget ? [COMPUTE_BUDGET_PROGRAM] : [])]);
  t.keys.forEach((key, i) => need(known.has(key), `The transaction includes an unknown ${isSigner(t, i) ? 'signer' : 'account'}: ${key}`));

  return {
    ok: problems.length === 0,
    problems,
    summary: {
      name: args.name, symbol: args.symbol, uri: args.uri, creator: args.creator ?? '', mint: t.keys[ix.accounts[CREATE_ACCOUNTS.create_v2.mint]!] ?? '',
      feePayer: t.keys[0] ?? '', signers, programs: [...new Set(t.instructions.map((i) => i.program))], blockhash: t.blockhash, bytes: wire.length,
    },
  };
}
