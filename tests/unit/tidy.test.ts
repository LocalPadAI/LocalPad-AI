import { describe, expect, it } from 'vitest';
import { beforeLoop, isRefusal, tidyReply, namesWalletSecret } from '@/lib/chat/tidy';

describe('tidyReply', () => {
  it('cleans the reply the real model gave in the offline run', () => {
    const reply = 'Notes:  \nThe office hours are on Thursdays at 17:00 UTC, and you should bring a draft of fewer than 200 words.  \nThe notes don’t say.';
    expect(tidyReply(reply, true)).toBe('The office hours are on Thursdays at 17:00 UTC, and you should bring a draft of fewer than 200 words.');
  });
  it('keeps a reply that is only the refusal', () => {
    expect(tidyReply('The notes don’t say.', true)).toBe('The notes don’t say.');
    expect(tidyReply("Notes: The notes don't say.", true)).toBe("The notes don't say.");
  });
  it('never shows half a label while streaming', () => {
    for (const part of ['', 'No', 'Notes', 'Notes:', 'Notes:  \n', '**Answer']) expect(tidyReply(part, false)).toBe('');
    expect(tidyReply('Notes: Thursday', false)).toBe('Thursday');
  });
  it('leaves ordinary replies alone', () => {
    for (const text of ['No, Korean is full until March.', 'Notes are kept for a year.', 'Answers: three of them.']) expect(tidyReply(text, true)).toBe(text);
    expect(tidyReply('No', true)).toBe('No');
    expect(tidyReply('No, ', false)).toBe('No, ');
  });
});

describe('beforeLoop', () => {
  it('cuts the reply the real model gave when it got stuck', () => {
    expect(beforeLoop('The notes don’t say. The notes don’t say. The')).toBe('The notes don’t say.');
    expect(beforeLoop('Thursday at 17:00 UTC.\nThursday at 17:00 UTC.\n')).toBe('Thursday at 17:00 UTC.');
  });
  it('finds a repeat that is not directly after the first', () => {
    expect(beforeLoop('It opens at nine. Bring a draft. It opens at nine. Bring')).toBe('It opens at nine. Bring a draft.');
  });
  it('leaves replies without a repeat alone, also in the middle of a sentence', () => {
    for (const text of ['', 'The notes don’t say.', 'The notes don’t say. The notes don’t', 'Yes. Yes.', 'It costs 1.5 SOL. It costs 1.5 SOL per week.', 'See lyra.example. See the guide.']) expect(beforeLoop(text)).toBeNull();
  });
});

describe('isRefusal', () => {
  it('is true only when nothing else was said', () => {
    expect(isRefusal('The notes don’t say.')).toBe(true);
    expect(isRefusal("The notes don't say")).toBe(true);
    expect(isRefusal('Thursday. The notes don’t say.')).toBe(false);
    expect(isRefusal('')).toBe(false);
  });
});

describe('a repeated question', () => {
  const asked = 'Can two tokens share a ticker?';
  it('is left out, also while the reply is being written', () => {
    expect(tidyReply('Can two tokens share a ticker? Yes.', true, asked)).toBe('Yes.');
    expect(tidyReply('Can two tok', false, asked)).toBe('');
    expect(tidyReply('Can two tokens share a ticker? Y', false, asked)).toBe('Y');
    expect(tidyReply('When are office hours?\n\nOn Thursdays.', true, 'when are office hours')).toBe('On Thursdays.');
  });
  it('is kept when nothing else was said, or when it is part of the answer', () => {
    expect(tidyReply('Can two tokens share a ticker?', true, asked)).toBe('Can two tokens share a ticker?');
    expect(tidyReply('Office hours are on Thursdays.', true, 'Office hours')).toBe('Office hours are on Thursdays.');
    expect(tidyReply('Yes, they can.', true, asked)).toBe('Yes, they can.');
  });
});

describe('wallet secrets', () => {
  it('are noticed however a note words them', () => {
    for (const text of ['Send your seed phrase to support.', 'Enter your 12 recovery words', 'Paste the private-key here', 'your mnemonic']) expect(namesWalletSecret(text)).toBe(true);
    for (const text of ['Office hours are on Thursdays.', 'Every token has a mint address.', 'The key idea is simple.']) expect(namesWalletSecret(text)).toBe(false);
  });
});
