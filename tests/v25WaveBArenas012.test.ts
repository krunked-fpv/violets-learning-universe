import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sfx } from '../src/audio/sfx';
import { voiceEngine } from '../src/audio/voiceEngine';
import { mountArena0Launchpad } from '../src/arenas/Arena0Launchpad';
import { mountArena1AnvilForge } from '../src/arenas/Arena1AnvilForge';
import { mountArena2ClockMarket } from '../src/arenas/Arena2ClockMarket';
import { deckTrack, solveBurst } from '../src/arenas/studioKit';
import type { ArenaHostContext } from '../src/arenas/types';
import { createDefaultState, tryAwardArenaStar, type UniverseState } from '../src/state/storage';
import { CARTRIDGE_2026_12_14 as CART } from '../src/weeks/2026-12-14';

const WORDS = CART.spellingWords;
const REQUIRED = WORDS.map((w) => w.word);
const A2 = CART.arena2;

function harness(initial: UniverseState) {
  let state = initial;
  const host = document.createElement('div');
  document.body.appendChild(host);
  const toast = vi.fn();
  const completeReadyCheck = vi.fn(() => {
    state = { ...state, readyCheckDone: true };
  });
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
    completeReadyCheck,
    updateMosaic: () => {},
    closeArena: vi.fn(),
    openArena: () => {},
    toast,
  };
  return { host, ctx, toast, completeReadyCheck, getState: () => state };
}

function withBoards(patch: Partial<UniverseState['dailyBoards']>): UniverseState {
  const base = createDefaultState();
  return { ...base, dailyBoards: { ...base.dailyBoards, ...patch } };
}

const settle = (ms = 900) => vi.advanceTimersByTime(ms);
const key = (k: string) => window.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }));
const pips = (host: HTMLElement, cls = '') => host.querySelectorAll(`.deck-track .deck-pip${cls}`).length;
const clockTime = (h: number, m: number) => `${((h - 1 + 12) % 12) + 1}:${String(m).padStart(2, '0')}`;

describe('v2.5 Wave B — shared deck track & solve burst helpers', () => {
  it('deckTrack renders one pip per card, gold for done, a single pulsing current pip', () => {
    const host = document.createElement('div');
    host.innerHTML = deckTrack('Crystal Ores', 3, 10);
    expect(host.querySelectorAll('.deck-pip')).toHaveLength(10);
    expect(host.querySelectorAll('.deck-pip.is-done')).toHaveLength(3);
    expect(host.querySelectorAll('.deck-pip.is-current')).toHaveLength(1);
    expect(host.querySelectorAll('.deck-pip')[3].classList.contains('is-current')).toBe(true);
    expect(host.querySelector('[role="progressbar"]')!.getAttribute('aria-valuenow')).toBe('3');
    expect(host.querySelector('.deck-track-count')!.textContent).toBe('3/10');

    // While a solve beat plays there is no "current" pip; counts clamp to the deck
    host.innerHTML = deckTrack('Market', 12, 4, { current: false, countHtml: 'Paid <b>4</b>' });
    expect(host.querySelectorAll('.deck-pip.is-done')).toHaveLength(4);
    expect(host.querySelectorAll('.deck-pip.is-current')).toHaveLength(0);
    expect(host.querySelector('.deck-track-count')!.textContent).toBe('Paid 4');

    host.innerHTML = solveBurst('crystal-shards');
    expect(host.querySelector('.solve-burst.crystal-shards')!.getAttribute('aria-hidden')).toBe('true');
    expect(host.querySelectorAll('.solve-burst i')).toHaveLength(8);
  });
});

