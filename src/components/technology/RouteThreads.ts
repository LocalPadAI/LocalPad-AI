import { Pace, plainRatio } from '@/lib/fine';
import { seededRandom } from '@/lib/rosette';

type Box = { x: number; y: number; w: number; h: number };
export type RouteLayout = {
  width: number; height: number;
  /** The route runs from left to right, or from top to bottom on a phone. */
  vertical: boolean;
  start: readonly [number, number];
  end: readonly [number, number];
  /** One opening in the threads for each station on the device. */
  eyes: Box[];
  /** Where files come in from outside: from the mark up to the edge of the device. */
  feeds: { x: number; from: number; to: number }[];
};
type Strand = { reach: number; power: number; lean: number; phase: number; level: number };

/** One question goes in, and more and more is computed from it. */
const STRANDS = [8, 10, 12, 16, 20, 26] as const;
const SEGMENTS = 48;
const LEVELS = [0.4, 0.58, 0.8] as const;
/** The share of an opening that stays clear for the mark. */
const CLEAR = 0.66;
/** The bead follows this line through the threads. */
const BEAD = 0.84;
const FEED = 20;

const make = (seed: number, n: number): Strand[] => {
  const random = seededRandom(seed);
  return Array.from({ length: n }, (_, i) => ({
    reach: CLEAR + (1 - CLEAR) * ((Math.floor(i / 2) + 0.3 + random() * 0.4) / Math.ceil(n / 2)),
    power: 1.25 + random() * 0.2, lean: (random() - 0.5) * 0.05, phase: random() * Math.PI * 2, level: Math.floor(random() ** 1.3 * 3),
  }));
};
const LENSES = STRANDS.map((n, i) => make(701 + i, n));
const FEEDS = [make(711, FEED), make(712, FEED)];

/** Threads that open around each mark and close into a knot between them, and the bead that travels along them. */
export class RouteThreads {
  moving = false;
  private readonly g: CanvasRenderingContext2D;
  private layout: RouteLayout | null = null;
  private ratio = 1;
  private pace = new Pace();
  private frame = 0;
  private last = 0;
  private time = 0;
  /** Distances along the route, in pixels: where the bead is, where it is going, and how fast. */
  private at = 0;
  private goal = 0;
  private speed = 0;
  private stiffness = 5;
  private stop = 0;
  private aim: number | null = 0;

  constructor(private readonly canvas: HTMLCanvasElement, private readonly bead: HTMLElement, private readonly onStop: (stop: number) => void) {
    this.g = canvas.getContext('2d')!;
  }

  resize(layout: RouteLayout, ratio: number) {
    const share = this.layout ? (this.at - this.first()) / (this.final() - this.first() || 1) : 0;
    this.layout = layout;
    this.sharpen(this.pace.slow ? plainRatio() : ratio);
    this.at = this.aim === null ? this.first() + share * (this.final() - this.first()) : this.place(this.aim);
    this.goal = this.at;
    this.speed = 0;
    this.draw();
  }
  private sharpen(ratio: number) {
    this.ratio = ratio;
    this.canvas.width = Math.round(this.layout!.width * ratio);
    this.canvas.height = Math.round(this.layout!.height * ratio);
  }
  /** Travels to one of the stops, or appears there when nothing may move. */
  to(stop: number) {
    this.aim = stop;
    if (!this.layout) return;
    this.goal = this.place(stop);
    this.stiffness = 4.6;
    if (this.moving) this.wake(); else this.finish();
  }
  /** Follows a finger or the pointer. Returns the nearest stop. */
  drag(x: number, y: number): number {
    if (!this.layout) return 0;
    const along = this.layout.vertical ? y : x;
    this.aim = null;
    this.goal = Math.min(this.final(), Math.max(this.first(), along));
    this.stiffness = 24;
    if (this.moving) this.wake(); else this.finish();
    let near = 0;
    for (let i = 1; i <= this.layout.eyes.length + 1; i++) if (Math.abs(this.place(i) - this.goal) < Math.abs(this.place(near) - this.goal)) near = i;
    return near;
  }
  wake() {
    if (this.frame || !this.moving) return;
    this.last = performance.now();
    this.frame = requestAnimationFrame(this.tick);
  }
  /** Ends any travel at once and draws a still picture. */
  finish() {
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.at = this.goal;
    this.speed = 0;
    this.draw();
  }
  dispose() {
    this.moving = false;
    cancelAnimationFrame(this.frame);
    this.frame = 0;
  }

