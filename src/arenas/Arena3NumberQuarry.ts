import { sfx } from '../audio/sfx';
import { logExpandedFormSlip, logMathFactSlip } from '../state/storage';
import { renderFocusBar, type FocusStepSpec } from '../ui/FocusBar';
import { icon } from '../ui/icons';
import { attachPipCoach, renderPipStrip } from '../ui/PipCoach';
import { createTouchKeypad, mirrorLiveAnswer, type TouchKeypadController } from '../ui/TouchKeypad';
import type { MathFactCard, NumberLineStoryProblem } from '../weeks/types';
import { layoutNumberLine, renderNumberLineSvg, type NumberLineHop } from './numberLineLayout';
import { expandedHints, factHints, friendlyTenTarget, numberLineHints, ppwHints } from './pipHints';
import {
  BEAT_MS,
  createKeypadSlot,
  createStudio,
  highlightStoryNumbers,
  liveAnswerSlot,
  replayClass,
  shuffleDeck,
  splitStoryQuestion,
  storyLead,
} from './studioKit';
import type { ArenaHostContext, MountedArena } from './types';

type StageKey = '1' | '2' | '3';

/** True when no two neighbouring cards share the same sum (so the answer pattern never repeats back-to-back). */
function hasNoTwinAnswers(deck: readonly MathFactCard[]): boolean {
  return deck.every((c, i) => i === 0 || c.answer !== deck[i - 1].answer);
}

/**
 * The +6 Challenger deck: a deterministic shuffle that never runs straight down the source list,
 * never stacks 3 cards of one tier (+6 / base) in a row, and avoids back-to-back equal answers.
 */
export function buildFactDeck(cards: readonly MathFactCard[], seedText: string): MathFactCard[] {
  let first: MathFactCard[] | null = null;
  for (let salt = 0; salt < 64; salt++) {
    const deck = shuffleDeck(cards, (c) => c.tier, salt === 0 ? seedText : `${seedText}#${salt}`);
    if (hasNoTwinAnswers(deck)) return deck;
    first ??= deck;
  }
  return first ?? [...cards];
}

interface FactQueueItem {
  card: MathFactCard;
  secondChance: boolean;
  missedThisCard: boolean;
}

export type ExpandedSubStep =
  | 'split-a-tens'
  | 'split-a-ones'
  | 'shatter-a'
  | 'split-b-tens'
  | 'split-b-ones'
  | 'shatter-b'
  | 'sum-tens'
  | 'sum-ones'
  | 'bundle'
  | 'final-sum';

export interface ExpandedNotebookState {
  tensSumDone: boolean;
  onesSumDone: boolean;
  bundled: boolean;
}

export interface ExpandedNotebookLine {
  key: 'tens' | 'ones' | 'bridge';
  label: string;
  math: string;
}

/**
 * The finished lines of the Tens & Ones notebook, always TRUE equations in 2nd-grade expanded form.
 * A bundle (10 ones -> 1 ten) never rewrites a sum: `50 + 20 = 70` and `6 + 7 = 13` stay exactly as
 * solved, and the regroup appears as its own honest bridge line `70 + 13 = 80 + 3`.
 */
export function expandedNotebookLines(a: number, b: number, st: ExpandedNotebookState): ExpandedNotebookLine[] {
  const aT = Math.floor(a / 10) * 10;
  const bT = Math.floor(b / 10) * 10;
  const aO = a % 10;
  const bO = b % 10;
  const tens = aT + bT;
  const ones = aO + bO;
  const lines: ExpandedNotebookLine[] = [];
  if (st.tensSumDone) lines.push({ key: 'tens', label: 'Tens', math: `${aT} + ${bT} = ${tens}` });
  if (st.onesSumDone) lines.push({ key: 'ones', label: 'Ones', math: `${aO} + ${bO} = ${ones}` });
  if (st.bundled && ones >= 10) {
    lines.push({ key: 'bridge', label: 'Trade 10 ones', math: `${tens} + ${ones} = ${tens + 10} + ${ones - 10}` });
  }
  return lines;
}

/**
 * The ONE active line of the Tens & Ones card: a quiet kicker plus either a single-box equation
 * (`math` holds exactly one `{box}` = the live answer, and split steps a dim `{later}` blank that is
 * NEVER a second `?`), a tap cue (break a block apart) or the Trade 10 ones action.
 * Every finished side of every equation is TRUE (`40 + 30 = {box}`, `80 + 3 = {box}`).
 */
export interface ExpandedActiveLine {
  kicker: string;
  mode: 'type' | 'tap' | 'trade';
  math: string;
}

export function expandedActiveLine(
  a: number,
  b: number,
  step: ExpandedSubStep,
  bundled: boolean,
): ExpandedActiveLine {
  const aT = Math.floor(a / 10) * 10;
  const bT = Math.floor(b / 10) * 10;
  const aO = a % 10;
  const bO = b % 10;
  const ones = aO + bO;
  const finalTens = bundled ? aT + bT + 10 : aT + bT;
  const finalOnes = bundled ? ones - 10 : ones;
  switch (step) {
    case 'split-a-tens':
      return { kicker: `Split ${a} into Tens & Ones`, mode: 'type', math: `${a} = {box} + {later}` };
    case 'split-a-ones':
      return { kicker: `Split ${a} into Tens & Ones`, mode: 'type', math: `${a} = ${aT} + {box}` };
    case 'shatter-a':
      return { kicker: `Break Apart ${a}`, mode: 'tap', math: `Tap the ${a} block` };
    case 'split-b-tens':
      return { kicker: `Split ${b} into Tens & Ones`, mode: 'type', math: `${b} = {box} + {later}` };
    case 'split-b-ones':
      return { kicker: `Split ${b} into Tens & Ones`, mode: 'type', math: `${b} = ${bT} + {box}` };
    case 'shatter-b':
      return { kicker: `Break Apart ${b}`, mode: 'tap', math: `Tap the ${b} block` };
    case 'sum-tens':
      return { kicker: 'Step 1 · Add the Tens', mode: 'type', math: `${aT} + ${bT} = {box}` };
    case 'sum-ones':
      return { kicker: 'Step 2 · Add the Ones', mode: 'type', math: `${aO} + ${bO} = {box}` };
    case 'bundle':
      return { kicker: `${ones} Ones! Trade 10 Ones for 1 Ten`, mode: 'trade', math: 'Trade 10 ones' };
    case 'final-sum':
      return {
        kicker: 'Step 3 · Put Tens & Ones Together',
        mode: 'type',
        math: `${finalTens} + ${finalOnes} = {box}`,
      };
  }
}

/** Calm default strip text that always matches the CURRENT step (never a stale instruction). */
function expandedIdleMessage(step: ExpandedSubStep): string {
  if (step === 'shatter-a' || step === 'shatter-b') return 'Each tall bar is 10. Each small gem is 1.';
  if (step === 'bundle') return '10 ones make 1 ten.';
  if (step === 'final-sum') return 'Type the total on the keypad.';
  return 'Type the answer on the keypad.';
}

