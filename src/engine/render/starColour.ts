import { WHITE } from '../particles';

/** Hue that dying stars drift towards: metal salts burn out orange. */
export const EMBER_HUE = 28;
/** Number of hue steps the sprite cache is built for (5° each); bucket {@link HUE_STEPS} is white. */
export const HUE_STEPS = 72;

export interface StarLook {
  /** 0..HUE_STEPS-1 for a colour, HUE_STEPS for white. */
  bucket: number;
  /** 2 = white-hot (just lit), 1 = warm white, 0 = its own colour. */
  heat: 0 | 1 | 2;
  /** Brightness 0..1. */
  alpha: number;
}

/** Shortest way round the colour wheel from a to b, `t` of the way. */
export function lerpHue(a: number, b: number, t: number): number {
  const d = ((b - a + 540) % 360) - 180;
  return (a + d * t + 360) % 360;
}

/**
 * How a burst star looks at a point in its life (`frac` = life left / total life, 1 → 0):
 * it lights white-hot, shows its colour, then dims towards orange as it burns out.
 * Other particles (trails, exhaust) keep their colour and just fade.
 */
export function starLook(hue: number, frac: number, isStar: boolean): StarLook {
  const age = 1 - frac;
  if (!isStar) return { bucket: hue === WHITE ? HUE_STEPS : bucketOf(hue), heat: 0, alpha: Math.max(frac, 0) };
  const heat = age < 0.06 ? 2 : age < 0.16 ? 1 : 0;
  const alpha = Math.min(1, Math.max(frac, 0) * 1.6);   // stays bright, then fades in the last part
  if (hue === WHITE) return { bucket: age > 0.7 ? bucketOf(45) : HUE_STEPS, heat, alpha };
  const shown = age > 0.65 ? lerpHue(hue, EMBER_HUE, ((age - 0.65) / 0.35) * 0.7) : hue;
  return { bucket: bucketOf(shown), heat, alpha };
}

const bucketOf = (hue: number): number => Math.round((((hue % 360) + 360) % 360) / 5) % HUE_STEPS;
