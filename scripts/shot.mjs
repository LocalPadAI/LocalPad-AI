// node scripts/shot.mjs <out-dir> <width>x<height> <path> [path...]   Screenshots of the running dev server.
import { mkdir } from 'node:fs/promises';
import { chromium } from '@playwright/test';
const [out, size, ...paths] = process.argv.slice(2);
const [width, height] = size.split('x').map(Number);
await mkdir(out, { recursive: true });
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width, height }, reducedMotion: 'reduce', hasTouch: width < 800 });
page.on('console', (m) => ['error', 'warning'].includes(m.type()) && console.log(m.type(), m.text().slice(0, 400)));
page.on('pageerror', (e) => console.log('pageerror', e.message.slice(0, 400)));
for (const p of paths) {
  await page.goto(`${process.env.BASE ?? 'http://localhost:3100'}${p}`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(700);
  const file = `${out}/${width}${p.replace(/[^a-z0-9]+/gi, '-')}.png`;
  await page.screenshot({ path: file, fullPage: process.env.FULL === '1' });
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  console.log(file, wide > 0 ? `OVERFLOWS by ${wide}px` : 'ok');
}
await browser.close();
