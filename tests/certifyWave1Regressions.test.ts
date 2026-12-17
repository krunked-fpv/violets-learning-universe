// @ts-expect-error @types/node is not installed; Vitest executes tests under Node
import fs from 'node:fs';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { sfx } from '../src/audio/sfx';
import { voiceEngine } from '../src/audio/voiceEngine';
import { mountArena0Launchpad } from '../src/arenas/Arena0Launchpad';
import { mountArena1AnvilForge } from '../src/arenas/Arena1AnvilForge';
import { mountArena2ClockMarket } from '../src/arenas/Arena2ClockMarket';
import { mountArena3NumberQuarry } from '../src/arenas/Arena3NumberQuarry';
import { amPmClueWords, beaconHints, expandedHints, friendlyTenTarget, numberLineHints } from '../src/arenas/pipHints';
import type { ArenaHostContext } from '../src/arenas/types';
import { createDefaultState, tryAwardArenaStar, type UniverseState } from '../src/state/storage';
import { TopHudController } from '../src/ui/TopHud';
import { createTouchKeypad } from '../src/ui/TouchKeypad';
import { CARTRIDGE_2026_12_14 as CART } from '../src/weeks/2026-12-14';

vi.mock('three', async (importOriginal) => {
  const actual = await importOriginal<typeof import('three')>();
  class StubWebGLRenderer {
    public domElement = document.createElement('canvas');
    public shadowMap = { enabled: false, type: 0, needsUpdate: false };
    public outputColorSpace = '';
    public toneMapping = 0;
    public toneMappingExposure = 1;
    private pixelRatio = 1;
    public setPixelRatio(v: number): void {
      this.pixelRatio = v;
    }
    public getPixelRatio(): number {
      return this.pixelRatio;
    }
    public setSize(): void {}
    public render(): void {}
    public dispose(): void {}
    public getContext(): { getExtension: () => null; getParameter: () => string } {
      return { getExtension: () => null, getParameter: () => 'Stub GL' };
    }
  }
  return { ...actual, WebGLRenderer: StubWebGLRenderer };
});

import { VoxelEngine } from '../src/world/voxelEngine';

const REQUIRED = CART.spellingWords.map((w) => w.word);
const CSS: string = fs
  .readFileSync('src/styles/main.css', 'utf8')
  .replace(/\r\n/g, '\n');

function arenaHarness(initial: UniverseState) {
  let state = initial;
  const host = document.createElement('div');
  document.body.appendChild(host);
  const ctx: ArenaHostContext = {
    cartridge: CART,
    getState: () => state,
    updateState: (updater) => {
      state = updater(state);
    },
    awardGems: (amount) => {
      state = { ...state, gems: state.gems + amount };
    },
    awardBlocks: (amount) => {
      state = { ...state, blockInventory: state.blockInventory + amount };
    },
    toggleSfx: () => {},
    completeArena: (idx) => {
      const res = tryAwardArenaStar(state, idx, REQUIRED);
      state = res.state;
      return { eligible: res.eligible, newlyAwarded: res.newlyAwarded, missingStages: res.missingStages };
    },
    completeReadyCheck: () => {},
    updateMosaic: () => {},
    closeArena: vi.fn(),
    openArena: () => {},
    toast: () => {},
  };
  return { host, ctx, getState: () => state };
}

function withBoards(patch: Partial<UniverseState['dailyBoards']>): UniverseState {
  const base = createDefaultState();
  return { ...base, dailyBoards: { ...base.dailyBoards, ...patch } };
}

