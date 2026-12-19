export type Rng = () => number;

/** Uniform number in [a, b). */
export const rnd = (a: number, b: number, rng: Rng = Math.random): number => a + rng() * (b - a);

/** Seeded generator (mulberry32), so a scene or a cue looks the same every time. */
export function seeded(seed: number): Rng {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
