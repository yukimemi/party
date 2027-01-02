/** A breath for the banner, the run itself, and a look at whoever it hit. */
const READY_MS = 900;
const RUN_MS = 4800;
const LOOK_MS = 1700;

/** From the start of a spin until its dare opens. */
export const SPIN_MS = READY_MS + RUN_MS + LOOK_MS;

const MIN_HOPS = 26;

/**
 * When the light hops to the next face, in ms from the start of the spin. Hop
 * `k` lights face `k % seats`, and the last one lands on `stop`. Nothing here is
 * left to chance, so phones that share a clock show the same face.
 */
export function hopsTo(stop: number, seats: number): number[] {
  const hops = MIN_HOPS + ((((stop - MIN_HOPS) % seats) + seats) % seats);
  return Array.from({ length: hops }, (_, i) => {
    const part = (i + 1) / hops;
    // Brisk at first; the fifth power leaves the last few hops in suspense.
    return READY_MS + RUN_MS * (0.4 * part + 0.6 * part ** 5);
  });
}
