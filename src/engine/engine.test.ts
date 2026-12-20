import { describe, expect, it } from 'vitest';
import { Fireworks, type FireworkSounds } from './fireworks';
import { FLAG_STAR, ParticlePool } from './particles';
import { FixedStepper, STEP, stepParticles } from './physics';
import { AIR_EFFECTS, EFFECT_IDS, SIZES, STAR, burstStars, flightTime, isGround, launchSpeedFor, leadTime } from './shells';
import { clampTarget, makeViewport } from './world';
import { seeded } from '../util/random';

const silent = (): FireworkSounds & { bursts: number[] } => {
  const bursts: number[] = [];
  return { bursts, launch() {}, burst(_e, delay) { bursts.push(delay); } };
};

describe('fixed step', () => {
  it('simulates the same at 60 and 120 frames per second', () => {
    const run = (fps: number) => {
      const fw = new Fireworks(silent(), seeded(1));
      fw.launch(1, 0.3, { effect: 'peony', color: 'red', size: 'M' }, 1);
      const stepper = new FixedStepper(dt => fw.step(dt));
      for (let i = 0; i < fps * 2; i++) stepper.advance(1 / fps);
      return { n: fw.particles.count, x: fw.particles.x.slice(0, 50), y: fw.particles.y.slice(0, 50) };
    };
    const a = run(60), b = run(120);
    expect(b.n).toBe(a.n);
    expect(Array.from(b.x)).toEqual(Array.from(a.x));
    expect(Array.from(b.y)).toEqual(Array.from(a.y));
  });

  it('caps the catch-up after a long gap', () => {
    let steps = 0;
    new FixedStepper(() => steps++).advance(30);
    expect(steps).toBe(Math.floor(0.25 / STEP));
  });
});

describe('shells', () => {
  it('bursts at the target once the flight time has passed', () => {
    const sounds = silent(), fw = new Fireworks(sounds, seeded(2));
    fw.launch(1, 0.3, { effect: 'ring', color: 'blue', size: 'L' }, 1);
    const steps = Math.ceil(flightTime(0.3) / STEP);
    for (let i = 0; i < steps - 1; i++) fw.step();
    expect(fw.shells).toHaveLength(1);
    fw.step();
    expect(fw.shells).toHaveLength(0);
    expect(sounds.bursts).toHaveLength(1);
    expect(fw.particles.count).toBeGreaterThanOrEqual(SIZES.L.stars);
  });

  it('flies longer to burst higher', () => {
    expect(flightTime(0.1)).toBeGreaterThan(flightTime(0.6));
  });

  it('gives every effect in the sky stars for every size', () => {
    for (const e of AIR_EFFECTS) for (const s of ['S', 'XL'] as const) {
      const stars = burstStars(e, s, seeded(3));
      expect(stars.length).toBeGreaterThan(5);
      for (const st of stars) { expect(Number.isFinite(st.vx + st.vy)).toBe(true); expect(st.life).toBeGreaterThan(0); }
    }
  });
});

describe('particle pool', () => {
  it('removes dead particles without leaving gaps', () => {
    const p = new ParticlePool(10);
    for (let i = 0; i < 5; i++) p.add({ x: i, y: 0, vx: 0, vy: 0, life: i % 2 ? 0.001 : 10, hue: 0, drag: 0, gravity: 0, size: 0 });
    stepParticles(p, STEP);
    expect(p.count).toBe(3);
    expect(Array.from(p.x.slice(0, 3), Math.round).sort()).toEqual([0, 2, 4]);
  });

  it('refuses particles beyond its capacity', () => {
    const p = new ParticlePool(2), s = { x: 0, y: 0, vx: 0, vy: 0, life: 1, hue: 0, drag: 0, gravity: 0, size: 0 };
    expect(p.add(s) && p.add(s)).toBe(true);
    expect(p.add(s)).toBe(false);
  });
});

describe('world units', () => {
  it('scales with the sky, so small and large screens look alike', () => {
    const small = makeViewport(400, 300, 1), big = makeViewport(1600, 1200, 2);
    expect(clampTarget(small, 0.5, 0.5)).toEqual(clampTarget(big, 0.5, 0.5));
    expect(big.dpr).toBe(2);
    expect(makeViewport(100, 100, 3).dpr).toBe(2);
  });
});

