import { hashSeed, seededRandom } from '@/lib/rosette';

/** Where things sit on the page, in pixels from the top of the loom. */
export type LoomPlan = {
  /** The cloth, and the space between it and the text. */
  width: number;
  reach: number;
  /** Top of each finished thing, then where the cloth stops. */
  bands: readonly number[];
  woven: number;
  /** Top of each thing that is next. */
  loose: readonly number[];
  /** Where the threads begin to run out, and where the last one ends. */
  thin: number;
  end: number;
};
export type Push = { x: number; y: number; force: number };

/** One row of the weave. The cloth always ends on a full row. */
export const PITCH = 6;
const WARP = [10, 10, 10] as const;
const WEFT = [87, 87, 87] as const;
const LOOSE = '#363636';

/** True where the weft lies on top. Every finished thing has a weave of its own. */
const WEAVES: readonly ((i: number, j: number) => boolean)[] = [
  (i, j) => (i + j) % 4 < 2,
  (i, j) => ((i % 24 < 12 ? i : 24 - (i % 24)) + j) % 4 < 2,
  (i, j) => (Math.abs((i % 20) - 10) + Math.abs((j % 20) - 10)) % 5 < 2,
  (i, j) => (Math.floor(i / 3) + Math.floor(j / 3)) % 2 === 0,
  (i, j) => (3 * i + j) % 8 < 3,
  (i, j) => (i + (j % 16 < 8 ? j : 16 - (j % 16))) % 4 < 2,
];

const rgba = ([r, g, b]: readonly [number, number, number], a: number) => `rgba(${r}, ${g}, ${b}, ${a.toFixed(3)})`;
const smooth = (t: number) => { const u = Math.min(1, Math.max(0, t)); return u * u * (3 - 2 * u); };
const warps = (width: number) => Math.max(5, Math.floor(width / PITCH));
/** The cloth hangs from its right edge on whole pixels, so every thread is as sharp as the next. */
const column = (width: number, i: number) => Math.round(width) - (warps(width) - i - 0.5) * PITCH;

/** The finished part. It never moves. */
export function drawCloth(g: CanvasRenderingContext2D, plan: LoomPlan): void {
  const { width, reach, bands, woven } = plan;
  const count = warps(width);
  const rows = Math.round(woven / PITCH);
  const random = seededRandom(hashSeed('cloth'));
  const tone = Array.from({ length: Math.max(count, rows) }, () => 0.55 + 0.45 * random());
  const weaveAt = (j: number) => {
    const y = j * PITCH;
    let band = 0;
    while (band + 1 < bands.length && y >= bands[band + 1]!) band++;
    return WEAVES[band % WEAVES.length]!;
  };
  // A soft light falls across the cloth, so it reads as one piece of fabric.
  const light = (x: number, y: number) => 0.36 + 0.5 * (0.5 + 0.5 * Math.sin(x / 130 - y / 210 + 0.6)) ** 1.4;
  g.lineCap = 'round';
  for (let j = 0; j < rows; j++) {
    const over = weaveAt(j);
    const y = (j + 0.5) * PITCH;
    for (let i = 0; i < count; i++) {
      const x = column(width, i);
      const weft = over(i, j);
      const shine = light(x, y) * tone[weft ? j : i]!;
      g.strokeStyle = rgba(weft ? WEFT : WARP, shine);
      g.lineWidth = 1.2;
      g.beginPath();
      if (weft) { g.moveTo(x - PITCH * 0.58, y); g.lineTo(x + PITCH * 0.58, y); }
      else { g.moveTo(x, y - PITCH * 0.58); g.lineTo(x, y + PITCH * 0.58); }
      g.stroke();
    }
  }
  // At the start of each finished thing a few weft threads leave the cloth and become the rule above its text.
  g.strokeStyle = LOOSE;
  g.lineWidth = 1;
  for (const top of bands) {
    for (let k = 0; k < 5; k++) {
      const y = top + 0.5 + (k - 2) * PITCH;
      if (y < 0) continue;
      g.globalAlpha = 0.6;
      g.beginPath();
      g.moveTo(width, y);
      g.bezierCurveTo(width + reach * 0.4, y, width + reach * 0.45, top + 0.5, width + reach, top + 0.5);
      g.stroke();
    }
  }
  g.globalAlpha = 1;
}

