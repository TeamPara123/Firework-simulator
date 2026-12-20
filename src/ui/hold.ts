/**
 * Holding the mouse (or a finger) down on the sky keeps firing: once at the press, then every `interval()` ms
 * at wherever the pointer is now, until it is released, cancelled or the window loses focus.
 */
export class HoldToFire {
  private timer = 0;
  private pointerId = -1;
  private at = { x: 0, y: 0 };

  constructor(
    private readonly target: HTMLElement,
    private readonly interval: () => number,
    private readonly fire: (clientX: number, clientY: number) => void,
  ) {
    target.addEventListener('pointermove', e => { if (e.pointerId === this.pointerId) this.at = { x: e.clientX, y: e.clientY }; });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) {
      target.addEventListener(type, e => { if (e.pointerId === this.pointerId) this.stop(); });
    }
    addEventListener('blur', () => this.stop());
  }

  /** Call from pointerdown after the first shot was fired. */
  start(e: PointerEvent): void {
    this.stop();
    this.pointerId = e.pointerId;
    this.at = { x: e.clientX, y: e.clientY };
    try { this.target.setPointerCapture(e.pointerId); } catch { /* synthetic events have no capture */ }
    this.schedule();
  }

  stop(): void {
    clearTimeout(this.timer);
    this.timer = 0;
    this.pointerId = -1;
  }

  // A timeout per shot (not an interval), so a changed setting applies to the next shot.
  private schedule(): void {
    this.timer = window.setTimeout(() => {
      if (this.pointerId < 0) return;
      this.fire(this.at.x, this.at.y);
      this.schedule();
    }, this.interval());
  }
}

const KEY = 'vuurwerk-vasthouden-ms';
export const HOLD_DEFAULT = 500, HOLD_MIN = 100, HOLD_MAX = 2000;

export function loadHoldInterval(): number {
  try {
    const v = Number(localStorage.getItem(KEY));
    if (v >= HOLD_MIN && v <= HOLD_MAX) return v;
  } catch { /* private mode */ }
  return HOLD_DEFAULT;
}
export function saveHoldInterval(ms: number): void {
  try { localStorage.setItem(KEY, String(ms)); } catch { /* private mode */ }
}
