import { fineRatio, Pace, plainRatio } from '@/lib/fine';
import { seededRandom } from '@/lib/rosette';

/**
 * The threads between the note and the answer. Every strand starts under the marked words in the
 * note, runs along that line, passes the knot and ends under the matching words in the answer.
 * Behind them, fainter strands reach the knot from every line on the page: all of it is read, one
 * line answers. DOM positions come from measure(); each strand has its own spring to them.
 */
type Strand = {
  u: number; v: number; alpha: number; width: number; phase: number; pull: number; loose: number; fall: number; lit: boolean; late: number;
  /** x and y of the note end, x and y of the answer line, x where it stops, then their velocities. */
  at: Float64Array; to: Float64Array; speed: Float64Array;
};
type Loose = { along: number; v: number; alpha: number; width: number; reach: number };
type Box = { left: number; right: number; bottom: number };
type Layout = { w: number; h: number; stacked: boolean; edge: number; far: number; start: number; end: number; lane: number; inlet: number };

const INK = '#c1c1c1';
const LIGHT_MS = 780;
/** When the light reaches the answer and the new words may be written. */
export const ARRIVAL_MS = 560;
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export class NoteThreads {
  private strands: Strand[] = [];
  private loose: Loose[] = [];
  private pulses: number[] = [];
  private lay: Layout | null = null;
  private knot = { x: 0, y: 0, vx: 0, vy: 0, tx: 0, ty: 0 };
  private slack = 0;
  private slackTo = 0;
  private away = false;
  private tremor = 0;
  private lean = { x: 0, y: 0 };
  private frame = 0;
  private running = false;
  /** A running average of the frame time, and when the strands were last drawn at rest. */
  private pace = 16;
  private frames = new Pace();
  private rested = 0;
  private last = 0;
  private clock = 0;
  private visible = false;
  private placed = false;
  private drawnBack = '';
  private still = matchMedia('(prefers-reduced-motion: reduce)');
  private stops: (() => void)[] = [];

  constructor(private root: HTMLElement, private back: HTMLCanvasElement, private front: HTMLCanvasElement) {
    const html = document.documentElement;
    const wake = () => this.wake();
    const size = new ResizeObserver(() => this.measure(true));
    for (const el of [root, ...root.querySelectorAll('[data-measure]')]) size.observe(el);
    const seen = new IntersectionObserver((entries) => { this.visible = entries.at(-1)!.isIntersecting; wake(); }, { rootMargin: '80px' });
    seen.observe(root);
    const busy = new MutationObserver(wake);
    busy.observe(html, { attributes: true, attributeFilter: ['data-busy', 'data-hidden'] });
    this.still.addEventListener('change', wake);
    const move = (e: PointerEvent) => this.point(e);
    root.addEventListener('pointermove', move, { passive: true });
    root.addEventListener('pointerleave', () => { this.lean = { x: 0, y: 0 }; });
    let live = true;
    void document.fonts.ready.then(() => live && this.measure(true));
    this.stops = [() => size.disconnect(), () => seen.disconnect(), () => busy.disconnect(), () => this.still.removeEventListener('change', wake), () => root.removeEventListener('pointermove', move), () => { live = false; }, () => cancelAnimationFrame(this.frame)];
  }

  destroy() { for (const stop of this.stops) stop(); }

  /** Sends light from the note to the answer. */
  pulse() {
    if (!this.moving()) return;
    const last = this.pulses.at(-1);
    if (last !== undefined && this.clock - last < 130) return;
    this.pulses.push(this.clock);
    this.tremor = Math.min(1, this.tremor + 0.7);
    this.run();
  }

  /** `slack`: no line answers. `away`: the old answer is leaving, so the ends let go of its words. */
  hold(slack: boolean, away: boolean) {
    this.slackTo = slack ? 1 : 0;
    this.away = away;
    this.measure();
  }

  private moving() {
    const { dataset } = document.documentElement;
    return this.visible && !this.still.matches && dataset.busy === undefined && dataset.hidden === undefined;
  }

  private wake() {
    cancelAnimationFrame(this.frame);
    this.running = false;
    if (this.moving()) this.run();
    else {
      this.pulses = [];
      this.settle();
    }
  }

  /** Reads where the marked words are. `snap` keeps strands on their line through a resize. */
  measure(snap = false) {
    const box = this.root.getBoundingClientRect();
    const page = this.root.querySelector('[data-end-page]')?.getBoundingClientRect();
    const talk = this.root.querySelector('[data-end-talk]')?.getBoundingClientRect();
    const text = this.root.querySelector('[data-end-text]')?.getBoundingClientRect();
    const reply = this.root.querySelector('[data-end-reply]')?.getBoundingClientRect();
    if (!page || !talk || !text || !reply || !box.width) return;
    const stacked = talk.top >= page.bottom - 1;
    const lay: Layout = {
      w: box.width, h: box.height, stacked,
      edge: stacked ? page.bottom - box.top : page.right - box.left,
      far: stacked ? reply.top - box.top : reply.left - box.left,
      start: text.right - box.left, end: reply.left - box.left,
      lane: page.right - box.left - 9, inlet: talk.left - box.left + 9,
    };
    this.lay = lay;
    if (!this.strands.length) this.weave(stacked ? 90 : 150, stacked ? 200 : 420);
    const rects = (end: string): Box[] => [...this.root.querySelectorAll(`[data-end="${end}"]`)].flatMap((m) => [...m.getClientRects()])
      .filter((r) => r.width > 2).map((r) => ({ left: r.left - box.left, right: r.right - box.left, bottom: r.bottom - box.top }));
    const from = rects('note');
    const to = rects('answer');
    const gap = lay.far - lay.edge;
    const noteY = from.length ? from.reduce((n, r) => n + r.bottom, 0) / from.length : lay.edge * 0.4;
    const replyY = to.length ? to[0]!.bottom : reply.top - box.top + 40;
    this.knot.tx = stacked ? lay.w * 0.56 : lay.edge + gap * 0.5;
    this.knot.ty = stacked ? lay.edge + (lay.far - lay.edge) * 0.36 : mix(noteY, replyY, 0.5) + clamp(lay.h * 0.1, 40, 84);
    if (this.slackTo) { if (stacked) this.knot.ty += 26; else this.knot.ty += 120; }

    for (const s of this.strands) {
      const pick = (list: Box[]) => {
        const total = list.reduce((n, r) => n + r.right - r.left, 0);
        let x = s.u * total;
        for (const r of list) { if (x <= r.right - r.left) return { x: r.left + x, y: r.bottom }; x -= r.right - r.left; }
        return null;
      };
      const a = pick(from);
      const b = pick(to);
      if (a) { s.to[0] = a.x; s.to[1] = a.y + 1; } else if (stacked) s.to[1] = lay.edge; else s.to[0] = lay.edge;
      if (this.slackTo || !b) {
        // Loose ends hang past the knot and reach nothing.
        const side = stacked ? mix(-0.3, 0.26, s.loose) * lay.w : mix(0.02, 0.34, s.loose) * gap;
        s.to[2] = s.to[4] = this.knot.tx + side;
        s.to[3] = this.knot.ty + (stacked ? mix(26, 92, s.fall) : mix(70, 210, s.fall) * (1 - s.loose * 0.4));
      } else {
        s.to[2] = lay.end;
        s.to[3] = b.y + 1;
        s.to[4] = this.away ? lay.end : b.x;
      }
    }
    if (snap || !this.placed || !this.moving()) this.settle();
    else this.run();
  }

  private weave(count: number, loose: number) {
    const r = seededRandom(57);
    this.strands = Array.from({ length: count }, (_, i) => {
      const a = r();
      return {
        u: ((i * 0.618034) % 1) * 0.985 + 0.01, v: r() * 2 - 1, alpha: 0.1 + a * a * 0.6, width: 0.85 + r() * 0.4, phase: r() * 6.28, pull: 0.75 + r() * 0.6, loose: r(), fall: r(), lit: i % 2 === 0, late: r(),
        at: new Float64Array(5), to: new Float64Array(5), speed: new Float64Array(5),
      };
    });
    this.loose = Array.from({ length: loose }, () => { const a = r(); return { along: r(), v: r() * 2 - 1, alpha: 0.05 + a * a * 0.4, width: 0.8 + r() * 0.35, reach: r() }; });
  }

  private settle() {
    if (!this.lay) return;
    const k = this.knot;
    k.x = k.tx; k.y = k.ty; k.vx = k.vy = 0;
    this.slack = this.slackTo;
    this.tremor = 0;
    for (const s of this.strands) { s.at.set(s.to); s.speed.fill(0); }
    this.placed = true;
    this.draw();
  }

  private point(e: PointerEvent) {
    if (e.pointerType !== 'mouse' || !this.lay) return;
    const box = this.root.getBoundingClientRect();
    const dx = e.clientX - box.left - this.knot.tx;
    const dy = e.clientY - box.top - this.knot.ty;
    const near = Math.max(0, 1 - Math.hypot(dx, dy) / 260);
    this.lean = { x: dx * near * 0.3, y: dy * near * 0.42 };
    if (near && this.moving()) this.run();
  }

  private run() {
    if (this.running) return;
    this.running = true;
    this.last = performance.now();
    this.frame = requestAnimationFrame(this.tick);
  }

  private tick = (now: number) => {
    const dt = Math.min(0.12, Math.max(0, now - this.last) / 1000);
    this.last = now;
    this.clock += dt * 1000;
    const steps = Math.max(1, Math.ceil(dt / 0.0125));
    const h = dt / steps;
    const k = this.knot;
    let speed = 0;
    for (let n = 0; n < steps; n++) {
      k.vx += ((k.tx + this.lean.x - k.x) * 90 - k.vx * 11) * h;
      k.vy += ((k.ty + this.lean.y - k.y) * 90 - k.vy * 11) * h;
      k.x += k.vx * h;
      k.y += k.vy * h;
      for (const s of this.strands) {
        const stiff = 150 * s.pull;
        const damp = (this.slackTo ? 0.95 : 1.55) * Math.sqrt(stiff);
        // A strand bound for another line pulls back to the margin, moves, then runs out again, so it never crosses the words.
        const { start, end } = this.lay!;
        const leaving = !this.slackTo && Math.abs(s.to[1]! - s.at[1]!) > 10;
        const holdNote = leaving && s.at[0]! < start - 24;
        const holdReply = (this.slackTo || Math.abs(s.to[3]! - s.at[3]!) > 60) && s.at[4]! > end + 24;
        for (let i = 0; i < 5; i++) {
          const run = i === 0 || i === 4;
          let to = s.to[i]!;
          if (i === 0 && leaving) to = Math.max(to, start);
          else if (i === 1 && holdNote) to = s.at[1]!;
          else if (i === 4 && holdReply) to = end;
          else if ((i === 2 || i === 3) && holdReply) to = s.at[i]!;
          s.speed[i]! += ((to - s.at[i]!) * (run ? stiff * 2.6 : stiff) - s.speed[i]! * (run ? damp * 1.6 : damp)) * h;
          s.at[i]! += s.speed[i]! * h;
          speed = Math.max(speed, Math.abs(s.speed[i]!));
        }
      }
    }
    speed = Math.max(speed, Math.abs(k.vx), Math.abs(k.vy));
    this.slack += (this.slackTo - this.slack) * Math.min(1, dt * 5);
    this.tremor *= Math.exp(-dt * 2.6);
    this.pulses = this.pulses.filter((p) => this.clock - p < LIGHT_MS * 1.3);
    this.pace += (dt * 1000 - this.pace) * 0.05;
    this.frames.late(dt * 1000);
    const resting = !this.pulses.length && this.tremor < 0.02 && speed < 3 && Math.abs(this.slackTo - this.slack) < 0.01;
    // At rest only a slow sway is left: half the frames are enough, and a slow device can hold still.
    if (!resting || now - this.rested > 30) {
      this.draw();
      this.rested = now;
    }
    if (resting && this.pace > 42) this.running = false;
    else this.frame = requestAnimationFrame(this.tick);
  };

  private context(canvas: HTMLCanvasElement, lay: Layout) {
    const scale = this.frames.slow ? plainRatio() : fineRatio(lay.w, lay.h);
    const w = Math.round(lay.w * scale);
    const h = Math.round(lay.h * scale);
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; this.drawnBack = ''; }
    const g = canvas.getContext('2d')!;
    g.setTransform(scale, 0, 0, scale, 0, 0);
    g.clearRect(0, 0, lay.w, lay.h);
    g.lineCap = 'round';
    return g;
  }

  /** One gradient with a hard stop on the page's edge: light on the black note, dark off it. */
  private tint(g: CanvasRenderingContext2D, lay: Layout, ink: string, off: [number, string][]) {
    const long = lay.stacked ? lay.h : lay.w;
    const paint = lay.stacked ? g.createLinearGradient(0, 0, 0, long) : g.createLinearGradient(0, 0, long, 0);
    const at = clamp(lay.edge / long, 0, 1);
    paint.addColorStop(0, ink);
    paint.addColorStop(at, ink);
    for (const [px, color] of off) paint.addColorStop(clamp(px / long, at, 1), color);
    return paint;
  }

  private draw() {
    const lay = this.lay;
    if (!lay) return;
    this.drawBack(lay);
    const g = this.context(this.front, lay);
    const k = this.knot;
    const mid = lay.stacked ? k.y : k.x;
    const dim = 1 - this.slack * 0.5;
    g.strokeStyle = this.tint(g, lay, INK, [[lay.edge, '#5b5b5b'], [mid, '#0a0a0a'], [mix(mid, lay.far, 0.7), '#3f3f3f'], [lay.far, '#0a0a0a']]);
    const curves = this.strands.map((s) => this.curve(s, lay));
    this.strands.forEach((s, i) => {
      const c = curves[i]!;
      g.globalAlpha = s.alpha * dim;
      g.lineWidth = s.width;
      g.beginPath();
      g.moveTo(c[0]!, c[1]!);
      for (let p = 2; p < c.length; p += 6) g.bezierCurveTo(c[p]!, c[p + 1]!, c[p + 2]!, c[p + 3]!, c[p + 4]!, c[p + 5]!);
      g.stroke();
    });
    if (this.pulses.length) this.drawLight(g, lay, curves, mid);
  }

  private drawLight(g: CanvasRenderingContext2D, lay: Layout, curves: number[][], mid: number) {
    g.strokeStyle = this.tint(g, lay, '#979797', [[lay.edge, '#0f0f0f'], [mid, '#020202'], [lay.far, '#030303']]);
    const every = this.pulses.length > 3 ? 4 : 2;
    this.strands.forEach((s, i) => {
      if (!s.lit || (i / 2) % (every / 2)) return;
      const pts = sample(curves[i]!);
      const n = pts.length / 2 - 1;
      for (const start of this.pulses) {
        const t = (this.clock - start) / LIGHT_MS - s.late * 0.16;
        if (t <= 0) continue;
        const head = (t < 0.5 ? 2 * t * t : 1 - (2 - 2 * t) ** 2 / 2) * 1.3;
        for (let part = 0; part < 4; part++) {
          const a = Math.max(0, Math.round((head - 0.3 + part * 0.075) * n));
          const b = Math.min(n, Math.round((head - 0.3 + (part + 1) * 0.075) * n));
          if (b <= a) continue;
          g.globalAlpha = (part + 1) * 0.2 * (0.5 + s.alpha);
          g.lineWidth = s.width + 0.25 + part * 0.12;
          g.beginPath();
          g.moveTo(pts[a * 2]!, pts[a * 2 + 1]!);
          for (let q = a + 1; q <= b; q++) g.lineTo(pts[q * 2]!, pts[q * 2 + 1]!);
          g.stroke();
        }
      }
    });
  }

  /** The faint strands only change when the knot moves, so they keep their own canvas. */
  private drawBack(lay: Layout) {
    const k = this.knot;
    const key = `${lay.w}|${lay.h}|${lay.edge}|${lay.far}|${k.x.toFixed(0)}|${k.y.toFixed(0)}|${this.slack.toFixed(1)}`;
    if (key === this.drawnBack) return;
    const g = this.context(this.back, lay);
    this.drawnBack = key;
    const { edge, stacked } = lay;
    const main = stacked ? k.y : k.x;
    const run = main - edge;
    const tail = stacked ? (lay.far - main) * 1.05 : (lay.far - main) * 1.5;
    const paint = stacked ? g.createLinearGradient(0, edge, 0, main + tail) : g.createLinearGradient(edge, 0, main + tail, 0);
    const knotAt = run / (run + tail);
    paint.addColorStop(0, '#5b5b5baa');
    paint.addColorStop(knotAt * 0.85, '#0a0a0a');
    paint.addColorStop(mix(knotAt, 1, 0.35), '#60606066');
    paint.addColorStop(1, '#71717100');
    g.strokeStyle = paint;
    g.save();
    g.beginPath();
    if (stacked) g.rect(0, edge, lay.w, lay.h); else g.rect(edge, 0, lay.w, lay.h);
    g.clip();
    const cross = stacked ? lay.w : lay.h;
    const kc = stacked ? k.x : k.y;
    for (const s of this.loose) {
      const c0 = mix(-0.04, 1.04, s.along) * cross;
      const lift = (s.along - 0.5) * 2;
      const out = kc - lift * cross * (stacked ? 0.42 : 0.3) * (0.55 + s.reach * 0.45) + (stacked ? 0 : 60);
      const p = [0, c0, run * 0.34, mix(c0, kc, 0.2), run * 0.52, kc + lift * 26, run, kc + lift * 2.4, run + tail * 0.36, kc - lift * 12, run + tail * 0.42, mix(kc, out, 0.8), run + tail, out];
      g.globalAlpha = s.alpha * (1 - this.slack * 0.45);
      g.lineWidth = s.width;
      g.beginPath();
      const q = (i: number): [number, number] => (stacked ? [p[i + 1]!, edge + p[i]!] : [edge + p[i]!, p[i + 1]!]);
      g.moveTo(...q(0));
      g.bezierCurveTo(...q(2), ...q(4), ...q(6));
      g.bezierCurveTo(...q(8), ...q(10), ...q(12));
      g.stroke();
    }
    g.restore();
  }

  /** One strand as cubic segments: start point, then triples of control points. */
  private curve(s: Strand, lay: Layout): number[] {
    const k = this.knot;
    const [sx, sy0, nx, ny0, ax] = s.at as unknown as [number, number, number, number, number];
    const sway = Math.sin(this.clock * 0.0011 + s.phase) * 2.2 + Math.sin(this.clock * 0.034 + s.phase * 0.5) * this.tremor * 7;
    const sy = sy0 + s.v * 1.7;
    const tight = 1 - this.slack;
    const ny = ny0 + s.v * 1.7 * tight;
    const kx = k.x + (lay.stacked ? s.v * 2 : 0);
    const ky = k.y + (lay.stacked ? 0 : s.v * 2);
    const out: number[] = [sx, sy];
    const line = (x: number, y: number) => { const n = out.length; const x0 = out[n - 2]!; const y0 = out[n - 1]!; out.push(mix(x0, x, 0.33), mix(y0, y, 0.33), mix(x0, x, 0.67), mix(y0, y, 0.67), x, y); };
    if (!lay.stacked) {
      const from = Math.max(lay.start, sx);
      line(from, sy);
      const dx = kx - from;
      const dy = ky - sy;
      const swell = s.v * 72 + sway;
      out.push(from + dx * 0.5, sy + swell * 0.35, kx - dx * 0.42, ky - dy * 0.16 + swell * 0.8, kx, ky);
      const ex = nx - kx;
      const ey = ny - ky;
      if (this.slack > 0.25) out.push(kx + ex * 0.5, ky - swell * 0.3 + 6, nx + (1 - s.loose) * 14, mix(ky, ny, 0.45), nx, ny);
      else out.push(kx + dx * 0.4, ky + dy * 0.15 - swell * 0.8, nx - ex * 0.5, ny - swell * 0.5 - ey * 0.02, nx, ny);
      if (tight > 0.75) line(Math.max(nx, ax), ny);
      return out;
    }
    const lane = lay.lane + s.v * 4.6;
    const bend = 13;
    if (this.slack > 0.25) {
      out[0] = lane;
      out[1] = Math.min(sy, lay.edge);
    } else {
      line(Math.max(sx, lane - bend), sy);
      const cy = out.at(-1)!;
      out.push(lane, cy, lane, cy, lane, cy + bend);
    }
    line(lane, Math.max(out.at(-1)!, lay.edge - 6));
    const y0 = out.at(-1)!;
    const dy = ky - y0;
    const swell = s.v * 58 + sway;
    out.push(lane, y0 + dy * 0.62, kx + 74, ky - 6 + swell * 0.34, kx, ky + s.v * 2);
    if (this.slack > 0.25) {
      out.push(kx - 30, ky + swell * 0.2, nx, mix(ky, ny, 0.4), nx, ny);
      return out;
    }
    const inlet = lay.inlet + s.v * 4.6;
    const turn = ny - bend;
    out.push(kx - 86, ky + 8 - swell * 0.5, inlet, mix(ky, turn, 0.26), inlet, Math.min(turn, mix(ky, turn, 0.72)));
    line(inlet, turn);
    out.push(inlet, ny, inlet, ny, inlet + bend, ny);
    line(Math.max(ax, inlet + bend), ny);
    return out;
  }
}

