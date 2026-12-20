import { describe, expect, it } from 'vitest';
import { Transport } from '../engine/clock';
import { Scheduler, expandShots } from '../engine/scheduler';
import { flightTime } from '../engine/shells';
import { TapTempo, estimateBpm, snapToBeat } from './bpm';
import { History } from './history';
import { ShowPlayer } from './player';
import { ShowFormatError, angleTowards, earliestBang, makeCue, maxBackShift, nearestPosition, newShow, parseShow, resolveColor, serializeShow, showEnd, type Show } from './model';

const NAMES = ['A', 'B', 'C', 'D', 'E'];

function showWith(...cues: Parameters<typeof makeCue>[0][]): Show {
  const s = newShow('Test', NAMES);
  s.cues = cues.map(makeCue);
  return s;
}

describe('show model', () => {
  it('survives a round trip through JSON', () => {
    const s = showWith({ positionId: 'p2', t: 1234, target: { y: 0.4 }, effect: 'willow', color: 'auto', size: 'L' });
    s.music = { songId: 'x', songName: 'Liedje', offsetMs: 0 }; s.bpm = 120;
    expect(parseShow(JSON.parse(serializeShow(s)))).toEqual(s);
  });

  it('refuses files that are not a show', () => {
    expect(() => parseShow({ version: 1 })).toThrow(ShowFormatError);
    expect(() => parseShow(null)).toThrow(ShowFormatError);
    const bad = JSON.parse(serializeShow(showWith({ positionId: 'p1', t: 0, target: { y: 0.3 }, effect: 'peony', color: 'red', size: 'M' })));
    bad.cues[0].effect = 'rocket-launcher';
    expect(() => parseShow(bad)).toThrow(ShowFormatError);
    bad.cues[0].effect = 'peony'; bad.cues[0].positionId = 'nowhere';
    expect(() => parseShow(bad)).toThrow(ShowFormatError);
  });

  it('clamps values from a file into range', () => {
    const raw = JSON.parse(serializeShow(showWith({ positionId: 'p1', t: 0, target: { y: 0.3 }, effect: 'peony', color: 'red', size: 'M' })));
    raw.cues[0].count = 9999; raw.cues[0].target.y = 7;
    const s = parseShow(raw);
    expect(s.cues[0].count).toBe(50);
    expect(s.cues[0].target.y).toBe(1);
  });

  it('turns "auto" into a fixed colour, gold for a willow', () => {
    expect(resolveColor('willow', 'auto', 1)).toBe('gold');
    expect(resolveColor('peony', 'auto', 1)).not.toBe('auto');
    expect(resolveColor('peony', 'blue', 1)).toBe('blue');
  });

  it('knows its end and the nearest launch spot', () => {
    const s = showWith({ positionId: 'p1', t: 1000, target: { y: 0.3 }, effect: 'peony', color: 'red', size: 'M' });
    s.cues[0].count = 5; s.cues[0].intervalMs = 100;
    expect(showEnd(s)).toBe(1400);
    expect(nearestPosition(s.positions, 0.62).id).toBe('p4');
  });
});

