import { sfx } from '../audio/sfx';
import { icon } from './icons';

export interface TouchKeypadOptions {
  label?: string;
  placeholder?: string;
  maxDigits?: number;
  suffix?: string;
  submitLabel?: string;
  /** Allows physical keyboard `:` entry (never renders a redundant on-screen `:` button). */
  allowColon?: boolean;
  /** Automatically inserts `:` as digits are entered (`930` -> `9:30`, `1215` -> `12:15`). */
  autoColon?: boolean;
  /**
   * The live answer is shown by the arena's huge foreground question (its `[data-role="live-answer"]`
   * slot), so the keypad's own small display row is hidden — one answer readout, never two.
   */
  externalDisplay?: boolean;
  /**
   * Standby mode for tap-only micro-steps (e.g. tapping a glowing block or Trade button):
   * digits never buffer invisibly and taps invoke `onStandbyInput` instead of "Type the answer".
   */
  standby?: boolean;
  /** Fires when the user taps a keypad key or types on the keyboard while in standby mode. */
  onStandbyInput?: (key: string) => void;
  /** Fires after every change to the typed value (digits, backspace, clear, setValue). */
  onChange?: (value: string) => void;
  onSubmit: (value: string) => void;
}

/** Writes `value` into the foreground question's live answer slot (or its placeholder when empty). */
export function mirrorLiveAnswer(root: ParentNode, value: string): void {
  const slot = root.querySelector<HTMLElement>('[data-role="live-answer"]');
  if (!slot || slot.dataset.locked === 'true') return;
  const next = value || slot.dataset.placeholder || '?';
  if (slot.textContent !== next) slot.textContent = next;
  slot.classList.toggle('is-empty', !value);
}

/**
 * Pure key-step reducer for H:MM auto-colon entry (keyboard or keypad).
 * - Typing digits auto-inserts `:` (`930` -> `9:30`, `1215` -> `12:15`).
 * - Manual `:` works cleanly and never doubles (`9:30` -> `9:30`, `9::30` -> `9:30`).
 * - Backspace removes a digit and strips any trailing `:` so editing never sticks.
 */
export function stepTimeInput(current: string, key: string): string {
  if (key === 'clear') return '';
  if (key === 'back') {
    if (!current) return '';
    let next = current.slice(0, -1);
    if (next.endsWith(':')) next = next.slice(0, -1);
    return next;
  }
  if (key === ':') {
    if (!current || current.includes(':')) return current;
    if (current.length === 1) return `${current}:`;
    if (current.length === 2) {
      const hr = Number(current);
      if (hr >= 10 && hr <= 12) return `${current}:`;
      return `${current[0]}:${current[1]}`;
    }
    return current;
  }
  if (/^[0-9]$/.test(key)) {
    if (!current.includes(':')) {
      // Clock hours never start with 0: drop a leading zero so `0930` reads as `9:30`.
      if (current === '0') return key;
      if (current.length === 0 || current.length === 1) return current + key;
      if (current.length === 2) return `${current[0]}:${current[1]}${key}`;
      return current;
    }
    const [hr, min] = current.split(':');
    if (min.length < 2) return `${hr}:${min}${key}`;
    if (hr.length === 1 && min.length === 2) {
      const candidateHr = Number(`${hr}${min[0]}`);
      if (candidateHr >= 10 && candidateHr <= 12) {
        return `${hr}${min[0]}:${min[1]}${key}`;
      }
    }
    return current;
  }
  return current;
}

/** Formats a raw time entry string using the exact same auto-colon rules. */
export function formatAutoColon(raw: string): string {
  let acc = '';
  for (const ch of raw.trim()) {
    if (ch === ':' || /^[0-9]$/.test(ch)) {
      acc = stepTimeInput(acc, ch);
    }
  }
  return acc;
}

