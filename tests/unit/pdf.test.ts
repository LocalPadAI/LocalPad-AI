import { readFileSync } from 'node:fs';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { describe, expect, it } from 'vitest';
import { onPage, skippedPages, splitDocument } from '@/lib/documents';
import { LIMITS } from '@/lib/manifest';
import { lines, paragraphs, withoutRepeats } from '@/lib/pdf';

/** The same steps as in the browser, on a real file, without the worker. */
async function text(name: string): Promise<string[]> {
  const document = await getDocument({ data: new Uint8Array(readFileSync(`tests/fixtures/pdf/${name}`)), verbosity: 0 }).promise;
  const pages = [];
  for (let n = 1; n <= document.numPages; n++) pages.push(lines((await (await document.getPage(n)).getTextContent()).items.filter((i) => 'str' in i)));
  return withoutRepeats(pages).map(paragraphs);
}

describe('the text of a PDF', () => {
  it('keeps headings and paragraphs, joins split words and follows columns, without headers and page numbers', async () => {
    expect(await text('handbook.pdf')).toEqual([
      'Membership\n\nAnyone can join the club. A new member pays a deposit of 40 euros, which is returned when they leave after at least one season.\n\nMembers meet on the last Friday of each month.',
      'Boats\n\nThe club owns three boats. Book one at least two days ahead by writing to the harbour desk.',
      '',
      'Winter storage\n\nBoats are stored in the north shed from November and are brought back in April. Storage costs 12 euros a month.',
    ]);
  });
  it('is empty for a page that is only a picture', async () => expect(await text('scan.pdf')).toEqual(['']));
  it('names the page in every title, within the limit', () => {
    expect(onPage(splitDocument('handbook.txt', 'Boats\n\nThe club owns three boats.'), 2)).toEqual([{ title: 'Boats, page 2', body: 'The club owns three boats.' }]);
    const [long] = onPage([{ title: 'word '.repeat(17).trim(), body: 'x' }], 104);
    expect(long!.title.length).toBeLessThanOrEqual(LIMITS.noteTitle);
    expect(long!.title).toMatch(/…, page 104$/);
  });
  it('says which pages are missing', () => {
    expect(skippedPages([3])).toContain('Page 3 has no text');
    expect(skippedPages([1, 2, 3, 4, 5, 6, 7])).toContain('7 pages have no text that can be read, so they’re left out: 1, 2, 3, 4, 5, 6 and more.');
  });
});
