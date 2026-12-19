import type { ColorId, EffectId, SizeId } from '../engine/shells';
import { History } from '../show/history';
import type { Cue, Show } from '../show/model';
import { saveShow } from '../show/store';

export type SnapMode = 'beat' | 'cues' | 'off';

/** What a new block gets: chosen in the effects panel. */
export interface Brush {
  effect: EffectId; color: ColorId; size: SizeId;
  count: number; intervalMs: number; fan: number;
}

/**
 * The editor's state: the show being edited, the selection, undo history and view settings.
 * Every change goes through `change()`, which records undo, saves (debounced) and notifies the views.
 */
export class EditorState {
  show: Show;
  readonly selection = new Set<string>();
  readonly history = new History<Show>();
  /** Horizontal zoom (pixels per second) and the time at the left edge of the timeline (ms). */
  pxPerSec = 60;
  scrollMs = 0;
  snap: SnapMode = 'beat';
  brush: Brush = { effect: 'peony', color: 'auto', size: 'M', count: 1, intervalMs: 150, fan: 0 };
  clipboard: Cue[] = [];
  /** Changed since opening; an untouched new show is never saved. */
  private dirty = false;

  private listeners: (() => void)[] = [];
  private saveTimer = 0;
  private lastKey = '';
  private lastAt = 0;

  constructor(show: Show, private readonly onShowChanged: (s: Show) => void) {
    this.show = show;
  }

  /** Re-render request for views; cheap, coalesced to one per frame by the views themselves. */
  subscribe(fn: () => void): void { this.listeners.push(fn); }
  notify(): void { for (const fn of this.listeners) fn(); }

  /**
   * Changes the show. Changes with the same `coalesce` key within a second share one undo step
   * (dragging a slider, nudging with the arrow keys). A `gesture` key (one drag with the mouse) shares
   * one undo step however long it lasts.
   */
  change(fn: (s: Show) => void, coalesce?: string, gesture = false): void {
    const now = performance.now();
    const same = !!coalesce && coalesce === this.lastKey && (gesture || now - this.lastAt <= 1000);
    if (!same) this.history.record(this.show);
    this.lastKey = coalesce ?? ''; this.lastAt = now;
    fn(this.show);
    this.changed();
  }

  undo(): void { const s = this.history.undo(this.show); if (s) { this.show = s; this.lastKey = ''; this.changed(); } }
  redo(): void { const s = this.history.redo(this.show); if (s) { this.show = s; this.lastKey = ''; this.changed(); } }

  get selectedCues(): Cue[] { return this.show.cues.filter(c => this.selection.has(c.id)); }

  select(ids: Iterable<string>, add = false): void {
    if (!add) this.selection.clear();
    for (const id of ids) this.selection.add(id);
    this.notify();
  }

  /** Saves right away (when leaving the editor). */
  flush(): Promise<unknown> {
    clearTimeout(this.saveTimer);
    return this.dirty ? saveShow(this.show).catch(() => undefined) : Promise.resolve();
  }

  private changed(): void {
    // Forget selected ids that no longer exist (after undo or delete).
    const ids = new Set(this.show.cues.map(c => c.id));
    for (const id of this.selection) if (!ids.has(id)) this.selection.delete(id);
    this.dirty = true;
    this.onShowChanged(this.show);
    clearTimeout(this.saveTimer);
    this.saveTimer = window.setTimeout(() => void saveShow(this.show).catch(() => undefined), 500);
    this.notify();
  }
}
