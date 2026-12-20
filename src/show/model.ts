import {
  COLOR_HUES, COLOR_IDS, EFFECT_IDS, EFFECTS, SIZE_IDS, leadTime, shapeOf, type ColorId, type EffectId, type SizeId,
} from '../engine/shells';
import { seeded } from '../util/random';

/**
 * A programmed show: launch positions (the timeline's tracks) and cues (the blocks on them).
 * Times are milliseconds from the start of the show; positions are fractions of the screen,
 * so a show looks the same on any screen.
 */
export const SHOW_VERSION = 2;

/** The earliest a cue can burst: its rocket has to be launched at 0:00 or later (ground effects: right at 0:00). */
export function earliestBang(cue: { effect: EffectId; target: { y: number } }): number {
  return Math.ceil(leadTime(cue.effect, cue.target.y) * 1000);
}

/** How far a group of cues may move back in time (a negative number, or 0). */
export function maxBackShift(cues: { t: number; effect: EffectId; target: { y: number } }[]): number {
  return cues.length ? -Math.min(...cues.map(c => c.t - earliestBang(c))) : 0;
}

export interface Show {
  version: typeof SHOW_VERSION;
  id: string;
  name: string;
  /** The song in the music library, and when it starts in the show (ms; usually 0). */
  music?: { songId: string; songName: string; offsetMs: number };
  /** Beats per minute, for snapping to the beat. */
  bpm?: number;
  positions: Position[];
  cues: Cue[];
  updatedAt: number;
}

/** A launch spot on the ground; x is 0 (left edge) to 1 (right edge). */
export interface Position { id: string; name: string; x: number }

export interface Cue {
  id: string;
  /** The track: where the shell is launched from. */
  positionId: string;
  /** Moment of the burst (ms), so it can land exactly on the music. The launch is earlier by the flight time. */
  t: number;
  /** How high it bursts: a fraction of the sky (0 = top, 1 = horizon). */
  target: { y: number };
  /** Direction of the flight, degrees from straight up (negative = to the left). A fan spreads around it. */
  angle: number;
  effect: EffectId;
  /** Always a fixed colour: "auto" is resolved when the cue is made, so the block shows the real colour. */
  color: Exclude<ColorId, 'auto'>;
  size: SizeId;
  /** Fixed randomness, so a show plays out identically every time. */
  seed: number;
  /** A cake: `count` shots, `intervalMs` apart, fanned out over `fan` degrees. */
  count: number;
  intervalMs: number;
  fan: number;
}

export const DEFAULT_INTERVAL = 150;
/** Steepest tilt a block can have, either way. */
export const MAX_ANGLE = 40;
/** Sky width (in sky heights) used to turn v1-style burst spots into angles: about a laptop screen. */
const REFERENCE_SKY_WIDTH = 2.2;

/** The tilt (degrees) that takes a rocket from `fromX` to `toX` (fractions of the width) at height `y`. */
export function angleTowards(fromX: number, toX: number, y: number, skyWidth: number): number {
  const deg = (Math.atan2((toX - fromX) * skyWidth, Math.max(0.05, 1 - y)) * 180) / Math.PI;
  return Math.round(Math.min(MAX_ANGLE, Math.max(-MAX_ANGLE, deg)));
}
export const MAX_COUNT = 50;

export const newId = (): string => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
export const newSeed = (): number => Math.floor(Math.random() * 2 ** 31);

/** Five launch spots from left to right; names come from the UI. */
export function defaultPositions(names: readonly string[]): Position[] {
  return [0.1, 0.3, 0.5, 0.7, 0.9].map((x, i) => ({ id: `p${i + 1}`, name: names[i] ?? `${i + 1}`, x }));
}

export function newShow(name: string, positionNames: readonly string[]): Show {
  return { version: SHOW_VERSION, id: newId(), name, positions: defaultPositions(positionNames), cues: [], updatedAt: Date.now() };
}

const FIXED_COLORS = COLOR_IDS.filter((c): c is Exclude<ColorId, 'auto'> => c !== 'auto');

/** Picks the colour a cue gets for "auto": the effect's own (gold willows, white salutes), else a random fixed one. */
export function resolveColor(effect: EffectId, color: ColorId, seed: number): Exclude<ColorId, 'auto'> {
  if (color !== 'auto') return color;
  const own = EFFECTS[effect].autoHue, match = FIXED_COLORS.find(c => COLOR_HUES[c] === own);
  if (own !== undefined && match) return match;
  return FIXED_COLORS[Math.floor(seeded(seed)() * (FIXED_COLORS.length - 1))];   // never white by chance
}

