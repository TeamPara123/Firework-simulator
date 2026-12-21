import { nl } from '../i18n/nl';
import { leadTime } from '../engine/shells';
import { angleTowards, makeCue, maxBackShift, nearestPosition, newId, type Cue, type Show } from '../show/model';
import type { ShowPlayer } from '../show/player';
import type { StoredSong } from '../show/store';
import { h, toast } from '../ui/dom';
import { formatPrecise } from '../ui/time';
import { Inspector } from './inspector';
import { MusicDialog } from './music-dialog';
import { Palette } from './palette';
import { EditorState, type SnapMode } from './state';
import { Timeline } from './timeline';

export interface EditorHooks {
  player: ShowPlayer;
  /** Plays a cue in the sky right now. */
  preview(cue: Cue): void;
  songs(): Promise<StoredSong[]>;
  /** Loads the show's song (or none) into the player. */
  chooseSong(show: Show, id: string | null): Promise<void>;
  addSongs(files: File[]): Promise<StoredSong[]>;
  removeSong(id: string): Promise<void>;
  /** How many shows other than this one use each song. */
  songUses(showId: string): Promise<Map<string, number>>;
  close(): void;
  /** Makes an MP4 of the show. */
  video(show: Show): void;
}

let recordings = 0;

/**
 * The show editor: toolbar, effects panel, timeline and inspector below the sky.
 * The sky above stays the live preview: playing, scrubbing and trying blocks all show there.
 */
export class Editor {
  readonly el: HTMLElement;
  readonly state: EditorState;
  private readonly timeline: Timeline;
  private readonly palette: Palette;
  private readonly inspector: Inspector;
  private readonly playButton: HTMLButtonElement;
  private readonly recordButton: HTMLButtonElement;
  private readonly undoButton: HTMLButtonElement;
  private readonly redoButton: HTMLButtonElement;
  private readonly time = h('span', { class: 'mono ed-time' });
  private recordKey = '';
  private readonly onKey = (e: KeyboardEvent) => this.key(e);
  private readonly music: MusicDialog;

  constructor(show: Show, private readonly hooks: EditorHooks) {
    const player = hooks.player;
    this.state = new EditorState(show, () => player.refresh());
    this.timeline = new Timeline(this.state, {
      position: () => player.position,
      song: () => player.song,
      duration: () => player.duration,
      seek: ms => { player.seek(ms); this.timeline.render(); this.sync(); },
      preview: cue => hooks.preview(cue),
    });
    this.palette = new Palette(this.state);
    this.inspector = new Inspector(this.state, {
      preview: cue => hooks.preview(cue),
      openMusic: () => void this.music.open(),
      detectedBpm: () => player.song?.bpm ?? null,
    });

    this.music = new MusicDialog({
      songs: () => hooks.songs(),
      uses: () => hooks.songUses(this.state.show.id),
      current: () => this.state.show.music?.songId ?? null,
      choose: id => void this.chooseSong(id),
      add: files => void hooks.addSongs(files).then(async added => {
        if (added[0]) await this.chooseSong(added[0].id);
        else await this.music.render();
      }),
      remove: async id => {
        await hooks.removeSong(id);
        if (this.state.show.music?.songId === id) await this.chooseSong(null);
      },
    });

    const btn = (label: string, title: string, fn: () => void, cls = 'btn icon') => {
      const b = h('button', { class: cls, 'aria-label': title, title }, label);
      b.addEventListener('click', fn);
      return b;
    };
    this.playButton = btn('▶', nl.editor.play, () => this.togglePlay());
    this.recordButton = btn(`● ${nl.editor.record}`, `${nl.editor.record} (R)`, () => this.toggleRecord(), 'btn record');
    this.undoButton = btn('↶', nl.editor.undo, () => this.state.undo());
    this.redoButton = btn('↷', nl.editor.redo, () => this.state.redo());
    const snap = h('select', { class: 'input', 'aria-label': nl.editor.snap, title: nl.editor.snap });
    for (const [id, label] of Object.entries(nl.editor.snapModes)) snap.append(h('option', { value: id }, label));
    snap.value = this.state.snap;
    snap.addEventListener('change', () => { this.state.snap = snap.value as SnapMode; });
    const done = btn(nl.editor.close, nl.editor.close, () => hooks.close(), 'btn primary');

    const toolbar = h('div', { class: 'ed-toolbar' },
      btn('⏮', nl.editor.toStart, () => { player.seek(0); this.timeline.follow(0); this.timeline.render(); this.sync(); }),
      this.playButton, this.recordButton, this.time,
      h('span', { class: 'sep' }),
      btn('−', nl.editor.zoomOut, () => this.timeline.zoom(1 / 1.5)), btn('+', nl.editor.zoomIn, () => this.timeline.zoom(1.5)),
      h('label', { class: 'group small' }, nl.editor.snap, snap),
      h('span', { class: 'sep' }), this.undoButton, this.redoButton,
      h('span', { class: 'grow' }),
      btn(`🎬 ${nl.video.button}`, nl.video.make, () => hooks.video(this.state.show), 'btn'), done);

    this.el = h('section', { class: 'editor', 'aria-label': nl.editor.open },
      toolbar, h('div', { class: 'ed-body' }, this.palette.el, h('div', { class: 'ed-main' }, this.timeline.el), this.inspector.el),
      h('p', { class: 'ed-narrow' }, nl.editor.narrow), this.music.el);
    this.state.subscribe(() => this.sync());
  }

