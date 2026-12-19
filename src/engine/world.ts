/**
 * The viewport, and the unit everything in the engine is measured in.
 *
 * One world unit = the height of the sky (top of the screen to the horizon). Positions, speeds and gravity
 * are expressed in it, so a firework looks the same in a small preview as on a full screen.
 * y = 0 is the top of the sky, y = 1 the horizon; x = 0 is the left edge, x = width the right edge.
 */
export interface Viewport {
  /** CSS pixels. */
  readonly w: number;
  readonly h: number;
  /** Horizon in CSS pixels from the top; also the size of one world unit in pixels. */
  readonly horizon: number;
  readonly dpr: number;
}

/** Share of the screen height that is sky; the rest is water or land. */
export const SKY_SHARE = 0.8;

export function makeViewport(w: number, h: number, dpr: number): Viewport {
  return { w, h, horizon: Math.round(h * SKY_SHARE), dpr: Math.min(dpr || 1, 2) };
}

/** Width of the sky in world units. */
export const worldWidth = (v: Viewport): number => v.w / v.horizon;

/** Where a shell may burst: v1 kept 20px from the sides, 40px from the top and 60px above the horizon. */
export function clampTarget(v: Viewport, x: number, y: number): { x: number; y: number } {
  const u = v.horizon;
  return {
    x: Math.min(Math.max(x, 20 / u), worldWidth(v) - 20 / u),
    y: Math.min(Math.max(y, 40 / u), 1 - 60 / u),
  };
}
