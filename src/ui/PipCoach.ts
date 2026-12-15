/**
 * "Ask Pip" — a calm, zero-penalty 3-step progressive hint ladder shared by Arenas 1–5.
 *
 *   Hint 1 · Strategy Whisper  — one warm sentence: the rule / strategy for THIS prompt.
 *   Hint 2 · Visual Scaffold   — the arena lights up a picture helper (still not the answer).
 *   Hint 3 · First-Step Rescue — Pip does just the first step; Violet still finishes the win.
 *
 * The ladder resets automatically whenever the prompt changes. It never costs Gems or Stars.
 * If Violet misses twice on the same prompt, or sits with zero input for ~18 seconds, the
 * Ask Pip pill gives a soft golden pulse ("Tiny clue?") — inviting, never noisy.
 *
 * The pill + hint render INLINE inside the arena's existing feedback strip, so opening a hint
 * never adds a new row (zero vertical scroll at 1280×720) and is patched in place (zero blink).
 */
import { petPortrait } from './icons';

export const PIP_IDLE_NUDGE_MS = 18_000;
export const PIP_MISSES_FOR_NUDGE = 2;
export const PIP_MAX_LEVEL = 3;

export type PipHintLevel = 0 | 1 | 2 | 3;

export interface PipHints {
  /** Hint 1 — Strategy Whisper (never contains the answer). */
  strategy: string;
  /** Hint 2 — Visual Scaffold caption (never contains the answer). */
  scaffold: string;
  /** Hint 3 — First-Step Rescue caption. */
  rescue: string;
}

export function pipHintText(hints: PipHints, level: PipHintLevel): string {
  if (level <= 0) return '';
  return level === 1 ? hints.strategy : level === 2 ? hints.scaffold : hints.rescue;
}

export class PipHintLadder {
  private key: string | null = null;
  private lvl: PipHintLevel = 0;
  private missesSinceAsk = 0;
  private totalMisses = 0;
  private lastInputAt: number;
  private showing = false;

  constructor(
    private readonly now: () => number = () => performance.now(),
    private readonly idleMs: number = PIP_IDLE_NUDGE_MS,
  ) {
    this.lastInputAt = this.now();
  }

  /** Points the ladder at the current prompt. A different key resets everything. Returns true on reset. */
  public setPrompt(key: string | null): boolean {
    if (key === this.key) return false;
    this.key = key;
    this.lvl = 0;
    this.missesSinceAsk = 0;
    this.totalMisses = 0;
    this.showing = false;
    this.lastInputAt = this.now();
    return true;
  }

  public get promptKey(): string | null {
    return this.key;
  }

  public get level(): PipHintLevel {
    return this.lvl;
  }

  public get misses(): number {
    return this.totalMisses;
  }

  /** True while Pip's newest hint is the message shown in the strip. */
  public get isShowing(): boolean {
    return this.showing && this.lvl > 0;
  }

  /** Climbs one rung (max 3) and shows it. Asking on rung 3 simply re-shows the rescue. */
  public ask(): PipHintLevel {
    if (this.key === null) return this.lvl;
    if (this.lvl < PIP_MAX_LEVEL) this.lvl = (this.lvl + 1) as PipHintLevel;
    this.showing = true;
    this.missesSinceAsk = 0;
    this.lastInputAt = this.now();
    return this.lvl;
  }

  /** A slip on this prompt: the arena's own coaching message takes the strip again. */
  public recordMiss(): void {
    if (this.key === null) return;
    this.missesSinceAsk++;
    this.totalMisses++;
    this.showing = false;
    this.lastInputAt = this.now();
  }

  /** Any tap / key press: she is working, so the idle clock restarts. */
  public recordInput(): void {
    this.lastInputAt = this.now();
  }

  /** Lets the arena's newest feedback (e.g. a success) replace the hint text without resetting the rung. */
  public hideBubble(): void {
    this.showing = false;
  }

  /** Soft golden "Tiny clue?" pulse: 2 misses on this prompt, or ~18s of zero input. */
  public shouldNudge(): boolean {
    if (this.key === null || this.lvl >= PIP_MAX_LEVEL) return false;
    if (this.missesSinceAsk >= PIP_MISSES_FOR_NUDGE) return true;
    return this.now() - this.lastInputAt >= this.idleMs;
  }
}

