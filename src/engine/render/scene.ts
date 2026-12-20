import type { Viewport } from '../world';
import { seeded, type Rng } from '../../util/random';

/**
 * The landscape around the fireworks, drawn once per size or choice (not every frame) into two layers:
 * `back` (sky, far away, water or ground) goes behind the fireworks, `front` (shore, trees, buildings) in front.
 */
export const TIMES = ['night', 'dusk', 'day'] as const;
export const PLACES = ['lake', 'forest', 'sea', 'coast', 'city'] as const;
export type TimeOfDay = (typeof TIMES)[number];
export type Place = (typeof PLACES)[number];
export interface SceneChoice {
  time: TimeOfDay; place: Place;
  /** Silhouettes of an audience along the bottom edge. */
  crowd: boolean;
}

/** A small light in the scene that twinkles: a phone screen or glow stick in the crowd (CSS pixels). */
export interface Glint { x: number; y: number; hue: number; size: number; phase: number }

const STORAGE_KEY = 'vuurwerk-achtergrond-v2';
const V1_TIME: Record<string, TimeOfDay> = { nacht: 'night', schemering: 'dusk', dag: 'day' };
const V1_PLACE: Record<string, Place> = { meer: 'lake', bos: 'forest', zee: 'sea', kust: 'coast', stad: 'city' };

export function loadScene(): SceneChoice {
  const c: SceneChoice = { time: 'night', place: 'lake', crowd: true };
  try {
    const v2 = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
    if (v2) {
      if (TIMES.includes(v2.time)) c.time = v2.time;
      if (PLACES.includes(v2.place)) c.place = v2.place;
      if (typeof v2.crowd === 'boolean') c.crowd = v2.crowd;   // older stored choices have no crowd yet
      return c;
    }
    const v1 = JSON.parse(localStorage.getItem('vuurwerk-achtergrond-v1') || 'null');   // carry over v1's choice once
    if (v1) { c.time = V1_TIME[v1.tijd] ?? c.time; c.place = V1_PLACE[v1.plaats] ?? c.place; }
  } catch { /* defaults */ }
  return c;
}
export function saveScene(c: SceneChoice): void {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(c)); } catch { /* private mode */ }
}

export const hasWater = (p: Place): boolean => p === 'lake' || p === 'sea' || p === 'coast';

interface Palette {
  sky: string[]; water: string[]; forest: string[]; city: string[]; sand: string; windows: boolean;
  silhouette: Partial<Record<Place, string>> & { lake: string };
}
const PALETTES: Record<TimeOfDay, Palette> = {
  night: {
    sky: ['#02030a', '#0d1633'], water: ['#0a1229', '#02040a'], forest: ['#06140a', '#010402'], city: ['#0b0e1a', '#03040a'],
    sand: '#1a1a22', windows: true, silhouette: { forest: '#020b06', city: '#05070f', lake: '#010206', coast: '#010206' },
  },
  dusk: {
    sky: ['#1b1f4a', '#7a3b6e', '#f08a4b'], water: ['#6b4570', '#1c1a3a'], forest: ['#1f2a1d', '#0a120a'], city: ['#2c2640', '#120f20'],
    sand: '#4a3a4a', windows: true, silhouette: { forest: '#101a12', city: '#1a1428', lake: '#120c1c', coast: '#120c1c' },
  },
  day: {
    sky: ['#3b8fe0', '#bfe3ff'], water: ['#3a86be', '#17527f'], forest: ['#4a8a3a', '#2a5a26'], city: ['#6a6f7a', '#454a55'],
    sand: '#e2cf9c', windows: false, silhouette: { forest: '#1f5226', city: '#8a93a3', lake: '#3e6b47', coast: '#7a6a55' },
  },
};
/** Colour of things far away (haze). */
const HAZE: Record<TimeOfDay, string> = { night: '#1a2750', dusk: '#c8688a', day: '#a9cdea' };

const hexRgb = (h: string) => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
const mix = (a: string, b: string, t: number) => {
  const x = hexRgb(a), y = hexRgb(b);
  return '#' + x.map((q, i) => Math.round(q + (y[i] - q) * t).toString(16).padStart(2, '0')).join('');
};

type Ctx = CanvasRenderingContext2D;

