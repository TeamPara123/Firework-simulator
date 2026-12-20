import { nl } from '../i18n/nl';
import { AIR_EFFECTS, COLOR_HUES, COLOR_IDS, GROUND_EFFECTS, SIZE_IDS, shapeAfterSwitch, type EffectId } from '../engine/shells';
import { TapTempo } from '../show/bpm';
import { MAX_ANGLE, earliestBang, maxBackShift, type Cue } from '../show/model';
import type { StoredSong } from '../show/store';
import { h } from '../ui/dom';
import type { EditorState } from './state';

export interface InspectorHooks {
  preview(cue: Cue): void;
  songs(): Promise<StoredSong[]>;
  chooseSong(id: string | null): void;
  addSongs(files: File[]): void;
  detectedBpm(): number | null;
}

type Refresh = () => void;
const FIXED_COLORS = COLOR_IDS.filter(c => c !== 'auto');

/**
 * Right-hand panel: with blocks selected, their properties (changes apply to all of them);
 * with nothing selected, the show itself (name, music, tempo).
 */
export class Inspector {
  readonly el: HTMLElement;
  private readonly body = h('div', { class: 'ins-body' });
  private readonly title = h('h3');
  private refreshers: Refresh[] = [];
  private shownKey = '';
  private readonly tap = new TapTempo();

  constructor(private readonly state: EditorState, private readonly hooks: InspectorHooks) {
    this.el = h('aside', { class: 'ed-inspector', 'aria-label': nl.editor.inspector }, this.title, this.body);
    state.subscribe(() => this.update());
    this.update();
  }

  /** Rebuilds when the selection changes; otherwise only refreshes values (so a slider being dragged keeps focus). */
  update(force = false): void {
    const key = [...this.state.selection].sort().join(',') + `|${this.state.show.id}`;
    if (force || key !== this.shownKey) { this.shownKey = key; this.build(); }
    for (const r of this.refreshers) r();
  }

  private build(): void {
    this.refreshers = [];
    const cues = this.state.selectedCues;
    this.body.replaceChildren();
    if (cues.length) this.buildCues(); else this.buildShow();
  }

  /** Applies a change to every selected block. */
  private edit(key: string, fn: (c: Cue) => void): void {
    this.state.change(show => { for (const c of show.cues) if (this.state.selection.has(c.id)) fn(c); }, key);
  }
  private first(): Cue | undefined { return this.state.selectedCues[0]; }

  private buildCues(): void {
    const n = this.state.selection.size;
    this.title.textContent = nl.editor.selected(n);

    // Twenty effects: a list in two groups keeps the fields below in view.
    const effectSelect = h('select', { class: 'input' });
    for (const [group, ids] of [['air', AIR_EFFECTS], ['ground', GROUND_EFFECTS]] as const) {
      effectSelect.append(h('optgroup', { label: nl.effectGroups[group] }, ...ids.map(id => h('option', { value: id }, nl.effects[id]))));
    }
    effectSelect.addEventListener('change', () => {
      const id = effectSelect.value as EffectId;
      // A ground effect brings its own series; the burst moves later if the new effect needs longer to get there.
      this.edit('effect', c => { Object.assign(c, shapeAfterSwitch(c.effect, id, c)); c.effect = id; c.t = Math.max(c.t, earliestBang(c)); });
      this.tryAll();
    });
    this.refreshers.push(() => { if (document.activeElement !== effectSelect) effectSelect.value = this.first()?.effect ?? ''; });
    const effects = h('label', { class: 'field' }, h('span', {}, nl.groups.effect), effectSelect);
    const colors = h('div', { class: 'colors' });
    for (const id of FIXED_COLORS) {
      const hue = COLOR_HUES[id]!;
      const b = h('button', { class: 'swatch', 'aria-label': nl.colors[id], title: nl.colors[id] });
      b.style.background = hue < 0 ? '#fff' : `hsl(${hue},100%,55%)`;
      b.addEventListener('click', () => this.edit('color', c => { c.color = id as Cue['color']; }));
      colors.append(b);
      this.refreshers.push(() => b.setAttribute('aria-pressed', String(this.first()?.color === id)));
    }
    const sizes = h('div', { class: 'group' });
    for (const id of SIZE_IDS) {
      const b = h('button', { class: 'btn size' }, id);
      b.addEventListener('click', () => this.edit('size', c => { c.size = id; }));
      sizes.append(b);
      this.refreshers.push(() => b.setAttribute('aria-pressed', String(this.first()?.size === id)));
    }

    const track = h('select', { class: 'input' });
    for (const p of this.state.show.positions) track.append(h('option', { value: p.id }, p.name));
    track.addEventListener('change', () => this.edit('track', c => { c.positionId = track.value; }));
    this.refreshers.push(() => { if (document.activeElement !== track) track.value = this.first()?.positionId ?? ''; });

    const time = this.number(nl.editor.time, 0, 3600, 0.01, c => c.t / 1000, (c, v, d) => {
      c.t = n > 1 ? Math.round(c.t + d * 1000) : Math.max(earliestBang(c), Math.round(v * 1000));
    }, 'time', d => Math.max(d, Math.min(0, maxBackShift(this.state.selectedCues)) / 1000));   // a group moves together, never before 0:00
    const height = this.slider(nl.editor.height, 0.05, 0.85, 0.01, c => 1 - c.target.y - 0.1, (c, v) => { c.target.y = Math.min(0.85, Math.max(0.05, 0.9 - v)); c.t = Math.max(c.t, earliestBang(c)); }, 'y');
    const angle = this.angleField();
    const count = this.number(nl.editor.count, 1, 50, 1, c => c.count, (c, v) => { c.count = Math.round(v); }, 'count');
    const interval = this.number(nl.editor.interval, 30, 2000, 10, c => c.intervalMs, (c, v) => { c.intervalMs = Math.round(v); }, 'interval');
    const fan = this.slider(nl.editor.fan, 0, 90, 1, c => c.fan, (c, v) => { c.fan = v; }, 'fan');

    const tryIt = h('button', { class: 'btn primary' }, nl.editor.tryIt);
    tryIt.addEventListener('click', () => this.tryAll());
    const del = h('button', { class: 'btn danger' }, nl.editor.delete);
    del.addEventListener('click', () => this.state.change(show => { show.cues = show.cues.filter(c => !this.state.selection.has(c.id)); }));

    this.body.append(
      effects, colors, sizes,
      h('label', { class: 'field' }, h('span', {}, nl.editor.track), track),
      time, height, angle, count, interval, fan,
      h('div', { class: 'chips' }, tryIt, del),
    );
  }

