import { expect, test } from '@playwright/test';

test('search engines get a site map whose pages all exist, and each page names itself', async ({ request }) => {
  const robots = await (await request.get('/robots.txt')).text();
  expect(robots).toContain('Disallow: /api/');
  const map = await (await request.get('/sitemap.xml')).text();
  const paths = [...map.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => new URL(m[1]!).pathname);
  expect(paths).toContain('/examples/lyra');
  for (const path of paths) {
    const response = await request.get(path);
    expect(response.status(), path).toBe(200);
    const html = await response.text();
    expect(new URL(/<link rel="canonical" href="([^"]+)"/.exec(html)![1]!).pathname, path).toBe(path);
    const title = /<title>([^<]*)<\/title>/.exec(html)![1]!;
    const shared = /<meta property="og:title" content="([^"]*)"/.exec(html)![1]!;
    expect(shared.split(' ')[0], path).toBe(title.split(' ')[0]);
  }
});
