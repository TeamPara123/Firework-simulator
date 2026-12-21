import type { BusId, Mixer, Spot } from './mixer';
import { placementFor } from './space';
import { kindOf, type EffectId } from '../engine/shells';
import type { FireworkSounds } from '../engine/fireworks';
import { rnd } from '../util/random';

/**
 * Every sound is synthesised live in the browser (v1's synth, unchanged in character).
 * All functions take an absolute AudioContext time `t`, so they can be planned ahead exactly.
 */
export class Synth {
  /** Where the sounds being made now come from; null = straight ahead, nearby. */
  private where: Spot | undefined;
  /** Weight (0..1) of the shell whose sound is being made: bigger shells thump deeper and longer. */
  private weight = 0.5;
  /**
   * How much detail a sound gets (0.2..1): lower when many bursts sound at once, so a finale never asks
   * more of the audio thread than it can render in time (that is what makes the sound stutter).
   */
  detail = 1;
  constructor(private readonly m: Mixer) {}

  /** `n` repeats (pops, crackles, bells) scaled to the current detail, at least one. */
  many(n: number): number { return Math.max(1, Math.round(n * this.detail)); }

  private get ctx() { return this.m.ctx; }

  private out(node: AudioNode, reverb: number, bus: BusId = 'fireworks'): void { this.m.out(node, reverb, bus, this.where); }

  /** Runs `make` with its sounds placed at world point (x, y) of a sky `width` wide. */
  placed(x: number, y: number, width: number, weight: number, make: () => void): void {
    const p = placementFor(x, y, width);
    this.where = this.m.spot(p.pan, p.gain, p.cutoff, p.reverb);
    this.weight = weight;
    try { make(); } finally { this.where = undefined; this.weight = 0.5; this.detail = 1; }
  }

  /** Bang: low thump, a sharp click and decaying noise. rate ≥ 4 gives a tiny crackle instead. */
  bang(t: number, vol: number, cutoff: number, rate: number, bus: BusId = 'fireworks'): void {
    const { ctx, m } = this;
    if (rate >= 4) {
      const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = rnd(2500, 7000); f.Q.value = 1.5;
      const g = ctx.createGain(); g.gain.setValueAtTime(vol * 1.6, t); g.gain.exponentialRampToValueAtTime(0.001, t + rnd(0.008, 0.025));
      m.noiseSource(m.noise, t, 1, 0.04).connect(f).connect(g); this.out(g, 0.15, bus); return;
    }
    rate *= rnd(0.9, 1.1);
    const f = ctx.createBiquadFilter(); f.type = 'lowpass';
    f.frequency.setValueAtTime(cutoff * rnd(0.9, 1.1), t); f.frequency.exponentialRampToValueAtTime(70, t + 1);
    const g = ctx.createGain(); g.gain.value = vol;
    m.noiseSource(m.decayNoise, t, rate, 1.5).connect(f).connect(g); this.out(g, 0.5);
    if (vol >= 0.25 && rate < 2) {
      // The thump you feel in your chest: lower and longer for bigger shells.
      const o = ctx.createOscillator(), og = ctx.createGain(), w = this.weight, len = 0.55 + 0.6 * w;
      o.frequency.setValueAtTime((70 + 60 * rate) * (1.25 - 0.5 * w), t); o.frequency.exponentialRampToValueAtTime(26 + 10 * (1 - w), t + len * 0.75);
      og.gain.setValueAtTime(vol * (0.9 + 0.4 * w), t); og.gain.exponentialRampToValueAtTime(0.001, t + len);
      o.connect(og); this.out(og, 0.4); o.start(t); o.stop(t + len + 0.1);
      const c = ctx.createBiquadFilter(); c.type = 'highpass'; c.frequency.value = 1800;   // sharp crack
      const cg = ctx.createGain(); cg.gain.setValueAtTime(vol * 0.6, t); cg.gain.exponentialRampToValueAtTime(0.001, t + 0.07);
      m.noiseSource(m.noise, t, 1, 0.1).connect(c).connect(cg); this.out(cg, 0.3);
    }
  }

