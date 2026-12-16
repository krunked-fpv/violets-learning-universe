import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sfx } from '../src/audio/sfx';
import { voiceEngine } from '../src/audio/voiceEngine';
import {
  buildBouncerRound,
  buildGrammarDeck,
  buildPairDeck,
  mountArena4InsectDome,
} from '../src/arenas/Arena4InsectDome';
import { insectBuildHints, insectMicroTip, insectRescueAllowed } from '../src/arenas/pipHints';
import type { ArenaHostContext } from '../src/arenas/types';
import { createDefaultState, tryAwardArenaStar, type UniverseState } from '../src/state/storage';
import { CARTRIDGE_2026_12_14 as CART } from '../src/weeks/2026-12-14';

const A4 = CART.arena4;
const REQUIRED = CART.spellingWords.map((w) => w.word);
const SEEDS = ['2026-12-14:2026-12-14:grammar', '2026-12-14:2026-12-15:grammar', '2026-12-14:2026-12-16:pairs', 'a', 'b', 'zzz'];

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

function withArena4(patch: Partial<UniverseState['dailyBoards']['arena4']>): UniverseState {
  const base = createDefaultState();
  return { ...base, dailyBoards: { ...base.dailyBoards, arena4: { ...base.dailyBoards.arena4, ...patch } } };
}

const settle = (ms = 800) => vi.advanceTimersByTime(ms);
const noTriples = (labels: string[]) => labels.every((l, i) => i < 2 || !(l === labels[i - 1] && l === labels[i - 2]));

describe('v2.5 Wave B — Arena 4 shuffled decks (never straight down the source list)', () => {
  it('Grammar and Synonym/Antonym decks are complete, deterministic, shuffled and triple-free', () => {
    const srcCats = A4.grammarWords.map((w) => w.category).join(',');
    const srcRel = A4.wordPairs.map((p) => p.relation).join(',');
    for (const seed of SEEDS) {
      const g = buildGrammarDeck(A4.grammarWords, seed);
      expect(new Set(g.map((w) => w.word))).toEqual(new Set(A4.grammarWords.map((w) => w.word)));
      expect(g.map((w) => w.category).join(',')).not.toBe(srcCats);
      expect(noTriples(g.map((w) => w.category)), `${seed}: ${g.map((w) => w.category)}`).toBe(true);
      expect(buildGrammarDeck(A4.grammarWords, seed)).toEqual(g);

      const p = buildPairDeck(A4.wordPairs, seed);
      expect(p).toHaveLength(A4.wordPairs.length);
      expect(new Set(p.map((x) => x.id))).toEqual(new Set(A4.wordPairs.map((x) => x.id)));
      expect(p.map((x) => x.relation).join(',')).not.toBe(srcRel);
      expect(noTriples(p.map((x) => x.relation)), `${seed}: ${p.map((x) => x.relation)}`).toBe(true);
      expect(buildPairDeck(A4.wordPairs, seed)).toEqual(p);
    }
  });

  it('Insect vs. Impostor round deals 4 mixed cards, deterministic and never in pool order', () => {
    for (const seed of SEEDS) {
      const round = buildBouncerRound(A4.creatures, seed);
      expect(round).toHaveLength(4);
      expect(round.filter((c) => c.isInsect)).toHaveLength(2);
      expect(round.filter((c) => !c.isInsect)).toHaveLength(2);
      expect(new Set(round.map((c) => c.id)).size).toBe(4);
      const poolOrder = [...round].sort((a, b) => A4.creatures.indexOf(a) - A4.creatures.indexOf(b));
      expect(round.map((c) => c.id).join(','), seed).not.toBe(poolOrder.map((c) => c.id).join(','));
      expect(buildBouncerRound(A4.creatures, seed)).toEqual(round);
    }
    // Lopsided pools still deal what they can without crashing
    const onlyInsects = A4.creatures.filter((c) => c.isInsect);
    expect(buildBouncerRound(onlyInsects, 'x')).toHaveLength(3);
  });
});

