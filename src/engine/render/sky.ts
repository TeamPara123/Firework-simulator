import type { Fireworks } from '../fireworks';
import { shownLight, strobeRate } from './calm';
import { FLAG_CHANGE, FLAG_FLICKER, FLAG_STAR, FLAG_STROBE, changedHue } from '../particles';
import { hasWater, type Scene, type SceneChoice } from './scene';
import { HUE_STEPS, starLook } from './starColour';
import type { Viewport } from '../world';

/** Side of a star sprite in pixels; drawn scaled to the star's size. */
const SPRITE = 24;
/** A star's sprite is this many times its core size (the soft edge around the dot). */
const SPRITE_SCALE = 2.6;
/** How strongly the blurred copy of the sky is added back (the glow of photographs). */
/** Side of a smoke sprite in pixels. */
const PUFF = 64;
/** Smoke colour and opacity by time of day: lit by the moon, the dusk sky or the sun. */
const SMOKE_SHADE: Record<SceneChoice['time'], string> = { night: '#7a8096', dusk: '#a88a9c', day: '#e4e4ea' };
const SMOKE_AMBIENT: Record<SceneChoice['time'], number> = { night: 0.22, dusk: 0.3, day: 0.5 };
const MIST: Record<SceneChoice['time'], number> = { night: 0.35, dusk: 0.45, day: 0.4 };
const BLOOM: Record<SceneChoice['time'], [number, number]> = { night: [0.55, 0.6], dusk: [0.4, 0.45], day: [0, 0] };

/**
 * Draws the fireworks into an offscreen sky layer that fades a little each frame (motion trails),
 * then composes landscape, flash, sky, glow, reflection and foreground onto the visible canvas.
 * The sky layer holds only small, sharp stars; their glow comes from a blurred copy (bloom), so halos
 * never pile up in the trails.
 */
export class SkyRenderer {
  private readonly sky = document.createElement('canvas');
  private readonly sctx = this.sky.getContext('2d')!;
  /** Quarter and sixteenth size copies of the sky layer: downscaling is the blur. */
  private readonly bloom = [document.createElement('canvas'), document.createElement('canvas')];
  private readonly sprites: HTMLCanvasElement[] = [];
  private readonly puffs = new Map<string, HTMLCanvasElement>();
  /** Half-size scratch layer for the light falling on the foreground. */
  private readonly lit = document.createElement('canvas');
  private readonly litCtx = this.lit.getContext('2d')!;
  /** Seconds drawn so far: drives ripples, haze and twinkling (stands still while paused). */
  private t = 0;
  private v!: Viewport;

  constructor(private readonly target: HTMLCanvasElement) {}

  resize(v: Viewport): void {
    this.v = v;
    this.target.width = Math.round(v.w * v.dpr); this.target.height = Math.round(v.h * v.dpr);
    this.sky.width = Math.round(v.w * v.dpr); this.sky.height = Math.round(v.horizon * v.dpr);
    this.sctx.setTransform(v.dpr, 0, 0, v.dpr, 0, 0);
    this.lit.width = Math.max(1, Math.round(v.w / 2)); this.lit.height = Math.max(1, Math.round(v.h / 2));
    this.litCtx.setTransform(0.5, 0, 0, 0.5, 0, 0);
    let w = this.sky.width, h = this.sky.height;
    for (const b of this.bloom) {
      w = Math.max(1, Math.round(w / 4)); h = Math.max(1, Math.round(h / 4));
      b.width = w; b.height = h;
      const bc = b.getContext('2d')!; bc.imageSmoothingEnabled = true; bc.imageSmoothingQuality = 'high';
    }
  }

  /** Clears the motion trails (after pausing or switching scenes). */
  clear(): void { this.sctx.clearRect(0, 0, this.v.w, this.v.horizon); }

