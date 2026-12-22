import { FLAG_CHANGE, FLAG_FLICKER, FLAG_SPLIT, FLAG_STROBE, FLAG_TRAIL, WHITE } from './particles';
import { rnd, type Rng } from '../util/random';

/**
 * Firework effects as data: how many stars a burst has and how each star leaves the burst.
 * Numbers come from v1, converted from pixels-per-frame (60 fps, 720 px sky) to world units per second.
 */
export const EFFECT_IDS = [
  'peony', 'chrys', 'willow', 'ring', 'heart', 'star', 'crackle', 'scream',
  'dahlia', 'palm', 'kamuro', 'crossette', 'strobe', 'change', 'double', 'salute',
  'candle', 'fancake', 'mine', 'fountain',
] as const;
export type EffectId = (typeof EFFECT_IDS)[number];

export const COLOR_IDS = ['auto', 'red', 'orange', 'gold', 'green', 'cyan', 'blue', 'purple', 'pink', 'white'] as const;
export type ColorId = (typeof COLOR_IDS)[number];
/** Hue per colour; `auto` picks one per burst, white is {@link WHITE}. */
export const COLOR_HUES: Record<ColorId, number | null> = {
  auto: null, red: 0, orange: 25, gold: 45, green: 130, cyan: 180, blue: 220, purple: 275, pink: 320, white: WHITE,
};

export const SIZE_IDS = ['S', 'M', 'L', 'XL'] as const;
export type SizeId = (typeof SIZE_IDS)[number];
/** Stars per burst and their launch speed (world units/s). `weight` (0..1) scales sound and flash. */
export const SIZES: Record<SizeId, { stars: number; speed: number; weight: number }> = {
  S: { stars: 55, speed: 3.2 / 12, weight: 0 },
  M: { stars: 95, speed: 4.3 / 12, weight: 1 / 3 },
  L: { stars: 150, speed: 5.4 / 12, weight: 2 / 3 },
  XL: { stars: 220, speed: 6.6 / 12, weight: 1 },
};

/** Default star behaviour (v1: drag 0.972/frame, gravity 0.05 px/frame², 1.6 px). */
export const STAR = { drag: 1.704, gravity: 0.25, size: 1.6 / 720 };

export interface StarShape {
  vx: number; vy: number;
  /** Seconds. */
  life: number;
  drag?: number; gravity?: number; size?: number; flags?: number;
}

export interface BurstContext {
  /** Index of this star and the number of stars in the burst. */
  i: number; n: number;
  /** Even angle i/n·2π, for shapes; random angle, for round bursts. */
  even: number; random: number;
  /** Launch speed for this size. */
  speed: number;
  /** One tilt per burst (rings look like a circle seen at an angle). */
  tilt: number;
  rng: Rng;
}

/**
 * How an effect goes off: `shell` flies up and bursts; `ball` is a burning star shot up that just burns out
 * (Roman candle, comets); `mine` throws its stars up from the ground at once; `fountain` sprays from the ground.
 */
export type EffectKind = 'shell' | 'ball' | 'mine' | 'fountain';

/** A series of shots: how a new block (or a click in free play) of this effect starts out. */
export interface Shape { count: number; intervalMs: number; fan: number }

export interface EffectDef {
  /** Default `shell`. */
  kind?: EffectKind;
  /** Default series for ground effects; aerial ones start as one shot. */
  shape?: Shape;
  /** How much light the burst throws (salutes flash white), default 1. */
  light?: number;
  /** A second break: after `delay` seconds the same spot bursts again as `effect`, with the hue turned by `hueShift`. */
  then?: { effect: EffectId; delay: number; hueShift: number };
  /** Number of stars for a size's default count. */
  stars(base: number): number;
  star(c: BurstContext): StarShape;
  /** Hue when the colour is `auto`: fixed (willow is gold) or random. */
  autoHue?: number;
}

const round = (c: BurstContext, lo: number, hi: number) => {
  const v = c.speed * rnd(lo, hi, c.rng);
  return { vx: Math.cos(c.random) * v, vy: Math.sin(c.random) * v };
};
const sec = (frames: number) => frames / 60;
/** Ground effects make their particles in the engine, not as a burst. */
const none = (): StarShape => ({ vx: 0, vy: 0, life: 0 });

