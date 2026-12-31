/** The most pixels a drawing may have before it falls back to the screen's own. */
const MOST = 7e6;

/**
 * How many canvas pixels to draw for each CSS pixel. An ordinary screen gets twice its own, a whole
 * number that scales down evenly, because one sample in each pixel makes thin lines uneven.
 */
export function fineRatio(width: number, height: number): number {
  const own = window.devicePixelRatio || 1;
  const wanted = own < 2 ? own * 2 : Math.min(own, 3);
  return width * height * wanted * wanted <= MOST ? wanted : Math.min(own, 2);
}

/** The screen's own pixels, for a drawing that moves on a machine that can't keep up with more. */
export const plainRatio = (): number => Math.min(window.devicePixelRatio || 1, 2);

/** Watches the frames of a moving drawing and says once when they come too slowly for the finer one. */
export class Pace {
  private mean = 16;
  slow = false;
  /** Takes the time since the last frame, in milliseconds. True on the frame where it turns out to be slow. */
  late(gap: number): boolean {
    if (this.slow) return false;
    this.mean += (Math.min(gap, 120) - this.mean) * 0.08;
    this.slow = this.mean > 24;
    return this.slow;
  }
}
