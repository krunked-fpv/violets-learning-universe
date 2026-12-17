// @ts-expect-error @types/node is not installed; Vitest executes tests under Node
import fs from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sfx } from '../src/audio/sfx';
import { COIN_IDLE_MESSAGE, isBiggestFirst, mountArena2ClockMarket } from '../src/arenas/Arena2ClockMarket';
import {
  expandedActiveLine,
  mountArena3NumberQuarry,
  type ExpandedSubStep,
} from '../src/arenas/Arena3NumberQuarry';
import { highlightStoryNumbers } from '../src/arenas/studioKit';
import type { ArenaHostContext } from '../src/arenas/types';
import { COIN_DEFS, COIN_METALS, usCoinSvg } from '../src/arenas/usCoins';
import { createDefaultState, type UniverseState } from '../src/state/storage';
import { createTouchKeypad } from '../src/ui/TouchKeypad';
import { CARTRIDGE_2026_12_14 as CART } from '../src/weeks/2026-12-14';

/**
 * Playtest V5 — keypad-free Coin Checkout with real US coins, premise → question hierarchy,
 * single-focus Tens & Ones (one `[ ? ]` at a time) and crisp keypad numerals.
 */

function harness(initial: UniverseState) {
  let state = initial;
  const host = document.createElement('div');
  document.body.appendChild(host);
  const ctx: ArenaHostContext = {
    cartridge: CART,
    getState: () => state,
    updateState: (updater) => {
      state = updater(state);
    },
    awardGems: () => {},
    awardBlocks: () => {},
    toggleSfx: () => {},
    completeArena: () => ({ eligible: false, newlyAwarded: false, missingStages: [] }),
    completeReadyCheck: () => {},
    updateMosaic: () => {},
    closeArena: () => {},
    openArena: () => {},
    toast: () => {},
  };
  return { host, ctx, getState: () => state };
}

function withBoards(patch: Partial<UniverseState['dailyBoards']>): UniverseState {
  const base = createDefaultState();
  return { ...base, dailyBoards: { ...base.dailyBoards, ...patch } };
}

const sumOf = (expr: string): number => expr.split('+').reduce((acc, n) => acc + Number(n.trim()), 0);

/** Every fully-numeric `x + y = z` / `n = t + o` in `text` must be TRUE (open frames like `56 = 50 + ?` skipped). */
function falseEquations(text: string): string[] {
  const bad: string[] = [];
  const re = /(\d+(?:\s*\+\s*\d+)*)\s*=\s*(\d+(?:\s*\+\s*\d+)*)/g;
  for (const m of text.matchAll(re)) {
    const end = (m.index ?? 0) + m[0].length;
    if (/^\s*\+/.test(text.slice(end)) || /\+\s*$/.test(text.slice(0, m.index))) continue;
    if (sumOf(m[1]) !== sumOf(m[2])) bad.push(m[0]);
  }
  return bad;
}

/** Hue (0–360) of a #rrggbb colour. */
function hueOf(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  if (max === min) return 0;
  const d = max - min;
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return (h * 60 + 360) % 360;
}

const tidy = (el: Element | null): string => (el?.textContent ?? '').replace(/\s+/g, ' ').trim();

