import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sfx } from '../src/audio/sfx';
import { mountArena0Launchpad } from '../src/arenas/Arena0Launchpad';
import { buildOreSorterDeck, mountArena1AnvilForge } from '../src/arenas/Arena1AnvilForge';
import { mountArena2ClockMarket } from '../src/arenas/Arena2ClockMarket';
import { mountArena3NumberQuarry } from '../src/arenas/Arena3NumberQuarry';
import { mountArena4InsectDome } from '../src/arenas/Arena4InsectDome';
import { mountArena5CozyCabin } from '../src/arenas/Arena5CozyCabin';
import { patchHtml, shuffleNoTriples } from '../src/arenas/studioKit';
import type { ArenaHostContext, MountedArena } from '../src/arenas/types';
import { createDefaultState, tryAwardArenaStar, type UniverseState } from '../src/state/storage';
import { CARTRIDGE_2026_12_14 } from '../src/weeks/2026-12-14';

const WORDS = CARTRIDGE_2026_12_14.spellingWords;
const REQUIRED = WORDS.map((w) => w.word);

type Mount = (host: HTMLElement, ctx: ArenaHostContext) => MountedArena;

function harness(initial: UniverseState) {
  let state = initial;
  const closeArena = vi.fn();
  const host = document.createElement('div');
  document.body.appendChild(host);
  const ctx: ArenaHostContext = {
    cartridge: CARTRIDGE_2026_12_14,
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
    completeReadyCheck: () => {
      state = { ...state, readyCheckDone: true };
    },
    updateMosaic: () => {},
    closeArena,
    openArena: () => {},
    toast: () => {},
  };
  return { host, ctx, closeArena, getState: () => state };
}

function withBoards(patch: Partial<UniverseState['dailyBoards']>): UniverseState {
  const base = createDefaultState();
  return { ...base, dailyBoards: { ...base.dailyBoards, ...patch } };
}

const key = (k: string) => window.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }));
const settle = (ms = 900) => vi.advanceTimersByTime(ms);

function keypadSubmit(host: HTMLElement, digits: string) {
  for (const ch of digits) host.querySelector<HTMLButtonElement>(`.touch-keypad [data-key="${ch}"]`)!.click();
  host.querySelector<HTMLButtonElement>('.touch-keypad [data-key="submit"]')!.click();
}

