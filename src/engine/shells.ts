import { FLAG_FLICKER, FLAG_TRAIL, WHITE } from './particles';
import { rnd, type Rng } from '../util/random';

/**
 * Firework effects as data: how many stars a burst has and how each star leaves the burst.
 * Numbers come from v1, converted from pixels-per-frame (60 fps, 720 px sky) to world units per second.
 */
export const EFFECT_IDS = ['peony', 'chrys', 'willow', 'ring', 'heart', 'star', 'crackle', 'scream'] as const;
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

export interface EffectDef {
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
  scream: {
    stars: n => Math.round(n / 6) + 6,
    star: c => ({ ...round(c, 0.6, 1.1), life: sec(rnd(70, 100, c.rng)), flags: FLAG_TRAIL, gravity: 0.1, size: 2.2 / 720 }),
  },
};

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

/** Seconds between the flash and the bang: sound travels slower than light, higher bursts are farther away. */
export const soundDelay = (y: number): number => 0.25 + 0.72 * (1 - y);
