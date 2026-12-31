import { seededRandom } from './rosette';

export type Arrangement = 'hero' | 'closing';

/** x and y in the sheet's own unit space, then how far each moves from the first strand to the last. */
type Point = readonly [x: number, y: number, xt: number, yt: number];
type Stop = readonly [at: number, r: number, g: number, b: number, a: number];

/**
 * One sheet of champagne threads: seeded strands, each made of two cubic Béziers that meet in a
 * tight knot. The 2D and the WebGL version draw from this same description.
 */
export type Sheet = {
  seed: number;
  strands: number;
  /** Both curves share the fourth point, which is the knot. */
  points: readonly Point[];
  /** Unit space to CSS pixels: scale, then offset. */
  map: readonly [sx: number, sy: number, tx: number, ty: number];
  /** Colour along x. Four stops, not premultiplied. */
  light: readonly [Stop, Stop, Stop, Stop];
  /** The part of x that can be seen, so the rest is never drawn. */
  visible: readonly [number, number];
  /** Where the lights along the strands come from. */
  lights: 1 | -1;
};

export const STRANDS = 1800;
export const isNarrow = (w: number) => w <= 800;

const HERO_LIGHT = [[0, 239, 181, 205, 0.4], [0.32, 255, 224, 174, 1], [0.54, 222, 150, 170, 0.267], [1, 194, 135, 177, 0]] as const;

/** On a phone both sheets run through one knot, which holds the agent's mark. `y` is its height as a share of the hero. */
function heldHero(w: number, h: number, y: number): Sheet[] {
  const map = [w, h, 0, 0] as const;
  return [
    {
      seed: 57, strands: STRANDS, map, visible: [-0.01, 1.01], lights: 1,
      light: [[0, 239, 181, 205, 0.62], [0.3, 255, 222, 176, 1], [0.7, 255, 214, 176, 1], [1, 232, 164, 190, 0.6]],
      points: [
        [-0.08, y - 0.02, 0, 0.42], [0.1, y + 0.13, 0, 0.1], [0.27, y + 0.05, 0, 0.03],
        [0.5, y, 0, 0.008],
        [0.73, y - 0.05, 0, -0.03], [0.88, y - 0.1, 0, -0.12], [1.08, y + 0.1, 0, -0.44],
      ],
    },
    {
      seed: 90210, strands: 1000, map, visible: [-0.01, 1.01], lights: -1,
      light: [[0, 214, 140, 178, 0.3], [0.32, 236, 164, 176, 0.8], [0.66, 255, 216, 178, 0.9], [1, 239, 181, 205, 0.4]],
      points: [
        [-0.08, y - 0.2, 0, 0.16], [0.12, y - 0.16, 0, 0.09], [0.28, y - 0.05, 0, 0.03],
        [0.5, y, 0, 0.008],
        [0.72, y + 0.05, 0, 0.03], [0.86, y + 0.12, 0, 0.12], [1.08, y + 0.14, 0, 0.34],
      ],
    },
  ];
}

/** Geometry of the Plum reference: the same field twice, the second turned half around. */
function hero(w: number, h: number, held: number | null): Sheet[] {
  if (held !== null) return heldHero(w, h, held);
  const k = 0.69;
  const light = HERO_LIGHT.map(([at, ...c]) => [at * 0.68, ...c] as const) as unknown as Sheet['light'];
  const points: Point[] = [
    [-0.12, 0.06, 0, 0.97], [0.18, 0.26, 0, 0.37], [0.07, k, 0, 0.16],
    [0.23, k, 0, 0.026],
    [0.39, k, 0, -0.15], [0.44, 1.05, 0, -0.24], [1.08, 1.1, 0, -0.22],
  ];
  const base = { strands: STRANDS, points, light, visible: [-0.01, 0.68], lights: 1 } as const;
  return [
    { ...base, seed: 57, map: [w, h, 0, 0] },
    { ...base, seed: 90210, map: [-w, -h, w, h * 0.95] },
  ];
}

/** Where the two sheets of the last section meet, as a share of its size. */
export const closingKnot = (w: number) => (isNarrow(w) ? { x: 0.56, y: 0.45 } : { x: 0.5, y: 0.5 });