  /** Launch: thump from the mortar and a hiss going up. */
  mortar(t: number, flight: number): void {
    const { ctx, m } = this, l = Math.min(flight, 1.6);
    const o = ctx.createOscillator(), og = ctx.createGain();
    o.frequency.setValueAtTime(110, t); o.frequency.exponentialRampToValueAtTime(40, t + 0.2);
    og.gain.setValueAtTime(0.5, t); og.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
    o.connect(og); this.out(og, 0.2); o.start(t); o.stop(t + 0.35);
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 1.2;
    f.frequency.setValueAtTime(500, t); f.frequency.exponentialRampToValueAtTime(2800, t + l);
    const g = ctx.createGain(); g.gain.setValueAtTime(0.001, t); g.gain.linearRampToValueAtTime(0.07, t + 0.15); g.gain.exponentialRampToValueAtTime(0.001, t + l);
    m.noiseSource(m.noise, t, 1, l + 0.1).connect(f).connect(g); this.out(g, 0.3);
  }

  /** Crackling hiss of sparks: noise with flickering loudness. */
  hiss(t: number, dur: number, vol: number, highpass: number): void {
    const { ctx, m } = this, l = Math.min(dur, 1.9);
    const f = ctx.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = highpass;
    const mod = ctx.createGain(); mod.gain.value = 0.5;
    const lfo = ctx.createOscillator(), lg = ctx.createGain(); lfo.type = 'sawtooth'; lfo.frequency.value = rnd(35, 60); lg.gain.value = 0.5;
    lfo.connect(lg); lg.connect(mod.gain);
    const g = ctx.createGain(); g.gain.setValueAtTime(0.001, t); g.gain.linearRampToValueAtTime(vol, t + 0.1); g.gain.exponentialRampToValueAtTime(0.001, t + l);
    m.noiseSource(m.noise, t, 1, l + 0.1).connect(f).connect(mod).connect(g); this.out(g, 0.25);
    lfo.start(t); lfo.stop(t + l + 0.1);
  }

  /** Bell: fundamental plus fast-fading overtones. */
  bell(t: number, freq: number, vol: number, type: OscillatorType = 'sine'): void {
    const { ctx } = this;
    for (const [k, a, l] of [[1, 1, 1.4], [2.76, 0.4, 0.7], [5.4, 0.15, 0.35]]) {
      const o = ctx.createOscillator(), g = ctx.createGain(); o.type = k === 1 ? type : 'sine'; o.frequency.value = freq * k;
      g.gain.setValueAtTime(vol * a, t); g.gain.exponentialRampToValueAtTime(0.001, t + l);
      o.connect(g); this.out(g, 0.5); o.start(t); o.stop(t + l + 0.05);
    }
  }

  /** A tone that drops fast: "bloop". */
  bloop(t: number, f0: number, f1: number, vol: number): void {
    const { ctx } = this;
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + 0.3);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.4);
    o.connect(g); this.out(g, 0.35); o.start(t); o.stop(t + 0.45);
  }

  /** Whistle: pure tone, an overtone, vibrato and a bit of breath. */
  whistle(t: number, f0: number, f1: number, dur: number, vol: number): void {
    const { ctx, m } = this;
    const o = ctx.createOscillator(), o2 = ctx.createOscillator(), g2 = ctx.createGain(), mix = ctx.createGain();
    o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    o2.frequency.setValueAtTime(f0 * 2.01, t); o2.frequency.exponentialRampToValueAtTime(f1 * 2.01, t + dur);
    g2.gain.value = 0.25; o2.connect(g2);
    const l = ctx.createOscillator(), lg = ctx.createGain(); l.frequency.value = rnd(10, 22); lg.gain.value = f0 * 0.03;
    l.connect(lg); lg.connect(o.frequency); lg.connect(o2.frequency);
    mix.gain.setValueAtTime(0.001, t); mix.gain.linearRampToValueAtTime(vol, t + 0.05);
    mix.gain.setValueAtTime(vol, t + dur * 0.6); mix.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(mix); g2.connect(mix);
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 6;
    f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const ng = ctx.createGain(); ng.gain.value = vol * 3;
    m.noiseSource(m.noise, t, 1, dur + 0.1).connect(f).connect(ng).connect(mix);
    this.out(mix, 0.35);
    for (const x of [o, o2, l]) { x.start(t); x.stop(t + dur + 0.05); }
  }
}

/** Each effect has its own sound: `launch` for the flight up, `burst` for the explosion (t = moment of the bang). */
type EffectSound = { launch(s: Synth, t: number, flight: number): void; burst(s: Synth, t: number, w: number, dur?: number): void };
const quiet = () => {};

