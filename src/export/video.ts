import { Fireworks, type FireworkSounds } from '../engine/fireworks';
import { STEP } from '../engine/physics';
import { Scene, type SceneChoice } from '../engine/render/scene';
import { SkyRenderer } from '../engine/render/sky';
import { makeViewport, worldWidth, type Viewport } from '../engine/world';
import { Mixer, type MixSettings } from '../audio/mixer';
import type { Song } from '../audio/music';
import { Synth, fireworkSounds } from '../audio/synth';
import type { Show } from '../show/model';
import { ShowPlayer } from '../show/player';
import { launchShot } from '../show/shot';
import type { Range } from './range';
import { seeded } from '../util/random';

/** The video: landscape full HD at 60 frames a second. */
export const VIDEO = { width: 1920, height: 1080, fps: 60, videoBitrate: 10_000_000, audioBitrate: 192_000, sampleRate: 48_000 };
const STEPS_PER_FRAME = Math.round(1 / VIDEO.fps / STEP);

/** The browser can't encode H.264 video (or no WebCodecs at all). */
export class VideoUnsupportedError extends Error { override name = 'VideoUnsupportedError'; }

const SILENT: FireworkSounds = { launch() {}, burst() {} };

/**
 * One run of a show on its own clock, frame by frame: its own engine and player, nothing shared with the screen.
 * The clock is the simulated time, so the shots and the sounds land exactly where they would when playing.
 */
export class ShowRun {
  readonly fireworks: Fireworks;
  readonly player: ShowPlayer;
  /** Simulated seconds since the start. */
  time = 0;
  readonly frames: number;
  /** Frames advanced so far. */
  frame = 0;

  constructor(show: Show, song: Song | null, readonly viewport: Viewport,
    sounds: (now: () => number) => FireworkSounds = () => SILENT,
    playMusic: (buffer: AudioBuffer, when: number, offset: number) => () => void = () => () => {},
    /** Runs until this moment (ms) instead of the end of the show. */
    until?: number) {
    // A fixed seed: the sound run and the picture run must launch and burst exactly alike.
    this.fireworks = new Fireworks(sounds(() => this.time), seeded(1));
    this.player = new ShowPlayer({
      clock: { now: () => this.time },
      playMusic,
      fire: (shot, late) => launchShot(this.fireworks, viewport, shot, late),
    });
    this.player.load(show, song);
    this.player.play();
    this.frames = Math.ceil(((until ?? this.player.duration) / 1000) * VIDEO.fps);
  }

  get done(): boolean { return this.frame >= this.frames; }

  /** Advances one video frame: the physics first, then the shots that are due (as the screen's loop does). */
  next(): void {
    for (let k = 0; k < STEPS_PER_FRAME; k++) { this.fireworks.step(STEP); this.time += STEP; }
    this.player.tick();
    this.frame++;
  }
}

/**
 * The song on the offline context must never be stopped: the player stops it when it reaches the end, which is
 * before the context renders anything (it is still at time 0 then), and that would take the music out of the video.
 * The offline context ends by itself.
 */
export const playToTheEnd = (play: (buffer: AudioBuffer, when: number, offset: number) => () => void) =>
  (buffer: AudioBuffer, when: number, offset: number): (() => void) => { play(buffer, when, offset); return () => {}; };

/** Lets the page breathe (progress bar, cancel button); unlike setTimeout it isn't slowed down in a background tab. */
const breathe = () => new Promise<void>(resolve => {
  const c = new MessageChannel();
  c.port1.onmessage = () => resolve();
  c.port2.postMessage(0);
});

/** Before the first frame of the video the sky is drawn this many frames already, so light trails are there at once. */
const WARM_UP = 60;
/** Sound that is cut off fades instead of clicking: quickly at the start, gently at the end (seconds). */
const FADE_IN = 0.05, FADE_OUT = 0.8;

/** Fades the start (when the video begins mid-show) and the end of a channel, in place. */
export function fadeEnds(ch: Float32Array, rate: number, fadeStart: boolean): void {
  const a = fadeStart ? Math.min(ch.length, Math.round(FADE_IN * rate)) : 0, b = Math.min(ch.length, Math.round(FADE_OUT * rate));
  for (let i = 0; i < a; i++) ch[i] *= i / a;
  for (let i = 0; i < b; i++) ch[ch.length - 1 - i] *= i / b;
}

export interface VideoInput { show: Show; song: Song | null; scene: SceneChoice; mix: MixSettings; range: Range }

