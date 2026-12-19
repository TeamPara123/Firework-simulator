import { ParticlePool } from './particles';
import { STEP, stepParticles } from './physics';
import {
  type ColorId, type EffectId, type SizeId, SIZES, STAR, burstHue, burstStars, flightTime, soundDelay,
} from './shells';
import { rnd, type Rng } from '../util/random';

export interface ShellOptions { effect: EffectId; color: ColorId; size: SizeId }

/** What the engine tells the sound side; times are seconds from now. */
export interface FireworkSounds {
  launch(effect: EffectId, flight: number): void;
  burst(effect: EffectId, delay: number, weight: number): void;
}

export interface Shell extends ShellOptions {
  /** Launch x, and burst point, in world units. */
  sx: number; tx: number; ty: number;
  /** Seconds since launch, and total flight time. */
  t: number; flight: number;
  /** Current head position. */
  x: number; y: number;
  rocketClock: number;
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
   * Launches a shell that bursts at (tx, ty). `centre` is the middle of the sky; shells start halfway
   * between the centre and the target, like v1, unless `from` gives the launch x.
   */
  launch(tx: number, ty: number, o: ShellOptions, centre: number, from?: number): Shell {
    const r = this.rng;
    const sx = from ?? centre + (tx - centre) * 0.5 + rnd(-0.04, 0.04, r);
    const flight = flightTime(ty);
    const s: Shell = { ...o, sx, tx, ty, t: 0, flight, x: sx, y: 1, rocketClock: 0 };
    this.shells.push(s);
    this.sounds.launch(o.effect, flight);
    return s;
  }

  /** One fixed simulation step. */
  step(dt: number = STEP): void {
    for (let i = this.shells.length - 1; i >= 0; i--) {
      const s = this.shells[i];
      s.t += dt;
      const p = Math.min(s.t / s.flight, 1), e = 1 - Math.pow(1 - p, 2.2);
      s.x = s.sx + (s.tx - s.sx) * p;
      s.y = 1 + (s.ty - 1) * e;
      if (p >= 1) { this.burst(s); this.shells.splice(i, 1); continue; }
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
    const hue = burstHue(s.effect, s.color, this.rng);
    for (const st of burstStars(s.effect, s.size, this.rng)) {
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

  clear(): void { this.shells.length = 0; this.particles.clear(); this.flash = 0; }
}