export const EFFECT_SOUNDS: Record<EffectId, EffectSound> = {
  peony: {
    launch: (s, t, d) => s.whistle(t, 500, 900, d, 0.04),
    burst: (s, t, w) => { s.bang(t, 0.5 + 0.5 * w, 900, 0.55); },
  },
  chrys: {
    launch: (s, t, d) => s.whistle(t, 700, 1500, d, 0.035),
    burst: (s, t, w) => {
      s.bang(t, 0.45 + 0.4 * w, 1100, 0.7); s.hiss(t + 0.1, 1.8, 0.1, 3500);
      for (let i = s.many(6); i > 0; i--) s.bang(t + rnd(0.2, 1.4), 0.12, 5000, 6);
    },
  },
  willow: {
    launch: (s, t, d) => s.whistle(t, 220, 480, d, 0.05),
    burst: (s, t, w) => { s.bang(t, 0.6 + 0.4 * w, 500, 0.35); s.hiss(t + 0.15, 1.9, 0.07, 2000); },
  },
  ring: {
    launch: (s, t, d) => s.whistle(t + Math.max(0, d - 0.35), 1200, 1900, 0.35, 0.05),
    burst: (s, t, w) => { s.bang(t, 0.35, 2600, 1.3); s.bloop(t, 520, 160, 0.18 + 0.1 * w); },
  },
  heart: {
    launch: (s, t, d) => s.whistle(t, 600, 720, d, 0.03),
    burst: (s, t) => { s.bang(t, 0.3, 1200, 0.8); [660, 880, 1320].forEach((f, i) => s.bell(t + 0.1 + i * 0.16, f, 0.1)); },
  },
  star: {
    launch: (s, t, d) => s.whistle(t, 900, 2400, d, 0.035),
    burst: (s, t) => {
      s.bang(t, 0.3, 3000, 1);
      for (let i = 0, k = s.many(6); i < k; i++) s.bell(t + 0.05 + i * 0.07, 1000 + i * 230, 0.06, 'triangle');
    },
  },
  crackle: {
    launch: (s, t, d) => s.whistle(t, 1000, 1700, d, 0.03),
    burst: (s, t) => {
      s.bang(t, 0.3, 1500, 0.9);
      for (let i = s.many(16); i > 0; i--) s.bang(t + rnd(0.1, 1.6), rnd(0.1, 0.22), 6000, 7);
    },
  },
  scream: {
    launch: (s, t, d) => s.whistle(t, 800, 4300, d, 0.11),
    burst: (s, t) => {
      s.bang(t, 0.45, 1000, 0.6);
      for (let i = s.many(12); i > 0; i--) s.whistle(t + rnd(0.05, 1.2), rnd(3000, 4600), rnd(500, 1100), rnd(0.7, 1.4), 0.08);
    },
  },
  dahlia: {
    launch: (s, t, d) => s.whistle(t, 450, 800, d, 0.04),
    burst: (s, t, w) => { s.bang(t, 0.55 + 0.4 * w, 800, 0.5); s.hiss(t + 0.2, 1.5, 0.05, 2500); },
  },
  palm: {
    launch: (s, t, d) => s.whistle(t, 260, 520, d, 0.05),
    burst: (s, t, w) => { s.bang(t, 0.65 + 0.35 * w, 450, 0.32); s.hiss(t + 0.1, 1.9, 0.08, 1800); },
  },
  kamuro: {
    launch: (s, t, d) => s.whistle(t, 240, 460, d, 0.045),
    burst: (s, t, w) => {
      s.bang(t, 0.55 + 0.4 * w, 600, 0.4); s.hiss(t + 0.15, 1.9, 0.1, 3000);
      for (let i = s.many(10); i > 0; i--) s.bang(t + rnd(0.5, 2.4), rnd(0.05, 0.1), 6000, 7);
    },
  },
  crossette: {
    launch: (s, t, d) => s.whistle(t, 700, 1300, d, 0.035),
    burst: (s, t, w) => {
      s.bang(t, 0.4 + 0.3 * w, 1200, 0.8);
      for (let i = s.many(8); i > 0; i--) s.bang(t + 0.5 + rnd(0, 0.12), rnd(0.12, 0.2), 2200, 1.4);   // the stars cracking open
    },
  },
  strobe: {
    launch: (s, t, d) => s.whistle(t, 900, 1600, d, 0.03),
    burst: (s, t) => {
      s.bang(t, 0.35, 1400, 0.9);
      for (let i = 0, k = s.many(20); i < k; i++) s.bang(t + 0.2 + i * (1.8 / k) + rnd(0, 0.03), 0.07, 5000, 6);   // fewer pops, same length
    },
  },
  change: {
    launch: (s, t, d) => s.whistle(t, 600, 1100, d, 0.035),
    burst: (s, t, w) => { s.bang(t, 0.5 + 0.4 * w, 900, 0.55); s.bell(t + 0.9, 740, 0.05); },
  },
  double: {
    launch: (s, t, d) => s.whistle(t, 500, 1000, d, 0.04),
    burst: (s, t, w) => { s.bang(t, 0.4 + 0.3 * w, 1000, 0.7); s.bang(t + 0.55, 0.55 + 0.4 * w, 800, 0.5); },
  },
  salute: {
    launch: (s, t, d) => s.whistle(t, 400, 700, d, 0.025),
    burst: (s, t, w) => { s.bang(t, 1, 2400, 1.25); s.bang(t + 0.01, 0.6 + 0.3 * w, 500, 0.3); },
  },
  candle: {   // a dull pop from the tube, a soft crackle where the ball burns out
    launch: (s, t) => s.bloop(t, 220, 90, 0.25),
    burst: (s, t) => s.bang(t, 0.06, 0, 5),
  },
  fancake: {
    launch: (s, t) => s.bloop(t, 260, 100, 0.22),
    burst: quiet,
  },
  mine: {
    launch: quiet,
    burst: (s, t, w) => { s.bang(t, 0.5 + 0.3 * w, 700, 0.6); s.hiss(t, 1.2, 0.08, 2500); },
  },
  fountain: {
    launch: quiet,
    burst: (s, t, _w, dur = 0.2) => {   // one hiss lasts at most 1.9 s: a longer spray chains them
      for (let k = 0; k < dur; k += 1.6) s.hiss(t + k, Math.min(1.9, dur - k + 0.15), 0.05, 2800);
    },
  },
};

