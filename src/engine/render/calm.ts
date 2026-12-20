import { type Light, lightStrength } from '../fireworks';

/**
 * "Fewer flashes": softer bursts of light and a slow strobe, for people bothered by flashing light.
 * Starts out following the system's "reduce motion" setting; a choice in the settings is remembered.
 */
export const calm = { on: false };

const KEY = 'vuurwerk-minder-flitsen';

export function loadCalm(): boolean {
  try {
    const v = localStorage.getItem(KEY);
    if (v === '1' || v === '0') return v === '1';
  } catch { /* private mode */ }
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function saveCalm(on: boolean): void {
  try { localStorage.setItem(KEY, on ? '1' : '0'); } catch { /* private mode */ }
}

/** How bright a light is shown: with fewer flashes most of the sudden spike is taken out, the slow glow stays. */
export const shownLight = (l: Light): number => (calm.on ? l.glow + l.spike * 0.2 : lightStrength(l));

/** Blinks per second of a strobe star: under 3 with fewer flashes (the usual limit for flashing content). */
export const strobeRate = (): number => (calm.on ? 2 : 7);
