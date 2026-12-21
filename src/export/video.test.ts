import { describe, expect, it } from 'vitest';
import type { FireworkSounds } from '../engine/fireworks';
import { makeViewport } from '../engine/world';
import { makeCue, newShow, showEnd } from '../show/model';
import type { Song } from '../audio/music';
import { ShowRun, VIDEO, playToTheEnd } from './video';
import { fileName, timeLeft } from '../ui/export-dialog';

const viewport = makeViewport(VIDEO.width, VIDEO.height, 1);

function showWithPeonyAt(t: number) {
  const show = newShow('Test', ['L', 'M', 'R']);
  show.cues.push(makeCue({ positionId: show.positions[1].id, t, target: { y: 0.3 }, effect: 'peony', color: 'red', size: 'M' }));
  return show;
}

describe('ShowRun (the video export, frame by frame)', () => {
  it('runs exactly as many frames as the show lasts at 60 per second', () => {
    const show = showWithPeonyAt(2000);
    const run = new ShowRun(show, null, viewport);
    expect(run.frames).toBe(Math.ceil(((showEnd(show) + 4000) / 1000) * VIDEO.fps));
    let n = 0;
    while (!run.done) { run.next(); n++; }
    expect(n).toBe(run.frames);
    expect(run.time).toBeCloseTo(run.frames / VIDEO.fps, 6);
  });

  it('lets a block burst on its own moment, within one frame', () => {
    const at: number[] = [];
    const sounds = (now: () => number): FireworkSounds => ({ launch() {}, burst() { at.push(now()); } });
    const run = new ShowRun(showWithPeonyAt(2000), null, viewport, sounds);
    while (!run.done) run.next();
    expect(at.length).toBeGreaterThan(0);
    expect(Math.abs(at[0] - 2)).toBeLessThanOrEqual(1 / VIDEO.fps + 1e-9);
  });

  it('runs the same show the same way twice (the sound and the picture are two runs)', () => {
    const show = showWithPeonyAt(1500);
    const times = () => {
      const at: string[] = [];
      const r = new ShowRun(show, null, viewport, now => ({ launch(_, __, x) { at.push(`l${now()}:${x}`); }, burst(_, d, __, ___, p) { at.push(`b${now() + d}:${p.x}`); } }));
      while (!r.done) r.next();
      return at;
    };
    expect(times()).toEqual(times());
  });
});

describe('the song in the video', () => {
  const song = { id: 's', name: 'Liedje', buffer: {} as AudioBuffer, peaks: new Float32Array(), bpm: null, duration: 5000 } as Song;
  const runWith = (hook: (b: AudioBuffer, w: number, o: number) => () => void) => {
    const show = showWithPeonyAt(1000);
    show.music = { songId: 's', songName: 'Liedje', offsetMs: 0 } as typeof show.music;
    const run = new ShowRun(show, song, viewport, undefined, hook);
    while (!run.done) run.next();
    return run;
  };

  it('starts once, at the start, and lasts as long as the song', () => {
    const starts: number[][] = [];
    const run = runWith((_, when, offset) => { starts.push([when, offset]); return () => {}; });
    expect(starts).toEqual([[0, 0]]);
    expect(run.frames).toBe(5 * VIDEO.fps);
  });

  it('is never stopped, though the player stops it at the end (before the offline context has rendered anything)', () => {
    let stopped = 0;
    const raw = () => () => { stopped++; };
    runWith(raw);
    expect(stopped).toBe(1);   // the player does stop it at the end...
    stopped = 0;
    runWith(playToTheEnd(raw));
    expect(stopped).toBe(0);   // ...the export doesn't let it
  });
});

describe('video popup helpers', () => {
  it('makes a file name from the show name', () => {
    expect(fileName('Oudjaar 2026!', 'mp4')).toBe('Oudjaar 2026.mp4');
    expect(fileName('???', 'mp4')).toBe('show.mp4');
  });
  it('estimates the time left once there is something to go on', () => {
    expect(timeLeft(1000, 0.5)).toBe('even geduld…');
    expect(timeLeft(30_000, 0.5)).toBe('nog ±30 s');
    expect(timeLeft(60_000, 0.25)).toBe('nog ±3 min');
  });
});
