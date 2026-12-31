import { markFor } from './mark';
import { seededRandom } from './rosette';

export type CardArt = { /** False leaves the middle free for an example's artwork. */ mark?: boolean; seed: string; width: number; height: number; /** The middle of the mark and the radius of its disc. */ x: number; y: number; r: number };

const INK = '#211922';
const n = (v: number) => Math.round(v * 10) / 10;

const path = (d: string) => `<path d="${d}"/>`;

/** Path data for a closed ring whose radius moves in waves, like the rings the large mark is engraved with. */
export function wave(radius: number, depth: number, waves: number, phase: number, swell = 0, swells = 0, segments = 260) {
  let d = '';
  for (let i = 0; i < segments; i++) {
    const a = (i / segments) * Math.PI * 2;
    const at = radius + depth * (1 + swell * Math.cos(swells * a)) * Math.cos(waves * a + phase);
    d += `${i ? 'L' : 'M'}${n(at * Math.sin(a) * 10)} ${n(-at * Math.cos(a) * 10)}`;
  }
  return `${d}Z`;
}

/** The mark itself, with the engraving that only shows at a large size. */
function engraving(seed: string, x: number, y: number, r: number): string {
  const m = markFor(seed);
  const hex = (...c: number[]) => `rgb(${c.map((v) => Math.round(v * 255)).join(' ')})`.replace(/ /g, ',');
  const [from, to] = [hex(m.r0, m.g0, m.b0), hex(m.r1, m.g1, m.b1)];

  const ellipses = (count: number, rx: number, ry: number, offset: number, tilt: number) => Array.from({ length: count }, (_, i) =>
    `<ellipse rx="${n(rx * 10)}" ry="${n(ry * 10)}" cy="${n(-offset * 10)}" transform="rotate(${n((i * 360) / count)}) rotate(${n(tilt)} 0 ${n(-offset * 10)})"/>`).join('');
  const petals = ellipses(m.petals, m.rx, m.ry, m.offset, m.tilt);
  const inner = m.inner ? ellipses(m.innerPetals, m.innerRx, m.innerRy, m.innerRy + 1, -m.tilt / 2) : '';
  const twist = (degrees: number) => (degrees * Math.PI) / 180;
  const ground = Array.from({ length: 28 }, (_, i) => {
    const u = i / 27;
    const radius = 2.4 + u * 24.6;
    return path(wave(radius, m.groundDepth, m.groundWaves, twist(u * m.groundTwist * 20)) + wave(radius, m.groundDepth, m.groundWaves, -twist(u * m.groundTwist * 20)));
  }).join('');
  const rim = Array.from({ length: 8 }, (_, i) => path(wave(26.9, 1.75 / (1 + m.rimSwell), m.rimWaves, (i / 8) * Math.PI * 1.75, m.rimSwell, m.petals, Math.min(900, m.rimWaves * 10)))).join('');
  const lace = Array.from({ length: 9 }, (_, i) => {
    const u = i / 8;
    const radius = 31.4 + 5 * (u - 0.5);
    return [2.2, -2.2].map((s) => path(wave(radius, m.laceDepth * 0.8, m.laceWaves, u * s, m.laceSwell, m.petals, 420))).join('');
  }).join('');

  return `<linearGradient id="d" x2="1" y2="1"><stop stop-color="${from}"/><stop offset="1" stop-color="${to}"/></linearGradient>`
    + `<g transform="translate(${n(x)} ${n(y)}) scale(${(r / 300).toFixed(4)})" fill="none" stroke-linejoin="round">`
    + `<circle r="302" fill="${INK}" fill-opacity=".34"/><g stroke="${from}" stroke-width="1.1" opacity=".62">${lace}</g><circle r="300" fill="url(#d)"/>`
    + `<g stroke="${INK}"><g stroke-width=".9" opacity=".3">${ground}</g><g stroke-width=".9" opacity=".72">${rim}</g><g stroke-width="11">${petals}${inner}</g></g>`
    + `<g stroke="${from}" stroke-width="1.1" opacity=".6">${petals}${inner}</g></g>`;
}

/**
 * An agent's mark with the engraving that only shows at a large size, over its threads. An SVG string,
 * so the browser and the server draw the same picture. Everything in it comes from the seed.
 */
export function cardArt({ seed, width, height, x, y, r, mark = true }: CardArt): string {
  // The same bundle as on the agent's page: it gathers behind the mark and runs out to the right.
  const k = r / 88;
  const [px, py] = [(v: number) => n(x + (v - 124) * k), (v: number) => n(y + (v - 127) * k)];
  const start = 124 - x / k - 12;
  const random = seededRandom(57);
  let threads = '';
  for (let i = 0; i < 170; i++) {
    const t = random();
    const a = random();
    const p = (...v: number[]) => v.map((c, j) => (j % 2 ? py(c) : px(c))).join(' ');
    threads += `<path opacity="${(0.12 + 0.88 * a * a).toFixed(2)}" d="M${p(start, -30 + t * 320)}C${p(start + (124 - start) * 0.42, 20 + t * 200, 78, 108 + t * 40, 124, 126 + t * 4)} ${p(214, 142 - t * 4, 250, 276 - t * 96, 452, 252 - t * 72)}S${p(690, 188 + t * 14, 748, 190 + t * 6)}C${p(838, 191 + t * 2, 880, 96 + t * 160, 1010, 48 + t * 226)}"/>`;
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`
    + `<defs><radialGradient id="w" gradientUnits="userSpaceOnUse" cx="${n(x)}" cy="${n(y)}" r="${n(r * 3.6)}"><stop stop-color="#4b2a48"/><stop offset=".5" stop-color="#281a2c"/><stop offset="1" stop-color="#160e19"/></radialGradient>`
    + `<linearGradient id="t" gradientUnits="userSpaceOnUse" x1="${px(start)}" x2="${px(1000)}" y1="0" y2="0"><stop stop-color="#c287b1" stop-opacity=".5"/><stop offset=".14" stop-color="#ffe0ae"/><stop offset=".42" stop-color="#de96aa" stop-opacity=".6"/><stop offset=".74" stop-color="#ffe0ae" stop-opacity=".9"/><stop offset="1" stop-color="#c287b1" stop-opacity=".3"/></linearGradient>`
    + `</defs>`
    + `<rect width="${width}" height="${height}" fill="#160e19"/><rect width="${width}" height="${height}" fill="url(#w)"/>`
    + `<g fill="none" stroke="url(#t)" stroke-width="${n(Math.max(0.8, k * 0.42))}">${threads}</g>`
    + (mark ? engraving(seed, x, y, r) : '') + '</svg>';
}
