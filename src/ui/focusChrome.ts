/**
 * Hub chrome visibility for 1-on-1 Focus Studios and modal overlays.
 *
 * - Focus (any Arena open): the Hub top bar, dock and crown pill collapse completely
 *   (`.focus-mode` fades + hides them) so only the calm Focus bar remains.
 * - Any overlay open (Arena, Quest drawer, Sanctuary, Chapters, Settings): the Hub chrome is
 *   made `inert` so keyboard Tab and screen readers never land on controls behind the glass.
 */
export interface HubChromeState {
  /** True while an Arena Focus Studio is open. */
  readonly focus: boolean;
  /** True while any overlay (Arena or modal) covers the island. */
  readonly overlayOpen: boolean;
}

export function applyHubChromeState(
  appEl: HTMLElement,
  chromeEls: readonly HTMLElement[],
  chrome: HubChromeState,
): void {
  const blocked = chrome.focus || chrome.overlayOpen;
  appEl.classList.toggle('focus-mode', chrome.focus);
  appEl.classList.toggle('overlay-open', blocked);
  for (const el of chromeEls) {
    el.toggleAttribute('inert', blocked);
    if (chrome.focus) {
      el.setAttribute('aria-hidden', 'true');
    } else {
      el.removeAttribute('aria-hidden');
    }
  }
}

/** Attributes that identify a re-rendered Hub control so keyboard focus can follow it. */
const FOCUS_KEY_ATTRS = [
  'data-action',
  'data-build-slot',
  'data-build-tool',
  'data-build-action',
  'data-build-plan',
] as const;

/** Describes the focused control inside `root` (if any) as a stable selector. */
export function captureFocusSelector(root: HTMLElement): string | null {
  const active = root.ownerDocument.activeElement;
  if (!(active instanceof HTMLElement) || !root.contains(active)) return null;
  for (const attr of FOCUS_KEY_ATTRS) {
    const value = active.getAttribute(attr);
    if (value !== null && /^[\w-]+$/.test(value)) {
      return `[${attr}="${value}"]`;
    }
  }
  return null;
}

/** Re-focuses the control matching `selector` after `root` was re-rendered. */
export function restoreFocusSelector(root: HTMLElement, selector: string | null): boolean {
  if (!selector) return false;
  const target = root.querySelector<HTMLElement>(selector);
  if (!target || target.hasAttribute('disabled')) return false;
  target.focus({ preventScroll: true });
  return true;
}
