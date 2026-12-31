import { Pace, plainRatio } from '@/lib/fine';
import { seededRandom } from '@/lib/rosette';

type Point = readonly [number, number];
type Cubic = readonly [Point, Point, Point, Point];
type Box = { x: number; y: number; w: number; h: number };
/** `wall` is the edge of the frame that faces the counter: its right side, or its bottom on a phone. */
/** `floor` is where threads begin to show: under the field, or under the line below it on a phone. */
export type MonitorLayout = { width: number; height: number; floor: number; frame: Box; field: Box; count: Box; radius: number; wall: 'right' | 'bottom' };

/** One character is one strand of fine filaments. The strand knows where the caret was, never which key it was. */
type Strand = { at: Point; seed: number; born: number; hit: boolean; weight: number; lines: { cubics: Cubic[]; contact: number }[] };

const FILAMENTS = 5;
/** Past this many characters the field is full, and new strands are drawn passing over it. */
const KEEP = 150;
const NODES = 56;
const TRAVEL = 950;
const LEAVE = 260;
const CROSS = 700;
/** The share of a strand's path that lies before the wall. */
const WALL = 0.68;
/** Where its three curves begin and end: into the knot, out to the wall, back inside. */
const SPANS = [[0, 0.4], [0.4, WALL], [WALL, 1]] as const;
/** Filaments of equal strength are drawn as one path. */
const STRENGTHS = [0.16, 0.3, 0.55] as const;
const LINE = 0.95;
const LEVELS = [2, 0, 1, 0, 1] as const;

const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const out = (t: number) => 1 - (1 - t) ** 3;

/** Adds the first `t` (0 to 1) of one curve to the path. */
function part(g: CanvasRenderingContext2D, [a, b, c, d]: Cubic, t: number) {
  g.moveTo(a[0], a[1]);
  if (t >= 1) return g.bezierCurveTo(b[0], b[1], c[0], c[1], d[0], d[1]);
  const l = (u: Point, v: Point): Point => [mix(u[0], v[0], t), mix(u[1], v[1], t)];
  const ab = l(a, b), bc = l(b, c), cd = l(c, d);
  const abc = l(ab, bc), bcd = l(bc, cd);
  const e = l(abc, bcd);
  g.bezierCurveTo(ab[0], ab[1], abc[0], abc[1], e[0], e[1]);
}

/**
 * The frame, the threads that stay inside it and the ones that leave. A character adds a strand that
 * runs to the wall, bends it and folds back. Only a real request draws a strand through the wall.
 * The loop runs while something moves and stops by itself.
 */
export class MonitorThreads {
  private g: CanvasRenderingContext2D;
  private rest = document.createElement('canvas');
  private r: CanvasRenderingContext2D;
  private layout: MonitorLayout | null = null;
  private strands: Strand[] = [];
  private passing: Strand[] = [];
  private leaving: { strand: Strand; since: number }[] = [];
  private ghosts: Strand[] = [];
  private ghostAlpha = 1;
  private settled = 0;
  private crossings: number[] = [];
  private bend = new Float32Array(NODES);
  private speed = new Float32Array(NODES);
  private frame = 0;
  private pace = new Pace();
  private last = 0;
  private count = 0;
  /** False while offscreen, hidden, busy or with reduced motion: everything is then drawn finished. */
  moving = true;

  constructor(private canvas: HTMLCanvasElement) {
    this.g = canvas.getContext('2d')!;
    this.r = this.rest.getContext('2d')!;
  }

  resize(layout: MonitorLayout, scale: number) {
    if (layout.width < 1 || layout.height < 1) return;
    this.layout = layout;
    if (this.pace.slow) scale = plainRatio();
    for (const c of [this.canvas, this.rest]) {
      c.width = Math.round(layout.width * scale);
      c.height = Math.round(layout.height * scale);
    }
    this.g.setTransform(scale, 0, 0, scale, 0, 0);
    this.r.setTransform(scale, 0, 0, scale, 0, 0);
    for (const g of [this.g, this.r]) g.lineCap = 'round';
    this.ghosts = Array.from({ length: 26 }, (_, i) => this.strand([0.012 + (i / 26) * 0.5, 0.42], 900 + i));
    for (const s of [...this.strands, ...this.passing]) s.lines = this.lines(s.at, s.seed);
    this.rebuild();
    this.wake();
  }

