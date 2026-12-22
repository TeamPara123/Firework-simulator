import { Transport, type TransportClock } from '../engine/clock';
import { Scheduler, type DueShot, type Shot } from '../engine/scheduler';
import type { Song } from '../audio/music';
import { showEnd, type Show } from './model';

/** Time after the last burst before a show counts as finished (the stars still have to fade). */
export const TAIL_MS = 4000;

export interface PlayerHooks {
  clock: TransportClock;
  /** Plays a song buffer on the music bus; returns a stop function. */
  playMusic(buffer: AudioBuffer, when: number, offsetSec: number): () => void;
  /** Launches one shot, `lateSec` into its flight. */
  fire(shot: Shot, lateSec: number): void;
  /** Called on a jump in time, so the sky can be cleared first. */
  jumped?(): void;
  /** Called when playback reaches the end. */
  ended?(): void;
}

/** Plays a show: one transport (time), one scheduler (what to launch when), and the song. */
export class ShowPlayer {
  readonly transport: Transport;
  private readonly scheduler = new Scheduler();
  show: Show | null = null;
  song: Song | null = null;
  /** After a jump while paused, the shells in the air at the new position still have to be put back. */
  private reseed = true;

  constructor(private readonly hooks: PlayerHooks) {
    this.transport = new Transport(hooks.clock);
  }

  /** Loads a show (and its song, if any). Keeps the position when it's the same show being edited. */
  load(show: Show, song: Song | null): void {
    const same = this.show?.id === show.id;
    this.show = show;
    this.scheduler.load(show);
    if (song !== this.song) {
      this.song = song;
      this.transport.setMusic(song ? { start: (w, o) => this.hooks.playMusic(song.buffer, w, o) } : null, song?.duration ?? 0, show.music?.offsetMs ?? 0);
    }
    if (!same) this.seek(0);
  }

  /** Call after editing cues, so the scheduler sees them. */
  refresh(): void { if (this.show) this.scheduler.load(this.show); }

  get shots(): readonly Shot[] { return this.scheduler.all; }
  get position(): number { return this.transport.position; }
  get isPlaying(): boolean { return this.transport.isPlaying; }

  /** Length of the show in ms: the song, or the last burst plus time to fade. */
  get duration(): number {
    return Math.max(this.transport.musicDuration, this.show ? showEnd(this.show) + TAIL_MS : 0);
  }

  play(): void {
    if (this.position >= this.duration - 50) this.seek(0);
    // After a plain pause the shells are still in the sky; only after a jump are they put back.
    if (this.reseed) this.fireAll(this.scheduler.seek(this.position));
    this.reseed = false;
    this.transport.play();
  }
  pause(): void { this.transport.pause(); }
  toggle(): void { if (this.isPlaying) this.pause(); else this.play(); }

  seek(ms: number): void {
    const pos = Math.min(Math.max(0, ms), this.duration);
    this.transport.seek(pos);
    this.hooks.jumped?.();
    const inFlight = this.scheduler.seek(pos);
    if (this.isPlaying) this.fireAll(inFlight); else this.reseed = true;
  }

  /** Call once per frame. */
  tick(): void {
    if (!this.isPlaying) return;
    const pos = this.position;
    this.fireAll(this.scheduler.advance(pos));
    if (pos >= this.duration) { this.pause(); this.hooks.ended?.(); }
  }

  unload(): void {
    this.pause();
    this.show = null; this.song = null;
    this.transport.setMusic(null);
    this.transport.seek(0);
  }

  private fireAll(due: DueShot[]): void {
    for (const d of due) this.hooks.fire(d.shot, d.late / 1000);
  }
}