describe('Playtest V5 — keypad-free Coin Checkout with real US coins', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    sfx.setMuted(true);
    localStorage.clear();
  });
  afterEach(() => {
    vi.useRealTimers();
    sfx.setMuted(false);
    document.body.innerHTML = '';
  });

  const coinBoards = () => withBoards({ arena2: { clockDone: true, coinsDone: false } });

  it('renders ZERO keypad, ZERO "How much money?" / typing copy, and a centered price lead-up + 1-line cue', () => {
    const h = harness(coinBoards());
    const m = mountArena2ClockMarket(h.host, h.ctx);
    const ch = CART.arena2.coinChallenges[0];
    expect(h.host.querySelectorAll('.touch-keypad, .kp-btn, [data-mount="coin-keypad"]')).toHaveLength(0);
    expect(h.host.textContent).not.toMatch(/How much money/i);
    expect(h.host.textContent).not.toMatch(/type the (total|answer)/i);
    expect(h.host.querySelector('.coin-hero [data-role="live-answer"]')).toBeNull();
    expect(tidy(h.host.querySelector('.coin-lead'))).toBe(`${ch.itemName} costs ${ch.targetCents}¢`);
    expect(h.host.querySelector('.coin-lead .price-pill')!.textContent).toBe(`${ch.targetCents}¢`);
    expect(tidy(h.host.querySelector('.coin-hero .arena-hero-prompt'))).toBe('Tap coins to pay — biggest first!');
    // Exactly ONE ✓ Pay button, never disabled; Ask Pip sits inside the single feedback bar beside it
    const pays = h.host.querySelectorAll<HTMLButtonElement>('[data-action="pay-coins"]');
    expect(pays).toHaveLength(1);
    expect(pays[0].disabled).toBe(false);
    expect(pays[0].querySelector('svg')).not.toBeNull();
    expect(tidy(pays[0])).toBe('Pay');
    const payRow = h.host.querySelector('.coin-pay-row')!;
    expect(payRow.querySelectorAll('.feedback-banner')).toHaveLength(1);
    expect(payRow.querySelector('.feedback-banner [data-action="ask-pip"]')).not.toBeNull();
    expect(h.host.querySelectorAll('.feedback-banner')).toHaveLength(1);
    // The feedback bar never repeats the hero cue
    expect(tidy(payRow.querySelector('.pip-strip-text'))).toBe(COIN_IDLE_MESSAGE.replace(/\s+/g, ' '));
    // "✓ Pay" never splits across lines on a phone
    expect(COIN_IDLE_MESSAGE).toContain('✓ Pay');
    m.destroy?.();
    // Source guard: the old keypad + typing copy is gone from the Coin Checkout code path
    const src = fs.readFileSync('src/arenas/Arena2ClockMarket.ts', 'utf8');
    expect(src).not.toMatch(/How much money/);
    expect(src).not.toMatch(/Now type the total|Then type the total|coin-keypad/);
  });

  it('shows 4 aligned SVG US coins in true relative sizes (Quarter > Nickel > Penny > Dime) with a copper penny', () => {
    const h = harness(coinBoards());
    const m = mountArena2ClockMarket(h.host, h.ctx);
    const btns = [...h.host.querySelectorAll<HTMLButtonElement>('.coin-pick-btn')];
    expect(btns.map((b) => b.dataset.addCoin)).toEqual(['Q', 'D', 'N', 'P']);
    expect(btns.map((b) => tidy(b.querySelector('.coin-pick-label')))).toEqual(['Quarter', 'Dime', 'Nickel', 'Penny']);
    const size = (id: string) => Number(h.host.querySelector(`[data-add-coin="${id}"] svg.us-coin`)!.getAttribute('width'));
    expect([size('Q'), size('N'), size('P'), size('D')]).toEqual([68, 60, 54, 46]);
    expect(size('Q')).toBeGreaterThan(size('N'));
    expect(size('N')).toBeGreaterThan(size('P'));
    expect(size('P')).toBeGreaterThan(size('D'));
    for (const b of btns) {
      // Every coin sits in an identical fixed well (labels share one baseline) and has no flat disc
      expect(b.querySelector('.coin-well > svg.us-coin')).not.toBeNull();
      expect(b.querySelector('.coin-disc')).toBeNull();
      expect(b.querySelector('radialGradient')).not.toBeNull();
      expect(b.querySelector('.us-coin-bust')).not.toBeNull();
      expect(tidy(b.querySelector('.us-coin-mark'))).toMatch(/^\d+¢$/);
    }
    // Reeded edges on the quarter & dime, smooth thick rims on the nickel & penny
    expect(h.host.querySelector('[data-add-coin="Q"] circle[stroke-dasharray="1.15 1.05"]')).not.toBeNull();
    expect(h.host.querySelector('[data-add-coin="D"] circle[stroke-dasharray="1.15 1.05"]')).not.toBeNull();
    expect(h.host.querySelector('[data-add-coin="N"] circle[stroke-dasharray="1.15 1.05"]')).toBeNull();
    expect(h.host.querySelector('[data-add-coin="P"] circle[stroke-dasharray="1.15 1.05"]')).toBeNull();
    // Warm copper/bronze penny — NOT the old bright yellow (#f59e0b, hue ~38°)
    const penny = COIN_METALS.penny;
    for (const c of [penny.faceMid, penny.faceLo, penny.rimLo]) {
      expect(hueOf(c), c).toBeGreaterThanOrEqual(8);
      expect(hueOf(c), c).toBeLessThanOrEqual(28);
    }
    expect(h.host.innerHTML).not.toContain('#f59e0b');
    // Gradient ids are unique per coin (any number of copies can share the screen)
    const ids = [...h.host.querySelectorAll('[id^="vc-"]')].map((el) => el.id);
    expect(new Set(ids).size).toBe(ids.length);
    m.destroy?.();
  });

  it('places mini US coins in the tray, keeps "Coins: N" only (no cent total), and lets any coin be tapped back', () => {
    const h = harness(coinBoards());
    const m = mountArena2ClockMarket(h.host, h.ctx);
    const add = (id: string) => h.host.querySelector<HTMLButtonElement>(`[data-add-coin="${id}"]`)!.click();
    add('Q');
    add('Q');
    add('D');
    const placed = [...h.host.querySelectorAll('.placed-coin')];
    expect(placed).toHaveLength(3);
    expect(placed.map((p) => p.querySelector('svg.us-coin')!.getAttribute('data-coin'))).toEqual(['Q', 'Q', 'D']);
    const mini = (id: string) => COIN_DEFS.find((c) => c.id === id)!.mini;
    expect(Number(placed[0].querySelector('svg')!.getAttribute('width'))).toBe(mini('Q'));
    expect(mini('Q')).toBeGreaterThan(mini('N'));
    expect(mini('N')).toBeGreaterThan(mini('P'));
    expect(mini('P')).toBeGreaterThan(mini('D'));
    expect(tidy(h.host.querySelector('.mat-count-hint'))).toBe('Coins: 3');
    // Violet counts her own coins: the tray never shows the running total (60¢) — only the coins' own marks
    const mat = h.host.querySelector('.checkout-mat')!.cloneNode(true) as Element;
    mat.querySelectorAll('svg').forEach((s) => s.remove());
    expect(tidy(mat)).toBe('Your coins Coins: 3 Clear');
    expect(tidy(h.host.querySelector('.coin-card'))).not.toMatch(/60\s*¢/);
    h.host.querySelector<HTMLButtonElement>('[data-remove-coin="2"]')!.click();
    expect(h.host.querySelectorAll('.placed-coin')).toHaveLength(2);
    expect(tidy(h.host.querySelector('.mat-count-hint'))).toBe('Coins: 2');
    m.destroy?.();
  });

  it('completes all 4 checkouts by tapping coins + ✓ Pay with ZERO typing, coaching order and under/over gently', () => {
    const h = harness(coinBoards());
    const m = mountArena2ClockMarket(h.host, h.ctx);
    const strip = () => tidy(h.host.querySelector('.pip-strip-text'));
    const add = (id: string) => h.host.querySelector<HTMLButtonElement>(`[data-add-coin="${id}"]`)!.click();
    const pay = () => h.host.querySelector<HTMLButtonElement>('[data-action="pay-coins"]')!.click();
    const values: Record<string, number> = { Q: 25, D: 10, N: 5, P: 1 };

    // Biggest-first coaching: a penny before the quarters is gently refused
    add('P');
    expect(strip()).toContain('Biggest coins first');
    expect(h.host.querySelectorAll('.placed-coin')).toHaveLength(0);
    // Under-pay: gentle, no running total revealed
    add('Q');
    pay();
    expect(strip()).toContain('Not enough yet');
    expect(strip()).not.toMatch(/\d+¢/);
    vi.advanceTimersByTime(500);
    h.host.querySelector<HTMLButtonElement>('[data-action="clear-coins"]')!.click();

    for (const ch of CART.arena2.coinChallenges) {
      expect(h.host.querySelector('.touch-keypad')).toBeNull();
      let remaining = ch.targetCents;
      for (const id of ['Q', 'D', 'N', 'P']) {
        while (remaining >= values[id]) {
          add(id);
          remaining -= values[id];
        }
      }
      pay();
      expect(h.host.querySelector('.coin-layout')!.classList.contains('is-solved')).toBe(true);
      expect(strip()).toBe(`Yes! You paid ${ch.targetCents}¢.`);
      vi.advanceTimersByTime(900);
    }
    expect(h.getState().dailyBoards.arena2.coinsDone).toBe(true);
    expect(h.host.textContent).toContain('Time & Coin Market Mastered');
    m.destroy?.();
  });

  it('over-pay asks for a coin back, and isBiggestFirst guards the tray order', () => {
    expect(isBiggestFirst(['Q', 'Q', 'D', 'N', 'P'])).toBe(true);
    expect(isBiggestFirst(['Q', 'P', 'D'])).toBe(false);
    expect(isBiggestFirst([])).toBe(true);
    const h = harness(coinBoards());
    const m = mountArena2ClockMarket(h.host, h.ctx);
    for (let i = 0; i < 3; i++) h.host.querySelector<HTMLButtonElement>('[data-add-coin="Q"]')!.click();
    h.host.querySelector<HTMLButtonElement>('[data-action="pay-coins"]')!.click();
    expect(tidy(h.host.querySelector('.pip-strip-text'))).toBe('That is too much. Tap a coin in your tray to take it back.');
    expect(h.host.querySelector('.coin-layout')!.classList.contains('is-solved')).toBe(false);
    m.destroy?.();
  });

  it('usCoinSvg is self-contained (own defs, unique ids) for every coin', () => {
    for (const c of COIN_DEFS) {
      const svg = usCoinSvg(c.id, c.size, `t-${c.id}`);
      expect(svg).toContain(`id="vc-t-${c.id}-f"`);
      expect(svg).toContain(`url(#vc-t-${c.id}-f)`);
      expect(svg).toContain(`>${c.value}¢<`);
      expect(svg).toContain(`width="${c.size}"`);
    }
  });
});