  /** `from` and `to` are caret positions inside the field, as shares of its size. */
  add(n: number, from: Point, to: Point) {
    const now = performance.now();
    for (let i = 0; i < n; i++) {
      const t = n === 1 ? 1 : (i + 1) / n;
      const strand = this.strand([mix(from[0], to[0], t), mix(from[1], to[1], t)], this.count++, now + Math.min(i * 14, 900));
      if (this.strands.length < KEEP) this.strands.push(strand);
      else if (this.passing.length < 40) this.passing.push(strand);
    }
    this.wake();
  }

  /** `left` is how many characters remain. */
  trim(left: number) {
    if (left >= this.strands.length) return;
    const since = performance.now();
    for (const strand of this.strands.splice(left)) if (this.moving) this.leaving.push({ strand, since });
    this.settled = Math.min(this.settled, left);
    if (!left) this.passing = [];
    this.rebuild();
    this.wake();
  }

  /** The number of real requests since the start. */
  cross(n: number) {
    const now = performance.now();
    if (n < this.crossings.length) this.crossings.length = n;
    while (this.crossings.length < Math.min(n, 14)) this.crossings.push(now);
    this.wake();
  }

  stop() {
    cancelAnimationFrame(this.frame);
    this.frame = 0;
  }

  wake() {
    if (this.frame || !this.layout) return;
    if (!this.moving) return this.finish();
    this.last = performance.now();
    this.frame = requestAnimationFrame(this.tick);
  }

  /** Draws the final state at once. */
  finish() {
    if (!this.layout) return;
    this.stop();
    this.leaving = [];
    this.passing = [];
    this.bend.fill(0);
    this.speed.fill(0);
    this.ghostAlpha = this.strands.length ? 0 : 1;
    for (const s of this.strands) { s.born = -Infinity; s.hit = true; }
    this.crossings = this.crossings.map(() => -Infinity);
    this.rebuild();
    this.paint(performance.now());
  }

  private strand(at: Point, seed: number, born = -Infinity): Strand {
    return { at, seed, born, hit: born === -Infinity, weight: 0.65 + ((seed * 0.37) % 1) * 0.6, lines: this.lines(at, seed) };
  }

  /** Along the way out, then across it. On a phone the way out is down. */
  private place(along: number, across: number): Point {
    return this.layout!.wall === 'right' ? [along, across] : [across, along];
  }

  private knot() {
    const { frame: f, floor, wall } = this.layout!;
    return wall === 'right'
      ? { along: f.x + f.w * 0.63, across: mix(floor, f.y + f.h, 0.56) }
      : { along: mix(floor, f.y + f.h, 0.42), across: f.x + f.w * 0.46 };
  }