export interface TouchKeypadController {
  element: HTMLElement;
  getValue: () => string;
  setValue: (val: string) => void;
  clear: () => void;
  setFeedback: (msg: string, tone?: 'neutral' | 'good' | 'warn') => void;
  /** Switches standby mode on/off (clears buffered digits & feedback when entering standby). */
  setStandby: (standby: boolean) => void;
  /** Updates the keypad heading in place (no remount). */
  setLabel: (label: string) => void;
  destroy: () => void;
}

/**
 * Chunky, Fire-tablet ergonomic 0-9 Touch Keypad (NO multiple-choice guessing).
 * Supports touch taps, mouse clicks, and physical keyboard digits + Backspace + Enter.
 */
export function createTouchKeypad(opts: TouchKeypadOptions): TouchKeypadController {
  const maxDigits = opts.maxDigits ?? 3;
  const allowColon = Boolean(opts.allowColon || opts.autoColon);
  const autoColon = Boolean(opts.autoColon);
  let current = '';
  let standby = Boolean(opts.standby);

  const root = document.createElement('div');
  root.className = opts.externalDisplay ? 'touch-keypad has-external-display' : 'touch-keypad';

  root.innerHTML = `
    ${opts.label && !opts.externalDisplay ? `<div class="keypad-label">${opts.label}</div>` : ''}
    <div class="keypad-display-row">
      <div class="keypad-display" data-role="display" aria-live="polite">
        <span class="keypad-placeholder">${opts.placeholder ?? '?'}</span>
      </div>
      ${opts.suffix ? `<span class="keypad-suffix">${opts.suffix}</span>` : ''}
    </div>
    <div class="keypad-feedback" data-role="feedback"></div>
    <div class="keypad-grid">
      <button type="button" class="kp-btn kp-digit" data-key="1">1</button>
      <button type="button" class="kp-btn kp-digit" data-key="2">2</button>
      <button type="button" class="kp-btn kp-digit" data-key="3">3</button>
      <button type="button" class="kp-btn kp-digit" data-key="4">4</button>
      <button type="button" class="kp-btn kp-digit" data-key="5">5</button>
      <button type="button" class="kp-btn kp-digit" data-key="6">6</button>
      <button type="button" class="kp-btn kp-digit" data-key="7">7</button>
      <button type="button" class="kp-btn kp-digit" data-key="8">8</button>
      <button type="button" class="kp-btn kp-digit" data-key="9">9</button>
      <button type="button" class="kp-btn kp-action" data-key="clear" aria-label="Clear">C</button>
      <button type="button" class="kp-btn kp-digit" data-key="0">0</button>
      <button type="button" class="kp-btn kp-action" data-key="back" aria-label="Backspace">${icon('delete', 18)}</button>
    </div>
    <div class="keypad-submit-row">
      <button type="button" class="kp-submit-btn" data-key="submit">${icon('check', 16)} <span>${opts.submitLabel ?? 'Check'}</span></button>
    </div>
  `;

  const displayEl = root.querySelector<HTMLElement>('[data-role="display"]')!;
  const feedbackEl = root.querySelector<HTMLElement>('[data-role="feedback"]')!;

  const setFeedback = (msg: string, tone: 'neutral' | 'good' | 'warn' = 'neutral') => {
    feedbackEl.textContent = msg;
    feedbackEl.className = `keypad-feedback tone-${tone}`;
  };

  const clearFeedback = () => {
    if (feedbackEl.textContent || feedbackEl.className !== 'keypad-feedback tone-neutral') {
      setFeedback('', 'neutral');
    }
  };

  const applyStandbyUi = () => {
    root.classList.toggle('is-standby', standby);
    root.querySelectorAll<HTMLButtonElement>('[data-key]').forEach((btn) => {
      if (standby) btn.setAttribute('aria-disabled', 'true');
      else btn.removeAttribute('aria-disabled');
    });
  };
  applyStandbyUi();

  const renderDisplay = () => {
    if (!current) {
      displayEl.innerHTML = `<span class="keypad-placeholder">${opts.placeholder ?? '?'}</span>`;
    } else {
      displayEl.textContent = current;
    }
    opts.onChange?.(current);
  };

  const handleKey = (key: string) => {
    if (standby) {
      current = '';
      clearFeedback();
      opts.onStandbyInput?.(key);
      return;
    }
    if (key === 'clear') {
      sfx.playTap();
      current = '';
      clearFeedback();
      renderDisplay();
      return;
    }
    if (key === 'back') {
      sfx.playTap();
      current = autoColon ? stepTimeInput(current, 'back') : current.slice(0, -1);
      clearFeedback();
      renderDisplay();
      return;
    }
    if (key === 'submit') {
      if (!current.trim()) {
        sfx.playRewindShield();
        setFeedback('Type the answer', 'warn');
        return;
      }
      clearFeedback();
      opts.onSubmit(current.trim());
      return;
    }
    if (key === ':') {
      clearFeedback();
      if (autoColon) {
        const next = stepTimeInput(current, ':');
        if (next !== current) {
          sfx.playTap();
          current = next;
          renderDisplay();
        }
      } else if (allowColon && !current.includes(':') && current.length >= 1) {
        sfx.playTap();
        current += ':';
        renderDisplay();
      }
      return;
    }
    if (/^[0-9]$/.test(key)) {
      clearFeedback();
      if (autoColon) {
        const next = stepTimeInput(current, key);
        if (next !== current) {
          sfx.playTap();
          current = next;
          renderDisplay();
        }
        return;
      }
      const limit = allowColon ? maxDigits + 1 : maxDigits;
      if (current.length < limit) {
        sfx.playTap();
        current += key;
        renderDisplay();
      }
    }
  };

  root.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-key]');
    if (!btn) return;
    handleKey(btn.dataset.key || '');
  });

  const isExternalInteractive = (el: Element | null): el is HTMLElement => {
    if (!el || root.contains(el)) return false;
    const tag = el.tagName;
    if (tag === 'BUTTON' || tag === 'A' || tag === 'SELECT' || tag === 'SUMMARY') return true;
    return el.getAttribute('role') === 'button';
  };

  const onWindowKeyDown = (e: KeyboardEvent) => {
    if (!root.isConnected) return;
    const active = document.activeElement;
    if (active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA' || active.tagName === 'SELECT')) return;
    if (/^[0-9]$/.test(e.key)) {
      e.preventDefault();
      if (!standby && isExternalInteractive(active)) active.blur();
      handleKey(e.key);
    } else if (e.key === ':' && allowColon) {
      e.preventDefault();
      if (!standby && isExternalInteractive(active)) active.blur();
      handleKey(':');
    } else if (e.key === 'Backspace') {
      e.preventDefault();
      if (!standby && isExternalInteractive(active)) active.blur();
      handleKey('back');
    } else if (e.key === 'Enter') {
      if (isExternalInteractive(active)) return;
      e.preventDefault();
      handleKey('submit');
    }
  };

  window.addEventListener('keydown', onWindowKeyDown);

  return {
    element: root,
    getValue: () => current,
    setValue: (val: string) => {
      current = val;
      clearFeedback();
      renderDisplay();
    },
    clear: () => {
      current = '';
      clearFeedback();
      renderDisplay();
    },
    setFeedback,
    setStandby: (next: boolean) => {
      const changed = next !== standby;
      standby = next;
      if (standby) {
        if (current) {
          current = '';
          renderDisplay();
        }
        clearFeedback();
      } else if (changed) {
        clearFeedback();
      }
      if (changed) applyStandbyUi();
    },
    setLabel: (label: string) => {
      const labelEl = root.querySelector<HTMLElement>('.keypad-label');
      if (labelEl && labelEl.textContent !== label) labelEl.textContent = label;
    },
    destroy: () => {
      window.removeEventListener('keydown', onWindowKeyDown);
    },
  };
}
