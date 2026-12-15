import { sfx } from '../audio/sfx';
import { icon } from './icons';

export interface TouchKeypadOptions {
  label?: string;
  placeholder?: string;
  maxDigits?: number;
  suffix?: string;
  submitLabel?: string;
  allowColon?: boolean;
  onSubmit: (value: string) => void;
}

export interface TouchKeypadController {
  element: HTMLElement;
  getValue: () => string;
  setValue: (val: string) => void;
  clear: () => void;
  setFeedback: (msg: string, tone?: 'neutral' | 'good' | 'warn') => void;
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
  const allowColon = Boolean(opts.allowColon);
  let current = '';

  const root = document.createElement('div');
  root.className = 'touch-keypad';

  root.innerHTML = `
    ${opts.label ? `<div class="keypad-label">${opts.label}</div>` : ''}
    <div class="keypad-display-row">
      <div class="keypad-display" data-role="display" aria-live="polite">
        <span class="keypad-placeholder">${opts.placeholder ?? '?'}</span>
      </div>
      ${opts.suffix ? `<span class="keypad-suffix">${opts.suffix}</span>` : ''}
    </div>
    <div class="keypad-feedback" data-role="feedback"></div>
    <div class="keypad-grid">
      <button type="button" class="kp-btn" data-key="1">1</button>
      <button type="button" class="kp-btn" data-key="2">2</button>
      <button type="button" class="kp-btn" data-key="3">3</button>
      <button type="button" class="kp-btn" data-key="4">4</button>
      <button type="button" class="kp-btn" data-key="5">5</button>
      <button type="button" class="kp-btn" data-key="6">6</button>
      <button type="button" class="kp-btn" data-key="7">7</button>
      <button type="button" class="kp-btn" data-key="8">8</button>
      <button type="button" class="kp-btn" data-key="9">9</button>
      <button type="button" class="kp-btn kp-action" data-key="clear" aria-label="Clear">C</button>
      <button type="button" class="kp-btn" data-key="0">0</button>
      <button type="button" class="kp-btn kp-action" data-key="back" aria-label="Backspace">${icon('delete', 18)}</button>
    </div>
    <div class="keypad-submit-row">
      ${allowColon ? `<button type="button" class="kp-btn kp-colon" data-key=":">:</button>` : ''}
      <button type="button" class="kp-submit-btn" data-key="submit">${icon('check', 16)} <span>${opts.submitLabel ?? 'Check'}</span></button>
    </div>
  `;

  const displayEl = root.querySelector<HTMLElement>('[data-role="display"]')!;
  const feedbackEl = root.querySelector<HTMLElement>('[data-role="feedback"]')!;

  const renderDisplay = () => {
    if (!current) {
      displayEl.innerHTML = `<span class="keypad-placeholder">${opts.placeholder ?? '?'}</span>`;
    } else {
      displayEl.textContent = current;
    }
  };

  const handleKey = (key: string) => {
    if (key === 'clear') {
      sfx.playTap();
      current = '';
      renderDisplay();
      return;
    }
    if (key === 'back') {
      sfx.playTap();
      current = current.slice(0, -1);
      renderDisplay();
      return;
    }
    if (key === 'submit') {
      if (!current.trim()) {
        sfx.playRewindShield();
        setFeedback('Tap the numbers on the keypad first!', 'warn');
        return;
      }
      opts.onSubmit(current.trim());
      return;
    }
    if (key === ':') {
      if (allowColon && !current.includes(':') && current.length >= 1) {
        sfx.playTap();
        current += ':';
        renderDisplay();
      }
      return;
    }
    if (/^[0-9]$/.test(key)) {
      const limit = allowColon ? maxDigits + 1 : maxDigits;
      if (current.length < limit) {
        sfx.playTap();
        current += key;
        renderDisplay();
      }
    }
  };

  const setFeedback = (msg: string, tone: 'neutral' | 'good' | 'warn' = 'neutral') => {
    feedbackEl.textContent = msg;
    feedbackEl.className = `keypad-feedback tone-${tone}`;
  };

  root.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-key]');
    if (!btn) return;
    handleKey(btn.dataset.key || '');
  });

  const onWindowKeyDown = (e: KeyboardEvent) => {
    if (!root.isConnected) return;
    const active = document.activeElement;
    if (active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA')) return;
    if (/^[0-9]$/.test(e.key)) {
      e.preventDefault();
      handleKey(e.key);
    } else if (e.key === ':' && allowColon) {
      e.preventDefault();
      handleKey(':');
    } else if (e.key === 'Backspace') {
      e.preventDefault();
      handleKey('back');
    } else if (e.key === 'Enter') {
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
      renderDisplay();
    },
    clear: () => {
      current = '';
      renderDisplay();
      setFeedback('', 'neutral');
    },
    setFeedback,
    setLabel: (label: string) => {
      const labelEl = root.querySelector<HTMLElement>('.keypad-label');
      if (labelEl && labelEl.textContent !== label) labelEl.textContent = label;
    },
    destroy: () => {
      window.removeEventListener('keydown', onWindowKeyDown);
    },
  };
}