  private tryAll(): void { for (const c of this.state.selectedCues.slice(0, 12)) this.hooks.preview(c); }

  /** A number field; with several blocks selected, time fields move all by the same amount. */
  private number(label: string, min: number, max: number, step: number, get: (c: Cue) => number,
    set: (c: Cue, v: number, delta: number) => void, key: string, limitDelta = (d: number) => d): HTMLElement {
    const input = h('input', { class: 'input', type: 'number', min, max, step });
    // Applied while typing, not only on Enter or blur: a click elsewhere (the timeline) can rebuild this
    // panel before a 'change' would fire, and the typed value would be lost.
    const apply = () => {
      const f = this.first();
      if (!f || input.value.trim() === '' || Number.isNaN(Number(input.value))) return;
      const v = Math.min(max, Math.max(min, Number(input.value)));
      const delta = limitDelta(v - get(f));   // worked out once, before any block changes
      if (delta !== 0 || v !== get(f)) this.edit(key, c => set(c, v, delta));
    };
    input.addEventListener('input', apply);
    input.addEventListener('change', apply);
    this.refreshers.push(() => {
      const f = this.first();
      if (f && document.activeElement !== input) input.value = String(+get(f).toFixed(step < 1 ? 2 : 0));
    });
    return h('label', { class: 'field' }, h('span', {}, label), input);
  }

  /**
   * The tilt: a slider (double-click: straight up again) and a small picture of the flight from the launch
   * spot, with the fan around it when the block is a fan.
   */
  private angleField(): HTMLElement {
    const NS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '-50 -46 100 50'); svg.setAttribute('class', 'angle-dial'); svg.setAttribute('aria-hidden', 'true');
    const make = (tag: string, attrs: Record<string, string>) => {
      const el = document.createElementNS(NS, tag);
      for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
      svg.append(el); return el;
    };
    make('line', { x1: '-46', y1: '0', x2: '46', y2: '0', class: 'ground' });
    make('line', { x1: '0', y1: '0', x2: '0', y2: '-40', class: 'up' });
    const fanArea = make('path', { class: 'fan' }), dir = make('line', { x1: '0', y1: '0', class: 'dir' });
    const burst = make('circle', { r: '3.5', class: 'burst' });
    make('circle', { cx: '0', cy: '0', r: '2.5', class: 'spot' });
    const point = (deg: number, r: number) => [Math.sin((deg * Math.PI) / 180) * r, -Math.cos((deg * Math.PI) / 180) * r];

