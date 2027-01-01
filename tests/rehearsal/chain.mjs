// A Solana node on this machine that runs the real Pump, Mayhem and Token-2022 programs.
// It copies them and their public settings from a live network once, read only, and then sends nothing out.
//   node tests/rehearsal/chain.mjs <mainnet-beta|devnet> <port> [lost]      "lost" drops the first transaction
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import path from 'node:path';
import { LiteSVM } from 'litesvm';

const require = createRequire(import.meta.url);
const { Keypair, PublicKey, VersionedTransaction } = require('@solana/web3.js');
const [network, port, mode] = process.argv.slice(2);
const cache = path.join(process.env.REHEARSAL_CACHE ?? '.data/rehearsal', network);
const key = (k) => new PublicKey(k);
const PUMP = key('6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P');
const MAYHEM = key('MAyhSmzXzV1pTf7LsNkrNwkWKTo4ougAJ1PPg47MD4e');
const TOKEN_2022 = key('TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb');
const pda = (program, seed) => PublicKey.findProgramAddressSync([Buffer.from(seed)], program)[0];
const SETTINGS = [pda(PUMP, 'global'), pda(MAYHEM, 'global-params'), pda(MAYHEM, 'sol-vault'), pda(PUMP, 'mint-authority'), pda(PUMP, '__event_authority')];

async function live(address) {
  const response = await fetch(`https://api.${network}.solana.com`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'getAccountInfo', params: [address.toBase58(), { encoding: 'base64', commitment: 'finalized' }] }),
  });
  const { result, error } = await response.json();
  if (error) throw new Error(JSON.stringify(error));
  return result.value && { ...result.value, data: Buffer.from(result.value.data[0], 'base64') };
}

async function program(id) {
  const file = path.join(cache, `${id}.so`);
  if (!existsSync(file)) {
    const { data } = await live(id);
    // An upgradeable program only names the account that holds its code, after a 45 byte header.
    writeFileSync(file, data.length === 36 ? (await live(key(data.subarray(4)))).data.subarray(45) : data);
  }
  const bytes = readFileSync(file);
  console.log(`${id}  ${bytes.length} bytes  sha256 ${createHash('sha256').update(bytes).digest('hex')}`);
  return bytes;
}

mkdirSync(cache, { recursive: true });
const svm = new LiteSVM().withTransactionHistory(1000n);
for (const id of [PUMP, MAYHEM, TOKEN_2022]) svm.addProgram(id.toBase58(), await program(id));
for (const address of SETTINGS) {
  const file = path.join(cache, `${address}.json`);
  if (!existsSync(file)) {
    const a = await live(address);
    writeFileSync(file, JSON.stringify(a && { lamports: a.lamports, owner: a.owner, data: a.data.toString('base64') }));
  }
  const a = JSON.parse(readFileSync(file, 'utf8'));
  if (a) svm.setAccount({ address: address.toBase58(), executable: false, lamports: BigInt(a.lamports), programAddress: a.owner, data: new Uint8Array(Buffer.from(a.data, 'base64')), space: BigInt(Buffer.from(a.data, 'base64').length) });
}
svm.setClock(Object.assign(svm.getClock(), { unixTimestamp: BigInt(Math.floor(Date.now() / 1000)) }));

const landed = new Map(); // signature -> { wire, error, logs, units, slot, blockTime }
const byAccount = new Map();
let slot = 1000;
let dropped = mode === 'lost' ? 1 : 0;
setInterval(() => { slot++; }, 400).unref();

const read = (wire) => {
  const t = VersionedTransaction.deserialize(Buffer.from(wire, 'base64'));
  const keys = t.message.staticAccountKeys.map((k) => k.toBase58());
  return { t, keys, tx: { messageBytes: t.message.serialize(), signatures: Object.fromEntries(t.signatures.map((s, i) => [keys[i], new Uint8Array(s)])) } };
};
const balance = (on, address) => Number(on.getBalance(address) ?? 0n);
const account = (address) => {
  const a = svm.getAccount(address);
  return a.exists && { lamports: Number(a.lamports), owner: a.programAddress, executable: a.executable, data: [Buffer.from(a.data).toString('base64'), 'base64'], rentEpoch: 0, space: a.data.length };
};
const outcome = (result) => ({ error: typeof result.err === 'function' ? String(result.err()) : null, meta: typeof result.meta === 'function' ? result.meta() : result });

/** Runs a transaction and keeps nothing. */
function rehearse(wire, sigverify) {
  svm.withSigverify(sigverify);
  const { keys, tx } = read(wire);
  const before = keys.map((k) => balance(svm, k));
  const result = svm.simulateTransaction(tx);
  svm.withSigverify(true);
  const { error, meta } = outcome(result);
  const after = new Map(error ? [] : result.postAccounts().map((a) => [a.address, Number(a.lamports)]));
  return { error, before, after: keys.map((k, i) => after.get(k) ?? before[i]), units: Number(meta.computeUnitsConsumed()), logs: meta.logs() };
}