  /** Soft dot with a bright centre, per hue bucket and heat; built on first use. */
  private sprite(bucket: number, heat: number): HTMLCanvasElement {
    const key = bucket * 3 + heat;
    let c = this.sprites[key];
    if (c) return c;
    c = document.createElement('canvas'); c.width = c.height = SPRITE;
    const x = c.getContext('2d')!, r = SPRITE / 2, g = x.createRadialGradient(r, r, 0, r, r, r);
    const white = bucket === HUE_STEPS, hue = bucket * 5, sat = white ? 0 : 100;
    const col = (l: number, a: number) => `hsla(${hue},${sat}%,${l}%,${a})`;
    g.addColorStop(0, heat ? '#fff' : col(85, 1));
    g.addColorStop(0.3, col(heat === 2 ? 92 : heat === 1 ? 78 : 62, 0.95));
    g.addColorStop(0.6, col(58, 0.3));
    g.addColorStop(1, col(55, 0));
    x.fillStyle = g; x.fillRect(0, 0, SPRITE, SPRITE);
    this.sprites[key] = c;
    return c;
  }

  /** `dt` = seconds since the last frame, so the trails fade equally fast at any refresh rate. */
  draw(fw: Fireworks, scene: Scene, choice: SceneChoice, dt: number): void {
    const { w: W, h: H, horizon: HZ, dpr } = this.v, s = this.sctx, u = HZ;
    s.globalCompositeOperation = 'destination-out';
    s.globalAlpha = 1;
    s.fillStyle = `rgba(0,0,0,${1 - Math.pow(0.8, dt * 60)})`;   // v1: 20 % per frame at 60 fps
    s.fillRect(0, 0, W, HZ);
    s.globalCompositeOperation = 'lighter';

    // Stars are stamped once per frame: at 120 Hz twice as often, so each stamp is half as bright.
    const stamp = Math.min(1, Math.max(dt, 1 / 240) * 60);
    const head = this.sprite(8, 2), hs = 5;
    s.globalAlpha = stamp;
    for (const sh of fw.shells) {
      if (sh.kind === 'ball') {   // a Roman candle ball is a burning star in its own colour
        const b = this.sprite(starLook(sh.hue, 1, false).bucket, 2), bs = 9;
        s.drawImage(b, sh.x * u - bs / 2, sh.y * u - bs / 2, bs, bs);
      } else s.drawImage(head, sh.x * u - hs / 2, sh.y * u - hs / 2, hs, hs);
    }
    const p = fw.particles;
    for (let i = 0; i < p.count; i++) {
      const f = p.flags[i];
      if ((f & FLAG_FLICKER) && Math.random() < 0.35) continue;
      const frac = p.life[i] / p.maxLife[i];
      // Strobe: each star blinks about 7 times a second (2 with fewer flashes), out of step with its neighbours.
      if ((f & FLAG_STROBE) && frac < 0.85 && ((p.maxLife[i] - p.life[i]) * strobeRate() + i * 0.37) % 1 < 0.55) continue;
      const hue = (f & FLAG_CHANGE) && frac < 0.5 ? changedHue(p.hue[i]) : p.hue[i];
      const look = starLook(hue, frac, (f & FLAG_STAR) !== 0);
      if (look.alpha <= 0.01) continue;
      const side = Math.max(p.size[i] * u, 0.8) * 1.6 * SPRITE_SCALE;
      s.globalAlpha = look.alpha * stamp;
      s.drawImage(this.sprite(look.bucket, look.heat), p.x[i] * u - side / 2, p.y[i] * u - side / 2, side, side);
    }
    s.globalAlpha = 1;

    const glow = BLOOM[choice.time];
    if (glow[0] > 0) {   // blur by shrinking: sky → ¼ → ¹⁄₁₆
      let src: HTMLCanvasElement = this.sky;
      for (const b of this.bloom) {
        const bc = b.getContext('2d')!;
        bc.globalCompositeOperation = 'copy'; bc.drawImage(src, 0, 0, b.width, b.height);
        src = b;
      }
    }

    this.t += dt;
    const c = this.target.getContext('2d')!, time = choice.time, day = time === 'day', dark = !day;
    c.setTransform(dpr, 0, 0, dpr, 0, 0); c.globalCompositeOperation = 'source-over'; c.globalAlpha = 1;
    c.drawImage(scene.back, 0, 0, W, H);

    if (dark && fw.lights.length) {   // the sky (and hills) around each burst light up in its colour
      c.save(); c.beginPath(); c.rect(0, 0, W, HZ); c.clip();
      c.globalCompositeOperation = 'lighter';
      const k = time === 'night' ? 0.3 : 0.16;
      for (const l of fw.lights) {
        const st = shownLight(l);
        this.glow(c, l.x * u, l.y * u, l.r * u * 1.4, 1, l.hue, Math.min(1, st) * k);
        // A salute is brighter than the glow can show: its excess washes over a much wider part of the sky.
        if (st > 1) this.glow(c, l.x * u, l.y * u, l.r * u * 3.5, 1, l.hue, Math.min(1, (st - 1) * 0.6) * k * 1.6);
      }
      c.restore();
    }

    this.drawSmoke(c, fw, time, u);

    c.globalCompositeOperation = day ? 'source-over' : 'lighter';
    c.drawImage(this.sky, 0, 0, W, HZ);
    if (glow[0] > 0) {
      c.globalCompositeOperation = 'lighter';
      c.globalAlpha = glow[0]; c.drawImage(this.bloom[0], 0, 0, W, HZ);
      c.globalAlpha = glow[1]; c.drawImage(this.bloom[1], 0, 0, W, HZ);
      c.globalAlpha = 1;
    }

    if (hasWater(choice.place) && dark) this.drawReflection(c, fw, u);

    // Haze on the horizon, drifting slowly.
    const mh = scene.mist.height / dpr, off = (this.t * 4) % W;
    c.globalCompositeOperation = 'source-over';
    c.globalAlpha = MIST[time];
    c.drawImage(scene.mist, off - W, HZ - mh * 0.75, W, mh); c.drawImage(scene.mist, off, HZ - mh * 0.75, W, mh);
    c.globalAlpha = 1;

    c.drawImage(scene.front, 0, 0, W, H);
    if (dark && fw.lights.length) this.lightFront(c, fw, scene, u);

    if (scene.glints.length) {   // phones and glow sticks in the crowd
      c.globalCompositeOperation = 'lighter';
      for (const g of scene.glints) {
        c.globalAlpha = 0.6 + 0.4 * Math.sin(this.t * (g.hue === 210 ? 0.8 : 2.2) + g.phase);
        const side = g.size * 2.4;
        c.drawImage(this.sprite(Math.round(g.hue / 5) % HUE_STEPS, 1), g.x - side / 2, g.y - side / 2, side, side);
      }
      c.globalAlpha = 1; c.globalCompositeOperation = 'source-over';
    }
  }

