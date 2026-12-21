import { nl } from '../i18n/nl';
import { newId, type Show } from '../show/model';
import { deleteShow, exportShow, importShow, listShows, saveShow } from '../show/store';
import { formatTime } from './time';
import { h, toast } from './dom';

export interface ShowsHooks {
  play(show: Show): void;
  edit(show: Show): void;
  create(): void;
  /** Makes an MP4 of the show. */
  video(show: Show): void;
}

/** The list of saved shows: play, edit, export, delete, import or start a new one. */
export class ShowsDialog {
  readonly el: HTMLElement;
  private readonly list: HTMLElement;
  private readonly empty: HTMLElement;

  constructor(private readonly hooks: ShowsHooks) {
    const close = h('button', { class: 'btn' }, nl.shows.close);
    close.addEventListener('click', () => this.close());
    const create = h('button', { class: 'btn primary' }, nl.shows.newShow);
    create.addEventListener('click', () => { this.close(); hooks.create(); });
    const file = h('input', { type: 'file', accept: '.json,application/json', hidden: true });
    const imp = h('button', { class: 'btn' }, nl.shows.import);
    imp.addEventListener('click', () => file.click());
    file.addEventListener('change', async () => {
      const f = file.files?.[0]; file.value = '';
      if (!f) return;
      try {
        const show = await importShow(f, newId);
        await saveShow(show);
        toast(nl.shows.imported(show.name));
        await this.render();
      } catch { toast(nl.shows.importFailed); }
    });
    this.list = h('ul', { class: 'show-list' });
    this.empty = h('p', { class: 'text-muted' }, nl.shows.empty);
    this.el = h('section', { class: 'drawer', role: 'dialog', 'aria-label': nl.shows.title, hidden: true },
      h('header', {}, h('h2', {}, nl.shows.title), close),
      h('div', { class: 'chips' }, create, imp, file),
      this.list, this.empty);
    addEventListener('keydown', e => { if (e.key === 'Escape' && this.isOpen) this.close(); });
  }

  /** Where the focus was before the list opened, to return it there. */
  private returnFocus: HTMLElement | null = null;

  get isOpen(): boolean { return !this.el.hidden; }
  async open(): Promise<void> {
    this.returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    await this.render(); this.el.hidden = false;
    this.el.querySelector<HTMLElement>('.show-list button, .chips button')?.focus();
  }
  close(): void {
    if (this.el.hidden) return;
    const hadFocus = this.el.contains(document.activeElement);
    this.el.hidden = true;
    if (hadFocus && this.returnFocus?.isConnected) this.returnFocus.focus();
    this.returnFocus = null;
  }

  private async render(): Promise<void> {
    let shows: Show[] = [];
    try { shows = await listShows(); } catch { toast(nl.shows.storageFailed); }
    this.list.replaceChildren(...shows.map(s => this.item(s)));
    this.empty.hidden = shows.length > 0;
  }

  private item(s: Show): HTMLElement {
    const shots = s.cues.reduce((n, c) => n + c.count, 0);
    const end = s.cues.reduce((m, c) => Math.max(m, c.t + (c.count - 1) * c.intervalMs), 0);
    const meta = nl.shows.summary(shots, formatTime(end)) + (s.music ? ` · ♪ ${s.music.songName}` : '');
    const play = h('button', { class: 'btn primary' }, nl.shows.play);
    play.addEventListener('click', () => { this.close(); this.hooks.play(s); });
    const edit = h('button', { class: 'btn' }, nl.shows.edit);
    edit.addEventListener('click', () => { this.close(); this.hooks.edit(s); });
    const exp = h('button', { class: 'btn' }, nl.shows.export);
    exp.addEventListener('click', () => exportShow(s));
    const video = h('button', { class: 'btn', title: nl.video.make }, nl.video.button);
    video.addEventListener('click', () => { this.close(); this.hooks.video(s); });
    const del = h('button', { class: 'btn danger' }, nl.shows.delete);
    let armed = 0;
    del.addEventListener('click', async () => {
      if (!armed) {   // two clicks: the first asks "sure?" for three seconds
        del.textContent = nl.shows.sure;
        armed = window.setTimeout(() => { armed = 0; del.textContent = nl.shows.delete; }, 3000);
        return;
      }
      clearTimeout(armed);
      await deleteShow(s.id);
      await this.render();
    });
    return h('li', {}, h('div', {}, h('b', {}, s.name), h('small', {}, meta)), h('div', { class: 'chips' }, play, edit, exp, video, del));
  }
}
