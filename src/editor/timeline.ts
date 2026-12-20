import { nl } from '../i18n/nl';
import { drawEffectIcon } from '../engine/preview';
import { COLOR_HUES, leadTime, type ColorId, type EffectId } from '../engine/shells';
import type { Song } from '../audio/music';
import { PEAKS_PER_SECOND } from '../audio/music';
import { snapToBeat } from '../show/bpm';
import { earliestBang, makeCue, maxBackShift, newId, type Cue } from '../show/model';
import { formatTime } from '../ui/time';
import type { Brush, EditorState } from './state';

/** Layout of the timeline, in CSS pixels. */
export const LABEL_W = 116;
const RULER_H = 26;
const MUSIC_H = 46;
const TRACK_H = 36;
/** Half the width of a single shot's block; a cake is as long as its shots plus this on both sides. */
const CHIP = 13;
const EDGE = 7;
const SNAP_PX = 10;

export interface TimelineHooks {
  position(): number;
  song(): Song | null;
  duration(): number;
  seek(ms: number): void;
  /** Plays one cue in the sky right now ("try it"). */
  preview(cue: Cue): void;
}

type Drag =
  | { kind: 'seek' }
  | { kind: 'pan'; x: number; scroll: number }
  | { kind: 'marquee'; x0: number; y0: number; x1: number; y1: number; base: Set<string> }
  | { kind: 'move'; x: number; y: number; anchor: Cue; orig: Map<string, { t: number; track: number }>; moved: boolean; copied: boolean; key: string }
  | { kind: 'resize'; cue: Cue; key: string; moved: boolean };

let gestures = 0;

/**
 * The timeline: a ruler, the song's waveform and one track per launch spot, drawn on a canvas.
 * Mouse: click a block to select and try it, drag to move (Alt: copy), drag its right edge to make a cake,
 * drag on empty space to select several, double-click a track to add a block, click the ruler to seek.
 */
export class Timeline {
  readonly el: HTMLElement;
  private readonly canvas = document.createElement('canvas');
  private readonly ctx = this.canvas.getContext('2d')!;
  private w = 0;
  private h = 0;
  private drag: Drag | null = null;
  private dropAt: { track: number; t: number } | null = null;
  private queued = false;
  private readonly icons = new Map<string, HTMLCanvasElement>();

  constructor(private readonly state: EditorState, private readonly hooks: TimelineHooks) {
    this.el = document.createElement('div');
    this.el.className = 'timeline';
    this.el.append(this.canvas);
    new ResizeObserver(() => this.resize()).observe(this.el);
    state.subscribe(() => this.render());

    const c = this.canvas;
    c.addEventListener('pointerdown', e => this.down(e));
    c.addEventListener('pointermove', e => this.move(e));
    c.addEventListener('pointerup', e => this.up(e));
    c.addEventListener('pointercancel', () => { this.drag = null; this.render(); });
    c.addEventListener('dblclick', e => this.doubleClick(e));
    c.addEventListener('wheel', e => this.wheel(e), { passive: false });
    c.addEventListener('dragover', e => this.dragOver(e));
    c.addEventListener('dragleave', () => { this.dropAt = null; this.render(); });
    c.addEventListener('drop', e => this.drop(e));
  }

