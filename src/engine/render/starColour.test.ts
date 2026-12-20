import { describe, expect, it } from 'vitest';
import { EMBER_HUE, HUE_STEPS, lerpHue, starLook } from './starColour';
import { WHITE } from '../particles';

describe('star colour over its life', () => {
  it('lights white-hot, then shows its own colour', () => {
    expect(starLook(220, 0.99, true).heat).toBe(2);
    expect(starLook(220, 0.88, true).heat).toBe(1);
    const mid = starLook(220, 0.6, true);
    expect(mid).toMatchObject({ heat: 0, bucket: 44, alpha: 0.96 });
  });

  it('burns out towards orange and fades', () => {
    const end = starLook(220, 0.02, true);
    expect(end.alpha).toBeLessThan(0.05);
    const shown = end.bucket * 5;
    expect(Math.abs(lerpHue(shown, EMBER_HUE, 0) - 220)).toBeGreaterThan(60);   // moved well away from blue
  });

  it('leaves trails and exhaust alone', () => {
    expect(starLook(120, 0.99, false)).toEqual({ bucket: 24, heat: 0, alpha: 0.99 });
  });

  it('keeps white stars white until they burn out', () => {
    expect(starLook(WHITE, 0.5, true).bucket).toBe(HUE_STEPS);
    expect(starLook(WHITE, 0.1, true).bucket).toBe(9);
  });

  it('goes the short way round the colour wheel', () => {
    expect(lerpHue(350, 10, 0.5)).toBeCloseTo(0);
    expect(lerpHue(10, 350, 0.5)).toBeCloseTo(0);
  });
});
