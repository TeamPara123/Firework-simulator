import { nl } from '../i18n/nl';
import { drawEffectIcon, previewOnHover } from '../engine/preview';
import {
  AIR_EFFECTS, COLOR_HUES, COLOR_IDS, GROUND_EFFECTS, SIZE_IDS, type ColorId, type EffectId, type SizeId,
} from '../engine/shells';
import type { ShellOptions } from '../engine/fireworks';
import { fullscreenButton } from './fullscreen';
import { h, pressOnly } from './dom';

export interface PlaybarActions {
  salvo(): void;
  finale(): void;
  setAutoShow(on: boolean): void;
  setPaused(on: boolean): void;
  toggleSettings(): void;
  openShows(): void;
  /** The bar was folded away or brought back. */
  hiddenChanged?(hidden: boolean): void;
}

const HIDDEN_KEY = 'vuurwerk-balk-verborgen';

/**
 * The bar at the bottom of the play mode: effect (with a picture of each), colour, size,
 * and the buttons for salvo, finale, auto show, pause and settings.
 */
export class Playbar {
  readonly el: HTMLElement;
  /** Shown instead of the bar while it is folded away: brings it back. */
  readonly handle: HTMLButtonElement;
  private hiddenOn = false;
  readonly choice: ShellOptions = { effect: 'peony', color: 'auto', size: 'M' };
  private readonly effectButtons: HTMLButtonElement[] = [];
  /** In the order of the picker (sky first, then ground); ←/→ walk through them. */
  private readonly effectIds: EffectId[] = [...AIR_EFFECTS, ...GROUND_EFFECTS];
  private readonly effectToggle: HTMLButtonElement;
  private readonly effectName = h('span', { class: 'effect-pick-name' });
  /** The effect picker that opens above the bar. */
  readonly picker: HTMLElement;
  private readonly colorButtons: HTMLButtonElement[] = [];
  private readonly sizeButtons: HTMLButtonElement[] = [];
  private readonly autoButton: HTMLButtonElement;
  private readonly pauseButton: HTMLButtonElement;
  readonly settingsButton: HTMLButtonElement;
  private autoOn = false;
  private pausedOn = false;

  constructor(private readonly actions: PlaybarActions) {
    // Twenty effects don't fit in the bar: it shows the chosen one, the rest open in a picker above it.
    this.picker = h('div', { class: 'effect-pop', role: 'dialog', 'aria-label': nl.groups.effect, hidden: true });
    for (const [group, ids] of [['air', AIR_EFFECTS], ['ground', GROUND_EFFECTS]] as const) {
      const grid = h('div', { class: 'effect-pop-grid' });
      for (const id of ids) {
        const b = h('button', { class: 'pop-effect' }, h('canvas', { class: 'effect' }), h('span', {}, nl.effects[id]));
        b.addEventListener('click', () => { this.setEffect(id); this.setPicker(false); });
        previewOnHover(b, b.querySelector('canvas')!, () => id, () => this.choice.color);
        this.effectButtons.push(b); grid.append(b);
      }
      this.picker.append(h('h4', {}, nl.effectGroups[group]), grid);
    }
    this.effectToggle = h('button', { class: 'btn effect-pick', 'aria-haspopup': 'dialog', 'aria-expanded': 'false', 'aria-label': nl.groups.effect },
      h('canvas', { class: 'effect' }), this.effectName, h('span', { class: 'caret' }, '▴'));
    this.effectToggle.addEventListener('click', () => this.setPicker(!this.pickerOpen));
    document.addEventListener('pointerdown', e => {
      if (!this.picker.hidden && !this.picker.contains(e.target as Node) && !this.effectToggle.contains(e.target as Node)) this.setPicker(false);
    });
    document.addEventListener('keydown', e => {
      if (this.picker.hidden) return;
      if (e.key === 'Escape') { this.setPicker(false); this.effectToggle.focus(); return; }
      // Arrow keys walk through the picker (up and down by a row) instead of changing the effect behind it.
      const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -this.pickerColumns(), ArrowDown: this.pickerColumns() }[e.key];
      if (step === undefined) return;
      e.preventDefault(); e.stopPropagation();
      const i = this.effectButtons.indexOf(document.activeElement as HTMLButtonElement);
      const next = i < 0 ? this.effectIds.indexOf(this.choice.effect) : Math.max(0, Math.min(this.effectButtons.length - 1, i + step));
      this.effectButtons[next]?.focus();
    });
    const effects = h('div', { class: 'group' }, this.effectToggle);