export class Scene {
  readonly back = document.createElement('canvas');
  readonly front = document.createElement('canvas');
  /** A band of haze just above the horizon, as wide as the screen and seamless, slid sideways while drawing. */
  readonly mist = document.createElement('canvas');
  /** Twinkling lights drawn every frame on top of the scene. */
  glints: Glint[] = [];

  build(v: Viewport, choice: SceneChoice): void {
    const { w: W, h: H, horizon: HZ, dpr } = v;
    for (const c of [this.back, this.front]) { c.width = Math.round(W * dpr); c.height = Math.round(H * dpr); }
    const b = this.back.getContext('2d')!, f = this.front.getContext('2d')!;
    b.setTransform(dpr, 0, 0, dpr, 0, 0); f.setTransform(dpr, 0, 0, dpr, 0, 0);
    const { time, place: P } = choice, pal = PALETTES[time], r = seeded(7);
    const sil = pal.silhouette[P] ?? pal.silhouette.lake, haze = HAZE[time];
    const night = time === 'night', dusk = time === 'dusk', day = time === 'day';

    let g = b.createLinearGradient(0, 0, 0, HZ);
    pal.sky.forEach((c, i) => g.addColorStop(i / (pal.sky.length - 1), c));
    b.fillStyle = g; b.fillRect(0, 0, W, HZ);
    if (!day) {   // stars
      const n = night ? 170 : 40;
      for (let i = 0; i < n; i++) {
        const x = r() * W, y = r() * HZ * (night ? 0.85 : 0.4), a = (0.3 + r() * 0.7) * (night ? 1 : 0.5), z = r() < 0.1 ? 2 : 1;
        b.fillStyle = `rgba(255,255,255,${a})`; b.fillRect(x, y, z, z);
      }
    }
    if (night) {   // moon
      b.fillStyle = 'rgba(244,241,222,.1)'; b.beginPath(); b.arc(W * 0.82, HZ * 0.16, 42, 0, 7); b.fill();
      b.fillStyle = '#f4f1de'; b.beginPath(); b.arc(W * 0.82, HZ * 0.16, 18, 0, 7); b.fill();
    }
    if (dusk) {
      const z = b.createRadialGradient(W * 0.25, HZ, 4, W * 0.25, HZ, 150);
      z.addColorStop(0, 'rgba(255,220,150,.9)'); z.addColorStop(1, 'rgba(255,160,90,0)');
      b.fillStyle = z; b.fillRect(0, HZ - 160, W, 160);
    }
    if (day) {   // sun and clouds
      const z = b.createRadialGradient(W * 0.8, HZ * 0.18, 4, W * 0.8, HZ * 0.18, 90);
      z.addColorStop(0, 'rgba(255,250,210,1)'); z.addColorStop(0.3, 'rgba(255,246,200,.8)'); z.addColorStop(1, 'rgba(255,246,200,0)');
      b.fillStyle = z; b.fillRect(W * 0.8 - 90, HZ * 0.18 - 90, 180, 180);
      for (let i = 0; i < 6; i++) {
        const cx = r() * W, cy = HZ * (0.1 + r() * 0.35); b.fillStyle = 'rgba(255,255,255,.85)';
        for (let k = 0; k < 5; k++) { b.beginPath(); b.ellipse(cx + k * 22, cy + (k % 2) * -6, 30 + r() * 14, 14 + r() * 6, 0, 0, 7); b.fill(); }
      }
    }
    const lightX = night ? W * 0.82 : dusk ? W * 0.25 : W * 0.8;   // where the moon or sun is
    const glitter = night ? '244,241,222' : dusk ? '255,190,120' : '255,255,255';

    // --- far away (behind the fireworks) ---
    if (P === 'lake') { hills(b, v, HZ, HZ * 0.24, mix(sil, haze, 0.7), r); hills(b, v, HZ, HZ * 0.13, mix(sil, haze, 0.4), r); }
    if (P === 'forest') {
      for (let x = -5; x < W + 10; x += 6 + r() * 8) pine(b, x, HZ - r() * 4, HZ * (0.05 + r() * 0.06), mix(sil, haze, 0.65));
      for (let x = -5; x < W + 10; x += 10 + r() * 12) pine(b, x, HZ - r() * 3, HZ * (0.07 + r() * 0.1), mix(sil, haze, 0.35));
    }
    if (P === 'sea') {   // ship on the horizon
      const sx = W * 0.68; b.fillStyle = mix(sil, haze, 0.3);
      b.beginPath(); b.moveTo(sx - 28, HZ - 7); b.lineTo(sx + 30, HZ - 7); b.lineTo(sx + 22, HZ); b.lineTo(sx - 22, HZ); b.fill();
      b.fillRect(sx - 8, HZ - 16, 16, 9); b.fillRect(sx + 10, HZ - 26, 2, 19);
      if (!day) {
        b.fillStyle = 'rgba(255,214,128,.9)'; for (const d of [-5, 0, 5]) b.fillRect(sx + d - 1, HZ - 13, 2, 2);
        b.fillStyle = '#ff5050'; b.fillRect(sx + 10, HZ - 28, 2, 2);
      }
    }
    if (P === 'coast') {
      hills(b, v, HZ, HZ * 0.14, mix(sil, haze, 0.6), r);
      const x = W * 0.58; b.fillStyle = mix(sil, haze, 0.25);
      poly(b, [[x - 18, HZ + 2], [x - 10, HZ - 40], [x - 2, HZ - 58], [x + 6, HZ - 34], [x + 16, HZ + 2]]);
    }
    if (P === 'city') {
      skyline(b, v, mix(sil, haze, 0.55), 0.05, 0.2, pal.windows ? 0.15 : 0, r);
      const gl = b.createLinearGradient(0, HZ - HZ * 0.35, 0, HZ);
      gl.addColorStop(0, 'rgba(255,170,90,0)'); gl.addColorStop(1, `rgba(255,170,90,${night ? 0.28 : dusk ? 0.15 : 0})`);
      b.fillStyle = gl; b.fillRect(0, HZ - HZ * 0.35, W, HZ * 0.35);
    }
    const hr = hexRgb(haze).join(','), hz = b.createLinearGradient(0, HZ - HZ * 0.25, 0, HZ);   // haze above the horizon
    hz.addColorStop(0, `rgba(${hr},0)`); hz.addColorStop(1, `rgba(${hr},${day ? 0.5 : dusk ? 0.4 : 0.3})`);
    b.fillStyle = hz; b.fillRect(0, HZ - HZ * 0.25, W, HZ * 0.25);

    const ground = P === 'forest' ? pal.forest : P === 'city' ? pal.city : pal.water;
    g = b.createLinearGradient(0, HZ, 0, H); g.addColorStop(0, ground[0]); g.addColorStop(1, ground[1]);
    b.fillStyle = g; b.fillRect(0, HZ, W, H - HZ);
    if (hasWater(P)) {
      for (let i = 0; i < 70; i++) { b.fillStyle = `rgba(255,255,255,${0.04 + r() * 0.06})`; b.fillRect(r() * W, HZ + 4 + r() * (H - HZ - 4), 20 + r() * 90, 1.2); }
      for (let i = 0; i < 28; i++) {   // light streak of moon or sun on the water
        const t = i / 28, y = HZ + 3 + t * (H - HZ - 3), w = 4 + t * 70 * r();
        b.fillStyle = `rgba(${glitter},${0.35 * (1 - t * 0.6)})`; b.fillRect(lightX - w / 2 + (r() - 0.5) * 14 * t, y, w, 1.5 + t);
      }
      if (P === 'sea') for (let i = 0; i < 110; i++) {
        const t = r() * r(), y = HZ + 3 + t * (H - HZ - 3);
        b.fillStyle = `rgba(${day ? '255,255,255' : '200,220,255'},${0.05 + t * 0.12})`; b.fillRect(r() * W, y, 10 + t * 170, 1 + t * 2.2);
      }
    }

    // --- close by (in front of the fireworks) ---
    f.fillStyle = sil;
    if (P === 'lake') {
      f.beginPath(); f.moveTo(0, HZ);
      for (let x = 0; x <= W; x += 20) f.lineTo(x, HZ - 6 - 10 * Math.abs(Math.sin(x / 130)) - 6 * Math.sin(x / 37 + 1));
      f.lineTo(W, HZ); f.fill(); f.fillRect(0, HZ - 3, W, 3);
      f.strokeStyle = sil; f.lineWidth = 1.2;   // reeds
      for (let i = 0; i < 60; i++) { const x = r() * W, h = 8 + r() * 14; f.beginPath(); f.moveTo(x, HZ - 3); f.lineTo(x + (r() - 0.5) * 6, HZ - 3 - h); f.stroke(); }
      for (const [x, h] of [[0.04, 0.34], [0.09, 0.24], [0.95, 0.3], [0.9, 0.2]]) pine(f, W * x, HZ + 2, HZ * h, sil);
    }
    if (P === 'forest') {
      for (let x = -10; x < W + 20; x += 14 + r() * 18) pine(f, x, HZ + 4, HZ * (0.12 + r() * 0.22), sil);
      f.fillRect(0, HZ - 4, W, 8);
      pine(f, W * 0.05, HZ + (H - HZ) * 0.5, HZ * 0.7, sil); pine(f, W * 0.95, HZ + (H - HZ) * 0.6, HZ * 0.62, sil);
      if (!day) for (let i = 0; i < 28; i++) {   // fireflies
        const x = r() * W, y = HZ + 6 + r() * (H - HZ - 30), z = f.createRadialGradient(x, y, 0, x, y, 7);
        z.addColorStop(0, 'rgba(220,255,140,.9)'); z.addColorStop(1, 'rgba(220,255,140,0)'); f.fillStyle = z; f.fillRect(x - 7, y - 7, 14, 14);
      }
    }
    if (P === 'sea') {
      f.fillStyle = 'rgba(255,255,255,.1)'; f.fillRect(0, HZ - 1, W, 2);
      f.fillStyle = `rgba(${hexRgb(pal.water[1]).join(',')},.65)`; f.beginPath(); f.moveTo(0, H);
      for (let x = 0; x <= W; x += 10) f.lineTo(x, H - H * 0.045 + Math.sin(x / 55) * 6 + Math.sin(x / 23) * 2);
      f.lineTo(W, H); f.fill();
    }
    if (P === 'coast') coast(f, v, sil, pal.sand, day, r);
    if (P === 'city') {
      skyline(f, v, sil, 0.06, 0.3, pal.windows ? 0.35 : 0, r);
      const tx = W * 0.72; f.fillStyle = sil;   // radio mast
      f.fillRect(tx - 1.5, HZ - HZ * 0.42, 3, HZ * 0.42); f.fillRect(tx - 6, HZ - HZ * 0.3, 12, 6);
      f.fillStyle = '#ff5050'; f.fillRect(tx - 1.5, HZ - HZ * 0.42 - 3, 3, 3);
      for (let x = 60; x < W; x += 160) {   // street lights
        const y0 = HZ + (H - HZ) * 0.35; f.strokeStyle = mix(sil, '#808080', 0.25); f.lineWidth = 2;
        f.beginPath(); f.moveTo(x, y0 + 50); f.lineTo(x, y0); f.stroke();
        if (!day) {
          const z = f.createRadialGradient(x, y0, 0, x, y0, 38);
          z.addColorStop(0, 'rgba(255,214,128,.7)'); z.addColorStop(1, 'rgba(255,214,128,0)'); f.fillStyle = z; f.fillRect(x - 38, y0 - 38, 76, 76);
        }
      }
    }

    // Lights on the far shore, and their streaks in the water.
    if ((P === 'lake' || P === 'coast') && !day) {
      for (let i = 0; i < 26; i++) {
        const x = r() * W, a = 0.5 + r() * 0.5;
        if (P === 'coast' && x < W * 0.3) continue;   // behind the cliff
        b.fillStyle = `rgba(255,${190 + Math.round(r() * 40)},120,${a})`; b.fillRect(x, HZ - 2 - r() * 2, 1.6, 1.6);
        b.fillStyle = `rgba(255,200,120,${a * 0.25})`; b.fillRect(x - 0.3, HZ + 2, 1.2, 6 + r() * 14);
      }
    }

    // Haze band: soft ellipses that wrap round, so it can slide forever.
    const mh = Math.max(4, Math.round(HZ * 0.14));
    this.mist.width = Math.round(W * dpr); this.mist.height = Math.round(mh * dpr);
    const m = this.mist.getContext('2d')!;
    m.setTransform(dpr, 0, 0, dpr, 0, 0);
    for (let i = 0; i < 18; i++) {
      const x = r() * W, y = mh * (0.45 + r() * 0.3), rx = W * (0.08 + r() * 0.12), ry = mh * (0.18 + r() * 0.2);
      for (const dx of [-W, 0, W]) {
        const z = m.createRadialGradient(x + dx, y, 0, x + dx, y, rx);
        z.addColorStop(0, `rgba(${hexRgb(haze).join(',')},.5)`); z.addColorStop(1, `rgba(${hexRgb(haze).join(',')},0)`);
        m.save(); m.translate(x + dx, y); m.scale(1, ry / rx); m.translate(-(x + dx), -y);
        m.fillStyle = z; m.fillRect(x + dx - rx, y - rx, rx * 2, rx * 2); m.restore();
      }
    }

    this.glints = [];
    if (choice.crowd) crowd(f, v, day ? '#2b2e38' : mix(sil, '#000000', 0.35), !day, r, this.glints);
  }
}