describe('scheduler', () => {
  it('launches a shell its flight time before the cue, so it bursts on the cue', () => {
    const s = showWith({ positionId: 'p3', t: 5000, target: { y: 0.3 }, effect: 'peony', color: 'red', size: 'M' });
    const [shot] = expandShots(s);
    expect(shot.launch).toBeCloseTo(5000 - flightTime(0.3) * 1000);
    expect(shot.from).toBe(0.5);
  });

  it('fires each shot once, with how late it is', () => {
    const s = showWith({ positionId: 'p1', t: 2000, target: { y: 0.3 }, effect: 'peony', color: 'red', size: 'M' });
    const sch = new Scheduler(); sch.load(s);
    const launch = expandShots(s)[0].launch;
    expect(sch.advance(launch - 10)).toHaveLength(0);
    const due = sch.advance(launch + 16);
    expect(due).toHaveLength(1);
    expect(due[0].late).toBeCloseTo(16);
    expect(sch.advance(launch + 32)).toHaveLength(0);
  });

  it('expands a cake into shots spread over its fan', () => {
    const s = showWith({ positionId: 'p1', t: 1000, target: { y: 0.3 }, effect: 'peony', color: 'red', size: 'M' });
    Object.assign(s.cues[0], { count: 3, intervalMs: 200, fan: 40 });
    const shots = expandShots(s);
    expect(shots.map(x => x.bang)).toEqual([1000, 1200, 1400]);
    expect(shots.map(x => x.angle)).toEqual([-20, 0, 20]);
    expect(new Set(shots.map(x => x.seed)).size).toBe(3);
  });

  it('after a jump, puts the shells that are in the air back mid-flight', () => {
    const s = showWith({ positionId: 'p1', t: 3000, target: { y: 0.3 }, effect: 'peony', color: 'red', size: 'M' });
    const sch = new Scheduler(); sch.load(s);
    const shot = expandShots(s)[0];
    const mid = (shot.launch + shot.bang) / 2;
    const due = sch.seek(mid);
    expect(due).toHaveLength(1);
    expect(due[0].late).toBeCloseTo(mid - shot.launch);
    expect(sch.seek(shot.bang + 10)).toHaveLength(0);
  });
});

describe('transport', () => {
  it('follows the clock while playing and holds still when paused', () => {
    let now = 10;
    const tr = new Transport({ now: () => now });
    tr.play(); now = 12;
    expect(tr.position).toBeCloseTo(2000);
    tr.pause(); now = 20;
    expect(tr.position).toBeCloseTo(2000);
    tr.seek(500); tr.play(); now = 21;
    expect(tr.position).toBeCloseTo(1500);
  });

  it('starts the song at the right place after a seek', () => {
    let now = 0;
    const starts: [number, number][] = [];
    const tr = new Transport({ now: () => now });
    tr.setMusic({ start: (when, offset) => { starts.push([when, offset]); return () => undefined; } }, 60000);
    tr.seek(12000); now = 5; tr.play();
    expect(starts).toEqual([[5, 12]]);
  });
});

describe('history', () => {
  it('undoes and redoes snapshots', () => {
    const h = new History<{ n: number }>();
    let state = { n: 1 };
    h.record(state); state = { n: 2 };
    h.record(state); state = { n: 3 };
    state = h.undo(state)!; expect(state.n).toBe(2);
    state = h.undo(state)!; expect(state.n).toBe(1);
    expect(h.undo(state)).toBeNull();
    state = h.redo(state)!; expect(state.n).toBe(2);
    h.record(state); expect(h.canRedo).toBe(false);
  });
});

describe('tempo', () => {
  it('finds the tempo of a steady pulse', () => {
    const step = 0.01, bpm = 128, env = new Float32Array(3000);
    for (let i = 0; i < env.length; i++) env[i] = ((i * step) % (60 / bpm)) < 0.03 ? 1 : 0.1;
    expect(estimateBpm(env, step)).toBeCloseTo(bpm, 0);
  });
  it('returns null without a pulse', () => {
    expect(estimateBpm(new Float32Array(3000).fill(0.5), 0.01)).toBeNull();
  });
  it('taps a tempo and snaps to the beat', () => {
    const tap = new TapTempo();
    expect(tap.tap(0)).toBeNull(); tap.tap(500);
    expect(tap.tap(1000)).toBe(120);
    expect(snapToBeat(1240, 120)).toBe(1000);
    expect(snapToBeat(1260, 120)).toBe(1500);
  });
});

