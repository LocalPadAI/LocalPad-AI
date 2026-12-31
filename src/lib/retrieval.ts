import { passages, type Manifest } from './manifest';

/**
 * Deterministic BM25 over the public notes and written answers of one agent revision. There is no index shared between
 * agents: callers pass the manifest, and the result carries the revision it came from.
 */
export type Chunk = { noteId: string; revision: number; title: string; text: string; start: number; end: number };
/** `own` marks a visitor's private document, which is not one of the agent's notes. */
export type Excerpt = Chunk & { score: number; coverage: number; own?: true };

export const MAX_EXCERPTS = 3;
/** Tuned against tests/unit/retrieval.test.ts. Coverage is the idf-weighted share of the question a chunk matches. */
export const MIN_COVERAGE = 0.51;

const STOP = new Set(
  ('a about above after again all also am an and any are as at be because been before being but by can could did do does doing down during each few for from further get give go going got had has have having he her here hers him his how i if in into is it its just know let like look many may me mean means might more most much must my need no not now of off on once one only or other our out over own please same say she should show so some such tell than that the their them then there these they thing things this those through to too under until up us use very want was way we week what when where which while who whom why will with work works would yes you your today currently tomorrow yesterday day explain long time kind myself yourself itself anyone anybody someone somebody everyone everybody else')
    .split(' '),
);
/** The same for Chinese and Japanese: question words and grammar, which match every note. */
const STOP_CJK = new Set('什么 什麼 时候 時候 哪里 哪裡 哪个 怎么 怎麼 如何 为什么 為什麼 多少 可以 是否 我们 我們 你们 你們 这个 這個 那个 那個 です ます ですか ますか いつ どこ なに なぜ どう どの どんな から まで する した して ある いる この その あの こと もの ください'.split(' '));
/** These are written without spaces, so the browser's own dictionary splits them. */
const UNSPACED = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u;
const segmenter = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter('ja', { granularity: 'word' }) : null;
const split = (run: string) => (segmenter && UNSPACED.test(run) ? [...segmenter.segment(run)].map((s) => s.segment).filter((w) => !STOP_CJK.has(w)) : [run]);

/** Small suffix stripper. Enough to line up hours/hour, changed/change and drafts/draft. */
export function stem(word: string): string {
  let w = word;
  if (w.length > 4 && w.endsWith('ies')) w = `${w.slice(0, -3)}y`;
  else if (w.length > 4 && /(ss|x|ch|sh)es$/.test(w)) w = w.slice(0, -2);
  else if (w.length > 3 && w.endsWith('s') && !w.endsWith('ss') && !w.endsWith('us') && !w.endsWith('is')) w = w.slice(0, -1);
  if (w.length > 5 && w.endsWith('ing')) w = w.slice(0, -3);
  else if (w.length > 4 && w.endsWith('ed')) w = w.slice(0, -2);
  if (w.length > 4 && w.endsWith('e')) w = w.slice(0, -1);
  if (w.length > 4 && w.at(-1) === w.at(-2) && !/[aeiouls]$/.test(w)) w = w.slice(0, -1);
  return w;
}

export function terms(text: string, ignore: ReadonlySet<string> = new Set()): string[] {
  return (text.normalize('NFKC').toLowerCase().match(/[\p{L}\p{M}\p{N}ー]+/gu) ?? [])
    .flatMap(split)
    .filter((w) => w.length > 1 && !STOP.has(w))
    .map(stem)
    .filter((w) => !STOP.has(w) && !ignore.has(w));
}

const CHUNK_CHARS = 420;

export function chunkManifest(manifest: Manifest): Chunk[] {
  return passages(manifest).flatMap((note) => {
    const chunks: Chunk[] = [];
    let start = 0;
    let cursor = 0;
    const push = (end: number) => {
      const raw = note.body.slice(start, end);
      const lead = raw.length - raw.trimStart().length;
      const text = raw.trim();
      if (text) chunks.push({ noteId: note.id, revision: manifest.revision, title: note.title, text, start: start + lead, end: start + lead + text.length });
      start = end;
    };
    for (const s of sentences(note.body)) {
      if (cursor > start && s.end - start > CHUNK_CHARS) push(cursor);
      cursor = s.end;
    }
    push(note.body.length);
    return chunks;
  });
}

