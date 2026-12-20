import type { Place } from '../engine/render/scene';
import { ROOMS, fillImpulse } from './space';

/**
 * The audio graph: one AudioContext, a bus per kind of sound, a shared reverb that sounds like the chosen place,
 * and the noise buffers the synth plays from. Created on the first user gesture (browsers require that).
 */
export type BusId = 'fireworks' | 'crowd' | 'music';
/** Inputs of a placed sound (see Mixer.spot). */
export interface Spot { dry: AudioNode; hall: AudioNode }
export interface BusSetting { on: boolean; volume: number }
export type MixSettings = Record<BusId, BusSetting>;

const STORAGE_KEY = 'vuurwerk-geluid-v2';
const V1_KEY = 'vuurwerk-geluid-v1';

export function loadMix(): MixSettings {
  const mix: MixSettings = { fireworks: { on: true, volume: 1 }, crowd: { on: true, volume: 1 }, music: { on: true, volume: 1 } };
  try {
    const v2 = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
    if (v2) { for (const k of Object.keys(mix) as BusId[]) Object.assign(mix[k], v2[k]); return mix; }
    const v1 = JSON.parse(localStorage.getItem(V1_KEY) || 'null');   // carry over v1's choices once
    if (v1) { Object.assign(mix.fireworks, rename(v1.vuur)); Object.assign(mix.crowd, rename(v1.pub)); Object.assign(mix.music, rename(v1.muz)); }
  } catch { /* defaults */ }
  return mix;
}
const rename = (o?: { aan?: boolean; vol?: number }) => (o ? { on: o.aan ?? true, volume: o.vol ?? 1 } : {});

export function saveMix(mix: MixSettings): void {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(mix)); } catch { /* private mode */ }
}

export class Mixer {
  readonly ctx: BaseAudioContext;
  /** Noise that dies away fast (bangs), and plain noise (hiss, crowd). */
  readonly decayNoise: AudioBuffer;
  readonly noise: AudioBuffer;
  /** Fireworks go to `fire` (dry) and `fireHall` (reverb send); the crowd has its own bus. */
  readonly fire: GainNode;
  readonly fireHall: GainNode;
  readonly crowd: GainNode;
  readonly hall: GainNode;
  /** Songs go straight to the speakers, past the compressor, so the fireworks don't pump the music. */
  readonly music: GainNode;
  private readonly conv: ConvolverNode;
  private readonly wet: GainNode;
  private place: Place | null = null;

  /** `ctx`: a context of your own, e.g. an OfflineAudioContext to render sounds for a check. */
  constructor(private mix: MixSettings, place: Place = 'lake', ctx: BaseAudioContext = new AudioContext()) {
    this.ctx = ctx;
    const master = ctx.createGain(); master.gain.value = 0.8;
    const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -18; comp.ratio.value = 6;
    // A limiter after the compressor: a finale (or one big bang) must never clip.
    const limit = ctx.createDynamicsCompressor();
    limit.threshold.value = -2; limit.knee.value = 0; limit.ratio.value = 20; limit.attack.value = 0.001; limit.release.value = 0.12;
    master.connect(comp); comp.connect(limit); limit.connect(ctx.destination);

    // Reverb: decaying noise plus echoes, shaped like the place (see setPlace).
    this.conv = ctx.createConvolver();
    this.hall = ctx.createGain();
    this.wet = ctx.createGain();
    this.hall.connect(this.conv); this.conv.connect(this.wet); this.wet.connect(comp);
    this.setPlace(place);

    this.music = ctx.createGain(); this.music.connect(ctx.destination);
    this.crowd = ctx.createGain(); this.crowd.connect(master);
    const crowdSend = ctx.createGain(); crowdSend.gain.value = 0.3; this.crowd.connect(crowdSend); crowdSend.connect(this.hall);
    this.fire = ctx.createGain(); this.fire.connect(master);
    this.fireHall = ctx.createGain(); this.fireHall.connect(this.hall);

    this.decayNoise = ctx.createBuffer(1, ctx.sampleRate * 1.5, ctx.sampleRate);
    this.noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const a = this.decayNoise.getChannelData(0), b = this.noise.getChannelData(0);
    for (let i = 0; i < a.length; i++) a[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / a.length, 3);
    for (let i = 0; i < b.length; i++) b[i] = Math.random() * 2 - 1;
    this.apply(mix);
  }