const methods = {
  getHealth: () => 'ok',
  getBlockHeight: () => slot,
  getEpochInfo: () => ({ blockHeight: slot, absoluteSlot: slot }),
  getLatestBlockhash: () => ({ context: { slot }, value: { blockhash: svm.latestBlockhash(), lastValidBlockHeight: slot + 150 } }),
  getRecentPrioritizationFees: () => [{ slot, prioritizationFee: 1000 }],
  getBalance: ([a]) => ({ context: { slot }, value: balance(svm, a) }),
  getAccountInfo: ([a]) => ({ context: { slot }, value: account(a) || null }),
  getMultipleAccounts: ([list]) => ({ context: { slot }, value: list.map((a) => account(a) || null) }),
  requestAirdrop: ([a, lamports]) => { svm.airdrop(a, BigInt(lamports)); return 'airdrop'; },
  simulateTransaction: ([wire]) => {
    const r = rehearse(wire, false);
    const fee = r.error ? null : 5000 * read(wire).t.signatures.length + priority(wire);
    return { context: { slot }, value: { err: r.error, logs: r.logs, unitsConsumed: r.units, fee, preBalances: r.before, postBalances: r.after } };
  },
  sendTransaction: ([wire, options = {}]) => {
    const { t, keys, tx } = read(wire);
    const signature = bs58(t.signatures[0]);
    if (landed.has(signature)) return signature;
    if (!options.skipPreflight) { const r = rehearse(wire, true); if (r.error) throw new Error(`Transaction simulation failed: ${r.error}`); }
    if (dropped) { dropped--; console.log('dropped', signature); return signature; }
    const { error, meta } = outcome(svm.sendTransaction(tx));
    landed.set(signature, { wire, error, logs: meta.logs(), units: Number(meta.computeUnitsConsumed()), slot, blockTime: Math.floor(Date.now() / 1000) });
    for (const k of keys) byAccount.set(k, [signature, ...(byAccount.get(k) ?? [])]);
    console.log('landed', signature, error ?? 'ok', `${meta.computeUnitsConsumed()} units`);
    return signature;
  },
  getSignatureStatuses: ([list]) => ({ context: { slot }, value: list.map((s) => landed.has(s) ? { slot: landed.get(s).slot, err: landed.get(s).error, confirmationStatus: 'finalized' } : null) }),
  getSignaturesForAddress: ([a]) => (byAccount.get(a) ?? []).map((signature) => ({ signature, err: landed.get(signature).error, slot: landed.get(signature).slot })),
  getTransaction: ([signature]) => {
    const l = landed.get(signature);
    if (!l) return null;
    const { t, keys } = read(l.wire);
    return {
      slot: l.slot, blockTime: l.blockTime, version: 'legacy', meta: { err: l.error, innerInstructions: [], loadedAddresses: { writable: [], readonly: [] } },
      transaction: { signatures: t.signatures.map(bs58), message: {
        accountKeys: keys, header: t.message.header,
        instructions: t.message.compiledInstructions.map((i) => ({ programIdIndex: i.programIdIndex, accounts: [...i.accountKeyIndexes], data: bs58(i.data) })),
      } },
    };
  },
};

function priority(wire) {
  let units = 0; let price = 0n;
  const { t, keys } = read(wire);
  for (const i of t.message.compiledInstructions) {
    if (!keys[i.programIdIndex].startsWith('ComputeBudget')) continue;
    const d = Buffer.from(i.data);
    if (d[0] === 2) units = d.readUInt32LE(1); else if (d[0] === 3) price = d.readBigUInt64LE(1);
  }
  return Number((BigInt(units) * price + 999_999n) / 1_000_000n);
}

function bs58(bytes) {
  const A = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
  let n = BigInt(`0x${Buffer.from(bytes).toString('hex') || '0'}`);
  let out = '';
  for (; n > 0n; n /= 58n) out = A[Number(n % 58n)] + out;
  for (const b of bytes) { if (b) break; out = `1${out}`; }
  return out;
}

if (process.env.REHEARSAL_WALLET) methods.requestAirdrop([Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(process.env.REHEARSAL_WALLET, 'utf8')))).publicKey.toBase58(), 1e9]);
createServer(async (request, response) => {
  const chunks = [];
  for await (const c of request) chunks.push(c);
  const { id, method, params = [] } = JSON.parse(Buffer.concat(chunks).toString() || '{}');
  let body;
  try {
    if (!methods[method]) throw new Error(`${method} is not part of this rehearsal`);
    body = { result: methods[method](params) };
  } catch (error) {
    body = { error: { code: -32000, message: error.message } };
    console.log(method, error.message.slice(0, 400));
  }
  response.setHeader('content-type', 'application/json').end(JSON.stringify({ jsonrpc: '2.0', id, ...body }));
}).listen(Number(port), '127.0.0.1', () => console.log(`Listening on ${port} with ${network}'s programs`));