  private lines(at: Point, seed: number): Strand['lines'] {
    if (!this.layout) return [];
    const { frame: f, field, floor, radius, wall } = this.layout;
    const right = wall === 'right';
    const random = seededRandom(seed * 7919 + 57);
    random();
    const x = field.x + at[0] * field.w;
    const y = right ? field.y + at[1] * field.h : floor;
    const k = this.knot();
    const edge = right ? f.x + f.w : f.y + f.h;
    const start = (right ? f.y : f.x) + radius * 0.6;
    const span = (right ? f.h : f.w) - radius * 1.2;
    const reach = edge - k.along;
    // Golden steps spread the characters over the wall, and the filaments of one stay close together.
    const base = (seed * 0.61803 + 0.21) % 1;
    return Array.from({ length: FILAMENTS }, (_, i) => {
      const t = Math.min(0.995, Math.max(0.005, base + (i - FILAMENTS / 2) * 0.015 + (random() - 0.5) * 0.05));
      const side = t - 0.5;
      const turn = side < 0 ? -1 : 1;
      const contact = start + (0.1 + 0.8 * t) * span;
      const room = turn < 0 ? contact - start : start + span - contact;
      const fold = Math.max(4, Math.min(room * 0.9, 26 + random() * span * 0.2));
      const gap = 1.5 + random() * 7;
      const curl = 14 + random() ** 1.7 * reach * 0.62;
      const p = (a: number, b: number) => this.place(a, b);
      const at0: Point = [x + (i - 2) * 3.2, y];
      const mid = p(k.along, k.across + side * 7);
      const into: Cubic = right
        ? [at0, [at0[0] + side * 40, mix(y, k.across, 0.62) - side * 90], [k.along - f.w * 0.24, k.across - side * f.h * 0.42], mid]
        : [at0, [at0[0], mix(y, k.along, 0.5)], [k.across - side * f.w * 0.62, k.along - 62], mid];
      return {
        contact: (contact - start) / span,
        cubics: [
          into,
          [mid, p(k.along + reach * 0.42, k.across + side * span * 0.34), p(edge - gap, contact - turn * span * 0.17), p(edge - gap, contact)],
          [p(edge - gap, contact), p(edge - gap, contact + turn * fold * 0.75), p(edge - gap - curl * 0.3, contact + turn * fold), p(edge - gap - curl, contact + turn * fold * (0.86 + random() * 0.14))],
        ] satisfies Cubic[],
      };
    });
  }

  /** The two inks after the knot. Threads that fold back fade out inside the frame. */
  private inks(g: CanvasRenderingContext2D) {
    const edge = this.layout!.wall === 'right' ? this.layout!.frame.x + this.layout!.frame.w : this.layout!.frame.y + this.layout!.frame.h;
    const { along } = this.knot();
    const ink = (from: number, to: number, stops: [number, string][]) => {
      const light = this.layout!.wall === 'right' ? g.createLinearGradient(from, 0, to, 0) : g.createLinearGradient(0, from, 0, to);
      for (const [stop, color] of stops) light.addColorStop(stop, color);
      return light;
    };
    return [
      ink(along, edge, [[0, '#0a0a0a'], [0.5, '#606060'], [0.86, '#222222'], [1, '#0a0a0a']]),
      ink(edge - (edge - along) * 0.62, edge, [[0, '#60606000'], [0.55, '#55555588'], [1, '#0a0a0a']]),
    ] as const;
  }

  private draw(g: CanvasRenderingContext2D, strand: Strand, p: number, strength: number, inks: readonly [CanvasGradient, CanvasGradient]) {
    if (!strand.lines.length) return;
    const [x, y] = strand.lines[0]!.cubics[0]![0];
    const [kx, ky] = strand.lines[0]!.cubics[0]![3];
    // Under the letters a thread is barely there, so the text stays easy to read.
    const first = g.createLinearGradient(x, y, mix(x, kx, 0.3), ky);
    first.addColorStop(0, '#59595900');
    first.addColorStop(0.24, '#5959594d');
    first.addColorStop(0.7, '#3c3c3c');
    first.addColorStop(1, '#0a0a0a');
    SPANS.forEach(([from, to], i) => {
      if (p <= from) return;
      const t = Math.min(1, (p - from) / (to - from));
      g.strokeStyle = i ? inks[i - 1]! : first;
      STRENGTHS.forEach((alpha, level) => {
        g.beginPath();
        strand.lines.forEach((line, n) => { if (LEVELS[n] === level) part(g, line.cubics[i]!, t); });
        g.globalAlpha = Math.min(1, alpha * strand.weight * strength);
        g.stroke();
      });
    });
    g.globalAlpha = 1;
  }

