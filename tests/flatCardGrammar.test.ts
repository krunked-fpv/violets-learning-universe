// @ts-expect-error @types/node is not installed; Vitest executes tests under Node
import fs from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sfx } from '../src/audio/sfx';
import { mountArena0Launchpad } from '../src/arenas/Arena0Launchpad';
import { mountArena1AnvilForge } from '../src/arenas/Arena1AnvilForge';
import { mountArena2ClockMarket } from '../src/arenas/Arena2ClockMarket';
import { expandedNotebookLines, mountArena3NumberQuarry } from '../src/arenas/Arena3NumberQuarry';
import { mountArena4InsectDome } from '../src/arenas/Arena4InsectDome';
import { mountArena5CozyCabin } from '../src/arenas/Arena5CozyCabin';
import { boldNumbers, liveAnswerSlot, splitStoryQuestion } from '../src/arenas/studioKit';
import type { ArenaHostContext, MountedArena } from '../src/arenas/types';
import { createDefaultState, type UniverseState } from '../src/state/storage';
import { createTouchKeypad, mirrorLiveAnswer } from '../src/ui/TouchKeypad';
import { CARTRIDGE_2026_12_14 as CART } from '../src/weeks/2026-12-14';
import type { WeeklyCartridge } from '../src/weeks/types';

const REQUIRED = CART.spellingWords.map((w) => w.word);