  // ---- Geometry ----
  private get tracks() { return this.state.show.positions; }
  xOf(ms: number): number { return LABEL_W + ((ms - this.state.scrollMs) / 1000) * this.state.pxPerSec; }
  tOf(x: number): number { return this.state.scrollMs + ((x - LABEL_W) / this.state.pxPerSec) * 1000; }
  private trackTop(i: number): number { return RULER_H + MUSIC_H + i * TRACK_H; }
  private trackAt(y: number): number { return Math.floor((y - RULER_H - MUSIC_H) / TRACK_H); }
  private trackIndex(c: Cue): number { return Math.max(0, this.tracks.findIndex(p => p.id === c.positionId)); }
  private cueBox(c: Cue) {
    const x0 = this.xOf(c.t) - CHIP, x1 = this.xOf(c.t + (c.count - 1) * c.intervalMs) + CHIP, y = this.trackTop(this.trackIndex(c)) + 5;
    return { x0, x1, y0: y, y1: y + TRACK_H - 10 };
  }
  private hit(x: number, y: number): { cue: Cue; edge: boolean } | null {
    const cues = this.state.show.cues;
    for (let i = cues.length - 1; i >= 0; i--) {
      const b = this.cueBox(cues[i]);
      if (x >= b.x0 && x <= b.x1 && y >= b.y0 && y <= b.y1) return { cue: cues[i], edge: x >= b.x1 - EDGE };
    }
    return null;
  }
  private local(e: PointerEvent | MouseEvent | DragEvent) {
    const r = this.canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  /** Moves the view so `ms` is visible (used while playing). */
  follow(ms: number): void {
    const x = this.xOf(ms);
    if (x > this.w - 40 || x < LABEL_W) { this.state.scrollMs = Math.max(0, ms - ((this.w - LABEL_W) * 0.2 / this.state.pxPerSec) * 1000); }
  }

  /** Zooms around a time on screen. */
  zoom(factor: number, atX = (this.w + LABEL_W) / 2): void {
    const t = this.tOf(atX), s = this.state;
    s.pxPerSec = Math.min(Math.max(s.pxPerSec * factor, 6), 800);
    s.scrollMs = Math.max(0, t - ((atX - LABEL_W) / s.pxPerSec) * 1000);
    this.render();
  }

  /** Snaps a time to the beat or to other blocks, within a few pixels. */
  snap(t: number, ignore: Set<string>, off = false): number {
    const s = this.state, limit = (SNAP_PX / s.pxPerSec) * 1000;
    if (off || s.snap === 'off') return Math.round(t / 10) * 10;
    let best = t, d = limit;
    const consider = (v: number) => { if (Math.abs(v - t) < d) { d = Math.abs(v - t); best = v; } };
    if (s.snap === 'beat' && s.show.bpm) consider(snapToBeat(t, s.show.bpm, s.show.music?.offsetMs ?? 0));
    if (s.snap === 'cues') for (const c of s.show.cues) if (!ignore.has(c.id)) consider(c.t);
    consider(this.hooks.position());
    return Math.max(0, Math.round(best));
  }

  // ---- Mouse ----
  private down(e: PointerEvent): void {
    const { x, y } = this.local(e);
    this.canvas.setPointerCapture(e.pointerId);
    if (e.button === 1) { this.drag = { kind: 'pan', x, scroll: this.state.scrollMs }; return; }
    if (e.button !== 0) return;
    if (y < RULER_H || (y < RULER_H + MUSIC_H && x > LABEL_W)) {
      this.drag = { kind: 'seek' }; this.hooks.seek(Math.max(0, this.tOf(x))); return;
    }
    const hit = this.hit(x, y), s = this.state;
    if (!hit) {
      if (x < LABEL_W) return;
      this.drag = { kind: 'marquee', x0: x, y0: y, x1: x, y1: y, base: new Set(e.shiftKey ? s.selection : []) };
      if (!e.shiftKey) s.select([]);
      return;
    }
    const key = `g${++gestures}`;
    if (hit.edge && !e.shiftKey) {
      s.select([hit.cue.id]);
      this.drag = { kind: 'resize', cue: hit.cue, key, moved: false };
      return;
    }
    if (e.shiftKey && s.selection.has(hit.cue.id)) { s.selection.delete(hit.cue.id); s.notify(); return; }
    if (!s.selection.has(hit.cue.id)) s.select([hit.cue.id], e.shiftKey);
    const orig = new Map(s.selectedCues.map(c => [c.id, { t: c.t, track: this.trackIndex(c) }]));
    this.drag = { kind: 'move', x, y, anchor: hit.cue, orig, moved: false, copied: false, key };
  }

  private move(e: PointerEvent): void {
    const { x, y } = this.local(e), d = this.drag, s = this.state;
    if (!d) { this.hover(x, y); return; }
    if (d.kind === 'seek') { this.hooks.seek(Math.max(0, this.tOf(x))); return; }
    if (d.kind === 'pan') { s.scrollMs = Math.max(0, d.scroll - ((x - d.x) / s.pxPerSec) * 1000); this.render(); return; }
    if (d.kind === 'marquee') {
      d.x1 = x; d.y1 = y;
      const [ax, bx] = [Math.min(d.x0, x), Math.max(d.x0, x)], [ay, by] = [Math.min(d.y0, y), Math.max(d.y0, y)];
      const inside = s.show.cues.filter(c => { const b = this.cueBox(c); return b.x1 >= ax && b.x0 <= bx && b.y1 >= ay && b.y0 <= by; });
      s.select([...d.base, ...inside.map(c => c.id)]);
      return;
    }
    if (d.kind === 'resize') {
      const c = d.cue, end = Math.max(c.t, this.tOf(x - CHIP + 2));
      const count = Math.min(50, Math.max(1, Math.round((end - c.t) / c.intervalMs) + 1));
      if (count !== c.count) { d.moved = true; s.change(() => { c.count = count; }, d.key, true); }
      return;
    }
    // Move (or copy with Alt) the selection.
    if (!d.moved && Math.hypot(x - d.x, y - d.y) < 3) return;
    if (!d.moved && e.altKey) {
      s.change(show => {
        // The copies move; the originals stay where they were.
        const ids = [...d.orig.keys()];
        const copies = ids.map(id => ({ ...structuredClone(show.cues.find(c => c.id === id)!), id: newId() }));
        d.orig = new Map(copies.map((c, i) => [c.id, d.orig.get(ids[i])!]));
        d.anchor = copies[ids.indexOf(d.anchor.id)];
        show.cues.push(...copies);
        s.selection.clear(); for (const c of copies) s.selection.add(c.id);
      }, d.key, true);
      d.copied = true;
    }
    d.moved = true;
    const a = d.orig.get(d.anchor.id)!;
    const dt = this.snap(a.t + ((x - d.x) / s.pxPerSec) * 1000, new Set(d.orig.keys()), e.altKey && !d.copied) - a.t;
    const moving = s.show.cues.filter(c => d.orig.has(c.id)).map(c => ({ t: d.orig.get(c.id)!.t, effect: c.effect, target: c.target }));
    const shift = Math.max(dt, Math.min(0, maxBackShift(moving))), dTrack = Math.round((y - d.y) / TRACK_H), n = this.tracks.length;
    s.change(show => {
      for (const c of show.cues) {
        const o = d.orig.get(c.id);
        if (!o) continue;
        c.t = Math.round(o.t + shift);
        c.positionId = this.tracks[Math.min(n - 1, Math.max(0, o.track + dTrack))].id;
      }
    }, d.key, true);
  }

  private up(e: PointerEvent): void {
    const d = this.drag;
    this.drag = null;
    if (d?.kind === 'move' && !d.moved) {
      if (!e.shiftKey) this.state.select([d.anchor.id]);
      this.hooks.preview(d.anchor);
    }
    if (d?.kind === 'resize' && !d.moved) this.hooks.preview(d.cue);
    this.render();
  }

  private hover(x: number, y: number): void {
    const hit = this.hit(x, y);
    this.canvas.style.cursor = hit ? (hit.edge ? 'ew-resize' : 'grab') : y < RULER_H + MUSIC_H && x > LABEL_W ? 'text' : 'default';
  }

  private doubleClick(e: MouseEvent): void {
    const { x, y } = this.local(e), track = this.trackAt(y);
    if (x < LABEL_W || track < 0 || track >= this.tracks.length || this.hit(x, y)) return;
    this.addCue(this.state.brush, track, this.snap(this.tOf(x), new Set()));
  }

  /** Adds a block with the brush's effect on a track; it bursts right above its launch spot. */
  addCue(b: Partial<Brush>, track: number, t: number): Cue {
    const s = this.state, p = this.tracks[track], brush = { ...s.brush, ...b };
    const cue = makeCue({ positionId: p.id, t, target: { y: 0.22 + Math.random() * 0.2 }, effect: brush.effect, color: brush.color, size: brush.size });
    cue.count = brush.count; cue.intervalMs = brush.intervalMs; cue.fan = brush.fan;
    cue.t = Math.max(cue.t, earliestBang(cue));
    s.change(show => { show.cues.push(cue); });
    s.select([cue.id]);
    this.hooks.preview(cue);
    return cue;
  }

  private wheel(e: WheelEvent): void {
    e.preventDefault();
    const { x } = this.local(e), s = this.state;
    if (e.ctrlKey || e.metaKey) { this.zoom(Math.exp(-e.deltaY * 0.004), x); return; }
    const d = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
    s.scrollMs = Math.max(0, s.scrollMs + (d / s.pxPerSec) * 1000);
    this.render();
  }

  private dragOver(e: DragEvent): void {
    if (!e.dataTransfer?.types.includes(DRAG_TYPE)) return;
    e.preventDefault();
    const { x, y } = this.local(e), track = this.trackAt(y);
    this.dropAt = track >= 0 && track < this.tracks.length && x > LABEL_W ? { track, t: this.snap(this.tOf(x), new Set()) } : null;
    e.dataTransfer.dropEffect = this.dropAt ? 'copy' : 'none';
    this.render();
  }

  private drop(e: DragEvent): void {
    e.preventDefault();
    const at = this.dropAt, data = e.dataTransfer?.getData(DRAG_TYPE);
    this.dropAt = null;
    if (!at || !data) { this.render(); return; }
    this.addCue(JSON.parse(data) as Partial<Brush>, at.track, at.t);
  }

  // ---- Drawing ----
  private resize(): void {
    const r = this.el.getBoundingClientRect(), dpr = Math.min(devicePixelRatio || 1, 2);
    this.w = r.width;
    this.h = Math.max(r.height, RULER_H + MUSIC_H + this.tracks.length * TRACK_H + 8);
    this.canvas.width = Math.round(this.w * dpr); this.canvas.height = Math.round(this.h * dpr);
    this.canvas.style.height = `${this.h}px`;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.draw();
  }

  /** Redraws on the next frame. */
  render(): void {
    if (this.queued) return;
    this.queued = true;
    requestAnimationFrame(() => { this.queued = false; this.draw(); });
  }

  private draw(): void {
    const c = this.ctx, s = this.state, W = this.w, H = this.h;
    if (!W) return;
    c.clearRect(0, 0, W, H);
    c.fillStyle = '#080c1f'; c.fillRect(0, 0, W, H);
    c.font = '11px system-ui, sans-serif'; c.textBaseline = 'middle';

    // Track rows.
    this.tracks.forEach((_, i) => {
      const y = this.trackTop(i);
      c.fillStyle = i % 2 ? '#0b1027' : '#0d1330'; c.fillRect(LABEL_W, y, W - LABEL_W, TRACK_H);
    });

    // Grid: beats (and bars) when the tempo is known, otherwise the ruler's steps.
    const end = this.tOf(W), start = Math.max(0, this.tOf(LABEL_W)), gridTop = RULER_H, gridH = H - RULER_H;
    const bpm = s.show.bpm, off = s.show.music?.offsetMs ?? 0;
    if (bpm) {
      const beat = 60000 / bpm, beatPx = (beat / 1000) * s.pxPerSec;
      const every = beatPx >= 7 ? 1 : beatPx * 4 >= 7 ? 4 : 16;
      for (let k = Math.ceil((start - off) / beat / every) * every; k * beat + off <= end; k += every) {
        const x = Math.round(this.xOf(k * beat + off)) + 0.5;
        c.fillStyle = k % 4 === 0 ? 'rgba(140,160,255,0.16)' : 'rgba(140,160,255,0.07)';
        c.fillRect(x, gridTop, 1, gridH);
      }
    }
    const step = [0.1, 0.25, 0.5, 1, 2, 5, 10, 15, 30, 60, 120].find(v => v * s.pxPerSec >= 70) ?? 120;
    c.fillStyle = '#0a0f26'; c.fillRect(LABEL_W, 0, W - LABEL_W, RULER_H);
    for (let t = Math.floor(start / 1000 / step) * step; t * 1000 <= end; t += step) {
      const x = Math.round(this.xOf(t * 1000)) + 0.5;
      if (x < LABEL_W) continue;
      c.fillStyle = 'rgba(160,175,240,0.5)'; c.fillRect(x, RULER_H - 8, 1, 8);
      if (!bpm) { c.fillStyle = 'rgba(140,160,255,0.06)'; c.fillRect(x, gridTop, 1, gridH); }
      c.fillStyle = '#8e99c8';
      c.fillText(step < 1 ? `${t.toFixed(step < 0.5 ? 2 : 1)}s` : formatTime(t * 1000), x + 4, RULER_H / 2 - 1);
    }
    // End of the show.
    const dur = this.hooks.duration(), xe = this.xOf(dur);
    if (xe < W) { c.fillStyle = 'rgba(0,0,0,0.35)'; c.fillRect(Math.max(xe, LABEL_W), RULER_H, W, H); }

    this.drawMusic();
    for (const cue of s.show.cues) this.drawCue(cue);

    // Drop preview.
    if (this.dropAt) {
      const x = this.xOf(this.dropAt.t), y = this.trackTop(this.dropAt.track);
      c.strokeStyle = '#ffb84d'; c.setLineDash([4, 3]); c.strokeRect(x - CHIP, y + 5, CHIP * 2, TRACK_H - 10); c.setLineDash([]);
    }
    // Selection rectangle.
    const d = this.drag;
    if (d?.kind === 'marquee') {
      c.fillStyle = 'rgba(255,184,77,0.10)'; c.strokeStyle = 'rgba(255,184,77,0.8)';
      c.fillRect(d.x0, d.y0, d.x1 - d.x0, d.y1 - d.y0); c.strokeRect(d.x0 + 0.5, d.y0 + 0.5, d.x1 - d.x0, d.y1 - d.y0);
    }

    // Labels column (drawn last so blocks scroll under it).
    c.fillStyle = '#070b1c'; c.fillRect(0, 0, LABEL_W, H);
    c.fillStyle = 'rgba(120,140,220,0.22)'; c.fillRect(LABEL_W - 1, 0, 1, H); c.fillRect(0, RULER_H + MUSIC_H - 1, W, 1);
    c.fillStyle = '#8e99c8'; c.fillText(nl.editor.musicLane, 12, RULER_H + MUSIC_H / 2);
    this.tracks.forEach((p, i) => {
      const y = this.trackTop(i);
      c.fillStyle = '#eaeeff'; c.fillText(p.name, 12, y + TRACK_H / 2);
      c.fillStyle = 'rgba(120,140,220,0.12)'; c.fillRect(0, y + TRACK_H - 1, W, 1);
    });

    // Playhead.
    const px = Math.round(this.xOf(this.hooks.position())) + 0.5;
    if (px >= LABEL_W && px <= W) {
      c.fillStyle = '#ff5c6c'; c.fillRect(px - 0.5, 0, 2, H);
      c.beginPath(); c.moveTo(px - 6, 0); c.lineTo(px + 7, 0); c.lineTo(px + 0.5, 9); c.fill();
    }
  }

  private drawMusic(): void {
    const c = this.ctx, song = this.hooks.song(), y0 = RULER_H, mid = y0 + MUSIC_H / 2;
    if (!song) return;
    const off = this.state.show.music?.offsetMs ?? 0, p = song.peaks;
    c.fillStyle = 'rgba(120,200,255,0.55)';
    for (let x = LABEL_W; x < this.w; x++) {
      const t0 = this.tOf(x) - off, t1 = this.tOf(x + 1) - off;
      if (t1 < 0 || t0 > song.duration) continue;
      const i0 = Math.max(0, Math.floor((t0 / 1000) * PEAKS_PER_SECOND)), i1 = Math.min(p.length, Math.ceil((t1 / 1000) * PEAKS_PER_SECOND));
      let m = 0; for (let i = i0; i < Math.max(i1, i0 + 1) && i < p.length; i++) if (p[i] > m) m = p[i];
      const a = Math.max(1, m * (MUSIC_H / 2 - 5));
      c.fillRect(x, mid - a, 1, a * 2);
    }
  }

  private drawCue(cue: Cue): void {
    const c = this.ctx, b = this.cueBox(cue), sel = this.state.selection.has(cue.id);
    if (b.x1 < LABEL_W || b.x0 > this.w) return;
    const hue = COLOR_HUES[cue.color], col = (a: number) => (hue === null || hue < 0 ? `rgba(255,255,255,${a})` : `hsla(${hue},95%,60%,${a})`);
    const mid = (b.y0 + b.y1) / 2;
    // Tail back to the launch: the rocket is in the air during this time.
    const xl = this.xOf(cue.t - leadTime(cue.effect, cue.target.y) * 1000);
    c.fillStyle = col(0.25); c.fillRect(xl, mid - 1, b.x0 - xl, 2);
    c.beginPath(); c.arc(xl, mid, 2.5, 0, Math.PI * 2); c.fill();

    c.fillStyle = col(sel ? 0.42 : 0.24);
    roundRect(c, b.x0, b.y0, b.x1 - b.x0, b.y1 - b.y0, 6); c.fill();
    c.strokeStyle = sel ? '#fff' : col(0.75); c.lineWidth = sel ? 2 : 1;
    roundRect(c, b.x0 + 0.5, b.y0 + 0.5, b.x1 - b.x0 - 1, b.y1 - b.y0 - 1, 6); c.stroke(); c.lineWidth = 1;
    // One tick per shot, at the moment of the burst.
    c.fillStyle = col(0.95);
    for (let k = 0; k < cue.count; k++) c.fillRect(Math.round(this.xOf(cue.t + k * cue.intervalMs)) - 0.5, b.y0 + 3, 1.5, b.y1 - b.y0 - 6);
    // Effect picture.
    const s = b.y1 - b.y0 - 2;
    c.drawImage(this.icon(cue.effect, cue.color), b.x0 + 1, b.y0 + 1, s, s);
    if (cue.count > 1 && b.x1 - b.x0 > 60) { c.fillStyle = '#fff'; c.fillText(`×${cue.count}`, b.x0 + s + 4, mid); }
    if (b.x1 - b.x0 > 14) { c.fillStyle = col(0.9); c.fillRect(b.x1 - 4, mid - 5, 1.5, 10); }   // resize grip
  }

  private icon(effect: EffectId, color: ColorId): HTMLCanvasElement {
    const key = `${effect}|${color}`;
    let cv = this.icons.get(key);
    if (!cv) { cv = document.createElement('canvas'); drawEffectIcon(cv, effect, color, 2); this.icons.set(key, cv); }
    return cv;
  }
}

/** Data type of a block dragged from the effects panel. */
export const DRAG_TYPE = 'application/x-vuurwerk';

function roundRect(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  const rr = Math.min(r, w / 2, h / 2);
  c.beginPath();
  c.moveTo(x + rr, y); c.arcTo(x + w, y, x + w, y + h, rr); c.arcTo(x + w, y + h, x, y + h, rr);
  c.arcTo(x, y + h, x, y, rr); c.arcTo(x, y, x + w, y, rr); c.closePath();
}
