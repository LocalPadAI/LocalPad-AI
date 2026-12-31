import { describe, expect, it } from 'vitest';
import { tidyReply } from '@/lib/chat/tidy';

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
