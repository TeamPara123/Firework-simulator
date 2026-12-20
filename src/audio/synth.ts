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
  private applauseUntil = 0;
  /** Where the sounds being made now come from; null = straight ahead, nearby. */
  private where: Spot | undefined;
  /** Weight (0..1) of the shell whose sound is being made: bigger shells thump deeper and longer. */
  private weight = 0.5;
  /** How worked up the crowd is: rises with every burst, calms down over a few seconds. */
  private excitement = 0;
  private excitedAt = 0;
  constructor(private readonly m: Mixer) {}

  private get ctx() { return this.m.ctx; }

  private out(node: AudioNode, reverb: number, bus: BusId = 'fireworks'): void { this.m.out(node, reverb, bus, this.where); }

  /** Runs `make` with its sounds placed at world point (x, y) of a sky `width` wide. */
  placed(x: number, y: number, width: number, weight: number, make: () => void): void {
    const p = placementFor(x, y, width);
    this.where = this.m.spot(p.pan, p.gain, p.cutoff, p.reverb);
    this.weight = weight;
    try { make(); } finally { this.where = undefined; this.weight = 0.5; }
  }

  /** A burst of `weight` at time t: the crowd gets more excited (a finale makes them roar). */
  excite(t: number, weight: number): void {
    this.excitement = Math.min(1.5, this.excitement * Math.exp(-Math.max(0, t - this.excitedAt) / 4) + 0.15 + 0.2 * weight);
    this.excitedAt = Math.max(this.excitedAt, t);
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

  /** Applause: many small claps at once; at most one round per second. */
  applause(t: number): void {
    if (!this.m.isOn('crowd') || t < this.applauseUntil) return;
    this.applauseUntil = t + 1;
    for (let i = 0; i < 28; i++) this.bang(t + rnd(0, 1.6), rnd(0.03, 0.06), 0, 5, 'crowd');
  }

  /** Crowd: swelling cheer, voices with vibrato, applause when it was a big one. */
  cheer(t: number, strength: number): void {
    if (!this.m.isOn('crowd')) return;
    // A single shell gets polite interest, a burst of many a roar.
    const mood = Math.exp(-Math.max(0, t - this.excitedAt) / 4) * this.excitement;
    strength = Math.min(1.6, strength * (0.55 + Math.min(1, mood)));
    const { ctx, m } = this;
    for (const [fr, v] of [[550, 0.07], [1700, 0.05]]) {
      const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 1.4;
      f.frequency.setValueAtTime(fr * 0.8, t); f.frequency.linearRampToValueAtTime(fr * 1.2, t + 0.9);
      const mod = ctx.createGain(); mod.gain.value = 0.6;
      const l = ctx.createOscillator(), lg = ctx.createGain(); l.frequency.value = rnd(5, 9); lg.gain.value = 0.4; l.connect(lg); lg.connect(mod.gain);
      const g = ctx.createGain(); g.gain.setValueAtTime(0.001, t); g.gain.linearRampToValueAtTime(v * strength, t + 0.4); g.gain.linearRampToValueAtTime(0.001, t + 1.8);
      m.noiseSource(m.noise, t, 1, 1.9).connect(f).connect(mod).connect(g); this.out(g, 0.2, 'crowd');
      l.start(t); l.stop(t + 1.9);
    }
    for (let i = 0; i < 2 + Math.round(4 * strength); i++) {
      const s = t + rnd(0, 0.8), f0 = rnd(200, 520), o = ctx.createOscillator(), vg = ctx.createGain();
      o.type = 'sawtooth'; o.frequency.setValueAtTime(f0, s); o.frequency.linearRampToValueAtTime(f0 * 1.4, s + 0.5);
      const vb = ctx.createOscillator(), vbg = ctx.createGain(); vb.frequency.value = 5.5; vbg.gain.value = 5; vb.connect(vbg); vbg.connect(o.frequency);
      vg.gain.setValueAtTime(0.001, s); vg.gain.linearRampToValueAtTime(0.035, s + 0.12); vg.gain.exponentialRampToValueAtTime(0.001, s + 0.8);
      for (const fr of [rnd(700, 950), rnd(1100, 1500)]) {
        const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = fr; f.Q.value = 5; o.connect(f); f.connect(vg);
      }
      this.out(vg, 0.3, 'crowd'); o.start(s); vb.start(s); o.stop(s + 0.9); vb.stop(s + 0.9);
    }
    if (strength > 0.6) this.applause(t + 0.7);
  }
}