describe('resizing the window', () => {
  it('keeps shells and stars at the same share of the screen width', () => {
    const fw = new Fireworks(silent(), seeded(3));
    fw.launch(1, 0.4, { effect: 'peony', color: 'red', size: 'M' }, 1);
    for (let i = 0; i < Math.ceil(flightTime(0.4) / STEP) + 5; i++) fw.step();   // burst: stars in the sky
    fw.launch(1.6, 0.3, { effect: 'peony', color: 'red', size: 'M' }, 1);   // 2 units wide: target at 80%
    const shell = fw.shells[0];
    const starXs = Array.from(fw.particles.x.subarray(0, fw.particles.count));
    fw.scaleX(3 / 2);   // the sky is now 3 units wide
    expect(shell.tx / 3).toBeCloseTo(0.8);
    expect(fw.particles.x[0]).toBeCloseTo(starXs[0] * 1.5);
    expect(fw.shells[0].y).toBe(shell.y);   // heights are in sky heights and stay
    const smokeX = fw.smoke[0].x, lightX = fw.lights[0].x;
    fw.scaleX(2);
    expect(fw.smoke[0].x).toBeCloseTo(smokeX * 2);
    expect(fw.lights[0].x).toBeCloseTo(lightX * 2);
  });
});

describe('light and smoke', () => {
  const burstOnce = () => {
    const fw = new Fireworks(silent(), seeded(5));
    fw.launch(1, 0.3, { effect: 'peony', color: 'green', size: 'XL' }, 1);
    for (let i = 0; i < Math.ceil(flightTime(0.3) / STEP) + 1; i++) fw.step();
    return fw;
  };

  it('a burst lights up its surroundings in its colour and leaves smoke', () => {
    const fw = burstOnce();
    const light = fw.lights.find(l => l.hue === 130)!;
    expect(light).toMatchObject({ x: 1, y: 0.3 });
    expect(fw.smoke.length).toBeGreaterThanOrEqual(6 + 1);   // XL burst plus the mortar's puff
  });

  it('the light dies down within seconds; the smoke drifts off with the wind and goes', () => {
    const fw = burstOnce(), x0 = fw.smoke[fw.smoke.length - 1].x;
    for (let i = 0; i < 4 / STEP; i++) fw.step();
    expect(fw.lights).toHaveLength(0);
    expect(fw.smoke[fw.smoke.length - 1].x).toBeGreaterThan(x0 + 0.02);
    for (let i = 0; i < 10 / STEP; i++) fw.step();
    expect(fw.smoke).toHaveLength(0);
  });

  it('clearing the sky also clears smoke and light', () => {
    const fw = burstOnce();
    fw.clear();
    expect(fw.smoke).toHaveLength(0);
    expect(fw.lights).toHaveLength(0);
  });

  it('smoke does not change the shape of a seeded shell', () => {
    const stars = (seed: number) => {
      const fw = new Fireworks(silent(), seeded(seed));
      fw.launch(1, 0.3, { effect: 'ring', color: 'red', size: 'M' }, 1, { seed: 42 });
      for (let i = 0; i < Math.ceil(flightTime(0.3) / STEP) + 1; i++) fw.step();
      const p = fw.particles, out: number[] = [];
      for (let i = 0; i < p.count; i++) if (p.flags[i] & FLAG_STAR) out.push(p.vx[i], p.vy[i]);
      return out;
    };
    expect(stars(1)).toEqual(stars(9));
  });
});

