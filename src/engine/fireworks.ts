import { FLAG_FLICKER, FLAG_STAR, FLAG_TRAIL, ParticlePool } from './particles';
import { STEP, stepParticles } from './physics';
import {
  type ColorId, type EffectId, type EffectKind, type SizeId, EFFECTS, SIZES, STAR, burstHue, burstStars, kindOf,
  launchSpeedFor, leadTime, shapeOf, soundDelay,
} from './shells';
import { rnd, seeded, type Rng } from '../util/random';

export interface ShellOptions { effect: EffectId; color: ColorId; size: SizeId }

/** What the engine tells the sound side; times are seconds from now. */
export interface FireworkSounds {
  /** `x`: where it is launched, in world units. */
  launch(effect: EffectId, flight: number, x: number): void;
  /** `duration` (s) for effects that last (a fountain's spray); `at`: where it goes off, in world units. */
  burst(effect: EffectId, delay: number, weight: number, duration: number | undefined, at: { x: number; y: number }): void;
}

export interface LaunchExtra {
  /** Launch x in world units; by default halfway between the centre and the target, like v1. */
  from?: number;
  /** Seconds of the flight already passed (a shot launched late, or shown mid-flight after a seek). */
  late?: number;
  /** Fixed randomness for this shell, so a programmed show looks the same every time. */
  seed?: number;
  /** Seconds a fountain sprays (one shot of a fountain block sprays for the block's interval). */
  duration?: number;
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
  kind: EffectKind;
  /** Colour of a Roman candle ball (resolved at launch); unused for shells, whose colour shows at the burst. */
  hue: number;
}

/** What a burst needs: a shell at its end, or a second break. */
type BurstSource = Pick<Shell, 'tx' | 'ty' | 'effect' | 'size' | 'color' | 'rng'>;

