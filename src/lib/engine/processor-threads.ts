/** Half the cores, and never more than four, so the rest of the computer stays quick. */
const MOST = 4;

/** A page that is not isolated has no shared memory, so it gets one. So do phones, which run warm. */
export function threadsFor(cores: number | undefined, userAgent: string, isolated: boolean): number {
  if (!isolated || /Android|iPhone|iPad|Mobile/.test(userAgent)) return 1;
  return Math.min(MOST, Math.max(1, Math.floor((cores ?? 1) / 2)));
}
