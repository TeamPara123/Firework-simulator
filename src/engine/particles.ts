/**
 * A fixed pool of particles (stars, trails, sparks) in typed arrays.
 * Dead particles are swapped with the last live one, so nothing is ever spliced or allocated per frame.
 */
export const FLAG_TRAIL = 1;   // leaves a short fading trail behind
export const FLAG_FLICKER = 2; // flickers (crackle)
export const FLAG_STAR = 4;    // a star of a burst (not a trail or exhaust spark): changes colour as it burns
export const FLAG_STROBE = 8;  // blinks
export const FLAG_CHANGE = 16; // switches to another colour halfway (see CHANGE_SHIFT)
export const FLAG_SPLIT = 32;  // splits into four (crossette) after SPLIT_AGE seconds

/** Hue turn of a colour-changing star; white turns red. */
export const CHANGE_SHIFT = 150;
export const SPLIT_AGE = 0.5;
export const changedHue = (hue: number): number => (hue === WHITE ? 0 : (hue + CHANGE_SHIFT) % 360);

/** Hue for white light; other hues are 0..359. */
export const WHITE = -1;

export interface StarSpec {
  x: number; y: number; vx: number; vy: number;
  /** Seconds. */
  life: number;
  hue: number;
  /** Linear air resistance per second: v *= exp(-drag * dt). */
  drag: number;
  /** Gravity, world units per second². */
  gravity: number;
  /** Size in world units. */
  size: number;
  flags?: number;
}

export class ParticlePool {
  readonly capacity: number;
  count = 0;
  readonly x: Float32Array; readonly y: Float32Array;
  readonly vx: Float32Array; readonly vy: Float32Array;
  readonly life: Float32Array; readonly maxLife: Float32Array;
  readonly drag: Float32Array; readonly gravity: Float32Array;
  readonly size: Float32Array; readonly hue: Float32Array;
  /** Time since this particle last dropped a trail particle. */
  readonly trailClock: Float32Array;
  readonly flags: Uint8Array;

  constructor(capacity = 30000) {
    this.capacity = capacity;
    const f = () => new Float32Array(capacity);
    this.x = f(); this.y = f(); this.vx = f(); this.vy = f(); this.life = f(); this.maxLife = f();
    this.drag = f(); this.gravity = f(); this.size = f(); this.hue = f(); this.trailClock = f();
    this.flags = new Uint8Array(capacity);
  }

  /** Share of the pool in use, 0..1; the engine sheds decoration (trails) when this gets high. */
  get load(): number { return this.count / this.capacity; }

  /** Adds a particle; returns false when the pool is full. */
  add(s: StarSpec): boolean {
    if (this.count >= this.capacity) return false;
    const i = this.count++;
    this.x[i] = s.x; this.y[i] = s.y; this.vx[i] = s.vx; this.vy[i] = s.vy;
    this.life[i] = s.life; this.maxLife[i] = s.life;
    this.drag[i] = s.drag; this.gravity[i] = s.gravity; this.size[i] = s.size; this.hue[i] = s.hue;
    this.trailClock[i] = 0; this.flags[i] = s.flags ?? 0;
    return true;
  }

  /** Removes particle i by moving the last particle into its slot. */
  remove(i: number): void {
    const j = --this.count;
    if (i === j) return;
    this.x[i] = this.x[j]; this.y[i] = this.y[j]; this.vx[i] = this.vx[j]; this.vy[i] = this.vy[j];
    this.life[i] = this.life[j]; this.maxLife[i] = this.maxLife[j];
    this.drag[i] = this.drag[j]; this.gravity[i] = this.gravity[j]; this.size[i] = this.size[j];
    this.hue[i] = this.hue[j]; this.trailClock[i] = this.trailClock[j]; this.flags[i] = this.flags[j];
  }

  clear(): void { this.count = 0; }

  /** Stretches positions and speeds sideways (the sky got wider or narrower in world units). */
  scaleX(k: number): void {
    for (let i = 0; i < this.count; i++) { this.x[i] *= k; this.vx[i] *= k; }
  }
}