function renderMakeTenBridge(a: number, b: number, autoBridge: boolean): string {
  const big = Math.max(a, b);
  const small = Math.min(a, b);
  const need = Math.max(0, 10 - big);
  const canBridge = a + b > 10 && need > 0 && small >= need;
  const rem = small - need;

  const frame1Cells = Array.from({ length: 10 }, (_, i) => {
    if (i < big) return `<span class="tf-dot dot-a"></span>`;
    if (canBridge && autoBridge && i < 10) return `<span class="tf-dot dot-bridged"></span>`;
    return `<span class="tf-dot dot-empty"></span>`;
  }).join('');

  const frame2Cells = Array.from({ length: 10 }, (_, i) => {
    if (canBridge && autoBridge) {
      if (i < rem) return `<span class="tf-dot dot-b"></span>`;
      if (i < small) return `<span class="tf-dot dot-moved-out"></span>`;
      return `<span class="tf-dot dot-empty"></span>`;
    }
    if (i < small) return `<span class="tf-dot dot-b"></span>`;
    return `<span class="tf-dot dot-empty"></span>`;
  }).join('');

  return `
    <div class="make-ten-box ${autoBridge ? 'bridge-active' : ''}">
      <div class="make-ten-title">
        ${
          canBridge && autoBridge
            ? `Make 10: move <strong>${need}</strong> &rarr; <strong>10 + ${rem} = ?</strong>`
            : `Ten-frame: ${big} + ${small}`
        }
      </div>
      <div class="ten-frames-row">
        <div class="ten-frame">
          <div class="tf-caption tabular-num">${big}${canBridge && autoBridge ? ` + ${need} = 10` : ''}</div>
          <div class="tf-grid">${frame1Cells}</div>
        </div>
        ${canBridge && autoBridge ? `<div class="bridge-arrow">&larr; Move ${need}</div>` : `<div class="bridge-plus">+</div>`}
        <div class="ten-frame">
          <div class="tf-caption tabular-num">${canBridge && autoBridge ? `${rem} left` : `${small}`}</div>
          <div class="tf-grid">${frame2Cells}</div>
        </div>
      </div>
    </div>
  `;
}

/** Default number-line box before the first on-screen measurement (jsdom / first paint). */
const NL_DEFAULT_SIZE = { w: 640, h: 132 } as const;

function buildNumberLineSvg(
  startVal: number,
  hops: readonly NumberLineHop[],
  size: { w: number; h: number },
): string {
  return renderNumberLineSvg(layoutNumberLine(startVal, hops, size.w, size.h));
}

// ---------------------------------------------------------------------------------------------
// Story Problems · Parts & Whole tap-to-place bar model
// ---------------------------------------------------------------------------------------------

export type PpwSlot = 'whole' | 'p1' | 'p2';
export const PPW_SLOTS: readonly PpwSlot[] = ['whole', 'p1', 'p2'];

/** The tappable chips under the bar: the two story numbers we know, then `?` (in story order). */
export function ppwChips(st: NumberLineStoryProblem): string[] {
  return st.missingRole === 'whole'
    ? [String(st.part1), String(st.part2), '?']
    : [String(st.whole), String(st.part1), '?'];
}

/** The chip that belongs on the ALL TOGETHER (Whole) bar. */
export function ppwExpectedWhole(st: NumberLineStoryProblem): string {
  return st.missingRole === 'whole' ? '?' : String(st.whole);
}

/**
 * Grounded, zero-spoiler feedback for a full bar with the wrong chip on the Whole: says WHY that
 * number is a Part (or why the Whole is not a mystery) in this story. Never names the answer.
 */
export function ppwWholeFeedback(st: NumberLineStoryProblem, chipOnWhole: string): string {
  const unit = st.unit ?? 'things';
  if (st.missingRole === 'whole') {
    return `${chipOnWhole} ${unit} are just one group, so ${chipOnWhole} is a PART. The WHOLE is all the ${unit} together. Do we know that number yet?`;
  }
  if (chipOnWhole === '?') {
    return `The story tells us how many ${unit} there were at the start, so the WHOLE is not a mystery. Which number is the big starting amount?`;
  }
  return `${chipOnWhole} ${unit} went away, so ${chipOnWhole} is just a PART. The WHOLE is how many ${unit} there were at the very start.`;
}

/**
 * Arena 3 — Number-Block Quarry (1-on-1 Focus Studio)
 * Strict 3-step sequential mastery lock with 3-Dot Progress Stepper:
 * - Step 1: +6 Challenger Deck (physical 0-9 keyboard + touch keypad, auto Make-10 Bridge on misses, 2-turn re-queue)
 * - Step 2: Add Tens & Ones in expanded form (#1 guided, #2-#4 split / break apart / add / trade 10 ones),
 *           every line a TRUE equation (see expandedNotebookLines), the live answer in the hero
 * - Step 3: Story Problems: Parts & Whole gate + Open Number Line, the question as the hero
 */
