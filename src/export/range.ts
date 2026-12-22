import type { Song } from '../audio/music';
import { expandShots, type Shot } from '../engine/scheduler';
import { burnTime } from '../engine/shells';
import type { Show } from '../show/model';
import { TAIL_MS } from '../show/player';

/** A stretch of a show, in ms. */
export interface Range { from: number; to: number }

/** Quiet sky before the first launch, and after the last star: long enough for the last bang to ring out. */
export const BEFORE_MS = 1000;
export const AFTER_MS = 2500;
/** The shortest video. */
export const MIN_MS = 1000;

/** When one shot can be seen: from its launch until its last star is out. */
export const shotSpan = (s: Shot): Range =>
  ({ from: Math.max(0, s.launch), to: s.bang + burnTime(s.cue.effect, s.target.y, s.cue.intervalMs / 1000) * 1000 });

export interface VideoTimes {
  shots: Shot[];
  /** From the first launch to the last star; null without fireworks. */
  fireworks: Range | null;
  /** From the start of the show to the end of the song or the fireworks, whichever is last. */
  whole: Range;
  /** What a video shows unless chosen otherwise: the fireworks and a little around them, however long the song is. */
  standard: Range;
}

export function videoTimes(show: Show, song: Song | null): VideoTimes {
  const shots = expandShots(show), spans = shots.map(shotSpan);
  const fireworks = spans.length
    ? { from: Math.min(...spans.map(s => s.from)), to: Math.max(...spans.map(s => s.to)) } : null;
  const songEnd = song ? (show.music?.offsetMs ?? 0) + song.duration : 0;
  const whole = { from: 0, to: Math.ceil(Math.max(songEnd, fireworks ? fireworks.to + AFTER_MS : TAIL_MS)) };
  const standard = fireworks ? { from: Math.max(0, fireworks.from - BEFORE_MS), to: Math.ceil(fireworks.to + AFTER_MS) } : whole;
  return { shots, fireworks, whole, standard };
}

/** Moves one end of the range; it stays inside the show and at least MIN_MS from the other end. */
export function moveEnd(r: Range, end: 'from' | 'to', t: number, whole: Range): Range {
  return end === 'from'
    ? { from: Math.max(whole.from, Math.min(t, r.to - MIN_MS)), to: r.to }
    : { from: r.from, to: Math.min(whole.to, Math.max(t, r.from + MIN_MS)) };
}

/** Moves the whole range, keeping its length. */
export function shiftRange(r: Range, by: number, whole: Range): Range {
  const d = Math.max(whole.from - r.from, Math.min(by, whole.to - r.to));
  return { from: r.from + d, to: r.to + d };
}
