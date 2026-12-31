// Regenerates the pictures of the Studio on the home page, from the Studio itself.
//   npm run dev   then   node scripts/capture-studio.mjs
// It opens the Lyra example, fills in the optional description, and photographs the three steps below
// the site header. The real engine is used for the device check, so the test panel shows what a
// visitor with a compatible browser sees before starting. Nothing is downloaded and nothing is asked.
import { mkdir, stat } from 'node:fs/promises';
import { chromium } from '@playwright/test';
import sharp from 'sharp';

const BASE = process.env.BASE ?? 'http://localhost:3100';
const OUT = new URL('../public/home/', import.meta.url).pathname;
const VIEWS = [
  { name: 'desktop', width: 1440, height: 884, top: 112, widths: [2880, 1440] },
  { name: 'phone', width: 390, height: 800, top: 84, widths: [780] },
];
const STEPS = [['token', 'Token'], ['agent', 'Agent'], ['review', 'Review']];

await mkdir(OUT, { recursive: true });
// A software graphics adapter is enough for the check. It is never given a model.
const browser = await chromium.launch({ args: ['--enable-unsafe-webgpu', '--use-webgpu-adapter=swiftshader', '--enable-features=Vulkan'] });
for (const view of VIEWS) {
  const page = await browser.newPage({ viewport: { width: view.width, height: view.height }, deviceScaleFactor: 2, reducedMotion: 'reduce', hasTouch: view.name === 'phone' });
  // A development server may be set to the simulated engine. The pictures use the real one.
  page.on('console', (m) => { if (m.type() === 'error') console.log('page error:', m.text().slice(0, 300)); });
  await page.addInitScript(() => addEventListener('load', () => setTimeout(() => document.documentElement.removeAttribute('data-engine'), 1500)));
  await page.goto(`${BASE}/create`, { waitUntil: 'networkidle' });
  await page.locator('html:not([data-engine])').waitFor();
  // The badge of the development server is not part of the Studio.
  await page.addStyleTag({ content: 'nextjs-portal { display: none !important; }' });
  await page.getByRole('button', { name: /Open Lyra as an example/ }).click();
  const go = async (label) => {
    await page.getByRole('button', { name: /^Step \d of 3/ }).click();
    await page.getByRole('menuitemradio', { name: new RegExp(label) }).click();
  };
  await go('Token');
  await page.getByLabel('Description').fill('Turns rough community notes into short, clear announcements.');
  for (const [key, label] of STEPS) {
    if (key !== 'token') await go(label);
    if (key === 'agent' && view.name === 'desktop') await page.getByRole('button', { name: 'Download & run' }).waitFor();
    if (key === 'review') await page.getByText('SHA-256 of this draft').waitFor();
    await page.evaluate(() => { document.activeElement?.blur(); scrollTo(0, 0); });
    await page.waitForTimeout(900);
    if (await page.getByText(/^Simulated/).count()) throw new Error(`${key}: the simulated engine is showing`);
    const png = await page.screenshot({ clip: { x: 0, y: view.top, width: view.width, height: view.height - view.top } });
    for (const width of view.widths) {
      const file = `${OUT}studio-${key}-${view.name}-${width}`;
      const image = sharp(png).resize({ width });
      await image.clone().avif({ quality: 62, effort: 6, chromaSubsampling: '4:4:4' }).toFile(`${file}.avif`);
      if (width !== 2880) await image.clone().webp({ quality: 84, effort: 6 }).toFile(`${file}.webp`);
      console.log(`${file}.avif`, Math.round((await stat(`${file}.avif`)).size / 1024), 'KB');
    }
  }
  await page.close();
}
await browser.close();