describe('Certify Wave 1 Regressions — BUG-1, BUG-2, BUG-3, BUG-5 (Arenas 2 & 3 + TouchKeypad)', () => {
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

  it('BUG-1: Arena 3 Story nl1/nl2/nl3 Ask Pip Clue 3/3 quotes the exact friendly-ten landing (never off by 10)', () => {
    expect(friendlyTenTarget({ direction: 'add' }, 37)).toBe(40);
    expect(friendlyTenTarget({ direction: 'sub' }, 64)).toBe(60);
    expect(friendlyTenTarget({ direction: 'sub' }, 42)).toBe(40);
    expect(friendlyTenTarget({ direction: 'add' }, 120)).toBe(120);
    expect(friendlyTenTarget({ direction: 'sub' }, 0)).toBe(0);
    expect(numberLineHints(CART.arena3.storyProblems[0], 40, 40).rescue).toContain('friendly ten, 40.');
    expect(numberLineHints(CART.arena3.storyProblems[0], 120, 'edge').rescue).toContain('Reset');

    const h = arenaHarness(
      withBoards({ arena3: { flashcardsDone: true, expandedDone: true, numberLineDone: false } }),
    );
    const mounted = mountArena3NumberQuarry(h.host, h.ctx);

    const pick = (role: string, value: string) => {
      // Tap-to-place bar model: tap the story chip, then tap its spot on the bar
      [...h.host.querySelectorAll<HTMLButtonElement>('[data-ppw-chip]')].find((b) => b.textContent!.trim() === value)!.click();
      h.host.querySelector<HTMLButtonElement>(`[data-ppw-slot="${role}"]`)!.click();
    };

    const expectedLandings = [40, 60, 40];
    for (let i = 0; i < CART.arena3.storyProblems.length; i++) {
      const st = CART.arena3.storyProblems[i];
      if (st.missingRole === 'whole') {
        pick('whole', '?');
        pick('p1', String(st.part1));
        pick('p2', String(st.part2));
      } else {
        pick('whole', String(st.whole));
        pick('p1', String(st.part1));
        pick('p2', '?');
      }
      h.host.querySelector<HTMLButtonElement>('[data-action="check-ppw"]')!.click();
      vi.advanceTimersByTime(800); // the single Check opens the number line after a calm beat

      // Clue 1 -> Clue 2 -> Clue 3
      const askPip = () => h.host.querySelector<HTMLButtonElement>('[data-action="ask-pip"]')!.click();
      askPip();
      expect(h.host.querySelector('.pip-strip-text')!.textContent).toContain('Clue 1/3');
      askPip();
      expect(h.host.querySelector('.pip-strip-text')!.textContent).toContain('Clue 2/3');
      expect(h.host.querySelector('.pip-strip-text')!.textContent).toContain('Next ten');
      askPip();

      const clue3 = h.host.querySelector('.pip-strip-text')!.textContent!;
      const landed = expectedLandings[i];
      expect(clue3, `${st.id} Clue 3 text`).toContain('Clue 3/3');
      expect(clue3, `${st.id} Clue 3 matches exact landing ${landed}`).toContain(`friendly ten, ${landed}.`);

      // Verify SVG number line actually sits at the exact same landing value
      const svgLabels = [...h.host.querySelectorAll('.number-line-svg text')]
        .map((t) => t.textContent?.trim() ?? '')
        .filter((t) => /^\d+$/.test(t));
      expect(svgLabels[svgLabels.length - 1], `${st.id} SVG tick`).toBe(String(landed));

      // Another manual hop + re-clicking Ask Pip still truthfully describes the rescue hop Pip made
      const hopDelta = st.direction === 'add' ? '10' : '-10';
      h.host.querySelector<HTMLButtonElement>(`[data-hop="${hopDelta}"]`)!.click();
      askPip();
      expect(h.host.querySelector('.pip-strip-text')!.textContent).toContain(`friendly ten, ${landed}.`);

      // Complete the story problem cleanly
      for (const ch of String(st.targetAnswer)) {
        h.host.querySelector<HTMLButtonElement>(`.touch-keypad [data-key="${ch}"]`)!.click();
      }
      h.host.querySelector<HTMLButtonElement>('.touch-keypad [data-key="submit"]')!.click();
      vi.advanceTimersByTime(900);
    }

    expect(h.getState().dailyBoards.arena3.numberLineDone).toBe(true);
    mounted.destroy?.();
  });

  it('BUG-2 & BUG-5: Arena 3 Expanded Form blocks invisible keypad digit leaks, avoids empty-Check mismatch, and aligns Trade 10 ones hints', () => {
    // BUG-5: bundle hints name the real on-screen "Trade 10 ones" button (never "Bundle button")
    for (const prob of CART.arena3.expandedProblems) {
      const h = expandedHints(prob, 'bundle', false);
      expect(`${h.strategy} ${h.scaffold} ${h.rescue}`).not.toMatch(/\bBundle\b/i);
      expect(h.scaffold).toContain('Trade 10 ones');
      expect(h.rescue).toContain('Trade 10 ones');
    }

    const h = arenaHarness(
      withBoards({ arena3: { flashcardsDone: true, expandedDone: false, numberLineDone: false } }),
    );
    const mounted = mountArena3NumberQuarry(h.host, h.ctx);
    const pad = () => h.host.querySelector<HTMLElement>('.touch-keypad')!;
    const kpFeedback = () => h.host.querySelector<HTMLElement>('.keypad-feedback')!.textContent!.trim();
    const pipMsg = () => h.host.querySelector<HTMLElement>('.pip-strip-text')!.textContent!.trim();

    // ex1 (48 + 35) starts at shatter-a (tap-only step)
    expect(h.host.querySelector<HTMLElement>('[data-exp-step]')!.dataset.expStep).toBe('shatter-a');
    expect(pad().classList.contains('is-standby')).toBe(true);

    // Mashing digits, physical keys, and Check during shatter-a must NOT buffer digits or say "Type the answer"
    h.host.querySelector<HTMLButtonElement>('.touch-keypad [data-key="7"]')!.click();
    window.dispatchEvent(new KeyboardEvent('keydown', { key: '9', bubbles: true }));
    h.host.querySelector<HTMLButtonElement>('.touch-keypad [data-key="submit"]')!.click();
    expect(kpFeedback()).toBe('');
    expect(pipMsg()).toBe('Tap the glowing block first.');

    // Shatter 48 -> shatter-b (still tap-only)
    h.host.querySelector<HTMLButtonElement>('[data-action="shatter-a"]')!.click();
    vi.advanceTimersByTime(400);
    expect(h.host.querySelector<HTMLElement>('[data-exp-step]')!.dataset.expStep).toBe('shatter-b');
    expect(pad().classList.contains('is-standby')).toBe(true);

    // Mash 7 + Check during shatter-b
    h.host.querySelector<HTMLButtonElement>('.touch-keypad [data-key="7"]')!.click();
    h.host.querySelector<HTMLButtonElement>('.touch-keypad [data-key="submit"]')!.click();
    expect(kpFeedback()).toBe('');
    expect(pipMsg()).toBe('Tap the glowing block first.');

    // Shatter 35 -> sum-tens (40 + 30 = ?): zero leaked digits!
    h.host.querySelector<HTMLButtonElement>('[data-action="shatter-b"]')!.click();
    vi.advanceTimersByTime(400);
    expect(h.host.querySelector<HTMLElement>('[data-exp-step]')!.dataset.expStep).toBe('sum-tens');
    expect(pad().classList.contains('is-standby')).toBe(false);
    expect(h.host.querySelector('.exp-active-eq [data-role="live-answer"]')!.textContent).toBe('?');

    // Type 70 -> exact 70 (never 77 or 770!)
    h.host.querySelector<HTMLButtonElement>('.touch-keypad [data-key="7"]')!.click();
    h.host.querySelector<HTMLButtonElement>('.touch-keypad [data-key="0"]')!.click();
    expect(h.host.querySelector('.exp-active-eq [data-role="live-answer"]')!.textContent).toBe('70');
    h.host.querySelector<HTMLButtonElement>('.touch-keypad [data-key="submit"]')!.click();
    vi.advanceTimersByTime(400);

    // Sum ones: 8 + 5 = 13 -> enters bundle (tap-only)
    h.host.querySelector<HTMLButtonElement>('.touch-keypad [data-key="1"]')!.click();
    h.host.querySelector<HTMLButtonElement>('.touch-keypad [data-key="3"]')!.click();
    h.host.querySelector<HTMLButtonElement>('.touch-keypad [data-key="submit"]')!.click();
    vi.advanceTimersByTime(400);
    expect(h.host.querySelector<HTMLElement>('[data-exp-step]')!.dataset.expStep).toBe('bundle');
    expect(pad().classList.contains('is-standby')).toBe(true);

    // Mash 8 + Check during bundle -> must guide to "Trade 10 ones" and never buffer 8 or say "Type the answer"
    h.host.querySelector<HTMLButtonElement>('.touch-keypad [data-key="8"]')!.click();
    h.host.querySelector<HTMLButtonElement>('.touch-keypad [data-key="submit"]')!.click();
    expect(kpFeedback()).toBe('');
    expect(pipMsg()).toBe('Tap the gold Trade 10 ones button first.');

    // Tap Trade 10 ones -> final-sum: zero leaked 8, hero starts cleanly at '?'
    h.host.querySelector<HTMLButtonElement>('[data-action="bundle-ten"]')!.click();
    vi.advanceTimersByTime(400);
    expect(h.host.querySelector<HTMLElement>('[data-exp-step]')!.dataset.expStep).toBe('final-sum');
    expect(pad().classList.contains('is-standby')).toBe(false);
    expect(h.host.querySelector('.math-hero-equation [data-role="live-answer"]')!.textContent).toBe('?');

    h.host.querySelector<HTMLButtonElement>('.touch-keypad [data-key="8"]')!.click();
    h.host.querySelector<HTMLButtonElement>('.touch-keypad [data-key="3"]')!.click();
    expect(h.host.querySelector('.math-hero-equation [data-role="live-answer"]')!.textContent).toBe('83');
    h.host.querySelector<HTMLButtonElement>('.touch-keypad [data-key="submit"]')!.click();
    expect(h.host.querySelector('.shatter-workspace')!.classList.contains('is-solved')).toBe(true);
    mounted.destroy?.();
  });

  it('BUG-3: Shared TouchKeypad clears "Type the answer" warning on digit, back, clear, setValue, and coin tap', () => {
    const onSubmit = vi.fn();
    const pad = createTouchKeypad({ externalDisplay: true, onSubmit });
    document.body.appendChild(pad.element);
    const fb = () => pad.element.querySelector<HTMLElement>('.keypad-feedback')!.textContent!.trim();
    const tap = (k: string) => pad.element.querySelector<HTMLButtonElement>(`[data-key="${k}"]`)!.click();

    tap('submit');
    expect(fb()).toBe('Type the answer');
    tap('4');
    expect(fb()).toBe('');

    tap('clear');
    tap('submit');
    expect(fb()).toBe('Type the answer');
    tap('back');
    expect(fb()).toBe('');

    tap('submit');
    expect(fb()).toBe('Type the answer');
    tap('clear');
    expect(fb()).toBe('');

    tap('submit');
    expect(fb()).toBe('Type the answer');
    pad.setValue('9:');
    expect(fb()).toBe('');
    pad.destroy();

    // Live Arena 2 Read Clock + Coin Checkout
    const hClock = arenaHarness(createDefaultState());
    const mClock = mountArena2ClockMarket(hClock.host, hClock.ctx);
    hClock.host.querySelector<HTMLButtonElement>('.touch-keypad [data-key="submit"]')!.click();
    expect(hClock.host.querySelector('.keypad-feedback')!.textContent).toBe('Type the answer');
    hClock.host.querySelector<HTMLButtonElement>('.touch-keypad [data-key="4"]')!.click();
    expect(hClock.host.querySelector('.keypad-feedback')!.textContent).toBe('');
    mClock.destroy?.();

    // Coin Checkout is keypad-free (Playtest V5): an empty ✓ Pay gets a gentle nudge that one coin tap clears
    const hCoin = arenaHarness(withBoards({ arena2: { clockDone: true, coinsDone: false } }));
    const mCoin = mountArena2ClockMarket(hCoin.host, hCoin.ctx);
    const coinStrip = () => hCoin.host.querySelector('.pip-strip-text')!.textContent!.replace(/\s+/g, ' ').trim();
    expect(hCoin.host.querySelector('.touch-keypad')).toBeNull();
    hCoin.host.querySelector<HTMLButtonElement>('[data-action="pay-coins"]')!.click();
    expect(coinStrip()).toContain('Tap a coin first');
    hCoin.host.querySelector<HTMLButtonElement>('[data-add-coin="Q"]')!.click();
    expect(coinStrip()).toBe('Count your coins, then tap ✓ Pay.');
    mCoin.destroy?.();
  });

  it('Audit Seal B1: Arena 3 manual number-line hops disable out-of-range moves and label clamped arcs with actual displacement', () => {
    const h = arenaHarness(
      withBoards({ arena3: { flashcardsDone: true, expandedDone: true, numberLineDone: false } }),
    );
    const mounted = mountArena3NumberQuarry(h.host, h.ctx);
    const pick = (role: string, value: string) => {
      // Tap-to-place bar model: tap the story chip, then tap its spot on the bar
      [...h.host.querySelectorAll<HTMLButtonElement>('[data-ppw-chip]')].find((b) => b.textContent!.trim() === value)!.click();
      h.host.querySelector<HTMLButtonElement>(`[data-ppw-slot="${role}"]`)!.click();
    };
    // Story 1 starts at 37 (add)
    pick('whole', '?');
    pick('p1', '37');
    pick('p2', '25');
    h.host.querySelector<HTMLButtonElement>('[data-action="check-ppw"]')!.click();
    vi.advanceTimersByTime(800); // the single Check opens the number line after a calm beat

    // Climb to 117 (37 + 8*10 = 117)
    for (let i = 0; i < 8; i++) {
      h.host.querySelector<HTMLButtonElement>('[data-hop="10"]')!.click();
    }
    const plus10 = h.host.querySelector<HTMLButtonElement>('[data-hop="10"]')!;
    expect(plus10.disabled).toBe(true);
    // Even if forced/programmatically clicked at 117, actual displacement is +3 (117 -> 120), NEVER +10
    plus10.disabled = false;
    plus10.click();
    const arcLabels = [...h.host.querySelectorAll('.number-line-svg text')].map((el) => el.textContent?.trim());
    expect(arcLabels).toContain('+3');
    expect(arcLabels[arcLabels.length - 1]).toBe('120');
    expect(h.host.querySelector<HTMLButtonElement>('[data-hop="1"]')!.disabled).toBe(true);
    expect(h.host.querySelector<HTMLButtonElement>('[data-hop="10"]')!.disabled).toBe(true);
    expect(h.host.querySelector<HTMLButtonElement>('.hop-btn.friendly')!.disabled).toBe(true);

    // Reset back to 37 and hop down to 4 (37 -> 27 -> 17 -> 7 -> 6 -> 5 -> 4)
    h.host.querySelector<HTMLButtonElement>('[data-action="reset-hops"]')!.click();
    for (let i = 0; i < 3; i++) h.host.querySelector<HTMLButtonElement>('[data-hop="-10"]')!.click();
    for (let i = 0; i < 3; i++) h.host.querySelector<HTMLButtonElement>('[data-hop="-1"]')!.click();
    const minus10 = h.host.querySelector<HTMLButtonElement>('[data-hop="-10"]')!;
    expect(minus10.disabled).toBe(true);
    // Even if forced/programmatically clicked at 4, actual displacement is -4 (4 -> 0), NEVER -10
    minus10.disabled = false;
    minus10.click();
    const downLabels = [...h.host.querySelectorAll('.number-line-svg text')].map((el) => el.textContent?.trim());
    expect(downLabels).toContain('-4');
    expect(downLabels[downLabels.length - 1]).toBe('0');
    expect(h.host.querySelector<HTMLButtonElement>('[data-hop="-1"]')!.disabled).toBe(true);
    mounted.destroy?.();
  });

  it('Audit Seal B2: Arena 3 Reset clears the Pip Clue 3/3 ladder so Pip never contradicts the reset number line', () => {
    const h = arenaHarness(
      withBoards({ arena3: { flashcardsDone: true, expandedDone: true, numberLineDone: false } }),
    );
    const mounted = mountArena3NumberQuarry(h.host, h.ctx);
    const pick = (role: string, value: string) => {
      // Tap-to-place bar model: tap the story chip, then tap its spot on the bar
      [...h.host.querySelectorAll<HTMLButtonElement>('[data-ppw-chip]')].find((b) => b.textContent!.trim() === value)!.click();
      h.host.querySelector<HTMLButtonElement>(`[data-ppw-slot="${role}"]`)!.click();
    };
    pick('whole', '?');
    pick('p1', '37');
    pick('p2', '25');
    h.host.querySelector<HTMLButtonElement>('[data-action="check-ppw"]')!.click();
    vi.advanceTimersByTime(800); // the single Check opens the number line after a calm beat

    const ask = () => h.host.querySelector<HTMLButtonElement>('[data-action="ask-pip"]')!.click();
    ask();
    ask();
    ask();
    expect(h.host.querySelector('.pip-strip')!.getAttribute('data-pip-level')).toBe('3');
    expect(h.host.querySelector('.pip-strip-text')!.textContent).toContain('friendly ten, 40.');

    // Reset clears hops, resets nlCurrent to 37, and resets Pip ladder back to 0
    h.host.querySelector<HTMLButtonElement>('[data-action="reset-hops"]')!.click();
    expect(h.host.querySelector('.pip-strip')!.getAttribute('data-pip-level')).toBe('0');
    expect(h.host.querySelector('.pip-strip-text')!.textContent).toContain('You are on 37.');
    expect(h.host.querySelector('.pip-strip-text')!.textContent).not.toContain('friendly ten, 40');

    // Asking Pip 3 times after reset genuinely performs the friendly-ten rescue hop again
    ask();
    expect(h.host.querySelector('.pip-strip-text')!.textContent).toContain('Clue 1/3');
    ask();
    expect(h.host.querySelector('.pip-strip-text')!.textContent).toContain('Clue 2/3');
    ask();
    expect(h.host.querySelector('.pip-strip-text')!.textContent).toContain('friendly ten, 40.');
    const svgNums = [...h.host.querySelectorAll('.number-line-svg text')]
      .map((t) => t.textContent?.trim() ?? '')
      .filter((t) => /^\d+$/.test(t));
    expect(svgNums[svgNums.length - 1]).toBe('40');
    mounted.destroy?.();
  });

  it('Audit Seal B3: Removing or clearing coins in Arena 2 clears prior numeric subtotal feedback', () => {
    const h = arenaHarness(withBoards({ arena2: { clockDone: true, coinsDone: false } }));
    const mounted = mountArena2ClockMarket(h.host, h.ctx);
    const strip = () => h.host.querySelector('.pip-strip-text')!.textContent!.replace(/\s+/g, ' ').trim();

    const pay = () => h.host.querySelector<HTMLButtonElement>('[data-action="pay-coins"]')!.click();

    // Add 3 quarters (75¢ > 68¢), ✓ Pay -> gentle "too much" (never a running cent total)
    for (let i = 0; i < 3; i++) h.host.querySelector<HTMLButtonElement>('[data-add-coin="Q"]')!.click();
    pay();
    expect(strip()).toContain('too much');
    expect(strip()).not.toMatch(/\d+¢/);
    vi.advanceTimersByTime(500);

    // Removing one coin must immediately clear the stale over-pay message
    h.host.querySelector<HTMLButtonElement>('[data-remove-coin="0"]')!.click();
    expect(strip()).not.toContain('too much');
    expect(strip()).toBe('Count your coins, then tap ✓ Pay.');

    // 50¢ is not enough yet, then Clear -> empty tray must NOT keep the stale "not enough" message
    pay();
    expect(strip()).toContain('Not enough yet');
    vi.advanceTimersByTime(500);

    h.host.querySelector<HTMLButtonElement>('[data-action="clear-coins"]')!.click();
    expect(h.host.querySelectorAll('.placed-coin')).toHaveLength(0);
    expect(strip()).not.toContain('Not enough');
    expect(strip()).toBe('Count your coins, then tap ✓ Pay.');
    mounted.destroy?.();
  });

  it('Audit Seal B4: TouchKeypad does not hijack Enter on focused non-keypad buttons while preserving keyboard digit+Enter entry', () => {
    const h = arenaHarness(
      withBoards({ arena3: { flashcardsDone: true, expandedDone: false, numberLineDone: false } }),
    );
    const mounted = mountArena3NumberQuarry(h.host, h.ctx);

    // During standby (shatter-a), focusing the shatter button and pressing Enter must NOT be prevented or nudge keypad
    const shatterBtn = h.host.querySelector<HTMLButtonElement>('[data-action="shatter-a"]')!;
    shatterBtn.focus();
    const ev1 = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
    shatterBtn.dispatchEvent(ev1);
    expect(ev1.defaultPrevented).toBe(false);
    expect(h.host.querySelector('.pip-strip-text')!.textContent!.trim()).not.toBe('Tap the glowing block first.');

    // Advance to bundle step (Trade 10 ones): focusing bundle-ten + Enter must NOT be prevented or nudge keypad
    shatterBtn.click();
    vi.advanceTimersByTime(400);
    h.host.querySelector<HTMLButtonElement>('[data-action="shatter-b"]')!.click();
    vi.advanceTimersByTime(400);
    for (const ch of '70') window.dispatchEvent(new KeyboardEvent('keydown', { key: ch, bubbles: true }));
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    vi.advanceTimersByTime(400);
    for (const ch of '13') window.dispatchEvent(new KeyboardEvent('keydown', { key: ch, bubbles: true }));
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    vi.advanceTimersByTime(400);

    const bundleBtn = h.host.querySelector<HTMLButtonElement>('[data-action="bundle-ten"]')!;
    bundleBtn.focus();
    const ev2 = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
    bundleBtn.dispatchEvent(ev2);
    expect(ev2.defaultPrevented).toBe(false);
    expect(h.host.querySelector('.pip-strip-text')!.textContent!.trim()).not.toBe('Tap the gold Trade 10 ones button first.');
    mounted.destroy?.();

    // Non-standby keypad: clicking an external button then typing digits blurs the external button so Enter submits cleanly
    const onSubmit = vi.fn();
    const extBtn = document.createElement('button');
    extBtn.textContent = 'External';
    document.body.appendChild(extBtn);
    const pad = createTouchKeypad({ externalDisplay: true, onSubmit });
    document.body.appendChild(pad.element);

    extBtn.focus();
    const evExt = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
    extBtn.dispatchEvent(evExt);
    expect(evExt.defaultPrevented).toBe(false);
    expect(onSubmit).not.toHaveBeenCalled();

    // Typing a digit moves intent back to keypad so Enter submits '68'
    window.dispatchEvent(new KeyboardEvent('keydown', { key: '6', bubbles: true, cancelable: true }));
    window.dispatchEvent(new KeyboardEvent('keydown', { key: '8', bubbles: true, cancelable: true }));
    const evSub = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
    window.dispatchEvent(evSub);
    expect(evSub.defaultPrevented).toBe(true);
    expect(onSubmit).toHaveBeenCalledWith('68');
    pad.destroy();
  });

  it('Audit Seal B5: Arena 0 provides the full 3-clue Ask Pip ladder (fresh and lit) with truthful rescue reset on untick', () => {
    const h0 = beaconHints({ ignited: false, allStepsChecked: false, igniteMode: 'mouse', rescuedStep: 1 });
    expect(h0.strategy.length).toBeGreaterThan(10);
    expect(h0.scaffold.length).toBeGreaterThan(10);
    expect(h0.rescue).toContain('step 1');

    const h = arenaHarness(createDefaultState());
    const mounted = mountArena0Launchpad(h.host, h.ctx);
    const ask = () => h.host.querySelector<HTMLButtonElement>('[data-action="ask-pip"]')!.click();
    const strip = () => h.host.querySelector('.pip-strip-text')!.textContent!.trim();

    expect(h.host.querySelector('[data-action="ask-pip"]')).not.toBeNull();
    ask();
    expect(strip()).toContain('Clue 1/3');
    ask();
    expect(strip()).toContain('Clue 2/3');
    expect(h.host.querySelector('[data-step="0"]')!.classList.contains('is-pip-target')).toBe(true);
    ask();
    expect(strip()).toContain('Clue 3/3');
    expect(strip()).toContain('step 1');
    expect(h.host.querySelectorAll('.check-step-btn.checked')).toHaveLength(1);
    vi.advanceTimersByTime(400);

    // Un-ticking step 0 resets the Pip ladder cleanly
    h.host.querySelector<HTMLButtonElement>('[data-step="0"]')!.click();
    expect(h.host.querySelectorAll('.check-step-btn.checked')).toHaveLength(0);
    expect(h.host.querySelector('.pip-strip')!.getAttribute('data-pip-level')).toBe('0');
    mounted.destroy?.();

    // Already-ignited Arena 0 also exposes working 3-clue Ask Pip guidance
    const hLit = arenaHarness({ ...createDefaultState(), readyCheckDone: true });
    const mLit = mountArena0Launchpad(hLit.host, hLit.ctx);
    for (let i = 1; i <= 3; i++) {
      hLit.host.querySelector<HTMLButtonElement>('[data-action="ask-pip"]')!.click();
      expect(hLit.host.querySelector('.pip-strip-text')!.textContent).toContain(`Clue ${i}/3`);
    }
    mLit.destroy?.();
  });

  it('Audit Seal B10: voiceEngine counts direct synthesis when localUrl is absent so fallback telemetry cannot be bypassed', async () => {
    const playSpy = vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue();
    const pauseSpy = vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => undefined);
    voiceEngine.setCartridgeManifest(CART.weekId, CART.voiceManifest);
    try {
      const before = voiceEngine.getDiagnostics();
      voiceEngine.speak('pause', { wordHint: 'pause' });
      await vi.advanceTimersByTimeAsync(0);
      const afterClip = voiceEngine.getDiagnostics();
      expect(afterClip.lastSource).toBe('clip');
      expect(afterClip.lastClipUrl).toBe(`./audio/${CART.weekId}/pause.mp3`);
      expect(afterClip.clipSpeakCount).toBe(before.clipSpeakCount + 1);
      expect(afterClip.synthesisSpeakCount).toBe(before.synthesisSpeakCount);
      expect(afterClip.clipFallbackCount).toBe(before.clipFallbackCount);

      // Missing manifest clip -> direct synthesis MUST increment both clipFallbackCount and synthesisSpeakCount
      voiceEngine.speak('unlisted_word_without_mp3', { wordHint: 'unlisted_word_without_mp3' });
      const afterMiss = voiceEngine.getDiagnostics();
      expect(afterMiss.lastSource).toBe('synthesis');
      expect(afterMiss.lastClipUrl).toBeNull();
      expect(afterMiss.clipSpeakCount).toBe(afterClip.clipSpeakCount);
      expect(afterMiss.synthesisSpeakCount).toBe(afterClip.synthesisSpeakCount + 1);
      expect(afterMiss.clipFallbackCount).toBe(afterClip.clipFallbackCount + 1);
    } finally {
      voiceEngine.stop();
      voiceEngine.setCartridgeManifest(CART.weekId, []);
      playSpy.mockRestore();
      pauseSpy.mockRestore();
    }
  });

  it('Playtest V4 P1-1: every Arena 2 AM/PM story (including ap1 "waking") highlights at least one time-of-day clue word', () => {
    for (const story of CART.arena2.amPmStories) {
      const clues = amPmClueWords(story);
      expect(clues.length, `${story.id} clue words`).toBeGreaterThan(0);
    }
    expect(amPmClueWords(CART.arena2.amPmStories[0])).toContain('waking');
  });

  it('Playtest V4 P1-2: Arena 0 Hint 3 shows ready-to-launch copy once all 3 steps are checked (never stale "Finish the rest")', () => {
    const hDone = beaconHints({ ignited: false, allStepsChecked: true, igniteMode: 'mouse', rescuedStep: 3 });
    expect(hDone.rescue).toContain('All 3 steps are ready');
    expect(hDone.rescue).not.toContain('Finish the rest');
    const hTouch = beaconHints({ ignited: false, allStepsChecked: true, igniteMode: 'touch', rescuedStep: 3 });
    expect(hTouch.rescue).toContain('Hold both glowing pads');

    const h = arenaHarness(createDefaultState());
    const mounted = mountArena0Launchpad(h.host, h.ctx);
    const ask = () => h.host.querySelector<HTMLButtonElement>('[data-action="ask-pip"]')!.click();
    const strip = () => h.host.querySelector('.pip-strip-text')!.textContent!.trim();

    // Check steps 1 and 2, then let Ask Pip Clue 3/3 rescue step 3
    h.host.querySelector<HTMLButtonElement>('[data-step="0"]')!.click();
    vi.advanceTimersByTime(400);
    h.host.querySelector<HTMLButtonElement>('[data-step="1"]')!.click();
    vi.advanceTimersByTime(400);
    ask();
    ask();
    ask();
    expect(h.host.querySelectorAll('.check-step-btn.checked')).toHaveLength(3);
    expect(strip()).toContain('All 3 steps are ready');
    expect(strip()).not.toContain('Finish the rest');
    mounted.destroy?.();
  });

  it('Playtest V4 P1-3: Arena 1 Stage 3 lets Enter activate focused external buttons while physical letters blur back to anvil submit', () => {
    const st = createDefaultState();
    st.dailyBoards.arena1.soundboardTapped = [...REQUIRED];
    st.dailyBoards.arena1.sorterDone = true;
    const h = arenaHarness(st);
    const mounted = mountArena1AnvilForge(h.host, h.ctx);

    // Auto-resumes straight to Stage 3
    expect(h.host.querySelector('[data-role="forge-typed"]')).not.toBeNull();

    // Focus Ask Pip button and press Enter: window keydown MUST NOT preventDefault or submit the empty anvil
    const askBtn = h.host.querySelector<HTMLButtonElement>('[data-action="ask-pip"]')!;
    askBtn.focus();
    const evBtn = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
    window.dispatchEvent(evBtn);
    expect(evBtn.defaultPrevented).toBe(false);
    expect(h.host.querySelector('.pip-strip-text')!.textContent).not.toContain('Type the word');

    // Typing a physical letter blurs the external button so Enter submits the forge attempt
    const evChar = new KeyboardEvent('keydown', { key: 'k', bubbles: true, cancelable: true });
    window.dispatchEvent(evChar);
    expect(evChar.defaultPrevented).toBe(true);
    expect(document.activeElement).not.toBe(askBtn);

    const evSubmit = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
    window.dispatchEvent(evSubmit);
    expect(evSubmit.defaultPrevented).toBe(true);
    mounted.destroy?.();
  });
});

