import { createRequire } from 'node:module';
import { concat } from '@/lib/pump/bytes';

// The SDK's ES module build does not load in Node: a dependency imports a name that CommonJS anchor does not
// export. Its CommonJS build works. web3.js must come the same way, or its PublicKey would be another class.
const require = createRequire(import.meta.url);
const { PUMP_SDK } = require('@pump-fun/pump-sdk') as typeof import('@pump-fun/pump-sdk');
const { PublicKey, TransactionMessage } = require('@solana/web3.js') as typeof import('@solana/web3.js');

/**
 * The only file that touches the Pump SDK and legacy web3.js. Builds an unsigned, SOL-paired create_v2 with
 * every optional mode off and no first buy. Returns the wire transaction with two empty signature slots.
 */
export async function buildCreateV2(input: { mint: string; user: string; name: string; symbol: string; uri: string; blockhash: string }): Promise<Uint8Array> {
  const user = new PublicKey(input.user);
  const instruction = await PUMP_SDK.createV2Instruction({
    mint: new PublicKey(input.mint), name: input.name, symbol: input.symbol, uri: input.uri, creator: user, user,
    mayhemMode: false, cashback: false, holderReward: false,
  });
  const message = new TransactionMessage({ payerKey: user, recentBlockhash: input.blockhash, instructions: [instruction] }).compileToLegacyMessage();
  return concat(Uint8Array.of(message.header.numRequiredSignatures), new Uint8Array(64 * message.header.numRequiredSignatures), message.serialize());
}