  /** Call after the editor is in the document. */
  opened(): void {
    addEventListener('keydown', this.onKey);
    this.palette.drawIcons();
    this.sync();
  }
  async closed(): Promise<void> {
    removeEventListener('keydown', this.onKey);
    this.stopRecording();
    await this.state.flush();
  }

  /** Once per frame: keeps the playhead and time current. */
  tick(): void {
    const p = this.hooks.player;
    if (p.isPlaying) { this.timeline.follow(p.position); this.timeline.render(); }
    this.time.textContent = `${formatPrecise(p.position)} / ${formatPrecise(p.duration)}`;
    if (!p.isPlaying && this.recordKey) this.stopRecording();
    if ((this.playButton.textContent === '⏸') !== p.isPlaying) this.sync();   // the show reached its end
  }

  /**
   * A click in the sky. While recording it becomes a block: it bursts where you clicked, launched from the
   * nearest spot, at the moment it would burst if launched now. Otherwise it just fires the brush there.
   */
  skyClick(x: number, y: number, skyWidth: number): void {
    const s = this.state, p = this.hooks.player, b = s.brush;
    const pos = nearestPosition(s.show.positions, x), angle = angleTowards(pos.x, x, y, skyWidth);
    const cue = makeCue({ positionId: pos.id, t: p.position + leadTime(b.effect, y) * 1000, target: { y }, angle, effect: b.effect, color: b.color, size: b.size });
    cue.count = b.count; cue.intervalMs = b.intervalMs; cue.fan = b.fan;
    if (this.recordKey) s.change(show => { show.cues.push(cue); }, this.recordKey, true);   // the player launches it
    else this.hooks.preview(cue);
  }

  private togglePlay(): void {
    this.hooks.player.toggle();
    this.sync();
  }

  private toggleRecord(): void {
    if (this.recordKey) { this.stopRecording(); this.hooks.player.pause(); this.sync(); return; }
    this.recordKey = `rec${++recordings}`;
    this.recordButton.setAttribute('aria-pressed', 'true');
    document.body.classList.add('recording');
    toast(nl.editor.recording);
    if (!this.hooks.player.isPlaying) this.hooks.player.play();
    this.sync();
  }
  private stopRecording(): void {
    if (!this.recordKey) return;
    this.recordKey = '';
    this.recordButton.setAttribute('aria-pressed', 'false');
    document.body.classList.remove('recording');
  }

  private async chooseSong(id: string | null): Promise<void> {
    await this.hooks.chooseSong(this.state.show, id);
    this.inspector.rebuild();
    this.timeline.render();
    if (this.music.isOpen) await this.music.render();
  }

