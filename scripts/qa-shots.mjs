// node scripts/qa-shots.mjs   Takes the pictures listed in QA.md. Needs `npm run build:test` and a server with LOCALPAD_ENGINE=simulated.
import { mkdir } from 'node:fs/promises';
import { chromium } from '@playwright/test';
const BASE = process.env.BASE ?? 'http://localhost:3100';
const OUT = 'docs/qa';
const LONG = 'Bartholomew Featherstonehaugh III';
await mkdir(OUT, { recursive: true });
const browser = await chromium.launch();

async function visit(width, height, { cached = false, live = false, reduced = false, sim = null } = {}, body) {
  const context = await browser.newContext({ viewport: { width, height }, hasTouch: width < 800, reducedMotion: reduced ? 'reduce' : 'no-preference' });
  const page = await context.newPage();
  await page.addInitScript(({ cached, live, sim }) => {
    if (cached) localStorage.setItem('localpad-simulated-cache', 'Qwen3-0.6B-q4f32_1-MLC');
    if (live) localStorage.setItem('localpad-gl', 'always');
    if (sim) globalThis.__localpadSim = sim;
  }, { cached, live, sim });
  const shot = async (name, { fullPage = false, settle = 900 } = {}) => {
    await page.waitForTimeout(settle);
    const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    await page.screenshot({ path: `${OUT}/${name}-${width}.jpg`, type: 'jpeg', quality: 84, fullPage });
    console.log(`${name}-${width}`, wide > 0 ? `OVERFLOWS by ${wide}px` : 'ok');
  };
  const wholePage = async (name) => {
    const steps = await page.evaluate(() => Math.ceil(document.documentElement.scrollHeight / innerHeight));
    for (let i = 0; i < steps; i++) { await page.mouse.wheel(0, height); await page.waitForTimeout(250); }
    await page.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }));
    await shot(name, { fullPage: true });
  };
  await body({ page, shot, wholePage, go: (path) => page.goto(BASE + path) });
  await context.close();
}
const conversation = async ({ page, shot, go }) => {
  await go('/examples/lyra');
  await page.getByRole('button', { name: 'Start with cached model' }).click();
  await page.getByRole('button', { name: 'How much does the dev hold?' }).last().click();
  await page.getByRole('button', { name: 'Again' }).waitFor();
  await shot('conversation');
};
const studio = async ({ page, shot, go }) => {
  await go('/create');
  await page.getByRole('button', { name: /Open Lyra/ }).click();
  await page.waitForURL(/draft=/);
  const link = (step) => `${page.url().split('&step')[0]}&step=${step}`;
  await page.goto(link(2));
  await shot('studio');
  await page.goto(link(3));
  await shot('studio-review');
  await page.goto(link(1));
  await page.getByLabel('Name', { exact: true }).fill(LONG.slice(0, 32));
  await shot('studio-long-name');
};
const jobs = [[1440, 900], [390, 844]].flatMap(([w, h]) => [
  () => visit(w, h, { live: true }, async ({ shot, go, page }) => { await go('/'); await page.locator('.threads[data-ready=true]').waitFor({ timeout: 60_000 }); await shot('home'); }),
  () => visit(w, h, {}, async ({ wholePage, shot, go, page }) => { await go('/'); await wholePage('home-full'); await go('/discover'); await shot('discover'); await go('/technology'); await wholePage('technology'); await go('/device'); await shot('device', { fullPage: true }); await go('/?run=lyra'); await page.getByRole('button', { name: 'Download & run' }).waitFor(); await shot('consent', { settle: 2800 }); }),
  () => visit(w, h, { cached: true }, conversation),
  () => visit(w, h, { cached: true }, studio),
]);
for (const w of [320, 768, 1280]) jobs.push(() => visit(w, 800, { cached: true }, async (v) => { await v.go('/'); await v.wholePage('home-full'); await conversation(v); }));
jobs.push(() => visit(1440, 900, { reduced: true }, async ({ go, wholePage }) => { await go('/'); await wholePage('home-reduced-motion'); }));
jobs.push(() => visit(1440, 900, { sim: { noAdapter: true } }, async ({ go, shot, page }) => { await go('/?run=lyra'); await page.getByRole('button', { name: 'Download & run' }).waitFor(); await shot('no-gpu'); }));
jobs.push(() => visit(1440, 900, { sim: { unsupported: true } }, async ({ go, shot, page }) => { await go('/?run=lyra'); await page.getByRole('heading', { name: 'This browser can’t run Lyra' }).waitFor(); await shot('cannot-run'); }));

let failed = false;
await Promise.all([0, 1, 2, 3].map(async () => {
  for (let job; (job = jobs.shift()); ) await job().catch((e) => { failed = true; console.error(e.message.split('\n')[0]); });
}));
await browser.close();
process.exit(failed ? 1 : 0);