describe('new kinds of fireworks', () => {
  /** The stars' velocities, sorted: removed sparks reorder the pool, so compare as a set. */
  const starsOf = (fw: Fireworks) => {
    const p = fw.particles, out: string[] = [];
    for (let i = 0; i < p.count; i++) if (p.flags[i] & FLAG_STAR) out.push(`${p.vx[i].toFixed(5)},${p.vy[i].toFixed(5)}`);
    return out.sort();
  };
  const run = (fw: Fireworks, sec: number) => { for (let i = 0; i < Math.round(sec / STEP); i++) fw.step(); };

  it('ground effects have no flight time; Roman candle balls a short one', () => {
    expect(EFFECT_IDS.filter(isGround)).toEqual(['candle', 'fancake', 'mine', 'fountain']);
    expect(leadTime('fountain', 0.3)).toBe(0);
    expect(leadTime('mine', 0.3)).toBe(0);
    expect(leadTime('candle', 0.3)).toBeGreaterThan(0);
    expect(leadTime('candle', 0.3)).toBeLessThan(leadTime('peony', 0.3));
  });

  it('a star shot up from the ground climbs to the height asked for, despite drag', () => {
    for (const h of [0.3, 0.8]) {
      const p = new ParticlePool(10);
      p.add({ x: 0, y: 1, vx: 0, vy: -launchSpeedFor(h, STAR.drag, STAR.gravity), life: 10, hue: 0, drag: STAR.drag, gravity: STAR.gravity, size: 0 });
      let top = 1;
      for (let i = 0; i < 3 / STEP; i++) { stepParticles(p, STEP, Infinity); top = Math.min(top, p.y[0]); }
      expect(Math.abs(1 - top - h)).toBeLessThan(0.015);
    }
  });

  it('a Roman candle ball burns out at its height and makes no burst of stars', () => {
    const fw = new Fireworks(silent(), seeded(1));
    fw.launch(1, 0.4, { effect: 'candle', color: 'red', size: 'M' }, 1, { from: 1 });
    run(fw, leadTime('candle', 0.4) - 0.05);
    expect(fw.shells).toHaveLength(1);
    expect(fw.shells[0].y).toBeLessThan(0.45);
    run(fw, 0.1);
    expect(fw.shells).toHaveLength(0);
    expect(starsOf(fw).length / 2).toBeLessThan(20);
  });

  it('a mine throws its stars up at once, a fountain sprays for as long as asked and then stops', () => {
    const mine = new Fireworks(silent(), seeded(1));
    mine.launch(1, 0.4, { effect: 'mine', color: 'green', size: 'M' }, 1, { from: 1 });
    expect(starsOf(mine).length).toBeGreaterThan(20);
    expect(mine.shells).toHaveLength(0);

    const fw = new Fireworks(silent(), seeded(1));
    fw.launch(1, 0.4, { effect: 'fountain', color: 'gold', size: 'M' }, 1, { from: 1, duration: 0.5 });
    expect(fw.pending).toHaveLength(1);
    run(fw, 0.3);
    const during = fw.particles.count;
    expect(during).toBeGreaterThan(30);
    run(fw, 0.3);
    expect(fw.pending).toHaveLength(0);
    fw.launch(1, 0.4, { effect: 'fountain', color: 'gold', size: 'M' }, 1, { from: 1, duration: 2 });
    fw.clear();
    expect(fw.pending).toHaveLength(0);
  });

  it('a double break bursts again later, in another colour, the same with any engine seed', () => {
    const shape = (seed: number) => {
      const fw = new Fireworks(silent(), seeded(seed));
      fw.launch(1, 0.3, { effect: 'double', color: 'red', size: 'M' }, 1, { seed: 42 });
      run(fw, flightTime(0.3) + 0.02);
      const first = starsOf(fw).length;
      expect(fw.pending).toHaveLength(1);
      run(fw, 0.6);
      expect(fw.pending).toHaveLength(0);
      expect(starsOf(fw).length).toBeGreaterThan(first);
      const hues = new Set<number>();
      for (let i = 0; i < fw.particles.count; i++) if (fw.particles.flags[i] & FLAG_STAR) hues.add(fw.particles.hue[i]);
      expect(hues.size).toBe(2);
      return starsOf(fw);
    };
    expect(shape(1)).toEqual(shape(9));
  });

  it('crossette stars split into four, the same with any engine seed', () => {
    const shape = (seed: number) => {
      const fw = new Fireworks(silent(), seeded(seed));
      fw.launch(1, 0.3, { effect: 'crossette', color: 'green', size: 'M' }, 1, { seed: 42 });
      run(fw, flightTime(0.3) + 0.02);
      const before = starsOf(fw).length;
      run(fw, 0.55);
      expect(starsOf(fw).length).toBe(before * 4);
      return starsOf(fw);
    };
    expect(shape(1)).toEqual(shape(9));
  });

  it('a salute flashes much brighter than a peony', () => {
    const light = (effect: 'salute' | 'peony') => {
      const fw = new Fireworks(silent(), seeded(1));
      fw.launch(1, 0.3, { effect, color: 'auto', size: 'M' }, 1, { seed: 3 });
      run(fw, flightTime(0.3) + 0.01);
      return fw.lights[fw.lights.length - 1].spike;
    };
    expect(light('salute')).toBeGreaterThan(light('peony') * 2);
  });

  it('a fountain keeps one light, so the lights of bursts are not crowded out', () => {
    const fw = new Fireworks(silent(), seeded(1));
    for (const x of [0.5, 1.5]) fw.launch(x, 0.5, { effect: 'fountain', color: 'gold', size: 'M' }, 1, { from: x, duration: 6 });
    fw.launch(1, 0.3, { effect: 'peony', color: 'red', size: 'M' }, 1, { seed: 1 });
    run(fw, flightTime(0.3) + 1);
    expect(fw.lights.filter(l => l.y > 0.9)).toHaveLength(2);
    expect(fw.lights.some(l => l.hue === 0 && l.y < 0.5)).toBe(true);
  });
});
