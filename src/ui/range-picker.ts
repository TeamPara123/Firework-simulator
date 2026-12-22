import { PEAKS_PER_SECOND, type Song } from '../audio/music';
import { COLOR_HUES } from '../engine/shells';
import { moveEnd, shiftRange, shotSpan, type Range, type VideoTimes } from '../export/range';
import { nl } from '../i18n/nl';
import type { Show } from '../show/model';
import { h } from './dom';
import { formatPrecise, formatTime } from './time';

const RULER_H = 20, LANE_H = 13, SONG_H = 30, GAP = 6;
/** Room beside the timeline for the handles at both ends. */
const PAD = 12;

type Grip = 'from' | 'to' | 'all';

/** The show on a small timeline, with two handles for the start and the end of the video. */
export class RangePicker {
  readonly el: HTMLElement;
  private readonly canvas = h('canvas');
  private readonly box: HTMLElement;
  private readonly handles: Record<'from' | 'to', HTMLElement>;
  private show: Show | null = null;
  private song: Song | null = null;
  private times: VideoTimes | null = null;
  private range: Range = { from: 0, to: 1000 };
  private drag: { grip: Grip; startT: number; start: Range } | null = null;

  constructor(private readonly changed: (r: Range) => void) {
    const handle = (end: 'from' | 'to') => {
      const el = h('div', { class: `range-handle ${end}`, role: 'slider', tabindex: 0, 'aria-label': nl.video[end] });
      el.addEventListener('keydown', e => {
        const step = { ArrowLeft: -100, ArrowDown: -100, ArrowRight: 100, ArrowUp: 100, PageDown: -5000, PageUp: 5000, Home: -Infinity, End: Infinity }[e.key];
        if (step === undefined || !this.times) return;
        e.preventDefault();
        this.set(moveEnd(this.range, end, this.range[end] + step * (e.shiftKey ? 10 : 1), this.times.whole));
      });
      return el;
    };
    this.handles = { from: handle('from'), to: handle('to') };
    this.box = h('div', { class: 'range-box' }, this.canvas, this.handles.from, this.handles.to);
    this.el = h('div', { class: 'range-picker' }, this.box);

    this.box.addEventListener('pointerdown', e => {
      if (!this.times || e.button !== 0) return;
      e.preventDefault();
      const t = this.tAt(e.clientX), r = this.range;
      let grip: Grip;
      if (e.target === this.handles.from) grip = 'from';
      else if (e.target === this.handles.to) grip = 'to';
      else if (t > r.from && t < r.to) grip = 'all';
      else grip = t <= r.from ? 'from' : 'to';   // a click outside brings the nearest end there
      if (grip !== 'all') {
        this.handles[grip].focus();
        if (e.target !== this.handles[grip]) this.set(moveEnd(r, grip, t, this.times.whole));
      }
      this.drag = { grip, startT: t, start: this.range };
      this.box.setPointerCapture(e.pointerId);
    });
    this.box.addEventListener('pointermove', e => {
      const d = this.drag;
      if (!d || !this.times) return;
      const by = this.tAt(e.clientX) - d.startT;
      this.set(d.grip === 'all' ? shiftRange(d.start, by, this.times.whole) : moveEnd(d.start, d.grip, d.start[d.grip] + by, this.times.whole));
    });
    const end = () => { this.drag = null; };
    this.box.addEventListener('pointerup', end);
    this.box.addEventListener('pointercancel', end);
    new ResizeObserver(() => this.draw()).observe(this.box);
  }

  load(show: Show, song: Song | null, times: VideoTimes, range: Range): void {
    this.show = show; this.song = song; this.times = times; this.drag = null;
    this.box.style.height = `${this.height}px`;
    this.set(range);
  }

  set(r: Range): void {
    this.range = r;
    const whole = this.times!.whole;
    for (const end of ['from', 'to'] as const) {
      const el = this.handles[end];
      el.style.left = `calc(${PAD}px + (100% - ${2 * PAD}px) * ${r[end] / whole.to})`;
      el.setAttribute('aria-valuemin', '0'); el.setAttribute('aria-valuemax', String(Math.round(whole.to / 100) / 10));
      el.setAttribute('aria-valuenow', String(Math.round(r[end] / 100) / 10)); el.setAttribute('aria-valuetext', formatPrecise(r[end]));
    }
    this.draw();
    this.changed(r);
  }

