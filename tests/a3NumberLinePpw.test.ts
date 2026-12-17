// @ts-expect-error @types/node is not installed; Vitest executes tests under Node
import fs from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sfx } from '../src/audio/sfx';
import {
  mountArena3NumberQuarry,
  ppwChips,
  ppwExpectedWhole,
  ppwWholeFeedback,
} from '../src/arenas/Arena3NumberQuarry';
import {
  MIN_ARC_GAP,
  MIN_TICK_GAP,
  layoutNumberLine,
  renderNumberLineSvg,
  type NlTextBox,
  type NumberLineHop,
  type NumberLineLayout,
} from '../src/arenas/numberLineLayout';
import type { ArenaHostContext } from '../src/arenas/types';
import { createDefaultState, tryAwardArenaStar, type UniverseState } from '../src/state/storage';
import { CARTRIDGE_2026_12_14 as CART } from '../src/weeks/2026-12-14';

/** Hop chain exactly like the arena builds it (clamped to 0..120, label = actual displacement). */
function hopChain(start: number, deltas: number[]): NumberLineHop[] {
  const hops: NumberLineHop[] = [];
  let cur = start;
  for (const d of deltas) {
    const next = Math.max(0, Math.min(120, cur + d));
    if (next === cur) continue;
    const actual = next - cur;
    hops.push({ from: cur, to: next, label: actual > 0 ? `+${actual}` : `${actual}` });
    cur = next;
  }
  return hops;
}

const vOverlap = (a: NlTextBox['box'], b: NlTextBox['box']) => a[2] < b[3] && b[2] < a[3];

/** Every pair of text boxes: no overlap, >= 4px clear on a shared row, and the center rules. */
function assertZeroCollisions(l: NumberLineLayout, tag: string) {
  const t = l.texts;
  for (let i = 0; i < t.length; i++) {
    const a = t[i];
    expect(a.box[0], `${tag}: "${a.text}" clipped left`).toBeGreaterThanOrEqual(0);
    expect(a.box[1], `${tag}: "${a.text}" clipped right`).toBeLessThanOrEqual(l.width);
    expect(a.box[2], `${tag}: "${a.text}" clipped top`).toBeGreaterThanOrEqual(0);
    expect(a.box[3], `${tag}: "${a.text}" clipped bottom`).toBeLessThanOrEqual(l.height);
    for (let j = i + 1; j < t.length; j++) {
      const b = t[j];
      if (!vOverlap(a.box, b.box)) continue;
      const gap = Math.max(a.box[0], b.box[0]) - Math.min(a.box[1], b.box[1]);
      expect(gap, `${tag}: "${a.text}" vs "${b.text}" edge gap`).toBeGreaterThanOrEqual(4);
      const dc = Math.abs(a.x - b.x);
      const isTick = (x: NlTextBox) => x.kind !== 'arc';
      if (isTick(a) && isTick(b)) expect(dc, `${tag}: ticks ${a.text}/${b.text}`).toBeGreaterThanOrEqual(MIN_TICK_GAP);
      if (a.kind === 'arc' && b.kind === 'arc') expect(dc, `${tag}: arcs ${a.text}/${b.text}`).toBeGreaterThanOrEqual(MIN_ARC_GAP);
    }
  }
  const last = t[t.length - 1];
  expect(last.kind, `${tag}: current landing painted last`).toBe('current');
}

const ticks = (l: NumberLineLayout) => l.texts.filter((t) => t.kind !== 'arc').map((t) => Number(t.text));
const arcLabels = (l: NumberLineLayout) => l.texts.filter((t) => t.kind === 'arc').map((t) => t.text);

/** Real on-screen boxes measured in Playwright at 1280x720 / 1024x600 / 390x844 (+ landscape phones). */
const SIZES: [number, number][] = [
  [778, 130],
  [670, 130],
  [350, 130],
  [350, 114],
  [520, 80],
];