  /** Radial light, squashed vertically by `squash` (1 = round). */
  private glow(c: CanvasRenderingContext2D, x: number, y: number, r: number, squash: number, hue: number, a: number): void {
    if (a < 0.005 || r <= 0) return;
    const g = c.createRadialGradient(x, y, 0, x, y, r), col = hue < 0 ? '0,0%' : `${hue},80%`;
    g.addColorStop(0, `hsla(${col},62%,${a})`); g.addColorStop(0.4, `hsla(${col},55%,${a * 0.35})`); g.addColorStop(1, `hsla(${col},50%,0)`);
    c.save(); c.translate(x, y); c.scale(1, squash); c.translate(-x, -y);
    c.fillStyle = g; c.fillRect(x - r, y - r, r * 2, r * 2);
    c.restore();
  }

  /** Smoke: a faint grey cloud, lit in the colour of nearby bursts. */
  private drawSmoke(c: CanvasRenderingContext2D, fw: Fireworks, time: SceneChoice['time'], u: number): void {
    if (!fw.smoke.length) return;
    const base = this.puffSprite(SMOKE_SHADE[time]), amb = SMOKE_AMBIENT[time];
    for (const p of fw.smoke) {
      const fadeIn = Math.min(1, p.age / 0.5), fadeOut = p.age > p.life * 0.4 ? 1 - (p.age - p.life * 0.4) / (p.life * 0.6) : 1;
      const env = fadeIn * fadeOut * p.density, side = p.r * u * 2.6, x = p.x * u - side / 2, y = p.y * u - side / 2;
      c.globalCompositeOperation = 'source-over'; c.globalAlpha = env * amb;
      c.drawImage(base, x, y, side, side);
      if (time === 'day') continue;
      let lit = 0, hue = 0, best = 0;
      for (const l of fw.lights) {
        const dx = l.x - p.x, dy = l.y - p.y, s = shownLight(l) * Math.exp(-(dx * dx + dy * dy) / (l.r * l.r));
        lit += s; if (s > best) { best = s; hue = l.hue; }
      }
      if (lit < 0.02) continue;
      c.globalCompositeOperation = 'lighter'; c.globalAlpha = Math.min(0.5, lit * 0.35) * env;
      c.drawImage(this.puffSprite(hue < 0 ? 'hsl(0,0%,80%)' : `hsl(${Math.round(hue / 10) * 10},70%,60%)`), x, y, side, side);
    }
    c.globalAlpha = 1; c.globalCompositeOperation = 'source-over';
  }