  private get height(): number {
    return RULER_H + (this.show?.positions.length ?? 0) * LANE_H + GAP + (this.song ? SONG_H + GAP : 0);
  }
  private tAt(clientX: number): number {
    const b = this.box.getBoundingClientRect();
    return ((clientX - b.left - PAD) / (b.width - 2 * PAD)) * this.times!.whole.to;
  }

  private draw(): void {
    const { times, show, song } = this, W = this.box.clientWidth, H = this.height;
    if (!times || !show || !W) return;
    const dpr = Math.min(devicePixelRatio || 1, 2), c = this.canvas.getContext('2d')!;
    this.canvas.width = Math.round(W * dpr); this.canvas.height = Math.round(H * dpr);
    c.scale(dpr, dpr);
    const inner = W - 2 * PAD, total = times.whole.to, x = (t: number) => PAD + (t / total) * inner;
    const lanesH = show.positions.length * LANE_H;

    // Ruler: a label about every 70 pixels.
    const step = [1, 2, 5, 10, 15, 30, 60, 120, 300, 600].find(s => ((s * 1000) / total) * inner >= 70) ?? 1200;
    c.font = '11px system-ui, sans-serif'; c.textBaseline = 'middle';
    for (let t = 0; t <= total; t += step * 1000) {
      c.fillStyle = 'rgba(120,140,220,0.22)'; c.fillRect(Math.round(x(t)), RULER_H - 5, 1, H - RULER_H + 5);
      const label = formatTime(t), w = c.measureText(label).width;
      c.fillStyle = '#8e99c8'; c.fillText(label, Math.min(x(t) + 3, W - w), RULER_H / 2 - 1);
    }

    // The stretch with fireworks, from the first launch to the last star.
    const fw = times.fireworks;
    if (fw) { c.fillStyle = 'rgba(255,184,77,0.12)'; c.fillRect(x(fw.from), RULER_H, x(fw.to) - x(fw.from), lanesH); }

    // Every shot on the lane of its launch spot: thin while it climbs, a fading bar while it burns, bright at the bang.
    const lane = new Map(show.positions.map((p, i) => [p.id, i]));
    for (const s of times.shots) {
      const hue = COLOR_HUES[s.cue.color], col = (a: number) => (hue === null || hue < 0 ? `rgba(255,255,255,${a})` : `hsla(${hue},95%,60%,${a})`);
      const y = RULER_H + (lane.get(s.cue.positionId) ?? 0) * LANE_H, span = shotSpan(s), xb = x(s.bang), xe = x(span.to);
      c.fillStyle = col(0.45); c.fillRect(x(span.from), y + LANE_H / 2 - 0.5, xb - x(span.from), 1);
      const g = c.createLinearGradient(xb, 0, Math.max(xe, xb + 1), 0);
      g.addColorStop(0, col(0.6)); g.addColorStop(1, col(0.08));
      c.fillStyle = g; c.fillRect(xb, y + 2, xe - xb, LANE_H - 4);
      c.fillStyle = col(1); c.fillRect(xb - 1, y + 1, 2, LANE_H - 2);
    }

    if (song) {
      const y0 = RULER_H + lanesH + GAP, mid = y0 + SONG_H / 2, off = show.music?.offsetMs ?? 0, p = song.peaks;
      c.fillStyle = 'rgba(120,200,255,0.5)';
      for (let px = PAD; px < W - PAD; px++) {
        const t0 = ((px - PAD) / inner) * total - off, t1 = t0 + total / inner;
        if (t1 < 0 || t0 > song.duration) continue;
        const i0 = Math.max(0, Math.floor((t0 / 1000) * PEAKS_PER_SECOND)), i1 = Math.max(i0 + 1, Math.ceil((t1 / 1000) * PEAKS_PER_SECOND));
        let m = 0; for (let i = i0; i < i1 && i < p.length; i++) if (p[i] > m) m = p[i];
        const a = Math.max(0.5, m * (SONG_H / 2 - 2));
        c.fillRect(px, mid - a, 1, a * 2);
      }
    }

    // What stays out of the video is dimmed; the rest gets a frame.
    const x0 = x(this.range.from), x1 = x(this.range.to);
    c.fillStyle = 'rgba(8,12,30,0.72)';
    c.fillRect(0, RULER_H, x0, H - RULER_H); c.fillRect(x1, RULER_H, W - x1, H - RULER_H);
    c.strokeStyle = '#ffb84d'; c.lineWidth = 2; c.strokeRect(x0, RULER_H + 1, x1 - x0, H - RULER_H - 2);
  }
}
