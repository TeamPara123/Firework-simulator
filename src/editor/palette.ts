import { nl } from '../i18n/nl';
import { drawEffectIcon, previewOnHover } from '../engine/preview';
import { AIR_EFFECTS, COLOR_HUES, COLOR_IDS, GROUND_EFFECTS, SIZE_IDS, shapeAfterSwitch, type EffectId } from '../engine/shells';
import { h, pressOnly } from '../ui/dom';
import type { Brush, EditorState } from './state';
import { DRAG_TYPE } from './timeline';

/** Shapes a new block can have: one shot, a cake (quick series) or a fan (series spread sideways). */
const SHAPES = [
  { id: 'single', count: 1, intervalMs: 150, fan: 0 },
  { id: 'cake', count: 10, intervalMs: 120, fan: 0 },
  { id: 'fan', count: 7, intervalMs: 70, fan: 50 },
] as const;
const SHAPE_LABELS = { single: '1×', cake: nl.editor.templates.cake, fan: nl.editor.templates.fan };

/**
 * The effects panel: pick (or drag onto a track) what a new block will be.
 * Its colour, size and shape apply to the next block, not to the selected ones (that's the inspector).
 */
export class Palette {
  readonly el: HTMLElement;
  private readonly effectButtons: HTMLButtonElement[] = [];
  private readonly effectIds: EffectId[] = [];
  private readonly colorButtons: HTMLButtonElement[] = [];
  private readonly sizeButtons: HTMLButtonElement[] = [];
  private readonly shapeButtons: HTMLButtonElement[] = [];

  constructor(private readonly state: EditorState) {
    const groups = ([['air', AIR_EFFECTS], ['ground', GROUND_EFFECTS]] as const).map(([group, ids]) => {
      const list = h('div', { class: 'pal-effects' });
      for (const id of ids) {
        const b = h('button', { class: 'pal-effect', draggable: 'true' }, h('canvas'), h('span', {}, nl.effects[id]));
        b.addEventListener('click', () => { this.pick(id); });
        previewOnHover(b, b.querySelector('canvas')!, () => id, () => state.brush.color);
        b.addEventListener('dragstart', e => {
          this.pick(id);
          e.dataTransfer!.setData(DRAG_TYPE, JSON.stringify(state.brush));
          e.dataTransfer!.effectAllowed = 'copy';
        });
        this.effectButtons.push(b); this.effectIds.push(id); list.append(b);
      }
      return [h('h4', { class: 'pal-group' }, nl.effectGroups[group]), list];
    }).flat();
    const colors = h('div', { class: 'colors' });
    for (const id of COLOR_IDS) {
      const hue = COLOR_HUES[id];
      const b = h('button', { class: 'swatch' + (hue === null ? ' auto' : ''), 'aria-label': nl.colors[id], title: nl.colors[id] });
      if (hue !== null) b.style.background = hue < 0 ? '#fff' : `hsl(${hue},100%,55%)`;
      b.addEventListener('click', () => { state.brush.color = id; this.sync(); this.drawIcons(); });
      this.colorButtons.push(b); colors.append(b);
    }
    const sizes = h('div', { class: 'group' });
    for (const id of SIZE_IDS) {
      const b = h('button', { class: 'btn size', 'aria-label': nl.sizeLabel(id) }, id);
      b.addEventListener('click', () => { state.brush.size = id; this.sync(); });
      this.sizeButtons.push(b); sizes.append(b);
    }
    const shapes = h('div', { class: 'group' });
    for (const sh of SHAPES) {
      const b = h('button', { class: 'btn size' }, SHAPE_LABELS[sh.id]);
      b.addEventListener('click', () => { Object.assign(state.brush, { count: sh.count, intervalMs: sh.intervalMs, fan: sh.fan } satisfies Partial<Brush>); this.sync(); });
      this.shapeButtons.push(b); shapes.append(b);
    }
    this.el = h('aside', { class: 'ed-palette', 'aria-label': nl.editor.palette },
      h('h3', {}, nl.editor.palette), ...groups, colors, sizes, shapes, h('small', {}, nl.editor.paletteHint));
    this.sync();
  }

  drawIcons(): void {
    this.effectButtons.forEach((b, i) => drawEffectIcon(b.querySelector('canvas')!, this.effectIds[i], this.state.brush.color, devicePixelRatio));
  }

  /** Chooses the effect of the next block; ground effects bring their own series (a candle's row of balls). */
  private pick(id: EffectId): void {
    const b = this.state.brush;
    Object.assign(b, shapeAfterSwitch(b.effect, id, b), { effect: id });
    this.sync();
  }

  private sync(): void {
    const b = this.state.brush;
    pressOnly(this.effectButtons, this.effectIds.indexOf(b.effect));
    pressOnly(this.colorButtons, COLOR_IDS.indexOf(b.color));
    pressOnly(this.sizeButtons, SIZE_IDS.indexOf(b.size));
    pressOnly(this.shapeButtons, SHAPES.findIndex(s => s.count === b.count && s.fan === b.fan));
  }
}
