import { nl } from '../i18n/nl';
import { PLACES, TIMES, type SceneChoice } from '../engine/render/scene';
import type { BusId, MixSettings } from '../audio/mixer';
import { h, pressOnly } from './dom';
import { HOLD_MAX, HOLD_MIN } from './hold';

export interface SettingsHooks {
  sceneChanged(c: SceneChoice): void;
  mixChanged(m: MixSettings): void;
  holdIntervalChanged(ms: number): void;
}

const MIX_ROWS: [BusId, readonly [string, string]][] = [['fireworks', nl.mix.fireworks], ['crowd', nl.mix.crowd], ['music', nl.mix.music]];

/** One panel for everything that isn't playing: surroundings and sound. Replaces v1's separate popups. */
export class SettingsPanel {
  readonly el: HTMLElement;

  constructor(scene: SceneChoice, private readonly mix: MixSettings, holdMs: number, private readonly hooks: SettingsHooks) {
    const close = h('button', { class: 'btn primary' }, nl.settings.close);
    close.addEventListener('click', () => this.close());

    const times = this.chips(TIMES.map(t => nl.times[t]), TIMES.indexOf(scene.time), i => {
      scene.time = TIMES[i]; hooks.sceneChanged(scene);
    });
    const places = this.chips(PLACES.map(p => nl.places[p]), PLACES.indexOf(scene.place), i => {
      scene.place = PLACES[i]; hooks.sceneChanged(scene);
    });

    const holdValue = h('b', { class: 'mono' }, nl.settings.holdValue(holdMs));
    const hold = h('input', { type: 'range', min: HOLD_MIN, max: HOLD_MAX, step: 50, value: holdMs, 'aria-label': nl.settings.hold });
    hold.addEventListener('input', () => {
      const ms = Number(hold.value);
      holdValue.textContent = nl.settings.holdValue(ms);
      hooks.holdIntervalChanged(ms);
    });
    const holding = h('section', {}, h('h3', {}, nl.settings.hold),
      h('div', { class: 'mix-row' }, h('div', {}, h('small', {}, nl.settings.holdHelp)), holdValue, hold));

    const crowd = h('button', { class: 'switch', role: 'switch', 'aria-label': nl.settings.crowd });
    const syncCrowd = () => crowd.setAttribute('aria-checked', String(scene.crowd));
    crowd.addEventListener('click', () => { scene.crowd = !scene.crowd; syncCrowd(); hooks.sceneChanged(scene); });
    syncCrowd();

    const sound = h('section', {}, h('h3', {}, nl.settings.sound), ...MIX_ROWS.map(([k, [name, help]]) => this.mixRow(k, name, help)));

    this.el = h('section', { class: 'panel', role: 'dialog', 'aria-label': nl.settings.title, hidden: true },
      h('header', {}, h('h2', {}, nl.settings.title), close),
      h('section', {}, h('h3', {}, nl.settings.scene),
        h('div', { class: 'field' }, h('small', {}, nl.settings.time), times),
        h('div', { class: 'field' }, h('small', {}, nl.settings.place), places),
        h('div', { class: 'mix-row' }, h('div', {}, h('b', {}, nl.settings.crowd), h('small', {}, nl.settings.crowdHelp)), crowd)),
      holding,
      sound,
      h('small', {}, nl.settings.hint),
      h('small', {}, nl.settings.shortcuts));
    addEventListener('keydown', e => { if (e.key === 'Escape') this.close(); });
  }

  get isOpen(): boolean { return !this.el.hidden; }
  open(): void { this.el.hidden = false; }
  close(): void { this.el.hidden = true; }
  toggle(): void { if (this.isOpen) this.close(); else this.open(); }

  private chips(labels: string[], start: number, pick: (i: number) => void): HTMLElement {
    const buttons = labels.map((l, i) => {
      const b = h('button', { class: 'btn' }, l);
      b.addEventListener('click', () => { pressOnly(buttons, i); pick(i); });
      return b;
    });
    pressOnly(buttons, start);
    return h('div', { class: 'chips' }, ...buttons);
  }

  private mixRow(k: BusId, name: string, help: string): HTMLElement {
    const s = this.mix[k];
    const sw = h('button', { class: 'switch', role: 'switch', 'aria-label': nl.mix.hear(name) });
    const slider = h('input', { type: 'range', min: 0, max: 100, 'aria-label': nl.mix.volume(name) });
    const sync = () => { sw.setAttribute('aria-checked', String(s.on)); slider.value = String(Math.round(s.volume * 100)); slider.disabled = !s.on; };
    sw.addEventListener('click', () => { s.on = !s.on; sync(); this.hooks.mixChanged(this.mix); });
    slider.addEventListener('input', () => { s.volume = Number(slider.value) / 100; this.hooks.mixChanged(this.mix); });
    sync();
    return h('div', { class: 'mix-row' }, h('div', {}, h('b', {}, name), h('small', {}, help)), sw, slider);
  }
}
