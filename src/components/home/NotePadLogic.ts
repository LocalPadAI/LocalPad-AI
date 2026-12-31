import { LYRA } from '@/fixtures';
import { quoteFor, retrieve, sentences, terms } from '@/lib/retrieval';

export type NoteId = 'hours' | 'welcome';
export type Notes = Record<NoteId, string>;
/** `mark` is a span of the note body, `line` the quoted sentence it belongs to. */
export type Found = { noteId: NoteId; title: string; line: string; mark: Span; lineMark: Span };
export type Result = { question: string; found: Found | null };
export type Span = readonly [start: number, end: number];

const { manifest } = LYRA;
const note = (id: NoteId) => manifest.knowledge.find((n) => n.id === id)!;
export const TITLES: Record<NoteId, string> = { hours: note('hours').title, welcome: note('welcome').title };
export const ORIGINAL: Notes = { hours: note('hours').body, welcome: note('welcome').body };
export const FEE = 'There is no fee to join.';
export const QUESTIONS = ['When are office hours?', 'How long can a draft be?', 'How do I introduce myself?', 'Is there a fee?'] as const;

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

const DAY = /\b(mon|tues|wednes|thurs|fri|satur|sun)day(s?)\b/i;
const TIME = /\b(\d{1,2}):(\d{2})\b(?:\s?(am|pm)\b)?|\b(\d{1,2})\s?(am|pm)\b/i;
/** Days, times and amounts, each with the unit that follows it. */
const FACT = /\b(?:mon|tues|wednes|thurs|fri|satur|sun)days?\b|\b\d{1,2}:\d{2}(?:\s?(?:am|pm))?(?:\s[A-Z]{3,4}\b)?|\b\d[\d,.]*(?:\s?[\p{L}%]+)?/giu;

/** The words that answer: the facts, joined to what the question asked about, or else the whole line. */
export function keyWords(question: string, line: string): Span {
  const facts = [...line.matchAll(FACT)];
  if (!facts.length) return [0, line.replace(/[.!?\s]+$/, '').length];
  const asked = new Set(terms(question));
  const near = [...line.matchAll(/[\p{L}\p{N}]+/gu)].filter((w) => terms(w[0]).some((t) => asked.has(t)));
  // "draft of fewer than 200 words" reads as one phrase; "Writing feedback ... 17:00" does not.
  const lead = near.filter((w) => w.index < facts[0]!.index && facts[0]!.index - w.index < 26).map((w) => w.index);
  const last = facts.at(-1)!;
  return [Math.min(facts[0]!.index, ...lead), last.index + last[0].replace(/[.,]+$/, '').length];
}

export const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'] as const;

export function dayIn(body: string): string | null {
  const stem = body.match(DAY)?.[1]?.toLowerCase();
  return DAYS.find((d) => stem !== undefined && d.toLowerCase() === `${stem}day`) ?? null;
}
export function withDay(body: string, day: string): string {
  return DAY.test(body) ? body.replace(DAY, (_, __, plural: string) => day + plural) : addLine(body, `Office hours are on ${day}s.`);
}

/** Minutes after midnight, or null when the note names no time. */
export function timeIn(body: string): number | null {
  const m = body.match(TIME);
  if (!m) return null;
  const half = (m[3] ?? m[5])?.toLowerCase();
  const hour = Number(m[1] ?? m[4]);
  const total = (half ? (hour % 12) + (half === 'pm' ? 12 : 0) : hour) * 60 + Number(m[2] ?? 0);
  return total < 1440 ? total : null;
}
export const clock = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
export function withTime(body: string, minutes: number): string {
  return TIME.test(body) ? body.replace(TIME, clock(minutes)) : addLine(body, `Office hours start at ${clock(minutes)} UTC.`);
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
