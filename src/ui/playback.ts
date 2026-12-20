import { nl } from '../i18n/nl';
import type { ShowPlayer } from '../show/player';
import { formatTime } from './time';
import { h } from './dom';
import { fullscreenButton } from './fullscreen';

/** The small bar at the top while a show plays full screen: name, time, pause and stop. */
export class PlaybackBar {
  readonly el: HTMLElement;
  private readonly name = h('b');
  private readonly time = h('span', { class: 'mono' });
  private readonly pause: HTMLButtonElement;
  private timer = 0;

  constructor(private readonly player: ShowPlayer, onStop: () => void) {
    this.pause = h('button', { class: 'btn' }, nl.playback.pause);
    this.pause.addEventListener('click', () => { player.toggle(); this.sync(); });
    const stop = h('button', { class: 'btn' }, nl.playback.stop);
    stop.addEventListener('click', onStop);
    this.el = h('div', { class: 'topbar', hidden: true }, h('span', { class: 'dot' }), this.name, this.time, this.pause, stop, fullscreenButton('btn icon'));
  }

  show(name: string): void {
    this.name.textContent = name; this.el.hidden = false;
    clearInterval(this.timer); this.timer = window.setInterval(() => this.sync(), 250); this.sync();
  }
  hide(): void { this.el.hidden = true; clearInterval(this.timer); }

  sync(): void {
    this.time.textContent = `${formatTime(this.player.position)} / ${formatTime(this.player.duration)}`;
    this.pause.textContent = this.player.isPlaying ? nl.playback.pause : nl.playback.resume;
  }
}
