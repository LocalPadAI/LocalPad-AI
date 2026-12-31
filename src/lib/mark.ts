import { hashSeed, rosetteFor, seededRandom } from './rosette';

/**
 * The large mark: rosetteFor(seed) exactly as the small rosette draws it, plus the engraving that
 * only shows at this size. Everything is a plain number so one mark can turn into another by
 * moving the numbers. Units match the rosette, whose disc has a radius of 30.
 */
export const MARK_KEYS = [
  'petals', 'rx', 'ry', 'offset', 'tilt',
  'inner', 'innerPetals', 'innerRx', 'innerRy',
  'groundWaves', 'groundDepth', 'groundTwist',
  'rimWaves', 'rimSwell',
  'laceWaves', 'laceDepth', 'laceSwell',
  'r0', 'g0', 'b0', 'r1', 'g1', 'b1',
] as const;
export type MarkKey = (typeof MARK_KEYS)[number];
export type Mark = Record<MarkKey, number>;

const channel = (hex: string, at: number) => parseInt(hex.slice(at, at + 2), 16) / 255;

export function markFor(seed: string): Mark {
  const { petals, rx, ry, offset, tilt, inner, tint } = rosetteFor(seed);
  const r = seededRandom(hashSeed(`${seed}/engraving`));
  r();
  const between = (low: number, high: number) => low + r() * (high - low);
  const whole = (low: number, high: number) => low + Math.floor(r() * (high - low + 1));
  // Every wave count is a multiple of the petal count, so the fine rings keep the mark's symmetry.
  const rim = petals * Math.max(2, Math.min(whole(3, 5), Math.floor(84 / petals)));
  const lace = petals * (petals > 15 ? 1 : whole(1, 2));
  return {
    petals, rx, ry, offset, tilt,
    inner: inner ? 1 : 0, innerPetals: inner?.petals ?? 6 + Math.floor(r() * 8), innerRx: inner?.rx ?? 2, innerRy: inner?.ry ?? 6,
    groundWaves: petals, groundDepth: between(0.6, 1.5), groundTwist: between(-9, 9),
    rimWaves: rim, rimSwell: between(0.1, 0.42),
    laceWaves: lace, laceDepth: between(1.9, 3), laceSwell: between(0, 0.4),
    r0: channel(tint[0], 1), g0: channel(tint[0], 3), b0: channel(tint[0], 5),
    r1: channel(tint[1], 1), g1: channel(tint[1], 3), b1: channel(tint[1], 5),
  };
}

const STIFFNESS = 52;
const DAMPING = 2 * Math.sqrt(STIFFNESS) * 0.94;

/** A mark on a spring. A new target keeps the current speed, so a morph can be redirected midway. */
export class MarkSpring {
  now: Mark;
  private speed: Mark;
  private target: Mark;
  constructor(mark: Mark) {
    this.now = { ...mark };
    this.target = mark;
    this.speed = Object.fromEntries(MARK_KEYS.map((k) => [k, 0])) as Mark;
  }
  aim(mark: Mark) { this.target = mark; }
  settle() {
    this.now = { ...this.target };
    for (const k of MARK_KEYS) this.speed[k] = 0;
  }
  get moving() { return MARK_KEYS.some((k) => this.now[k] !== this.target[k]); }
  /** True while a count is between two whole numbers and its curves do not close by themselves. */
  get open() {
    return Math.abs(this.now.petals - this.target.petals) > 0.004 || Math.abs(this.now.rimWaves - this.target.rimWaves) > 0.004
      || Math.abs(this.now.laceWaves - this.target.laceWaves) > 0.004;
  }
  step(seconds: number) {
    const parts = Math.max(1, Math.ceil(seconds / 0.009));
    const dt = seconds / parts;
    for (const k of MARK_KEYS) {
      const to = this.target[k];
      for (let i = 0; i < parts; i++) {
        this.speed[k] += (STIFFNESS * (to - this.now[k]) - DAMPING * this.speed[k]) * dt;
        this.now[k] += this.speed[k] * dt;
      }
      if (Math.abs(to - this.now[k]) < 0.0008 && Math.abs(this.speed[k]) < 0.004) {
        this.now[k] = to;
        this.speed[k] = 0;
      }
    }
  }
}
