import { ParticlePool, WHITE } from './particles';
import { STEP, stepParticles } from './physics';
import { type ColorId, type EffectId, EFFECTS, STAR, burstHue, burstStars, flightTime, isGround } from './shells';
import { Fireworks } from './fireworks';
import { seeded } from '../util/random';

/** Hue shown on an effect's icon while the colour is "auto". */
const ICON_HUES: Record<EffectId, number> = {
  peony: 0, chrys: 200, willow: 45, ring: 180, heart: 330, star: 55, crackle: 280, scream: 20,
  dahlia: 350, palm: 45, kamuro: 45, crossette: 120, strobe: -1, change: 120, double: 200, salute: -1,
  candle: 300, fancake: 30, mine: 160, fountain: 45,
};

const SILENT = { launch() {}, burst() {} };

/** Ground effects and later breaks only exist in the engine: run it for a moment and draw what is there. */
function engineStill(effect: EffectId, color: ColorId): ParticlePool {
  const fw = new Fireworks(SILENT, seeded(5), 4000);
  const ground = isGround(effect);
  const opts = { effect, color, size: 'M' as const };
  if (ground) {
    const spots = effect === 'fancake' ? [-0.12, -0.04, 0.04, 0.12] : [0];
    spots.forEach((dx, k) => fw.launch(dx, 0.35, opts, 0, { from: 0, seed: 7 + k, duration: 1.2 }));
  } else fw.launch(0, 0.5, opts, 0, { from: 0, seed: 7 });
  const after = effect === 'crossette' ? 0.85 : effect === 'double' ? 1 : 0.55;   // after the split, after the second break
  const run = effect === 'candle' || effect === 'fancake' ? 0.62 : ground ? 0.9 : flightTime(0.5) + after;
  for (let t = 0; t < run; t += STEP) fw.step(STEP);
  // Balls still in the air are drawn as stars too.
  for (const sh of fw.shells) fw.particles.add({ x: sh.x, y: sh.y, vx: 0, vy: 0, life: 1, hue: sh.hue, drag: 0, gravity: 0, size: 0 });
  return fw.particles;
}

/**
 * Draws a still of an effect shortly after it bursts, for the effect picker.
 * Runs the real engine on a fixed seed, so the icon shows the actual shape.
 */
export function drawEffectIcon(canvas: HTMLCanvasElement, effect: EffectId, color: ColorId, dpr: number): void {
  const css = canvas.clientWidth || 40, px = Math.round(css * dpr);
  if (canvas.width !== px) { canvas.width = px; canvas.height = px; }
  const c = canvas.getContext('2d')!;
  c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, css, css);

  const rng = seeded(11), simple = !isGround(effect) && !EFFECTS[effect].then && effect !== 'crossette';
  let pool: ParticlePool;
  if (simple) {
    pool = new ParticlePool(4000);
    const hue = color === 'auto' ? (EFFECTS[effect].autoHue ?? ICON_HUES[effect]) : burstHue(effect, color, rng);
    for (const s of burstStars(effect, 'M', rng)) {
      pool.add({ x: 0, y: 0, vx: s.vx, vy: s.vy, life: s.life, hue, drag: s.drag ?? STAR.drag, gravity: s.gravity ?? STAR.gravity, size: 0, flags: s.flags });
    }
    for (let t = 0; t < (effect === 'kamuro' ? 1.1 : effect === 'salute' ? 0.16 : 0.55); t += STEP) stepParticles(pool, STEP, Infinity);
  } else pool = engineStill(effect, color);

  // Fit the burst (about ±0.16 world units after 0.55 s) into the icon; ground effects stand on the bottom edge.
  const ground = isGround(effect);
  const scale = ground ? css / 0.7 : css / 0.42, cx = css / 2, cy = ground ? css * 0.98 - scale : css / 2 - css * 0.04;
  const oy = simple ? 0 : ground ? 0 : -0.5;
  c.globalCompositeOperation = 'lighter';
  for (let i = 0; i < pool.count; i++) {
    const a = Math.max(pool.life[i] / pool.maxLife[i], 0.35), h = pool.hue[i];
    c.fillStyle = h === WHITE ? `rgba(255,255,255,${a})` : `hsla(${h},100%,${58 + 12 * a}%,${a})`;
    c.fillRect(cx + pool.x[i] * scale - 0.75, cy + (pool.y[i] + oy) * scale - 0.75, 1.5, 1.5);
  }
}
