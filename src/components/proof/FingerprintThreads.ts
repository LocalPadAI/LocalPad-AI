import { Pace, plainRatio } from '@/lib/fine';
import { seededRandom } from '@/lib/rosette';

type Digit = { value: number; same: boolean };
const LOOSE = 2;
/** The knot, as a share of the width. */
const KNOT = 0.62;
/** One filament for every four, so sixteen of them never have to share twenty pixels. The last one is as strong as what is left. */
const filaments = (value: number) => Math.floor(value / 4) + 1;
const strength = (value: number, f: number) => (f < Math.floor(value / 4) ? 1 : ((value % 4) + 1) / 4);
const STAGGER = 16;
const TIE = 620;
const smooth = (t: number) => { const u = Math.min(1, Math.max(0, t)); return u * u * (3 - 2 * u); };

/**
 * Two fingerprints as threads. Every hex digit is a bundle that is as heavy as its value. The pinned digits hang below the knot. The computed ones are tied in from above, and a digit
 * that differs stays loose and never reaches the knot.
 */
export class FingerprintThreads {
  moving = false;
  private g: CanvasRenderingContext2D;
  private below = document.createElement('canvas');
  private noise: Float32Array;
  private w = 0;
  private h = 0;
  private scale = 1;
  private cols = 64;
  private read = 0;
  private shown = 0;
  private digits: Digit[] | null = null;
  private tiedAt = 0;
  private frame = 0;
  private pace = new Pace();
  private last = 0;
  private clock = 0;

  constructor(private canvas: HTMLCanvasElement, private pinned: number[]) {
    this.g = canvas.getContext('2d')!;
    const random = seededRandom(64057);
    this.noise = Float32Array.from({ length: pinned.length * 16 * 2 }, random);
  }

  resize(w: number, h: number, scale: number, cols: number) {
    Object.assign(this, { w, h, scale: this.pace.slow ? plainRatio() : scale, cols });
    for (const c of [this.canvas, this.below]) { c.width = Math.round(w * this.scale); c.height = Math.round(h * this.scale); }
    this.drawBelow();
    this.draw();
  }

  /** The share of the file that has been read. */
  progress(fraction: number) {
    this.read = fraction;
    if (fraction === 0) this.shown = 0;
    this.wake();
  }

  tie(digits: Digit[] | null) {
    this.digits = digits;
    this.tiedAt = performance.now();
    this.wake();
  }

  wake() {
    if (!this.moving) return this.draw();
    if (this.frame) return;
    this.last = performance.now();
    this.frame = requestAnimationFrame(this.tick);
  }

  stop() {
    cancelAnimationFrame(this.frame);
    this.frame = 0;
  }

  private tick = (now: number) => {
    if (this.pace.late(now - this.last)) this.resize(this.w, this.h, plainRatio(), this.cols);
    const dt = Math.min(50, now - this.last);
    this.last = now;
    this.clock += dt / 1000;
    this.shown += (this.read - this.shown) * (1 - Math.exp(-dt / 140));
    this.draw(now);
    const settled = this.digits && now - this.tiedAt > this.pinned.length * STAGGER + TIE;
    this.frame = this.moving && !settled ? requestAnimationFrame(this.tick) : 0;
  };

  /** Clear at the loose end, so no thread stops in the open. `held` is how far the end is tied to its digit. */
  private ink(g: CanvasRenderingContext2D, from: number, to: number, held: number, color: 'thread' | 'warn' = 'thread') {
    const light = g.createLinearGradient(0, from, 0, to);
    const [end, mid] = color === 'warn' ? ['86, 86, 86', '55, 55, 55'] : ['58, 58, 58', '11, 11, 11'];
    light.addColorStop(0, `rgba(${end}, ${(held * 0.8).toFixed(3)})`);
    light.addColorStop(0.5, `rgba(${mid}, ${(0.6 + held * 0.2).toFixed(3)})`);
    light.addColorStop(1, `rgba(${mid}, 1)`);
    return light;
  }

