import { expect, test } from '@playwright/test';

const PAGES = ['/roadmap', '/terms', '/privacy'] as const;

test('the footer reaches every page and shows only links that exist', async ({ page, request }) => {
  await page.goto('/roadmap');
  const footer = page.getByRole('contentinfo');
  for (const group of ['Use', 'Understand', 'Legal']) await expect(footer.getByRole('list', { name: group })).toBeVisible();
  const hrefs = await footer.getByRole('link').evaluateAll((links) => links.map((a) => a.getAttribute('href') ?? ''));
  expect(hrefs).toEqual(expect.arrayContaining(['/discover', '/create', '/device', '/how-it-works', '/technology', '/proof', '/roadmap', '/terms', '/privacy']));
  for (const href of hrefs) {
    if (href.startsWith('/')) expect((await request.get(href)).status(), href).toBe(200);
    else expect(href).toMatch(/^(https:\/\/|mailto:)[^\s]+$/);
  }
  await footer.getByRole('link', { name: 'Privacy' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Privacy' })).toBeVisible();
});

test('the header links to Proof and never collides', async ({ page }) => {
  await page.goto('/terms');
  await expect(page.getByRole('banner').getByRole('link', { name: 'Proof' })).toHaveAttribute('href', '/proof');
  for (const width of [801, 900, 1000, 1100]) {
    await page.setViewportSize({ width, height: 800 });
    const gaps = await page.evaluate(() => {
      const box = (s: string) => document.querySelector(`.site-header ${s}`)!.getBoundingClientRect();
      return [box('.site-nav').left - box('.brand').right, box('.header-end').left - box('.site-nav').right];
    });
    for (const gap of gaps) expect(gap, `at ${width}`).toBeGreaterThan(24);
  }
  await page.goto('/create');
  await expect(page.getByRole('banner').getByRole('link', { name: 'Creator studio' })).toBeVisible();
});

test('the roadmap reads as text and its threads rest while the model works', async ({ page }) => {
  await page.goto('/roadmap');
  for (const state of ['Works now', 'Next', 'Later']) {
    const region = page.getByRole('region', { name: state });
    await expect(region.getByRole('listitem').first()).toBeVisible();
  }
  await expect(page.locator('.loom[data-ready]')).toBeVisible();
  const loose = page.locator('.loom-loose');
  await page.getByRole('heading', { name: 'Next', exact: true }).scrollIntoViewIfNeeded();
  const picture = () => loose.evaluate((c: HTMLCanvasElement) => c.toDataURL());
  const first = await picture();
  await expect.poll(async () => (await picture()) !== first).toBe(true);
  await page.evaluate(() => document.documentElement.setAttribute('data-busy', ''));
  await page.waitForTimeout(150);
  const resting = await picture();
  await page.waitForTimeout(300);
  expect(await picture()).toBe(resting);
});

test('the legal pages say what the code does with cookies and have working section links', async ({ page, context }) => {
  await page.goto('/privacy');
  await page.getByRole('navigation', { name: 'On this page' }).getByRole('link', { name: 'Cookies and tracking' }).click();
  await expect(page.getByRole('heading', { name: 'Cookies and tracking' })).toBeInViewport();
  await page.goto('/examples/lyra');
  expect(await context.cookies()).toEqual([]);
});

test('nothing scrolls sideways', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  for (const path of PAGES) {
    await page.goto(path);
    for (const width of [320, 390, 768, 1024, 1440, 1920]) {
      await page.setViewportSize({ width, height: 800 });
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - innerWidth), { message: `${path} at ${width}` }).toBeLessThanOrEqual(0);
    }
  }
});
