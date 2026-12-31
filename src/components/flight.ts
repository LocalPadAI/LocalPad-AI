/**
 * Things that travel between two places on the page: an agent's picture between a row and the run
 * sheet, a message from the composer into the log, and the threads that follow them. Every flight
 * is a copy above the page, so the real elements never leave their layout.
 */
export const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

export type Spot = { x: number; y: number; size: number };
type Point = { x: number; y: number };

export function spotOf(el: Element): Spot {
  const r = el.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2, size: r.width };
}

/** Where an element will rest once the panel around it has finished moving in. */
export function restingSpot(el: Element, panel: Element): Spot {
  const now = spotOf(el);
  const box = panel.getBoundingClientRect();
  const m = new DOMMatrix(getComputedStyle(panel).transform);
  const cx = box.left + box.width / 2;
  const cy = box.top + box.height / 2;
  return { x: cx - m.e + (now.x - cx) / m.a, y: cy - m.f + (now.y - cy) / m.d, size: now.size / m.a };
}

const STEPS = 36;
const settle = (t: number) => 1 - (1 - t ** 1.25) ** 3.4;

/** A shallow arc that leaves along the line of travel and bows to one side. */
function arc(from: Point, to: Point, bow: number): Point[] {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const mid = { x: from.x + dx * 0.5 + dy * bow, y: from.y + dy * 0.5 - dx * bow };
  return Array.from({ length: STEPS + 1 }, (_, i) => {
    const u = settle(i / STEPS);
    const v = 1 - u;
    return { x: v * v * from.x + 2 * v * u * mid.x + u * u * to.x, y: v * v * from.y + 2 * v * u * mid.y + u * u * to.y };
  });
}

const SVG = 'http://www.w3.org/2000/svg';
const STRANDS = 7;

/** A small bundle of threads that runs along the points and is drawn in at the far end, `short` of the last one. */
function threadAlong(points: Point[], duration: number, spread: number, short = 0) {
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('class', 'flight-threads');
  svg.setAttribute('aria-hidden', 'true');
  for (let s = 0; s < STRANDS; s++) {
    const side = s - (STRANDS - 1) / 2;
    const line = points.map((p, i) => {
      const a = points[Math.max(0, i - 4)]!;
      const b = points[Math.min(points.length - 1, i + 4)]!;
      const l = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      const off = side * spread * Math.sin((Math.PI * i) / (points.length - 1));
      return { x: p.x - ((b.y - a.y) / l) * off, y: p.y + ((b.x - a.x) / l) * off };
    });
    const reach = [0];
    for (let i = 1; i < line.length; i++) reach.push(reach[i - 1]! + Math.hypot(line[i]!.x - line[i - 1]!.x, line[i]!.y - line[i - 1]!.y));
    const total = reach.at(-1)! + 1;
    const path = document.createElementNS(SVG, 'path');
    path.setAttribute('d', `M${line.map((p) => `${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join('L')}`);
    svg.append(path);
    const lag = [9, 6, 11, 7, 12, 8, 10][s]!; // uneven ends, like cut thread
    const frames = [];
    for (let i = 0; i <= STEPS + 12; i++) {
      const end = Math.max(0, total - 1 - short);
      const head = Math.min(end, reach[Math.min(i, STEPS)]!);
      const tail = Math.min(end, reach[Math.min(Math.max(0, i - lag), STEPS)]!);
      frames.push({ strokeDasharray: `0 ${tail.toFixed(1)} ${(head - tail).toFixed(1)} ${total.toFixed(1)}` });
    }
    const run = path.animate(frames, { duration: duration * (1 + 12 / STEPS), fill: 'both' });
    if (s === STRANDS - 1) run.onfinish = () => svg.remove();
  }
  document.body.append(svg);
}

export function sendThread(from: Point, to: Point, { duration = 620, bow = 0.16, spread = 5 } = {}) {
  if (!still()) threadAlong(arc(from, to, bow), duration, spread);
}

let aloft: { copy: HTMLElement; end: () => void } | null = null;

/** Moves an agent's picture from one place to another. A rosette turns once on the way, the artwork stays upright. A new flight takes over from the last. */
export function flyMark(mark: Element, from: Spot, to: Spot, onLand: () => void, duration = 540) {
  const start = aloft ? spotOf(aloft.copy) : from;
  aloft?.end();
  if (still()) return onLand();
  const size = Math.max(start.size, to.size);
  const copy = document.createElement('div');
  copy.className = 'flight-mark';
  copy.setAttribute('aria-hidden', 'true');
  copy.style.width = copy.style.height = `${size}px`;
  copy.append(mark.cloneNode(true));
  const points = arc(start, to, to.y < start.y ? 0.16 : -0.16);
  const turn = mark instanceof HTMLImageElement ? 0 : to.x < start.x ? -360 : 360;
  if (!document.documentElement.hasAttribute('data-busy')) threadAlong(points, duration, 4, to.size / 2 + 1);
  document.body.append(copy);
  const move = copy.animate(
    points.map((p, i) => {
      const u = settle(i / STEPS);
      return { transform: `translate3d(${(p.x - size / 2).toFixed(2)}px, ${(p.y - size / 2).toFixed(2)}px, 0) rotate(${(turn * u).toFixed(2)}deg) scale(${((start.size + (to.size - start.size) * u) / size).toFixed(4)})` };
    }),
    { duration, fill: 'both' },
  );
  const flight = {
    copy,
    end: () => {
      move.onfinish = null;
      copy.remove();
      if (aloft === flight) aloft = null;
      onLand();
    },
  };
  aloft = flight;
  move.onfinish = flight.end;
}

export type Origin = { left: number; top: number };

/** Where the first letter of a control's text sits. */
export function textOrigin(el: Element): Origin {
  const r = el.getBoundingClientRect();
  const s = getComputedStyle(el);
  return { left: r.left + parseFloat(s.paddingLeft), top: r.top + parseFloat(s.paddingTop) };
}

/** Lifts a message out of the place it was written and lays it down in the log. */
export function flyMessage(said: HTMLElement, from: Origin) {
  const to = said.getBoundingClientRect();
  const s = getComputedStyle(said);
  const copy = document.createElement('div');
  copy.className = 'flight-said';
  copy.setAttribute('aria-hidden', 'true');
  copy.style.cssText = `left:${to.left}px;top:${to.top}px;width:${to.width}px;height:${to.height}px;padding:${s.padding};font-size:${s.fontSize};line-height:${s.lineHeight}`;
  const words = document.createElement('span');
  words.textContent = said.textContent;
  const bubble = document.createElement('i');
  copy.append(bubble, words);
  document.body.append(copy);
  const time = { duration: 420, easing: 'cubic-bezier(0.32, 0.72, 0, 1)', fill: 'both' } as const;
  const dx = from.left - to.left - parseFloat(s.paddingLeft);
  const dy = from.top - to.top - parseFloat(s.paddingTop);
  bubble.animate([{ opacity: 0, transform: 'scale(0.96)' }, { opacity: 1, transform: 'none' }], { ...time, duration: 260, delay: 60 });
  said.animate([{ opacity: 0 }, { opacity: 0 }], { duration: time.duration });
  copy.animate([{ transform: `translate3d(${dx}px, ${dy}px, 0)` }, { transform: 'none' }], time).onfinish = () => copy.remove();
}
