import { describe, expect, it } from 'vitest';
import { QUESTION } from '@/components/technology/stops';
import { LYRA } from '@/fixtures';
import { CHECKS } from '@/lib/checks';

describe('the run on record', () => {
  const { question, source } = CHECKS.real.offline;

  // /technology shows the recorded answer under this question.
  it('answers the question that /technology follows', () => expect(question).toBe(QUESTION));

  it('cites a note that Lyra still has', () => expect(LYRA.manifest.knowledge.map((n) => n.title)).toContain(source));
});