/** Each effect has its own sound: `launch` for the flight up, `burst` for the explosion (t = moment of the bang). */
type EffectSound = { launch(s: Synth, t: number, flight: number): void; burst(s: Synth, t: number, w: number, dur?: number): void };
const quiet = () => {};

export const EFFECT_SOUNDS: Record<EffectId, EffectSound> = {
  peony: {
    launch: (s, t, d) => s.whistle(t, 500, 900, d, 0.04),
    burst: (s, t, w) => { s.bang(t, 0.5 + 0.5 * w, 900, 0.55); s.cheer(t + 0.25, w); },
  },
  chrys: {
    launch: (s, t, d) => s.whistle(t, 700, 1500, d, 0.035),
    burst: (s, t, w) => {
      s.bang(t, 0.45 + 0.4 * w, 1100, 0.7); s.hiss(t + 0.1, 1.8, 0.1, 3500);
      for (let i = 0; i < 6; i++) s.bang(t + rnd(0.2, 1.4), 0.12, 5000, 6);
      s.cheer(t + 0.3, w);
    },
  },
  willow: {
    launch: (s, t, d) => s.whistle(t, 220, 480, d, 0.05),
    burst: (s, t, w) => { s.bang(t, 0.6 + 0.4 * w, 500, 0.35); s.hiss(t + 0.15, 1.9, 0.07, 2000); s.cheer(t + 0.4, w); },
  },
  ring: {
    launch: (s, t, d) => s.whistle(t + Math.max(0, d - 0.35), 1200, 1900, 0.35, 0.05),
    burst: (s, t, w) => { s.bang(t, 0.35, 2600, 1.3); s.bloop(t, 520, 160, 0.18 + 0.1 * w); s.cheer(t + 0.2, w * 0.6); },
  },
  heart: {
    launch: (s, t, d) => s.whistle(t, 600, 720, d, 0.03),
    burst: (s, t, w) => { s.bang(t, 0.3, 1200, 0.8); [660, 880, 1320].forEach((f, i) => s.bell(t + 0.1 + i * 0.16, f, 0.1)); s.cheer(t + 0.3, w); },
  },
  star: {
    launch: (s, t, d) => s.whistle(t, 900, 2400, d, 0.035),
    burst: (s, t, w) => {
      s.bang(t, 0.3, 3000, 1);
      for (let i = 0; i < 6; i++) s.bell(t + 0.05 + i * 0.07, 1000 + i * 230, 0.06, 'triangle');
      s.cheer(t + 0.3, w * 0.7);
    },
  },
  crackle: {
    launch: (s, t, d) => s.whistle(t, 1000, 1700, d, 0.03),
    burst: (s, t, w) => {
      s.bang(t, 0.3, 1500, 0.9);
      for (let i = 0; i < 16; i++) s.bang(t + rnd(0.1, 1.6), rnd(0.1, 0.22), 6000, 7);
      s.cheer(t + 0.5, w * 0.6);
    },
  },
  scream: {
    launch: (s, t, d) => s.whistle(t, 800, 4300, d, 0.11),
    burst: (s, t) => {
      s.bang(t, 0.45, 1000, 0.6);
      for (let i = 0; i < 12; i++) s.whistle(t + rnd(0.05, 1.2), rnd(3000, 4600), rnd(500, 1100), rnd(0.7, 1.4), 0.08);
      s.cheer(t + 0.3, 1);
    },
  },
  dahlia: {
    launch: (s, t, d) => s.whistle(t, 450, 800, d, 0.04),
    burst: (s, t, w) => { s.bang(t, 0.55 + 0.4 * w, 800, 0.5); s.hiss(t + 0.2, 1.5, 0.05, 2500); s.cheer(t + 0.3, w); },
  },
  palm: {
    launch: (s, t, d) => s.whistle(t, 260, 520, d, 0.05),
    burst: (s, t, w) => { s.bang(t, 0.65 + 0.35 * w, 450, 0.32); s.hiss(t + 0.1, 1.9, 0.08, 1800); s.cheer(t + 0.4, w); },
  },
  kamuro: {
    launch: (s, t, d) => s.whistle(t, 240, 460, d, 0.045),
    burst: (s, t, w) => {
      s.bang(t, 0.55 + 0.4 * w, 600, 0.4); s.hiss(t + 0.15, 1.9, 0.1, 3000);
      for (let i = 0; i < 10; i++) s.bang(t + rnd(0.5, 2.4), rnd(0.05, 0.1), 6000, 7);
      s.cheer(t + 0.6, w);
    },
  },
  crossette: {
    launch: (s, t, d) => s.whistle(t, 700, 1300, d, 0.035),
    burst: (s, t, w) => {
      s.bang(t, 0.4 + 0.3 * w, 1200, 0.8);
      for (let i = 0; i < 8; i++) s.bang(t + 0.5 + rnd(0, 0.12), rnd(0.12, 0.2), 2200, 1.4);   // the stars cracking open
      s.cheer(t + 0.7, w * 0.8);
    },
  },
  strobe: {
    launch: (s, t, d) => s.whistle(t, 900, 1600, d, 0.03),
    burst: (s, t, w) => {
      s.bang(t, 0.35, 1400, 0.9);
      for (let i = 0; i < 20; i++) s.bang(t + 0.2 + i * 0.09 + rnd(0, 0.03), 0.07, 5000, 6);
      s.cheer(t + 0.4, w * 0.6);
    },
  },
  change: {
    launch: (s, t, d) => s.whistle(t, 600, 1100, d, 0.035),
    burst: (s, t, w) => { s.bang(t, 0.5 + 0.4 * w, 900, 0.55); s.bell(t + 0.9, 740, 0.05); s.cheer(t + 0.3, w); },
  },
  double: {
    launch: (s, t, d) => s.whistle(t, 500, 1000, d, 0.04),
    burst: (s, t, w) => { s.bang(t, 0.4 + 0.3 * w, 1000, 0.7); s.bang(t + 0.55, 0.55 + 0.4 * w, 800, 0.5); s.cheer(t + 0.8, w); },
  },
  salute: {
    launch: (s, t, d) => s.whistle(t, 400, 700, d, 0.025),
    burst: (s, t, w) => { s.bang(t, 1, 2400, 1.25); s.bang(t + 0.01, 0.6 + 0.3 * w, 500, 0.3); s.cheer(t + 0.35, 0.5 + 0.5 * w); },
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
    burst: (s, t, w) => { s.bang(t, 0.5 + 0.3 * w, 700, 0.6); s.hiss(t, 1.2, 0.08, 2500); s.cheer(t + 0.4, w * 0.6); },
  },
  fountain: {
    launch: quiet,
    burst: (s, t, _w, dur = 0.2) => {   // one hiss lasts at most 1.9 s: a longer spray chains them
      for (let k = 0; k < dur; k += 1.6) s.hiss(t + k, Math.min(1.9, dur - k + 0.15), 0.05, 2800);
    },
  },
};

