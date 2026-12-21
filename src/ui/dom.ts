type Attrs = Record<string, string | number | boolean | undefined>;

/** Creates an element; attributes starting with `on` are not supported on purpose (wire events explicitly). */
export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K, attrs: Attrs = {}, ...children: (Node | string)[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === false) continue;
    if (k === 'class') el.className = String(v);
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  el.append(...children);
  return el;
}

/** A group of toggle buttons of which exactly one is pressed. */
export function pressOnly(buttons: HTMLElement[], index: number): void {
  buttons.forEach((b, i) => b.setAttribute('aria-pressed', String(i === index)));
}

let toastTimer = 0;
export function toast(text: string): void {
  let el = document.querySelector<HTMLElement>('.toast');
  if (!el) el = h('div', { class: 'toast', role: 'status' });
  // An open popup covers everything else (and dims it): then the message shows inside the popup.
  const popup = document.querySelector('dialog[open]');
  (popup ?? document.body).append(el);
  el.classList.toggle('in-popup', Boolean(popup));
  el.textContent = text; el.hidden = false;
  clearTimeout(toastTimer); toastTimer = window.setTimeout(() => { el!.hidden = true; }, 2800);
}
