const LABEL = /^\s*(?:\*{0,2}(?:notes?|answer)\*{0,2}\s*:\*{0,2}\s*)+/i;
const LABEL_START = /^\s*\*{0,2}(?:n|no|not|note|notes|a|an|ans|answ|answe|answer)?\*{0,2}\s*$/i;
const REFUSAL = /\s*the notes (?:don[’']t|do not) say\.?\s*$/i;

/**
 * Small models echo the prompt's "Notes:" label, and sometimes add the refusal line after a real
 * answer. Both are removed. A reply that is only the refusal is kept as it is.
 */
export function tidyReply(reply: string, finished: boolean, question = ''): string {
  if (!finished && LABEL_START.test(reply)) return '';
  const unlabelled = reply.replace(LABEL, '');
  const rest = afterEcho(unlabelled, question);
  if (!finished && rest === '') return ''; // so far it only repeats the question
  const text = rest || unlabelled;
  if (!finished) return text;
  const answer = text.replace(REFUSAL, '').trimEnd();
  return answer || text.trim() || reply.trim();
}

/** What follows a question the model repeated word for word, or the whole reply when it did not. */
function afterEcho(reply: string, question: string): string {
  const letters = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
  const asked = letters(question);
  const said = letters(reply);
  if (!asked || !said) return reply;
  if (asked.startsWith(said)) return '';
  if (!said.startsWith(asked)) return reply;
  let end = 0;
  for (let seen = ''; seen.length < asked.length; end++) seen += letters(reply[end]!);
  // Only a repeat that ends like a sentence. "Office hours are on Thursdays" answers "Office hours".
  const tail = /^[^\p{L}\p{N}]*[?:.\n][^\p{L}\p{N}]*/u.exec(reply.slice(end));
  return tail ? reply.slice(end + tail[0].length) : reply;
}

/** True when the whole reply is the refusal. The note that matched best may still hold the answer. */
export function isRefusal(reply: string): boolean {
  return REFUSAL.test(reply) && !reply.replace(REFUSAL, '').trim();
}

/**
 * True when a text speaks of the words or keys that control a wallet. A project's notes can ask for
 * them, and a small model repeats what it reads, so the interface then says never to share them.
 */
export function namesWalletSecret(text: string): boolean {
  return /\b(?:seed|recovery|secret|mnemonic|backup)[\s-]+(?:phrases?|words?|keys?)\b|\bprivate[\s-]+keys?\b|\bmnemonics?\b/i.test(text);
}

const SENTENCE = /[^.!?\n]+[.!?]+(?=\s|$)|[^\n]+(?=\n)/g;

/**
 * A small model can fall into saying the same sentence until it runs out of room. Returns the reply
 * up to the first sentence it repeats, or null while nothing has repeated.
 */
export function beforeLoop(reply: string): string | null {
  const seen = new Set<string>();
  for (const match of reply.matchAll(SENTENCE)) {
    const key = match[0].toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
    if (key.length < 8) continue;
    if (seen.has(key)) return reply.slice(0, match.index).trimEnd();
    seen.add(key);
  }
  return null;
}