    const colors = h('div', { class: 'colors', role: 'group', 'aria-label': nl.groups.color });
    for (const id of COLOR_IDS) {
      const hue = COLOR_HUES[id];
      const b = h('button', { class: 'swatch' + (hue === null ? ' auto' : ''), 'aria-label': nl.colors[id], title: nl.colors[id] });
      if (hue !== null) b.style.background = hue < 0 ? '#fff' : `hsl(${hue},100%,55%)`;
      b.addEventListener('click', () => this.setColor(id));
      this.colorButtons.push(b); colors.append(b);
    }

    const sizes = h('div', { class: 'group', role: 'group', 'aria-label': nl.groups.size });
    for (const id of SIZE_IDS) {
      const b = h('button', { class: 'btn size', 'aria-label': nl.sizeLabel(id) }, id);
      b.addEventListener('click', () => this.setSize(id));
      this.sizeButtons.push(b); sizes.append(b);
    }

    const salvo = h('button', { class: 'btn' }, nl.actions.salvo, h('kbd', {}, nl.keys.salvo));
    salvo.addEventListener('click', () => actions.salvo());
    const finale = h('button', { class: 'btn' }, nl.actions.finale, h('kbd', {}, nl.keys.finale));
    finale.addEventListener('click', () => actions.finale());
    this.autoButton = h('button', { class: 'btn', 'aria-pressed': 'false' }, nl.actions.auto);
    this.autoButton.addEventListener('click', () => this.setAutoShow(!this.autoOn));
    this.pauseButton = h('button', { class: 'btn icon', 'aria-pressed': 'false', 'aria-label': nl.actions.pause, title: `${nl.actions.pause} (${nl.keys.pause})` }, '⏸');
    this.pauseButton.addEventListener('click', () => actions.setPaused(!this.pausedOn));
    this.settingsButton = h('button', { class: 'btn icon', 'aria-label': nl.actions.settings, title: `${nl.actions.settings} (${nl.keys.settings})`, 'aria-haspopup': 'dialog' }, '⚙');
    this.settingsButton.addEventListener('click', () => actions.toggleSettings());
    // "Show maken" lives in the shows list (and on E), so the bar stays one row on a laptop.
    const shows = h('button', { class: 'btn' }, nl.shows.button);
    shows.addEventListener('click', () => actions.openShows());
    const full = fullscreenButton('btn icon');
    const fold = h('button', { class: 'bar-fold', 'aria-label': nl.actions.hideBar, title: `${nl.actions.hideBar} (${nl.keys.bar})` }, '⌄');
    fold.addEventListener('click', () => this.setHidden(true));
    this.handle = h('button', { class: 'bar-handle', 'aria-label': nl.actions.showBar, title: `${nl.actions.showBar} (${nl.keys.bar})`, hidden: true },
      '⌃', h('span', {}, nl.actions.bar));
    this.handle.addEventListener('click', () => this.setHidden(false));