/**
 * Makes an MP4 of a show. The sound is worked out first (one run without drawing, on an OfflineAudioContext),
 * then the picture (a second run, drawn on a canvas of its own and encoded frame by frame).
 * Only `range` ends up in the video, but both runs start at 0:00, so whatever is in the air (or still sounding) at
 * the start of the range is there as in the show itself.
 * `progress` gets 0..1; aborting the signal stops it and rejects with an AbortError.
 */
export async function exportVideo(input: VideoInput, progress: (p: number) => void, signal: AbortSignal): Promise<{ blob: Blob; sound: boolean }> {
  if (typeof VideoEncoder === 'undefined') throw new VideoUnsupportedError();
  const mb = await import('mediabunny');
  const { width, height, fps } = VIDEO;
  const vcodec = await mb.getFirstEncodableVideoCodec(['avc'], { width, height, bitrate: VIDEO.videoBitrate });
  if (!vcodec) throw new VideoUnsupportedError();
  const acodec = await mb.getFirstEncodableAudioCodec(['aac', 'opus'], { numberOfChannels: 2, sampleRate: VIDEO.sampleRate, bitrate: VIDEO.audioBitrate });

  const viewport = makeViewport(width, height, 1);
  const first = Math.floor((input.range.from / 1000) * fps), { to } = input.range;   // the first frame of the video
  const canvas = document.createElement('canvas');
  const renderer = new SkyRenderer(canvas);
  renderer.resize(viewport);
  const scene = new Scene();
  scene.build(viewport, input.scene);

  const output = new mb.Output({ format: new mb.Mp4OutputFormat({ fastStart: 'in-memory' }), target: new mb.BufferTarget() });
  const video = new mb.CanvasSource(canvas, { codec: vcodec, bitrate: VIDEO.videoBitrate, keyFrameInterval: 2 });
  output.addVideoTrack(video, { frameRate: fps });
  const audio = acodec ? new mb.AudioBufferSource({ codec: acodec, bitrate: VIDEO.audioBitrate }) : null;
  if (audio) output.addAudioTrack(audio);

  const stop = () => { if (signal.aborted) throw new DOMException('Export cancelled', 'AbortError'); };
  try {
    await output.start();

    // 1. The sound: run the show without drawing, the synth on an offline context, then render it in one go.
    //    It goes into the file first, so the muxer never has to hold the (much bigger) picture in memory.
    if (audio) {
      const length = Math.ceil((to / 1000 + 1) * VIDEO.sampleRate);
      const ctx = new OfflineAudioContext(2, length, VIDEO.sampleRate);
      const mixer = new Mixer(input.mix, input.scene.place, ctx), synth = new Synth(mixer);
      const run = new ShowRun(input.show, input.song, viewport,
        now => fireworkSounds(() => synth, now, () => worldWidth(viewport)),
        playToTheEnd((buffer, when, offset) => mixer.playBuffer(buffer, when, offset)), to);
      while (!run.done) {
        run.next();
        if (run.frame % 30 === 0) { stop(); progress(0.2 * (run.frame / run.frames)); await breathe(); }
      }
      stop();
      const rendered = await ctx.startRendering();
      stop();
      // Exactly the range, as long as the picture.
      const rate = VIDEO.sampleRate, start = Math.round((first / fps) * rate);
      const trimmed = new AudioBuffer({ length: Math.round(((run.frames - first) / fps) * rate), numberOfChannels: 2, sampleRate: rate });
      for (let c = 0; c < 2; c++) {
        const ch = rendered.getChannelData(c).slice(start, start + trimmed.length);
        fadeEnds(ch, rate, first > 0);
        trimmed.copyToChannel(ch, c);
      }
      await audio.add(trimmed);
      audio.close();
    }
    progress(0.25);

    // 2. The picture: a second run, drawn and encoded frame by frame.
    const run = new ShowRun(input.show, input.song, viewport, undefined, undefined, to);
    for (let f = 0; !run.done; f++) {
      run.next();
      if (f >= first - WARM_UP) renderer.draw(run.fireworks, scene, input.scene, 1 / fps);
      if (f >= first) await video.add((f - first) / fps, 1 / fps);
      if (f % 10 === 0) { stop(); progress(0.25 + 0.75 * Math.max(0, (f - first) / (run.frames - first))); await breathe(); }
    }
    video.close();
    stop();
    await output.finalize();
    progress(1);
    return { blob: new Blob([output.target.buffer!], { type: 'video/mp4' }), sound: audio !== null };
  } catch (e) {
    if (output.state !== 'finalized' && output.state !== 'canceled') await output.cancel().catch(() => {});
    throw e;
  }
}

