// @ts-expect-error @types/node is not installed; Vitest executes tests under Node
import fs from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sfx } from '../src/audio/sfx';
import { hasWrittenSentence, mountArena5CozyCabin } from '../src/arenas/Arena5CozyCabin';
import type { ArenaHostContext } from '../src/arenas/types';
import { createDefaultState, tryAwardArenaStar, type UniverseState } from '../src/state/storage';
import { CARTRIDGE_2026_12_14 as CART } from '../src/weeks/2026-12-14';

const REQUIRED = CART.spellingWords.map((w) => w.word);
// Normalized: LF line endings, comments blanked out (same length) so ';' / '{' inside comments never confuse the scan
const CSS: string = fs
  .readFileSync('src/styles/main.css', 'utf8')
  .replace(/\r\n/g, '\n')
  .replace(/\/\*[\s\S]*?\*\//g, (m: string) => ' '.repeat(m.length));

function harness(initial: UniverseState) {
  let state = initial;
  const host = document.createElement('div');
  document.body.appendChild(host);
  const toasts: Array<{ msg: string; tone?: string }> = [];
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
    toast: (msg, tone) => {
      toasts.push({ msg, tone });
    },
  };
  return { host, ctx, getState: () => state, toasts };
}

/** Every top-level (non-@media) declaration block whose selector list contains `selector` exactly. */
function topLevelBlocks(selector: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let start = 0;
  let mediaDepth = 0;
  for (let i = 0; i < CSS.length; i++) {
    const ch = CSS[i];
    if (ch === '{') {
      const head = CSS.slice(start, i).trim();
      if (head.startsWith('@')) mediaDepth++;
      else if (mediaDepth === 0 && depth === 0) {
        const end = CSS.indexOf('}', i);
        const selectors = head.split(',').map((s) => s.trim());
        if (selectors.includes(selector)) out.push(CSS.slice(i + 1, end));
      }
      depth++;
      start = i + 1;
    } else if (ch === '}') {
      depth--;
      if (mediaDepth > 0 && depth < mediaDepth) mediaDepth--;
      start = i + 1;
    } else if (ch === ';' && depth === 0) {
      start = i + 1;
    }
  }
  return out;
}

const declares = (selector: string, prop: string, value: string) =>
  topLevelBlocks(selector).some((b) => new RegExp(`(^|[;\\s])${prop}\\s*:\\s*${value}\\s*(;|$)`).test(b));

