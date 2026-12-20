import { FLAG_SPLIT, FLAG_STAR, FLAG_TRAIL, ParticlePool, SPLIT_AGE } from './particles';

/** The simulation always advances in steps of this size, whatever the screen's refresh rate. */
export const STEP = 1 / 120;

/** Steady breeze to the right, world units per second² (v1: 0.01 px/frame²). */
export const WIND = 0.05;

/** A trail drops a particle this often, and that particle lives this long (v1: every 3 frames, 16 frames). */
export const TRAIL_EVERY = 0.05;
const TRAIL_LIFE = 16 / 60;
const TRAIL_SIZE = 1 / 720;
/** Above this pool load, trails stop spawning so a big finale doesn't choke. */
const TRAIL_MAX_LOAD = 0.8;

/**
 * Advances every particle by one fixed step: drag, gravity, wind, trails, ageing.
 * `horizon` is the y below which particles disappear (1 = the horizon).
 */
export function stepParticles(p: ParticlePool, dt: number, horizon = 1): void {
  const shed = p.load > TRAIL_MAX_LOAD;
  // Iterate backwards: removing swaps in the last particle, which has already been stepped.
  for (let i = p.count - 1; i >= 0; i--) {
    const k = Math.exp(-p.drag[i] * dt);
    p.vx[i] = p.vx[i] * k + WIND * dt;
    p.vy[i] = p.vy[i] * k + p.gravity[i] * dt;
    p.x[i] += p.vx[i] * dt;
    p.y[i] += p.vy[i] * dt;
    p.life[i] -= dt;
    if (p.life[i] <= 0 || p.y[i] > horizon) { p.remove(i); continue; }
    if ((p.flags[i] & FLAG_SPLIT) && p.maxLife[i] - p.life[i] >= SPLIT_AGE) { split(p, i); continue; }
    if (p.flags[i] & FLAG_TRAIL) {
      p.trailClock[i] += dt;
      if (p.trailClock[i] >= TRAIL_EVERY) {
        p.trailClock[i] -= TRAIL_EVERY;
        if (!shed) p.add({ x: p.x[i], y: p.y[i], vx: 0, vy: 0, life: TRAIL_LIFE, hue: p.hue[i], drag: 0, gravity: 0.05, size: TRAIL_SIZE });
      }
    }
  }
}

/** A crossette star splits into four, square to its own path (no randomness: a seeded show stays the same). */
function split(p: ParticlePool, i: number): void {
  const base = Math.atan2(p.vy[i], p.vx[i]) + Math.PI / 4, flags = (p.flags[i] & ~FLAG_SPLIT) | FLAG_STAR;
  for (let k = 0; k < 4; k++) {
    const a = base + (k * Math.PI) / 2;
    p.add({
      x: p.x[i], y: p.y[i], vx: p.vx[i] * 0.3 + Math.cos(a) * 0.14, vy: p.vy[i] * 0.3 + Math.sin(a) * 0.14,
      life: 0.75, hue: p.hue[i], drag: 2.2, gravity: p.gravity[i], size: p.size[i] * 0.8, flags: flags | FLAG_TRAIL,
    });
  }
  p.remove(i);
}

/**
 * Runs `step` as many fixed steps as fit in `elapsed` seconds, carrying the remainder to the next frame.
 * Caps the catch-up so a tab that was in the background doesn't simulate minutes at once.
 */
export class FixedStepper {
  private acc = 0;
  constructor(private readonly step: (dt: number) => void, private readonly maxCatchUp = 0.25) {}

  advance(elapsed: number): void {
    this.acc += Math.min(Math.max(elapsed, 0), this.maxCatchUp);
    while (this.acc >= STEP) { this.step(STEP); this.acc -= STEP; }
  }
}
