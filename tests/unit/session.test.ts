import { describe, expect, it, vi } from 'vitest';
import { ChatSession, type AgentMessage } from '@/lib/chat/session';
import type { EngineHost } from '@/lib/engine/host';
import type { StreamChunk, StreamRequest } from '@/lib/engine/types';
import { LYRA } from '@/fixtures';
import { agentFromFixture } from '@/lib/agent';

const lyra = agentFromFixture(LYRA);

/** A host whose model says these pieces, and stops when it is interrupted. */
function hostSaying(pieces: string[], reason: 'stop' | 'length' = 'stop') {
  let stopped = false;
  const said: string[] = [];
  const interrupt = vi.fn(async () => { stopped = true; });
  async function* generate({ sessionId, requestId }: StreamRequest): AsyncIterable<StreamChunk> {
    for (const text of pieces) {
      await Promise.resolve();
      if (stopped) break;
      said.push(text);
      yield { sessionId, requestId, type: 'text', text };
    }
    yield { sessionId, requestId, type: 'end', reason: stopped ? 'interrupted' : reason, promptTokens: null, replyTokens: null, timing: null };
  }
  return { said, interrupt, host: { getState: () => ({ profile: null }), generate, interrupt, countTokens: async (t: string) => t.length / 4 } as unknown as EngineHost };
}

async function answerTo(question: string, model: ReturnType<typeof hostSaying>) {
  const session = new ChatSession(lyra, model.host);
  await session.ask(question);
  expect(session.getState().busy).toBe(false);
  return session.getState().messages.at(-1) as AgentMessage;
}

describe('ChatSession', () => {
  it('stops a model that is stuck on one sentence and offers the matching note', async () => {
    const model = hostSaying(Array.from({ length: 180 }, (_, i) => (i % 2 ? ' don’t say. ' : 'The notes')), 'length');
    const answer = await answerTo('How much does the dev hold?', model);
    expect(answer).toMatchObject({ status: 'done', text: 'The notes don’t say.', refused: true, cutShort: false });
    expect(answer.quote?.text).toContain('5% of the supply');
    expect(model.interrupt).toHaveBeenCalledOnce();
    expect(model.said.length).toBeLessThan(8);
  });
  it('leaves a normal answer alone', async () => {
    const model = hostSaying(['5% of the supply, ', 'locked for 12 months.', ' The notes don’t say.']);
    expect(await answerTo('How much does the dev hold?', model)).toMatchObject({ status: 'done', text: '5% of the supply, locked for 12 months.', refused: false, cutShort: false });
    expect(model.interrupt).not.toHaveBeenCalled();
  });
  it('still reports an answer that ran out of room', async () => {
    expect(await answerTo('How much does the dev hold?', hostSaying(['5% of the supply and'], 'length'))).toMatchObject({ status: 'done', cutShort: true });
  });
});