/** The unfinished part: the same threads, no longer held by a weft. `y` starts where the cloth stops. */
export function drawLoose(g: CanvasRenderingContext2D, plan: LoomPlan, time: number, push: Push): void {
  const { width, reach, woven, thin, end } = plan;
  const count = warps(width);
  const random = seededRandom(hashSeed('loose'));
  const slack = Math.min(1, width / 260);
  const last = end - woven;
  const thinAt = thin - woven;
  g.lineWidth = 1.1;
  g.lineCap = 'round';
  for (let i = 0; i < count; i++) {
    const phase = random() * Math.PI * 2;
    const lean = (random() - 0.5) * 2;
    const tone = 0.34 + 0.5 * random();
    // Threads run out one by one through the last part.
    const stop = thinAt + (last - thinAt) * (0.06 + 0.94 * random() ** 0.8);
    const home = column(width, i);
    const middle = width / 2;
    const fade = g.createLinearGradient(0, 0, 0, stop);
    fade.addColorStop(0, rgba(WARP, tone));
    fade.addColorStop(Math.min(0.96, thinAt / stop), rgba([54, 54, 54], tone * 0.8));
    fade.addColorStop(1, rgba([96, 96, 96], tone * 0.3));
    g.strokeStyle = fade;
    const hang = (y: number) => {
      const free = smooth(y / 420);
      // Neighbours drift together, so the threads hang in soft locks.
      const lock = Math.sin(home / 34 + y / 190 + time * 0.32) * 17 + Math.sin(home / 71 - y / 330 + 1.4) * 22;
      const own = Math.sin(y / 88 + phase + time * 0.55) * 3.4 + lean * 10 * smooth((y - thinAt) / 420);
      const curl = lean * 30 * smooth((y - stop + 130) / 130) ** 2;
      return home + slack * free * (lock * (0.75 + 0.25 * Math.cos((home - middle) / width * Math.PI)) + own + curl);
    };
    // Each thread passes the pointer on one side, so it bends in one curve.
    const away = push.force > 0.001 ? hang(push.y) - push.x : 0;
    const bend = 46 * slack * push.force * Math.tanh(away / 9) * Math.exp(-((away / 95) ** 2));
    g.beginPath();
    for (let y = 0; ; y = Math.min(stop, y + 11)) {
      const x = hang(y) + (bend ? bend * smooth(y / 200) * Math.exp(-(((y - push.y) / 105) ** 2)) : 0);
      if (y) g.lineTo(x, y); else g.moveTo(x, y);
      if (y >= stop) break;
    }
    g.stroke();
  }
  // Threads that were started for the next things. They hang from the text and are not woven in.
  g.strokeStyle = LOOSE;
  g.lineWidth = 1;
  for (const [n, top] of plan.loose.entries()) {
    const y = top - woven + 0.5;
    for (let k = 0; k < 6; k++) {
      const length = (0.24 + 0.4 * random()) * Math.min(width, 380);
      const drop = (22 + 74 * random()) * (0.4 + 0.6 * slack);
      const sway = Math.sin(time * 0.6 + k * 0.8 + n) * 5 * slack;
      const tip = width - length;
      g.globalAlpha = 0.5 + 0.35 * random();
      g.beginPath();
      g.moveTo(width + reach, y);
      g.bezierCurveTo(width + reach * 0.3, y, width - length * 0.3, y + drop * 0.1, tip + length * 0.12, y + drop * 0.62 + sway * 0.4);
      g.quadraticCurveTo(tip - 6 + sway, y + drop, tip + 14 + sway, y + drop + 9);
      g.stroke();
    }
  }
  g.globalAlpha = 1;
}
