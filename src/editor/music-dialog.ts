import { nl } from '../i18n/nl';
import type { StoredSong } from '../show/store';
import { h } from '../ui/dom';

export interface MusicHooks {
  songs(): Promise<StoredSong[]>;
  /** How many other shows use each song (by song id). */
  uses(): Promise<Map<string, number>>;
  current(): string | null;
  choose(id: string | null): void;
  add(files: File[]): void;
  remove(id: string): Promise<void>;
}

/** A popup to pick the show's song, add songs and remove them from this device. */
export class MusicDialog {
  readonly el: HTMLDialogElement;
  private readonly list = h('ul', { class: 'show-list' });
  private readonly file = h('input', { type: 'file', accept: 'audio/*', hidden: true, multiple: true });

  constructor(private readonly hooks: MusicHooks) {
    const close = h('button', { class: 'btn primary' }, nl.music.close);
    close.addEventListener('click', () => this.close());
    const add = h('button', { class: 'btn' }, nl.editor.addSong);
    add.addEventListener('click', () => this.file.click());
    this.file.addEventListener('change', () => {
      const f = [...(this.file.files ?? [])]; this.file.value = '';
      if (f.length) hooks.add(f);
    });
    this.el = h('dialog', { class: 'drawer music-dialog', 'aria-label': nl.music.title },
      h('header', {}, h('h2', {}, nl.music.title), close),
      this.list,
      h('div', { class: 'chips' }, add, this.file),
      h('small', { class: 'text-muted' }, nl.music.hint));
    // A click on the dimmed backdrop (outside the box) closes it too.
    this.el.addEventListener('cancel', e => { e.preventDefault(); this.close(); });   // Escape: through close() too
    this.el.addEventListener('click', e => {
      if (e.target !== this.el) return;   // on something inside the box
      const r = this.el.getBoundingClientRect();
      const inside = e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
      if (!inside) this.close();   // the dialog's own padding counts as inside: only the backdrop closes it
    });
  }

  get isOpen(): boolean { return this.el.open; }
  async open(): Promise<void> { await this.render(); if (!this.el.open) this.el.showModal(); }
  close(): void {
    if (!this.el.open) return;
    this.el.close();
    // A message still showing in the popup moves back onto the page.
    const t = this.el.querySelector('.toast');
    if (t) { t.classList.remove('in-popup'); document.body.append(t); }
  }

  /** Redraws the list (after a song was chosen, added or removed). */
  async render(): Promise<void> {
    const [songs, uses] = await Promise.all([this.hooks.songs().catch(() => []), this.hooks.uses().catch(() => new Map<string, number>())]);
    const cur = this.hooks.current();
    songs.sort((a, b) => a.name.localeCompare(b.name));
    this.list.replaceChildren(
      this.row(nl.editor.noMusic, nl.music.none, cur === null, () => this.hooks.choose(null)),
      ...songs.map(s => this.songRow(s, cur === s.id, uses.get(s.id) ?? 0)));
  }

  private row(name: string, meta: string, chosen: boolean, choose: () => void, ...extra: HTMLElement[]): HTMLElement {
    const pick = h('button', { class: chosen ? 'btn' : 'btn primary', 'aria-pressed': String(chosen) }, chosen ? nl.music.chosen : nl.music.choose);
    pick.disabled = chosen;
    pick.addEventListener('click', () => { this.close(); choose(); });   // closed first: its message shows on the page
    return h('li', { class: chosen ? 'chosen' : '' }, h('div', { class: 'song-name' }, h('b', { title: name }, name), h('small', {}, meta)), h('div', { class: 'chips' }, pick, ...extra));
  }

  private songRow(s: StoredSong, chosen: boolean, otherShows: number): HTMLElement {
    const del = h('button', { class: 'btn danger' }, nl.shows.delete);
    let armed = 0;
    del.addEventListener('click', async () => {
      if (!armed) {   // two clicks: the first asks "sure?" (and says which shows lose their music) for three seconds
        del.textContent = nl.music.sure(otherShows + (chosen ? 1 : 0));
        armed = window.setTimeout(() => { armed = 0; del.textContent = nl.shows.delete; }, 3000);
        return;
      }
      clearTimeout(armed);
      await this.hooks.remove(s.id);
      await this.render();
    });
    const meta = [chosen ? nl.music.inThisShow : '', otherShows ? nl.music.usedBy(otherShows) : ''].filter(Boolean).join(' · ') || nl.music.unused;
    return this.row(s.name, meta, chosen, () => this.hooks.choose(s.id), del);
  }
}
