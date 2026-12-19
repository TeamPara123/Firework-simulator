import { estimateBpm } from '../show/bpm';

/** A song ready to play: the decoded audio, a waveform for the timeline and an estimated tempo. */
export interface Song {
  id: string;
  name: string;
  buffer: AudioBuffer;
  /** Peak loudness per slice, 0..1, for drawing the waveform. */
  peaks: Float32Array;
  bpm: number | null;
  /** Milliseconds. */
  duration: number;
}

/** Number of waveform slices per second of music. */
export const PEAKS_PER_SECOND = 50;

export async function decodeSong(ctx: BaseAudioContext, id: string, name: string, blob: Blob): Promise<Song> {
  const buffer = await ctx.decodeAudioData(await blob.arrayBuffer());
  const peaks = computePeaks(buffer, PEAKS_PER_SECOND);
  return { id, name, buffer, peaks, bpm: estimateBpm(rms(buffer, 100), 1 / 100), duration: buffer.duration * 1000 };
}

/** Highest absolute sample per slice, averaged over the channels. */
export function computePeaks(buffer: AudioBuffer, perSecond: number): Float32Array {
  const n = Math.max(1, Math.ceil(buffer.duration * perSecond)), step = buffer.length / n, out = new Float32Array(n);
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    const d = buffer.getChannelData(c);
    for (let i = 0; i < n; i++) {
      let m = 0;
      const end = Math.min(d.length, Math.floor((i + 1) * step));
      for (let j = Math.floor(i * step); j < end; j += 4) { const v = Math.abs(d[j]); if (v > m) m = v; }
      out[i] += m / buffer.numberOfChannels;
    }
  }
  let max = 0; for (const v of out) if (v > max) max = v;
  if (max > 0) for (let i = 0; i < n; i++) out[i] /= max;
  return out;
}

/** Loudness (root mean square) per slice, from the first channel. */
function rms(buffer: AudioBuffer, perSecond: number): Float32Array {
  const d = buffer.getChannelData(0), n = Math.floor(buffer.duration * perSecond), step = buffer.length / n, out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let s = 0, k = 0;
    const end = Math.min(d.length, Math.floor((i + 1) * step));
    for (let j = Math.floor(i * step); j < end; j += 2) { s += d[j] * d[j]; k++; }
    out[i] = Math.sqrt(s / Math.max(k, 1));
  }
  return out;
}
