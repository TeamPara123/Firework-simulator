import { describe, expect, it } from 'vitest';
import { Density, detailFor } from './synth';

describe('sound detail under load', () => {
  it('counts only the events close in time', () => {
    const d = new Density(1.5);
    expect(d.add(0)).toBe(1);
    expect(d.add(0.5)).toBe(2);
    expect(d.add(3)).toBe(1);   // the first two are long gone
  });

  it('keeps full detail for a few bursts and drops to a fifth in a barrage', () => {
    expect(detailFor(1)).toBe(1);
    expect(detailFor(3)).toBe(1);
    expect(detailFor(6)).toBeCloseTo(0.7);
    expect(detailFor(30)).toBe(0.2);
  });
});
