import type { Song } from '../audio/music';
import { videoTimes, type Range, type VideoTimes } from '../export/range';
import { nl } from '../i18n/nl';
import type { Show } from '../show/model';
import { h, pressOnly, toast } from './dom';
import { RangePicker } from './range-picker';
import { formatPrecise } from './time';

export interface VideoResult { blob: Blob; sound: boolean }

export interface VideoHooks {
  /** The show's song, or null without one. */
  song(show: Show): Promise<Song | null>;
  /** Makes the video of a stretch of the show; `progress` gets 0..1, the signal cancels it. */
  make(show: Show, song: Song | null, range: Range, progress: (p: number) => void, signal: AbortSignal): Promise<VideoResult>;
}

/** A file name from a show's name, as the show export does. */
export const fileName = (name: string, ext: string): string => `${name.replace(/[^\p{L}\p{N} _-]+/gu, '').trim() || 'show'}.${ext}`;

/** "nog ±2 min" from how long it took so far and how far it got; nothing until there is enough to go on. */
export function timeLeft(elapsedMs: number, p: number): string {
  if (p < 0.03 || elapsedMs < 2000) return nl.video.starting;
  const left = (elapsedMs / p) * (1 - p) / 1000;
  return left < 60 ? nl.video.leftSec(Math.max(5, Math.ceil(left / 5) * 5)) : nl.video.leftMin(Math.round(left / 60));
}

const same = (a: Range, b: Range): boolean => Math.abs(a.from - b.from) < 1 && Math.abs(a.to - b.to) < 1;

/** A popup in two steps: choose which part of the show to film, then watch the progress; it downloads the file when done. */
export class VideoDialog {
  readonly el: HTMLDialogElement;
  private readonly name = h('b');
  private readonly picker: RangePicker;
  private readonly chosen = h('b', { class: 'mono' });
  private readonly fireworks = h('span', { class: 'range-legend' });
  private readonly presets: HTMLButtonElement[];
  private readonly choose: HTMLElement;
  private readonly bar = h('progress', { max: 1, value: 0 });
  private readonly status = h('small', { class: 'text-muted' });
  private readonly progress: HTMLElement;
  private readonly go = h('button', { class: 'btn primary' }, nl.video.start);
  private show: Show | null = null;
  private song: Song | null = null;
  private times: VideoTimes | null = null;
  private range: Range = { from: 0, to: 0 };
  private abort: AbortController | null = null;

  constructor(private readonly hooks: VideoHooks) {
    this.picker = new RangePicker(r => this.rangeChanged(r));
    const preset = (label: string, pick: (t: VideoTimes) => Range) => {
      const b = h('button', { class: 'btn', 'aria-pressed': 'false' }, label);
      b.addEventListener('click', () => { if (this.times) this.picker.set(pick(this.times)); });
      return b;
    };
    this.presets = [preset(nl.video.onlyFireworks, t => t.standard), preset(nl.video.wholeShow, t => t.whole)];
    this.choose = h('div', { class: 'video-step' },
      this.picker.el,
      h('div', { class: 'range-info' }, this.chosen, this.fireworks),
      h('div', { class: 'chips' }, ...this.presets),
      h('small', { class: 'text-muted' }, nl.video.rangeHint));
    this.progress = h('div', { class: 'video-step' }, this.bar, this.status, h('small', { class: 'text-muted' }, nl.video.hint));
    const cancel = h('button', { class: 'btn' }, nl.video.cancel);
    cancel.addEventListener('click', () => this.cancel());
    this.go.addEventListener('click', () => void this.run());
    this.el = h('dialog', { class: 'drawer video-dialog', 'aria-label': nl.video.title },
      h('header', {}, h('h2', {}, nl.video.title)), this.name, this.choose, this.progress,
      h('div', { class: 'chips end' }, cancel, this.go));
    // Escape cancels; a click next to the popup does nothing, so a stray click can't throw away minutes of work.
    this.el.addEventListener('cancel', e => { e.preventDefault(); this.cancel(); });
  }

  /** Whether the popup is open: it has the keyboard then. */
  get busy(): boolean { return this.el.open; }

  /** Opens the popup for a show. It keeps the show as it is given, so pass a copy. */
  async open(show: Show): Promise<void> {
    if (this.el.open) return;
    this.show = show; this.times = null;
    this.name.textContent = show.name;
    this.status.textContent = nl.video.starting; this.bar.removeAttribute('value');
    this.step('loading');
    this.el.showModal();
    const song = await this.hooks.song(show);   // decoding a long song takes a moment
    if (!this.el.open || this.show !== show) return;   // closed meanwhile
    this.song = song;
    const times = (this.times = videoTimes(show, song)), fw = times.fireworks;
    this.fireworks.textContent = fw ? nl.video.fireworks(formatPrecise(fw.from), formatPrecise(fw.to)) : nl.video.noFireworks;
    this.fireworks.classList.toggle('none', !fw);
    this.presets[0].disabled = !fw;
    this.step('choose');
    this.picker.load(show, song, times, times.standard);
    this.go.focus();
  }

  private step(s: 'loading' | 'choose' | 'making'): void {
    this.choose.hidden = this.go.hidden = s !== 'choose';
    this.progress.hidden = s === 'choose';
  }

  private rangeChanged(r: Range): void {
    this.range = r;
    this.chosen.textContent = nl.video.chosen(formatPrecise(r.from), formatPrecise(r.to), formatPrecise(r.to - r.from));
    const t = this.times!;
    pressOnly(this.presets, t.fireworks && same(r, t.standard) ? 0 : same(r, t.whole) ? 1 : -1);
  }

  private cancel(): void {
    if (this.abort) this.abort.abort(); else this.el.close();
  }

  private async run(): Promise<void> {
    if (this.abort || !this.show || !this.times) return;
    const abort = (this.abort = new AbortController()), show = this.show;
    this.bar.value = 0; this.status.textContent = nl.video.starting;
    this.step('making');
    const t0 = performance.now();
    try {
      const { blob, sound } = await this.hooks.make(show, this.song, this.range, p => {
        this.bar.value = p;
        this.status.textContent = `${Math.floor(p * 100)}% · ${timeLeft(performance.now() - t0, p)}`;
      }, abort.signal);
      download(blob, fileName(show.name, 'mp4'));
      this.el.close();
      toast(sound ? nl.video.done : nl.video.doneSilent);
    } catch (e) {
      this.el.close();
      if ((e as Error).name === 'AbortError') toast(nl.video.cancelled);
      else if ((e as Error).name === 'VideoUnsupportedError') toast(nl.video.unsupported);
      else { console.error(e); toast(nl.video.failed); }
    } finally {
      this.abort = null;
    }
  }
}

function download(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob), a = document.createElement('a');
  a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