describe('Playtest V5 — progress bar → centered premise → balanced question', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    sfx.setMuted(true);
    localStorage.clear();
  });
  afterEach(() => {
    vi.useRealTimers();
    sfx.setMuted(false);
    document.body.innerHTML = '';
  });

  const isBefore = (a: Element, b: Element) => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

  /** Solves Arena 2 read + set + AM/PM so the Time Story (or AM/PM) card is live. */
  function reachClockPhase(h: ReturnType<typeof harness>, phase: 'ampm' | 'story') {
    const type = (val: string) => {
      for (const ch of val.replace(':', '')) h.host.querySelector<HTMLButtonElement>(`.touch-keypad [data-key="${ch}"]`)!.click();
      h.host.querySelector<HTMLButtonElement>('.touch-keypad [data-key="submit"]')!.click();
      vi.advanceTimersByTime(800);
    };
    const fmt = (hr: number, mn: number) => `${((hr - 1 + 12) % 12) + 1}:${String(mn).padStart(2, '0')}`;
    for (const c of CART.arena2.readClocks) type(fmt(c.hour, c.minute));
    const readout = () => h.host.querySelector('.clock-digital-readout strong')!.textContent!.split(':').map(Number);
    for (const c of CART.arena2.setClocks) {
      // Step minutes first (they can roll the hour), then the hour, reading the live readout each tap
      for (let g = 0; g < 12 && readout()[1] !== c.targetMinute; g++) {
        h.host.querySelector<HTMLButtonElement>('[data-clock-delta="m:5"]')!.click();
      }
      for (let g = 0; g < 12 && readout()[0] % 12 !== c.targetHour % 12; g++) {
        h.host.querySelector<HTMLButtonElement>('[data-clock-delta="h:1"]')!.click();
      }
      h.host.querySelector<HTMLButtonElement>('[data-action="check-set-clock"]')!.click();
      vi.advanceTimersByTime(800);
    }
    if (phase === 'ampm') return;
    for (const st of CART.arena2.amPmStories) {
      h.host.querySelector<HTMLButtonElement>(`[data-lever="${st.answer}"]`)!.click();
      h.host.querySelector<HTMLButtonElement>('[data-action="check-ampm"]')!.click();
      vi.advanceTimersByTime(800);
    }
  }

  it('Time Story: progress bar sits above the premise, the premise pills its numbers, the question is right-sized', () => {
    const h = harness(createDefaultState());
    const m = mountArena2ClockMarket(h.host, h.ctx);
    reachClockPhase(h, 'story');
    expect(h.host.querySelector('[data-pk="s1-story"]')).not.toBeNull();
    const track = h.host.querySelector('.deck-track')!;
    const lead = h.host.querySelector('.story-hero .story-lead')!;
    const question = h.host.querySelector('.story-hero .arena-hero-prompt.story-question')!;
    expect(isBefore(track, lead)).toBe(true);
    expect(isBefore(lead, question)).toBe(true);
    // The premise is no longer squeezed into the head above the progress bar
    expect(h.host.querySelector('.studio-head p')).toBeNull();
    const puzzle = CART.arena2.timeStories[0];
    const nums = [...lead.querySelectorAll('.story-num')].map((s) => s.textContent);
    expect(nums.length).toBeGreaterThanOrEqual(2);
    expect(nums.some((n) => /^\d{1,2}:\d{2}$/.test(n!))).toBe(true);
    expect(nums.some((n) => /^\d+ minutes?$/.test(n!))).toBe(true);
    expect(question.textContent).toContain('?');
    expect(question.querySelector('[data-role="live-answer"]')).not.toBeNull();
    expect(puzzle.story).toContain(lead.textContent!.split(' ')[0]);
    m.destroy?.();
  });

  it('AM/PM: progress bar, then the story premise, then the "AM or PM?" question', () => {
    const h = harness(createDefaultState());
    const m = mountArena2ClockMarket(h.host, h.ctx);
    reachClockPhase(h, 'ampm');
    expect(h.host.querySelector('[data-pk="s1-ampm"]')).not.toBeNull();
    const track = h.host.querySelector('.deck-track')!;
    const lead = h.host.querySelector('.ampm-hero .story-lead')!;
    const question = h.host.querySelector('.ampm-hero .arena-hero-prompt')!;
    expect(isBefore(track, lead)).toBe(true);
    expect(isBefore(lead, question)).toBe(true);
    expect(tidy(question)).toMatch(/AM or PM\?$/);
    m.destroy?.();
  });

  it('Coin Checkout: stage label → MARKET progress → price premise → cue', () => {
    const h = harness(withBoards({ arena2: { clockDone: true, coinsDone: false } }));
    const m = mountArena2ClockMarket(h.host, h.ctx);
    const head = h.host.querySelector('.studio-head')!;
    const track = h.host.querySelector('.deck-track')!;
    const lead = h.host.querySelector('.coin-lead')!;
    const cue = h.host.querySelector('.coin-cue')!;
    expect(tidy(track)).toMatch(/^Market 0\/4$/);
    expect(isBefore(head, track) && isBefore(track, lead) && isBefore(lead, cue)).toBe(true);
    m.destroy?.();
  });

  it('Arena 3 Story Problem: centered premise sits directly above the question', () => {
    const h = harness(withBoards({ arena3: { flashcardsDone: true, expandedDone: true, numberLineDone: false } }));
    const m = mountArena3NumberQuarry(h.host, h.ctx);
    const lead = h.host.querySelector('.story-hero .story-lead')!;
    const question = h.host.querySelector('.story-hero .arena-hero-prompt.story-question')!;
    expect(lead.nextElementSibling).toBe(question);
    expect([...lead.querySelectorAll('.story-num')].length).toBeGreaterThanOrEqual(2);
    expect(tidy(question)).toBe('How many lanterns glow in all?');
    m.destroy?.();
  });

  it('highlightStoryNumbers pills times and minutes (with their unit)', () => {
    expect(highlightStoryNumbers('Snowball sledding starts at 4:15 and lasts 30 minutes.')).toBe(
      'Snowball sledding starts at <strong class="story-num">4:15</strong> and lasts <strong class="story-num">30 minutes</strong>.',
    );
    expect(highlightStoryNumbers('Violet hung 37 lanterns')).toBe('Violet hung <strong class="story-num">37</strong> lanterns');
    expect(highlightStoryNumbers('')).toBe('');
  });
});

