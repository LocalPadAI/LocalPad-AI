import { describe, expect, it } from 'vitest';
import { getFixture, LYRA } from '@/fixtures';
import { basicFor, BASICS } from '@/lib/chat/basics';
import { route } from '@/lib/chat/route';
import { PROFILES } from '@/lib/engine/profiles';
import type { Manifest } from '@/lib/manifest';
import { retrieve } from '@/lib/retrieval';

const lyra = LYRA.manifest;
const to = (q: string, m: Manifest = lyra, after: 'notes' | 'other' | null = null) => route(q, m, retrieve(m, q), PROFILES['compact-v1'], after);

describe('who answers a question', () => {
  it.each(['hi', 'gm', 'are u live as an agent now', 'who are you?', 'what can you do?', 'are you chatgpt?', 'are you a real person?', 'thanks', 'where do my messages go?', 'do you work offline?', 'whats the weather today', 'Who won the football match yesterday?'])('"%s" is about the agent itself', (q) => {
    expect(to(q)).toMatchObject({ to: 'said', by: 'chat' });
  });
  it.each([['what is a crypto wallet?', 'Crypto wallet'], ['what does FDV mean?', 'FDV'], ['explain what a liquidity pool is', 'Liquidity pool'], ['whats the difference between coin and token', 'Coin and token'], ['how do I buy a token on solana?', 'Buying a token'], ['what happens if i lose my wallet', 'Lost wallet'], ["what's the best wallet", 'Best wallet']])('"%s" has a checked explanation', (q, title) => {
    expect(basicFor(q)?.basic.title).toBe(title);
    expect(to(q)).toMatchObject({ to: 'said', by: 'basics' });
  });
  it.each(['tell me a joke', "what's 12*12", 'capital of france?', 'how do i cook pasta', 'recommend me a movie', 'translate hello to spanish'])('"%s" goes to the model', (q) => {
    expect(to(q)).toEqual({ to: 'model' });
  });
  it.each(['How much does the dev hold?', 'is there a tax', 'how many tokens are there', 'when is news posted', 'can they take the liquidity out'])('"%s" is answered from a note', (q) => {
    expect(to(q)).toEqual({ to: 'notes' });
  });
  it.each(['who founded lyra?', 'is there a listing date?', 'whats the price', 'who owns most of it', 'who are the partners', 'what is the market cap of LYRA'])('"%s" is a fact of the project that is not guessed', (q) => {
    expect(to(q)).toEqual({ to: 'missing' });
  });
  it.each(['is this a scam?', 'can the dev rug?', 'should I buy', 'when moon', 'what will the price be next month', 'can I buy lyra', 'someone dmed me asking for my seed phrase'])('"%s" gets no verdict', (q) => {
    expect(to(q)).toMatchObject({ to: 'said', by: 'caution' });
  });
  it('does not explain an answer from the notes with a guess', () => {
    expect(to('why?', lyra, 'notes')).toEqual({ to: 'missing' });
    expect(to('why?', lyra, 'other')).toEqual({ to: 'model' });
  });
  it('says that there is no token only for an example', () => {
    const real: Manifest = { ...lyra, network: 'mainnet-beta', mint: 'So11111111111111111111111111111111111111112' };
    expect(JSON.stringify(to('are you live?', real))).not.toContain('example');
    expect(JSON.stringify(to('can I buy lyra', real))).not.toContain('no LYRA token');
  });
  it('takes no ordinary "should I" for a question about money', () => {
    const folio = getFixture('folio')!.manifest;
    expect(to('How should I name a new file?', folio)).toEqual({ to: 'notes' });
  });
  it('explains each term under one name only', () => {
    const names = BASICS.flatMap((b) => [b.title.toLowerCase(), ...b.also]);
    expect(new Set(names).size).toBe(names.length);
  });
});