function harness(initial: UniverseState, cartridge: WeeklyCartridge = CART) {
  let state = initial;
  const host = document.createElement('div');
  document.body.appendChild(host);
  const ctx: ArenaHostContext = {
    cartridge,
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

/** Sum of a `12 + 34 + 5` expression (digits and pluses only). */
const sumOf = (expr: string): number => expr.split('+').reduce((acc, n) => acc + Number(n.trim()), 0);

/** Every fully-numeric `x + y = z` / `x + y = z + w` / `n = t + o` in `text` must be TRUE. */
function falseEquations(text: string): string[] {
  const bad: string[] = [];
  const re = /(\d+(?:\s*\+\s*\d+)*)\s*=\s*(\d+(?:\s*\+\s*\d+)*)/g;
  for (const m of text.matchAll(re)) {
    const end = (m.index ?? 0) + m[0].length;
    // Skip partial frames like `56 = 50 + ?` (an answer box still open on either side)
    if (/^\s*\+/.test(text.slice(end)) || /\+\s*$/.test(text.slice(0, m.index))) continue;
    if (sumOf(m[1]) !== sumOf(m[2])) bad.push(m[0]);
  }
  return bad;
}

describe('Flat card grammar — TRUE expanded-form math (never `50 + 20 = 80` or `6 + 7 = 3`)', () => {
  it('the notebook keeps 50 + 20 = 70 and 6 + 7 = 13 truthful before AND after bundling, with an honest bridge', () => {
    const before = expandedNotebookLines(56, 27, { tensSumDone: true, onesSumDone: true, bundled: false });
    expect(before.map((l) => l.math)).toEqual(['50 + 20 = 70', '6 + 7 = 13']);

    const after = expandedNotebookLines(56, 27, { tensSumDone: true, onesSumDone: true, bundled: true });
    expect(after.map((l) => l.math)).toEqual(['50 + 20 = 70', '6 + 7 = 13', '70 + 13 = 80 + 3']);

    const all = [...before, ...after].map((l) => l.math).join(' | ');
    expect(all).not.toMatch(/50 \+ 20 = 80/);
    expect(all).not.toMatch(/6 \+ 7 = 3(?!\d)/);
    expect(all).not.toMatch(/\(was \d+\)|bundled\)/);
  });

  it('every line is a true equation for every 2-digit pair, in every notebook state', () => {
    for (let a = 10; a <= 99; a++) {
      for (let b = 10; b <= 99; b++) {
        for (const bundled of [false, true]) {
          const lines = expandedNotebookLines(a, b, { tensSumDone: true, onesSumDone: true, bundled });
          for (const line of lines) {
            const [lhs, rhs] = line.math.split('=');
            expect(sumOf(lhs), `${a}+${b}: ${line.math}`).toBe(sumOf(rhs));
          }
          // A bridge only ever appears when 10+ ones really were traded
          const hasBridge = lines.some((l) => l.key === 'bridge');
          expect(hasBridge).toBe(bundled && (a % 10) + (b % 10) >= 10);
        }
      }
    }
  });

  describe('DOM walk: 56 + 27 from split to total', () => {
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

    const cart56: WeeklyCartridge = {
      ...CART,
      arena3: {
        ...CART.arena3,
        expandedProblems: [{ id: 'ex56', a: 56, b: 27, guidedModel: false, story: 'Your Turn: Split 56 and 27!' }],
      },
    };

    it('shows only true math at every step, a calm 56 + 27 goal pill, and ONE active step line with the only answer box', () => {
      const h = harness(withBoards({ arena3: { flashcardsDone: true, expandedDone: false, numberLineDone: false } }), cart56);
      const mounted: MountedArena = mountArena3NumberQuarry(h.host, h.ctx);
      const card = () => h.host.querySelector<HTMLElement>('[data-exp-step]')!;
      const step = () => card().dataset.expStep;
      const kicker = () => h.host.querySelector('.exp-kicker')!.textContent!.trim();
      const goal = () => h.host.querySelector('.exp-goal-pill')!.textContent!.replace(/\s+/g, ' ').trim();
      const active = () => h.host.querySelector('.exp-active-slot')!.textContent!.replace(/\s+/g, ' ').trim();
      const type = (digits: string) => {
        for (const ch of digits) h.host.querySelector<HTMLButtonElement>(`.touch-keypad [data-key="${ch}"]`)!.click();
      };
      const submit = (digits: string) => {
        type(digits);
        h.host.querySelector<HTMLButtonElement>('.touch-keypad [data-key="submit"]')!.click();
        vi.advanceTimersByTime(400);
      };
      const mathTexts = () =>
        [...h.host.querySelectorAll('.exp-goal-pill, .math-hero-equation, .split-equation-tag, .tally-math, .feedback-banner')]
          .map((el) => el.textContent!.replace(/\s+/g, ' ').trim())
          .join(' | ');
      const assertTruth = () => {
        const text = mathTexts();
        expect(falseEquations(text), text).toEqual([]);
        expect(h.host.textContent).not.toMatch(/50 \+ 20 = 80/);
        expect(h.host.textContent).not.toMatch(/6 \+ 7 = 3(?!\d)/);
        // Never two answer boxes: at most ONE `[ ? ]` on screen at any step
        expect(h.host.querySelectorAll('.math-hero-answer').length).toBeLessThanOrEqual(1);
        expect(h.host.querySelectorAll('[data-role="live-answer"]').length).toBeLessThanOrEqual(1);
        expect(h.host.querySelector('.exp-goal-pill .math-hero-answer, .exp-goal-pill [data-role="live-answer"]')).toBeNull();
      };

      // No duplicate whisper: one keypad, no tiny label, no 2nd readout (the active step holds the answer)
      expect(h.host.querySelectorAll('.touch-keypad.has-external-display')).toHaveLength(1);
      expect(h.host.querySelector('.keypad-label')).toBeNull();
      // The old wordy story line never sits on the card (it contradicted later steps)
      expect(h.host.textContent).not.toContain('Split 56 and 27');
      expect(goal()).toBe('Solve: 56 + 27');

      const walk: Array<[string, string, string, string | null]> = [
        ['split-a-tens', 'Split 56 into Tens & Ones', '56 = ? +', '50'],
        ['split-a-ones', 'Split 56 into Tens & Ones', '56 = 50 + ?', '6'],
        ['shatter-a', 'Break Apart 56', 'Tap the 56 block', null],
        ['split-b-tens', 'Split 27 into Tens & Ones', '27 = ? +', '20'],
        ['split-b-ones', 'Split 27 into Tens & Ones', '27 = 20 + ?', '7'],
        ['shatter-b', 'Break Apart 27', 'Tap the 27 block', null],
        ['sum-tens', 'Step 1 · Add the Tens', '50 + 20 = ?', '70'],
        ['sum-ones', 'Step 2 · Add the Ones', '6 + 7 = ?', '13'],
        ['bundle', '13 Ones! Trade 10 Ones for 1 Ten', 'Trade 10 ones', null],
      ];
      for (const [expected, kick, activeText, answer] of walk) {
        expect(step()).toBe(expected);
        expect(kicker()).toBe(kick);
        expect(active()).toBe(activeText);
        expect(goal()).toBe('Solve: 56 + 27');
        assertTruth();
        if (answer) {
          // The ONLY live answer box sits in the active step line and mirrors every key
          type(answer[0]);
          expect(h.host.querySelector('.exp-active-eq [data-role="live-answer"]')!.textContent).toBe(answer[0]);
          h.host.querySelector<HTMLButtonElement>('.touch-keypad [data-key="clear"]')!.click();
          submit(answer);
        } else if (expected === 'bundle') {
          h.host.querySelector<HTMLButtonElement>('[data-action="bundle-ten"]')!.click();
          vi.advanceTimersByTime(400);
        } else {
          h.host.querySelector<HTMLButtonElement>(`[data-action="${expected}"]`)!.click();
          vi.advanceTimersByTime(400);
        }
        assertTruth();
      }

      // Putting tens & ones together: 80 + 3 = [ ? ] (never "Split …"), sums stay exactly as solved
      expect(step()).toBe('final-sum');
      expect(kicker()).toBe('Step 3 · Put Tens & Ones Together');
      expect(active()).toBe('80 + 3 = ?');
      expect([...h.host.querySelectorAll('.tally-math')].map((e) => e.textContent)).toEqual([
        '50 + 20 = 70',
        '6 + 7 = 13',
        '70 + 13 = 80 + 3',
      ]);
      type('83');
      expect(h.host.querySelector('.math-hero-equation [data-role="live-answer"]')!.textContent).toBe('83');
      expect(active()).toBe('80 + 3 = 83');
      h.host.querySelector<HTMLButtonElement>('.touch-keypad [data-key="submit"]')!.click();
      expect(h.host.querySelector('.shatter-workspace')!.classList.contains('is-solved')).toBe(true);
      expect(h.host.querySelector('.math-hero-equation [data-role="live-answer"]')!.getAttribute('data-locked')).toBe('true');
      // The goal pill flips to the finished, true equation
      expect(goal()).toBe('56 + 27 = 83');
      expect(h.host.querySelector('.exp-goal-pill')!.classList.contains('is-done')).toBe(true);
      assertTruth();
      vi.advanceTimersByTime(900);
      expect(h.getState().dailyBoards.arena3.expandedDone).toBe(true);
      mounted.destroy?.();
    });
  });
});

describe('Flat card grammar — huge foreground question in every Arena', () => {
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

  const tapped = { soundboardTapped: REQUIRED, sorterDone: false, forgeDone: false };
  const cases: Array<[string, (host: HTMLElement, ctx: ArenaHostContext) => MountedArena, UniverseState, RegExp]> = [
    ['Arena 0 launchpad', mountArena0Launchpad, createDefaultState(), /Ready check: step 1 of 3/],
    ['Arena 1 sort', mountArena1AnvilForge, withBoards({ arena1: tapped }), /^[a-z]+$/],
    ['Arena 1 spell', mountArena1AnvilForge, withBoards({ arena1: { ...tapped, sorterDone: true } }), /Spell the word you hear/],
    ['Arena 2 clock', mountArena2ClockMarket, createDefaultState(), /^What time is it\? H:MM$/],
    ['Arena 2 coins', mountArena2ClockMarket, withBoards({ arena2: { clockDone: true, coinsDone: false } }), /^Tap coins to pay — biggest first!$/],
    ['Arena 3 facts', mountArena3NumberQuarry, createDefaultState(), /^\d \+ \d = \?$/],
    [
      'Arena 3 story',
      mountArena3NumberQuarry,
      withBoards({ arena3: { flashcardsDone: true, expandedDone: true, numberLineDone: false } }),
      /^How many lanterns glow in all\?$/,
    ],
    ['Arena 4 grammar', mountArena4InsectDome, createDefaultState(), /^[a-z]+$/],
    ['Arena 5 story', mountArena5CozyCabin, createDefaultState(), /\?$/],
  ];

  for (const [name, mount, state, expected] of cases) {
    it(`${name}: one hero question inside a flat .arena-hero zone`, () => {
      const h = harness(state);
      const mounted = mount(h.host, h.ctx);
      const hero = h.host.querySelector('.arena-hero .arena-hero-prompt, .arena-hero .math-hero-equation');
      expect(hero, name).not.toBeNull();
      expect(hero!.textContent!.replace(/\s+/g, ' ').trim()).toMatch(expected);
      mounted.destroy?.();
    });
  }

  it('typing on the keypad shows the digits in the hero answer box (one readout, zero layout jump)', () => {
    const h = harness(createDefaultState());
    const mounted = mountArena2ClockMarket(h.host, h.ctx);
    const slot = () => h.host.querySelector('.math-hero-equation [data-role="live-answer"]')!;
    expect(slot().textContent).toBe('H:MM');
    expect(slot().classList.contains('is-empty')).toBe(true);
    for (const d of ['4', '1', '5']) h.host.querySelector<HTMLButtonElement>(`.touch-keypad [data-key="${d}"]`)!.click();
    expect(slot().textContent).toBe('4:15');
    expect(slot().classList.contains('is-empty')).toBe(false);
    // Fixed-width answer box (zero sideways shift while typing)
    expect(slot().getAttribute('style')).toContain('--slot-ch:4');
    // An Ask Pip re-render keeps the typed digits in place
    h.host.querySelector<HTMLButtonElement>('[data-action="ask-pip"]')!.click();
    expect(slot().textContent).toBe('4:15');
    mounted.destroy?.();
  });
});

describe('Flat card grammar — shared helpers, keypad & plain copy', () => {
  it('liveAnswerSlot / mirrorLiveAnswer: placeholder, live digits, locked solved answers never overwritten', () => {
    const host = document.createElement('div');
    host.innerHTML = `<p>${liveAnswerSlot('', { chars: 3 })}</p>`;
    const slot = host.querySelector<HTMLElement>('[data-role="live-answer"]')!;
    expect(slot.textContent).toBe('?');
    mirrorLiveAnswer(host, '8');
    expect(slot.textContent).toBe('8');
    mirrorLiveAnswer(host, '');
    expect(slot.textContent).toBe('?');
    host.innerHTML = liveAnswerSlot('83', { locked: true });
    mirrorLiveAnswer(host, '9');
    expect(host.textContent).toBe('83');
  });

  it('TouchKeypad externalDisplay: no tiny label, onChange fires on every key, plain empty-submit copy', () => {
    const seen: string[] = [];
    const onSubmit = vi.fn();
    const pad = createTouchKeypad({ label: '56 + 27 = ?', externalDisplay: true, onChange: (v) => seen.push(v), onSubmit });
    document.body.appendChild(pad.element);
    expect(pad.element.querySelector('.keypad-label')).toBeNull();
    expect(pad.element.classList.contains('has-external-display')).toBe(true);
    pad.element.querySelector<HTMLButtonElement>('[data-key="submit"]')!.click();
    expect(onSubmit).not.toHaveBeenCalled();
    expect(pad.element.querySelector('.keypad-feedback')!.textContent).toBe('Type the answer');
    for (const k of ['8', '3', 'back']) pad.element.querySelector<HTMLButtonElement>(`[data-key="${k}"]`)!.click();
    expect(seen).toEqual(['8', '83', '8']);
    pad.destroy();
    document.body.innerHTML = '';
  });

  it('story helpers: question split off the story, key numbers bolded', () => {
    expect(splitStoryQuestion('Violet hung 37 lanterns, then 25 more. How many lanterns glow in all?')).toEqual({
      body: 'Violet hung 37 lanterns, then 25 more.',
      question: 'How many lanterns glow in all?',
    });
    expect(boldNumbers('starts at 2:00 and lasts 25 minutes')).toBe(
      'starts at <strong>2:00</strong> and lasts <strong>25</strong> minutes',
    );
  });

  it('no teacher/RPG jargon left in arena copy', () => {
    const files = ['Arena0Launchpad', 'Arena1AnvilForge', 'Arena2ClockMarket', 'Arena3NumberQuarry', 'Arena4InsectDome', 'Arena5CozyCabin'];
    const src = files.map((f) => fs.readFileSync(`src/arenas/${f}.ts`, 'utf8')).join('\n');
    for (const phrase of [
      'Rewind Shield:',
      'Block-Shatter Expanded Form',
      'Tap the numbers on the keypad first!',
      'Count the Ten-Pillars',
      '(was ${',
      '+10 bundled',
      'Explained Aloud',
      'Snow-Bridge',
    ]) {
      expect(src, phrase).not.toContain(phrase);
    }
    expect(fs.readFileSync('src/ui/TouchKeypad.ts', 'utf8')).not.toContain('Tap the numbers on the keypad first!');
  });
});

describe('Flat card grammar — CSS contract', () => {
  const CSS: string = fs
    .readFileSync('src/styles/main.css', 'utf8')
    .replace(/\r\n/g, '\n')
    .replace(/\/\*[\s\S]*?\*\//g, '');
  const body = (selector: string): string => {
    const idx = CSS.lastIndexOf(`${selector} {`);
    expect(idx, selector).toBeGreaterThan(-1);
    return CSS.slice(idx, CSS.indexOf('}', idx));
  };

  it('hero tokens: clamp() around 2.25rem–3.1rem, weight 800, pure white', () => {
    expect(CSS).toMatch(/--hero-prompt-size:\s*clamp\(2\.25rem,[^;]+3\.1rem\);/);
    expect(CSS).toMatch(/--hero-question-size:\s*clamp\(2\.25rem,/);
    expect(CSS).toMatch(/--hero-prompt-weight:\s*800;/);
    expect(CSS).toMatch(/--hero-prompt-color:\s*#fff;/);
    const hero = body('.overlay-backdrop.is-focus .focus-studio .math-hero-equation');
    expect(hero).toMatch(/white-space:\s*nowrap/);
  });

  it('one frosted stage: cards and sub-cards inside the Focus Studio are borderless and unfilled', () => {
    const flat = body('.overlay-backdrop.is-focus .focus-studio .glass-subcard');
    expect(flat).toMatch(/border:\s*0/);
    expect(flat).toMatch(/background:\s*transparent/);
    expect(flat).toMatch(/box-shadow:\s*none/);
    expect(CSS).toMatch(/\.touch-keypad\.has-external-display \.keypad-display-row \{\s*display:\s*none;/);
  });
});
