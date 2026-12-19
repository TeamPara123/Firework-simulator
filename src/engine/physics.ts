import { FLAG_TRAIL, ParticlePool } from './particles';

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
    if (p.flags[i] & FLAG_TRAIL) {
      p.trailClock[i] += dt;
      if (p.trailClock[i] >= TRAIL_EVERY) {
        p.trailClock[i] -= TRAIL_EVERY;
        if (!shed) p.add({ x: p.x[i], y: p.y[i], vx: 0, vy: 0, life: TRAIL_LIFE, hue: p.hue[i], drag: 0, gravity: 0.05, size: TRAIL_SIZE });
      }
    }
  }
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