  private tick = (now: number) => {
    this.frame = 0;
    if (!this.moving) return;
    if (this.pace.late(now - this.last)) this.sharpen(plainRatio());
    const dt = Math.min(0.034, (now - this.last) / 1000);
    this.last = now;
    this.time += dt;
    // A critically damped spring, solved exactly, so it can be redirected at any moment.
    const k = this.stiffness;
    const d = this.at - this.goal;
    const b = this.speed + k * d;
    const fade = Math.exp(-k * dt);
    this.at = this.goal + (d + b * dt) * fade;
    this.speed = (this.speed - k * b * dt) * fade;
    this.draw();
    this.frame = requestAnimationFrame(this.tick);
  };

  private along(b: Box): [from: number, to: number, middle: number, half: number] {
    return this.layout!.vertical ? [b.y, b.y + b.h, b.x + b.w / 2, b.w / 2] : [b.x, b.x + b.w, b.y + b.h / 2, b.h / 2];
  }
  private first() { return this.layout!.start[this.layout!.vertical ? 1 : 0]; }
  private final() { return this.layout!.end[this.layout!.vertical ? 1 : 0]; }
  private place(stop: number) {
    if (stop <= 0) return this.first();
    const eye = this.layout!.eyes[stop - 1];
    if (!eye) return this.final();
    const [from, to] = this.along(eye);
    return (from + to) / 2;
  }

  private draw() {
    const { g, layout } = this;
    if (!layout) return;
    const { vertical, eyes } = layout;
    const eye = eyes.map((e) => this.along(e));
    const axis = eye[0]![2];
    g.setTransform(this.ratio, 0, 0, this.ratio, 0, 0);
    g.clearRect(0, 0, layout.width, layout.height);
    g.lineJoin = 'round';
    g.lineCap = 'round';
    const push = Math.min(1, Math.abs(this.speed) / 420);
    const to = (a: number, c: number, begin: boolean) => {
      const x = vertical ? c : a;
      const y = vertical ? a : c;
      if (begin) g.moveTo(x, y); else g.lineTo(x, y);
    };
    /** How far a strand stands off the route. It widens where the bead passes. */
    const off = (a: number, t: number, half: number, s: Strand) => {
      const u = Math.min(1, Math.max(0, t + s.lean * t * (1 - t) * 2));
      const near = (a - this.at) / 46;
      const swell = 1 + (0.035 + 0.06 * push) * Math.exp(-near * near) + 0.014 * Math.sin(this.time * 0.9 + s.phase + t * 5);
      return half * s.reach * Math.sin(Math.PI * u) ** s.power * swell;
    };
    // The colour the question leaves behind fades in just ahead of the bead.
    const trail = (strength: number) => {
      const shade = vertical ? g.createLinearGradient(0, this.at - 34, 0, this.at + 22) : g.createLinearGradient(this.at - 34, 0, this.at + 22, 0);
      shade.addColorStop(0, `rgba(189, 189, 189, ${strength})`);
      shade.addColorStop(1, 'rgba(189, 189, 189, 0)');
      return shade;
    };
    const paint = (passed: boolean) => {
      LENSES.forEach((strands, i) => {
        const [from, end, middle, half] = eye[i]!;
        if (passed && this.at + 22 <= from) return;
        LEVELS.forEach((alpha, level) => {
          g.beginPath();
          strands.forEach((s, n) => {
            if (s.level !== level) return;
            const side = n % 2 ? 1 : -1;
            for (let k = 0; k <= SEGMENTS; k++) {
              const t = k / SEGMENTS;
              const a = from + (end - from) * t;
              to(a, middle + side * off(a, t, half * 0.97, s), k === 0);
            }
          });
          g.strokeStyle = passed ? trail(Math.min(1, alpha + 0.2)) : `rgba(219, 219, 219, ${alpha})`;
          g.lineWidth = passed ? 1.25 : 1;
          g.stroke();
        });
      });
      // One thread in, one thread out.
      g.beginPath();
      to(this.first(), axis, true);
      to(eye[0]![0], axis, false);
      to(eye.at(-1)![1], axis, true);
      to(this.final(), axis, false);
      g.strokeStyle = passed ? trail(1) : 'rgba(219, 219, 219, 0.6)';
      g.lineWidth = passed ? 2 : 1.5;
      g.stroke();
    };
    paint(false);
    g.save();
    g.beginPath();
    if (vertical) g.rect(0, 0, layout.width, this.at + 22); else g.rect(0, 0, this.at + 22, layout.height);
    g.clip();
    paint(true);
    g.restore();

    const [ex, ey] = layout.end;
    g.beginPath();
    g.arc(ex, ey, 7, 0, Math.PI * 2);
    g.fillStyle = this.at > this.final() - 6 ? '#bdbdbd' : '#1a1a1a';
    g.strokeStyle = this.at > this.final() - 6 ? '#bdbdbd' : '#dbdbdb';
    g.lineWidth = 1.5;
    g.fill();
    g.stroke();

    layout.feeds.forEach((feed, i) => this.feed(feed, FEEDS[i % FEEDS.length]!));

    // The bead goes over one mark and under the next, crossing at the knots.
    let c = axis;
    let stop = this.at <= eye[0]![0] ? 0 : eyes.length + 1;
    eye.forEach(([from, end, middle, half], i) => {
      if (this.at <= from || this.at > end) return;
      stop = i + 1;
      c = middle + (i % 2 ? 1 : -1) * half * BEAD * Math.sin((Math.PI * (this.at - from)) / (end - from)) ** 1.3;
    });
    this.bead.style.transform = `translate3d(${(vertical ? c : this.at).toFixed(2)}px, ${(vertical ? this.at : c).toFixed(2)}px, 0)`;
    if (stop !== this.stop) this.onStop((this.stop = stop));
  }

