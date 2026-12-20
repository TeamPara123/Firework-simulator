import { FLAG_CHANGE, FLAG_STROBE, ParticlePool, WHITE, changedHue } from './particles';
import { STEP, stepParticles } from './physics';
import {
  COLOR_HUES, COLOR_IDS, type ColorId, type EffectId, EFFECTS, STAR, burstHue, burstStars, flightTime, isGround, kindOf,
} from './shells';
import { calm, strobeRate } from './render/calm';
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


/** The colour to run the engine with for an icon: the effect's own, else (for "auto") the icon's usual hue. */
function iconColor(effect: EffectId, color: ColorId): ColorId {
  if (color !== 'auto' || EFFECTS[effect].autoHue !== undefined) return color;
  const want = ICON_HUES[effect];
  let best: ColorId = 'red', diff = Infinity;
  for (const id of COLOR_IDS) {
    const h = COLOR_HUES[id];
    if (h === null || h < 0) continue;
    const d = Math.min(Math.abs(h - want), 360 - Math.abs(h - want));
    if (d < diff) { diff = d; best = id; }
  }
  return best;
}

/** Seconds one loop of an effect's moving icon lasts. */
const LOOP: Partial<Record<EffectId, number>> = {
  kamuro: 2.8, willow: 2.6, palm: 2.6, double: 2.1, crossette: 1.9, salute: 1.1, candle: 1.9, fountain: 2.1,
};

/** Starts the effect in a fresh, silent engine: what one loop of the moving icon shows. */
function startLoop(effect: EffectId, color: ColorId): { fw: Fireworks; script: [number, () => void][] } {
  const fw = new Fireworks(SILENT, seeded(5), 4000), opts = { effect, color: iconColor(effect, color), size: 'M' as const };
  const kind = kindOf(effect), script: [number, () => void][] = [];
  if (kind === 'shell') {
    // Launched almost at the top, so the icon shows the burst rather than a long climb.
    script.push([0, () => fw.launch(0, 0.5, opts, 0, { from: 0, seed: 7, late: flightTime(0.5) - 0.12 })]);
  } else if (effect === 'fancake') {
    for (let k = 0; k < 5; k++) script.push([k * 0.12, () => fw.launch((k - 2) * 0.07, 0.35, opts, 0, { from: 0, seed: 7 + k })]);
  } else if (kind === 'ball') {
    for (let k = 0; k < 4; k++) script.push([k * 0.35, () => fw.launch(0, 0.35, opts, 0, { from: 0, seed: 7 + k })]);
  } else script.push([0, () => fw.launch(0, 0.35, opts, 0, { from: 0, seed: 7, duration: 1.4 })]);
  return { fw, script };
}

/**
 * Plays an effect over and over in its icon (while the pointer or the focus is on it); returns a stop function
 * that puts the still back. With "fewer flashes" on, the icon stays still.
 */
export function animateEffectIcon(canvas: HTMLCanvasElement, effect: EffectId, color: ColorId, dpr: number): () => void {
  if (calm.on) return () => {};
  const css = canvas.clientWidth || 40, px = Math.round(css * dpr);
  if (canvas.width !== px) { canvas.width = px; canvas.height = px; }
  const c = canvas.getContext('2d')!, ground = isGround(effect);
  const scale = ground ? css / 0.7 : css / 0.5, cx = css / 2, cy = ground ? css * 0.98 - scale : css / 2 - 0.5 * scale - css * 0.04;
  const loop = LOOP[effect] ?? 1.7;
  let run = startLoop(effect, color), t = 0, next = 0, last = performance.now(), frame = 0;

  const draw = () => {
    c.setTransform(dpr, 0, 0, dpr, 0, 0); c.globalCompositeOperation = 'source-over'; c.clearRect(0, 0, css, css);
    c.globalCompositeOperation = 'lighter';
    const p = run.fw.particles;
    for (let i = 0; i < p.count; i++) {
      const frac = p.life[i] / p.maxLife[i], f = p.flags[i];
      if ((f & FLAG_STROBE) && frac < 0.85 && ((p.maxLife[i] - p.life[i]) * strobeRate() + i * 0.37) % 1 < 0.55) continue;
      const h = (f & FLAG_CHANGE) && frac < 0.5 ? changedHue(p.hue[i]) : p.hue[i], a = Math.min(1, frac * 1.4);
      c.fillStyle = h === WHITE ? `rgba(255,255,255,${a})` : `hsla(${h},100%,${58 + 12 * a}%,${a})`;
      c.fillRect(cx + p.x[i] * scale - 0.75, cy + p.y[i] * scale - 0.75, 1.5, 1.5);
    }
    for (const sh of run.fw.shells) {
      c.fillStyle = sh.kind === 'ball' ? `hsl(${sh.hue},100%,70%)` : '#ffd89a';
      c.fillRect(cx + sh.x * scale - 1.25, cy + sh.y * scale - 1.25, 2.5, 2.5);
    }
  };
  const tick = (now: number) => {
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    for (let s = 0; s < dt; s += STEP) {
      while (next < run.script.length && run.script[next][0] <= t) run.script[next++][1]();
      run.fw.step(STEP); t += STEP;
    }
    if (t >= loop) { run = startLoop(effect, color); t = 0; next = 0; }
    draw();
    frame = requestAnimationFrame(tick);
  };
  frame = requestAnimationFrame(tick);
  return () => { cancelAnimationFrame(frame); drawEffectIcon(canvas, effect, color, dpr); };
}

/** Plays an effect's icon while the pointer is over its button or the button has the focus. */
export function previewOnHover(button: HTMLElement, canvas: HTMLCanvasElement, effect: () => EffectId, color: () => ColorId): void {
  let stop: (() => void) | null = null;
  const start = () => { stop?.(); stop = animateEffectIcon(canvas, effect(), color(), devicePixelRatio); };
  const end = () => { stop?.(); stop = null; };
  button.addEventListener('pointerenter', start);
  button.addEventListener('pointerleave', () => { if (document.activeElement !== button) end(); });
  button.addEventListener('focus', start);
  button.addEventListener('blur', end);
}
