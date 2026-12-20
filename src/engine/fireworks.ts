import { FLAG_STAR, ParticlePool } from './particles';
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

/** Light thrown by a burst or a launch: lights up smoke, sky, water and silhouettes nearby. */
export interface Light {
  x: number; y: number; hue: number;
  /** Short flash and longer glow of the burning stars, 0..1 each. */
  spike: number; glow: number;
  /** Reach in world units. */
  r: number;
}

/** A slow cloud of smoke left by a burst or a mortar. */
export interface Puff {
  x: number; y: number; vx: number; vy: number;
  /** Radius in world units, and how fast it grows (units/s). */
  r: number; grow: number;
  /** Seconds since it appeared, and how long it lasts. */
  age: number; life: number;
  /** Peak opacity 0..1. */
  density: number;
}

/** Smoke drifts with the breeze at a steady pace (WIND is an acceleration for the stars). */
export const SMOKE_DRIFT = 0.012;
const MAX_PUFFS = 140, MAX_LIGHTS = 24;
/** A light's strength (flash plus glow). */
export const lightStrength = (l: Light): number => l.spike + l.glow;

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
  readonly lights: Light[] = [];
  readonly smoke: Puff[] = [];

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
    if (late < 0.15) {
      this.sounds.launch(o.effect, flight);
      this.addLight({ x: sx, y: 1, hue: 35, spike: 0.35, glow: 0, r: 0.25 });   // mortar flash on the ground
      this.addPuff(sx, 0.985, 0.012, 0.35);
    }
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
  clear(): void {
    this.shells.length = 0; this.particles.clear(); this.flash = 0;
    this.lights.length = 0; this.smoke.length = 0;
  }

  /**
   * Keeps everything at the same place on screen when the sky changes width in world units (the window was
   * resized): y is measured in sky heights and stays, x is stretched by `k` (new width / old width).
   */
  scaleX(k: number): void {
    if (!Number.isFinite(k) || Math.abs(k - 1) < 1e-6) return;
    for (const s of this.shells) { s.sx *= k; s.tx *= k; s.x *= k; }
    this.particles.scaleX(k);
    for (const l of this.lights) { l.x *= k; }
    for (const p of this.smoke) { p.x *= k; p.vx *= k; }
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
    const spike = Math.exp(-9 * dt), glow = Math.exp(-1.6 * dt);
    for (let i = this.lights.length - 1; i >= 0; i--) {
      const l = this.lights[i];
      l.spike *= spike; l.glow *= glow;
      if (lightStrength(l) < 0.01) this.lights.splice(i, 1);
    }
    for (let i = this.smoke.length - 1; i >= 0; i--) {
      const p = this.smoke[i];
      p.age += dt;
      if (p.age >= p.life) { this.smoke.splice(i, 1); continue; }
      p.x += (p.vx + SMOKE_DRIFT) * dt; p.y += p.vy * dt;
      p.vx *= Math.exp(-0.8 * dt); p.vy = p.vy * Math.exp(-0.8 * dt) - 0.004 * dt;   // slows, then rises a little
      p.r += p.grow * dt;
    }
  }

  private addLight(l: Light): void {
    this.lights.push(l);
    if (this.lights.length > MAX_LIGHTS) this.lights.shift();
  }

  private addPuff(x: number, y: number, r: number, density: number): void {
    const rng = this.rng;
    this.smoke.push({
      x, y, vx: rnd(-0.01, 0.01, rng), vy: rnd(-0.008, 0.004, rng),
      r: r * rnd(0.7, 1.2, rng), grow: r * rnd(0.12, 0.25, rng), age: 0, life: rnd(7, 11, rng), density,
    });
    if (this.smoke.length > MAX_PUFFS) this.smoke.shift();
  }

  private burst(s: Shell): void {
    const hue = burstHue(s.effect, s.color, s.rng);
    for (const st of burstStars(s.effect, s.size, s.rng)) {
      this.particles.add({
        x: s.tx, y: s.ty, vx: st.vx, vy: st.vy, life: st.life, hue,
        drag: st.drag ?? STAR.drag, gravity: st.gravity ?? STAR.gravity, size: st.size ?? STAR.size, flags: (st.flags ?? 0) | FLAG_STAR,
      });
    }
    const weight = SIZES[s.size].weight;
    this.sounds.burst(s.effect, soundDelay(s.ty), weight);
    this.flash = 0.1 + 0.15 * weight;
    this.flashHue = hue;
    this.addLight({ x: s.tx, y: s.ty, hue, spike: 0.6 + 0.4 * weight, glow: 0.35 + 0.35 * weight, r: 0.3 + 0.25 * weight });
    // Smoke after the stars, from the engine's own randomness: a seeded show keeps its shapes.
    const puffs = 3 + Math.round(3 * weight), spread = 0.05 + 0.06 * weight;
    for (let k = 0; k < puffs; k++) {
      const a = this.rng() * Math.PI * 2, d = spread * Math.sqrt(this.rng());
      this.addPuff(s.tx + Math.cos(a) * d, s.ty + Math.sin(a) * d, 0.035 + 0.03 * weight, 0.5 + 0.3 * this.rng());
    }
  }
}
