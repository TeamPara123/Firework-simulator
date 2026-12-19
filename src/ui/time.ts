/** m:ss, for durations in lists. */
export function formatTime(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** m:ss,t (tenths), for the transport. */
export function formatPrecise(ms: number): string {
  const t = Math.max(0, ms) / 1000;
  return `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')},${Math.floor((t * 10) % 10)}`;
}