/** An audience seen from behind: heads and shoulders, some raised phones and glow sticks. */
function crowd(f: Ctx, v: Viewport, colour: string, lights: boolean, r: Rng, glints: Glint[]): void {
  const { w: W, h: H } = v, k = Math.min(1.3, Math.max(0.6, H / 900));
  f.fillStyle = colour; f.strokeStyle = colour; f.lineCap = 'round';
  for (const row of [0, 1]) {
    const base = H - (row ? 2 : 26) * k;
    for (let x = -10 + r() * 8; x < W + 10; x += (row ? 15 : 13) * k + r() * 12 * k) {
      const hr = (row ? 11 : 8) * k * (0.85 + r() * 0.3), y = base - r() * 6 * k - hr * 2.2;
      f.beginPath(); f.arc(x, y, hr, 0, 7); f.fill();
      f.beginPath(); f.ellipse(x, y + hr * 2.4, hr * 2.1, hr * 1.5, 0, Math.PI, 0); f.fill();
      f.fillRect(x - hr * 2.1, y + hr * 2.4, hr * 4.2, H);
      const roll = r();
      if (roll < 0.1) {   // raised phone
        const px = x + (r() - 0.5) * hr * 3, py = y - hr * 2.6;
        f.lineWidth = 2.2 * k; f.beginPath(); f.moveTo(x + (px > x ? hr : -hr), y + hr * 2); f.lineTo(px, py + 4 * k); f.stroke();
        f.fillRect(px - 3.5 * k, py - 6 * k, 7 * k, 11 * k);
        if (lights) glints.push({ x: px, y: py - k, hue: 210, size: 6 * k, phase: r() * 7 });
      } else if (roll < 0.15 && lights) {   // glow stick
        glints.push({ x: x + (r() - 0.5) * hr * 2, y: y - hr * 1.8, hue: [130, 320, 190, 55][Math.floor(r() * 4)], size: 6 * k, phase: r() * 7 });
      }
    }
  }
}

