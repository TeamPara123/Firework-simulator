import { describe, expect, it } from 'vitest';
import { PLACES } from '../engine/render/scene';
import { seeded } from '../util/random';
import { ROOMS, fillImpulse, placementFor } from './space';

describe('where a sound comes from', () => {
  it('pans with the position on screen, never fully to one ear', () => {
    expect(placementFor(1, 0.4, 2).pan).toBeCloseTo(0);
    expect(placementFor(0, 0.4, 2).pan).toBeLessThan(-0.5);
    expect(placementFor(2, 0.4, 2).pan).toBeGreaterThan(0.5);
    expect(Math.abs(placementFor(-1, 0.4, 2).pan)).toBeLessThanOrEqual(0.8);
  });

  it('a burst high up is softer, duller and has more reverb than one low down', () => {
    const high = placementFor(1, 0.1, 2), low = placementFor(1, 0.8, 2), ground = placementFor(1, 1, 2);
    expect(high.gain).toBeLessThan(low.gain);
    expect(high.cutoff).toBeLessThan(low.cutoff);
    expect(high.reverb).toBeGreaterThan(low.reverb);
    expect(ground.gain).toBeCloseTo(1);
    expect(ground.cutoff).toBeCloseTo(16000);
  });
});

describe('the sound of a place', () => {
  it('every place has a room; the lake and the coast echo, the sea barely answers', () => {
    for (const p of PLACES) expect(ROOMS[p].length).toBeGreaterThan(1);
    expect(ROOMS.lake.echoes.length).toBeGreaterThan(0);
    expect(ROOMS.coast.echoes.length).toBeGreaterThan(0);
    expect(ROOMS.sea.wet).toBeLessThan(ROOMS.lake.wet);
  });

  it('echoes stand out clearly above the tail, in the real rooms', () => {
    const rate = 8000;
    for (const place of ['lake', 'coast'] as const) {
      const room = ROOMS[place], d = new Float32Array(Math.floor(rate * room.length));
      fillImpulse(room, rate, [d], seeded(1));
      const energy = (from: number, to: number) => {
        let e = 0; for (let i = Math.floor(from * rate); i < Math.floor(to * rate); i++) e += d[i] * d[i];
        return e;
      };
      const [at] = room.echoes[0];
      expect(energy(at - 0.02, at + 0.04)).toBeGreaterThan(energy(at - 0.12, at - 0.06) * 4);
      expect(d.every(Number.isFinite)).toBe(true);
    }
  });
});