/** Points along a curve at even distances, so light keeps one speed through short and long parts. */
function sample(c: number[]): number[] {
  const raw: number[] = [c[0]!, c[1]!];
  const length: number[] = [0];
  for (let p = 2; p < c.length; p += 6) {
    const x0 = c[p - 2]!;
    const y0 = c[p - 1]!;
    for (let i = 1; i <= 14; i++) {
      const t = i / 14;
      const m = 1 - t;
      const x = m * m * m * x0 + 3 * m * m * t * c[p]! + 3 * m * t * t * c[p + 2]! + t * t * t * c[p + 4]!;
      const y = m * m * m * y0 + 3 * m * m * t * c[p + 1]! + 3 * m * t * t * c[p + 3]! + t * t * t * c[p + 5]!;
      length.push(length.at(-1)! + Math.hypot(x - raw.at(-2)!, y - raw.at(-1)!));
      raw.push(x, y);
    }
  }
  const total = length.at(-1)!;
  const out: number[] = [];
  let j = 1;
  for (let i = 0; i <= 56; i++) {
    const want = (total * i) / 56;
    while (j < length.length - 1 && length[j]! < want) j++;
    const span = length[j]! - length[j - 1]! || 1;
    const t = clamp((want - length[j - 1]!) / span, 0, 1);
    out.push(mix(raw[j * 2 - 2]!, raw[j * 2]!, t), mix(raw[j * 2 - 1]!, raw[j * 2 + 1]!, t));
  }
  return out;
}
