import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sfx } from '../src/audio/sfx';
import { buildFactDeck, mountArena3NumberQuarry } from '../src/arenas/Arena3NumberQuarry';
import type { ArenaHostContext } from '../src/arenas/types';
import { createDefaultState, tryAwardArenaStar, type UniverseState } from '../src/state/storage';
import { CARTRIDGE_2026_12_14 as CART } from '../src/weeks/2026-12-14';

const CARDS = CART.arena3.flashcards;
const REQUIRED = CART.spellingWords.map((w) => w.word);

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

const settle = (ms = 800) => vi.advanceTimersByTime(ms);

describe('v2.5 Wave B — Arena 3 +6 Challenger deck shuffle', () => {
  it('is complete, deterministic, never the source order, never 3 same tiers or back-to-back equal sums', () => {
    const srcIds = CARDS.map((c) => c.id).join(',');
    const srcTiers = CARDS.map((c) => c.tier).join(',');
    for (const seed of ['2026-12-14:2026-12-14:facts', '2026-12-14:2026-12-15:facts', '2026-12-14:2026-12-18:facts', 'a', 'b', 'zzz']) {
      const deck = buildFactDeck(CARDS, seed);
      expect(deck).toHaveLength(CARDS.length);
      expect(new Set(deck.map((c) => c.id))).toEqual(new Set(CARDS.map((c) => c.id)));
      expect(deck.map((c) => c.id).join(','), seed).not.toBe(srcIds);
      expect(deck.map((c) => c.tier).join(','), seed).not.toBe(srcTiers);
      for (let i = 1; i < deck.length; i++) {
        expect(deck[i].answer, `${seed}: twin sums at ${i}`).not.toBe(deck[i - 1].answer);
        if (i >= 2) {
          const triple = deck[i].tier === deck[i - 1].tier && deck[i].tier === deck[i - 2].tier;
          expect(triple, `${seed}: 3 ${deck[i].tier} cards in a row at ${i}`).toBe(false);
        }
      }
      expect(buildFactDeck(CARDS, seed)).toEqual(deck);
    }
  });
});

describe('v2.5 Wave B — Arena 3 workstation (Crystal Progress track, crystal-shatter solves)', () => {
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

  const readCard = (host: HTMLElement) => {
    const m = /(\d+)\s*\+\s*(\d+)/.exec(host.querySelector('.fact-equation')!.textContent!);
    const a = Number(m![1]);
    const b = Number(m![2]);
    return CARDS.find((c) => c.a === a && c.b === b)!;
  };
  const submit = (host: HTMLElement, digits: string) => {
    for (const ch of digits) host.querySelector<HTMLButtonElement>(`.touch-keypad [data-key="${ch}"]`)!.click();
    host.querySelector<HTMLButtonElement>('.touch-keypad [data-key="submit"]')!.click();
  };

  it('plays the shuffled deck, tracks one crystal pip per card with no sums, and shatters on every solve', () => {
    const h = harness({ ...createDefaultState(), lastActiveDate: '2026-12-15' });
    const mounted = mountArena3NumberQuarry(h.host, h.ctx);
    const card = h.host.querySelector('.studio-card');
    const keypadCol = h.host.querySelector('.fact-keypad-col');
    const trackEl = h.host.querySelector('.crystal-track');
    const track = () => h.host.querySelector('.crystal-track')!;
    expect(track().querySelectorAll('.crystal-pip')).toHaveLength(CARDS.length);
    // The progress track never prints a sum or an addend
    expect(track().querySelector('.crystal-pips')!.textContent!.trim()).toBe('');
    expect(h.host.querySelectorAll('.workstation-grid .fact-keypad-col .touch-keypad')).toHaveLength(1);

    const shown: string[] = [];
    for (let i = 0; i < CARDS.length; i++) {
      const c = readCard(h.host);
      shown.push(c.id);
      expect(track().querySelector('.crystal-pip.is-current')!.getAttribute('data-card')).toBe(c.id);
      expect(h.host.querySelector('.crystal-pips')!.textContent).not.toContain(String(c.answer));
      submit(h.host, String(c.answer));
      // Crystal-shatter feedback: the card cracks open (answer shown only after the solve)
      const box = h.host.querySelector('.fact-card-box')!;
      expect(box.classList.contains('is-solved')).toBe(true);
      expect(box.querySelectorAll('.crystal-shards i')).toHaveLength(8);
      expect(box.querySelector('.eq-q')!.classList.contains('is-cracked')).toBe(true);
      expect(track().querySelectorAll('.crystal-pip.is-mastered')).toHaveLength(i + 1);
      expect(track().textContent).toContain(`Mastered ${i + 1}/${CARDS.length}`);
      expect(h.host.querySelector('.streak-flame')!.className).toContain(`heat-${Math.min(3, i + 1)}`);
      settle();
      if (i < CARDS.length - 1) {
        // Zero-blink: the workstation card, the Crystal track and the keypad column survive every card
        expect(h.host.querySelector('.studio-card')).toBe(card);
        expect(h.host.querySelector('.crystal-track')).toBe(trackEl);
        expect(h.host.querySelector('.fact-keypad-col')).toBe(keypadCol);
        expect(h.host.querySelectorAll('.fact-keypad-col .touch-keypad')).toHaveLength(1);
      }
    }
    expect(shown.join(',')).not.toBe(CARDS.map((c) => c.id).join(','));
    expect(h.getState().dailyBoards.arena3.flashcardsDone).toBe(true);
    expect(h.host.textContent).toContain('+6 Challenger Deck Mastered');
    mounted.destroy?.();
  });

  it('a miss lights the retry crystal, resets the streak flame and re-queues the card 2 turns later', () => {
    const h = harness({ ...createDefaultState(), lastActiveDate: '2026-12-16' });
    const mounted = mountArena3NumberQuarry(h.host, h.ctx);
    const first = readCard(h.host);
    submit(h.host, String(first.answer + 1));
    expect(h.host.querySelector('.pip-strip')!.className).toContain('tone-warn');
    expect(h.host.querySelector('.fact-card-box')!.classList.contains('is-solved')).toBe(false);
    settle(500);
    submit(h.host, String(first.answer));
    settle();
    const pip = h.host.querySelector(`.crystal-pip[data-card="${first.id}"]`)!;
    expect(pip.classList.contains('is-retry')).toBe(true);
    expect(h.host.querySelector('.streak-flame')!.className).toContain('heat-0');
    // Two other cards, then the Second-Chance try returns
    for (let i = 0; i < 2; i++) {
      const c = readCard(h.host);
      expect(c.id).not.toBe(first.id);
      submit(h.host, String(c.answer));
      settle();
    }
    expect(readCard(h.host).id).toBe(first.id);
    expect(h.host.textContent).toContain('Second-Chance Mastery Try');
    submit(h.host, String(first.answer));
    expect(h.host.querySelector(`.crystal-pip[data-card="${first.id}"]`)!.classList.contains('is-mastered')).toBe(true);
    mounted.destroy?.();
  });
});
