export type ToastTone = 'sparkle' | 'warn' | 'gold';

export const MAX_VISIBLE_TOASTS = 2;
export const DEFAULT_TOAST_DURATION_MS = 2600;
export const DEFAULT_TOAST_FADE_MS = 300;

export interface ToastManagerOptions {
  maxVisible?: number;
  durationMs?: number;
  fadeMs?: number;
}

interface ActiveToast {
  el: HTMLDivElement;
  message: string;
  tone: ToastTone;
  hideTimer: number;
  removeTimer: number | null;
}

export interface ToastManager {
  show: (message: string, tone?: ToastTone) => void;
  clear: () => void;
  getCount: () => number;
}

/**
 * Bounded Apple Liquid Glass toast controller.
 * - Strictly caps concurrent visible toasts (default <= 2) so rapid reward bursts never stack
 *   into a tall column over UI chrome.
 * - Coalesces routine 'sparkle' toasts in-place so repeated gem/pet actions stay whisper-quiet
 *   while allowing milestone 'gold' toasts to pair cleanly up to the cap.
 */
export function createToastManager(
  host: HTMLElement,
  options: ToastManagerOptions = {},
): ToastManager {
  const maxVisible = Math.max(1, options.maxVisible ?? MAX_VISIBLE_TOASTS);
  const durationMs = Math.max(300, options.durationMs ?? DEFAULT_TOAST_DURATION_MS);
  const fadeMs = Math.max(0, options.fadeMs ?? DEFAULT_TOAST_FADE_MS);
  const active: ActiveToast[] = [];

  const dismiss = (entry: ActiveToast) => {
    window.clearTimeout(entry.hideTimer);
    if (entry.removeTimer !== null) {
      window.clearTimeout(entry.removeTimer);
      entry.removeTimer = null;
    }
    const idx = active.indexOf(entry);
    if (idx !== -1) active.splice(idx, 1);
    entry.el.remove();
  };

  const show = (message: string, tone: ToastTone = 'sparkle') => {
    const clean = message.trim();
    if (!clean) return;

    // Deduplicate identical live toast by replacing it cleanly with a fresh timer
    for (let i = active.length - 1; i >= 0; i--) {
      if (active[i].message === clean && active[i].tone === tone) {
        dismiss(active[i]);
      }
    }

    // Coalesce routine sparkle toasts so rapid Arena answers or pet taps never pile up
    if (tone === 'sparkle') {
      for (let i = active.length - 1; i >= 0; i--) {
        if (active[i].tone === 'sparkle') {
          dismiss(active[i]);
        }
      }
    }

    // Enforce hard upper cap on concurrent visible toasts
    while (active.length >= maxVisible) {
      dismiss(active[0]);
    }

    const el = host.ownerDocument.createElement('div');
    el.className = `toast-item tone-${tone}`;
    el.textContent = clean;
    host.appendChild(el);

    const entry: ActiveToast = {
      el,
      message: clean,
      tone,
      hideTimer: 0,
      removeTimer: null,
    };

    entry.hideTimer = window.setTimeout(() => {
      el.classList.add('fade-out');
      entry.removeTimer = window.setTimeout(() => {
        dismiss(entry);
      }, fadeMs);
    }, durationMs);

    active.push(entry);
  };

  const clear = () => {
    while (active.length > 0) {
      dismiss(active[0]);
    }
  };

  return {
    show,
    clear,
    getCount: () => active.length,
  };
}