const CASE_64_TO_36 = hopChain(64, [-10, -10, ...Array(8).fill(-1)]);
const CASE_SPAM_15 = hopChain(42, Array(15).fill(-1));

describe('Arena 3 Open Number Line — weighted, collision-proof layout', () => {
  it('64 -> 36 (-10, -10, 8x -1): weighted gaps give every -1 hop ~45-56px while -10 stays twice as wide', () => {
    expect(CASE_64_TO_36.at(-1)!.to).toBe(36);
    const l = layoutNumberLine(64, CASE_64_TO_36, 778, 130);
    const x = (v: number) => l.points.find((p) => p.value === v)!.x;
    const one = x(37) - x(36);
    expect(one).toBeGreaterThanOrEqual(45);
    expect(one).toBeLessThanOrEqual(56);
    for (let v = 36; v < 44; v++) expect(x(v + 1) - x(v)).toBeCloseTo(one, 5);
    expect(x(54) - x(44)).toBeCloseTo(2 * one, 5);
    expect(x(64) - x(54)).toBeCloseTo(2 * one, 5);
    // Desktop: room for every -1 label on its own, every number, and the gold 36
    expect(arcLabels(l).filter((s) => s === '-1')).toHaveLength(8);
    expect(arcLabels(l).filter((s) => s === '-10')).toHaveLength(2);
    expect(ticks(l)).toEqual(expect.arrayContaining([64, 54, 44, 36]));
    expect(l.texts.at(-1)!.text).toBe('36');
    assertZeroCollisions(l, '64->36 @778');
  });

  it('64 -> 36 on a phone summarises the crowded -1 run as "8 × (-1)" and thins interior ticks (dots stay)', () => {
    const l = layoutNumberLine(64, CASE_64_TO_36, 350, 130);
    expect(arcLabels(l)).toContain('8 × (-1)');
    expect(arcLabels(l).filter((s) => s === '-10')).toHaveLength(2);
    expect(ticks(l)).toEqual(expect.arrayContaining([64, 54, 44, 36]));
    expect(ticks(l).length).toBeLessThan(l.points.length);
    expect(l.points).toHaveLength(11); // 64, 54, 44..36 — every dot still drawn
    assertZeroCollisions(l, '64->36 @350');
  });

  it('15x -1 spam never collides at any measured size; start + current always labelled', () => {
    for (const [w, h] of SIZES) {
      const l = layoutNumberLine(42, CASE_SPAM_15, w, h);
      expect(ticks(l), `${w}x${h}`).toEqual(expect.arrayContaining([42, 27]));
      expect(l.texts.at(-1)!.text).toBe('27');
      const labels = arcLabels(l);
      expect(labels.includes('15 × (-1)') || labels.filter((s) => s === '-1').length === 15, `${w}x${h}: ${labels}`).toBe(true);
      assertZeroCollisions(l, `15x-1 @${w}x${h}`);
    }
    expect(arcLabels(layoutNumberLine(42, CASE_SPAM_15, 350, 130))).toContain('15 × (-1)');
  });

  it('every spec case at every size: start, each big landing and the current number are labelled', () => {
    const cases: [number, NumberLineHop[]][] = [
      [64, CASE_64_TO_36],
      [42, CASE_SPAM_15],
      [37, hopChain(37, [3, 10, 10, 1, 1])],
      [42, hopChain(42, [-2, -10, -1, -1, -1])],
      [64, hopChain(64, [-4, -10, -10, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1, -1])],
    ];
    for (const [start, hops] of cases) {
      const big = hops.filter((h) => Math.abs(h.to - h.from) >= 2).map((h) => h.to);
      for (const [w, h] of SIZES) {
        const l = layoutNumberLine(start, hops, w, h);
        expect(ticks(l), `${start} ${hops.length} hops @${w}x${h}`).toEqual(
          expect.arrayContaining([start, hops.at(-1)!.to, ...big]),
        );
        assertZeroCollisions(l, `${start}/${hops.length} @${w}x${h}`);
      }
    }
  });

  it('fuzz: 400 random hop chains (incl. back-and-forth and clamps) never produce colliding text', () => {
    let seed = 1234567;
    const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
    const moves = [-10, -1, 1, 10, -4, 3, -7];
    for (let n = 0; n < 400; n++) {
      const start = Math.floor(rnd() * 121);
      const len = 1 + Math.floor(rnd() * 30);
      const hops = hopChain(start, Array.from({ length: len }, () => moves[Math.floor(rnd() * moves.length)]));
      const [w, h] = SIZES[n % SIZES.length];
      const l = layoutNumberLine(start, hops, w, h);
      assertZeroCollisions(l, `fuzz#${n} ${start}:${hops.map((x) => x.label).join(',')} @${w}x${h}`);
    }
  });

  it('renders a pixel-true SVG (viewBox = on-screen box) with the gold landing pill painted last', () => {
    const svg = renderNumberLineSvg(layoutNumberLine(64, CASE_64_TO_36, 778, 130));
    expect(svg).toContain('viewBox="0 0 778 130"');
    expect(svg).toMatch(/<rect class="nl-current-pill"[^>]*\/><text class="nl-current"[^>]*>36<\/text>\s*<\/svg>/);
  });
});