function poly(c: Ctx, pts: number[][]): void {
  c.beginPath(); pts.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y))); c.fill();
}

/** Hills or mountains along the horizon. */
function hills(c: Ctx, v: Viewport, y0: number, amp: number, colour: string, r: Rng): void {
  const p1 = r() * 9, p2 = r() * 9, f1 = 0.004 + r() * 0.004, f2 = 0.013 + r() * 0.01;
  c.fillStyle = colour; c.beginPath(); c.moveTo(0, y0);
  for (let x = 0; x <= v.w; x += 8) c.lineTo(x, y0 - amp * (0.35 + 0.45 * Math.abs(Math.sin(x * f1 + p1)) + 0.2 * Math.sin(x * f2 + p2)));
  c.lineTo(v.w, y0); c.fill();
}

/** Pine tree of five layers. */
function pine(c: Ctx, x: number, yb: number, h: number, colour: string): void {
  const w = h * 0.34; c.fillStyle = colour;
  for (let k = 0; k < 5; k++) {
    const yk = yb - k * h * 0.17, wk = w * (1 - k * 0.17);
    c.beginPath(); c.moveTo(x - wk, yk); c.lineTo(x, yk - h * 0.3); c.lineTo(x + wk, yk); c.fill();
  }
  c.fillRect(x - w * 0.05, yb, w * 0.1, h * 0.05);
}

