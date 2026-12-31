import { beforeWorker } from './engine/start-worker';

/**
 * Takes the text out of a PDF, page by page, in this browser. Mozilla's PDF.js does it in a worker
 * that ends with the file. Pages are never drawn, so nothing in the file is run or fetched.
 */
export type PdfPages = { pages: { number: number; text: string }[]; count: number; empty: number[] };
export class PdfError extends Error {
  constructor(readonly why: 'password' | 'broken' | 'pages', readonly count = 0) { super(why); }
}
export const PDF_PAGES = 200;

export async function readPdf(bytes: Uint8Array): Promise<PdfPages> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.min.mjs');
  await beforeWorker();
  const port = new Worker(new URL('pdfjs-dist/legacy/build/pdf.worker.min.mjs', import.meta.url), { type: 'module', name: 'localpad-pdf' });
  // A worker that never loads would leave the reader waiting for ever.
  const failed = new Promise<never>((_, reject) => { port.onerror = () => reject(new PdfError('broken')); });
  const worker = pdfjs.PDFWorker.create({ port });
  const task = pdfjs.getDocument({ data: bytes, worker, disableFontFace: true, useWorkerFetch: false, verbosity: 0 });
  try {
    const document = await Promise.race([task.promise, failed]);
    if (document.numPages > PDF_PAGES) throw new PdfError('pages', document.numPages);
    const read: Line[][] = [];
    for (let n = 1; n <= document.numPages; n++) {
      const page = await document.getPage(n);
      const { items } = await Promise.race([page.getTextContent(), failed]);
      read.push(lines(items.filter((i): i is Extract<typeof i, { str: string }> => 'str' in i)));
      page.cleanup();
    }
    const pages = withoutRepeats(read).map((l, i) => ({ number: i + 1, text: paragraphs(l) }));
    return { pages: pages.filter((p) => p.text), count: pages.length, empty: pages.filter((p) => !p.text).map((p) => p.number) };
  } catch (cause) {
    if (cause instanceof PdfError) throw cause;
    throw new PdfError(cause instanceof Error && cause.name === 'PasswordException' ? 'password' : 'broken');
  } finally {
    await task.destroy().catch(() => {});
    port.terminate();
  }
}

export type Line = { text: string; y: number; height: number };
type Item = { str: string; hasEOL: boolean; transform: number[]; height: number };

export function lines(items: readonly Item[]): Line[] {
  const out: Line[] = [];
  let text = '';
  let y = 0;
  let height = 0;
  const end = () => {
    const clean = text.replace(/\s+/g, ' ').trim();
    if (clean) out.push({ text: clean, y, height });
    text = '';
    height = 0;
  };
  for (const item of items) {
    if (item.str.trim()) {
      if (!text.trim()) y = item.transform[5] ?? 0;
      height = Math.max(height, item.height);
    }
    text += item.str;
    if (item.hasEOL) end();
  }
  end();
  return out;
}

/** A line at the top or bottom of most pages is a header, a footer or a page number, not part of the text. */
export function withoutRepeats(pages: Line[][]): Line[][] {
  if (pages.length < 3) return pages;
  const shape = (l: Line | undefined) => (l ? l.text.replace(/\d+/g, '#') : '');
  const often = (at: 0 | -1) => {
    const seen = new Map<string, number>();
    for (const p of pages) { const s = shape(p.at(at)); if (s) seen.set(s, (seen.get(s) ?? 0) + 1); }
    return new Set([...seen].filter(([, n]) => n >= 3 && n > pages.length / 2).map(([s]) => s));
  };
  const [top, bottom] = [often(0), often(-1)];
  return pages.map((p) => {
    const rest = top.has(shape(p[0])) ? p.slice(1) : p;
    return rest.length && bottom.has(shape(rest.at(-1))) ? rest.slice(0, -1) : rest;
  });
}

/** Joins the lines of a paragraph. A wider gap, a larger letter size or a new column begins the next one. */
export function paragraphs(list: readonly Line[]): string {
  const gaps = list.slice(1).map((l, i) => list[i]!.y - l.y).filter((g) => g > 0).sort((a, b) => a - b);
  const usual = gaps[Math.floor(gaps.length / 4)] ?? 0; // the space between the lines of one paragraph is the most common small one
  let out = '';
  list.forEach((line, i) => {
    const before = list[i - 1];
    if (!before) { out = line.text; return; }
    const gap = before.y - line.y;
    const sized = Math.abs(before.height - line.height) > 0.12 * Math.max(before.height, line.height);
    const listed = /^([-•–*]|\d+[.)])\s/.test(line.text);
    // The text goes on at the top of the next column, so only a finished sentence ends there.
    const apart = gap < 0 ? /[.!?:]$/.test(before.text) : gap > usual * 1.35;
    if (sized || apart) out += `\n\n${line.text}`;
    else if (listed) out += `\n${line.text}`;
    else if (/\p{Ll}[-\u00ad]$/u.test(out) && /^\p{Ll}/u.test(line.text)) out = out.slice(0, -1) + line.text;
    else out += ` ${line.text}`;
  });
  return out;
}
