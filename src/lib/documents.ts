import { byteLength, canonicalize, LIMITS, normalizeText, type Manifest, type Note } from './manifest';
import { MAX_EXCERPTS, retrieve, sentences, type Excerpt } from './retrieval';

/**
 * Turns a PDF, text or Markdown file into notes, in the browser. A document is only ever data: it is cut
 * into plain text, shown to the person before anything is kept, and quoted to the model as a note.
 */
export type Piece = { title: string; body: string };
export const DOCUMENT = { bytes: 1024 * 1024, pdfBytes: 20 * 1024 * 1024, accept: '.pdf,application/pdf,.txt,.md,.markdown,text/plain,text/markdown' } as const;
/** Passages one agent can search in a visitor's own files. */
export const OWN_PIECES = 300;
/** A note reads well, and is found precisely, at about this length. Sections are never merged to reach it. */
const COMFORTABLE = 900;

export class DocumentError extends Error {}

/** `skipped` says which pages of a PDF hold no text, because a person would otherwise trust them to be here. */
export type Reading = { pieces: Piece[]; skipped: string | null };

export async function readFile(file: File): Promise<Reading> {
  if (/\.pdf$/i.test(file.name)) return readPdfFile(file);
  if (!/\.(txt|md|markdown)$/i.test(file.name)) throw new DocumentError(`${file.name} isn’t a .pdf, .txt or .md file.`);
  if (file.size > DOCUMENT.bytes) throw new DocumentError(`${file.name} is larger than 1 MB. Split it into smaller files.`);
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer());
  } catch {
    throw new DocumentError(`${file.name} isn’t saved as UTF-8 text. Save it again as plain text and try once more.`);
  }
  if (text.includes('\u0000')) throw new DocumentError(`${file.name} isn’t a text file.`);
  const pieces = splitDocument(file.name, text);
  if (!pieces.length) throw new DocumentError(`${file.name} has no text in it.`);
  return { pieces, skipped: null };
}

async function readPdfFile(file: File): Promise<Reading> {
  if (file.size > DOCUMENT.pdfBytes) throw new DocumentError(`${file.name} is larger than 20 MB. Split it into smaller files.`);
  const { readPdf, PdfError, PDF_PAGES } = await import('./pdf');
  const read = await readPdf(new Uint8Array(await file.arrayBuffer())).catch((cause) => {
    const why = cause instanceof PdfError ? cause.why : 'broken';
    throw new DocumentError(why === 'password' ? `${file.name} is locked with a password. Save a copy without one and try again.`
      : why === 'pages' ? `${file.name} has ${(cause as { count: number }).count} pages, and ${PDF_PAGES} is the most that can be read. Split it into smaller files.`
        : `${file.name} couldn’t be read. It may be damaged.`);
  });
  const pieces = read.pages.flatMap((p) => onPage(splitDocument(file.name.replace(/\.pdf$/i, '.txt'), p.text), p.number));
  if (!pieces.length) throw new DocumentError(`${file.name} has no text that can be read. Its pages are probably pictures.`);
  return { pieces, skipped: read.empty.length ? skippedPages(read.empty) : null };
}

/** The page is part of the title, so it is shown with every quote and survives in a published note. */
export function onPage(pieces: Piece[], page: number): Piece[] {
  const where = `, page ${page}`;
  return pieces.map((p) => ({ title: `${clip(p.title, LIMITS.noteTitle - where.length)}${where}`, body: p.body }));
}
export function skippedPages(empty: number[]): string {
  if (empty.length === 1) return `Page ${empty[0]} has no text that can be read, so it’s left out. It’s probably a picture.`;
  const some = empty.slice(0, 6).join(', ');
  return `${empty.length} pages have no text that can be read, so they’re left out: ${some}${empty.length > 6 ? ' and more' : ''}. They’re probably pictures.`;
}

