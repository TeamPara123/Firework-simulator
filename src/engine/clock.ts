/**
 * The transport: where we are in a show, on one clock. While playing, the position is derived from the
 * AudioContext clock, and the song plays as an AudioBufferSourceNode on that same clock, so fireworks and
 * music can never drift apart.
 */
export interface TransportClock {
  /** Seconds, monotonic (AudioContext.currentTime). */
  now(): number;
}

export interface MusicOutput {
  /** Starts the song at context time `when`, from `offsetSec` into the song; returns a stop function. */
  start(when: number, offsetSec: number): () => void;
}

export class Transport {
  private playing = false;
  /** Context time (s) and show position (ms) at the last play/seek. */
  private anchorTime = 0;
  private anchorPos = 0;
  private stopMusic: (() => void) | null = null;
  private music: { out: MusicOutput; offsetMs: number; duration: number } | null = null;

  constructor(private readonly clock: TransportClock) {}

  get isPlaying(): boolean { return this.playing; }

  /** Show position in ms. */
  get position(): number {
    return this.playing ? this.anchorPos + (this.clock.now() - this.anchorTime) * 1000 : this.anchorPos;
  }

  /** Song length in ms, or 0 without music. */
  get musicDuration(): number { return this.music ? this.music.offsetMs + this.music.duration : 0; }

  setMusic(out: MusicOutput | null, durationMs = 0, offsetMs = 0): void {
    const was = this.playing, pos = this.position;
    if (was) this.pause();
    this.music = out ? { out, offsetMs, duration: durationMs } : null;
    this.anchorPos = pos;
    if (was) this.play();
  }

  play(): void {
    if (this.playing) return;
    this.anchorTime = this.clock.now();
    this.playing = true;
    this.startMusic();
  }

  pause(): void {
    if (!this.playing) return;
    this.anchorPos = this.position;
    this.playing = false;
    this.stopMusic?.(); this.stopMusic = null;
  }

  seek(ms: number): void {
    const was = this.playing;
    if (was) this.pause();
    this.anchorPos = Math.max(0, ms);
    if (was) this.play();
  }

  private startMusic(): void {
    if (!this.music) return;
    const songPos = (this.anchorPos - this.music.offsetMs) / 1000;
    if (songPos * 1000 >= this.music.duration) return;
    // A song that starts later in the show is scheduled for that moment; otherwise it starts mid-song.
    const when = this.anchorTime + Math.max(0, -songPos);
    this.stopMusic = this.music.out.start(when, Math.max(0, songPos));
  }
}
