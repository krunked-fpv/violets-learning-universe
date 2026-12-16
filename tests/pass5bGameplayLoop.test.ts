// @ts-expect-error @types/node is not installed; Vitest executes tests under Node
import fs from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sfx } from '../src/audio/sfx';
import { mountArena1AnvilForge } from '../src/arenas/Arena1AnvilForge';
import { TIME_ENTRY_PLACEHOLDER, mountArena2ClockMarket } from '../src/arenas/Arena2ClockMarket';
import { mountArena5CozyCabin } from '../src/arenas/Arena5CozyCabin';
import {
  amPmHints,
  biggestFittingCoin,
  clockReadHints,
  clockSetHints,
  coinHints,
  creatureHints,
  expandedHints,
  factHints,
  findClueSentence,
  forgeHints,
  grammarFrames,
  grammarHints,
  insectBuildHints,
  insectRescueAllowed,
  letterSkeleton,
  numberLineHints,
  oreSorterHints,
  pairHints,
  ppwHints,
  readingHints,
  timeStoryHints,
  wrongChoiceToClose,
  type ExpandedStepKey,
} from '../src/arenas/pipHints';
import type { ArenaHostContext } from '../src/arenas/types';
import { createDefaultState, sanitizeState, tryAwardArenaStar, type UniverseState } from '../src/state/storage';
import { decodeSyncCode, encodeSyncCode } from '../src/state/syncCode';
import { PipBridgeNudge, STATION_NAMES, pipBridgeNudge, shouldShowPipNudge } from '../src/ui/PipBridgeNudge';
import {
  PIP_IDLE_NUDGE_MS,
  PipHintLadder,
  attachPipCoach,
  pipHintText,
  renderPipStrip,
  type PipHints,
} from '../src/ui/PipCoach';
import {
  BLUEPRINTS,
  BLUEPRINT_GEM_BONUS,
  BUILD_PLAN_IDS,
  blueprintProgress,
  evaluateBlueprintPlacement,
  isSlotSupported,
  resolvePlacementType,
  unfilledBlueprintSlots,
  validateBlueprint,
} from '../src/world/blueprints';
import { CARTRIDGE_2026_12_14 } from '../src/weeks/2026-12-14';

const CART = CARTRIDGE_2026_12_14;
const WORDS = CART.spellingWords;
const REQUIRED = WORDS.map((w) => w.word);
const CSS: string = fs.readFileSync('src/styles/main.css', 'utf8');

const pad2 = (n: number): string => String(n).padStart(2, '0');
const hasToken = (text: string, token: string | number): boolean =>
  new RegExp(`(^|[^0-9A-Za-z])${String(token).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^0-9A-Za-z]|$)`, 'i').test(text);
/** Hints 1 & 2 are the non-spoiler rungs: neither may contain any of `answers`. */
function expectNoLeak(h: PipHints, answers: readonly (string | number)[], label: string): void {
  for (const text of [h.strategy, h.scaffold]) {
    for (const a of answers) expect(hasToken(text, a), `${label}: "${text}" leaks "${a}"`).toBe(false);
  }
}

// ---------------------------------------------------------------------------
// Arena harness (same contract as Pass 4)
// ---------------------------------------------------------------------------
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

function withBoards(patch: Partial<UniverseState['dailyBoards']>): UniverseState {
  const base = createDefaultState();
  return { ...base, dailyBoards: { ...base.dailyBoards, ...patch } };
}

const key = (k: string) => window.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }));
const settle = (ms = 1600) => vi.advanceTimersByTime(ms);
const pill = (host: HTMLElement) => host.querySelector<HTMLButtonElement>('[data-action="ask-pip"]');
const pipLevel = (host: HTMLElement) => Number(pill(host)?.dataset.pipLevel ?? NaN);
const stripText = (host: HTMLElement) => host.querySelector('.pip-strip .pip-strip-text')?.textContent ?? '';
const askPip = (host: HTMLElement) => {
  pill(host)!.click();
  settle(400);
};