export function mountArena3NumberQuarry(
  container: HTMLElement,
  ctx: ArenaHostContext,
): MountedArena {
  const kit = createStudio(container);
  const keypad = createKeypadSlot<TouchKeypadController>(container);
  const data = ctx.cartridge.arena3;
  const isStage1Done = () => ctx.getState().dailyBoards.arena3.flashcardsDone;
  const isStage2Done = () => ctx.getState().dailyBoards.arena3.expandedDone;
  const isStage3Done = () => ctx.getState().dailyBoards.arena3.numberLineDone;

  let activeStage: StageKey = !isStage1Done() ? '1' : !isStage2Done() ? '2' : !isStage3Done() ? '3' : '1';
  /** Turn counter for the +6 deck (each new card glides in once). */
  let factTurn = 0;
  /** True while a solved prompt holds its calm guided beat. */
  let solved = false;

  // Step 1 state (shuffled deck + 2-turn Second-Chance re-queue)
  const factDeck = buildFactDeck(
    data.flashcards,
    `${ctx.cartridge.weekId}:${ctx.getState().lastActiveDate}:facts`,
  );
  let factQueue: FactQueueItem[] = factDeck.map((c) => ({
    card: c,
    secondChance: false,
    missedThisCard: false,
  }));
  /** Crystal Progress track: one pip per card, in deck order (never shows a sum). */
  const factStatus = new Map<string, 'mastered' | 'retry'>();
  let factMastered = 0;
  let factStreak = 0;
  let showTenFrame = false;
  let showMakeTenBridge = false;
  let factFeedback = '';
  let factTone: 'neutral' | 'good' | 'gold' | 'warn' = 'neutral';

  // Step 2 state
  let expIdx = 0;
  let expStep: ExpandedSubStep = 'shatter-a';
  let aShattered = false;
  let bShattered = false;
  let aJustShattered = false;
  let bJustShattered = false;
  let tensSumDone = false;
  let onesSumDone = false;
  let bundled = false;
  let expFeedback = '';
  let expTone: 'neutral' | 'good' | 'warn' = 'neutral';

  // Step 3 state
  let storyIdx = 0;
  /** Which chip (index into ppwChips) sits on each bar slot. */
  let ppwPlaced: Record<PpwSlot, number | null> = { whole: null, p1: null, p2: null };
  /** A chip tapped first (waiting for a slot), or a slot tapped first (waiting for a chip). */
  let ppwPickedChip: number | null = null;
  let ppwPickedSlot: PpwSlot | null = null;
  let ppwWrongWhole = false;
  let ppwSolved = false;
  /** True once the bar model is right: the Open Number Line + keypad take over. */
  let coachUnlocked = false;
  let nlCurrent = data.storyProblems[0]?.startValue ?? 0;
  let nlHops: NumberLineHop[] = [];
  /** On-screen px box of the number-line SVG (1 viewBox unit = 1 px). */
  let nlSize: { w: number; h: number } = { ...NL_DEFAULT_SIZE };
  let nlRescueLanding: number | 'edge' | null = null;
  let nlFeedback = '';
  let nlTone: 'neutral' | 'good' | 'warn' = 'neutral';

  const isExpandedTapOnly = (): boolean =>
    expStep === 'shatter-a' || expStep === 'shatter-b' || expStep === 'bundle';

  const initExpandedProblem = (idx: number) => {
    expIdx = idx;
    const prob = data.expandedProblems[idx];
    aShattered = false;
    bShattered = false;
    aJustShattered = false;
    bJustShattered = false;
    tensSumDone = false;
    onesSumDone = false;
    bundled = false;
    expFeedback = '';
    expTone = 'neutral';
    if (!prob) return;
    expStep = prob.guidedModel ? 'shatter-a' : 'split-a-tens';
  };

  const initStoryProblem = (idx: number) => {
    storyIdx = idx;
    const st = data.storyProblems[idx];
    ppwPlaced = { whole: null, p1: null, p2: null };
    ppwPickedChip = null;
    ppwPickedSlot = null;
    ppwWrongWhole = false;
    ppwSolved = false;
    coachUnlocked = false;
    nlCurrent = st?.startValue ?? 0;
    nlHops = [];
    nlRescueLanding = null;
    nlFeedback = '';
    nlTone = 'neutral';
  };

  initExpandedProblem(0);
  initStoryProblem(0);

  // "Ask Pip" 3-step hint ladder (resets on every new prompt, including each Block-Shatter micro-step)
  const pip = attachPipCoach(container, () => render());
  const currentPipPrompt = (): string | null => {
    if (activeStage === '1') return factQueue[0] ? `fact-${factTurn}` : null;
    if (activeStage === '2') return data.expandedProblems[expIdx] ? `exp-${expIdx}-${expStep}` : null;
    if (!data.storyProblems[storyIdx]) return null;
    return coachUnlocked ? `nl-${storyIdx}` : `ppw-${storyIdx}`;
  };
  /** Which part of the Block-Shatter workspace Hint 2 lights up. */
  const pipFocusForStep = (): string => {
    switch (expStep) {
      case 'split-a-tens':
      case 'split-b-tens':
        return 'tens-digit';
      case 'split-a-ones':
      case 'split-b-ones':
        return 'ones-digit';
      case 'sum-tens':
        return 'tens-row';
      case 'sum-ones':
        return 'ones-row';
      case 'final-sum':
        return 'totals';
      default:
        return 'action';
    }
  };
  const digitSpans = (n: number): string =>
    n >= 10
      ? `<span class="digit-tens">${Math.floor(n / 10)}</span><span class="digit-ones">${n % 10}</span>`
      : `<span class="digit-ones">${n}</span>`;

  const renderTenPillars = (
    tensVal: number,
    onesVal: number,
    colorClass: string,
    popAnim: boolean,
  ): string => {
    const numPillars = Math.floor(tensVal / 10);
    const pillars = Array.from(
      { length: numPillars },
      () => `<span class="ten-pillar ${colorClass}" title="10">10</span>`,
    ).join('');
    const gems = Array.from(
      { length: onesVal },
      () => `<span class="one-gem ${colorClass}" title="1"></span>`,
    ).join('');
    return `
      <div class="shattered-blocks ${popAnim ? 'shatter-pop' : ''}">
        <div class="pillars-group">${pillars}</div>
        <div class="gems-group">${gems}</div>
      </div>
    `;
  };

  const renderStage1 = (): string => {
    const item = factQueue[0];
    if (!item) {
      return `
        <div class="studio-card center-stack">
          <div class="complete-emblem">${icon('check', 28)}</div>
          <h2>+6 Facts Done!</h2>
          <p>Great job! Next up: add tens and ones.</p>
          <button type="button" class="big-btn gold" data-goto-stage="2">
            ${icon('pickaxe', 17)}
            <span>Next: Tens &amp; Ones</span>
            ${icon('chevronRight', 16)}
          </button>
        </div>
      `;
    }
    const { card } = item;
    const total = factDeck.length;
    const heat = Math.min(3, factStreak);
    return `
      <div class="studio-card quarry-workstation" data-pk="s1-deck">
        <div class="studio-head">
          <h2>+6 Facts</h2>
        </div>

        <div class="fact-layout workstation-grid">
          <div class="fact-main-col">
            <div class="fact-card-box arena-hero glide-in ${card.tier === 'plus6' ? 'tier-plus6' : ''} ${solved ? 'is-solved' : ''}" data-pk="fact-${factTurn}">
              <span class="solve-burst crystal-shards" aria-hidden="true">${'<i></i>'.repeat(8)}</span>
              <div class="fact-card-top">
                <span class="fact-tier-badge">${card.tag}</span>
                ${item.secondChance ? `<span class="second-chance-pill">${icon('sparkle', 13)} Try it again</span>` : ''}
              </div>
              <div class="fact-equation math-hero-equation tabular-num">${card.a} + ${card.b} = ${liveAnswerSlot(solved ? String(card.answer) : '', { chars: 2, locked: solved, extraClass: `eq-q ${solved ? 'is-cracked' : ''}` })}</div>
            </div>

            <div class="crystal-track" role="progressbar" aria-label="Facts done" aria-valuemin="0" aria-valuemax="${total}" aria-valuenow="${factMastered}">
              <div class="crystal-track-head">
                <span class="crystal-track-count tabular-num">Mastered <strong>${factMastered}/${total}</strong></span>
                <span class="streak-flame heat-${heat} tabular-num">${icon('flame', 15)} Streak <strong>${factStreak}</strong></span>
                <button type="button" class="pill-btn secondary crystal-tool-btn" data-action="toggle-ten-frame">
                  ${icon('gem', 13)}
                  <span>${showTenFrame ? 'Hide Ten-Frame' : 'Ten-Frame'}</span>
                </button>
              </div>
              <div class="crystal-pips">
                ${factDeck
                  .map((c) => {
                    const status = factStatus.get(c.id);
                    const cls =
                      status === 'mastered'
                        ? 'is-mastered'
                        : c.id === card.id
                          ? 'is-current'
                          : status === 'retry'
                            ? 'is-retry'
                            : '';
                    return `<span class="crystal-pip ${cls}" data-card="${c.id}"></span>`;
                  })
                  .join('')}
              </div>
            </div>

            ${showTenFrame || showMakeTenBridge || pip.ladder.level >= 2 ? renderMakeTenBridge(card.a, card.b, showMakeTenBridge || pip.ladder.level >= 2) : ''}
            ${renderPipStrip({
              message: factFeedback || 'Type the answer.',
              tone: factTone,
              ladder: pip.ladder,
              hints: factHints(card),
            })}
          </div>
          <div class="fact-keypad-col" data-mount="fact-keypad"></div>
        </div>
      </div>
    `;
  };

  const renderStage2 = (): string => {
    const prob = data.expandedProblems[expIdx];
    if (!prob) {
      return `
        <div class="studio-card center-stack">
          <div class="complete-emblem">${icon('check', 28)}</div>
          <h2>Tens &amp; Ones Done!</h2>
          <p>You added tens and ones like a pro. Next up: story problems!</p>
          <button type="button" class="big-btn gold" data-goto-stage="3">
            ${icon('compass', 17)}
            <span>Next: Story Problems</span>
            ${icon('chevronRight', 16)}
          </button>
        </div>
      `;
    }

    const aT = Math.floor(prob.a / 10) * 10;
    const aO = prob.a % 10;
    const bT = Math.floor(prob.b / 10) * 10;
    const bO = prob.b % 10;
    const sum = prob.a + prob.b;

    // Goal (calm pill, never a box) vs the ONE active step (huge, holds the only live answer box)
    const active = expandedActiveLine(prob.a, prob.b, expStep, bundled);
    const pipGlow = pip.ladder.level >= 2 && active.mode === 'type' ? 'is-pip-glow' : '';
    let activeHtml: string;
    if (active.mode === 'type') {
      // Fixed-width box (zero sideways shift while typing); room for 3 digits where a sum can reach 100+
      const chars = expStep === 'sum-tens' || expStep === 'final-sum' ? 3 : 2;
      const box = solved
        ? liveAnswerSlot(String(sum), { chars, locked: true })
        : liveAnswerSlot('', { chars });
      const math = active.math
        .replace('{box}', box)
        .replace('{later}', `<span class="exp-later" aria-hidden="true"></span>`);
      activeHtml = `<div class="math-hero-equation exp-active-eq tabular-num" data-role="exp-active-eq">${math}</div>`;
    } else if (active.mode === 'trade') {
      activeHtml = `<button type="button" class="big-btn gold bundle-btn" data-action="bundle-ten">${icon('sparkle', 20)}<span>${active.math}</span></button>`;
    } else {
      activeHtml = `<div class="exp-tap-cue">${icon('pickaxe', 26)}<span>${active.math}</span></div>`;
    }
    const notebook = expandedNotebookLines(prob.a, prob.b, { tensSumDone, onesSumDone, bundled });
    const blockHint = (ready: boolean) => (ready ? 'Tap to break apart' : '&nbsp;');

    return `
      <div class="studio-card glide-in exp-card" data-pk="s2-${expIdx}" data-exp-step="${expStep}" data-exp-a="${prob.a}" data-exp-b="${prob.b}">
        <div class="studio-head">
          <div class="story-header-row">
            <h2>Add Tens &amp; Ones <span class="head-count tabular-num">${expIdx + 1}/${data.expandedProblems.length}</span></h2>
            ${prob.guidedModel ? `<span class="guided-pill">Pip shows you</span>` : `<span class="scaffold-pill">Your Turn</span>`}
          </div>
        </div>

        <div class="exp-goal-row">
          <span class="exp-goal-pill tabular-num ${solved ? 'is-done' : ''}" data-role="exp-goal">${
            solved ? `${prob.a} + ${prob.b} = ${sum} ${icon('check', 18)}` : `Solve: ${prob.a} + ${prob.b}`
          }</span>
        </div>

        <div class="arena-hero exp-hero ${pipGlow}" data-role="exp-active">
          <div class="exp-kicker">${active.kicker}</div>
          <div class="exp-active-slot">${activeHtml}</div>
        </div>

        <div class="shatter-workspace ${solved ? 'is-solved' : ''} ${pip.ladder.level >= 2 ? `pip-focus-${pipFocusForStep()}` : ''}">
          <div class="shatter-left">
            <div class="block-pair-grid">
              <div class="shatter-slot">
                ${
                  aShattered
                    ? `
                  <div class="split-equation-tag tabular-num">${prob.a} = <strong>${aT} + ${aO}</strong></div>
                  ${renderTenPillars(aT, aO, 'col-amethyst', aJustShattered)}
                `
                    : `
                  <button type="button" class="voxel-ore-block block-a ${expStep === 'shatter-a' ? 'pulse-ready' : ''}" data-action="shatter-a" ${expStep === 'shatter-a' ? '' : 'disabled'}>
                    <span class="ore-num tabular-num ${expStep.startsWith('split-a') ? 'is-pip-subject' : ''}">${digitSpans(prob.a)}</span>
                    <small>${blockHint(expStep === 'shatter-a')}</small>
                  </button>
                `
                }
              </div>

              <div class="shatter-slot">
                ${
                  bShattered
                    ? `
                  <div class="split-equation-tag tabular-num">${prob.b} = <strong>${bT} + ${bO}</strong></div>
                  ${renderTenPillars(bT, bO, 'col-rose', bJustShattered)}
                `
                    : `
                  <button type="button" class="voxel-ore-block block-b ${expStep === 'shatter-b' ? 'pulse-ready' : ''}" data-action="shatter-b" ${expStep === 'shatter-b' ? '' : 'disabled'}>
                    <span class="ore-num tabular-num ${expStep.startsWith('split-b') ? 'is-pip-subject' : ''}">${digitSpans(prob.b)}</span>
                    <small>${blockHint(expStep === 'shatter-b')}</small>
                  </button>
                `
                }
              </div>
            </div>

            <div class="expanded-tally-box" data-role="exp-trail">${notebook
              .map(
                (line) =>
                  `<div class="tally-row tally-${line.key} tabular-num"><span class="tally-label">${line.label}</span><strong class="tally-math">${line.math}</strong></div>`,
              )
              .join('')}</div>

            ${renderPipStrip({
              message: expFeedback || expandedIdleMessage(expStep),
              tone: expTone,
              ladder: pip.ladder,
              hints: expandedHints(prob, expStep, bundled),
            })}
          </div>

          <div class="shatter-keypad-col" data-mount="expanded-keypad"></div>
        </div>
      </div>
    `;
  };

  const renderStage3 = (): string => {
    const st = data.storyProblems[storyIdx];
    if (!st) {
      return `
        <div class="studio-card center-stack">
          <div class="complete-emblem is-gold">${icon('starFilled', 30)}</div>
          <h2>Number-Block Quarry Mastered</h2>
          <p>You did +6 facts, tens and ones, and story problems! +25 bonus blocks.</p>
          <button type="button" class="big-btn gold" data-action="close">
            ${icon('sparkle', 17)}
            <span>Return to Sanctuary</span>
          </button>
        </div>
      `;
    }

    const chips = ppwChips(st);
    const slotHtml = (slot: PpwSlot, tag: string) => {
      const chipIdx = ppwPlaced[slot];
      const val = chipIdx === null ? '' : chips[chipIdx];
      const cls = [
        'ppw-slot',
        slot === 'whole' ? 'ppw-slot-whole' : 'ppw-slot-part',
        val ? 'is-filled' : 'is-empty',
        val === '?' ? 'is-q' : '',
        ppwPickedSlot === slot ? 'is-picked' : '',
        ppwPickedChip !== null && !ppwSolved ? 'is-target' : '',
        slot === 'whole' && ppwWrongWhole ? 'is-wrong' : '',
      ]
        .filter(Boolean)
        .join(' ');
      return `<button type="button" class="${cls}" data-ppw-slot="${slot}" aria-label="${tag}: ${val || 'empty'}" ${ppwSolved ? 'disabled' : ''}>
        <span class="ppw-slot-tag">${tag}</span>
        <span class="ppw-slot-val tabular-num">${val || '&nbsp;'}</span>
      </button>`;
    };
    const placedChips = new Set(PPW_SLOTS.map((s) => ppwPlaced[s]).filter((i): i is number => i !== null));
    const chipTray = chips
      .map((c, i) => {
        const cls = [
          'ppw-chip',
          'tabular-num',
          c === '?' ? 'is-q' : '',
          placedChips.has(i) ? 'is-placed' : '',
          ppwPickedChip === i ? 'is-picked' : '',
        ]
          .filter(Boolean)
          .join(' ');
        return `<button type="button" class="${cls}" data-ppw-chip="${i}" aria-pressed="${ppwPickedChip === i}" ${ppwSolved ? 'disabled' : ''}>${c}</button>`;
      })
      .join('');
    const ppwIdle =
      ppwPickedChip !== null
        ? `Now tap a spot on the bar for ${chips[ppwPickedChip]}.`
        : ppwPickedSlot !== null
          ? 'Now tap a number for that spot.'
          : 'Tap a number, then tap its spot on the bar. Then Check.';

    const friendlyTarget = friendlyTenTarget(st, nlCurrent);
    const friendlyDelta = friendlyTarget - nlCurrent;
    const friendlyLabel =
      friendlyDelta === 0
        ? 'Next ten'
        : `Next ten (${friendlyDelta > 0 ? `+${friendlyDelta}` : `${friendlyDelta}`})`;
    const { body, question } = splitStoryQuestion(st.story);
    const heroSlot = solved
      ? ` ${liveAnswerSlot(String(st.targetAnswer), { chars: 3, locked: true })}`
      : coachUnlocked
        ? ` ${liveAnswerSlot('', { chars: 3 })}`
        : '';

    return `
      <div class="studio-card glide-in story-card ${solved ? 'is-solved' : ''}" data-pk="s3-${storyIdx}">
        <div class="studio-head">
          <div class="story-header-row">
            <h2>Story Problem <span class="head-count tabular-num">${storyIdx + 1}/${data.storyProblems.length}</span></h2>
          </div>
        </div>

        <div class="arena-hero story-hero">
          ${storyLead(highlightStoryNumbers(body), 'story-problem-text')}
          <div class="arena-hero-prompt math-hero-question story-question">${question}${heroSlot}</div>
        </div>

        ${
          coachUnlocked
            ? ''
            : `
        <section class="ppw-gate-box ppw-bar-gate ${ppwSolved ? 'is-solved' : ''} ${pip.ladder.level >= 2 ? 'pip-glow-whole' : ''}" data-pk="ppw-${storyIdx}">
          <p class="ppw-bar-title">Build the story bar — put <span class="ppw-q-inline">?</span> on what we need to find</p>
          <div class="ppw-bar-model">
            ${slotHtml('whole', 'ALL TOGETHER (Whole)')}
            <div class="ppw-bar-parts">
              ${slotHtml('p1', 'PART')}
              <span class="ppw-plus" aria-hidden="true">+</span>
              ${slotHtml('p2', 'PART')}
            </div>
          </div>
          <div class="ppw-chip-row">
            <div class="ppw-chip-tray" role="group" aria-label="Story numbers">${chipTray}</div>
            <button type="button" class="big-btn primary ppw-check-btn" data-action="check-ppw" ${ppwSolved ? 'disabled' : ''}>
              ${icon('check', 18)}
              <span>Check</span>
            </button>
          </div>
        </section>
        `
        }

        ${
          coachUnlocked
            ? `
          <div class="nl-workspace">
            <div class="nl-left">
              ${buildNumberLineSvg(st.startValue, nlHops, nlSize)}
              <div class="hop-buttons-row">
                <button type="button" class="hop-btn tabular-num" data-hop="-10" ${nlCurrent < 10 ? 'disabled' : ''}>-10</button>
                <button type="button" class="hop-btn tabular-num" data-hop="-1" ${nlCurrent < 1 ? 'disabled' : ''}>-1</button>
                <button type="button" class="hop-btn friendly tabular-num ${pip.ladder.level >= 2 && friendlyDelta !== 0 ? 'is-pip-target' : ''}" data-hop="${friendlyDelta}" ${friendlyDelta === 0 ? 'disabled' : ''}>
                  ${friendlyLabel}
                </button>
                <button type="button" class="hop-btn tabular-num" data-hop="1" ${nlCurrent > 119 ? 'disabled' : ''}>+1</button>
                <button type="button" class="hop-btn tabular-num" data-hop="10" ${nlCurrent > 110 ? 'disabled' : ''}>+10</button>
                <button type="button" class="pill-btn secondary" data-action="reset-hops">Reset</button>
              </div>
              ${renderPipStrip({
                message: nlFeedback || `You are on ${nlCurrent}. Hop, then type the answer.`,
                tone: nlTone,
                ladder: pip.ladder,
                hints: numberLineHints(st, nlCurrent, nlRescueLanding),
              })}
            </div>
            <div class="nl-keypad-col" data-mount="nl-keypad"></div>
          </div>
        `
            : renderPipStrip({
                message: nlFeedback || ppwIdle,
                tone: nlTone,
                ladder: pip.ladder,
                hints: ppwHints(st),
              })
        }
      </div>
    `;
  };

  const render = () => {
    pip.ladder.setPrompt(currentPipPrompt());
    const s1 = isStage1Done();
    const s2 = isStage2Done();
    const s3 = isStage3Done();
    const steps: FocusStepSpec[] = [
      { id: '1', label: '+6 Facts', done: s1, unlocked: true },
      { id: '2', label: 'Add Tens & Ones', done: s2, unlocked: s1 },
      { id: '3', label: 'Story Problems', done: s3, unlocked: s1 && s2 },
    ];

    kit.patch(`
      <div class="focus-studio arena-quarry">
        ${renderFocusBar({
          title: 'Number-Block Quarry',
          steps,
          activeStepId: activeStage,
          ctx,
        })}
        ${activeStage === '1' ? renderStage1() : activeStage === '2' ? renderStage2() : renderStage3()}
      </div>
    `);

    // Clear one-shot shatter pop flags after paint
    aJustShattered = false;
    bJustShattered = false;

    syncKeypads();
    syncNumberLineSize();
  };

  /**
   * The number line is laid out in real screen pixels: measure the SVG's CSS box and, if it differs
   * from the size it was drawn for, redraw it at exactly that size (same frame — no visible jump).
   */
  const syncNumberLineSize = () => {
    const svg = container.querySelector<SVGSVGElement>('.number-line-svg');
    if (!svg) return;
    // Inner (content) box: the viewBox maps onto it, so 1 unit = 1 CSS px exactly.
    const w = Math.round(svg.clientWidth);
    const h = Math.round(svg.clientHeight);
    if (w < 120 || h < 60) return; // not laid out (jsdom / hidden): keep the default box
    if (Math.abs(w - nlSize.w) <= 1 && Math.abs(h - nlSize.h) <= 1) return;
    nlSize = { w, h };
    const st = data.storyProblems[storyIdx];
    if (!st) return;
    const tpl = document.createElement('template');
    tpl.innerHTML = buildNumberLineSvg(st.startValue, nlHops, nlSize).trim();
    const fresh = tpl.content.firstElementChild;
    if (fresh) svg.replaceWith(fresh);
  };
  const resizeObserver =
    typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => syncNumberLineSize());
  resizeObserver?.observe(container);

  /** Solved prompt: input locks for a calm beat, then `advance` runs and the next prompt glides in. */
  const solveWithBeat = (advance: () => void) => {
    solved = true;
    kit.beat.run(BEAT_MS.advance, () => {
      solved = false;
      advance();
      render();
    });
    render();
  };

  const slipWithBeat = (selector: string) => {
    kit.beat.run(BEAT_MS.slip);
    keypad.current()?.setValue('');
    render();
    replayClass(container.querySelector(selector), 'wobble');
  };

  const submitFact = (item: FactQueueItem, val: string) => {
    if (kit.beat.busy || factQueue[0] !== item) return;
    const entered = parseInt(val, 10);
    if (entered === item.card.answer) {
      showMakeTenBridge = false;
      pip.ladder.hideBubble();
      if (item.missedThisCard) {
        sfx.playSparkle();
        factStatus.set(item.card.id, 'retry');
        factTone = 'good';
        factFeedback = `Yes! ${item.card.a} + ${item.card.b} = ${item.card.answer}. It comes back soon.`;
      } else {
        factStatus.set(item.card.id, 'mastered');
        factMastered++;
        factStreak++;
        sfx.playGoldenCrit();
        const bonus = factStreak >= 3 ? 12 : 8;
        ctx.awardGems(bonus, `Fact ${item.card.a}+${item.card.b}`);
        factTone = 'gold';
        factFeedback = `Yes! ${item.card.a} + ${item.card.b} = ${item.card.answer}.`;
      }
      solveWithBeat(() => {
        factQueue.shift();
        if (item.missedThisCard) {
          const insertIdx = Math.min(2, factQueue.length);
          factQueue.splice(insertIdx, 0, {
            card: item.card,
            secondChance: true,
            missedThisCard: false,
          });
        }
        factTurn++;
        if (factQueue.length === 0) {
          const alreadyDone = isStage1Done();
          ctx.updateState((s) => ({
            ...s,
            dailyBoards: {
              ...s.dailyBoards,
              arena3: { ...s.dailyBoards.arena3, flashcardsDone: true },
            },
          }));
          if (!alreadyDone) ctx.awardBlocks(10, '+6 Facts');
          const starRes = ctx.completeArena(3);
          if (starRes.newlyAwarded) {
            ctx.toast('Arena 3 Star & +25 Bonus Blocks earned!', 'gold');
          } else {
            ctx.toast('+6 Facts done! Tens & Ones is open.', 'gold');
          }
        } else {
          sfx.playGlideIn();
        }
      });
      return;
    }

    sfx.playRewindShield();
    item.missedThisCard = true;
    pip.ladder.recordMiss();
    factStreak = 0;
    showMakeTenBridge = true;
    factTone = 'warn';
    const big = Math.max(item.card.a, item.card.b);
    const small = Math.min(item.card.a, item.card.b);
    const need = 10 - big;
    factFeedback =
      item.card.answer > 10 && need > 0
        ? `Try again! Move ${need} from ${small} to make 10, then add the rest.`
        : `Try again! Count the dots.`;
    ctx.updateState((s) => logMathFactSlip(s, `${item.card.a} + ${item.card.b}`, item.card.answer));
    slipWithBeat('.fact-main-col');
  };

  const nudgeExpandedTapTarget = () => {
    if (kit.beat.busy || solved || !isExpandedTapOnly()) return;
    sfx.playSoftBoing();
    pip.ladder.hideBubble();
    expTone = 'neutral';
    expFeedback =
      expStep === 'bundle'
        ? 'Tap the gold Trade 10 ones button first.'
        : 'Tap the glowing block first.';
    render();
    const targetSel = expStep === 'bundle' ? '.bundle-btn' : `[data-action="${expStep}"]`;
    replayClass(container.querySelector(targetSel), 'wobble');
  };

  const submitExpanded = (problemIdx: number, val: string) => {
    const prob = data.expandedProblems[problemIdx];
    if (!prob || kit.beat.busy || problemIdx !== expIdx) return;
    if (isExpandedTapOnly()) {
      nudgeExpandedTapTarget();
      return;
    }
    const aT = Math.floor(prob.a / 10) * 10;
    const aO = prob.a % 10;
    const bT = Math.floor(prob.b / 10) * 10;
    const bO = prob.b % 10;
    const rawTens = aT + bT;
    const rawOnes = aO + bO;
    const finalSum = prob.a + prob.b;

    const entered = parseInt(val, 10);
    let expected = 0;
    if (expStep === 'split-a-tens') expected = aT;
    else if (expStep === 'split-a-ones') expected = aO;
    else if (expStep === 'split-b-tens') expected = bT;
    else if (expStep === 'split-b-ones') expected = bO;
    else if (expStep === 'sum-tens') expected = rawTens;
    else if (expStep === 'sum-ones') expected = rawOnes;
    else if (expStep === 'final-sum') expected = finalSum;

    if (entered !== expected) {
      sfx.playRewindShield();
      expTone = 'warn';
      pip.ladder.recordMiss();
      ctx.updateState((s) => logExpandedFormSlip(s));
      if (expStep === 'split-a-tens' || expStep === 'split-b-tens') {
        const targetNum = expStep === 'split-a-tens' ? prob.a : prob.b;
        expFeedback = `Try again! The ${Math.floor(targetNum / 10)} in ${targetNum} means ${Math.floor(targetNum / 10)} tens.`;
      } else {
        expFeedback = `Try again!`;
      }
      slipWithBeat('.shatter-workspace');
      return;
    }

    sfx.playSparkle();
    expTone = 'good';
    keypad.current()?.clear();
    if (expStep === 'split-a-tens') {
      expStep = 'split-a-ones';
      expFeedback = `Yes! ${aT / 10} tens is ${aT}.`;
    } else if (expStep === 'split-a-ones') {
      expStep = 'shatter-a';
      expFeedback = `Yes! ${prob.a} = ${aT} + ${aO}.`;
    } else if (expStep === 'split-b-tens') {
      expStep = 'split-b-ones';
      expFeedback = `Yes! ${bT / 10} tens is ${bT}.`;
    } else if (expStep === 'split-b-ones') {
      expStep = 'shatter-b';
      expFeedback = `Yes! ${prob.b} = ${bT} + ${bO}.`;
    } else if (expStep === 'sum-tens') {
      tensSumDone = true;
      expStep = 'sum-ones';
      expFeedback = `Yes! ${aT} + ${bT} = ${rawTens}.`;
    } else if (expStep === 'sum-ones') {
      onesSumDone = true;
      expStep = rawOnes >= 10 ? 'bundle' : 'final-sum';
      expFeedback =
        rawOnes >= 10
          ? `Yes! ${aO} + ${bO} = ${rawOnes}.`
          : `Yes! ${aO} + ${bO} = ${rawOnes}.`;
    } else if (expStep === 'final-sum') {
      sfx.playGoldenCrit();
      ctx.awardGems(20, `Expanded Form ${prob.a}+${prob.b}`);
      expFeedback = `Yes! ${prob.a} + ${prob.b} = ${finalSum}.`;
      solveWithBeat(() => {
        if (expIdx + 1 >= data.expandedProblems.length) {
          expIdx++;
          const alreadyDone = isStage2Done();
          ctx.updateState((s) => ({
            ...s,
            dailyBoards: {
              ...s.dailyBoards,
              arena3: { ...s.dailyBoards.arena3, expandedDone: true },
            },
          }));
          if (!alreadyDone) ctx.awardBlocks(10, 'Tens & Ones');
          const starRes = ctx.completeArena(3);
          if (starRes.newlyAwarded) {
            ctx.toast('Arena 3 Star & +25 Bonus Blocks earned!', 'gold');
          } else {
            ctx.toast('Tens & Ones done! Story Problems are open.', 'gold');
          }
        } else {
          initExpandedProblem(expIdx + 1);
          expFeedback = `Here comes the next one!`;
          expTone = 'good';
          sfx.playGlideIn();
        }
      });
      return;
    }
    // Micro-step inside one problem: a short calm settle (no mash-through)
    kit.beat.run(BEAT_MS.settle, render);
    render();
  };

  const submitNumberLine = (problemIdx: number, val: string) => {
    const st = data.storyProblems[problemIdx];
    if (!st || kit.beat.busy || problemIdx !== storyIdx) return;
    const entered = parseInt(val, 10);
    if (entered === st.targetAnswer) {
      sfx.playGoldenCrit();
      ctx.awardGems(22, `Number Line: ${st.title}`);
      nlTone = 'good';
      nlFeedback = `Yes! The answer is ${st.targetAnswer}.`;
      solveWithBeat(() => {
        if (storyIdx + 1 >= data.storyProblems.length) {
          storyIdx++;
          const alreadyDone = isStage3Done();
          ctx.updateState((s) => ({
            ...s,
            dailyBoards: {
              ...s.dailyBoards,
              arena3: { ...s.dailyBoards.arena3, numberLineDone: true },
            },
          }));
          if (!alreadyDone) ctx.awardBlocks(10, 'Story Problems');
          const starRes = ctx.completeArena(3);
          if (starRes.newlyAwarded) {
            ctx.toast('Arena 3 Star & +25 Bonus Blocks earned!', 'gold');
          }
        } else {
          initStoryProblem(storyIdx + 1);
          sfx.playGlideIn();
        }
      });
      return;
    }
    sfx.playRewindShield();
    nlTone = 'warn';
    pip.ladder.recordMiss();
    nlFeedback = `Try again! ${st.hint}`;
    slipWithBeat('.nl-workspace');
  };

  /** The live answer shows up in the huge foreground question, so the keypad keeps no 2nd readout. */
  const mirror = (val: string) => mirrorLiveAnswer(container, val);

  const syncKeypads = () => {
    if (activeStage === '1' && factQueue[0]) {
      const item = factQueue[0];
      const pad = keypad.sync('[data-mount="fact-keypad"]', `fact-${factTurn}`, () =>
        createTouchKeypad({
          placeholder: '?',
          maxDigits: 2,
          submitLabel: 'Check',
          externalDisplay: true,
          standby: solved,
          onChange: mirror,
          onSubmit: (val) => submitFact(item, val),
        }),
      );
      pad?.setStandby(solved);
    } else if (activeStage === '2' && data.expandedProblems[expIdx]) {
      const problemIdx = expIdx;
      const standby = isExpandedTapOnly() || solved;
      const pad = keypad.sync('[data-mount="expanded-keypad"]', `exp-${problemIdx}`, () =>
        createTouchKeypad({
          placeholder: '?',
          maxDigits: 3,
          submitLabel: 'Check',
          externalDisplay: true,
          standby,
          onStandbyInput: () => nudgeExpandedTapTarget(),
          onChange: mirror,
          onSubmit: (val) => submitExpanded(problemIdx, val),
        }),
      );
      pad?.setStandby(standby);
    } else if (activeStage === '3' && coachUnlocked && data.storyProblems[storyIdx]) {
      const problemIdx = storyIdx;
      const pad = keypad.sync('[data-mount="nl-keypad"]', `nl-${problemIdx}`, () =>
        createTouchKeypad({
          placeholder: '?',
          maxDigits: 3,
          submitLabel: 'Check',
          externalDisplay: true,
          standby: solved,
          onChange: mirror,
          onSubmit: (val) => submitNumberLine(problemIdx, val),
        }),
      );
      pad?.setStandby(solved);
    } else {
      keypad.sync('', null, () => null as never);
    }
    // Re-renders rebuild the answer box empty: put the typed digits straight back (same frame, no blink)
    mirror(keypad.current()?.getValue() ?? '');
  };

  const gotoStage = (next: StageKey) => {
    if (next === '2' && !isStage1Done()) return;
    if (next === '3' && (!isStage1Done() || !isStage2Done())) return;
    if (next === activeStage) return;
    kit.beat.cancel();
    solved = false;
    activeStage = next;
    sfx.playTap();
    render();
  };

  // ---- Delegated events (bound once per arena open) ----
  kit.on('click', '[data-action="close"]', () => {
    sfx.playTap();
    ctx.closeArena();
  });

  kit.on('click', '[data-action="focus-toggle-sfx"]', () => {
    ctx.toggleSfx();
    render();
  });

  kit.on('click', '[data-focus-step]', (btn) => gotoStage(btn.dataset.focusStep as StageKey));
  kit.on('click', '[data-goto-stage]', (btn) => gotoStage(btn.dataset.gotoStage as StageKey));

  kit.on('click', '[data-action="toggle-ten-frame"]', () => {
    showTenFrame = !showTenFrame;
    sfx.playTap();
    render();
  });

  kit.on('click', '[data-action="shatter-a"]', () => {
    const prob = data.expandedProblems[expIdx];
    if (!prob || expStep !== 'shatter-a' || kit.beat.busy) return;
    sfx.playBlockShatter();
    keypad.current()?.clear();
    aShattered = true;
    aJustShattered = true;
    expStep = prob.guidedModel ? 'shatter-b' : 'split-b-tens';
    expTone = 'good';
    expFeedback = `${prob.a} = ${Math.floor(prob.a / 10) * 10} + ${prob.a % 10}. Nice!`;
    kit.beat.run(BEAT_MS.settle, render);
    render();
  });

  kit.on('click', '[data-action="shatter-b"]', () => {
    const prob = data.expandedProblems[expIdx];
    if (!prob || expStep !== 'shatter-b' || kit.beat.busy) return;
    sfx.playBlockShatter();
    keypad.current()?.clear();
    bShattered = true;
    bJustShattered = true;
    expStep = 'sum-tens';
    expTone = 'good';
    expFeedback = `${prob.b} = ${Math.floor(prob.b / 10) * 10} + ${prob.b % 10}. Nice!`;
    kit.beat.run(BEAT_MS.settle, render);
    render();
  });

  kit.on('click', '[data-action="bundle-ten"]', () => {
    if (expStep !== 'bundle' || kit.beat.busy) return;
    sfx.playBundleTen();
    keypad.current()?.clear();
    bundled = true;
    expStep = 'final-sum';
    expTone = 'good';
    expFeedback = `10 ones make 1 ten!`;
    kit.beat.run(BEAT_MS.settle, render);
    render();
  });

  /** Put chip `chipIdx` on `slot`; a chip already there swaps back to wherever the moved chip came from. */
  const placeChip = (chipIdx: number, slot: PpwSlot) => {
    const from = PPW_SLOTS.find((s) => ppwPlaced[s] === chipIdx) ?? null;
    const displaced = ppwPlaced[slot];
    if (from) ppwPlaced[from] = displaced !== chipIdx ? displaced : null;
    ppwPlaced[slot] = chipIdx;
    ppwPickedChip = null;
    ppwPickedSlot = null;
  };
  const ppwTouched = () => {
    ppwWrongWhole = false;
    nlFeedback = '';
    nlTone = 'neutral';
    sfx.playTap();
    render();
  };

  kit.on('click', '[data-ppw-chip]', (btn) => {
    if (coachUnlocked || ppwSolved || kit.beat.busy) return;
    const chipIdx = Number(btn.dataset.ppwChip);
    if (!Number.isInteger(chipIdx)) return;
    if (ppwPickedSlot) placeChip(chipIdx, ppwPickedSlot);
    else ppwPickedChip = ppwPickedChip === chipIdx ? null : chipIdx;
    ppwTouched();
  });

  kit.on('click', '[data-ppw-slot]', (btn) => {
    if (coachUnlocked || ppwSolved || kit.beat.busy) return;
    const slot = btn.dataset.ppwSlot as PpwSlot;
    if (!PPW_SLOTS.includes(slot)) return;
    if (ppwPickedChip !== null) placeChip(ppwPickedChip, slot);
    else if (ppwPlaced[slot] !== null) ppwPlaced[slot] = null; // tap a filled spot = take the chip back
    else ppwPickedSlot = ppwPickedSlot === slot ? null : slot;
    ppwTouched();
  });

  kit.on('click', '[data-action="check-ppw"]', () => {
    const st = data.storyProblems[storyIdx];
    if (!st || coachUnlocked || ppwSolved || kit.beat.busy) return;
    const chips = ppwChips(st);
    if (PPW_SLOTS.some((s) => ppwPlaced[s] === null)) {
      sfx.playSoftBoing();
      nlTone = 'neutral';
      nlFeedback = 'Put a chip on every spot of the bar first.';
      render();
      replayClass(container.querySelector('.ppw-bar-model'), 'wobble');
      return;
    }
    const onWhole = chips[ppwPlaced.whole!];
    if (onWhole === ppwExpectedWhole(st)) {
      sfx.playSparkle();
      ppwSolved = true;
      ppwPickedChip = null;
      ppwPickedSlot = null;
      nlTone = 'good';
      const p1 = chips[ppwPlaced.p1!];
      const p2 = chips[ppwPlaced.p2!];
      nlFeedback = `Yes! ${p1} + ${p2} = ${onWhole}. Part + Part = Whole.`;
      kit.beat.run(BEAT_MS.advance, () => {
        sfx.playBeaconIgnite();
        coachUnlocked = true;
        nlTone = 'good';
        nlFeedback = 'Hop on the number line, then type the answer.';
        render();
      });
      render();
      return;
    }
    sfx.playRewindShield();
    ppwWrongWhole = true;
    nlTone = 'warn';
    pip.ladder.recordMiss();
    nlFeedback = ppwWholeFeedback(st, onWhole);
    kit.beat.run(BEAT_MS.slip);
    render();
    replayClass(container.querySelector('.ppw-bar-model'), 'wobble');
  });

  kit.on('click', '[data-hop]', (btn) => {
    if (kit.beat.busy) return;
    const delta = Number(btn.dataset.hop);
    if (!Number.isFinite(delta) || delta === 0) return;
    const next = Math.max(0, Math.min(120, nlCurrent + delta));
    const actualDelta = next - nlCurrent;
    if (actualDelta === 0) return;
    sfx.playWoodTap(Math.abs(actualDelta) >= 10 ? 2 : 0);
    nlHops.push({
      from: nlCurrent,
      to: next,
      label: actualDelta > 0 ? `+${actualDelta}` : `${actualDelta}`,
    });
    nlCurrent = next;
    render();
  });

  /** Hint 3 — First-Step Rescue: Pip does only the first step; the item comes back for a solo try. */
  const applyPipRescue = () => {
    if (activeStage === '1') {
      const item = factQueue[0];
      if (item) item.missedThisCard = true; // friendly 2-turn comeback for clean solo mastery
    } else if (activeStage === '3') {
      const st = data.storyProblems[storyIdx];
      if (!st) return;
      if (!coachUnlocked) {
        if (ppwSolved) return;
        placeChip(ppwChips(st).indexOf(ppwExpectedWhole(st)), 'whole');
        ppwWrongWhole = false;
      } else {
        const next = friendlyTenTarget(st, nlCurrent);
        const delta = next - nlCurrent;
        if (delta !== 0) {
          sfx.playWoodTap(0);
          nlHops.push({ from: nlCurrent, to: next, label: delta > 0 ? `+${delta}` : `${delta}` });
          nlCurrent = next;
          nlRescueLanding = next;
        } else {
          nlRescueLanding = 'edge';
        }
      }
    }
  };

  // Ask Pip (zero penalty: never costs Gems, never reveals the answer)
  kit.on('click', '[data-action="ask-pip"]', () => {
    if (kit.beat.busy) return;
    const key = currentPipPrompt();
    if (key === null) return;
    const before = pip.ladder.level;
    const lvl = pip.ladder.ask();
    sfx.playPipWhisper(lvl);
    if (lvl === 3 && before < 3) applyPipRescue();
    render();
  });

  kit.on('click', '[data-action="reset-hops"]', () => {
    const st = data.storyProblems[storyIdx];
    if (!st || kit.beat.busy) return;
    sfx.playTap();
    nlCurrent = st.startValue;
    nlHops = [];
    nlRescueLanding = null;
    nlFeedback = '';
    nlTone = 'neutral';
    pip.ladder.setPrompt(null);
    render();
  });

  render();

  return {
    destroy: () => {
      resizeObserver?.disconnect();
      keypad.destroy();
      pip.destroy();
      kit.destroy();
    },
  };
}
