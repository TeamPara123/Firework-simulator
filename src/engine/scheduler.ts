import type { Cue, Show } from '../show/model';
import { leadTime } from './shells';

/**
 * Turns a show into shots and tells the engine which to launch as the transport moves.
 * Each frame the caller passes the transport position; every shot whose launch moment was passed since the
 * previous call is returned with how late it is, and the engine skips that much of its flight. So a burst
 * lands on its cue time even when a frame comes late.
 */
export interface Shot {
  cue: Cue;
  /** Index within a cake. */
  k: number;
  /** Burst and launch moments, ms. */
  bang: number;
  launch: number;
  /** Launch x and burst point as fractions (x of the screen width, y of the sky). */
  from: number;
  target: { y: number };
  /** Tilt of this shot, degrees from straight up: the cue's angle plus its place in the fan. */
  angle: number;
  seed: number;
}

/** The shots of one cue, launched from `from` (fraction of the screen width). */
export function cueShots(cue: Cue, from: number): Shot[] {
  const flight = leadTime(cue.effect, cue.target.y) * 1000, shots: Shot[] = [];
  for (let k = 0; k < cue.count; k++) {
    const bang = cue.t + k * cue.intervalMs;
    const angle = cue.angle + (cue.count > 1 ? (k / (cue.count - 1) - 0.5) * cue.fan : 0);
    shots.push({ cue, k, bang, launch: bang - flight, from, target: cue.target, angle, seed: cue.seed + k * 7919 });
  }
  return shots;
}

export function expandShots(show: Show): Shot[] {
  const pos = new Map(show.positions.map(p => [p.id, p.x]));
  const shots: Shot[] = [];
  for (const cue of show.cues) {
    const from = pos.get(cue.positionId);
    if (from !== undefined) shots.push(...cueShots(cue, from));
  }
  return shots.sort((a, b) => a.launch - b.launch);
}

const MAX_GAP = 500;

export interface DueShot { shot: Shot; /** How far into its flight the shot already is, ms. */ late: number }

export class Scheduler {
  private shots: Shot[] = [];
  private last = 0;

  /** Call whenever the show changes. Keeps the current position, so editing while playing doesn't refire. */
  load(show: Show): void { this.shots = expandShots(show); }

  get all(): readonly Shot[] { return this.shots; }

  /**
   * Jumps to a position: returns the shots that would be in the air right then (launched, not yet burst),
   * so they appear mid-flight instead of missing.
   */
  seek(pos: number): DueShot[] {
    this.last = pos;
    return this.shots.filter(s => s.launch <= pos && s.bang > pos).map(shot => ({ shot, late: pos - shot.launch }));
  }

  /**
   * Shots launched in (previous position, pos]. A jump backwards, or forwards by more than half a second
   * (the tab was in the background while the music played on), is treated as a seek: the shots that should
   * have burst meanwhile are skipped instead of all going off at once.
   */
  advance(pos: number): DueShot[] {
    if (pos < this.last || pos - this.last > MAX_GAP) return this.seek(pos);
    const from = this.last;
    this.last = pos;
    const due: DueShot[] = [];
    for (const shot of this.shots) {
      if (shot.launch > pos) break;
      if (shot.launch > from) due.push({ shot, late: pos - shot.launch });
    }
    return due;
  }
}
