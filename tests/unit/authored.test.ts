import { describe, expect, it, vi } from 'vitest';
import { LYRA } from '@/fixtures';
import { agentFromFixture } from '@/lib/agent';
import { writtenAnswer } from '@/lib/authored';
import { ChatSession } from '@/lib/chat/session';
import type { EngineHost } from '@/lib/engine/host';
import type { Manifest } from '@/lib/manifest';
import { retrieve } from '@/lib/retrieval';

const manifest: Manifest = {
  ...LYRA.manifest,
  answers: [
    { id: 'answer-lock', question: 'Is the dev wallet locked?', answer: 'Yes. All of it, for 12 months.', also: ['How long is the dev wallet locked?'] },
    { id: 'answer-what', question: 'What is Lyra?', answer: 'A token with a helper.', also: [] },
    { id: 'answer-zh', question: '什么时候开放？', answer: '每月第一个星期一。', also: [] },
  ],
};
const found = (q: string) => writtenAnswer(manifest, q)?.id ?? null;

describe('an answer the creator wrote', () => {
  it.each([
    'Is the dev wallet locked?', 'is the dev wallet locked', 'hey, is the dev wallet currently locked??', 'Is the dev’s wallet locked?', 'How long is the dev wallet locked?',
  ])('is given for “%s”', (q) => expect(found(q)).toBe('answer-lock'));

  it.each([
    'Isn’t the dev wallet locked?', 'Is the dev wallet not locked?', 'Why is the dev wallet locked?', 'Who locked the dev wallet?', 'When is the dev wallet locked?', 'Was the dev wallet locked?',
    'Is the dev wallet unlocked?', 'Is the dev wallet locked before launch?', 'Is the dev wallet locked for 6 months?', 'Is the team wallet locked?', 'Is the dev wallet still locked?',
    'How much is the dev wallet locked?', 'Is the wallet locked?', 'the', '',
  ])('is not given for “%s”', (q) => expect(found(q)).toBeNull());

  it('knows the agent by its name and its ticker', () => {
    expect(found('What is Lyra?')).toBe('answer-what');
    expect(found('what is $LYRA')).toBe('answer-what');
    expect(found('What is it?')).toBeNull();
  });
  it('tells questions apart in a language written without spaces', () => {
    expect(found('什么时候开放')).toBe('answer-zh');
    expect(found('在哪里开放')).toBeNull();
  });
  it('is one of the sources when a question only comes close', () => {
    expect(retrieve(manifest, 'Is the dev wallet locked for 6 months?').map((e) => e.noteId)).toContain('answer-lock');
  });
  it('reaches the visitor word for word, and the model is never asked', async () => {
    const generate = vi.fn();
    const session = new ChatSession({ ...agentFromFixture(LYRA), manifest }, { getState: () => ({ profile: null }), generate, countTokens: async () => 1 } as unknown as EngineHost);
    await session.ask('Is the dev wallet locked?');
    expect(session.getState()).toMatchObject({ busy: false });
    expect(session.getState().messages.at(-1)).toMatchObject({ status: 'done', text: 'Yes. All of it, for 12 months.', written: true, quote: null, unsupported: [], excerpts: [{ noteId: 'answer-lock' }] });
    expect(generate).not.toHaveBeenCalled();
  });
});
