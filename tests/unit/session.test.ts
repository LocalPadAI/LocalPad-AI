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

describe('reading ahead', () => {
  /** A host on the processor: it notes what it was given to read. */
  const slow = (readsAhead = true) => {
    const read: string[][] = [];
    const readAhead = vi.fn(async (_id: string, messages: { content: string }[]) => { read.push(messages.map((m) => m.content)); });
    const model = hostSaying(['5% of the supply.']);
    return { read, host: Object.assign(model.host, { readsAhead, readAhead }) };
  };
  it('reads the notes while the question is typed, and only again when other notes match', async () => {
    const { read, host } = slow();
    const session = new ChatSession(lyra, host);
    await session.readAhead('How much does the dev hold');
    await session.readAhead('How much does the dev hold?');
    expect(read).toHaveLength(1);
    expect(read[0]!.join()).toContain('5%');
    await session.readAhead('Who can read this chat?');
    expect(read).toHaveLength(2);
  });
  it('starts with the same words as the question that follows, up to the question', async () => {
    const { read, host } = slow();
    const asked: string[][] = [];
    const generate = host.generate.bind(host);
    host.generate = ((request: StreamRequest) => { asked.push(request.messages.map((m) => m.content)); return generate(request); }) as EngineHost['generate'];
    const session = new ChatSession(lyra, host);
    await session.readAhead('How much does the dev hold');
    await session.ask('How much does the dev hold?');
    expect(asked[0]!.slice(0, -1)).toEqual(read[0]!.slice(0, -1));
    expect(asked[0]![0]).toBe(read.at(-1)![0]); // after the answer, the rules alone
  });
  it('reads only the rules while nothing matches, and nothing where reading is fast', async () => {
    const { read, host } = slow();
    await new ChatSession(lyra, host).readAhead('zzz');
    expect(read[0]).toHaveLength(1);
    const fast = slow(false);
    await new ChatSession(lyra, fast.host).readAhead('How much does the dev hold?');
    expect(fast.read).toEqual([]);
  });
});
