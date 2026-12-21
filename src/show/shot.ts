import type { Fireworks } from '../engine/fireworks';
import type { Shot } from '../engine/scheduler';
import { clampTarget, worldWidth, type Viewport } from '../engine/world';

/**
 * Launches one programmed shot, `lateSec` into its flight. Positions in a show are fractions of the screen,
 * so it looks the same on any screen (and in an exported video).
 */
export function launchShot(fireworks: Fireworks, viewport: Viewport, shot: Shot, lateSec: number): void {
  const W = worldWidth(viewport), ty = shot.target.y;
  const t = clampTarget(viewport, shot.from * W + Math.tan((shot.angle * Math.PI) / 180) * (1 - ty), ty);
  fireworks.launch(t.x, t.y, { effect: shot.cue.effect, color: shot.cue.color, size: shot.cue.size }, W / 2,
    { from: shot.from * W, late: lateSec, seed: shot.seed, duration: shot.cue.intervalMs / 1000 });
}