/** Row of buildings with stepped tops, antennas and lit windows. */
function skyline(c: Ctx, v: Viewport, colour: string, hmin: number, hmax: number, windows: number, r: Rng): void {
  const HZ = v.horizon;
  for (let x = -5; x < v.w;) {
    const w = 22 + r() * 38, h = HZ * (hmin + r() * (hmax - hmin));
    c.fillStyle = colour; c.fillRect(x, HZ - h, w, h + 2);
    if (r() < 0.35) c.fillRect(x + w * 0.2, HZ - h - h * 0.12, w * 0.6, h * 0.12 + 1);
    if (r() < 0.2) c.fillRect(x + w / 2 - 1, HZ - h - 16, 2, 16);
    if (windows) for (let wy = HZ - h + 6; wy < HZ - 6; wy += 9) for (let wx = x + 4; wx < x + w - 6; wx += 8) {
      if (r() < windows) { c.fillStyle = `rgba(255,214,128,${0.45 + r() * 0.45})`; c.fillRect(wx, wy, 3, 4); }
    }
    x += w + r() * 3;
  }
}

/** Cliff with a lighthouse, rocks in the water, a beach with foam, and gulls by day. */
function coast(f: Ctx, v: Viewport, sil: string, sand: string, day: boolean, r: Rng): void {
  const { w: W, h: H, horizon: HZ } = v;
  poly(f, [[0, HZ * 0.62], [W * 0.07, HZ * 0.66], [W * 0.13, HZ * 0.8], [W * 0.2, HZ], [W * 0.26, HZ + 4], [0, HZ + 4]]);
  for (const [x, z] of [[0.27, 6], [0.31, 4], [0.24, 3]]) { f.beginPath(); f.ellipse(W * x, HZ + 3, 14 + z * 3, 5 + z, 0, 0, 7); f.fill(); }
  const lx = W * 0.06, ly = HZ * 0.62;
  if (!day) {   // light beam
    const st = f.createLinearGradient(lx, 0, W * 0.75, 0);
    st.addColorStop(0, 'rgba(255,233,168,.3)'); st.addColorStop(1, 'rgba(255,233,168,0)'); f.fillStyle = st;
    poly(f, [[lx, ly - 52], [W * 0.75, ly - 100], [W * 0.75, ly - 12]]);
  }
  f.fillStyle = day ? '#f2f2f2' : sil; f.fillRect(lx - 7, ly - 46, 14, 46);
  f.fillStyle = day ? '#c0392b' : sil; f.fillRect(lx - 9, ly - 54, 18, 8);
  if (!day) {
    const z = f.createRadialGradient(lx, ly - 50, 1, lx, ly - 50, 40);
    z.addColorStop(0, 'rgba(255,233,168,.95)'); z.addColorStop(1, 'rgba(255,233,168,0)'); f.fillStyle = z; f.fillRect(lx - 40, ly - 90, 80, 80);
  }
  f.fillStyle = sand; f.beginPath(); f.moveTo(W * 0.5, H); f.quadraticCurveTo(W * 0.8, H * 0.9, W, H * 0.88); f.lineTo(W, H); f.fill();
  f.strokeStyle = 'rgba(255,255,255,.55)'; f.lineWidth = 2; f.beginPath();   // foam line of the waves
  for (let t = 0; t <= 1.001; t += 0.04) {
    const u = 1 - t, x = u * u * W * 0.5 + 2 * u * t * W * 0.8 + t * t * W;
    const y = u * u * H + 2 * u * t * H * 0.9 + t * t * H * 0.88 + Math.sin(t * 40) * 1.5;
    if (t) f.lineTo(x, y); else f.moveTo(x, y);
  }
  f.stroke();
  if (day) {   // gulls
    f.strokeStyle = '#fff'; f.lineWidth = 2;
    for (let i = 0; i < 5; i++) {
      const x = W * (0.2 + r() * 0.7), y = HZ * (0.15 + r() * 0.3);
      f.beginPath(); f.moveTo(x - 8, y); f.quadraticCurveTo(x - 4, y - 6, x, y); f.quadraticCurveTo(x + 4, y - 6, x + 8, y); f.stroke();
    }
  }
}