  /** A lumpy soft cloud in one colour; built on first use. */
  private puffSprite(colour: string): HTMLCanvasElement {
    let sp = this.puffs.get(colour);
    if (sp) return sp;
    sp = document.createElement('canvas'); sp.width = sp.height = PUFF;
    const x = sp.getContext('2d')!, h = PUFF / 2;
    for (const [dx, dy, r] of [[0, 0, 0.5], [-0.2, 0.08, 0.32], [0.22, -0.06, 0.3], [0.05, -0.2, 0.28], [-0.1, 0.22, 0.26]]) {
      const cx = h + dx * PUFF * 0.6, cy = h + dy * PUFF * 0.6, rr = r * h * 1.3;
      const g = x.createRadialGradient(cx, cy, 0, cx, cy, rr);
      g.addColorStop(0, 'rgba(255,255,255,.55)'); g.addColorStop(1, 'rgba(255,255,255,0)');
      x.fillStyle = g; x.fillRect(0, 0, PUFF, PUFF);
    }
    x.globalCompositeOperation = 'source-in'; x.fillStyle = colour; x.fillRect(0, 0, PUFF, PUFF);
    this.puffs.set(colour, sp);
    return sp;
  }

  /** Fireworks and their light mirrored in rippling water: thin strips, each shifted a little. */
  private drawReflection(c: CanvasRenderingContext2D, fw: Fireworks, u: number): void {
    const { w: W, h: H, horizon: HZ, dpr } = this.v, depth = H - HZ, step = 2, K = 0.22;
    c.save(); c.beginPath(); c.rect(0, HZ, W, depth); c.clip();
    c.globalCompositeOperation = 'lighter';
    for (let y = HZ; y < H; y += step) {
      const d = y - HZ, top = HZ - (d + step) / K, bottom = HZ - d / K;
      if (bottom <= 0) break;
      const sy = Math.max(0, top) * dpr, sh = (bottom - Math.max(0, top)) * dpr;
      const wobble = Math.sin(y * 0.33 + this.t * 1.7) * (0.6 + d * 0.06) + Math.sin(y * 0.07 - this.t * 0.6) * (0.4 + d * 0.03);
      c.globalAlpha = 0.5 - 0.25 * (d / depth);
      c.drawImage(this.sky, 0, sy, this.sky.width, sh, wobble, y, W, step);
    }
    // The soft glow and the light of the bursts, mirrored and flattened.
    c.globalAlpha = 0.35; c.translate(0, HZ * (1 + K)); c.scale(1, -K); c.drawImage(this.bloom[0], 0, 0, W, HZ);
    c.setTransform(dpr, 0, 0, dpr, 0, 0); c.globalAlpha = 1;
    for (const l of fw.lights) this.glow(c, l.x * u, HZ + (HZ - l.y * u) * K, l.r * u * 1.2, 0.3, l.hue, Math.min(1, shownLight(l)) * 0.18);
    c.restore();
  }

  /** Lights up the side of trees, buildings and people facing a burst: light masked by the foreground. */
  private lightFront(c: CanvasRenderingContext2D, fw: Fireworks, scene: Scene, u: number): void {
    const { w: W, h: H } = this.v, x = this.litCtx;
    x.globalCompositeOperation = 'source-over'; x.clearRect(0, 0, W, H);
    x.globalCompositeOperation = 'lighter';
    let total = 0;
    for (const l of fw.lights) {
      const s = Math.min(1, shownLight(l)); total += s;
      this.glow(x, l.x * u, l.y * u, l.r * u * 2.4, 1, l.hue, s * 0.5);
    }
    if (total < 0.02) return;
    x.globalCompositeOperation = 'destination-in'; x.drawImage(scene.front, 0, 0, W, H);
    c.globalCompositeOperation = 'lighter'; c.drawImage(this.lit, 0, 0, W, H);
    c.globalCompositeOperation = 'source-over';
  }
}