  private rebuild() {
    if (!this.layout) return;
    const { width, height } = this.layout;
    this.r.clearRect(0, 0, width, height);
    this.r.lineWidth = LINE;
    const inks = this.inks(this.r);
    const now = performance.now();
    this.settled = 0;
    while (this.settled < this.strands.length && now - this.strands[this.settled]!.born >= TRAVEL) this.draw(this.r, this.strands[this.settled++]!, 1, 1, inks);
  }

  private hit(contact: number, force: number) {
    for (let i = 1; i < NODES - 1; i++) this.speed[i]! += force * Math.exp(-(((i / (NODES - 1) - contact) / 0.055) ** 2));
  }

  /** The wall is a stretched string: springy, damped, fixed at both ends. */
  private swing(seconds: number) {
    for (let steps = Math.max(1, Math.round(seconds / 0.004)); steps > 0; steps--) {
      for (let i = 1; i < NODES - 1; i++) {
        const pull = (this.bend[i - 1]! + this.bend[i + 1]! - 2 * this.bend[i]!) * 26000;
        this.speed[i]! += (pull - this.bend[i]! * 520 - this.speed[i]! * 11) * 0.004;
      }
      for (let i = 1; i < NODES - 1; i++) this.bend[i] = Math.max(-14, Math.min(26, this.bend[i]! + this.speed[i]! * 0.004));
    }
  }

  private tick = (now: number) => {
    this.frame = 0;
    if (!this.moving) return this.finish();
    if (this.pace.late(now - this.last)) this.resize(this.layout!, plainRatio());
    const seconds = Math.min(0.034, (now - this.last) / 1000);
    this.last = now;
    for (const strand of [...this.strands.slice(this.settled), ...this.passing]) {
      if (strand.hit || out(Math.max(0, (now - strand.born) / TRAVEL)) < WALL) continue;
      strand.hit = true;
      this.hit(strand.lines[2]!.contact, 900);
    }
    this.swing(seconds);
    this.passing = this.passing.filter((s) => now - s.born < TRAVEL * 1.5);
    this.leaving = this.leaving.filter((l) => now - l.since < LEAVE);
    const ghost = this.strands.length ? 0 : 1;
    this.ghostAlpha += (ghost - this.ghostAlpha) * Math.min(1, seconds * 7);
    if (Math.abs(ghost - this.ghostAlpha) < 0.01) this.ghostAlpha = ghost;
    this.paint(now);

    const energy = this.bend.some((b, i) => Math.abs(b) > 0.06 || Math.abs(this.speed[i]!) > 2);
    const open = this.settled < this.strands.length || this.passing.length || this.leaving.length || this.ghostAlpha !== ghost || this.crossings.some((c) => now - c < CROSS);
    if (energy || open) this.frame = requestAnimationFrame(this.tick);
    else {
      this.bend.fill(0);
      this.speed.fill(0);
      this.paint(now);
    }
  };

  private paint(now: number) {
    const { g, layout } = this;
    const { width, height } = layout!;
    g.clearRect(0, 0, width, height);
    // Settled strands move to the bitmap in order, so a frame only draws what still moves.
    const inks = this.inks(this.r);
    while (this.settled < this.strands.length && now - this.strands[this.settled]!.born >= TRAVEL) this.draw(this.r, this.strands[this.settled++]!, 1, 1, inks);

    g.lineWidth = LINE;
    if (this.ghostAlpha > 0) for (const s of this.ghosts) this.draw(g, s, 1, 0.55 * this.ghostAlpha, inks);
    g.drawImage(this.rest, 0, 0, width, height);
    for (const s of this.strands.slice(this.settled)) {
      const t = Math.min(1, (now - s.born) / TRAVEL);
      if (t <= 0) continue;
      // A new thread is bright and a little thicker while it travels, then it settles among the others.
      g.lineWidth = LINE + 0.6 * (1 - t);
      this.draw(g, s, out(t), 1 + 5 * (1 - t) ** 1.3, inks);
    }
    g.lineWidth = LINE;
    for (const s of this.passing) {
      const t = (now - s.born) / TRAVEL;
      if (t > 0) this.draw(g, s, out(Math.min(1, t)), t < 1 ? 2 : Math.max(0, 2 - (t - 1) * 4), inks);
    }
    for (const { strand, since } of this.leaving) this.draw(g, strand, 1 - (now - since) / LEAVE, 1, inks);
    this.outline();
    this.crossings.forEach((born, i) => this.request(i, out(Math.min(1, Math.max(0, (now - born) / CROSS)))));
  }