describe('Pass 4 — Zero-blink DOM patching, guided anti-rush pacing & live completion CTAs', () => {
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

  it('patchHtml keeps unchanged nodes, swaps keyed nodes and syncs form state in place', () => {
    const root = document.createElement('div');
    patchHtml(root, `<section class="card"><p class="msg">one</p><b data-pk="w-1">pause</b><select><option>a</option><option selected>b</option></select></section>`);
    const card = root.querySelector('.card')!;
    const msg = root.querySelector('.msg')!;
    const keyed = root.querySelector('b')!;
    expect(root.querySelector('select')!.selectedIndex).toBe(1);

    patchHtml(root, `<section class="card is-solved"><p class="msg">two</p><b data-pk="w-2">cause</b><select><option selected>a</option><option>b</option></select></section>`);
    expect(root.querySelector('.card')).toBe(card);
    expect(card.classList.contains('is-solved')).toBe(true);
    expect(root.querySelector('.msg')).toBe(msg);
    expect(msg.textContent).toBe('two');
    expect(root.querySelector('b')).not.toBe(keyed);
    expect(root.querySelector('b')!.textContent).toBe('cause');
    expect(root.querySelector('select')!.selectedIndex).toBe(0);

    // A removed conditional chunk doesn't cascade into re-creating its siblings
    patchHtml(root, `<section class="card"><b data-pk="w-2">cause</b><select><option selected>a</option></select></section>`);
    expect(root.querySelector('.card')).toBe(card);
    expect(root.querySelector('.msg')).toBeNull();
  });

  it('Ore Sorter deck is shuffled (never straight across) and never has 3 same-team words in a row', () => {
    const teams = (deck: readonly { pattern: string }[]) => deck.map((w) => w.pattern).join(',');
    const sortedTeams = teams(WORDS);
    for (const seed of ['2026-12-14:2026-12-14', '2026-12-14:2026-12-15', 'a', 'b', 'c', 'zzz']) {
      const deck = buildOreSorterDeck(WORDS, seed);
      expect(deck).toHaveLength(WORDS.length);
      expect(new Set(deck.map((w) => w.word))).toEqual(new Set(REQUIRED));
      expect(teams(deck)).not.toBe(sortedTeams);
      for (let i = 2; i < deck.length; i++) {
        const triple = deck[i].pattern === deck[i - 1].pattern && deck[i].pattern === deck[i - 2].pattern;
        expect(triple, `seed ${seed} triple at ${i}: ${teams(deck)}`).toBe(false);
      }
      // Deterministic
      expect(buildOreSorterDeck(WORDS, seed).map((w) => w.word)).toEqual(deck.map((w) => w.word));
    }
    // The generic helper still guarantees "no triples" even for a lopsided deck
    const lopsided = shuffleNoTriples(['a', 'a', 'a', 'a', 'b', 'b', 'c'], (x) => x, 7);
    for (let i = 2; i < lopsided.length; i++) {
      expect(lopsided[i] === lopsided[i - 1] && lopsided[i] === lopsided[i - 2]).toBe(false);
    }
  });

  it('Ore Sorter locks the hoppers during the ~800ms crystal-forge beat, then the next word glides in', () => {
    const h = harness(withBoards({ arena1: { soundboardTapped: REQUIRED, sorterDone: false, forgeDone: false } }));
    const mounted = mountArena1AnvilForge(h.host, h.ctx);
    expect(h.host.textContent).toContain('Sort the Words');

    const shownOrder: string[] = [];
    const currentWord = () => h.host.querySelector('[data-role="ore-word"]')!.textContent!.trim();
    const studioCard = h.host.querySelector('.studio-card');

    for (let i = 0; i < WORDS.length; i++) {
      const word = currentWord();
      shownOrder.push(word);
      const pattern = WORDS.find((w) => w.word === word)!.pattern;
      settle(850); // calm beat before answering
      h.host.querySelector<HTMLButtonElement>(`[data-hopper="${pattern}"]`)!.click();
      expect(h.host.textContent).toContain(`Mastered: ${i + 1} / 10`);
      if (i < WORDS.length - 1) {
        // Mashing during the forge beat is ignored: same word, same count, hoppers locked
        expect(h.host.getAttribute('data-beat')).toBe('busy');
        h.host.querySelectorAll<HTMLButtonElement>('[data-hopper]').forEach((b) => b.click());
        expect(currentWord()).toBe(word);
        expect(h.host.textContent).toContain(`Mastered: ${i + 1} / 10`);
        expect(h.host.querySelector('.ore-stage-box')!.classList.contains('is-forging')).toBe(true);
        settle(820);
        expect(h.host.getAttribute('data-beat')).toBeNull();
        expect(currentWord()).not.toBe(word);
        // The card frame itself never tore down
        expect(h.host.querySelector('.studio-card')).toBe(studioCard);
      } else {
        settle(820);
      }
    }

    const shownTeams = shownOrder.map((w) => WORDS.find((x) => x.word === w)!.pattern);
    expect(shownTeams.join(',')).not.toBe(WORDS.map((w) => w.pattern).join(','));
    for (let i = 2; i < shownTeams.length; i++) {
      expect(shownTeams[i] === shownTeams[i - 1] && shownTeams[i] === shownTeams[i - 2]).toBe(false);
    }
    expect(h.getState().dailyBoards.arena1.sorterDone).toBe(true);
    expect(h.host.textContent).toContain('All 10 Words Sorted!');
    mounted.destroy?.();
  });

  it('Arena 1 word and letter clicks never tear down the card DOM (in-place patching)', () => {
    const h = harness(createDefaultState());
    const mounted = mountArena1AnvilForge(h.host, h.ctx);
    const studio = h.host.querySelector('.focus-studio')!;
    const bar = h.host.querySelector('.focus-bar')!;
    const card = h.host.querySelector('.studio-card')!;
    const grid = h.host.querySelector('.word-grid')!;
    const chip = h.host.querySelector<HTMLButtonElement>('[data-sound-word="cause"]')!;

    chip.click();
    expect(h.host.querySelector('.arm-dot.active')).not.toBeNull();
    settle(400);
    settle(1400);
    h.host.querySelector<HTMLButtonElement>('[data-sound-word="hawk"]')!.click();
    settle(1800);

    expect(h.host.querySelector('.focus-studio')).toBe(studio);
    expect(h.host.querySelector('.focus-bar')).toBe(bar);
    expect(h.host.querySelector('.studio-card')).toBe(card);
    expect(h.host.querySelector('.word-grid')).toBe(grid);
    expect(h.host.querySelector('[data-sound-word="cause"]')).toBe(chip);
    expect(chip.classList.contains('explored')).toBe(true);
    mounted.destroy?.();

    // Stage 3 letter typing patches only the letter tiles
    const h3 = harness(withBoards({ arena1: { soundboardTapped: REQUIRED, sorterDone: true, forgeDone: false } }));
    const m3 = mountArena1AnvilForge(h3.host, h3.ctx);
    const box = h3.host.querySelector('.blind-audio-box')!;
    const qwerty = h3.host.querySelector('.touch-qwerty')!;
    const display = h3.host.querySelector('[data-role="forge-typed"]')!;
    h3.host.querySelector<HTMLButtonElement>('[data-type-char="p"]')!.click();
    key('a');
    key('u');
    expect(display.querySelectorAll('.typed-letter-tile')).toHaveLength(3);
    expect(h3.host.querySelector('.blind-audio-box')).toBe(box);
    expect(h3.host.querySelector('.touch-qwerty')).toBe(qwerty);
    expect(h3.host.querySelector('[data-role="forge-typed"]')).toBe(display);
    m3.destroy?.();
  });

  it('Arena 1 Boss Forge completion CTA "Return to Sanctuary" closes back to the island', () => {
    const h = harness(withBoards({ arena1: { soundboardTapped: REQUIRED, sorterDone: true, forgeDone: false } }));
    const mounted = mountArena1AnvilForge(h.host, h.ctx);
    for (const w of REQUIRED) {
      for (const ch of w) key(ch);
      key('Enter');
      // Typing during the solved beat is ignored (anti-mash)
      key('x');
      expect(h.host.querySelectorAll('.typed-letter-tile').length).toBe(w.length);
      settle();
    }
    expect(h.host.textContent).toContain('Spelling Forge Done!');
    const ctas = Array.from(h.host.querySelectorAll<HTMLButtonElement>('[data-action="close"]'));
    const returnBtn = ctas.find((b) => b.textContent?.includes('Return to Sanctuary'))!;
    expect(returnBtn).toBeTruthy();
    returnBtn.click();
    expect(h.closeArena).toHaveBeenCalledTimes(1);
    expect(h.getState().completedArenas).toContain(1);
    mounted.destroy?.();
  });

  it('Arena 2 coin checkout end-to-end: guided beats, then "Return to Sanctuary" closes', () => {
    const h = harness(withBoards({ arena2: { clockDone: true, coinsDone: false } }));
    const mounted = mountArena2ClockMarket(h.host, h.ctx);
    const values: Record<string, number> = { Q: 25, D: 10, N: 5, P: 1 };
    for (const ch of CARTRIDGE_2026_12_14.arena2.coinChallenges) {
      let remaining = ch.targetCents;
      for (const id of ['Q', 'D', 'N', 'P']) {
        while (remaining >= values[id]) {
          h.host.querySelector<HTMLButtonElement>(`[data-add-coin="${id}"]`)!.click();
          remaining -= values[id];
        }
      }
      // Keypad-free checkout: tap coins, then ✓ Pay (zero typing)
      expect(h.host.querySelector('.touch-keypad')).toBeNull();
      h.host.querySelector<HTMLButtonElement>('[data-action="pay-coins"]')!.click();
      expect(h.host.querySelector('.coin-layout')!.classList.contains('is-solved')).toBe(true);
      settle();
    }
    expect(h.host.textContent).toContain('Time & Coin Market Mastered');
    const returnBtn = Array.from(h.host.querySelectorAll<HTMLButtonElement>('[data-action="close"]')).find((b) =>
      b.textContent?.includes('Return to Sanctuary'),
    )!;
    returnBtn.click();
    expect(h.closeArena).toHaveBeenCalledTimes(1);
    mounted.destroy?.();
  });

  it('Arena 3 Open Number Line end-to-end: "Return to Sanctuary" closes', () => {
    const h = harness(withBoards({ arena3: { flashcardsDone: true, expandedDone: true, numberLineDone: false } }));
    const mounted = mountArena3NumberQuarry(h.host, h.ctx);
    const pick = (role: string, value: string) => {
      // Tap-to-place bar model: tap the story chip, then tap its spot on the bar
      [...h.host.querySelectorAll<HTMLButtonElement>('[data-ppw-chip]')].find((b) => b.textContent!.trim() === value)!.click();
      h.host.querySelector<HTMLButtonElement>(`[data-ppw-slot="${role}"]`)!.click();
    };
    for (const st of CARTRIDGE_2026_12_14.arena3.storyProblems) {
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
      keypadSubmit(h.host, String(st.targetAnswer));
      settle();
    }
    expect(h.host.textContent).toContain('Number-Block Quarry Mastered');
    Array.from(h.host.querySelectorAll<HTMLButtonElement>('[data-action="close"]'))
      .find((b) => b.textContent?.includes('Return to Sanctuary'))!
      .click();
    expect(h.closeArena).toHaveBeenCalledTimes(1);
    mounted.destroy?.();
  });

  it('Arena 0, 4 and 5 completion buttons close back to the Sanctuary', () => {
    // Arena 0: ignited beacon shows a live "Return to Sanctuary" CTA next to "Start Arena 1"
    const h0 = harness({ ...createDefaultState(), readyCheckDone: true });
    const m0 = mountArena0Launchpad(h0.host, h0.ctx);
    Array.from(h0.host.querySelectorAll<HTMLButtonElement>('[data-action="close"]'))
      .find((b) => b.textContent?.includes('Return to Sanctuary'))!
      .click();
    expect(h0.closeArena).toHaveBeenCalledTimes(1);
    m0.destroy?.();

    // Arena 4: spin -> claim closes
    const h4 = harness(withBoards({ arena4: { grammarDone: true, insectDone: true, movementDone: false } }));
    const m4 = mountArena4InsectDome(h4.host, h4.ctx);
    h4.host.querySelector<HTMLButtonElement>('[data-action="spin-wheel"]')!.click();
    settle(1300);
    h4.host.querySelector<HTMLButtonElement>('[data-action="claim-movement"]')!.click();
    expect(h4.closeArena).toHaveBeenCalledTimes(1);
    expect(h4.getState().completedArenas).toContain(4);
    m4.destroy?.();

    // Arena 5: hang art closes
    const h5 = harness(withBoards({ arena5: { readingDone: true, writingDone: true, easelDone: false } }));
    const m5 = mountArena5CozyCabin(h5.host, h5.ctx);
    h5.host.querySelector<HTMLButtonElement>('[data-action="hang-art"]')!.click();
    expect(h5.closeArena).toHaveBeenCalledTimes(1);
    m5.destroy?.();
  });

  it('every Arena binds ALL close CTAs (not just the first) and unbinds on destroy', () => {
    const mounts: Array<[string, Mount]> = [
      ['0', mountArena0Launchpad],
      ['1', mountArena1AnvilForge],
      ['2', mountArena2ClockMarket],
      ['3', mountArena3NumberQuarry],
      ['4', mountArena4InsectDome],
      ['5', mountArena5CozyCabin],
    ];
    for (const [label, mount] of mounts) {
      const h = harness(createDefaultState());
      const mounted = mount(h.host, h.ctx);
      const extra = document.createElement('button');
      extra.dataset.action = 'close';
      h.host.querySelector('.focus-studio')!.appendChild(extra);
      extra.click();
      expect(h.closeArena, `Arena ${label}`).toHaveBeenCalledTimes(1);
      mounted.destroy?.();
      // Listeners are removed with the arena (the shared overlay panel never leaks handlers)
      extra.click();
      expect(h.closeArena, `Arena ${label} after destroy`).toHaveBeenCalledTimes(1);
    }
  });

  it('Arena 0: single focus title, explicit ignition modes, sequential Champion Check with settle beat', () => {
    const h = harness(createDefaultState());
    const mounted = mountArena0Launchpad(h.host, h.ctx);
    const bar = h.host.querySelector('.focus-bar')!;
    expect(bar.textContent!.split('Co-Op Beacon Launchpad').length - 1).toBe(1);
    expect(h.host.querySelector('input[type="checkbox"]')).toBeNull();
    expect(h.host.textContent).toContain('Touch Together');
    expect(h.host.textContent).toContain('1-Mouse Mode');

    const step = (i: number) => h.host.querySelector<HTMLButtonElement>(`[data-step="${i}"]`)!;
    const stepEl0 = step(0);
    step(0).click();
    expect(step(0).classList.contains('checked')).toBe(true);
    // Step 2 can't light up until the ~350ms breath settles
    expect(step(1).disabled).toBe(true);
    step(1).click();
    expect(step(1).classList.contains('checked')).toBe(false);
    settle(360);
    expect(step(1).classList.contains('is-next')).toBe(true);
    step(1).click();
    settle(360);
    step(2).click();
    settle(360);
    expect(h.host.querySelectorAll('.check-step-btn.checked')).toHaveLength(3);
    expect(step(0)).toBe(stepEl0);

    // 1-Mouse Mode: a single Hold-to-Launch button
    h.host.querySelector<HTMLButtonElement>('[data-ignite-mode="mouse"]')!.click();
    expect(h.host.querySelector('[data-action="hold-launch"]')).not.toBeNull();
    expect(h.host.querySelector('[data-pad]')).toBeNull();
    h.host.querySelector<HTMLButtonElement>('[data-ignite-mode="touch"]')!.click();
    expect(h.host.querySelectorAll('[data-pad]')).toHaveLength(2);
    mounted.destroy?.();
  });
});
