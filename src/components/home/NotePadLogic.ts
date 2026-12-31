import { LYRA } from '@/fixtures';
import { quoteFor, retrieve, sentences, terms } from '@/lib/retrieval';

export type NoteId = 'dev' | 'chat';
export type Notes = Record<NoteId, string>;
/** `mark` is a span of the note body, `line` the quoted sentence it belongs to. */
export type Found = { noteId: NoteId; title: string; line: string; mark: Span; lineMark: Span };
export type Result = { question: string; found: Found | null };
export type Span = readonly [start: number, end: number];

const { manifest } = LYRA;
const note = (id: NoteId) => manifest.knowledge.find((n) => n.id === id)!;
export const TITLES: Record<NoteId, string> = { dev: note('dev').title, chat: note('chat').title };
export const ORIGINAL: Notes = { dev: note('dev').body, chat: note('chat').body };
export const LISTING_QUESTION = 'Is there a listing date?';
/** The line that answers it, offered when no note does. */
export const LISTING = 'There is no listing date.';
export const QUESTIONS = ['How much does the dev hold?', 'How long is the dev wallet locked?', 'Who can read this chat?', LISTING_QUESTION] as const;

/** The same lookup every agent page uses, over Lyra's manifest with the visitor's text in it. */
export function answer(notes: Notes, question: string): Result {
  const edited = { ...manifest, knowledge: manifest.knowledge.map((n) => ({ ...n, body: notes[n.id as NoteId] ?? n.body })) };
  const [best] = retrieve(edited, question);
  if (!best) return { question, found: null };
  const line = quoteFor(question, best);
  const at = best.start + Math.max(0, best.text.indexOf(line));
  const [from, to] = keyWords(question, line);
  return { question, found: { noteId: best.noteId as NoteId, title: best.title, line, lineMark: [from, to], mark: [at + from, at + to] } };
}

const SHARE = /\b(\d{1,3})(?:\.\d+)?\s?%/;
const LOCK = /\bnot locked\b|\blocked for (\d{1,3}) months?\b/i;
/** Days, times and amounts, each with the unit that follows it. */
const FACT = /\b(?:mon|tues|wednes|thurs|fri|satur|sun)days?\b|\b\d{1,2}:\d{2}(?:\s?(?:am|pm))?(?:\s[A-Z]{3,4}\b)?|\b\d[\d,.]*(?:\s?[\p{L}%]+)?/giu;

/** The words that answer: the facts, joined to what the question asked about, or else the whole line. */
export function keyWords(question: string, line: string): Span {
  const facts = [...line.matchAll(FACT)];
  if (!facts.length) return [0, line.replace(/[.!?\s]+$/, '').length];
  const asked = new Set(terms(question));
  const near = [...line.matchAll(/[\p{L}\p{N}]+/gu)].filter((w) => terms(w[0]).some((t) => asked.has(t)));
  // "dev holds 5% of the supply" reads as one phrase; a word far from the number does not belong to it.
  const lead = near.filter((w) => w.index < facts[0]!.index && facts[0]!.index - w.index < 26).map((w) => w.index);
  const last = facts.at(-1)!;
  return [Math.min(facts[0]!.index, ...lead), last.index + last[0].replace(/[.,]+$/, '').length];
}

/** The locks on offer, in months. 0 is no lock. */
export const LOCKS = [0, 3, 6, 12, 24] as const;
export const MOST = 50;

/** The first percentage in the note, or null when it names none. */
export function shareIn(body: string): number | null {
  const n = Number(body.match(SHARE)?.[1] ?? NaN);
  return n <= 100 ? n : null;
}
export const withShare = (body: string, share: number): string =>
  SHARE.test(body) ? body.replace(SHARE, `${share}%`) : addLine(body, `The dev holds ${share}% of the supply.`);

export function lockIn(body: string): number | null {
  const m = body.match(LOCK);
  return m ? Number(m[1] ?? 0) : null;
}
export function withLock(body: string, months: number): string {
  const words = months ? `locked for ${months} months` : 'not locked';
  return LOCK.test(body) ? body.replace(LOCK, words) : addLine(body, `The dev’s share is ${words}.`);
}
export const addLine = (body: string, line: string) => (body.trim() ? `${body.trimEnd()} ${line}` : line);

/** Where the resting caret waits: after the first sentence, the one people change. */
export const caretAt = (body: string) => sentences(body)[0]?.text.length ?? 0;

export const sameFound = (a: Found | null, b: Found | null) =>
  a === b || (!!a && !!b && a.noteId === b.noteId && a.line === b.line && a.lineMark[0] === b.lineMark[0] && a.lineMark[1] === b.lineMark[1]);

/** A word on the answer line. `ghost` is the word it replaced, shown while it gives way. */
export type Word = { id: number; text: string; ghost?: string; order: number };
export type Line = { words: Word[]; next: number };

/** Keeps the words that did not change, so only the new ones write themselves in. */
export function rewrite(prev: Line, line: string): Line {
  const words = line.split(/\s+/).filter(Boolean);
  const old = prev.words;
  const size = Array.from({ length: old.length + 1 }, () => new Array<number>(words.length + 1).fill(0));
  for (let i = old.length - 1; i >= 0; i--) for (let j = words.length - 1; j >= 0; j--) size[i]![j] = old[i]!.text === words[j] ? size[i + 1]![j + 1]! + 1 : Math.max(size[i + 1]![j]!, size[i]![j + 1]!);
  const out: Word[] = [];
  let next = prev.next;
  let order = 0;
  let gone: string[] = [];
  let i = 0;
  for (let j = 0; j < words.length;) {
    if (i < old.length && old[i]!.text === words[j]) {
      out.push({ id: old[i]!.id, text: words[j]!, order: old[i]!.order });
      gone = [];
      i++; j++;
    } else if (i < old.length && size[i + 1]![j]! >= size[i]![j + 1]!) gone.push(old[i++]!.text);
    else out.push({ id: next++, text: words[j++]!, ghost: gone.shift(), order: order++ });
  }
  return { words: out, next };
}