describe('Certify Wave 1 Regressions — BUG-4 (Arena Close & Star Celebration Preserve Cozy Walk + Home Pill)', () => {
  let host: HTMLDivElement;
  let topBarEl: HTMLElement;
  let engine: VoxelEngine;
  let hud: TopHudController;
  let clockMs = 1000;
  let rafQueue: FrameRequestCallback[] = [];

  const step = (frames: number, dtMs = 16): void => {
    for (let f = 0; f < frames; f++) {
      clockMs += dtMs;
      const batch = rafQueue;
      rafQueue = [];
      for (const cb of batch) cb(clockMs);
    }
  };

  beforeAll(() => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    vi.stubGlobal('performance', { now: () => clockMs });
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
      rafQueue.push(cb);
      return rafQueue.length;
    });
    vi.stubGlobal('cancelAnimationFrame', () => {});

    host = document.createElement('div');
    Object.defineProperty(host, 'clientWidth', { configurable: true, value: 1280 });
    Object.defineProperty(host, 'clientHeight', { configurable: true, value: 720 });
    topBarEl = document.createElement('header');
    document.body.append(host, topBarEl);

    engine = new VoxelEngine(
      host,
      {
        onGear: () => hud?.render(),
        onSelectLandmark: () => {},
        onTapPet: () => {},
      },
      {
        qualityTier: 'ultra-4k',
        renderDistance: 16,
        skyMode: 'day',
        completedArenas: [],
        unlockedPets: ['pip'],
        unlockedDecor: [],
        readyCheckDone: false,
        mosaicPixels: '0'.repeat(256),
        placedBlocks: [],
      },
    );

    hud = new TopHudController(
      { topBarEl, dockEl: document.createElement('div'), bannerEl: document.createElement('div') },
      {
        getCartridge: () => CART,
        getState: () => createDefaultState(),
        getGear: () => engine.getTelemetry().gear,
        getBuildState: () => ({
          active: engine.isBuildMode(),
          selectedSlot: 0,
          tool: 'place',
          canUndo: false,
          placedCount: 0,
        }),
        onHome: () => engine.warpHome(),
        onToggleSky: () => {},
        onToggleSfx: () => {},
        onOpenQuests: () => {},
        onToggleBuild: () => {},
        onSelectBuildSlot: () => {},
        onSetBuildTool: () => {},
        onUndoBuild: () => {},
        onClearBuild: () => {},
        onOpenShop: () => {},
        onOpenChapters: () => {},
        onOpenSettings: () => {},
      },
    );
    step(4);
  }, 120_000);

  afterAll(() => {
    hud.destroy();
    engine.dispose();
    host.remove();
    topBarEl.remove();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('closing an Arena without a Star returns directly to grounded explore-3p Cozy Walk with Home pill and live WASD', () => {
    expect(engine.getTelemetry().gear).toBe('explore-3p');
    expect(topBarEl.querySelector('[data-action="home"]')).not.toBeNull();

    let landed = false;
    engine.focusLandmark(1, () => {
      landed = true;
      engine.setFocusMode(true);
      engine.setOverlayPaused(true);
    });
    step(45);
    expect(landed).toBe(true);

    // Close Arena (same path as main.ts closeOverlay(true))
    engine.setFocusMode(false);
    engine.setOverlayPaused(false);
    engine.returnToHubView();

    expect(engine.getTelemetry().gear).toBe('explore-3p');
    expect(topBarEl.querySelector('[data-action="home"]')).not.toBeNull();

    // WASD movement works immediately
    const before = { ...engine.getTelemetry().violet! };
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'w' }));
    step(30);
    window.dispatchEvent(new KeyboardEvent('keyup', { key: 'w' }));
    const after = engine.getTelemetry().violet!;
    expect(Math.hypot(after.x - before.x, after.z - before.z)).toBeGreaterThan(0.5);
  });

  it('completing a Star bridge lock-in celebration returns to grounded explore-3p Cozy Walk with Home pill visible', () => {
    expect(engine.getTelemetry().gear).toBe('explore-3p');
    engine.setOverlayPaused(true);
    engine.syncProgression([1], 2);
    engine.setOverlayPaused(false);
    engine.celebrateStarUnlock(1);
    expect(engine.getTelemetry().gear).toBe('bridge-cinematic');

    step(200);
    expect(engine.isCelebrating()).toBe(false);
    expect(engine.getTelemetry().gear).toBe('explore-3p');
    expect(topBarEl.querySelector('[data-action="home"]')).not.toBeNull();
  });

  it('Arena 0 Ready Check beacon ignition -> Arena 1 -> close still returns to grounded explore-3p Cozy Walk', () => {
    expect(engine.getTelemetry().gear).toBe('explore-3p');
    engine.focusLandmark(0, () => {});
    step(45);
    let beaconDone = false;
    engine.igniteBeacon(() => {
      beaconDone = true;
      engine.focusLandmark(1, () => {});
    });
    step(120);
    expect(beaconDone).toBe(true);
    step(45);
    engine.returnToHubView();
    expect(engine.getTelemetry().gear).toBe('explore-3p');
    expect(topBarEl.querySelector('[data-action="home"]')).not.toBeNull();
  });

  it('deliberately opening Sky-Map first still returns to gods-eye Sky-Map after closing an Arena', () => {
    engine.resetCameraView();
    step(10);
    expect(engine.getTelemetry().gear).toBe('gods-eye');

    engine.focusLandmark(2, () => {});
    step(45);
    engine.returnToHubView();
    expect(engine.getTelemetry().gear).toBe('gods-eye');
    expect(engine.getProgressionSnapshot().pinsHidden).toBe(false);

    // Return engine cleanly to explore-3p
    engine.warpHome();
    engine.toggleExplore();
    step(60);
    expect(engine.getTelemetry().gear).toBe('explore-3p');
  });
});

