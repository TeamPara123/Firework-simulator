import { describe, expect, it } from 'vitest';
import type { Song } from '../audio/music';
import { EFFECT_IDS, type EffectId } from '../engine/shells';
import { makeViewport } from '../engine/world';
import { makeCue, newShow } from '../show/model';
import { AFTER_MS, BEFORE_MS, MIN_MS, moveEnd, shiftRange, videoTimes } from './range';
import { ShowRun, fadeEnds } from './video';

const viewport = makeViewport(1920, 1080, 1);
const song = (duration: number) => ({ id: 's', name: 'L', buffer: {} as AudioBuffer, peaks: new Float32Array(), bpm: null, duration }) as Song;
function showWith(...cues: { effect: EffectId; t: number; y?: number }[]) {
  const show = newShow('Test', ['L', 'M', 'R']);
  for (const c of cues) show.cues.push(makeCue({ positionId: show.positions[1].id, t: c.t, target: { y: c.y ?? 0.2 }, effect: c.effect, color: 'red', size: 'XL' }));
  return show;
}

describe('the part of a show that is filmed', () => {
  it.each(EFFECT_IDS)('%s: the marked stretch matches when there really is something in the sky', effect => {
    for (const y of [0.05, 0.7]) {
      const show = showWith({ effect, t: 5000, y }), { fireworks } = videoTimes(show, null);
      const run = new ShowRun(show, null, viewport, undefined, undefined, 20_000);
      let from = 0, to = 0;
      while (!run.done) {
        run.next();
        if (run.fireworks.particles.count || run.fireworks.shells.length) { from ||= run.time * 1000; to = run.time * 1000; }
      }
      expect(Math.abs(fireworks!.from - from)).toBeLessThan(60);
      expect(fireworks!.to).toBeGreaterThan(to - 40);      // nothing is still burning after it
      expect(fireworks!.to - to).toBeLessThan(500);        // and it doesn't claim much more
    }
  });

  it('is the fireworks with a buffer by default, whatever the song does', () => {
    const show = showWith({ effect: 'peony', t: 30_000 }, { effect: 'willow', t: 40_000 });
    const t = videoTimes(show, song(180_000));
    expect(t.whole).toEqual({ from: 0, to: 180_000 });
    expect(t.standard.from).toBe(t.fireworks!.from - BEFORE_MS);
    expect(t.standard.to).toBe(Math.ceil(t.fireworks!.to + AFTER_MS));
    expect(videoTimes(show, null).standard).toEqual(t.standard);
  });

  it('does not start before 0:00, and takes the whole show without fireworks', () => {
    expect(videoTimes(showWith({ effect: 'mine', t: 0 }), null).standard.from).toBe(0);
    const empty = videoTimes(showWith(), song(9000));
    expect(empty.fireworks).toBeNull();
    expect(empty.standard).toEqual({ from: 0, to: 9000 });
  });

  it('keeps the ends inside the show and apart', () => {
    const whole = { from: 0, to: 10_000 }, r = { from: 2000, to: 6000 };
    expect(moveEnd(r, 'from', -500, whole)).toEqual({ from: 0, to: 6000 });
    expect(moveEnd(r, 'from', 9000, whole)).toEqual({ from: 6000 - MIN_MS, to: 6000 });
    expect(moveEnd(r, 'to', Infinity, whole)).toEqual({ from: 2000, to: 10_000 });
    expect(shiftRange(r, 9000, whole)).toEqual({ from: 6000, to: 10_000 });
    expect(shiftRange(r, -9000, whole)).toEqual({ from: 0, to: 4000 });
  });

  it('fades sound that is cut off', () => {
    const ch = new Float32Array(48_000 * 2).fill(1);
    fadeEnds(ch, 48_000, true);
    expect([ch[0], ch[48_000], ch[ch.length - 1]]).toEqual([0, 1, 0]);
    const start = new Float32Array(48_000).fill(1);
    fadeEnds(start, 48_000, false);
    expect(start[0]).toBe(1);
  });
});