export const EFFECTS: Record<EffectId, EffectDef> = {
  peony: { stars: n => n, star: c => ({ ...round(c, 0.85, 1), life: sec(rnd(60, 85, c.rng)) }) },
  chrys: { stars: n => n, star: c => ({ ...round(c, 0.8, 1), life: sec(rnd(80, 110, c.rng)), flags: FLAG_TRAIL }) },
  willow: {
    autoHue: 45,
    stars: n => n,
    star: c => ({ ...round(c, 0.5, 0.85), life: sec(rnd(120, 160, c.rng)), flags: FLAG_TRAIL, drag: 1.09, gravity: 0.35 }),
  },
  ring: {
    stars: n => n,
    star: c => ({ vx: Math.cos(c.even) * c.speed, vy: Math.sin(c.even) * c.speed * c.tilt, life: sec(rnd(60, 85, c.rng)) }),
  },
  heart: {
    stars: n => n,
    star: c => {
      const a = c.even;
      return {
        vx: (Math.sin(a) ** 3) * c.speed,
        vy: -(13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a)) / 16 * c.speed,
        life: sec(rnd(60, 85, c.rng)),
      };
    },
  },
  star: {
    stars: n => n,
    star: c => {
      const k = 0.35 + 0.65 * Math.pow(Math.abs(Math.cos(2.5 * (c.even + Math.PI / 2))), 3);
      return { vx: Math.cos(c.even) * k * c.speed, vy: Math.sin(c.even) * k * c.speed, life: sec(rnd(60, 85, c.rng)) };
    },
  },
  crackle: { stars: n => n, star: c => ({ ...round(c, 0.7, 1), life: sec(rnd(70, 100, c.rng)), flags: FLAG_FLICKER }) },
  dahlia: {   // few, big, slow stars with a trail: separate petals
    stars: n => Math.round(n * 0.4) + 8,
    star: c => ({ ...round(c, 0.9, 1), life: rnd(1.6, 2.1, c.rng), flags: FLAG_TRAIL, size: 3 / 720, drag: 1.5 }),
  },
  palm: {   // a handful of thick gold comets that droop like palm fronds
    autoHue: 45,
    stars: n => Math.round(n / 14) + 5,
    star: c => ({ vx: Math.cos(c.even) * c.speed * rnd(0.85, 1, c.rng), vy: Math.sin(c.even) * c.speed * rnd(0.85, 1, c.rng), life: rnd(2.2, 2.7, c.rng), flags: FLAG_TRAIL, size: 3.4 / 720, drag: 1.25, gravity: 0.45 }),
  },
  kamuro: {   // dense glittering gold that hangs a long time
    autoHue: 45,
    stars: n => Math.round(n * 0.8),
    star: c => ({ ...round(c, 0.8, 1.05), life: rnd(3, 3.8, c.rng), flags: FLAG_TRAIL | FLAG_FLICKER, drag: 1.8, gravity: 0.15 }),
  },
  crossette: {   // stars that each split into a cross
    stars: n => Math.round(n * 0.22) + 6,
    star: c => ({ ...round(c, 0.85, 1), life: rnd(1.2, 1.4, c.rng), flags: FLAG_SPLIT, size: 2.2 / 720 }),
  },
  strobe: {   // blinking white stars
    autoHue: WHITE,
    stars: n => Math.round(n * 0.6),
    star: c => ({ ...round(c, 0.75, 1), life: rnd(1.8, 2.4, c.rng), flags: FLAG_STROBE, drag: 2 }),
  },
  change: {   // stars switch colour halfway
    stars: n => n,
    star: c => ({ ...round(c, 0.85, 1), life: rnd(1.6, 2, c.rng), flags: FLAG_CHANGE }),
  },
  double: {   // bursts, then bursts again in another colour
    stars: n => Math.round(n * 0.6),
    star: c => ({ ...round(c, 0.5, 0.65), life: sec(rnd(50, 70, c.rng)) }),
    then: { effect: 'peony', delay: 0.55, hueShift: 140 },
  },
  salute: {   // a blinding white flash and a hard bang
    autoHue: WHITE, light: 2.6,
    stars: n => Math.round(n * 0.35) + 10,
    star: c => ({ ...round(c, 0.5, 1.2), life: rnd(0.25, 0.5, c.rng), flags: FLAG_FLICKER, size: 1.2 / 720 }),
  },
  candle: { kind: 'ball', shape: { count: 6, intervalMs: 450, fan: 0 }, stars: () => 0, star: none },
  fancake: { kind: 'ball', shape: { count: 9, intervalMs: 110, fan: 70 }, stars: () => 0, star: none },
  mine: { kind: 'mine', stars: () => 0, star: none },
  fountain: { kind: 'fountain', autoHue: 45, shape: { count: 20, intervalMs: 200, fan: 0 }, stars: () => 0, star: none },
  scream: {
    stars: n => Math.round(n / 6) + 6,
    star: c => ({ ...round(c, 0.6, 1.1), life: sec(rnd(70, 100, c.rng)), flags: FLAG_TRAIL, gravity: 0.1, size: 2.2 / 720 }),
  },
};