// ---------------------------------------------------------------------------------------------
// Parts & Whole tap-to-place bar model
// ---------------------------------------------------------------------------------------------

function harness(initial: UniverseState) {
  let state = initial;
  const host = document.createElement('div');
  document.body.appendChild(host);
  const ctx: ArenaHostContext = {
    cartridge: CART,
    getState: () => state,
    updateState: (u) => {
      state = u(state);
    },
    awardGems: (a) => {
      state = { ...state, gems: state.gems + a };
    },
    awardBlocks: (a) => {
      state = { ...state, blockInventory: state.blockInventory + a };
    },
    toggleSfx: () => {},
    completeArena: (idx) => {
      const res = tryAwardArenaStar(state, idx, CART.spellingWords.map((w) => w.word));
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

const stage3State = (): UniverseState => {
  const s = createDefaultState();
  return { ...s, dailyBoards: { ...s.dailyBoards, arena3: { flashcardsDone: true, expandedDone: true, numberLineDone: false } } };
};

describe('Arena 3 Story Problems — tap-to-place Parts & Whole bar (no dropdowns, one Check)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    sfx.setMuted(true);
  });
  afterEach(() => {
    vi.useRealTimers();
    sfx.setMuted(false);
    document.body.innerHTML = '';
  });

  const chip = (host: HTMLElement, v: string) =>
    [...host.querySelectorAll<HTMLButtonElement>('[data-ppw-chip]')].find((b) => b.textContent!.trim() === v)!;
  const slot = (host: HTMLElement, s: string) => host.querySelector<HTMLButtonElement>(`[data-ppw-slot="${s}"]`)!;
  const slotVal = (host: HTMLElement, s: string) => slot(host, s).querySelector('.ppw-slot-val')!.textContent!.trim();
  const strip = (host: HTMLElement) => host.querySelector('.pip-strip-text')!.textContent!;
  const check = (host: HTMLElement) => host.querySelector<HTMLButtonElement>('[data-action="check-ppw"]')!.click();

  it('no <select>, no "I told Coach my plan", one Check, ALL TOGETHER over PART + PART, the 2 story numbers + ?', () => {
    const h = harness(stage3State());
    const m = mountArena3NumberQuarry(h.host, h.ctx);
    for (const st of CART.arena3.storyProblems) expect(ppwChips(st)).toHaveLength(3);
    expect(h.host.querySelectorAll('select')).toHaveLength(0);
    expect(h.host.textContent).not.toContain('I told Coach my plan');
    expect(h.host.querySelector('[data-action="coach-unlock"]')).toBeNull();
    expect(h.host.querySelectorAll('[data-action="check-ppw"]')).toHaveLength(1);
    expect(h.host.querySelector('.ppw-bar-title')!.textContent).toContain('Build the story bar — put ? on what we need to find');
    const model = h.host.querySelector('.ppw-bar-model')!;
    expect(model.children[0].getAttribute('data-ppw-slot')).toBe('whole');
    expect(model.children[0].textContent).toContain('ALL TOGETHER (Whole)');
    expect([...model.querySelectorAll('.ppw-bar-parts [data-ppw-slot]')].map((b) => b.textContent!.trim().split(/\s+/)[0])).toEqual(['PART', 'PART']);
    expect([...h.host.querySelectorAll('[data-ppw-chip]')].map((b) => b.textContent!.trim())).toEqual(['37', '25', '?']);
    // The source never brings the old controls back
    const src = fs.readFileSync('src/arenas/Arena3NumberQuarry.ts', 'utf8');
    expect(src).not.toContain('I told Coach my plan');
    expect(src).not.toContain('<select');
    expect(src).not.toContain('Choose...');
    m.destroy?.();
  });

  it('chip-then-slot and slot-then-chip both place; placing onto a filled spot swaps; tapping a filled spot clears it', () => {
    const h = harness(stage3State());
    const m = mountArena3NumberQuarry(h.host, h.ctx);
    chip(h.host, '37').click();
    expect(chip(h.host, '37').classList.contains('is-picked')).toBe(true);
    expect(strip(h.host)).toContain('Now tap a spot on the bar for 37.');
    slot(h.host, 'whole').click();
    expect(slotVal(h.host, 'whole')).toBe('37');
    expect(chip(h.host, '37').classList.contains('is-placed')).toBe(true);
    // slot first, then chip
    slot(h.host, 'p1').click();
    expect(strip(h.host)).toContain('Now tap a number for that spot.');
    chip(h.host, '?').click();
    expect(slotVal(h.host, 'p1')).toBe('?');
    // Move ? onto the Whole: 37 swaps back into ?'s old spot
    chip(h.host, '?').click();
    slot(h.host, 'whole').click();
    expect(slotVal(h.host, 'whole')).toBe('?');
    expect(slotVal(h.host, 'p1')).toBe('37');
    // Tap a filled spot = take the chip back
    slot(h.host, 'p1').click();
    expect(slotVal(h.host, 'p1')).toBe('');
    expect(chip(h.host, '37').classList.contains('is-placed')).toBe(false);
    // Check with an empty spot: gentle nudge, never a miss
    check(h.host);
    expect(strip(h.host)).toContain('Put a chip on every spot of the bar first.');
    expect(h.host.querySelector('.pip-strip')!.className).not.toContain('tone-warn');
    m.destroy?.();
  });

  it('a wrong Whole gets story-grounded, zero-spoiler feedback explaining Whole vs Part', () => {
    for (const st of CART.arena3.storyProblems) {
      const chips = ppwChips(st);
      for (const c of chips) {
        if (c === ppwExpectedWhole(st)) continue;
        const msg = ppwWholeFeedback(st, c);
        expect(msg).toMatch(/WHOLE/);
        expect(msg).toContain(st.unit!);
        expect(msg, `${st.id} leaks the answer`).not.toMatch(new RegExp(`\\b${st.targetAnswer}\\b`));
        if (st.missingRole === 'whole') expect(msg).not.toMatch(new RegExp(`\\b${st.whole}\\b`));
      }
    }
    const h = harness(stage3State());
    const m = mountArena3NumberQuarry(h.host, h.ctx);
    for (const [v, s] of [['37', 'whole'], ['25', 'p1'], ['?', 'p2']] as const) {
      chip(h.host, v).click();
      slot(h.host, s).click();
    }
    check(h.host);
    expect(strip(h.host)).toContain('37 lanterns are just one group, so 37 is a PART.');
    expect(h.host.querySelector('.pip-strip')!.className).toContain('tone-warn');
    expect(slot(h.host, 'whole').classList.contains('is-wrong')).toBe(true);
    expect(h.host.querySelector('.nl-workspace')).toBeNull();
    m.destroy?.();
  });

  it('every story completes: chip-tap bar -> single Check -> Open Number Line -> typed answer', () => {
    const h = harness(stage3State());
    const m = mountArena3NumberQuarry(h.host, h.ctx);
    for (const st of CART.arena3.storyProblems) {
      const chips = ppwChips(st);
      const whole = ppwExpectedWhole(st);
      const parts = chips.filter((c) => c !== whole);
      for (const [v, s] of [[whole, 'whole'], [parts[1], 'p1'], [parts[0], 'p2']]) {
        chip(h.host, v).click();
        slot(h.host, s).click();
      }
      check(h.host);
      expect(strip(h.host)).toContain('Part + Part = Whole');
      expect(h.host.querySelector('.ppw-bar-gate')!.classList.contains('is-solved')).toBe(true);
      vi.advanceTimersByTime(800);
      expect(h.host.querySelector('.ppw-bar-gate')).toBeNull();
      expect(h.host.querySelector('.number-line-svg')).not.toBeNull();
      for (const d of String(st.targetAnswer)) h.host.querySelector<HTMLButtonElement>(`.touch-keypad [data-key="${d}"]`)!.click();
      h.host.querySelector<HTMLButtonElement>('.touch-keypad [data-key="submit"]')!.click();
      vi.advanceTimersByTime(900);
    }
    expect(h.getState().dailyBoards.arena3.numberLineDone).toBe(true);
    expect(h.host.textContent).toContain('Number-Block Quarry Mastered');
    m.destroy?.();
  });

  it('Ask Pip Clue 3 puts the right chip on the Whole (Violet still places the Parts)', () => {
    const h = harness(stage3State());
    const m = mountArena3NumberQuarry(h.host, h.ctx);
    chip(h.host, '25').click();
    slot(h.host, 'whole').click();
    for (let i = 0; i < 3; i++) h.host.querySelector<HTMLButtonElement>('[data-action="ask-pip"]')!.click();
    expect(slotVal(h.host, 'whole')).toBe('?');
    expect(slotVal(h.host, 'p1')).toBe('');
    expect(slotVal(h.host, 'p2')).toBe('');
    m.destroy?.();
  });

  it('64 -> 36 in the live arena: 2x -10 then 8x -1 keeps 36 as the last, gold label', () => {
    const h = harness(stage3State());
    const m = mountArena3NumberQuarry(h.host, h.ctx);
    // Story 1 (37 + 25) first
    const st1 = CART.arena3.storyProblems[0];
    for (const [v, s] of [['?', 'whole'], ['37', 'p1'], ['25', 'p2']]) {
      chip(h.host, v).click();
      slot(h.host, s).click();
    }
    check(h.host);
    vi.advanceTimersByTime(800);
    for (const d of String(st1.targetAnswer)) h.host.querySelector<HTMLButtonElement>(`.touch-keypad [data-key="${d}"]`)!.click();
    h.host.querySelector<HTMLButtonElement>('.touch-keypad [data-key="submit"]')!.click();
    vi.advanceTimersByTime(900);
    // Story 2: 64 stickers, 28 shared
    for (const [v, s] of [['64', 'whole'], ['28', 'p1'], ['?', 'p2']]) {
      chip(h.host, v).click();
      slot(h.host, s).click();
    }
    check(h.host);
    vi.advanceTimersByTime(800);
    const hop = (d: string) => h.host.querySelector<HTMLButtonElement>(`[data-hop="${d}"]`)!.click();
    hop('-10');
    hop('-10');
    for (let i = 0; i < 8; i++) hop('-1');
    const texts = [...h.host.querySelectorAll('.number-line-svg text')];
    expect(texts.at(-1)!.textContent).toBe('36');
    expect(texts.at(-1)!.getAttribute('class')).toBe('nl-current');
    expect(texts.map((t) => t.textContent)).toEqual(expect.arrayContaining(['64', '54', '44', '-10']));
    m.destroy?.();
  });
});