  /** Where filament `f` of `n` in digit `i` starts, and where it passes the knot. */
  private place(i: number, f: number, n: number) {
    const cell = this.w / this.cols;
    const rows = this.pinned.length / this.cols;
    const col = i % this.cols;
    const row = Math.floor(i / this.cols);
    const middle = (col + (rows > 1 ? 0.3 + row * 0.4 : 0.5)) * cell;
    const spread = ((f + 0.5) / n - 0.5) * cell * (rows > 1 ? 0.4 : 0.78);
    const u = (middle + spread) / this.w;
    return { x: middle + spread, kx: this.w * KNOT + (u - KNOT) * Math.min(9, this.w * 0.014), ky: this.h * 0.5 };
  }

  private drawBelow() {
    const g = this.below.getContext('2d')!;
    g.setTransform(this.scale, 0, 0, this.scale, 0, 0);
    g.clearRect(0, 0, this.w, this.h);
    g.strokeStyle = this.ink(g, this.h, this.h * 0.5, 1);
    g.lineWidth = 1;
    this.pinned.forEach((value, i) => {
      const n = filaments(value);
      for (let f = 0; f < n; f++) {
        const { x, kx, ky } = this.place(i, f, n);
        g.globalAlpha = 0.72 * strength(value, f);
        this.run(g, kx, ky, x, ky, this.h);
      }
    });
  }

  /** From the knot in a fan, so neighbours part early, then straight up or down to the digit. */
  private run(g: CanvasRenderingContext2D, kx: number, ky: number, x: number, mid: number, end: number) {
    const tall = end - mid;
    g.beginPath();
    g.moveTo(kx, ky);
    g.bezierCurveTo(kx + (x - kx) * 0.3, ky + tall * 0.2, x, mid + tall * 0.3, x, end);
    g.stroke();
  }

  private draw(now = performance.now()) {
    const { g, w, h } = this;
    if (!w) return;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, this.canvas.width, this.canvas.height);
    g.drawImage(this.below, 0, 0);
    g.setTransform(this.scale, 0, 0, this.scale, 0, 0);
    g.lineWidth = 1;
    const read = (this.moving ? this.shown : this.read) * this.pinned.length;
    for (let i = 0; i < this.pinned.length; i++) {
      const digit = this.digits?.[i];
      const tied = digit ? (this.moving ? smooth((now - this.tiedAt - i * STAGGER) / TIE) : 1) : 0;
      const lit = Math.max(tied, smooth(read - i));
      const n = digit ? filaments(digit.value) : 0;
      const loose = digit && !digit.same ? tied : 0;
      // The loose ends all fade out at one height, further from the digits the less has been read.
      const top = (1 - tied) * h * 0.06;
      g.strokeStyle = this.ink(g, top, h * 0.5, tied, loose ? 'warn' : 'thread');
      for (let f = 0; f < Math.max(LOOSE, n); f++) {
        const from = this.place(i, Math.min(f, LOOSE - 1), LOOSE);
        const to = f < n ? this.place(i, f, n) : from;
        const a = this.noise[i * 32 + f * 2]!;
        const b = this.noise[i * 32 + f * 2 + 1]!;
        const here = (f < LOOSE ? 1 - tied : 0) + (f < n ? tied * strength(digit!.value, f) : 0);
        const alpha = here * (0.34 * (1 - lit) + 0.72 * lit);
        if (alpha < 0.01) continue;
        const slack = 1 - tied;
        const sway = slack * (Math.sin(this.clock * 0.55 + i * 0.21 + b * 2.4) * 6 + (b - 0.5) * 12);
        const x = from.x + (to.x - from.x) * tied + sway;
        // A digit that differs is let go above the knot.
        const kx = to.kx + loose * ((a - 0.5) * 150 + (x - to.kx) * 0.12);
        const ky = to.ky - loose * (h * 0.1 + b * h * 0.14);
        g.globalAlpha = alpha;
        this.run(g, kx, ky, x, to.ky, top);
      }
    }
    g.globalAlpha = 1;
  }
}