/** Both fields of the hero gathered into one knot: up from the lower left, out to the upper right. */
function closing(w: number, h: number): Sheet[] {
  const { x, y } = closingKnot(w);
  const map = [w, h, 0, 0] as const;
  // On a phone the words take the full width, so the threads stay in the space between the lines.
  const [low, deep] = isNarrow(w) ? [0.43, 0.42] : [0.5, 1];
  return [
    {
      seed: 57, strands: STRANDS, map, visible: [-0.01, 1.01], lights: 1,
      light: [[0, 239, 181, 205, 0.34], [x - 0.05, 255, 214, 172, 1], [x + 0.12, 246, 190, 176, 0.72], [1, 214, 150, 180, 0.3]],
      points: [
        [-0.08, low, 0, 0.72 * deep], [x - 0.3, low + 0.16 * deep, 0, 0.36 * deep], [x - 0.17, y - 0.01, 0, 0.13],
        [x, y, 0, 0.01],
        [x + 0.17, y + 0.01, 0, -0.12], [x + 0.29, 0.39, 0, -0.27], [1.08, 0.5, 0, -0.76],
      ],
    },
    {
      seed: 90210, strands: 900, map, visible: [-0.01, 1.01], lights: -1,
      light: [[0, 194, 135, 177, 0.1], [x - 0.12, 222, 150, 170, 0.4], [x + 0.03, 255, 220, 176, 0.9], [1, 239, 181, 205, 0.3]],
      points: [
        [-0.08, low + 0.44 * deep, 0, 0.4 * deep], [x - 0.36, low + 0.48 * deep, 0, 0.1], [x - 0.15, y + 0.09, 0, -0.06],
        [x, y, 0, 0.01],
        [x + 0.15, y - 0.09, 0, 0.08], [x + 0.32, 0.36, 0, -0.04], [1.08, -0.08, 0, 0.42],
      ],
    },
  ];
}

/** `held` is the height of the hero's knot when it holds a mark, as a share of the hero. */
export const sheetsFor = (kind: Arrangement, w: number, h: number, held: number | null = null): Sheet[] => (kind === 'hero' ? hero(w, h, held) : closing(w, h));

const seeded = new Map<string, Float32Array>();
/** Place in the sheet, opacity and width of every strand, always in the same order. */
export function strandsOf({ seed, strands }: Sheet): Float32Array {
  const key = `${seed}:${strands}`;
  let list = seeded.get(key);
  if (!list) {
    const random = seededRandom(seed);
    list = new Float32Array(strands * 3);
    for (let i = 0; i < list.length; i += 3) {
      list[i] = random();
      const a = random();
      list[i + 1] = a * a * 0.29;
      list[i + 2] = 0.00045 + random() * 0.0006;
    }
    seeded.set(key, list);
  }
  return list;
}

/** Draws one sheet in slices, so the page never waits for it. */
export function* drawSheet(g: CanvasRenderingContext2D, sheet: Sheet, scale: number): Generator<number> {
  const [sx, sy, tx, ty] = sheet.map;
  g.setTransform(scale * sx, 0, 0, scale * sy, scale * tx, scale * ty);
  const from = sheet.light[0][0];
  const to = sheet.light[3][0];
  const light = g.createLinearGradient(from, 0, to, 0);
  for (const [at, r, gr, b, a] of sheet.light) light.addColorStop((at - from) / (to - from), `rgba(${r}, ${gr}, ${b}, ${a})`);
  g.strokeStyle = light;
  const list = strandsOf(sheet);
  for (let i = 0; i < sheet.strands; i++) {
    const t = list[i * 3]!;
    const p = sheet.points.map(([x, y, xt, yt]) => [x + xt * t, y + yt * t] as const);
    g.beginPath();
    g.moveTo(p[0]![0], p[0]![1]);
    g.bezierCurveTo(...p[1]!, ...p[2]!, ...p[3]!);
    g.bezierCurveTo(...p[4]!, ...p[5]!, ...p[6]!);
    g.globalAlpha = list[i * 3 + 1]!;
    g.lineWidth = list[i * 3 + 2]!;
    g.stroke();
    if (i % 60 === 59) yield i + 1;
  }
}