// ---------------------------------------------------------------------------
// 1. Builder's Wing Ghost Blueprints
// ---------------------------------------------------------------------------
describe('Pass 5B Ghost Blueprints (Builder\'s Wing)', () => {
  it('offers Free Build plus three sculpted blueprints of ~18 / ~22 / ~20 valid, unique slots', () => {
    expect(BUILD_PLAN_IDS).toEqual(['free', 'snow_fort', 'crystal_pet_house', 'rainbow_heart_arch']);
    expect(BLUEPRINTS.snow_fort.label).toBe("Pip's Snow-Fort");
    expect(BLUEPRINTS.snow_fort.slots).toHaveLength(18);
    expect(BLUEPRINTS.crystal_pet_house.slots).toHaveLength(22);
    expect(BLUEPRINTS.rainbow_heart_arch.slots).toHaveLength(20);
    for (const bp of Object.values(BLUEPRINTS)) {
      expect(validateBlueprint(bp), bp.id).toBe(true);
      // Every slot is buildable bottom-up: it rests on the deck or on another blueprint slot
      for (const s of bp.slots) {
        const below = bp.slots.some((o) => o.x === s.x && o.z === s.z && o.y === s.y - 1);
        const beside = bp.slots.some((o) => o.y === s.y && Math.abs(o.x - s.x) + Math.abs(o.z - s.z) === 1);
        expect(s.y === 0 || below || beside, `${bp.id} floating slot ${s.x},${s.y},${s.z}`).toBe(true);
      }
    }
    expect(blueprintProgress('free', [])).toBeNull();
    expect(unfilledBlueprintSlots('free', [])).toEqual([]);
  });

  it('snaps a placement inside a glowing slot to the blueprint colour (and keeps her pick elsewhere)', () => {
    const slot = BLUEPRINTS.snow_fort.slots.find((s) => s.type === 'fairy_lantern')!;
    expect(resolvePlacementType('snow_fort', slot, 'pink_heart')).toEqual({ type: 'fairy_lantern', snapped: true });
    expect(resolvePlacementType('snow_fort', { x: 0, y: 0, z: 0 }, 'pink_heart')).toEqual({ type: 'pink_heart', snapped: false });
    expect(resolvePlacementType('free', slot, 'pink_heart')).toEqual({ type: 'pink_heart', snapped: false });
  });

  it('counts live progress (6 / 18) and only lets supported holograms be tapped directly', () => {
    const slots = BLUEPRINTS.snow_fort.slots;
    const ground = slots.filter((s) => s.y === 0).slice(0, 6);
    expect(blueprintProgress('snow_fort', ground)).toEqual({ filled: 6, total: 18, complete: false });
    expect(unfilledBlueprintSlots('snow_fort', ground)).toHaveLength(12);
    // An off-blueprint block never counts toward progress
    expect(blueprintProgress('snow_fort', [...ground, { x: 0, y: 0, z: 0, type: 'amethyst' }])!.filled).toBe(6);
    const upper = slots.find((s) => s.y === 1)!;
    expect(isSlotSupported(upper, [])).toBe(false);
    expect(isSlotSupported(upper, [{ ...upper, y: 0 }])).toBe(true);
    expect(isSlotSupported(slots[0], [])).toBe(true);
  });

  it('fires the completion fanfare once and awards the +15 Gem Builder Bonus exactly once per blueprint', () => {
    expect(BLUEPRINT_GEM_BONUS).toBe(15);
    const slots = BLUEPRINTS.snow_fort.slots;
    const before = slots.slice(0, -1);
    const last = slots[slots.length - 1];
    const after = [...before, last];

    const first = evaluateBlueprintPlacement('snow_fort', before, after, last, []);
    expect(first).toMatchObject({ snapped: true, justCompleted: true, awardBonus: true });
    expect(first.progress).toEqual({ filled: 18, total: 18, complete: true });

    // Rebuilt later after mining one block: fanfare again, but never a second bonus
    const again = evaluateBlueprintPlacement('snow_fort', before, after, last, ['snow_fort']);
    expect(again).toMatchObject({ justCompleted: true, awardBonus: false });

    // A mid-build snap is not a completion
    const mid = evaluateBlueprintPlacement('snow_fort', slots.slice(0, 3), slots.slice(0, 4), slots[3], []);
    expect(mid).toMatchObject({ snapped: true, justCompleted: false, awardBonus: false });
  });

  it('persists the chosen plan and earned blueprint badges in Path A state + sync codes (sanitized)', () => {
    const fresh = createDefaultState();
    expect(fresh.buildPlan).toBe('free');
    expect(fresh.blueprintsCompleted).toEqual([]);

    const dirty = sanitizeState({
      ...fresh,
      buildPlan: 'moon_base',
      blueprintsCompleted: ['snow_fort', 'snow_fort', 'evil', 42, 'rainbow_heart_arch'],
    });
    expect(dirty.buildPlan).toBe('free');
    expect(dirty.blueprintsCompleted).toEqual(['snow_fort', 'rainbow_heart_arch']);

    const chosen: UniverseState = { ...fresh, buildPlan: 'crystal_pet_house', blueprintsCompleted: ['snow_fort'] };
    expect(sanitizeState(JSON.parse(JSON.stringify(chosen))).buildPlan).toBe('crystal_pet_house');
    const decoded = decodeSyncCode(encodeSyncCode(chosen));
    expect(decoded.ok).toBe(true);
    if (decoded.ok) {
      expect(decoded.state.buildPlan).toBe('crystal_pet_house');
      expect(decoded.state.blueprintsCompleted).toEqual(['snow_fort']);
    }
  });

  it('styles the plan picker + fuel nudge as 48px targets and keeps them still under reduced motion', () => {
    expect(CSS).toMatch(/\.plan-pill::before\s*\{[^}]*var\(--hit\)/);
    expect(CSS).toMatch(/\.plan-fuel-nudge\s*\{[^}]*min-height:\s*var\(--hit\)/);
    expect(CSS).toMatch(/prefers-reduced-motion: reduce\)\s*\{\s*\.ask-pip-pill\.is-nudging,\s*\.plan-fuel-nudge\s*\{\s*animation:\s*none/);
  });
});

// ---------------------------------------------------------------------------
// 2. "Ask Pip" ladder
// ---------------------------------------------------------------------------
describe('Pass 5B "Ask Pip" hint ladder (pure)', () => {
  const hints: PipHints = { strategy: 'S', scaffold: 'V', rescue: 'R' };

  it('climbs 1 → 2 → 3, stays on 3, and resets on the next prompt', () => {
    const ladder = new PipHintLadder(() => 0);
    expect(ladder.ask()).toBe(0); // no prompt yet: nothing to climb
    expect(ladder.setPrompt('forge-0')).toBe(true);
    expect(ladder.setPrompt('forge-0')).toBe(false); // same prompt = no reset
    expect([ladder.ask(), ladder.ask(), ladder.ask(), ladder.ask()]).toEqual([1, 2, 3, 3]);
    expect(pipHintText(hints, 1)).toBe('S');
    expect(pipHintText(hints, 2)).toBe('V');
    expect(pipHintText(hints, 3)).toBe('R');
    expect(pipHintText(hints, 0)).toBe('');
    expect(ladder.setPrompt('forge-1')).toBe(true);
    expect(ladder.level).toBe(0);
    expect(ladder.isShowing).toBe(false);
  });

  it('gives the soft golden nudge after 2 misses or ~18s idle — never once all 3 clues are out', () => {
    let now = 0;
    const ladder = new PipHintLadder(() => now);
    ladder.setPrompt('fact-0');
    expect(ladder.shouldNudge()).toBe(false);
    ladder.recordMiss();
    expect(ladder.shouldNudge()).toBe(false);
    ladder.recordMiss();
    expect(ladder.shouldNudge()).toBe(true);
    ladder.ask(); // asking clears the miss streak
    expect(ladder.shouldNudge()).toBe(false);

    now += PIP_IDLE_NUDGE_MS - 1;
    expect(ladder.shouldNudge()).toBe(false);
    now += 1;
    expect(PIP_IDLE_NUDGE_MS).toBe(18_000);
    expect(ladder.shouldNudge()).toBe(true);
    ladder.recordInput();
    expect(ladder.shouldNudge()).toBe(false);

    ladder.ask();
    ladder.ask();
    now += 60_000;
    expect(ladder.level).toBe(3);
    expect(ladder.shouldNudge()).toBe(false);
  });

  it('renders the hint inline in the existing strip (same row) with a "Tiny clue?" label while nudging', () => {
    let now = 0;
    const ladder = new PipHintLadder(() => now);
    ladder.setPrompt('p');
    const plain = renderPipStrip({ message: 'Keep going!', tone: 'neutral', ladder, hints });
    expect(plain).toContain('Keep going!');
    expect(plain).toContain('data-action="ask-pip"');
    expect(plain).toContain('Ask Pip');
    now = PIP_IDLE_NUDGE_MS;
    const nudging = renderPipStrip({ message: 'Keep going!', tone: 'neutral', ladder, hints });
    expect(nudging).toContain('is-nudging');
    expect(nudging).toContain('Tiny clue?');
    ladder.ask();
    const shown = renderPipStrip({ message: 'Keep going!', tone: 'neutral', ladder, hints });
    expect(shown).toContain('tone-pip');
    expect(shown).toContain('Clue 1/3');
    expect(shown).not.toContain('Keep going!');
    // Views with no prompt keep the plain banner (no pill)
    expect(renderPipStrip({ message: 'Done', tone: 'good', ladder, hints: null })).not.toContain('ask-pip');
  });

  it('attachPipCoach re-renders only when the nudge flips, and any tap restarts the idle clock', () => {
    vi.useFakeTimers();
    try {
      let now = 0;
      const root = document.createElement('div');
      const onChange = vi.fn();
      const coach = attachPipCoach(root, onChange, { now: () => now, heartbeatMs: 1000 });
      coach.ladder.setPrompt('x');
      vi.advanceTimersByTime(5000);
      expect(onChange).not.toHaveBeenCalled();
      now = PIP_IDLE_NUDGE_MS + 10;
      vi.advanceTimersByTime(1000);
      expect(onChange).toHaveBeenCalledTimes(1);
      vi.advanceTimersByTime(5000);
      expect(onChange).toHaveBeenCalledTimes(1); // no re-render while nothing changes (zero blink)
      root.dispatchEvent(new Event('pointerdown'));
      vi.advanceTimersByTime(1);
      expect(onChange).toHaveBeenCalledTimes(2); // nudge cleared by her tap
      coach.destroy();
      now += 100_000;
      vi.advanceTimersByTime(5000);
      expect(onChange).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('styles the pill as a 48px target and never adds a new row', () => {
    expect(CSS).toMatch(/\.ask-pip-pill::before\s*\{[^}]*var\(--hit\)/);
    expect(CSS).toMatch(/\.feedback-banner\.pip-strip\s*\{[^}]*display:\s*flex/);
    expect(CSS).toMatch(/\.stage-footer \.feedback-banner\.pip-strip\s*\{\s*margin:\s*0/);
  });
});

describe('Pass 5B "Ask Pip" never spoils: Hints 1 & 2 hold no answer for any prompt this week', () => {
  it('Arena 1: no spelling word in Forge clues, no hopper name in Ore Sorter clues, skeleton shows zero letters', () => {
    for (const w of WORDS) {
      expectNoLeak(forgeHints(w), [w.word], `forge ${w.word}`);
      const sorter = oreSorterHints(w);
      for (const t of [sorter.strategy, sorter.scaffold]) {
        // The hoppers are labelled AU / AW / AUGH: Pip only ever says the /aw/ sound, never a spelling team
        expect(/\b(AU|AW|AUGH)\b/.test(t.replace(/\/aw\//g, '')), `${w.word}: ${t}`).toBe(false);
        expect(hasToken(t, 'augh'), `${w.word}: ${t}`).toBe(false);
      }
      const skel = letterSkeleton(w);
      expect(skel).toHaveLength(w.word.length);
      expect(skel.filter((s) => s.team)).toHaveLength(w.pattern.length);
      expect(JSON.stringify(skel)).not.toMatch(/"[a-z]"/);
      expect(forgeHints(w).rescue).not.toContain(w.word);
    }
  });

  it('Arena 2: no clock time, AM/PM, elapsed answer or coin total', () => {
    const a2 = CART.arena2;
    for (const c of a2.readClocks) expectNoLeak(clockReadHints(), [`${c.hour}:${pad2(c.minute)}`, `:${pad2(c.minute)}`], `read ${c.id}`);
    for (const c of a2.setClocks) expectNoLeak(clockSetHints(), [`${c.targetHour}:${pad2(c.targetMinute)}`], `set ${c.id}`);
    for (const s of a2.amPmStories) expectNoLeak(amPmHints(), ['AM', 'PM', 'a.m.', 'p.m.'], `ampm ${s.id}`);
    for (const p of a2.timeStories) {
      const h = timeStoryHints(p);
      expectNoLeak(h, [`${p.answerHour}:${pad2(p.answerMinute)}`], `story ${p.id}`);
      expect(hasToken(h.rescue, `${p.answerHour}:${pad2(p.answerMinute)}`)).toBe(false);
    }
    for (const c of a2.coinChallenges) expectNoLeak(coinHints(), [c.targetCents, `${c.targetCents}¢`], `coin ${c.id}`);
    expect(biggestFittingCoin(41, 0)).toBe(25);
    expect(biggestFittingCoin(41, 25)).toBe(10);
    expect(biggestFittingCoin(41, 40)).toBe(1);
    expect(biggestFittingCoin(41, 41)).toBeNull();
  });

  it('Arena 3: no fact answer, no expanded-form step answer, no Part-Part-Whole or number-line result', () => {
    const a3 = CART.arena3;
    for (const f of a3.flashcards) {
      const h = factHints(f);
      expectNoLeak(h, [f.answer], `fact ${f.id}`);
      expect(hasToken(h.rescue, f.answer), `fact ${f.id} rescue`).toBe(false);
    }
    for (const p of a3.expandedProblems) {
      const aT = Math.floor(p.a / 10) * 10;
      const bT = Math.floor(p.b / 10) * 10;
      const expected: Record<ExpandedStepKey, number | null> = {
        'split-a-tens': aT,
        'split-a-ones': p.a % 10,
        'shatter-a': null,
        'split-b-tens': bT,
        'split-b-ones': p.b % 10,
        'shatter-b': null,
        'sum-tens': aT + bT,
        'sum-ones': (p.a % 10) + (p.b % 10),
        bundle: null,
        'final-sum': p.a + p.b,
      };
      for (const [step, answer] of Object.entries(expected) as [ExpandedStepKey, number | null][]) {
        if (answer === null) continue;
        for (const bundled of [false, true]) {
          const h = expandedHints(p, step, bundled);
          expectNoLeak(h, [answer], `${p.id} ${step}`);
          if (step === 'sum-tens' || step === 'sum-ones' || step === 'final-sum') {
            expect(hasToken(h.rescue, answer), `${p.id} ${step} rescue gives only a first step`).toBe(false);
          }
        }
      }
    }
    for (const st of a3.storyProblems) {
      expectNoLeak(ppwHints(st), [st.whole, st.part1, st.part2, st.targetAnswer], `ppw ${st.id}`);
      const nl = numberLineHints(st, st.startValue);
      expectNoLeak(nl, [st.targetAnswer], `nl ${st.id}`);
      expect(hasToken(nl.rescue, st.targetAnswer), `nl ${st.id} rescue`).toBe(false);
    }
  });

  it('Arena 4: no word class, twin/opposite verdict or insect verdict — and Pip never makes the winning snap', () => {
    const a4 = CART.arena4;
    for (const w of a4.grammarWords) {
      expectNoLeak(grammarHints(w), ['noun', 'verb', 'adjective', 'nouns', 'verbs', 'adjectives'], `gram ${w.word}`);
      expect(grammarFrames(w).join(' ')).not.toMatch(/noun|verb|adjective/i);
    }
    for (const p of a4.wordPairs) expectNoLeak(pairHints(p), ['synonym', 'antonym', 'synonyms', 'antonyms'], `pair ${p.id}`);
    for (const cr of a4.creatures) {
      const h = creatureHints(cr);
      for (const t of [h.strategy, h.scaffold, h.rescue]) {
        // The answer is the insect yes/no verdict (body parts and legs are printed on the scan card itself)
        expect(t, `creature ${cr.id}`).not.toMatch(/\b(is|isn't|is not|not) an? insect\b|\bnot insect\b/i);
        expect(hasToken(t, cr.name), `creature ${cr.id} names the creature in a verdict`).toBe(false);
      }
    }
    const oneLeft = { parts: new Set(['head', 'thorax', 'abdomen']), legs: 6, antennae: 1 };
    expect(insectRescueAllowed(oneLeft)).toBe(false);
    expect(insectBuildHints(oneLeft).rescue).toMatch(/you get to finish/);
    expect(insectRescueAllowed({ parts: new Set(), legs: 0, antennae: 0 })).toBe(true);
  });

  it('Arena 5: no correct reading choice in Hints 1 & 2, a clue sentence for every question, and Hint 3 closes a wrong one', () => {
    for (const p of CART.arena5.passages) {
      for (const q of p.questions) {
        expectNoLeak(readingHints(), [q.choices[q.correctIndex]], `${p.id}/${q.id}`);
        const clue = findClueSentence(p, q.id);
        expect(clue, `${p.id}/${q.id}`).not.toBeNull();
        expect(p.paragraphs[clue!.paragraph]).toContain(clue!.text);
        const closed = wrongChoiceToClose(q.correctIndex, q.choices.length, 3);
        expect(closed).not.toBe(q.correctIndex);
        expect(closed).toBeGreaterThanOrEqual(0);
      }
    }
  });
});

describe('Pass 5B "Ask Pip" inside the Arenas (DOM, zero penalty, in-place)', () => {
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

  it('Arena 1 Boss Forge: whisper → letter boxes → first letter only, then resets on the next word (gems untouched)', () => {
    const { host, ctx, getState } = harness(
      withBoards({ arena1: { soundboardTapped: REQUIRED, sorterDone: true, forgeDone: false } }),
    );
    const arena = mountArena1AnvilForge(host, ctx);
    const gems = getState().gems;
    expect(host.textContent).toContain('Cold Keyboard Boss Forge');
    const strip = host.querySelector('.pip-strip');
    expect(pipLevel(host)).toBe(0);

    askPip(host);
    expect(pipLevel(host)).toBe(1);
    expect(stripText(host)).toContain('Clue 1/3');
    expect(stripText(host)).not.toContain('pause');
    expect(host.querySelector('.letter-skeleton')).toBeNull();

    askPip(host);
    expect(pipLevel(host)).toBe(2);
    const boxes = host.querySelectorAll('.cold-type-display .skel-box');
    expect(boxes).toHaveLength(5);
    expect(host.querySelectorAll('.cold-type-display .skel-box.is-team')).toHaveLength(2);
    expect(host.querySelector('.cold-type-display')!.textContent!.replace(/\s/g, '')).toBe('');
    expect(stripText(host)).not.toContain('pause');

    askPip(host);
    expect(pipLevel(host)).toBe(3);
    const filled = host.querySelectorAll('.cold-type-display .skel-box.is-filled');
    expect(filled).toHaveLength(1);
    expect(filled[0].textContent!.trim()).toBe('p');
    expect(host.querySelector('.pip-strip')).toBe(strip); // patched in place: zero blink

    for (const ch of 'ause') key(ch);
    key('Enter');
    settle(2400);
    expect(pipLevel(host)).toBe(0); // next word → fresh ladder
    expect(stripText(host)).not.toContain('Clue');
    // Rescued card earns no gems now; it returns 2 turns later for a hint-free solo try
    expect(getState().gems).toBe(gems);
    expect(host.textContent).toMatch(/Remaining:\s*10/);
    arena.destroy?.();
  });

  it('Arena 1: two misses on the same word light the golden "Tiny clue?" pulse', () => {
    const { host, ctx } = harness(withBoards({ arena1: { soundboardTapped: REQUIRED, sorterDone: true, forgeDone: false } }));
    const arena = mountArena1AnvilForge(host, ctx);
    expect(pill(host)!.classList.contains('is-nudging')).toBe(false);
    for (let i = 0; i < 2; i++) {
      key('x');
      key('Enter');
      settle(1600);
      key('Escape');
    }
    expect(pill(host)!.classList.contains('is-nudging')).toBe(true);
    expect(pill(host)!.textContent).toContain('Tiny clue?');
    arena.destroy?.();
  });

  it('Arena 2: neutral H:MM placeholder (no 4:15 / 2:25 spoilers), 5-minute ring on Hint 2, hour only on Hint 3', () => {
    expect(TIME_ENTRY_PLACEHOLDER).toBe('H:MM');
    const src: string = fs.readFileSync('src/arenas/Arena2ClockMarket.ts', 'utf8');
    expect(src).not.toMatch(/like\s+\d{1,2}:\d{2}/);
    expect(src).not.toMatch(/placeholder:\s*['"`]\d{1,2}:\d{2}/);
    expect(src).not.toContain("'2:25'");

    const { host, ctx } = harness(createDefaultState());
    const arena = mountArena2ClockMarket(host, ctx);
    const first = CART.arena2.readClocks[0];
    const answer = `${first.hour}:${pad2(first.minute)}`;
    const placeholders = [...host.querySelectorAll('.keypad-placeholder')].map((e) => e.textContent);
    expect(placeholders.length).toBeGreaterThan(0);
    expect(placeholders.every((p) => p === 'H:MM')).toBe(true);
    expect(host.textContent).not.toContain(answer);
    expect(host.querySelector('.studio-head')!.textContent).toContain('H:MM');

    askPip(host);
    askPip(host);
    expect(pipLevel(host)).toBe(2);
    expect(host.querySelector('svg.has-pip-ring')).not.toBeNull();
    expect(host.textContent).not.toContain(answer);

    askPip(host);
    const display = host.querySelector('[data-role="display"]')!.textContent!.trim();
    expect(display).toBe(`${first.hour}:`);
    arena.destroy?.();
  });

  it('Arena 5: Hint 2 highlights one clue sentence, Hint 3 closes one wrong choice (never the right one)', () => {
    const { host, ctx } = harness(createDefaultState());
    const arena = mountArena5CozyCabin(host, ctx);
    askPip(host);
    askPip(host);
    expect(host.querySelectorAll('mark.pip-clue-sentence')).toHaveLength(1);
    askPip(host);
    const closed = host.querySelectorAll('[data-q-id].is-pip-closed');
    expect(closed).toHaveLength(1);
    expect((closed[0] as HTMLButtonElement).disabled).toBe(true);
    const p = CART.arena5.passages[0];
    const q = p.questions[0];
    expect(closed[0].textContent).not.toContain(q.choices[q.correctIndex]);
    arena.destroy?.();
  });
});

// ---------------------------------------------------------------------------
// 3. Pip Bridge-Span nudge
// ---------------------------------------------------------------------------
describe('Pass 5B Pip Bridge-Span nudge (1 line above the Hub dock)', () => {
  it('points at the next unbuilt span and its Station, then celebrates 5/5', () => {
    expect(STATION_NAMES).toEqual({ 1: 'Spelling Forge', 2: 'Clock & Coin Market', 3: 'Number Quarry', 4: 'Insect Dome', 5: 'Cozy Cabin' });
    expect(pipBridgeNudge([])).toEqual({
      line: 'Bridge Span #1 is waiting! Tap Spelling Forge to wake it up (+25 blocks).',
      arenaIndex: 1,
      builtCount: 0,
    });
    expect(pipBridgeNudge([1, 2]).line).toBe('Bridge Span #3 is waiting! Tap Number Quarry to wake it up (+25 blocks).');
    expect(pipBridgeNudge([2, 3, 1, 5]).arenaIndex).toBe(4); // any earning order
    expect(pipBridgeNudge([1, 2, 3, 4, 5])).toEqual({
      line: 'All 5 Bridge Spans glowing! Your Crown Vault & 30+ Min Creative Time are unlocked!',
      arenaIndex: null,
      builtCount: 5,
    });
  });

  it('hides in Build Mode, Focus Arenas, Drawers and while the camera is busy (1st person, swoops)', () => {
    const calm = { buildMode: false, focusMode: false, overlayOpen: false, cameraBusy: false };
    expect(shouldShowPipNudge(calm)).toBe(true);
    for (const k of Object.keys(calm) as (keyof typeof calm)[]) expect(shouldShowPipNudge({ ...calm, [k]: true }), k).toBe(false);
    expect(CSS).toMatch(/#app\.focus-mode \.pip-bridge-nudge/);
    expect(CSS).toMatch(/#app\.overlay-open \.pip-bridge-nudge/);
    expect(CSS).toMatch(/\.pip-bridge-nudge::before\s*\{[^}]*var\(--hit\)/);
  });

  it('is one persistent button patched in place; a click hands over the target Station', () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const onActivate = vi.fn();
    const nudge = new PipBridgeNudge(host, onActivate);
    nudge.update([1], true);
    const el = host.querySelector<HTMLButtonElement>('#pip-bridge-nudge')!;
    expect(el.textContent).toContain('Pip:');
    expect(el.textContent).toContain('Bridge Span #2 is waiting! Tap Clock & Coin Market');
    expect(el.dataset.span).toBe('2');
    expect(el.hidden).toBe(false);
    el.click();
    expect(onActivate).toHaveBeenCalledWith(expect.objectContaining({ arenaIndex: 2 }));

    nudge.update([1, 2, 3, 4, 5], false);
    expect(host.querySelector('#pip-bridge-nudge')).toBe(el);
    expect(el.hidden).toBe(true);
    expect(el.classList.contains('is-complete')).toBe(true);
    expect(el.textContent).toContain('All 5 Bridge Spans glowing!');
    nudge.dispose();
    expect(host.querySelector('#pip-bridge-nudge')).toBeNull();
  });
});