/** Effects whose stray whistles after the burst would sound wrong. */
const NO_STRAYS = new Set<EffectId>(['scream', 'candle', 'fancake', 'mine', 'fountain', 'salute']);

/** Connects the engine to the synth: mortar + whistle on launch, the effect's bang plus stray whistles on burst. */
export function fireworkSounds(getSynth: () => Synth | null, now: () => number, width: () => number): FireworkSounds {
  return {
    launch(effect, flight, x) {
      const s = getSynth(); if (!s) return;
      const t = now();
      s.placed(x, 1, width(), 0.5, () => { if (kindOf(effect) === 'shell') s.mortar(t, flight); EFFECT_SOUNDS[effect].launch(s, t, flight); });
    },
    burst(effect, delay, weight, duration, at) {
      const s = getSynth(); if (!s) return;
      const t = now() + delay;
      if (kindOf(effect) === 'shell') s.excite(t, weight);   // fountain sprays and candle balls don't count as bursts
      s.placed(at.x, at.y, width(), weight, () => {
        EFFECT_SOUNDS[effect].burst(s, t, weight, duration);
        if (!NO_STRAYS.has(effect)) for (let i = 0; i < 3; i++) s.whistle(t + rnd(0, 0.6), rnd(2500, 3600), rnd(700, 1200), 0.8, 0.05);
      });
    },
  };
}