/** Sentence spans that do not split `17:00 UTC`, `e.g.` style abbreviations or decimals. */
export function sentences(text: string): { text: string; start: number; end: number }[] {
  const out: { text: string; start: number; end: number }[] = [];
  const re = /[^.!?。！？\n]+(?:[.!?](?!\s+[\p{Lu}\p{N}"“]|\s*\n|\s*$)[^.!?。！？\n]*)*[.!?。！？]*[\s]*/gu;
  for (const m of text.matchAll(re)) if (m[0].trim()) out.push({ text: m[0].trim(), start: m.index, end: m.index + m[0].length });
  return out;
}

export function retrieve(manifest: Manifest, question: string): Excerpt[] {
  const ignore = new Set(terms(`${manifest.name} ${manifest.symbol}`));
  const asked = terms(question, ignore);
  // An agent can be named after its topic. When only its own name is left, the name is the question.
  const query = [...new Set(asked.length ? asked : terms(question))];
  const chunks = chunkManifest(manifest);
  if (!query.length || !chunks.length) return [];

  const also = new Map(manifest.answers?.map((a) => [a.id, a.also.join(' ')]));
  const docs = chunks.map((c) => {
    const words = [...terms(c.title), ...terms(c.title), ...terms(also.get(c.noteId) ?? ''), ...terms(c.text)]; // the title counts twice
    const tf = new Map<string, number>();
    for (const w of words) tf.set(w, (tf.get(w) ?? 0) + 1);
    return { chunk: c, tf, length: words.length };
  });
  const average = docs.reduce((n, d) => n + d.length, 0) / docs.length;
  const idf = (t: string) => {
    const n = docs.filter((d) => d.tf.has(t)).length;
    return Math.log(1 + (docs.length - n + 0.5) / (n + 0.5));
  };
  // A word no note uses still counts against coverage, at the weight of a word one note uses.
  const known = Math.log(1 + (docs.length - 0.5) / 1.5);
  const weights = new Map(query.map((t) => [t, docs.some((d) => d.tf.has(t)) ? Math.max(idf(t), known * 0.5) : known]));
  const total = [...weights.values()].reduce((a, b) => a + b, 0);

  return docs
    .map(({ chunk, tf, length }) => {
      let score = 0;
      let matched = 0;
      for (const t of query) {
        const f = tf.get(t);
        if (!f) continue;
        const w = weights.get(t)!;
        matched += w;
        score += (w * f * 2.2) / (f + 1.2 * (0.25 + (0.75 * length) / average));
      }
      return { ...chunk, score, coverage: total ? matched / total : 0 };
    })
    .filter((e) => e.coverage >= MIN_COVERAGE)
    .sort((a, b) => b.score - a.score || a.noteId.localeCompare(b.noteId) || a.start - b.start)
    .filter((e, _, all) => e.score >= all[0]!.score * 0.45)
    .slice(0, MAX_EXCERPTS);
}

/** The one or two sentences of an excerpt that best match the question, quoted word for word. */
export function quoteFor(question: string, excerpt: Excerpt): string {
  const q = new Set(terms(question));
  const wantsNumber = /\b(when|time|date|day|how (many|much|long)|deadline|open|close)\b/i.test(question);
  const list = sentences(excerpt.text);
  const scored = list.map((s, i) => ({ s, i, n: terms(s.text).filter((t) => q.has(t)).length * 2 + (wantsNumber && /\d|day\b|days\b/i.test(s.text) ? 1.5 : 0) }));
  return (scored.sort((a, b) => b.n - a.n || a.i - b.i)[0]?.s.text ?? excerpt.text).trim();
}

const DAYS = /\b(mon|tues|wednes|thurs|fri|satur|sun)days?\b/gi;
const FIGURES = /\b\d{1,2}:\d{2}\b|\b\d[\d,.]*\b/g;
export function facts(text: string): Set<string> {
  return new Set([
    ...(text.match(DAYS) ?? []).map((d) => d.toLowerCase().replace(/s$/, '')),
    ...(text.match(FIGURES) ?? []).map((n) => n.replace(/[.,]+$/, '').replace(/,/g, '')),
  ]);
}

/** Days, times and numbers the answer states that no excerpt contains. The UI flags these. */
export function unsupportedFacts(answer: string, excerpts: readonly Excerpt[]): string[] {
  const allowed = facts(excerpts.map((e) => `${e.title} ${e.text}`).join(' '));
  return [...facts(answer)].filter((f) => !allowed.has(f));
}

/** Two notes that answer the same question with different days or times. */
export function conflicting(question: string, excerpts: readonly Excerpt[]): boolean {
  const [a, b] = excerpts;
  if (!a || !b || a.noteId === b.noteId || Math.min(a.coverage, b.coverage) < 0.6) return false;
  const pick = (e: Excerpt) => new Set([...facts(quoteFor(question, e))].filter((f) => /day$|:/.test(f)));
  const [x, y] = [pick(a), pick(b)];
  return x.size > 0 && y.size > 0 && ([...x].some((f) => !y.has(f)) || [...y].some((f) => !x.has(f)));
}
