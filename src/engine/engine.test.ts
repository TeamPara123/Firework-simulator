import { describe, expect, it } from 'vitest';
import { Fireworks, type FireworkSounds } from './fireworks';
import { FLAG_STAR, ParticlePool } from './particles';
import { FixedStepper, STEP, stepParticles } from './physics';
import { EFFECT_IDS, SIZES, burstStars, flightTime } from './shells';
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

  it('gives every effect stars for every size', () => {
    for (const e of EFFECT_IDS) for (const s of ['S', 'XL'] as const) {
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