export function splitDocument(fileName: string, raw: string): Piece[] {
  const text = raw.replace(/^\ufeff/, '').replace(/\r\n?/g, '\n');
  const sections = /\.(md|markdown)$/i.test(fileName) ? markdownSections(text) : textSections(text);
  const named = fileName.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ').trim();
  const fallback = named ? named[0]!.toUpperCase() + named.slice(1) : 'Document';
  return sections.flatMap(({ title, body, headed }) => {
    const parts = cut(normalizeText(body), headed ? LIMITS.noteBody : COMFORTABLE);
    const base = normalizeText(title ?? '').replace(/\s+/g, ' ');
    return parts.map((part, i): Piece => {
      if (!base) return { title: clip(sections.length === 1 && parts.length === 1 ? fallback : opening(part), LIMITS.noteTitle), body: part };
      const number = parts.length > 1 ? ` (${i + 1})` : '';
      return { title: `${clip(base, LIMITS.noteTitle - number.length)}${number}`, body: part };
    });
  });
}

type Section = { title: string | null; body: string; headed: boolean };

/** One section for each heading. Marks that only format the text are taken out. */
function markdownSections(text: string): Section[] {
  const lines = text.replace(/^---\n[\s\S]*?\n---(\n|$)/, '').replace(/<!--[\s\S]*?-->/g, '').split('\n');
  const out: Section[] = [];
  let title: string | null = null;
  let body: string[] = [];
  let fence: string | null = null;
  const close = () => {
    const joined = body.join('\n').replace(/\n{3,}/g, '\n\n').trim();
    if (joined) out.push({ title, body: joined, headed: title !== null });
    body = [];
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    const mark = /^\s{0,3}(`{3,}|~{3,})/.exec(line)?.[1];
    if (mark) {
      if (!fence) fence = mark;
      else if (mark[0] === fence[0] && mark.length >= fence.length) fence = null;
      continue;
    }
    if (fence) { body.push(line); continue; }
    const heading = /^\s{0,3}#{1,6}\s+(.*?)\s*#*\s*$/.exec(line)?.[1] ?? (line.trim() && /^\s{0,3}(=+|-{2,})\s*$/.test(lines[i + 1] ?? '') && !/^\s*([-*+>|]|\d+[.)])/.test(line) ? line : undefined);
    if (heading !== undefined) {
      close();
      title = inline(heading) || null;
      if (/^\s{0,3}(=+|-{2,})\s*$/.test(lines[i + 1] ?? '') && !/^\s{0,3}#/.test(line)) i++;
      continue;
    }
    if (/^\s{0,3}([-*_]\s*){3,}$/.test(line) || /^\s*\|?[\s:|-]+\|[\s:|-]*$/.test(line) || /^\s{0,3}\[[^\]]+\]:\s/.test(line)) continue; // rules, table borders, link definitions
    body.push(inline(line));
  }
  close();
  return out;
}

function inline(line: string): string {
  return line
    .replace(/^\s{0,3}(>\s?)+/, '').replace(/^(\s*)[*+]\s+/, '$1- ')
    .replace(/^\s*\|\s*(.*?)\s*\|\s*$/, '$1').replace(/\s+\|\s+/g, ', ')
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\((https?:[^)\s]+)[^)]*\)/g, '$1 ($2)').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/\[([^\]]+)\]\[[^\]]*\]/g, '$1')
    .replace(/<\/?[a-z][^>]*>/gi, '')
    .replace(/(\*\*|__)(?=\S)(.+?)\1/g, '$2').replace(/(^|[^\w*])\*(?=\S)([^*]+?)\*(?!\w)/g, '$1$2').replace(/(^|\W)_(?=\S)([^_]+?)_(?!\w)/g, '$1$2').replace(/~~(.+?)~~/g, '$1').replace(/`([^`]+)`/g, '$1')
    .replace(/\\([\\`*_{}[\]()#+\-.!>|~])/g, '$1').trimEnd();
}

/** Plain text has no headings, so a short line on its own that ends without a stop is taken for one. */
function textSections(text: string): Section[] {
  const blocks = text.split(/\n[ \t]*\n+/).map((b) => b.trim()).filter(Boolean);
  const isHeading = (b: string, i: number) => i < blocks.length - 1 && !b.includes('\n') && b.length <= 60 && !/[.!?:;,]$/.test(b) && !/^[-*•\d]/.test(b);
  const out: Section[] = [];
  for (const [i, block] of blocks.entries()) {
    const last = out.at(-1);
    if (isHeading(block, i) && !(last?.headed && !last.body)) out.push({ title: block, body: '', headed: true });
    else if (last && (last.headed || last.body.length + block.length < COMFORTABLE)) last.body += `${last.body ? '\n\n' : ''}${block}`;
    else out.push({ title: null, body: block, headed: false });
  }
  return out.filter((s) => s.body);
}

/** Cuts at paragraphs, then at sentences, and inside a sentence only when it is longer than a whole note. */
function cut(text: string, size: number): string[] {
  if (text.length <= size) return text ? [text] : [];
  const units = text.split(/\n{2,}/).flatMap((p) => (p.length <= size ? [{ text: p, gap: '\n\n' }] : sentences(p).flatMap((s, i) => slices(s.text, size).map((t, j) => ({ text: t, gap: i || j ? ' ' : '\n\n' })))));
  const out: string[] = [];
  let now = '';
  for (const unit of units) {
    if (now && now.length + unit.gap.length + unit.text.length > size) { out.push(now); now = unit.text; }
    else now += (now ? unit.gap : '') + unit.text;
  }
  if (now) out.push(now);
  return out.map((t) => t.trim()).filter(Boolean);
}
function slices(text: string, size: number): string[] {
  const out: string[] = [];
  let rest = text;
  while (rest.length > size) {
    const space = rest.lastIndexOf(' ', size);
    const at = space > size / 2 ? space : size;
    out.push(rest.slice(0, at));
    rest = rest.slice(at).trimStart();
  }
  return rest ? [...out, rest] : out;
}

const opening = (body: string) => (sentences(body)[0]?.text ?? body).replace(/\s+/g, ' ').replace(/^- /, '').replace(/[.:;,]$/, '');
function clip(text: string, max: number): string {
  if (text.length <= max) return text;
  const at = text.lastIndexOf(' ', max - 1);
  return `${text.slice(0, at > max / 2 ? at : max - 1).trimEnd()}…`;
}

export const toNote = ({ title, body }: Piece, prefix = 'note'): Note => ({ id: `${prefix}-${crypto.randomUUID().slice(0, 8)}`, title, body });

/** Why these notes don't fit beside the ones an agent already has, or null. */
export function overLimit(manifest: Manifest, adding: Note[]): string | null {
  const room = LIMITS.notes - manifest.knowledge.length;
  if (adding.length > room) return room > 0 ? `There is room for ${room} more ${room === 1 ? 'note' : 'notes'}. An agent can hold ${LIMITS.notes}.` : `This agent already has all ${LIMITS.notes} notes it can hold.`;
  const size = byteLength(canonicalize({ ...manifest, knowledge: [...manifest.knowledge, ...adding] }));
  return size > LIMITS.bytes ? `With these the agent is ${Math.ceil(size / 1024)} KB, and the limit is ${LIMITS.bytes / 1024} KB. Leave some out.` : null;
}

/** A visitor's own documents, searched beside an agent's public notes. They are never part of the manifest. */
export function searchBoth(manifest: Manifest, own: readonly Note[], question: string): Excerpt[] {
  const found = retrieve(manifest, question);
  if (!own.length) return found;
  const mine = retrieve({ ...manifest, knowledge: [...own], answers: undefined }, question).map((e): Excerpt => ({ ...e, own: true }));
  // Scores from two separate searches can't be compared. How much of the question each one covers can.
  return [...found, ...mine].sort((a, b) => b.coverage - a.coverage || Number(a.own ?? 0) - Number(b.own ?? 0) || b.score - a.score).slice(0, MAX_EXCERPTS);
}
