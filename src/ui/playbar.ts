import { nl } from '../i18n/nl';
import { drawEffectIcon } from '../engine/preview';
import {
  COLOR_HUES, COLOR_IDS, EFFECT_IDS, SIZE_IDS, type ColorId, type EffectId, type SizeId,
} from '../engine/shells';
import type { ShellOptions } from '../engine/fireworks';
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
  private readonly colorButtons: HTMLButtonElement[] = [];
  private readonly sizeButtons: HTMLButtonElement[] = [];
  private readonly autoButton: HTMLButtonElement;
  private readonly pauseButton: HTMLButtonElement;
  readonly settingsButton: HTMLButtonElement;
  private autoOn = false;
  private pausedOn = false;

  constructor(private readonly actions: PlaybarActions) {
    const label = h('div', { class: 'effect-name', hidden: true });
    const effects = h('div', { class: 'group', role: 'group', 'aria-label': nl.groups.effect });
    for (const id of EFFECT_IDS) {
      const b = h('button', { class: 'effect', 'aria-label': nl.effects[id], title: nl.effects[id] }, h('canvas'));
      b.addEventListener('click', () => this.setEffect(id));
      b.addEventListener('pointerenter', () => {
        const r = b.getBoundingClientRect();
        label.textContent = nl.effects[id]; label.style.left = `${r.left + r.width / 2}px`; label.style.top = `${r.top - 6}px`; label.hidden = false;
      });
      b.addEventListener('pointerleave', () => { label.hidden = true; });
      b.removeAttribute('title');   // the floating label replaces the slow native tooltip
      this.effectButtons.push(b); effects.append(b);
    }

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
    const fold = h('button', { class: 'bar-fold', 'aria-label': nl.actions.hideBar, title: `${nl.actions.hideBar} (${nl.keys.bar})` }, '⌄');
    fold.addEventListener('click', () => this.setHidden(true));
    this.handle = h('button', { class: 'bar-handle', 'aria-label': nl.actions.showBar, title: `${nl.actions.showBar} (${nl.keys.bar})`, hidden: true },
      '⌃', h('span', {}, nl.actions.bar));
    this.handle.addEventListener('click', () => this.setHidden(false));

    this.el = h('div', { class: 'bar' },
      effects, h('span', { class: 'sep' }), colors, h('span', { class: 'sep' }), sizes, h('span', { class: 'sep' }),
      h('div', { class: 'group' }, salvo, finale, this.autoButton), h('span', { class: 'sep' }),
      h('div', { class: 'group' }, shows, this.pauseButton, this.settingsButton), fold);   // the fold tab sits on the bar's edge, not in the row
    document.body.append(label);
    this.sync();
    let stored = false;
    try { stored = localStorage.getItem(HIDDEN_KEY) === '1'; } catch { /* private mode */ }
    if (stored) this.setHidden(true, false);
  }

  /** Draws the effect pictures; call after the bar is in the document (the canvases need a size). */
  drawIcons(): void {
    this.effectButtons.forEach((b, i) => drawEffectIcon(b.querySelector('canvas')!, EFFECT_IDS[i], this.choice.color, devicePixelRatio));
  }

  setEffect(id: EffectId): void { this.choice.effect = id; this.sync(); }
  cycleEffect(step: number): void {
    const i = EFFECT_IDS.indexOf(this.choice.effect), n = EFFECT_IDS.length;
    this.setEffect(EFFECT_IDS[(i + step + n) % n]);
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
  setHidden(on: boolean, remember = true): void {
    this.hiddenOn = on;
    this.el.classList.toggle('hidden-bar', on);
    this.el.inert = on;   // no tabbing into a bar you can't see
    this.handle.hidden = !on;
    document.body.classList.toggle('bar-folded', on);
    if (!remember) return;   // restoring at start-up: nothing else exists yet
    try { localStorage.setItem(HIDDEN_KEY, on ? '1' : '0'); } catch { /* private mode */ }
    this.actions.hiddenChanged?.(on);
    if (!on) requestAnimationFrame(() => this.drawIcons());
  }

  private sync(): void {
    pressOnly(this.effectButtons, EFFECT_IDS.indexOf(this.choice.effect));
    pressOnly(this.colorButtons, COLOR_IDS.indexOf(this.choice.color));
    pressOnly(this.sizeButtons, SIZE_IDS.indexOf(this.choice.size));
  }
}