    this.el = h('div', { class: 'bar' },
      effects, h('span', { class: 'sep' }), colors, h('span', { class: 'sep' }), sizes, h('span', { class: 'sep' }),
      h('div', { class: 'group' }, salvo, finale, this.autoButton), h('span', { class: 'sep' }),
      h('div', { class: 'group' }, shows, this.pauseButton, this.settingsButton, full), fold);   // the fold tab sits on the bar's edge, not in the row
    document.body.append(this.picker);
    this.sync();
    let stored = false;
    try { stored = localStorage.getItem(HIDDEN_KEY) === '1'; } catch { /* private mode */ }
    if (stored) this.setHidden(true, false);
  }

  /** Draws the effect pictures; call after the bar is in the document (the canvases need a size). */
  drawIcons(): void {
    drawEffectIcon(this.effectToggle.querySelector('canvas')!, this.choice.effect, this.choice.color, devicePixelRatio);
    if (this.picker.hidden) return;   // hidden canvases have no size yet: drawn when the picker opens
    this.effectButtons.forEach((b, i) => drawEffectIcon(b.querySelector('canvas')!, this.effectIds[i], this.choice.color, devicePixelRatio));
  }

  get pickerOpen(): boolean { return !this.picker.hidden; }
  /** Buttons per row in the picker's first group, as laid out now. */
  private pickerColumns(): number {
    const top = this.effectButtons[0]?.offsetTop ?? 0;
    const n = this.effectButtons.findIndex(b => b.offsetTop !== top);
    return n > 0 ? n : this.effectButtons.length;
  }
  setPicker(open: boolean): void {
    const hadFocus = this.picker.contains(document.activeElement);
    this.picker.hidden = !open;
    if (!open && hadFocus) this.effectToggle.focus();   // the focus doesn't fall back to the page
    this.effectToggle.setAttribute('aria-expanded', String(open));
    if (open) { this.drawIcons(); (this.effectButtons[this.effectIds.indexOf(this.choice.effect)] ?? this.effectButtons[0]).focus(); }
  }

  setEffect(id: EffectId): void {
    this.choice.effect = id; this.sync();
    drawEffectIcon(this.effectToggle.querySelector('canvas')!, id, this.choice.color, devicePixelRatio);
  }
  cycleEffect(step: number): void {
    const ids = this.effectIds, i = ids.indexOf(this.choice.effect), n = ids.length;
    this.setEffect(ids[(i + step + n) % n]);
  }
  setColor(id: ColorId): void { this.choice.color = id; this.sync(); this.drawIcons(); }
  setSize(id: SizeId): void { this.choice.size = id; this.sync(); }

  setAutoShow(on: boolean): void {
    this.autoOn = on; this.autoButton.setAttribute('aria-pressed', String(on)); this.actions.setAutoShow(on);
  }
  showPaused(on: boolean): void {
    this.pausedOn = on;
    this.pauseButton.setAttribute('aria-pressed', String(on));
    this.pauseButton.textContent = on ? '▶' : '⏸';
    this.pauseButton.setAttribute('aria-label', on ? nl.actions.resume : nl.actions.pause);
  }
  get isHidden(): boolean { return this.hiddenOn; }
  toggleHidden(): void { this.setHidden(!this.hiddenOn); }
  /** Folds the bar away (only a small handle stays) for an unobstructed sky, or brings it back. */
  /** remember: false at start-up (nothing else exists yet); persist: false for a fold that only lasts while full screen. */
  setHidden(on: boolean, remember = true, persist = remember): void {
    this.hiddenOn = on;
    this.el.classList.toggle('hidden-bar', on);
    this.el.inert = on;   // no tabbing into a bar you can't see
    this.handle.hidden = !on;
    if (on) this.setPicker(false);
    document.body.classList.toggle('bar-folded', on);
    if (!remember) return;   // restoring at start-up: nothing else exists yet
    if (persist) try { localStorage.setItem(HIDDEN_KEY, on ? '1' : '0'); } catch { /* private mode */ }
    this.actions.hiddenChanged?.(on);
    if (!on) requestAnimationFrame(() => this.drawIcons());
  }

  private sync(): void {
    pressOnly(this.effectButtons, this.effectIds.indexOf(this.choice.effect));
    this.effectName.textContent = nl.effects[this.choice.effect];
    pressOnly(this.colorButtons, COLOR_IDS.indexOf(this.choice.color));
    pressOnly(this.sizeButtons, SIZE_IDS.indexOf(this.choice.size));
  }
}
