import { nl } from '../i18n/nl';
import { h } from './dom';

/** The browser's full screen for the whole page (Safari still needs the webkit names). */
type WebkitDocument = Document & { webkitFullscreenEnabled?: boolean; webkitFullscreenElement?: Element | null; webkitExitFullscreen?: () => Promise<void> };
type WebkitElement = HTMLElement & { webkitRequestFullscreen?: () => Promise<void> };
const doc = document as WebkitDocument;

/** False on iPhone, where only video can go full screen: then there is no button. */
export const fullscreenSupported = (): boolean => Boolean(doc.fullscreenEnabled ?? doc.webkitFullscreenEnabled);
export const isFullscreen = (): boolean => Boolean(doc.fullscreenElement ?? doc.webkitFullscreenElement);

export function toggleFullscreen(): void {
  if (!fullscreenSupported()) return;
  const done = isFullscreen()
    ? (doc.exitFullscreen ?? doc.webkitExitFullscreen)?.call(doc)
    : (() => { const el = document.documentElement as WebkitElement; return (el.requestFullscreen ?? el.webkitRequestFullscreen)?.call(el); })();
  // Refused (not from a click or key, or blocked by the browser): nothing to do, the page stays as it is.
  void Promise.resolve(done).catch(() => {});
}

/** Calls back whenever the page goes into or out of full screen, also through Escape or the browser's own menu. */
export function onFullscreenChange(fn: (on: boolean) => void): void {
  const call = () => fn(isFullscreen());
  document.addEventListener('fullscreenchange', call);
  document.addEventListener('webkitfullscreenchange', call);
}

/** A ⛶ button that follows the full-screen state; hidden where full screen isn't available. */
export function fullscreenButton(className: string): HTMLButtonElement {
  const b = h('button', { class: className, 'aria-pressed': 'false' }, '⛶');
  const sync = (on: boolean) => {
    const label = on ? nl.actions.exitFullscreen : nl.actions.fullscreen;
    b.setAttribute('aria-pressed', String(on));
    b.setAttribute('aria-label', label);
    b.title = `${label} (${nl.keys.fullscreen})`;
  };
  b.hidden = !fullscreenSupported();
  b.addEventListener('click', toggleFullscreen);
  onFullscreenChange(sync);
  sync(isFullscreen());
  return b;
}