export interface PipStripOptions {
  /** The arena's own message (used whenever no hint is showing). */
  message: string;
  tone: string;
  ladder: PipHintLadder;
  /** Hints for the current prompt (null = no Ask Pip on this view). */
  hints: PipHints | null;
  /** Extra classes for the strip (e.g. `footer-feedback`). */
  extraClass?: string;
}

/** Tiny pixel Pip portrait pill. */
export function renderAskPipPill(ladder: PipHintLadder): string {
  const lvl = ladder.level;
  const nudge = ladder.shouldNudge();
  const dots = [1, 2, 3]
    .map((n) => `<i class="ask-pip-dot ${n <= lvl ? 'is-lit' : ''}"></i>`)
    .join('');
  const label = nudge ? 'Tiny clue?' : 'Ask Pip';
  const aria =
    lvl >= PIP_MAX_LEVEL
      ? 'Pip already gave all 3 clues — show the last clue again'
      : `Ask Pip for a tiny clue (clue ${lvl + 1} of 3)`;
  return `
    <button type="button" class="ask-pip-pill ${nudge ? 'is-nudging' : ''} ${lvl >= PIP_MAX_LEVEL ? 'is-maxed' : ''}" data-action="ask-pip" data-pip-level="${lvl}" aria-label="${aria}" title="${nudge ? 'Want a tiny clue?' : 'Ask Pip for a clue'}">
      <span class="ask-pip-face" aria-hidden="true">${petPortrait('pip', 22)}</span>
      <span class="ask-pip-label">${label}</span>
      <span class="ask-pip-dots" aria-hidden="true">${dots}</span>
    </button>
  `;
}

/**
 * The arena's feedback strip with the Ask Pip pill riding inline on its right edge.
 * When a hint is showing it replaces the strip's message (same row, same height budget).
 */
export function renderPipStrip(opts: PipStripOptions): string {
  const { ladder, hints } = opts;
  const extra = opts.extraClass ? ` ${opts.extraClass}` : '';
  if (!hints) {
    return `<div class="feedback-banner${extra} tone-${opts.tone}" role="status">${opts.message}</div>`;
  }
  const showing = ladder.isShowing;
  const text = showing
    ? `<span class="pip-hint-step">Clue ${ladder.level}/3</span> ${pipHintText(hints, ladder.level)}`
    : opts.message;
  const tone = showing ? 'pip' : opts.tone;
  return `
    <div class="feedback-banner pip-strip${extra} tone-${tone}" role="status" data-pip-level="${ladder.level}">
      <span class="pip-strip-text">${text}</span>
      ${renderAskPipPill(ladder)}
    </div>
  `;
}

export interface PipCoachHandle {
  readonly ladder: PipHintLadder;
  destroy: () => void;
}

/**
 * Wires the idle / input tracking for one arena: any tap or key restarts the idle clock, and a
 * 1-second heartbeat re-renders ONLY when the golden nudge state actually flips (zero blink).
 */
export function attachPipCoach(
  root: HTMLElement,
  onNudgeChange: () => void,
  opts: { now?: () => number; idleMs?: number; heartbeatMs?: number } = {},
): PipCoachHandle {
  const ladder = new PipHintLadder(opts.now, opts.idleMs);
  let lastNudge = false;
  const check = (): void => {
    const nudge = ladder.shouldNudge();
    if (nudge !== lastNudge) {
      lastNudge = nudge;
      onNudgeChange();
    }
  };
  const onInput = (): void => {
    ladder.recordInput();
    // Defer so the arena's own click handler (which may re-render) runs first
    window.setTimeout(check, 0);
  };
  root.addEventListener('pointerdown', onInput);
  window.addEventListener('keydown', onInput);
  const timer = window.setInterval(check, opts.heartbeatMs ?? 1000);
  return {
    ladder,
    destroy: () => {
      window.clearInterval(timer);
      root.removeEventListener('pointerdown', onInput);
      window.removeEventListener('keydown', onInput);
    },
  };
}