export function makeCue(p: {
  positionId: string; t: number; target: { y: number }; angle?: number; effect: EffectId; color: ColorId; size: SizeId;
}): Cue {
  const seed = newSeed();
  return {
    id: newId(), positionId: p.positionId, t: Math.max(0, Math.round(p.t)), target: { y: p.target.y }, angle: p.angle ?? 0,
    effect: p.effect, color: resolveColor(p.effect, p.color, seed), size: p.size, seed,
    ...shapeOf(p.effect),
  };
}

/** The launch spot closest to a screen x (0..1). */
export function nearestPosition(positions: Position[], x: number): Position {
  return positions.reduce((best, p) => (Math.abs(p.x - x) < Math.abs(best.x - x) ? p : best));
}

/** Last moment anything happens (ms): the last burst of the last cake. */
export const showEnd = (s: Show): number => s.cues.reduce((m, c) => Math.max(m, c.t + (c.count - 1) * c.intervalMs), 0);

// ---- (De)serialisation: shows come from IndexedDB and from files people share, so check every field. ----

export class ShowFormatError extends Error {}

const num = (v: unknown, lo: number, hi: number, fallback?: number): number => {
  if (typeof v === 'number' && Number.isFinite(v)) return Math.min(Math.max(v, lo), hi);
  if (fallback !== undefined) return fallback;
  throw new ShowFormatError(`not a number: ${String(v)}`);
};
const str = (v: unknown, max = 200): string => {
  if (typeof v !== 'string' || !v) throw new ShowFormatError('missing text');
  return v.slice(0, max);
};
const oneOf = <T extends string>(v: unknown, list: readonly T[]): T => {
  if (!list.includes(v as T)) throw new ShowFormatError(`unknown value: ${String(v)}`);
  return v as T;
};

export function parseShow(data: unknown): Show {
  if (!data || typeof data !== 'object') throw new ShowFormatError('not a show');
  const o = data as Record<string, unknown>;
  if (o.version !== SHOW_VERSION) throw new ShowFormatError('unsupported version');
  if (!Array.isArray(o.positions) || !o.positions.length || !Array.isArray(o.cues)) throw new ShowFormatError('not a show');
  const positions: Position[] = o.positions.map(p => {
    const q = p as Record<string, unknown>;
    return { id: str(q.id, 40), name: str(q.name, 40), x: num(q.x, 0, 1) };
  });
  const ids = new Set(positions.map(p => p.id)), xOf = new Map(positions.map(p => [p.id, p.x]));
  const cues: Cue[] = o.cues.map(c => {
    const q = c as Record<string, unknown>, target = (q.target ?? {}) as Record<string, unknown>;
    const positionId = str(q.positionId, 40);
    if (!ids.has(positionId)) throw new ShowFormatError('cue on an unknown track');
    const y = num(target.y, 0, 1);
    // Older files stored where it burst (target.x) instead of a tilt: turn that into an angle.
    const angle = q.angle !== undefined ? Math.round(num(q.angle, -MAX_ANGLE, MAX_ANGLE, 0))
      : target.x !== undefined ? angleTowards(xOf.get(positionId)!, num(target.x, 0, 1), y, REFERENCE_SKY_WIDTH) : 0;
    return {
      id: str(q.id, 40), positionId, t: Math.round(num(q.t, 0, 24 * 3600e3)),
      target: { y }, angle,
      effect: oneOf(q.effect, EFFECT_IDS), color: oneOf(q.color, FIXED_COLORS), size: oneOf(q.size, SIZE_IDS),
      seed: Math.floor(num(q.seed, 0, 2 ** 31)),
      count: Math.round(num(q.count, 1, MAX_COUNT, 1)), intervalMs: Math.round(num(q.intervalMs, 30, 5000, DEFAULT_INTERVAL)),
      fan: num(q.fan, 0, 90, 0),
    };
  });
  const m = o.music as Record<string, unknown> | undefined;
  return {
    version: SHOW_VERSION, id: str(o.id, 40), name: str(o.name, 60), positions, cues,
    music: m ? { songId: str(m.songId, 40), songName: str(m.songName, 200), offsetMs: Math.round(num(m.offsetMs, 0, 3600e3, 0)) } : undefined,
    bpm: o.bpm === undefined ? undefined : num(o.bpm, 30, 300),
    updatedAt: num(o.updatedAt, 0, Number.MAX_SAFE_INTEGER, Date.now()),
  };
}

export const serializeShow = (s: Show): string => JSON.stringify(s, null, 1);