describe('Playtest V5 — Add Tens & Ones: strictly ONE active [ ? ] at every step', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    sfx.setMuted(true);
    localStorage.clear();
  });
  afterEach(() => {
    vi.useRealTimers();
    sfx.setMuted(false);
    document.body.innerHTML = '';
  });

  const STEPS: ExpandedSubStep[] = [
    'split-a-tens',
    'split-a-ones',
    'shatter-a',
    'split-b-tens',
    'split-b-ones',
    'shatter-b',
    'sum-tens',
    'sum-ones',
    'bundle',
    'final-sum',
  ];

  it('expandedActiveLine: one box per typing step, and every line is TRUE once its box holds the answer', () => {
    for (let a = 10; a <= 99; a++) {
      for (let b = 10; b <= 99; b++) {
        const aT = Math.floor(a / 10) * 10;
        const bT = Math.floor(b / 10) * 10;
        const answers: Partial<Record<ExpandedSubStep, number>> = {
          'split-a-tens': aT,
          'split-a-ones': a % 10,
          'split-b-tens': bT,
          'split-b-ones': b % 10,
          'sum-tens': aT + bT,
          'sum-ones': (a % 10) + (b % 10),
          'final-sum': a + b,
        };
        for (const bundled of [false, true]) {
          if (bundled && (a % 10) + (b % 10) < 10) continue;
          for (const step of STEPS) {
            const line = expandedActiveLine(a, b, step, bundled && step === 'final-sum');
            if (line.mode !== 'type') {
              expect(line.math).not.toContain('{box}');
              continue;
            }
            expect(line.math.split('{box}').length - 1, `${a}+${b} ${step}`).toBe(1);
            // Split steps fill tens first (the `{later}` blank is never a 2nd `?`), then the ones
            let filled = line.math.replace('{box}', String(answers[step]));
            if (step.endsWith('-tens') && step.startsWith('split')) filled = filled.replace('{later}', String(step.includes('-a-') ? a % 10 : b % 10));
            expect(filled).not.toMatch(/[{}?]/);
            const [lhs, rhs] = filled.split('=');
            expect(sumOf(lhs), `${a}+${b} ${step}: ${filled}`).toBe(sumOf(rhs));
          }
        }
      }
    }
    expect(expandedActiveLine(48, 35, 'sum-tens', false).math).toBe('40 + 30 = {box}');
    expect(expandedActiveLine(48, 35, 'sum-ones', false).math).toBe('8 + 5 = {box}');
    expect(expandedActiveLine(48, 35, 'final-sum', true).math).toBe('80 + 3 = {box}');
    expect(expandedActiveLine(52, 14, 'final-sum', false).math).toBe('60 + 6 = {box}');
  });

  it('walks every cartridge problem: <= 1 answer box, calm goal pill, kicker + huge active equation, zero false math', () => {
    const h = harness(withBoards({ arena3: { flashcardsDone: true, expandedDone: false, numberLineDone: false } }));
    const m = mountArena3NumberQuarry(h.host, h.ctx);
    const step = () => h.host.querySelector<HTMLElement>('[data-exp-step]')?.dataset.expStep as ExpandedSubStep | undefined;
    const nums = () => {
      const el = h.host.querySelector<HTMLElement>('[data-exp-a]')!;
      return { a: Number(el.dataset.expA), b: Number(el.dataset.expB) };
    };
    const type = (digits: string) => {
      for (const ch of digits) h.host.querySelector<HTMLButtonElement>(`.touch-keypad [data-key="${ch}"]`)!.click();
      h.host.querySelector<HTMLButtonElement>('.touch-keypad [data-key="submit"]')!.click();
    };
    const seen: Record<string, number> = {};
    let solvedProblems = 0;

    for (let guard = 0; guard < 80 && step(); guard++) {
      const s = step()!;
      const { a, b } = nums();
      const card = h.host.querySelector('.exp-card')!;
      // ONE answer box at most, never inside the goal pill; no stray `?` anywhere outside the box / feedback bar
      const boxes = card.querySelectorAll('.math-hero-answer');
      expect(boxes.length, `${a}+${b} ${s}`).toBeLessThanOrEqual(1);
      expect(card.querySelectorAll('[data-role="live-answer"]').length).toBeLessThanOrEqual(1);
      const clone = card.cloneNode(true) as Element;
      clone.querySelectorAll('.feedback-banner, .touch-keypad').forEach((el) => el.remove());
      const qMarks = (clone.textContent!.match(/\?/g) ?? []).length;
      expect(qMarks, `${a}+${b} ${s}: ${tidy(clone)}`).toBeLessThanOrEqual(1);
      seen[s] = Math.max(seen[s] ?? 0, boxes.length);
      // Goal pill: calm, centered, never an answer box
      expect(tidy(h.host.querySelector('.exp-goal-pill'))).toBe(`Solve: ${a} + ${b}`);
      // Truth across everything that shows math
      const math = [...card.querySelectorAll('.exp-goal-pill, .math-hero-equation, .split-equation-tag, .tally-math, .feedback-banner')]
        .map(tidy)
        .join(' | ');
      expect(falseEquations(math), math).toEqual([]);

      const aT = Math.floor(a / 10) * 10;
      const bT = Math.floor(b / 10) * 10;
      const kicker = tidy(h.host.querySelector('.exp-kicker'));
      const active = tidy(h.host.querySelector('.exp-active-slot'));
      if (s === 'sum-tens') {
        expect(kicker).toBe('Step 1 · Add the Tens');
        expect(active).toBe(`${aT} + ${bT} = ?`);
      } else if (s === 'sum-ones') {
        expect(kicker).toBe('Step 2 · Add the Ones');
        expect(active).toBe(`${a % 10} + ${b % 10} = ?`);
      } else if (s === 'final-sum') {
        expect(kicker).toBe('Step 3 · Put Tens & Ones Together');
        const ones = (a % 10) + (b % 10);
        const [ft, fo] = ones >= 10 ? [aT + bT + 10, ones - 10] : [aT + bT, ones];
        expect(active).toBe(`${ft} + ${fo} = ?`);
      }
      if (['split-a-tens', 'split-a-ones', 'split-b-tens', 'split-b-ones', 'sum-tens', 'sum-ones', 'final-sum'].includes(s)) {
        expect(boxes).toHaveLength(1);
        expect(boxes[0].closest('.exp-active-eq')).not.toBeNull();
        expect(boxes[0].classList.contains('is-waiting')).toBe(false);
      } else {
        expect(boxes).toHaveLength(0);
      }

      const answers: Record<string, number> = {
        'split-a-tens': aT,
        'split-a-ones': a % 10,
        'split-b-tens': bT,
        'split-b-ones': b % 10,
        'sum-tens': aT + bT,
        'sum-ones': (a % 10) + (b % 10),
        'final-sum': a + b,
      };
      if (s === 'shatter-a' || s === 'shatter-b') {
        h.host.querySelector<HTMLButtonElement>(`[data-action="${s}"]`)!.click();
      } else if (s === 'bundle') {
        expect(h.host.querySelector('.exp-hero [data-action="bundle-ten"]')).not.toBeNull();
        h.host.querySelector<HTMLButtonElement>('[data-action="bundle-ten"]')!.click();
      } else {
        type(String(answers[s]));
        if (s === 'final-sum') {
          // Solved: the goal pill flips green to the TRUE finished equation; the active line stays true
          const pill = h.host.querySelector('.exp-goal-pill')!;
          expect(tidy(pill)).toBe(`${a} + ${b} = ${a + b}`);
          expect(pill.classList.contains('is-done')).toBe(true);
          expect(falseEquations(tidy(h.host.querySelector('.exp-active-eq')))).toEqual([]);
          solvedProblems++;
          vi.advanceTimersByTime(900);
          continue;
        }
      }
      vi.advanceTimersByTime(450);
    }
    expect(solvedProblems).toBe(CART.arena3.expandedProblems.length);
    expect(h.getState().dailyBoards.arena3.expandedDone).toBe(true);
    // Every typing step showed exactly one box; tap steps showed none
    for (const s of ['split-a-tens', 'split-a-ones', 'split-b-tens', 'split-b-ones', 'sum-tens', 'sum-ones', 'final-sum']) {
      expect(seen[s], s).toBe(1);
    }
    expect(seen['shatter-a']).toBe(0);
    m.destroy?.();
  });
});

