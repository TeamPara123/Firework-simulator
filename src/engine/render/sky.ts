import type { Fireworks } from '../fireworks';
import { FLAG_FLICKER, WHITE } from '../particles';
import { hasWater, type Scene, type SceneChoice } from './scene';
import type { Viewport } from '../world';

/** Number of brightness steps per hue; fill styles are cached per (hue, step). */
const ALPHA_STEPS = 24;

/**
 * Draws the fireworks into an offscreen sky layer that fades a little each frame (motion trails),
 * then composes landscape, flash, sky, reflection and foreground onto the visible canvas.
 */
export class SkyRenderer {
  private readonly sky = document.createElement('canvas');
  private readonly sctx = this.sky.getContext('2d')!;
  private readonly styles = new Map<number, string>();
  private v!: Viewport;

  constructor(private readonly target: HTMLCanvasElement) {}

  resize(v: Viewport): void {
    this.v = v;
    this.target.width = Math.round(v.w * v.dpr); this.target.height = Math.round(v.h * v.dpr);
    this.sky.width = Math.round(v.w * v.dpr); this.sky.height = Math.round(v.horizon * v.dpr);
    this.sctx.setTransform(v.dpr, 0, 0, v.dpr, 0, 0);
  }

  /** Clears the motion trails (after pausing or switching scenes). */
  clear(): void { this.sctx.clearRect(0, 0, this.v.w, this.v.horizon); }

  private style(hue: number, a: number): string {
    const step = Math.max(1, Math.round(a * ALPHA_STEPS)), key = (hue + 1) * 64 + step;
    let s = this.styles.get(key);
    if (!s) {
      const al = step / ALPHA_STEPS;
      s = hue === WHITE ? `rgba(255,255,255,${al})` : `hsla(${hue},100%,${55 + 15 * al}%,${al})`;
      this.styles.set(key, s);
    }
    return s;
  }

  /** `dt` = seconds since the last frame, so the trails fade equally fast at any refresh rate. */
  draw(fw: Fireworks, scene: Scene, choice: SceneChoice, dt: number): void {
    const { w: W, h: H, horizon: HZ, dpr } = this.v, s = this.sctx, u = HZ;
    s.globalCompositeOperation = 'destination-out';
    s.fillStyle = `rgba(0,0,0,${1 - Math.pow(0.8, dt * 60)})`;   // v1: 20 % per frame at 60 fps
    s.fillRect(0, 0, W, HZ);
    s.globalCompositeOperation = 'lighter';

    for (const sh of fw.shells) { s.fillStyle = '#fff'; s.fillRect(sh.x * u - 1.5, sh.y * u - 1.5, 3, 3); }
    const p = fw.particles;
    for (let i = 0; i < p.count; i++) {
      if ((p.flags[i] & FLAG_FLICKER) && Math.random() < 0.35) continue;
      const size = Math.max(p.size[i] * u, 0.8) * 1.6;
      s.fillStyle = this.style(p.hue[i], p.life[i] / p.maxLife[i]);
      s.fillRect(p.x[i] * u - size / 3, p.y[i] * u - size / 3, size, size);
    }

    const c = this.target.getContext('2d')!, day = choice.time === 'day';
    c.setTransform(dpr, 0, 0, dpr, 0, 0); c.globalCompositeOperation = 'source-over';
    c.drawImage(scene.back, 0, 0, W, H);
    if (fw.flash > 0.01 && !day) {
      c.fillStyle = `hsla(${Math.max(fw.flashHue, 0)},60%,60%,${fw.flash * 0.35})`; c.fillRect(0, 0, W, HZ);
    }
    c.globalCompositeOperation = day ? 'source-over' : 'lighter';
    c.drawImage(this.sky, 0, 0, W, HZ);
    if (hasWater(choice.place) && !day) {   // reflection in the water
      c.save(); c.beginPath(); c.rect(0, HZ, W, H - HZ); c.clip();
      c.globalAlpha = 0.35; c.translate(0, HZ * 1.22); c.scale(1, -0.22); c.drawImage(this.sky, 0, 0, W, HZ); c.restore();
    }
    c.globalCompositeOperation = 'source-over';
    c.drawImage(scene.front, 0, 0, W, H);
  }
}
