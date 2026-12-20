import { afterEach, describe, expect, it } from 'vitest';
import { calm, shownLight, strobeRate } from './calm';

describe('fewer flashes', () => {
  afterEach(() => { calm.on = false; });

  it('takes most of the sudden spike out of a light, keeps the glow', () => {
    const salute = { x: 0, y: 0, hue: -1, spike: 2.6, glow: 0.8, r: 0.5 };
    expect(shownLight(salute)).toBeCloseTo(3.4);
    calm.on = true;
    expect(shownLight(salute)).toBeLessThan(1.4);
    expect(shownLight({ ...salute, spike: 0 })).toBeCloseTo(0.8);
  });

  it('slows the strobe to under three blinks a second', () => {
    expect(strobeRate()).toBeGreaterThan(3);
    calm.on = true;
    expect(strobeRate()).toBeLessThan(3);
  });
});