describe('Playtest V5 — crisp keypad numerals & CSS contract', () => {
  const CSS: string = fs
    .readFileSync('src/styles/main.css', 'utf8')
    .replace(/\r\n/g, '\n')
    .replace(/\/\*[\s\S]*?\*\//g, '');
  /** The base (first, non-media) rule for `selector` — later media overrides only compact it. */
  const body = (selector: string): string => {
    const idx = CSS.indexOf(`\n${selector} {`);
    expect(idx, selector).toBeGreaterThan(-1);
    return CSS.slice(idx, CSS.indexOf('}', idx));
  };

  it('digit keys 0–9 carry .kp-digit and render in the geometric sans with tabular nums at weight 700', () => {
    const pad = createTouchKeypad({ externalDisplay: true, onSubmit: () => {} });
    const digits = [...pad.element.querySelectorAll<HTMLButtonElement>('.kp-btn.kp-digit')].map((b) => b.dataset.key);
    expect(digits.sort()).toEqual(['0', '1', '2', '3', '4', '5', '6', '7', '8', '9']);
    expect(pad.element.querySelectorAll('.kp-action.kp-digit')).toHaveLength(0);
    pad.destroy();
    const rule = body('.touch-keypad .kp-btn.kp-digit');
    expect(rule).toMatch(/font-family:\s*var\(--font-sans\)/);
    expect(rule).toMatch(/font-variant-numeric:\s*tabular-nums/);
    expect(rule).toMatch(/font-weight:\s*700/);
  });

  it('story lead 20–24px, sentence questions 28–34px, equations keep the >= 36px hero token', () => {
    expect(CSS).toMatch(/--story-lead-size:\s*clamp\(1\.25rem,[^;]+1\.5rem\);/);
    expect(CSS).toMatch(/--story-question-size:\s*clamp\(1\.75rem,[^;]+2\.125rem\);/);
    expect(body('.overlay-backdrop.is-focus .focus-studio .story-hero .story-lead')).toMatch(/font-size:\s*var\(--story-lead-size\)/);
    expect(body('.overlay-backdrop.is-focus .focus-studio .story-hero .story-lead')).toMatch(/color:\s*#f4f2ff/);
    expect(body('.overlay-backdrop.is-focus .focus-studio .arena-hero-prompt.story-question')).toMatch(
      /font-size:\s*var\(--story-question-size\)/,
    );
    expect(body('.overlay-backdrop.is-focus .focus-studio .exp-active-eq')).toMatch(/font-size:\s*var\(--hero-prompt-size\)/);
    expect(CSS).toMatch(/--hero-prompt-size:\s*clamp\(2\.25rem,/);
  });

  it('coin wells are identical fixed-size flex centers; the active Tens & Ones slot has a fixed height', () => {
    const well = body('.coin-well');
    expect(well).toMatch(/display:\s*flex/);
    expect(well).toMatch(/align-items:\s*center/);
    expect(well).toMatch(/justify-content:\s*center/);
    expect(well).toMatch(/height:\s*var\(--coin-well\)/);
    expect(body('.overlay-backdrop.is-focus .focus-studio .exp-active-slot')).toMatch(/height:\s*66px/);
  });
});
