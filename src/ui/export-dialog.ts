import { nl } from '../i18n/nl';
import type { Show } from '../show/model';
import { h, toast } from './dom';

export interface VideoResult { blob: Blob; sound: boolean }

/** Makes the video of a show; `progress` gets 0..1, the signal cancels it. */
export type MakeVideo = (show: Show, progress: (p: number) => void, signal: AbortSignal) => Promise<VideoResult>;

/** A file name from a show's name, as the show export does. */
export const fileName = (name: string, ext: string): string => `${name.replace(/[^\p{L}\p{N} _-]+/gu, '').trim() || 'show'}.${ext}`;

/** "nog ±2 min" from how long it took so far and how far it got; nothing until there is enough to go on. */
export function timeLeft(elapsedMs: number, p: number): string {
  if (p < 0.03 || elapsedMs < 2000) return nl.video.starting;
  const left = (elapsedMs / p) * (1 - p) / 1000;
  return left < 60 ? nl.video.leftSec(Math.max(5, Math.ceil(left / 5) * 5)) : nl.video.leftMin(Math.round(left / 60));
}

/** A popup that shows how far the video is, with a cancel button; it downloads the file when done. */
export class VideoDialog {
  readonly el: HTMLDialogElement;
  private readonly bar = h('progress', { max: 1, value: 0 });
  private readonly status = h('small', { class: 'text-muted' });
  private readonly name = h('b');
  private abort: AbortController | null = null;

  constructor(private readonly make: MakeVideo) {
    const cancel = h('button', { class: 'btn' }, nl.video.cancel);
    cancel.addEventListener('click', () => this.abort?.abort());
    this.el = h('dialog', { class: 'drawer video-dialog', 'aria-label': nl.video.title },
      h('header', {}, h('h2', {}, nl.video.title)),
      this.name, this.bar, this.status,
      h('small', { class: 'text-muted' }, nl.video.hint),
      h('div', { class: 'chips' }, cancel));
    // Escape cancels; a click next to the popup does nothing, so a stray click can't throw away minutes of work.
    this.el.addEventListener('cancel', e => { e.preventDefault(); this.abort?.abort(); });
  }

  get busy(): boolean { return this.abort !== null; }

  async start(show: Show): Promise<void> {
    if (this.abort) return;
    const abort = (this.abort = new AbortController());
    this.name.textContent = show.name;
    this.bar.value = 0; this.status.textContent = nl.video.starting;
    this.el.showModal();
    const t0 = performance.now();
    try {
      const { blob, sound } = await this.make(show, p => {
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