describe('v2.5 Wave B — Arena 5 Stage 2 (Opinion & Narrative Studio) 2-column overlap fix', () => {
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

  it('renders exactly two stable columns: the opinion builder (with all 4 selects) left, the narrative card right', () => {
    const base = createDefaultState();
    const h = harness({
      ...base,
      dailyBoards: { ...base.dailyBoards, arena5: { ...base.dailyBoards.arena5, readingDone: true } },
    });
    const mounted = mountArena5CozyCabin(h.host, h.ctx);
    expect(h.host.textContent).toContain('Writing Time');
    const split = h.host.querySelector('.writing-split')!;
    const cols = Array.from(split.children);
    expect(cols).toHaveLength(2);
    expect(cols[0].classList.contains('writing-col-opinion')).toBe(true);
    expect(cols[1].classList.contains('writing-col-narrative')).toBe(true);
    expect(cols.every((c) => c.classList.contains('writing-col'))).toBe(true);
    // Every select lives inside the left column; the textarea and Self-Editor live in the right one
    expect(cols[0].querySelectorAll('.opinion-row select')).toHaveLength(4);
    expect(cols[1].querySelectorAll('select')).toHaveLength(0);
    expect(cols[1].querySelector('.narrative-input')).not.toBeNull();
    expect(cols[1].querySelectorAll('[data-self-check]')).toHaveLength(3);

    // Changing a select patches in place (columns survive, zero blink)
    const sel = cols[0].querySelector<HTMLSelectElement>('select[data-op="topic"]')!;
    sel.selectedIndex = Math.min(1, sel.options.length - 1);
    sel.dispatchEvent(new Event('change', { bubbles: true }));
    expect(h.host.querySelector('.writing-col-opinion')).toBe(cols[0]);
    expect(h.host.querySelector('.writing-col-narrative')).toBe(cols[1]);
    mounted.destroy?.();
  });

  it('requires the student to actually write a sentence before awarding Writing mastery, rewards, and Easel unlock', () => {
    expect(hasWrittenSentence('')).toBe(false);
    expect(hasWrittenSentence('   \n  ')).toBe(false);
    expect(hasWrittenSentence('Snow')).toBe(false);
    expect(hasWrittenSentence('123 456!')).toBe(false);
    expect(hasWrittenSentence('I helped.')).toBe(true);
    expect(hasWrittenSentence('Today I helped my friend build a snow fort!')).toBe(true);

    const base = createDefaultState();
    const h = harness({
      ...base,
      dailyBoards: {
        ...base.dailyBoards,
        arena5: { readingDone: true, writingDone: false, easelDone: false },
      },
    });
    const startGems = h.getState().gems;
    const startBlocks = h.getState().blockInventory;
    const mounted = mountArena5CozyCabin(h.host, h.ctx);

    const textarea = h.host.querySelector<HTMLTextAreaElement>('[data-role="narrative-text"]')!;
    expect(textarea.value).toBe('');
    expect(textarea.placeholder).toContain('Example:');

    // Check all 3 Self-Editor boxes without typing anything
    for (const id of ['cap', 'space', 'end']) {
      h.host.querySelector<HTMLButtonElement>(`[data-self-check="${id}"]`)!.click();
    }
    const statusEl = () => h.host.querySelector<HTMLElement>('[data-role="writing-status"]')!.textContent!.trim();
    const saveBtn = () => h.host.querySelector<HTMLButtonElement>('[data-action="save-writing"]')!;
    expect(statusEl()).toBe('Write your sentence above first.');
    expect(saveBtn().classList.contains('gold')).toBe(false);

    // Pressing Done with empty box must NOT grant mastery, gems, blocks, or Easel access
    saveBtn().click();
    vi.advanceTimersByTime(900);
    expect(h.getState().dailyBoards.arena5.writingDone).toBe(false);
    expect(h.getState().gems).toBe(startGems);
    expect(h.getState().blockInventory).toBe(startBlocks);
    expect(h.host.textContent).toContain('Writing Time');
    expect(h.toasts.at(-1)?.tone).toBe('warn');

    // A single word or punctuation-only input is still not a sentence
    textarea.value = 'Snow';
    textarea.dispatchEvent(new Event('input', { bubbles: true }));
    saveBtn().click();
    vi.advanceTimersByTime(900);
    expect(h.getState().dailyBoards.arena5.writingDone).toBe(false);
    expect(h.getState().gems).toBe(startGems);
    expect(h.getState().blockInventory).toBe(startBlocks);

    // Writing a real sentence flips footer status & CTA to ready and awards mastery on Done
    textarea.value = 'I helped my sister build a sparkling snow fort!';
    textarea.dispatchEvent(new Event('input', { bubbles: true }));
    expect(statusEl()).toBe('Ready to open the Easel!');
    expect(saveBtn().classList.contains('gold')).toBe(true);

    saveBtn().click();
    expect(h.getState().dailyBoards.arena5.writingDone).toBe(true);
    expect(h.getState().gems).toBe(startGems + 15);
    expect(h.getState().blockInventory).toBe(startBlocks + 10);

    vi.advanceTimersByTime(900);
    expect(h.host.textContent).toContain('Art Easel');
    mounted.destroy?.();
  });

  it('CSS contract guarantees leftCol.right <= rightCol.left: shrinkable tracks, columns and selects', () => {
    // Outer tracks may shrink below content (no auto minimum), so the columns can never push each other
    expect(declares('.writing-split', 'grid-template-columns', 'minmax\\(0, 1\\.12fr\\) minmax\\(0, 1fr\\)')).toBe(true);
    // Both column items opt out of min-content sizing
    expect(declares('.writing-split > .writing-col', 'min-width', '0')).toBe(true);
    expect(declares('.writing-split > .writing-col', 'max-width', '100%')).toBe(true);
    // Root cause: the opinion builder's implicit AUTO track grew to the longest <option>
    expect(declares('.writing-split .opinion-builder', 'grid-template-columns', 'minmax\\(0, 1fr\\)')).toBe(true);
    expect(declares('.writing-split .opinion-row', 'min-width', '0')).toBe(true);
    expect(declares('.writing-split .opinion-row select', 'width', '100%')).toBe(true);
    expect(declares('.writing-split .opinion-row select', 'max-width', '100%')).toBe(true);
    expect(declares('.writing-split .opinion-row select', 'min-width', '0')).toBe(true);
    // Long free text wraps instead of widening its column
    expect(declares('.writing-split .narrative-input', 'max-width', '100%')).toBe(true);
    expect(declares('.writing-split .assembled-paragraph', 'overflow-wrap', 'anywhere')).toBe(true);
  });

  it('the narrow-screen single-column query is not overridden by a later top-level rule', () => {
    // A later, equally-specific top-level .writing-split rule would silently beat the @media 1-column rule
    const all = topLevelBlocks('.writing-split');
    const withColumns = all.filter((b) => /grid-template-columns/.test(b));
    expect(withColumns).toHaveLength(1);
    expect(CSS).toMatch(/@media \(max-width: 900px\)\s*\{[^}]*\.writing-split\s*\{\s*grid-template-columns:\s*1fr;/);
    // And the 900px query comes AFTER the base 2-column rule
    const baseAt = CSS.indexOf('.writing-split {\n  display: grid;');
    const mediaAt = CSS.search(/@media \(max-width: 900px\)\s*\{[^}]*\.writing-split/);
    expect(baseAt).toBeGreaterThan(-1);
    expect(mediaAt).toBeGreaterThan(baseAt);
  });
});

describe("Track B — Arena 5 Stage 1 (Pip's Story Director)", () => {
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

  it('tapping a quoted passage line triggers a live stage cue speech bubble and finishing all 4 Director beats across Story 1 & Story 2 unlocks Stage 2', () => {
    const h = harness(createDefaultState());
    const mounted = mountArena5CozyCabin(h.host, h.ctx);

    expect(h.host.textContent).toContain("Pip's Story Director");
    // Renders 1 Director Beat at a time (not a static stack of all questions)
    expect(h.host.querySelectorAll('.director-beat-card')).toHaveLength(1);
    expect(h.host.querySelector('.story-stage')?.getAttribute('data-scene')).toBe('soccer');

    // Interactive Quote Cues: tapping a quoted line triggers Pip's live speech bubble on stage
    const quoteBtn = h.host.querySelector<HTMLButtonElement>('[data-quote-cue]');
    expect(quoteBtn).not.toBeNull();
    const expectedQuote = quoteBtn!.dataset.quoteText!;
    quoteBtn!.click();
    expect(h.host.querySelector('.story-stage')?.getAttribute('data-reaction')).toBe('quote');
    expect(h.host.querySelector('[data-role="stage-speech"]')?.textContent).toContain(expectedQuote);
    expect(h.host.querySelector('[data-quote-cue].is-active-cue')).not.toBeNull();

    // Complete all 4 Director beats smoothly across Story 1 (soccer) & Story 2 (skating)
    const allBeats = CART.arena5.passages.flatMap((pas) => pas.questions);
    expect(allBeats).toHaveLength(4);
    for (let i = 0; i < allBeats.length; i++) {
      const q = allBeats[i];
      // After Story 1's 2 beats finish, Story Director smoothly switches to Story 2 (skating)
      if (i === 2) {
        expect(h.host.querySelector('.story-stage')?.getAttribute('data-scene')).toBe('skating');
        const skateQuote = h.host.querySelector<HTMLButtonElement>('[data-quote-cue]')!;
        skateQuote.click();
        expect(h.host.querySelector('[data-role="stage-speech"]')?.textContent).toContain(skateQuote.dataset.quoteText!);
      }
      const correctBtn = h.host.querySelector<HTMLButtonElement>(`[data-q-id="${q.id}"][data-choice="${q.correctIndex}"]`);
      expect(correctBtn, `beat ${q.id}`).not.toBeNull();
      correctBtn!.click();
      expect(h.host.querySelector('.story-stage')?.getAttribute('data-reaction')).toBe('celebrate');
      expect(h.host.querySelectorAll('.clapboard-pip.is-done')).toHaveLength(i + 1);
      vi.advanceTimersByTime(900);
    }

    expect(h.getState().dailyBoards.arena5.readingDone).toBe(true);
    const stage2Btn = h.host.querySelector<HTMLButtonElement>('[data-goto-stage="2"]');
    expect(stage2Btn).not.toBeNull();
    expect(stage2Btn!.disabled).toBe(false);
    stage2Btn!.click();
    expect(h.host.textContent).toContain('Writing Time');
    mounted.destroy?.();
  });
});
