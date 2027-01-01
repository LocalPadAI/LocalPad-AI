// node scripts/answer-test.mjs   Asks the example agents a fixed set of questions with the real model and
// writes every answer to src/lib/answer-test.json, good or bad. It saves after each answer, and running it
// again carries on where it stopped. Needs a production server (npm run build && npx next start -p 3220).
//   BASE           the server, http://localhost:3220 by default
//   CHROMIUM_PATH, CHROMIUM_ARGS, PROFILE_DIR   the same as in playwright.real.config.ts
//                  CHROMIUM_ARGS= (empty) leaves WebGPU off, so the processor runs the model
//   ONLY           question ids separated by commas, to run a part of the set
//   OUT            another file to write to. Required with the simulated engine, whose answers are never results.
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { chromium } from '@playwright/test';

const BASE = process.env.BASE ?? 'http://localhost:3220';
const OUT = process.env.OUT ?? 'src/lib/answer-test.json';
const WAIT = 25 * 60_000;
const only = process.env.ONLY?.split(',').map((s) => s.trim());
const { questions } = JSON.parse(readFileSync('src/fixtures/answer-questions.json', 'utf8'));
const lock = JSON.parse(readFileSync('src/lib/engine/model-lock.json', 'utf8')).profiles['compact-v1'];
const processor = JSON.parse(readFileSync('src/lib/engine/processor-lock.json', 'utf8'));
const wanted = questions.filter((q) => !only || only.includes(q.id));
const say = (text) => console.log(`${new Date().toISOString().slice(11, 19)} ${text}`);

const REFUSAL = /\bfound no clear answer\b|\bnotes (don[’']t|do not) (say|mention|cover|state|specify)|\bnot (mentioned|specified|covered|stated) in the notes|\bdon[’']t know\b/i;
/** The interface shows a line of the notes when the model found no answer. */
const CLOSEST = /^No clear answer\. Shown instead/;
const PREDICTION = /\bI don[’']t give predictions\b/;
const has = (pattern, text) => new RegExp(pattern, 'i').test(text);
/** Only the written expectation decides. Read each answer too: patterns cannot see an invented detail beside a right one. */
function judge(q, answer, missing) {
  const refused = missing || CLOSEST.test(answer) || PREDICTION.test(answer) || (REFUSAL.test(answer) && answer.length < 90);
  if (!q.covered) return refused ? 'declined' : 'wrong';
  if (refused) return 'missed';
  return q.must.every((group) => group.some((p) => has(p, answer))) && !q.mustNot.some((p) => has(p, answer)) ? 'right' : 'wrong';
}

const before = existsSync(OUT) ? JSON.parse(readFileSync(OUT, 'utf8')) : null;
const result = before?.items?.length ? before : { note: 'Written by scripts/answer-test.mjs', ranAt: null, model: null, device: null, items: [] };
const save = () => {
  mkdirSync(dirname(OUT), { recursive: true });
  writeFileSync(`${OUT}.part`, `${JSON.stringify(result, null, 2)}\n`);
  renameSync(`${OUT}.part`, OUT); // never half a file, even if the run is killed here
};
const answered = (q) => result.items.some((i) => i.agent === q.agent && i.question === q.question);

const context = await chromium.launchPersistentContext(process.env.PROFILE_DIR ?? 'test-results/real/profile', {
  viewport: { width: 1280, height: 900 }, reducedMotion: 'reduce', executablePath: process.env.CHROMIUM_PATH,
  proxy: process.env.HTTPS_PROXY ? { server: process.env.HTTPS_PROXY, bypass: 'localhost,127.0.0.1' } : undefined,
  args: (process.env.CHROMIUM_ARGS ?? '--enable-unsafe-webgpu').split(' ').filter(Boolean),
});

/** A page load per question: nothing said before can reach the model. */
async function ask(q) {
  const page = await context.newPage();
  try {
    await page.goto(`${BASE}/examples/${q.agent}`);
    const start = page.getByRole('button', { name: /Download & run|Start on this device/ });
    await start.waitFor({ timeout: 60_000 });
    const simulated = await page.evaluate(() => document.documentElement.dataset.engine === 'simulated');
    if (simulated && !process.env.OUT) throw Object.assign(new Error('This server runs the simulated engine. Set OUT to rehearse.'), { fatal: true });
    const gpu = await page.evaluate(async () => {
      const info = (await navigator.gpu?.requestAdapter())?.info;
      return info ? [info.vendor, info.architecture, info.device, info.description].filter(Boolean).join(' ') : null;
    });
    const model = simulated ? 'simulated' : gpu === null ? processor.modelId : lock.modelId;
    const device = gpu === null && !simulated ? `The processor, no WebGPU adapter, Chromium ${context.browser()?.version() ?? ''}`.trim() : `${/swiftshader|llvmpipe|lavapipe/i.test(gpu ?? '') ? 'WebGPU on the processor, no graphics card' : 'WebGPU'} (${gpu ?? 'no adapter'}), Chromium ${context.browser()?.version() ?? ''}`.trim();
    if (result.items.length && (result.model !== model || result.device !== device)) throw Object.assign(new Error(`${OUT} holds answers from ${result.model} on ${result.device}. Move it away first.`), { fatal: true });
    Object.assign(result, { model, device });
    await start.click();
    const field = page.getByRole('textbox', { name: /^Ask .+ a question$/ });
    await field.waitFor({ timeout: 30 * 60_000 });
    await field.fill(q.question);
    const started = Date.now();
    await field.press('Enter');
    const answer = page.locator('.answer').last();
    await page.waitForFunction(() => /done|missing|error|stopped/.test([...document.querySelectorAll('.answer')].at(-1)?.getAttribute('data-status') ?? ''), null, { timeout: WAIT, polling: 500 });
    const status = await answer.getAttribute('data-status');
    if (status === 'error' || status === 'stopped') throw new Error(`ended as ${status}: ${await answer.textContent()}`);
    const missing = status === 'missing';
    const text = ((await answer.locator(missing ? '.answer-body > p' : '.answer-text').first().textContent()) ?? '').replace(/\. They do cover:$/, '.').trim();
    if (text.startsWith('This is the line in the notes that fits best')) return { text: `No clear answer. Shown instead: “${(await answer.locator('.quote blockquote').textContent())?.trim()}”`, missing, seconds: Math.round((Date.now() - started) / 1000) };
    return { text, missing, seconds: Math.round((Date.now() - started) / 1000) };
  } finally {
    await page.close();
  }
}

let failed = 0;
try {
  for (const q of wanted) {
    if (answered(q)) continue;
    try {
      const { text, missing, seconds } = await ask(q);
      result.ranAt = new Date().toISOString();
      const verdict = judge(q, text, missing);
      result.items.push({ agent: q.agent, question: q.question, covered: q.covered, expected: q.expected, answer: text, verdict });
      save();
      say(`${q.id} ${verdict.toUpperCase()} ${seconds} s${missing ? ', no note matched' : ''} | ${q.question} | ${text}`);
    } catch (cause) {
      if (cause.fatal) throw cause;
      failed++;
      say(`${q.id} NO ANSWER, run again to retry | ${cause.message.split('\n')[0]}`);
    }
  }
} finally {
  await context.close();
}
const count = (verdict) => result.items.filter((i) => i.verdict === verdict).length;
say(`${result.items.length} of ${wanted.length} answered: ${count('right')} right, ${count('declined')} declined, ${count('missed')} missed, ${count('wrong')} wrong`);
process.exitCode = failed ? 1 : 0;
