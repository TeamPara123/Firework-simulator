import type { Place } from '../engine/render/scene';

/** Where a sound comes from, as the listener (standing by the crowd, mid-screen) hears it. */
export interface Placement {
  /** Stereo position, -1 (left) .. 1 (right). */
  pan: number;
  /** Loudness factor for the distance, 0..1. */
  gain: number;
  /** Air swallows the highs: low-pass cutoff in Hz, lower when farther away. */
  cutoff: number;
  /** Extra reverb send for distant sounds (more room, less direct sound). */
  reverb: number;
}

/** How far the edges of the screen are panned: never fully to one ear, that sounds like headphones gone wrong. */
const PAN_WIDTH = 0.8;

/**
 * Placement of a sound at world point (x, y), y = 1 the ground at the horizon, 0 the top of the sky;
 * `width` is the sky's width in world units. A burst high up is far away: softer, duller, more reverb.
 */
export function placementFor(x: number, y: number, width: number): Placement {
  const dx = width > 0 ? (x / width) * 2 - 1 : 0;
  const pan = Math.max(-1, Math.min(1, dx)) * PAN_WIDTH;
  const dist = Math.hypot(Math.max(0, 1 - y), dx * 0.5);   // 0 nearby on the ground .. about 1.1 top corner
  return {
    pan,
    gain: Math.min(1, 1.1 / (1 + 0.35 * dist)),
    // Gentle: the crackle, glitter and whistles live in the highs and must stay audible next to music.
    cutoff: 16000 * Math.pow(0.5, Math.min(1.2, dist)),
    reverb: 0.15 + 0.35 * Math.min(1, dist),
  };
}

/** The space a place sounds like: an impulse response made of decaying noise plus echoes off what is there. */
export interface RoomSpec {
  /** Seconds of reverb tail. */
  length: number;
  /** How fast the tail decays (power of the fade). */
  decay: number;
  /** How much reverb is heard. */
  wet: number;
  /** 0..1: how much the tail is darkened (trees and water swallow the highs). */
  damping: number;
  /** Echoes off far shores, cliffs or buildings: [seconds, strength]. */
  echoes: [number, number][];
}

export const ROOMS: Record<Place, RoomSpec> = {
  // Water carries sound far: a long tail and a clear echo back from the far shore.
  lake: { length: 3.2, decay: 2.2, wet: 0.45, damping: 0.35, echoes: [[0.55, 0.35], [1.15, 0.15]] },
  // Trees break the sound up: dense, dark, no clear echo.
  forest: { length: 2.4, decay: 2.8, wet: 0.4, damping: 0.7, echoes: [] },
  // Open sea: almost nothing comes back.
  sea: { length: 1.6, decay: 3.2, wet: 0.22, damping: 0.4, echoes: [] },
  // Cliffs: one hard echo.
  coast: { length: 2.6, decay: 2.4, wet: 0.38, damping: 0.3, echoes: [[0.85, 0.45]] },
  // Buildings: short, bright reflections that rattle around.
  city: { length: 2.0, decay: 2.6, wet: 0.42, damping: 0.15, echoes: [[0.12, 0.3], [0.21, 0.25], [0.33, 0.2], [0.5, 0.12]] },
};

/** Fills an impulse response for a room (one array per channel); `rng` gives the noise. */
export function fillImpulse(room: RoomSpec, sampleRate: number, channels: Float32Array[], rng: () => number): void {
  const n = channels[0].length, a = room.damping * 0.9;
  for (const d of channels) {
    let lp = 0;
    for (let i = 0; i < n; i++) {
      lp = lp * a + (rng() * 2 - 1) * (1 - a);   // one-pole low-pass: darker tail with more damping
      d[i] = lp * Math.pow(1 - i / n, room.decay) / (1 - a * 0.6);
    }
    for (const [sec, g] of room.echoes) {
      // An echo is a short burst of the sound coming back, a little smeared.
      const at = Math.floor(sec * sampleRate * (0.98 + rng() * 0.04)), len = Math.floor(0.03 * sampleRate);
      for (let i = 0; i < len && at + i < n; i++) d[at + i] += (rng() * 2 - 1) * g * Math.pow(1 - i / len, 2) * 14;
    }
  }
}