  get now(): number { return this.ctx.currentTime; }

  /** Makes the reverb sound like a place: a long echoing lake, a dark forest, rattling city streets. */
  setPlace(place: Place): void {
    if (place === this.place) return;
    this.place = place;
    const room = ROOMS[place], ctx = this.ctx, n = Math.floor(ctx.sampleRate * room.length);
    const imp = ctx.createBuffer(2, n, ctx.sampleRate);
    fillImpulse(room, ctx.sampleRate, [imp.getChannelData(0), imp.getChannelData(1)], Math.random);
    this.conv.buffer = imp;
    this.wet.gain.setTargetAtTime(room.wet, ctx.currentTime, 0.05);
  }
  isOn(bus: BusId): boolean { return this.mix[bus].on; }

  apply(mix: MixSettings): void {
    this.mix = mix;
    const t = this.ctx.currentTime, f = mix.fireworks, c = mix.crowd, m = mix.music;
    this.music.gain.setTargetAtTime(m.on ? m.volume : 0, t, 0.02);
    this.fire.gain.setTargetAtTime(f.on ? f.volume : 0, t, 0.02);
    this.fireHall.gain.setTargetAtTime(f.on ? 1 : 0, t, 0.02);
    this.crowd.gain.setTargetAtTime(c.on ? c.volume : 0, t, 0.02);
  }

  /** Sends a node to the speakers: fireworks with some reverb, or to the crowd bus. */
  out(node: AudioNode, reverb: number, bus: BusId = 'fireworks', via?: Spot): void {
    if (bus === 'crowd') { node.connect(this.crowd); return; }
    node.connect(via?.dry ?? this.fire);
    if (reverb) { const s = this.ctx.createGain(); s.gain.value = reverb; node.connect(s); s.connect(via?.hall ?? this.fireHall); }
  }

  /**
   * Inputs that place a sound in space: softer and duller when far away, panned left or right,
   * with more of it in the reverb. Feeds the fireworks bus like `out` does.
   */
  spot(pan: number, gain: number, cutoff: number, reverb: number): Spot {
    const ctx = this.ctx;
    const dry = ctx.createGain(); dry.gain.value = gain;
    const air = ctx.createBiquadFilter(); air.type = 'lowpass'; air.frequency.value = cutoff; air.Q.value = 0.5;
    const p = ctx.createStereoPanner(); p.pan.value = pan;
    dry.connect(air).connect(p).connect(this.fire);
    const hall = ctx.createGain(); hall.gain.value = gain * (1 + reverb);
    const hp = ctx.createStereoPanner(); hp.pan.value = pan * 0.5;   // the reverb comes from a wider area
    hall.connect(hp).connect(this.fireHall);
    return { dry, hall };
  }

  /** A noise source starting at t; plain noise starts at a random offset so repeats don't sound alike. */
  noiseSource(buf: AudioBuffer, t: number, rate: number, dur?: number): AudioBufferSourceNode {
    const b = this.ctx.createBufferSource(); b.buffer = buf; b.playbackRate.value = rate;
    b.start(t, buf === this.noise ? Math.random() * 0.4 : 0);
    if (dur) b.stop(t + dur);
    return b;
  }

  /** Plays a decoded song on the music bus at context time `when`, from `offsetSec`; returns a stop function. */
  playBuffer(buffer: AudioBuffer, when: number, offsetSec: number): () => void {
    const src = this.ctx.createBufferSource(); src.buffer = buffer; src.connect(this.music);
    src.start(when, offsetSec);
    return () => { try { src.stop(); } catch { /* already stopped */ } src.disconnect(); };
  }

  suspend(): Promise<void> { return this.ctx instanceof AudioContext ? this.ctx.suspend() : Promise.resolve(); }
  resume(): Promise<void> {
    return this.ctx instanceof AudioContext && this.ctx.state === 'suspended' ? this.ctx.resume() : Promise.resolve();
  }
}