describe('v2.5 Wave B — Arena 4 DOM: Tap to Hear, shuffled play order, Build-a-Bug & Bouncer', () => {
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

  it('Grammar words are played in shuffled order and every card has a working "Hear" pill', () => {
    const speak = vi.spyOn(voiceEngine, 'speak').mockImplementation(() => {});
    const h = harness(createDefaultState());
    const mounted = mountArena4InsectDome(h.host, h.ctx);
    const card = h.host.querySelector('.studio-card');
    const shown: string[] = [];
    for (let i = 0; i < A4.grammarWords.length; i++) {
      const word = h.host.querySelector('[data-role="gram-word"]')!.textContent!.trim();
      shown.push(word);
      // Hear the word: speaks it (manifest clip or speech), never answers or advances
      const hear = h.host.querySelector<HTMLButtonElement>(`[data-hear-word="${word}"]`)!;
      expect(hear.textContent).toContain(`Hear`);
      hear.click();
      expect(speak).toHaveBeenLastCalledWith(word, { wordHint: word, rate: 0.9 });
      expect(h.host.querySelector('[data-role="gram-word"]')!.textContent!.trim()).toBe(word);
      expect(h.host.getAttribute('data-beat')).toBeNull();

      const cat = A4.grammarWords.find((w) => w.word === word)!.category;
      h.host.querySelector<HTMLButtonElement>(`[data-gram="${cat}"]`)!.click();
      settle();
      // Zero-blink: the Grammar card frame survives every word (it only swaps when the deck ends)
      if (i < A4.grammarWords.length - 1) expect(h.host.querySelector('.studio-card')).toBe(card);
    }
    expect(shown.join(',')).not.toBe(A4.grammarWords.map((w) => w.word).join(','));
    const shownCats = shown.map((w) => A4.grammarWords.find((x) => x.word === w)!.category);
    expect(noTriples(shownCats)).toBe(true);
    expect(speak).toHaveBeenCalledTimes(A4.grammarWords.length);

    // Synonym / Antonym card: one Hear pill per word, shuffled relation order
    const relations: string[] = [];
    for (let i = 0; i < A4.wordPairs.length; i++) {
      const chips = Array.from(h.host.querySelectorAll('.pair-chip')).map((c) => c.textContent!.trim());
      expect(h.host.querySelectorAll('.pair-pills [data-hear-word]')).toHaveLength(2);
      h.host.querySelector<HTMLButtonElement>(`[data-hear-word="${chips[1]}"]`)!.click();
      expect(speak).toHaveBeenLastCalledWith(chips[1], { wordHint: chips[1], rate: 0.9 });
      const pair = A4.wordPairs.find((p) => p.left === chips[0])!;
      relations.push(pair.relation);
      h.host.querySelector<HTMLButtonElement>(`[data-pair-ans="${pair.relation}"]`)!.click();
      settle();
    }
    expect(relations.join(',')).not.toBe(A4.wordPairs.map((p) => p.relation).join(','));
    expect(noTriples(relations)).toBe(true);
    expect(h.getState().dailyBoards.arena4.grammarDone).toBe(true);
    mounted.destroy?.();
  });

  it('Build-a-Bug: neutral choices, wrong segments bounce, legs only on the thorax, antennae only on the head', () => {
    const h = harness(withArena4({ grammarDone: true }));
    const mounted = mountArena4InsectDome(h.host, h.ctx);
    const checklist = () => h.host.querySelector('.insect-checklist')!.textContent!.replace(/\s+/g, ' ').trim();
    const pick = (seg: string) => h.host.querySelector<HTMLButtonElement>(`[data-bug-pick="${seg}"]`)!.click();
    const feedback = () => h.host.querySelector('.pip-strip')!;

    // Zero answer giveaways: three identical neutral buttons, no "+2 Legs" / "to Head" labels, no pink primary
    const assertNeutral = () => {
      const btns = Array.from(h.host.querySelectorAll<HTMLButtonElement>('[data-bug-pick]'));
      expect(btns).toHaveLength(3);
      expect(new Set(btns.map((b) => b.className)).size).toBe(1);
      for (const b of btns) {
        expect(b.className).not.toMatch(/primary|gold|secondary|active/);
        expect(b.textContent).not.toMatch(/\+|to Head|Legs\)|\(/);
      }
    };
    assertNeutral();
    expect(h.host.textContent).not.toContain('Thorax (+2 Legs)');
    expect(h.host.textContent).not.toContain('+ Antenna to Head');
    expect(h.host.querySelector('.bug-slot.is-next-slot')).not.toBeNull();

    // FRONT slot: a wrong segment bounces with a micro-tip, nothing snaps
    pick('abdomen');
    expect(checklist()).toContain('Body 0/3');
    expect(feedback().className).toContain('tone-warn');
    expect(feedback().textContent).toContain('front slot');
    settle(500);
    pick('head');
    expect(checklist()).toContain('Body 1/3');
    assertNeutral();
    pick('head'); // already snapped on: a gentle bounce
    expect(checklist()).toContain('Body 1/3');
    settle(500);
    pick('thorax');
    pick('abdomen');
    expect(checklist()).toContain('Body 3/3');
    expect(h.host.querySelectorAll('.bug-part.is-snapped')).toHaveLength(3);

    // Legs: never on the head or abdomen
    assertNeutral();
    expect(h.host.textContent).toContain('Where do all 6 legs connect?');
    pick('head');
    expect(checklist()).toContain('Legs 0/6');
    settle(500);
    pick('abdomen');
    expect(checklist()).toContain('Legs 0/6');
    settle(500);
    pick('thorax');
    expect(checklist()).toContain('Legs 6/6');
    expect(h.host.querySelectorAll('.bug-leg-pair')).toHaveLength(3);

    // Antennae: only on the head
    expect(h.host.textContent).toContain('Where do the 2 antennae go?');
    pick('thorax');
    expect(checklist()).toContain('Antennae 0/2');
    settle(500);
    pick('head');
    expect(checklist()).toContain('Antennae 2/2');
    expect(h.host.querySelector('.bug-antennae')).not.toBeNull();
    expect(h.getState().gems).toBe(createDefaultState().gems + 20);

    // The finished bug glows, then the animated Snow-Dome Bug Catcher glides in
    settle(800);
    expect(h.host.textContent).toContain('Snow-Dome Bug Catcher');
    expect(h.host.querySelectorAll('[data-bounce-ans]')).toHaveLength(2);
    expect(h.host.querySelector('.creature-stats')).toBeNull();
    mounted.destroy?.();
  });

  it('Build-a-Bug answer slots move around: the right segment is not pinned to one button position', () => {
    const order = ['head', 'thorax', 'abdomen', 'thorax', 'head'];
    const allPositions: number[][] = [];
    for (const day of ['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17']) {
      const h = harness({ ...withArena4({ grammarDone: true }), lastActiveDate: day });
      const mounted = mountArena4InsectDome(h.host, h.ctx);
      const positions: number[] = [];
      for (const seg of order) {
        const btns = Array.from(h.host.querySelectorAll<HTMLButtonElement>('[data-bug-pick]'));
        // Each question's choice order is itself shuffled (never Head / Thorax / Abdomen straight across)
        expect(btns.map((b) => b.dataset.bugPick).join(',')).not.toBe('head,thorax,abdomen');
        positions.push(btns.findIndex((b) => b.dataset.bugPick === seg));
        btns.find((b) => b.dataset.bugPick === seg)!.click();
      }
      allPositions.push(positions);
      mounted.destroy?.();
      document.body.innerHTML = '';
    }
    // Across questions and days the right answer lands on different buttons
    for (const positions of allPositions) expect(new Set(positions).size, positions.join(',')).toBeGreaterThan(1);
    for (let q = 0; q < order.length; q++) {
      expect(new Set(allPositions.map((p) => p[q])).size, `question ${q}`).toBeGreaterThan(1);
    }
  });

  it('Ask Pip on Build-a-Bug never names the answer and Hint 3 only closes a wrong choice (no snap)', () => {
    const h = harness(withArena4({ grammarDone: true }));
    const mounted = mountArena4InsectDome(h.host, h.ctx);
    const ask = () => h.host.querySelector<HTMLButtonElement>('[data-action="ask-pip"]')!.click();
    ask();
    expect(h.host.querySelector('.pip-strip')!.textContent).not.toMatch(/\b(head|thorax|abdomen)\b/i);
    ask();
    expect(h.host.querySelector('.bug-question')!.classList.contains('is-pip-target')).toBe(true);
    expect(h.host.querySelector('.pip-strip')!.textContent).not.toMatch(/\b(head|thorax|abdomen)\b/i);
    ask();
    const closed = h.host.querySelectorAll<HTMLButtonElement>('[data-bug-pick].is-pip-closed');
    expect(closed).toHaveLength(1);
    expect(closed[0].disabled).toBe(true);
    expect(closed[0].dataset.bugPick).not.toBe('head');
    expect(h.host.querySelector('.insect-checklist')!.textContent).toContain('0/3');

    // Pure hint contract: Hints 1 & 2 never name a segment; rescue only with 2+ decisions left
    const states = [
      { parts: new Set<string>(), legs: 0, antennae: 0 },
      { parts: new Set(['head', 'thorax', 'abdomen']), legs: 0, antennae: 0 },
      { parts: new Set(['head', 'thorax', 'abdomen']), legs: 6, antennae: 0 },
    ];
    for (const s of states) {
      const hints = insectBuildHints(s);
      expect(`${hints.strategy} ${hints.scaffold}`).not.toMatch(/\b(head|thorax|abdomen)\b/i);
      for (const seg of ['head', 'thorax', 'abdomen'] as const) {
        expect(insectMicroTip(s, seg)).not.toMatch(/\b(head|thorax|abdomen)\b/i);
      }
    }
    expect(insectRescueAllowed(states[2])).toBe(false);
    mounted.destroy?.();
  });

  it('Snow-Dome Bug Catcher: zero pre-guess stat spoilers, anatomy spotlight only after wrong guess, catch/shoo completes cleanly', () => {
    const h = harness(withArena4({ grammarDone: true }));
    const mounted = mountArena4InsectDome(h.host, h.ctx);
    for (const seg of ['head', 'thorax', 'abdomen', 'thorax', 'head']) {
      h.host.querySelector<HTMLButtonElement>(`[data-bug-pick="${seg}"]`)!.click();
    }
    settle(800);
    const seen: string[] = [];
    for (let i = 0; i < 4; i++) {
      expect(h.host.textContent).toContain(`${i + 1}/4`);
      const name = h.host.querySelector('.bouncer-creature h4')!.textContent!.trim();
      const cr = A4.creatures.find((c) => c.name === name)!;
      seen.push(cr.id);
      // Zero pre-guess stat-spoiler pills anywhere in the Bug Catcher DOM
      expect(h.host.querySelector('.creature-stats')).toBeNull();
      expect(h.host.querySelector('.stat-pill')).toBeNull();
      expect(h.host.textContent).not.toMatch(/Legs:\s*\d+/);
      expect(h.host.textContent).not.toMatch(/Body Parts:\s*\d+/);
      expect(h.host.textContent).not.toMatch(/Antennae:\s*\d+/);
      // Animated vector critter draws countable legs and does NOT light anatomy spotlight before a guess
      expect(h.host.querySelectorAll('.creature-sketch .sketch-legs polyline').length).toBeGreaterThan(0);
      expect(h.host.querySelector('.critter-svg')!.classList.contains('is-anatomy-lit')).toBe(false);
      // Neutral Catch into Dome / Shoo Impostor verdict buttons
      const btns = Array.from(h.host.querySelectorAll<HTMLButtonElement>('[data-bounce-ans]'));
      expect(new Set(btns.map((b) => b.className)).size).toBe(1);
      expect(btns[0].textContent).toContain('Catch into Dome');
      expect(btns[1].textContent).toContain('Shoo Impostor');
      if (i === 0) {
        h.host.querySelector<HTMLButtonElement>(`[data-bounce-ans="${cr.isInsect ? 'out' : 'in'}"]`)!.click();
        expect(h.host.querySelector('.bouncer-creature h4')!.textContent!.trim()).toBe(name);
        // Only AFTER a wrong guess does Pip spotlight the critter's legs/body parts (without spoiling the verdict)
        expect(h.host.querySelector('.critter-svg')!.classList.contains('is-anatomy-lit')).toBe(true);
        expect(h.host.querySelector('.pip-strip')!.textContent).not.toMatch(/\bnot an insect\b|\bis an insect\b/i);
        expect(h.host.querySelector('.pip-strip')!.textContent).not.toMatch(/Legs:\s*\d+|Body Parts:\s*\d+/);
        settle(500);
      }
      h.host.querySelector<HTMLButtonElement>(`[data-bounce-ans="${cr.isInsect ? 'in' : 'out'}"]`)!.click();
      expect(h.host.querySelector('.pip-strip')!.textContent).toContain(cr.fact.slice(0, 20));
      settle(800);
    }
    const kinds = seen.map((id) => A4.creatures.find((c) => c.id === id)!.isInsect);
    expect(kinds.filter(Boolean)).toHaveLength(2);
    expect(h.getState().dailyBoards.arena4.insectDone).toBe(true);
    expect(h.host.textContent).toContain('Certified Snow-Dome Entomologist');
    expect(h.host.querySelector('[data-goto-stage="3"]')).not.toBeNull();
    mounted.destroy?.();
  });
});