    const value = h('span', { class: 'text-muted' });
    const input = h('input', { type: 'range', min: -MAX_ANGLE, max: MAX_ANGLE, step: 1 });
    input.addEventListener('input', () => this.edit('angle', c => { c.angle = Number(input.value); }));
    input.addEventListener('change', () => this.tryAll());
    input.addEventListener('dblclick', () => { this.edit('angle', c => { c.angle = 0; }); this.tryAll(); });
    this.refreshers.push(() => {
      const f = this.first();
      if (!f) return;
      if (document.activeElement !== input) input.value = String(f.angle);
      const [x, y] = point(f.angle, 38);
      dir.setAttribute('x2', String(x)); dir.setAttribute('y2', String(y));
      burst.setAttribute('cx', String(x)); burst.setAttribute('cy', String(y));
      const spread = f.count > 1 ? f.fan / 2 : 0;
      if (spread > 0) {
        const [ax, ay] = point(f.angle - spread, 38), [bx, by] = point(f.angle + spread, 38);
        fanArea.setAttribute('d', `M0 0 L${ax} ${ay} A38 38 0 0 1 ${bx} ${by} Z`);
      } else fanArea.setAttribute('d', '');
      value.textContent = nl.editor.angleValue(f.angle);
    });
    return h('label', { class: 'field' },
      h('span', { class: 'field-head' }, h('span', {}, nl.editor.angle), value), svg, input);
  }

  private slider(label: string, min: number, max: number, step: number, get: (c: Cue) => number,
    set: (c: Cue, v: number) => void, key: string): HTMLElement {
    const input = h('input', { type: 'range', min, max, step });
    input.addEventListener('input', () => this.edit(key, c => set(c, Number(input.value))));
    input.addEventListener('change', () => this.tryAll());
    this.refreshers.push(() => { const f = this.first(); if (f && document.activeElement !== input) input.value = String(get(f)); });
    return h('label', { class: 'field' }, h('span', {}, label), input);
  }

  private buildShow(): void {
    const s = this.state;
    this.title.textContent = nl.editor.showSettings;

    const name = h('input', { class: 'input', maxlength: 60 });
    name.addEventListener('input', () => s.change(show => { show.name = name.value.trim() || show.name; }, 'name'));
    this.refreshers.push(() => { if (document.activeElement !== name) name.value = s.show.name; });

    const music = h('select', { class: 'input' });
    const file = h('input', { type: 'file', accept: 'audio/*', hidden: true, multiple: true });
    const fillSongs = async () => {
      const songs = await this.hooks.songs().catch(() => []);
      music.replaceChildren(h('option', { value: '' }, nl.editor.noMusic),
        ...songs.map(song => h('option', { value: song.id }, song.name)),
        h('option', { value: '+' }, nl.editor.addSong));
      music.value = s.show.music?.songId ?? '';
    };
    void fillSongs();
    music.addEventListener('change', () => {
      if (music.value === '+') { music.value = s.show.music?.songId ?? ''; file.click(); return; }
      this.hooks.chooseSong(music.value || null);
    });
    file.addEventListener('change', () => { const f = [...(file.files ?? [])]; file.value = ''; if (f.length) this.hooks.addSongs(f); });
    this.refreshers.push(() => { if (document.activeElement !== music && music.options.length) music.value = s.show.music?.songId ?? ''; });

    const bpm = h('input', { class: 'input', type: 'number', min: 30, max: 300, step: 0.1 });
    bpm.addEventListener('change', () => {
      const v = Number(bpm.value);
      s.change(show => { show.bpm = v >= 30 && v <= 300 ? v : undefined; });
    });
    const tap = h('button', { class: 'btn' }, nl.editor.tap);
    tap.addEventListener('click', () => {
      const v = this.tap.tap(performance.now());
      if (v) s.change(show => { show.bpm = v; }, 'tap');
    });
    const detected = h('small');
    this.refreshers.push(() => {
      if (document.activeElement !== bpm) bpm.value = s.show.bpm ? String(s.show.bpm) : '';
      const d = this.hooks.detectedBpm();
      detected.textContent = d ? nl.editor.detected(d) : '';
    });

    this.body.append(
      h('label', { class: 'field' }, h('span', {}, nl.editor.name), name),
      h('label', { class: 'field' }, h('span', {}, nl.editor.music), music), file,
      h('label', { class: 'field' }, h('span', {}, nl.editor.bpm), h('div', { class: 'group' }, bpm, tap)), detected,
      h('p', { class: 'text-muted' }, nl.editor.emptyHint),
      h('p', { class: 'text-muted small' }, nl.editor.shortcuts),
    );
  }

  /** Call after the song list changed. */
  rebuild(): void { this.update(true); }
}