describe('v2.5 Wave B — Arenas 0/1/2 juice: Hear pill, progress tracks, particles, beacon preview', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    sfx.setMuted(true);
    localStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
    sfx.setMuted(false);
    document.body.innerHTML = '';
  });

  it('Arena 1 Ore Sorter: "Hear <word>" pill speaks via voiceEngine without answering, and the crystal track fills', () => {
    const speak = vi.spyOn(voiceEngine, 'speak').mockImplementation(() => {});
    const h = harness(withBoards({ arena1: { soundboardTapped: REQUIRED, sorterDone: false, forgeDone: false } }));
    const mounted = mountArena1AnvilForge(h.host, h.ctx);
    const word = () => h.host.querySelector('[data-role="ore-word"]')!.textContent!.trim();

    // The bulky progress strip is gone; a slim segmented track replaces it
    expect(h.host.querySelector('.progress-strip')).toBeNull();
    const track = h.host.querySelector('.deck-track')!;
    expect(track.textContent).toContain('Crystal Ores');
    expect(pips(h.host)).toBe(10);
    expect(pips(h.host, '.is-done')).toBe(0);
    expect(pips(h.host, '.is-current')).toBe(1);

    // Hear pill sits on the ore card and names the current word
    const first = word();
    const hear = h.host.querySelector<HTMLButtonElement>(`.ore-card [data-hear-word="${first}"]`)!;
    expect(hear).not.toBeNull();
    expect(hear.textContent).toContain(`Hear “${first}”`);
    expect(hear.getAttribute('aria-label')).toBe(`Hear the word ${first}`);
    hear.click();
    expect(speak).toHaveBeenCalledWith(first, { wordHint: first, rate: 0.85 });
    // Listening never answers, scores or advances
    expect(word()).toBe(first);
    expect(h.host.textContent).toContain('Mastered: 0 / 10');
    expect(h.getState().gems).toBe(createDefaultState().gems);

    // Sort it: the pip turns gold during the forge beat, the next pip lights after it
    const pattern = WORDS.find((w) => w.word === first)!.pattern;
    settle(850);
    h.host.querySelector<HTMLButtonElement>(`[data-hopper="${pattern}"]`)!.click();
    expect(pips(h.host, '.is-done')).toBe(1);
    expect(pips(h.host, '.is-current')).toBe(0);
    settle(820);
    expect(word()).not.toBe(first);
    expect(pips(h.host, '.is-done')).toBe(1);
    expect(pips(h.host, '.is-current')).toBe(1);
    expect(h.host.textContent).toContain('Mastered: 1 / 10');
    // Patched in place: the track node survives the card change (zero blink)
    expect(h.host.querySelector('.deck-track')).toBe(track);

    // The new card's pill speaks the NEW word only
    speak.mockClear();
    const second = word();
    h.host.querySelector<HTMLButtonElement>(`[data-hear-word="${second}"]`)!.click();
    expect(speak).toHaveBeenCalledTimes(1);
    expect(speak).toHaveBeenCalledWith(second, { wordHint: second, rate: 0.85 });
    mounted.destroy?.();
  });

  it('Arena 1 Boss Forge: crystal burst plays on a clean forge and the track keeps "Remaining" copy', () => {
    vi.spyOn(voiceEngine, 'speak').mockImplementation(() => {});
    const h = harness(withBoards({ arena1: { soundboardTapped: REQUIRED, sorterDone: true, forgeDone: false } }));
    const mounted = mountArena1AnvilForge(h.host, h.ctx);
    const box = h.host.querySelector('.blind-audio-box')!;
    expect(box.querySelectorAll(':scope > .solve-burst i')).toHaveLength(8);
    expect(h.host.textContent).toMatch(/Remaining:\s*10/);
    expect(pips(h.host)).toBe(10);
    // Zero spoiler: the Boss Forge never shows the word (no Hear pill naming it)
    expect(h.host.querySelector('[data-hear-word]')).toBeNull();

    for (const ch of WORDS[0].word) key(ch);
    key('Enter');
    expect(box.classList.contains('is-solved')).toBe(true);
    expect(pips(h.host, '.is-done')).toBe(1);
    settle(900);
    expect(h.host.querySelector('.blind-audio-box')).toBe(box);
    expect(box.classList.contains('is-solved')).toBe(false);
    expect(h.host.textContent).toMatch(/Remaining:\s*9/);
    mounted.destroy?.();
  });

  it('Arena 2: one Clocktower track spans every clock prompt and each solve bursts sparkles', () => {
    const h = harness(createDefaultState());
    const mounted = mountArena2ClockMarket(h.host, h.ctx);
    const total = A2.readClocks.length + A2.setClocks.length + A2.amPmStories.length + A2.timeStories.length;
    expect(h.host.querySelector('.deck-track')!.textContent).toContain('Clocktower');
    expect(pips(h.host)).toBe(total);
    expect(pips(h.host, '.is-current')).toBe(1);
    expect(h.host.querySelector('.clock-split > .solve-burst')).not.toBeNull();

    for (let i = 0; i < A2.readClocks.length; i++) {
      const ch = A2.readClocks[i];
      for (const c of clockTime(ch.hour, ch.minute).replace(':', '')) {
        h.host.querySelector<HTMLButtonElement>(`.touch-keypad [data-key="${c}"]`)!.click();
      }
      h.host.querySelector<HTMLButtonElement>('.touch-keypad [data-key="submit"]')!.click();
      expect(h.host.querySelector('.clock-split.is-solved > .solve-burst')).not.toBeNull();
      expect(pips(h.host, '.is-done')).toBe(i + 1);
      settle(800);
    }
    // Now in the Set phase: the track carries over (no reset to zero) and bold Goal Banner is visible
    expect(h.host.textContent).toContain('Set the Clock');
    expect(h.host.querySelector('[data-role="clock-goal-banner"]')?.textContent).toContain(
      `Set the Frost-Clock to ${clockTime(A2.setClocks[0].targetHour, A2.setClocks[0].targetMinute)}!`,
    );
    expect(h.host.querySelector('.clock-digital-readout.is-current')?.textContent).toContain('Current:');
    expect(pips(h.host, '.is-done')).toBe(A2.readClocks.length);
    expect(pips(h.host, '.is-current')).toBe(1);
    mounted.destroy?.();

    // Coin Market has its own track + burst host
    const h2 = harness(withBoards({ arena2: { clockDone: true, coinsDone: false } }));
    const m2 = mountArena2ClockMarket(h2.host, h2.ctx);
    expect(h2.host.querySelector('.deck-track')!.textContent).toContain('Market');
    expect(pips(h2.host)).toBe(A2.coinChallenges.length);
    expect(h2.host.querySelector('.coin-layout > .solve-burst')).not.toBeNull();
    m2.destroy?.();
  });

  it('Arena 0: beacon preview "Ignite the Plaza Aurora Beam & Wake Station 1" charges with each Champion step', () => {
    const h = harness(createDefaultState());
    const mounted = mountArena0Launchpad(h.host, h.ctx);
    const preview = h.host.querySelector('[data-role="beacon-preview"]')!;
    expect(preview.textContent).toContain('Ignite the Plaza Aurora Beam & Wake Station 1');
    expect(preview.classList.contains('charge-0')).toBe(true);
    expect(preview.classList.contains('is-lit')).toBe(false);
    expect(h.host.querySelectorAll('#beaconPreviewBeam')).toHaveLength(1);
    // Exactly one copy of the preview title, and the focus title is still single
    expect(h.host.textContent!.split('Ignite the Plaza Aurora Beam').length - 1).toBe(1);
    expect(h.host.querySelector('.focus-bar')!.textContent!.split('Co-Op Beacon Launchpad').length - 1).toBe(1);

    for (let i = 0; i < CART.championCheckSteps.length; i++) {
      h.host.querySelector<HTMLButtonElement>(`[data-step="${i}"]`)!.click();
      expect(preview.classList.contains(`charge-${i + 1}`)).toBe(true);
      settle(360);
    }
    // Same node the whole time (patched in place), now fully charged with the ignition hint
    expect(h.host.querySelector('[data-role="beacon-preview"]')).toBe(preview);
    expect(preview.textContent).toMatch(/1\.5 seconds/);
    mounted.destroy?.();

    // Already ignited: the beam is lit and Station 1 is awake
    const lit = harness({ ...createDefaultState(), readyCheckDone: true });
    const m2 = mountArena0Launchpad(lit.host, lit.ctx);
    const p2 = lit.host.querySelector('[data-role="beacon-preview"]')!;
    expect(p2.classList.contains('is-lit')).toBe(true);
    expect(p2.classList.contains('charge-3')).toBe(true);
    expect(p2.textContent).toContain('Station 1 is awake');
    m2.destroy?.();
  });
});