/** Something that happens later: a second break, or a fountain spraying. */
type Pending =
  | { type: 'break'; left: number; x: number; y: number; src: BurstSource; hue: number }
  | { type: 'spray'; left: number; x: number; tilt: number; speed: number; hue: number; weight: number; rng: Rng;
      acc: number; light: Light | null; puffClock: number };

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
  readonly shells: Shell[] = [];
  /** Sky flash after a burst, 0..1, and its hue. */
  flash = 0;
  flashHue = 0;
  readonly lights: Light[] = [];
  readonly smoke: Puff[] = [];
  readonly pending: Pending[] = [];
  readonly particles: ParticlePool;

  constructor(private readonly sounds: FireworkSounds, private readonly rng: Rng = Math.random, capacity?: number) {
    this.particles = new ParticlePool(capacity);
  }

  /**
   * Launches a shell that bursts at (tx, ty); `centre` is the middle of the sky in world units.
   */
  launch(tx: number, ty: number, o: ShellOptions, centre: number, extra: LaunchExtra = {}): Shell {
    const r = extra.seed === undefined ? this.rng : seeded(extra.seed);
    const kind = kindOf(o.effect), late = Math.max(0, extra.late ?? 0);
    const sx = extra.from ?? (kind === 'shell' ? centre + (tx - centre) * 0.5 + rnd(-0.04, 0.04, r) : tx);
    const flight = leadTime(o.effect, ty);
    const hue = kind === 'shell' ? 0 : burstHue(o.effect, o.color, r);
    const s: Shell = { ...o, sx, tx, ty, t: 0, flight, x: sx, y: 1, rocketClock: 0, rng: r, kind, hue };
    if (kind === 'mine' || kind === 'fountain') { this.ground(s, late, extra.duration); return s; }
    this.shells.push(s);
    // A shell that is already well on its way makes no launch sound; the rest of its flight still happens.
    if (late < 0.15) {
      this.sounds.launch(o.effect, flight, sx);
      const ball = kind === 'ball';
      this.addLight({ x: sx, y: 1, hue: ball ? hue : 35, spike: ball ? 0.2 : 0.35, glow: 0, r: 0.25 });   // flash at the tube
      this.addPuff(sx, 0.985, ball ? 0.008 : 0.012, ball ? 0.25 : 0.35);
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
    this.lights.length = 0; this.smoke.length = 0; this.pending.length = 0;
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
    for (const p of this.pending) { p.x *= k; if (p.type === 'break') p.src = { ...p.src, tx: p.src.tx * k }; }   // a fountain's light is in `lights`
  }

  /** One fixed simulation step. */
  step(dt: number = STEP): void {
    for (let i = this.shells.length - 1; i >= 0; i--) {
      const s = this.shells[i];
      this.advanceShell(s, dt);
      if (s.t >= s.flight) {
        if (s.kind === 'ball') this.burnOut(s); else this.burst(s);
        this.shells.splice(i, 1); continue;
      }
      s.rocketClock += dt;
      const ball = s.kind === 'ball';
      while (s.rocketClock >= EXHAUST_EVERY) {
        s.rocketClock -= EXHAUST_EVERY;
        this.particles.add({
          x: s.x, y: s.y, vx: rnd(-0.025, 0.025, this.rng), vy: rnd(0.033, 0.1, this.rng),
          life: ball ? 0.45 : EXHAUST_LIFE, hue: ball ? s.hue : 38, drag: STAR.drag, gravity: 0.1, size: (ball ? 1.6 : 1.2) / 720,
        });
      }
    }
    for (let i = this.pending.length - 1; i >= 0; i--) {
      const p = this.pending[i];
      if (p.type === 'break') {
        p.left -= dt;
        if (p.left <= 0) { this.pending.splice(i, 1); this.burst(p.src, p.hue); }
      } else if (this.spray(p, dt)) this.pending.splice(i, 1);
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

  /** Effects on the ground: a mine throws all its stars up at once, a fountain starts spraying. */
  private ground(s: Shell, late: number, duration?: number): void {
    const weight = SIZES[s.size].weight, h = Math.max(0.05, 1 - s.ty), r = s.rng;
    const tilt = Math.atan2(s.tx - s.sx, h);
    if (s.kind === 'fountain') {
      const shape = shapeOf(s.effect), total = duration ?? (shape.count * shape.intervalMs) / 1000;
      if (late >= total) return;
      this.pending.push({
        type: 'spray', left: total - late, x: s.sx, tilt, speed: launchSpeedFor(h, STAR.drag, STAR.gravity),
        hue: s.hue, weight, rng: r, acc: 0, light: null, puffClock: 0,
      });
      this.sounds.burst(s.effect, soundDelay(1), weight, total - late, { x: s.sx, y: 1 });
      return;
    }
    if (late > 0.3) return;   // a mine is over in a moment: after a jump there is nothing left to show
    const n = Math.round(SIZES[s.size].stars * 0.6);
    for (let i = 0; i < n; i++) {
      const a = tilt + rnd(-0.38, 0.38, r), v = launchSpeedFor(h * rnd(0.65, 1.05, r), STAR.drag, STAR.gravity);
      const climb = Math.log(1 + (STAR.drag * v) / STAR.gravity) / STAR.drag;
      this.particles.add({
        x: s.sx, y: 0.995, vx: Math.sin(a) * v, vy: -Math.cos(a) * v, life: climb + rnd(0.5, 0.9, r), hue: s.hue,
        drag: STAR.drag, gravity: STAR.gravity, size: 1.8 / 720, flags: FLAG_STAR | FLAG_TRAIL,
      });
    }
    this.sounds.burst(s.effect, soundDelay(1), weight, undefined, { x: s.sx, y: 1 });
    this.addLight({ x: s.sx, y: 0.97, hue: s.hue, spike: 0.8, glow: 0.3, r: 0.35 });
    this.addPuff(s.sx, 0.98, 0.02 + 0.015 * weight, 0.5);
  }

  /** One step of a fountain; true when it has finished. */
  private spray(p: Extract<Pending, { type: 'spray' }>, dt: number): boolean {
    const r = p.rng;
    p.left -= dt;
    p.acc += (160 + 140 * p.weight) * dt;
    for (; p.acc >= 1; p.acc--) {
      const a = p.tilt + rnd(-0.16, 0.16, r), v = p.speed * rnd(0.7, 1, r);
      this.particles.add({
        x: p.x + rnd(-0.004, 0.004, r), y: 0.995, vx: Math.sin(a) * v, vy: -Math.cos(a) * v, life: rnd(0.9, 1.5, r), hue: p.hue,
        drag: STAR.drag, gravity: STAR.gravity, size: 1.3 / 720, flags: FLAG_STAR | (r() < 0.15 ? FLAG_FLICKER : 0),
      });
    }
    // One steady light per fountain, kept topped up (stacking new ones would crowd out the bursts' lights).
    if (!p.light || !this.lights.includes(p.light)) { p.light = { x: p.x, y: 0.97, hue: p.hue, spike: 0, glow: 0, r: 0.3 }; this.addLight(p.light); }
    p.light.glow = 0.16 + 0.04 * Math.sin(p.left * 37); p.light.spike = 0;
    if ((p.puffClock -= dt) <= 0) { p.puffClock = 0.6; this.addPuff(p.x, 0.975, 0.016, 0.3); }
    return p.left <= 0;
  }

  /** A Roman candle ball at the top of its climb: it just burns out in a few sparks. */
  private burnOut(s: Shell): void {
    for (let i = 0; i < 8; i++) {
      this.particles.add({
        x: s.x, y: s.y, vx: rnd(-0.06, 0.06, s.rng), vy: rnd(-0.06, 0.03, s.rng), life: rnd(0.25, 0.45, s.rng), hue: s.hue,
        drag: STAR.drag, gravity: STAR.gravity, size: 1 / 720, flags: FLAG_STAR,
      });
    }
    this.sounds.burst(s.effect, soundDelay(s.ty), SIZES[s.size].weight, undefined, { x: s.x, y: s.y });
    this.addLight({ x: s.x, y: s.y, hue: s.hue, spike: 0.25, glow: 0.1, r: 0.2 });
  }

  private burst(s: BurstSource, hueOverride?: number): void {
    const def = EFFECTS[s.effect], f = def.light ?? 1;
    const hue = hueOverride ?? burstHue(s.effect, s.color, s.rng);
    for (const st of burstStars(s.effect, s.size, s.rng)) {
      this.particles.add({
        x: s.tx, y: s.ty, vx: st.vx, vy: st.vy, life: st.life, hue,
        drag: st.drag ?? STAR.drag, gravity: st.gravity ?? STAR.gravity, size: st.size ?? STAR.size, flags: (st.flags ?? 0) | FLAG_STAR,
      });
    }
    const weight = SIZES[s.size].weight;
    if (hueOverride === undefined) this.sounds.burst(s.effect, soundDelay(s.ty), weight, undefined, { x: s.tx, y: s.ty });   // a second break is in the first one's sound
    this.flash = 0.1 + 0.15 * weight;
    this.flashHue = hue;
    this.addLight({
      x: s.tx, y: s.ty, hue: f > 1 ? -1 : hue, spike: (0.6 + 0.4 * weight) * f, glow: (0.35 + 0.35 * weight) * Math.min(f, 1.2),
      r: (0.3 + 0.25 * weight) * (f > 1 ? 1.5 : 1),
    });
    if (def.then) {
      const next = def.then, h2 = hue < 0 ? 0 : (hue + next.hueShift) % 360;
      this.pending.push({ type: 'break', left: next.delay, x: s.tx, y: s.ty, src: { ...s, effect: next.effect }, hue: h2 });
    }
    // Smoke after the stars, from the engine's own randomness: a seeded show keeps its shapes.
    const puffs = 3 + Math.round(3 * weight), spread = 0.05 + 0.06 * weight;
    for (let k = 0; k < puffs; k++) {
      const a = this.rng() * Math.PI * 2, d = spread * Math.sqrt(this.rng());
      this.addPuff(s.tx + Math.cos(a) * d, s.ty + Math.sin(a) * d, 0.035 + 0.03 * weight, 0.5 + 0.3 * this.rng());
    }
  }
}
