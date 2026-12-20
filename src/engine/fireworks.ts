import { ParticlePool } from './particles';
import { STEP, stepParticles } from './physics';
import {
  type ColorId, type EffectId, type SizeId, SIZES, STAR, burstHue, burstStars, flightTime, soundDelay,
} from './shells';
import { rnd, seeded, type Rng } from '../util/random';

export interface ShellOptions { effect: EffectId; color: ColorId; size: SizeId }

/** What the engine tells the sound side; times are seconds from now. */
export interface FireworkSounds {
  launch(effect: EffectId, flight: number): void;
  burst(effect: EffectId, delay: number, weight: number): void;
}

export interface LaunchExtra {
  /** Launch x in world units; by default halfway between the centre and the target, like v1. */
  from?: number;
  /** Seconds of the flight already passed (a shot launched late, or shown mid-flight after a seek). */
  late?: number;
  /** Fixed randomness for this shell, so a programmed show looks the same every time. */
  seed?: number;
}

export interface Shell extends ShellOptions {
  /** Launch x, and burst point, in world units. */
  sx: number; tx: number; ty: number;
  /** Seconds since launch, and total flight time. */
  t: number; flight: number;
  /** Current head position. */
  x: number; y: number;
  rocketClock: number;
  rng: Rng;
}

/** Rocket exhaust: one spark per frame at 60 fps in v1. */
const EXHAUST_EVERY = 1 / 60;
const EXHAUST_LIFE = 22 / 60;

/**
 * Shells in flight and the particles they leave. Owns no timing of its own:
 * the caller advances it with fixed steps ({@link STEP}).
 */
export class Fireworks {
  readonly particles = new ParticlePool();
  readonly shells: Shell[] = [];
  /** Sky flash after a burst, 0..1, and its hue. */
  flash = 0;
  flashHue = 0;

  constructor(private readonly sounds: FireworkSounds, private readonly rng: Rng = Math.random) {}

  /**
   * Launches a shell that bursts at (tx, ty); `centre` is the middle of the sky in world units.
   */
  launch(tx: number, ty: number, o: ShellOptions, centre: number, extra: LaunchExtra = {}): Shell {
    const r = extra.seed === undefined ? this.rng : seeded(extra.seed);
    const sx = extra.from ?? centre + (tx - centre) * 0.5 + rnd(-0.04, 0.04, r);
    const flight = flightTime(ty), late = Math.max(0, extra.late ?? 0);
    const s: Shell = { ...o, sx, tx, ty, t: 0, flight, x: sx, y: 1, rocketClock: 0, rng: r };
    this.shells.push(s);
    // A shell that is already well on its way makes no launch sound; the rest of its flight still happens.
    if (late < 0.15) this.sounds.launch(o.effect, flight);
    if (late > 0) this.advanceShell(s, Math.min(late, flight));
    return s;
  }

  /** Moves a shell forward without leaving exhaust (used for late launches). */
  private advanceShell(s: Shell, dt: number): void {
    s.t += dt;
    const p = Math.min(s.t / s.flight, 1), e = 1 - Math.pow(1 - p, 2.2);
    s.x = s.sx + (s.tx - s.sx) * p;
    s.y = 1 + (s.ty - 1) * e;
  }

  /** Removes everything from the sky (after a jump in a show). */
  clear(): void { this.shells.length = 0; this.particles.clear(); this.flash = 0; }

  /**
   * Keeps everything at the same place on screen when the sky changes width in world units (the window was
   * resized): y is measured in sky heights and stays, x is stretched by `k` (new width / old width).
   */
  scaleX(k: number): void {
    if (!Number.isFinite(k) || Math.abs(k - 1) < 1e-6) return;
    for (const s of this.shells) { s.sx *= k; s.tx *= k; s.x *= k; }
    this.particles.scaleX(k);
  }

  /** One fixed simulation step. */
  step(dt: number = STEP): void {
    for (let i = this.shells.length - 1; i >= 0; i--) {
      const s = this.shells[i];
      this.advanceShell(s, dt);
      if (s.t >= s.flight) { this.burst(s); this.shells.splice(i, 1); continue; }
      s.rocketClock += dt;
      while (s.rocketClock >= EXHAUST_EVERY) {
        s.rocketClock -= EXHAUST_EVERY;
        this.particles.add({
          x: s.x, y: s.y, vx: rnd(-0.025, 0.025, this.rng), vy: rnd(0.033, 0.1, this.rng),
          life: EXHAUST_LIFE, hue: 38, drag: STAR.drag, gravity: 0.1, size: 1.2 / 720,
        });
      }
    }
    stepParticles(this.particles, dt);
    this.flash *= Math.exp(-7.7 * dt); // v1: ×0.88 per frame
  }

  private burst(s: Shell): void {
    const hue = burstHue(s.effect, s.color, s.rng);
    for (const st of burstStars(s.effect, s.size, s.rng)) {
      this.particles.add({
        x: s.tx, y: s.ty, vx: st.vx, vy: st.vy, life: st.life, hue,
        drag: st.drag ?? STAR.drag, gravity: st.gravity ?? STAR.gravity, size: st.size ?? STAR.size, flags: st.flags,
      });
    }
    const weight = SIZES[s.size].weight;
    this.sounds.burst(s.effect, soundDelay(s.ty), weight);
    this.flash = 0.1 + 0.15 * weight;
    this.flashHue = hue;
  }
}