/** Counts events in the last `window` seconds of audio time. */
export class Density {
  private times: number[] = [];
  constructor(private readonly window: number) {}
  /** Adds an event at t and returns how many fall within the window around it, this one included. */
  add(t: number): number {
    this.times = this.times.filter(x => Math.abs(t - x) < this.window);
    this.times.push(t);
    return this.times.length;
  }
}

/** Full detail up to 3 bursts at once, down to a fifth at 11 or more. */
export const detailFor = (busy: number): number => Math.max(0.2, Math.min(1, 1.3 - 0.1 * busy));

/** Effects whose stray whistles after the burst would sound wrong. */
const NO_STRAYS = new Set<EffectId>(['scream', 'candle', 'fancake', 'mine', 'fountain', 'salute']);

/** Connects the engine to the synth: mortar + whistle on launch, the effect's bang plus stray whistles on burst. */
export function fireworkSounds(getSynth: () => Synth | null, now: () => number, width: () => number): FireworkSounds {
  const bursts = new Density(1.5), launches = new Density(1.5);
  return {
    launch(effect, flight, x) {
      const s = getSynth(); if (!s) return;
      const t = now(), busy = launches.add(t);
      s.placed(x, 1, width(), 0.5, () => {
        if (kindOf(effect) === 'shell') s.mortar(t, flight);
        if (busy <= 6) EFFECT_SOUNDS[effect].launch(s, t, flight);   // in a barrage the whistles drown anyway
      });
    },
    burst(effect, delay, weight, duration, at) {
      const s = getSynth(); if (!s) return;
      const t = now() + delay;
      s.detail = detailFor(bursts.add(t));
      s.placed(at.x, at.y, width(), weight, () => {
        EFFECT_SOUNDS[effect].burst(s, t, weight, duration);
        if (!NO_STRAYS.has(effect)) for (let i = Math.floor(3 * s.detail); i > 0; i--) s.whistle(t + rnd(0, 0.6), rnd(2500, 3600), rnd(700, 1200), 0.8, 0.05);
      });
    },
  };
}
