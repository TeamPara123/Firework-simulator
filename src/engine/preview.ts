import { ParticlePool, WHITE } from './particles';
import { STEP, stepParticles } from './physics';
import { type ColorId, type EffectId, EFFECTS, STAR, burstHue, burstStars } from './shells';
import { seeded } from '../util/random';

/** Hue shown on an effect's icon while the colour is "auto". */
const ICON_HUES: Record<EffectId, number> = {
  peony: 0, chrys: 200, willow: 45, ring: 180, heart: 330, star: 55, crackle: 280, scream: 20,
};

/**
 * Draws a still of an effect shortly after it bursts, for the effect picker.
 * Runs the real engine on a fixed seed, so the icon shows the actual shape.
 */
export function drawEffectIcon(canvas: HTMLCanvasElement, effect: EffectId, color: ColorId, dpr: number): void {
  const css = canvas.clientWidth || 40, px = Math.round(css * dpr);
  if (canvas.width !== px) { canvas.width = px; canvas.height = px; }
  const c = canvas.getContext('2d')!;
  c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, css, css);

  const rng = seeded(11), pool = new ParticlePool(4000);
  const hue = color === 'auto' ? (EFFECTS[effect].autoHue ?? ICON_HUES[effect]) : burstHue(effect, color, rng);
  for (const s of burstStars(effect, 'M', rng)) {
    pool.add({ x: 0, y: 0, vx: s.vx, vy: s.vy, life: s.life, hue, drag: s.drag ?? STAR.drag, gravity: s.gravity ?? STAR.gravity, size: 0, flags: s.flags });
  }
  for (let t = 0; t < 0.55; t += STEP) stepParticles(pool, STEP, Infinity);

  // Fit the burst (about ±0.16 world units after 0.55 s) into the icon.
  const scale = css / 0.42, cx = css / 2, cy = css / 2 - css * 0.04;
  c.globalCompositeOperation = 'lighter';
  for (let i = 0; i < pool.count; i++) {
    const a = Math.max(pool.life[i] / pool.maxLife[i], 0.35), h = pool.hue[i];
    c.fillStyle = h === WHITE ? `rgba(255,255,255,${a})` : `hsla(${h},100%,${58 + 12 * a}%,${a})`;
    c.fillRect(cx + pool.x[i] * scale - 0.75, cy + pool.y[i] * scale - 0.75, 1.5, 1.5);
  }
}