  /** Files on their way in: a bundle that leaves the mark, crosses once and spreads along the edge of the device. */
  private feed({ x, from, to }: RouteLayout['feeds'][number], strands: Strand[]) {
    const { g } = this;
    const tall = from - to;
    const shade = g.createLinearGradient(0, from, 0, to);
    shade.addColorStop(0, 'rgba(10, 10, 10, 0)');
    shade.addColorStop(0.36, 'rgba(10, 10, 10, 0.7)');
    shade.addColorStop(1, 'rgba(76, 76, 76, 0.5)');
    const reach = Math.min(92, this.layout!.width * 0.066);
    // It stays clear of the device's rounded corner.
    const middle = Math.max(x, 26 + reach * 1.03);
    const knot = from - tall * 0.42;
    const line = (s: Strand, n: number) => {
      const side = ((n + 0.5) / strands.length) * 2 - 1;
      const sway = 1 + 0.03 * Math.sin(this.time * 0.8 + s.phase);
      const foot = x - side * 26 * sway;
      const top = middle + side * reach * sway;
      g.moveTo(foot, from);
      g.bezierCurveTo(foot, from - tall * 0.2, x - side * 1.5, knot + tall * 0.18, x, knot);
      g.bezierCurveTo(x + side * 1.5, knot - tall * 0.2, top, to + tall * 0.34, top, to);
    };
    g.beginPath();
    strands.forEach(line);
    g.strokeStyle = shade;
    g.lineWidth = 1;
    g.stroke();
    // Light runs up some of the threads, the way the files go.
    if (!this.moving) return;
    g.save();
    g.setLineDash([24, 230]);
    g.strokeStyle = 'rgba(3, 3, 3, 0.6)';
    g.lineWidth = 1.2;
    strands.forEach((s, n) => {
      if (n % 2) return;
      g.lineDashOffset = -this.time * (44 + s.reach * 26) - s.phase * 40;
      g.beginPath();
      line(s, n);
      g.stroke();
    });
    g.restore();
  }
}
