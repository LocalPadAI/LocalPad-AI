const LABEL = /^\s*(?:\*{0,2}(?:notes?|answer)\*{0,2}\s*:\*{0,2}\s*)+/i;
const LABEL_START = /^\s*\*{0,2}(?:n|no|not|note|notes|a|an|ans|answ|answe|answer)?\*{0,2}\s*$/i;
const REFUSAL = /\s*the notes (?:don[’']t|do not) say\.?\s*$/i;

/**
 * Small models echo the prompt's "Notes:" label, and sometimes add the refusal line after a real
 * answer. Both are removed. A reply that is only the refusal is kept as it is.
 */
export function tidyReply(reply: string, finished: boolean): string {
  if (!finished && LABEL_START.test(reply)) return '';
  const text = reply.replace(LABEL, '');
  if (!finished) return text;
  const answer = text.replace(REFUSAL, '').trimEnd();
  return answer || text.trim() || reply.trim();
}