describe('Certify Wave 1 Regressions — BUG-6 (Focus Studio Toast & Mobile Hub Home CSS/DOM Contracts)', () => {
  // Note: Rendered pixel bounding-box overlap & clearance assertions (getBoundingClientRect) run in
  // real Chromium via Layer 2 Playwright (jsdom has no CSS layout engine); these unit tests lock
  // the stylesheet rules and DOM classes that produce those rendered clearances.
  it('places Focus Studio toasts in the calm bottom-left margin clear of bottom-center Check/Clear buttons', () => {
    const focusRule = /#app\.focus-mode \.toast-host\s*\{([^}]*)\}/.exec(CSS);
    expect(focusRule, '#app.focus-mode .toast-host rule').not.toBeNull();
    const body = focusRule![1];
    expect(body).toMatch(/top:\s*auto;/);
    expect(body).toMatch(/bottom:\s*12px;/);
    expect(body).toMatch(/left:\s*16px;/);
    expect(body).toMatch(/transform:\s*none;/);
    expect(body).toMatch(/align-items:\s*flex-start;/);
  });

  it('gives the Mobile Hub Home pill explicit left separation from the 5/5 star counter under @media (max-width: 520px)', () => {
    const idx = CSS.lastIndexOf('@media (max-width: 520px)');
    expect(idx).toBeGreaterThan(-1);
    const mobileBlock = CSS.slice(idx, CSS.indexOf('@media (max-width: 380px)', idx));
    expect(mobileBlock).toMatch(
      /\.hud-utility-capsule:has\(\.home-control\)\s+\.home-control\s*\{[^}]*margin-left:\s*6px;/,
    );
  });
});