  /** The frame of the tab. Its wall is the string above. */
  private outline() {
    const { g, bend } = this;
    const { frame: f, radius: r, wall } = this.layout!;
    const x = f.x + 0.5, y = f.y + 0.5, w = f.w - 1, h = f.h - 1;
    const node = (i: number): Point => {
      const t = i / (NODES - 1);
      return wall === 'right' ? [x + w + bend[i]!, y + r + t * (h - 2 * r)] : [x + w - r - t * (w - 2 * r), y + h + bend[NODES - 1 - i]!];
    };
    const string = () => { for (let i = 0; i < NODES; i++) g.lineTo(...node(i)); };
    g.beginPath();
    g.moveTo(x + r, y);
    g.arcTo(x + w, y, x + w, y + r, r);
    if (wall === 'right') string();
    g.arcTo(x + w, y + h, x + w - r, y + h, r);
    if (wall === 'bottom') string();
    g.arcTo(x, y + h, x, y + h - r, r);
    g.arcTo(x, y, x + r, y, r);
    g.closePath();
    g.lineWidth = 1;
    g.strokeStyle = 'rgba(4, 4, 4, 0.3)';
    g.stroke();
    // Where the wall is stretched, it lights up.
    g.strokeStyle = '#040404';
    g.lineWidth = 1.5;
    for (let i = 1; i < NODES; i++) {
      const lit = Math.min(1, Math.abs(bend[wall === 'right' ? i : NODES - 1 - i]!) / 5);
      if (lit < 0.03) continue;
      g.globalAlpha = lit;
      g.beginPath();
      g.moveTo(...node(i - 1));
      g.lineTo(...node(i));
      g.stroke();
    }
    g.globalAlpha = 1;
  }

  /** A request leaves: from the knot, through the wall at one point, out to the number. */
  private request(index: number, p: number) {
    const { g } = this;
    const { frame: f, count, wall } = this.layout!;
    const right = wall === 'right';
    const k = this.knot();
    const edge = right ? f.x + f.w : f.y + f.h;
    const middle = right ? count.y + count.h / 2 : count.x + count.w / 2;
    const step = Math.ceil(index / 2) * (index % 2 ? 1 : -1);
    const pass = middle + step * (right ? 26 : 15);
    const end = right ? count.x - 6 : count.y - 12;
    const reach = end - edge;
    const ink = right ? g.createLinearGradient(k.along - 50, 0, k.along + 60, 0) : g.createLinearGradient(0, k.along - 50, 0, k.along + 40);
    ink.addColorStop(0, '#03030300');
    ink.addColorStop(1, '#030303');
    g.strokeStyle = ink;
    g.lineWidth = 1;
    for (let i = 0; i < 7; i++) {
      const s = (i - 3) / 3;
      const a = this.place(k.along - 50, k.across + s * 3);
      const door = this.place(edge, pass + s * 1.2);
      g.beginPath();
      part(g, [a, this.place(mix(k.along, edge, 0.45), k.across + s * 34), this.place(edge - (edge - k.along) * 0.4, pass - s * 26), door], p * 2);
      if (p > 0.5) part(g, [door, this.place(edge + reach * 0.4, pass + s * 12), this.place(end - reach * 0.4, pass + s * 30), this.place(end, pass + s * 30)], p * 2 - 1);
      g.globalAlpha = 0.85 - Math.abs(s) * 0.45;
      g.stroke();
    }
    g.globalAlpha = 1;
  }
}