export const kindOf = (effect: EffectId): EffectKind => EFFECTS[effect].kind ?? 'shell';
/** Effects that go off on the ground (or are shot from it), as opposed to shells that burst in the sky. */
export const isGround = (effect: EffectId): boolean => kindOf(effect) !== 'shell';
export const AIR_EFFECTS = EFFECT_IDS.filter(e => !isGround(e));
export const GROUND_EFFECTS = EFFECT_IDS.filter(isGround);
export const SINGLE: Shape = { count: 1, intervalMs: 150, fan: 0 };
/** The series a new block of this effect starts as. */
export const shapeOf = (effect: EffectId): Shape => EFFECTS[effect].shape ?? SINGLE;
/**
 * The series to keep when the effect changes: a ground effect brings its own (a candle is a row of balls),
 * going back from the ground to the sky starts as one shot again, otherwise the chosen series stays.
 */
export function shapeAfterSwitch(from: EffectId, to: EffectId, current: Shape): Shape {
  if (EFFECTS[to].shape) return { ...EFFECTS[to].shape! };
  if (isGround(from)) return { ...SINGLE };
  return { count: current.count, intervalMs: current.intervalMs, fan: current.fan };
}

/** Resolves a colour to a hue for one burst. */
export function burstHue(effect: EffectId, color: ColorId, rng: Rng): number {
  const h = COLOR_HUES[color];
  if (h !== null) return h;
  return EFFECTS[effect].autoHue ?? Math.floor(rng() * 360);
}

/** All stars of one burst, relative to the burst point. */
export function burstStars(effect: EffectId, size: SizeId, rng: Rng): StarShape[] {
  const def = EFFECTS[effect], { stars, speed } = SIZES[size];
  const n = def.stars(stars), tilt = rnd(0.3, 1, rng), out: StarShape[] = [];
  for (let i = 0; i < n; i++) {
    out.push(def.star({ i, n, even: (i / n) * Math.PI * 2, random: rnd(0, Math.PI * 2, rng), speed, tilt, rng }));
  }
  return out;
}

/** Seconds a shell flies to reach height y (v1: 45 frames + 0.07 frame per pixel of climb on a 720 px sky). */
export const flightTime = (y: number): number => 0.75 + 0.84 * (1 - y);

/** A Roman candle's ball is shot faster than a shell climbs. */
const BALL_PACE = 0.7;

/** Seconds between the launch and the moment that is put on the timeline (the bang): 0 on the ground. */
export function leadTime(effect: EffectId, y: number): number {
  const k = kindOf(effect);
  return k === 'shell' ? flightTime(y) : k === 'ball' ? flightTime(y) * BALL_PACE : 0;
}

/**
 * Launch speed that lifts a particle `h` sky heights with linear drag `k` and gravity `g`
 * (top of the climb: h = v/k − g/k² · ln(1 + k·v/g)), found by halving.
 */
export function launchSpeedFor(h: number, k: number, g: number): number {
  const top = (v: number) => v / k - (g / (k * k)) * Math.log(1 + (k * v) / g);
  let lo = 0, hi = 20;
  for (let i = 0; i < 40; i++) { const mid = (lo + hi) / 2; if (top(mid) < h) lo = mid; else hi = mid; }
  return (lo + hi) / 2;
}

/** Seconds between the flash and the bang: sound travels slower than light, higher bursts are farther away. */
export const soundDelay = (y: number): number => 0.25 + 0.72 * (1 - y);

/** Seconds until the last star of a burst (its trail included) is out, at most. */
const BURN: Record<Exclude<EffectId, 'mine' | 'fountain'>, number> = {
  peony: 1.45, chrys: 2.15, willow: 2.95, ring: 1.45, heart: 1.45, star: 1.45, crackle: 1.7, dahlia: 2.4, palm: 3, kamuro: 4.1,
  crossette: 1.6, strobe: 2.45, change: 2.05, double: 2.05, salute: 0.55, candle: 0.5, fancake: 0.5, scream: 1.95,
};

/** Seconds a shot keeps burning after its bang; a fountain's shot sprays for `spray` seconds first. */
export function burnTime(effect: EffectId, y: number, spray: number): number {
  if (effect === 'fountain') return spray + 1.5;
  if (effect !== 'mine') return BURN[effect];
  const v = launchSpeedFor(Math.max(0.05, 1 - y) * 1.05, STAR.drag, STAR.gravity);
  return Math.log(1 + (STAR.drag * v) / STAR.gravity) / STAR.drag + 1.2;
}