  private sync(): void {
    const p = this.hooks.player;
    this.playButton.textContent = p.isPlaying ? '⏸' : '▶';
    this.playButton.setAttribute('aria-label', p.isPlaying ? nl.editor.pause : nl.editor.play);
    this.undoButton.disabled = !this.state.history.canUndo;
    this.redoButton.disabled = !this.state.history.canRedo;
    this.timeline.render();
  }

  // ---- Keyboard ----
  private key(e: KeyboardEvent): void {
    const t = e.target as HTMLElement;
    // A popup has the keyboard (Escape closes it): the music picker, or the video being made.
    if (this.music.isOpen || document.querySelector('dialog.video-dialog[open]')) return;
    if (t instanceof HTMLInputElement || t instanceof HTMLSelectElement || t instanceof HTMLTextAreaElement) {
      if (e.key === 'Escape') t.blur();
      return;
    }
    const s = this.state, mod = e.metaKey || e.ctrlKey, k = e.key.toLowerCase(), p = this.hooks.player;
    const step = e.shiftKey ? 10 : s.show.bpm ? 60000 / s.show.bpm : 100;
    let handled = true;
    if (e.key === ' ') this.togglePlay();
    else if (mod && k === 'z') { if (e.shiftKey) s.redo(); else s.undo(); }
    else if (mod && k === 'y') s.redo();
    else if (mod && k === 'a') s.select(s.show.cues.map(c => c.id));
    else if (mod && k === 'c') s.clipboard = structuredClone(s.selectedCues);
    else if (mod && k === 'x') { s.clipboard = structuredClone(s.selectedCues); this.deleteSelection(); }
    else if (mod && k === 'v') this.paste(s.clipboard, p.position);
    else if (mod && k === 'd') {
      const sel = s.selectedCues;
      if (sel.length) {
        const end = Math.max(...sel.map(c => c.t + (c.count - 1) * c.intervalMs));
        this.paste(sel, end + Math.max(250, step));
      }
    }
    else if (e.key === 'Delete' || e.key === 'Backspace') this.deleteSelection();
    else if (e.key === 'Escape') { if (this.recordKey) this.toggleRecord(); else s.select([]); }
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      const d = e.key === 'ArrowLeft' ? -step : step;
      if (s.selection.size) {
        const shift = Math.max(d, Math.min(0, maxBackShift(s.selectedCues)));   // never launch before 0:00
        s.change(show => { for (const c of show.cues) if (s.selection.has(c.id)) c.t = Math.round(c.t + shift); }, 'nudge');
      }
      else { p.seek(p.position + d); this.timeline.follow(p.position); this.sync(); }
    }
    else if (e.key === 'Home') { p.seek(0); this.timeline.follow(0); this.sync(); }
    else if (!mod && k === 'r') this.toggleRecord();
    else if (!mod && (e.key === '=' || e.key === '+')) this.timeline.zoom(1.5);
    else if (!mod && e.key === '-') this.timeline.zoom(1 / 1.5);
    else handled = false;
    if (handled) { e.preventDefault(); e.stopImmediatePropagation(); }
  }

  private deleteSelection(): void {
    const s = this.state;
    if (!s.selection.size) return;
    s.change(show => { show.cues = show.cues.filter(c => !s.selection.has(c.id)); });
  }

  /** Inserts copies of cues so the first one starts at `at`. */
  private paste(cues: Cue[], at: number): void {
    if (!cues.length) return;
    const s = this.state, start = Math.min(...cues.map(c => c.t)), ids = new Set(s.show.positions.map(p => p.id));
    const copies = cues.map(c => ({ ...structuredClone(c), id: newId(), t: Math.round(c.t - start + at), positionId: ids.has(c.positionId) ? c.positionId : s.show.positions[0].id }));
    const behind = Math.max(0, maxBackShift(copies));   // > 0: a copy would launch before 0:00
    for (const c of copies) c.t += behind;
    s.change(show => { show.cues.push(...copies); });
    s.select(copies.map(c => c.id));
  }
}
