/**
 * Tempo: estimated from the song's loudness, or tapped in by hand. Used to snap cues to the beat.
 */

/**
 * Estimates beats per minute from a loudness envelope (one value per `stepSec` seconds).
 * Takes the rises in loudness (onsets) and finds the lag at which they repeat best, between 70 and 180 BPM.
 * Returns null when there is no clear pulse.
 */
export function estimateBpm(envelope: Float32Array, stepSec: number): number | null {
  const n = envelope.length;
  if (n < 50) return null;
  const onset = new Float32Array(n);
  for (let i = 1; i < n; i++) onset[i] = Math.max(0, envelope[i] - envelope[i - 1]);
  let mean = 0; for (const v of onset) mean += v; mean /= n;
  for (let i = 0; i < n; i++) onset[i] -= mean;

  const lagFor = (bpm: number) => 60 / bpm / stepSec;
  const minLag = Math.floor(lagFor(180)), maxLag = Math.ceil(lagFor(70));
  let bestLag = 0, best = 0, total = 0, count = 0;
  for (let lag = minLag; lag <= maxLag && lag < n / 2; lag++) {
    let s = 0;
    for (let i = lag; i < n; i++) s += onset[i] * onset[i - lag];
    s /= n - lag;
    total += Math.abs(s); count++;
    if (s > best) { best = s; bestLag = lag; }
  }
  if (!bestLag || best < 1.5 * (total / count)) return null;
  // Refine with the neighbours (parabolic peak) for a non-integer lag.
  const at = (lag: number) => { let s = 0; for (let i = lag; i < n; i++) s += onset[i] * onset[i - lag]; return s / (n - lag); };
  const a = at(bestLag - 1), b = best, c = at(bestLag + 1), d = a - 2 * b + c;
  const lag = d < 0 ? bestLag + 0.5 * (a - c) / d : bestLag;
  return Math.round((60 / (lag * stepSec)) * 10) / 10;
}

/** Tap tempo: the average of the last taps, reset after a pause of two seconds. */
export class TapTempo {
  private taps: number[] = [];
  tap(nowMs: number): number | null {
    if (this.taps.length && nowMs - this.taps[this.taps.length - 1] > 2000) this.taps = [];
    this.taps.push(nowMs);
    if (this.taps.length > 8) this.taps.shift();
    if (this.taps.length < 3) return null;
    const span = this.taps[this.taps.length - 1] - this.taps[0];
    return Math.round((60000 * (this.taps.length - 1) / span) * 10) / 10;
  }
}

/** Snaps a time (ms) to the nearest beat. */
export const snapToBeat = (t: number, bpm: number, offsetMs = 0): number => {
  const beat = 60000 / bpm;
  return Math.round((t - offsetMs) / beat) * beat + offsetMs;
};