describe('show player', () => {
  function setup() {
    let now = 0;
    const fired: { bang: number; late: number }[] = [];
    const player = new ShowPlayer({
      clock: { now: () => now },
      playMusic: () => () => undefined,
      fire: (shot, late) => fired.push({ bang: shot.bang, late }),
    });
    const s = showWith(
      { positionId: 'p1', t: 3000, target: { y: 0.3 }, effect: 'peony', color: 'red', size: 'M' },
      { positionId: 'p2', t: 6000, target: { y: 0.3 }, effect: 'peony', color: 'red', size: 'M' },
    );
    player.load(s, null);
    return { player, fired, tick: (sec: number) => { now += sec; player.tick(); } };
  }

  it('fires each shot once across a pause', () => {
    const { player, fired, tick } = setup();
    player.play();
    for (let i = 0; i < 150; i++) tick(1 / 60);   // 2.5 s: the first shell is in the air
    expect(fired).toHaveLength(1);
    player.pause(); tick(1);
    player.play();
    for (let i = 0; i < 300; i++) tick(1 / 60);
    expect(fired.map(f => f.bang)).toEqual([3000, 6000]);
  });

  it('skips what should have burst during a long gap instead of firing it all at once', () => {
    const { player, fired, tick } = setup();
    player.play();
    tick(1 / 60);
    tick(7);   // the tab was hidden; the clock ran on to 7 s
    expect(fired).toHaveLength(0);
  });

  it('puts the shells in the air back after a jump', () => {
    const { player, fired } = setup();
    const launch = 3000 - flightTime(0.3) * 1000;
    player.seek(launch + 200);
    player.play();
    expect(fired).toHaveLength(1);
    expect(fired[0].late).toBeCloseTo(0.2);
  });
});

describe('earliest burst', () => {
  it('keeps the launch at 0:00 or later', () => {
    const low = { t: 0, effect: 'peony' as const, target: { y: 0.6 } }, high = { t: 3000, effect: 'peony' as const, target: { y: 0.2 } };
    expect(earliestBang(low)).toBe(Math.ceil(flightTime(0.6) * 1000));
    // A group can only move back until its first rocket launches at 0:00.
    expect(maxBackShift([high])).toBe(-(3000 - earliestBang(high)));
    expect(maxBackShift([low, high])).toBeGreaterThan(0);
  });
});

describe('tilt', () => {
  it('goes straight up by default and fans out around the tilt', () => {
    const s = showWith({ positionId: 'p3', t: 3000, target: { y: 0.3 }, effect: 'peony', color: 'red', size: 'M' });
    expect(s.cues[0].angle).toBe(0);
    expect(expandShots(s)[0].angle).toBe(0);
    Object.assign(s.cues[0], { angle: 20, count: 3, fan: 30 });
    expect(expandShots(s).map(x => x.angle)).toEqual([5, 20, 35]);
  });

  it('turns an older file that stored the burst spot into a tilt', () => {
    const raw = JSON.parse(serializeShow(showWith({ positionId: 'p3', t: 3000, target: { y: 0.5 }, effect: 'peony', color: 'red', size: 'M' })));
    delete raw.cues[0].angle;
    raw.cues[0].target.x = 0.5;   // straight above the middle spot
    expect(parseShow(raw).cues[0].angle).toBe(0);
    raw.cues[0].target.x = 0.7;   // to the right of it
    expect(parseShow(raw).cues[0].angle).toBeGreaterThan(0);
    expect(angleTowards(0.5, 0.3, 0.5, 2)).toBeLessThan(0);
    expect(angleTowards(0.5, 1, 0.9, 2)).toBe(40);   // never steeper than the limit
  });
});

describe('effects that bring their own series', () => {
  it('a new ground block starts as its series, sky blocks as one shot; salutes are white', () => {
    const at = { positionId: 'p', t: 0, target: { y: 0.3 }, color: 'auto' as const, size: 'M' as const };
    expect(makeCue({ ...at, effect: 'candle' }).count).toBe(6);
    expect(makeCue({ ...at, effect: 'fancake' }).fan).toBeGreaterThan(0);
    expect(makeCue({ ...at, effect: 'peony' }).count).toBe(1);
    expect(makeCue({ ...at, effect: 'salute' }).color).toBe('white');
    expect(makeCue({ ...at, effect: 'kamuro' }).color).toBe('gold');
    expect(earliestBang({ effect: 'fountain', target: { y: 0.3 } })).toBe(0);
  });
});
