import { sfx } from '../audio/sfx';
import { logExpandedFormSlip, logMathFactSlip } from '../state/storage';
import { renderFocusBar, type FocusStepSpec } from '../ui/FocusBar';
import { icon } from '../ui/icons';
import { attachPipCoach, renderPipStrip } from '../ui/PipCoach';
import { createTouchKeypad, type TouchKeypadController } from '../ui/TouchKeypad';
import type { MathFactCard } from '../weeks/types';
import { expandedHints, factHints, numberLineHints, ppwHints } from './pipHints';
import { BEAT_MS, createKeypadSlot, createStudio, replayClass, shuffleDeck } from './studioKit';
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

type ExpandedSubStep =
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
            ? `Make-10 Bridge: Move <strong>${need}</strong> to make 10 &rarr; <strong>10 + ${rem} = ?</strong>`
            : `Ten-Frame Visual (${big} + ${small})`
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

function buildNumberLineSvg(
  startVal: number,
  hops: { from: number; to: number; label: string }[],
): string {
  const pts = [startVal, ...hops.map((h) => h.to)];
  const minV = Math.min(...pts) - 5;
  const maxV = Math.max(...pts) + 5;
  const span = Math.max(20, maxV - minV);
  const toX = (v: number) => 42 + ((v - minV) / span) * 436;

  const arcs = hops
    .map((h) => {
      const x1 = toX(h.from);
      const x2 = toX(h.to);
      const midX = (x1 + x2) / 2;
      const archH = Math.abs(h.to - h.from) >= 10 ? 22 : 44;
      const color = h.label.includes('10') ? '#c084fc' : '#f472b6';
      return `
        <path d="M ${x1} 92 Q ${midX} ${archH} ${x2} 92" fill="none" stroke="${color}" stroke-width="3.5" stroke-linecap="round" />
        <text x="${midX}" y="${archH + 6}" text-anchor="middle" font-size="12" font-weight="800" fill="${color}">${h.label}</text>
      `;
    })
    .join('');

  const ticks = Array.from(new Set(pts))
    .map((v) => {
      const x = toX(v);
      const isCurrent = v === pts[pts.length - 1];
      return `
        <line x1="${x}" y1="84" x2="${x}" y2="100" stroke="${isCurrent ? '#fbbf24' : '#d8b4fe'}" stroke-width="${isCurrent ? 4 : 2.5}" stroke-linecap="round" />
        <circle cx="${x}" cy="92" r="${isCurrent ? 6 : 4}" fill="${isCurrent ? '#fbbf24' : '#a855f7'}" />
        <text x="${x}" y="118" text-anchor="middle" font-size="13" font-weight="800" fill="#f8f7ff">${v}</text>
      `;
    })
    .join('');

  return `
    <svg class="number-line-svg" viewBox="0 0 520 132" width="100%" height="132">
      <line x1="22" y1="92" x2="498" y2="92" stroke="rgba(216,180,254,0.65)" stroke-width="3.5" stroke-linecap="round" />
      <polygon points="16,92 28,85 28,99" fill="rgba(216,180,254,0.65)" />
      <polygon points="504,92 492,85 492,99" fill="rgba(216,180,254,0.65)" />
      ${arcs}
      ${ticks}
    </svg>
  `;
}

/**
 * Arena 3 — Number-Block Quarry (1-on-1 Focus Studio)
 * Strict 3-step sequential mastery lock with 3-Dot Progress Stepper:
 * - Step 1: +6 Challenger Deck (physical 0-9 keyboard + touch keypad, auto Make-10 Bridge on misses, 2-turn re-queue)
 * - Step 2: Fade-the-Scaffold Block-Shatter Expanded Form (#1 Guided Model, #2-#4 manual Tens/Ones splits + shatter pop + Bundle 10)
 * - Step 3: Part-Part-Whole Retell Gate + Open Number Line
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
  let ppwSelected: { whole: string; p1: string; p2: string } = { whole: '', p1: '', p2: '' };
  let ppwVerified = false;
  let coachUnlocked = false;
  let nlCurrent = data.storyProblems[0]?.startValue ?? 0;
  let nlHops: { from: number; to: number; label: string }[] = [];
  let nlFeedback = '';
  let nlTone: 'neutral' | 'good' | 'warn' = 'neutral';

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
    ppwSelected = { whole: '', p1: '', p2: '' };
    ppwVerified = false;
    coachUnlocked = false;
    nlCurrent = st?.startValue ?? 0;
    nlHops = [];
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
          <h2>+6 Challenger Deck Mastered</h2>
          <p>Every fact answered cleanly! Ready to shatter number blocks in Expanded Form?</p>
          <button type="button" class="big-btn gold" data-goto-stage="2">
            ${icon('pickaxe', 17)}
            <span>Enter Block-Shatter Math</span>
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
          <h2>+6 Challenger Deck</h2>
          <p>Take your time — type the sum on your keyboard or tap the keypad.</p>
        </div>

        <div class="fact-layout workstation-grid">
          <div class="fact-main-col">
            <div class="fact-card-box glide-in ${card.tier === 'plus6' ? 'tier-plus6' : ''} ${solved ? 'is-solved' : ''}" data-pk="fact-${factTurn}">
              <span class="solve-burst crystal-shards" aria-hidden="true">${'<i></i>'.repeat(8)}</span>
              <div class="fact-card-top">
                <span class="fact-tier-badge">${card.tag}</span>
                ${item.secondChance ? `<span class="second-chance-pill">${icon('sparkle', 13)} Second-Chance Mastery Try</span>` : ''}
              </div>
              <div class="fact-equation tabular-num">${card.a} + ${card.b} = <span class="eq-q ${solved ? 'is-cracked' : ''}">${solved ? card.answer : '?'}</span></div>
            </div>

            <div class="crystal-track" role="progressbar" aria-label="Crystal Progress" aria-valuemin="0" aria-valuemax="${total}" aria-valuenow="${factMastered}">
              <div class="crystal-track-head">
                <span class="card-tag">${icon('gem', 13)} CRYSTAL PROGRESS</span>
                <span class="crystal-track-count tabular-num">Mastered <strong>${factMastered}/${total}</strong></span>
                <span class="streak-flame heat-${heat} tabular-num">${icon('flame', 15)} Streak <strong>${factStreak}</strong></span>
                <button type="button" class="pill-btn secondary crystal-tool-btn" data-action="toggle-ten-frame">
                  ${icon('gem', 13)}
                  <span>${showTenFrame ? 'Hide Ten-Frame' : 'Ten-Frame Helper'}</span>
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
              message: factFeedback || 'Enter the sum using 0-9 keys or the touch keypad.',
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
          <h2>All 4 Blocks Shattered &amp; Bundled</h2>
          <p>Expanded Form &amp; regrouping mastered! Ready for Open Number Line stories?</p>
          <button type="button" class="big-btn gold" data-goto-stage="3">
            ${icon('compass', 17)}
            <span>Enter Open Number Line</span>
            ${icon('chevronRight', 16)}
          </button>
        </div>
      `;
    }

    const aT = Math.floor(prob.a / 10) * 10;
    const aO = prob.a % 10;
    const bT = Math.floor(prob.b / 10) * 10;
    const bO = prob.b % 10;
    const rawTens = aT + bT;
    const rawOnes = aO + bO;
    const finalTens = bundled ? rawTens + 10 : rawTens;
    const finalOnes = bundled ? rawOnes - 10 : rawOnes;

    const stepPromptMap: Record<ExpandedSubStep, string> = {
      'split-a-tens': `Enter the TENS value inside ${prob.a} (${Math.floor(prob.a / 10)} tens).`,
      'split-a-ones': `Enter the ONES value inside ${prob.a}.`,
      'shatter-a': `Tap block ${prob.a} to shatter it into Tens & Ones!`,
      'split-b-tens': `Enter the TENS value inside ${prob.b}.`,
      'split-b-ones': `Enter the ONES value inside ${prob.b}.`,
      'shatter-b': `Tap block ${prob.b} to shatter it into Tens & Ones!`,
      'sum-tens': `Add the Tens: ${aT} + ${bT} = ?`,
      'sum-ones': `Add the Ones: ${aO} + ${bO} = ?`,
      bundle: `${rawOnes} Ones is 10 or more — tap "Bundle 10 Ones -> 1 Ten"!`,
      'final-sum': `Combine ${finalTens} + ${finalOnes} for the final sum.`,
    };

    return `
      <div class="studio-card glide-in" data-pk="s2-${expIdx}">
        <div class="studio-head">
          <div class="story-header-row">
            <h2>Block-Shatter Expanded Form <span class="head-count tabular-num">${expIdx + 1}/${data.expandedProblems.length}</span></h2>
            ${prob.guidedModel ? `<span class="guided-pill">Guided Model</span>` : `<span class="scaffold-pill">Your Turn</span>`}
          </div>
          <p>${prob.story}</p>
        </div>

        <div class="expanded-equation-banner tabular-num">${prob.a} + ${prob.b}</div>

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
                    <small>${expStep === 'shatter-a' ? 'Tap to Shatter' : 'Split Tens & Ones First'}</small>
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
                    <small>${expStep === 'shatter-b' ? 'Tap to Shatter' : 'Finish Block 1 / Split'}</small>
                  </button>
                `
                }
              </div>
            </div>

            ${
              aShattered && bShattered
                ? `
              <div class="expanded-tally-box">
                <div class="tally-row tally-tens tabular-num">
                  <span>Tens: ${aT} + ${bT} =</span>
                  <strong>${tensSumDone ? finalTens : '?'}</strong>
                  ${bundled ? `<span class="bundle-tag">+10 bundled</span>` : ''}
                </div>
                <div class="tally-row tally-ones tabular-num">
                  <span>Ones: ${aO} + ${bO} =</span>
                  <strong>${onesSumDone ? (bundled ? `${finalOnes} (was ${rawOnes})` : rawOnes) : '?'}</strong>
                </div>
                ${
                  expStep === 'bundle'
                    ? `
                  <button type="button" class="big-btn gold bundle-btn" data-action="bundle-ten">
                    ${icon('sparkle', 16)}
                    <span>Bundle 10 Ones &rarr; 1 Ten</span>
                  </button>
                `
                    : ''
                }
              </div>
            `
                : ''
            }

            ${renderPipStrip({
              message: expFeedback || stepPromptMap[expStep],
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
          <p>You conquered +6 facts, Block-Shatter Expanded Form, and Open Number Lines! +25 Bonus Blocks added.</p>
          <button type="button" class="big-btn gold" data-action="close">
            ${icon('sparkle', 17)}
            <span>Return to Sanctuary</span>
          </button>
        </div>
      `;
    }

    const numChoices =
      st.missingRole === 'whole'
        ? [String(st.part1), String(st.part2), '?']
        : [String(st.whole), String(st.part1), '?'];

    const nextTenAdd = (Math.floor(nlCurrent / 10) + 1) * 10 - nlCurrent;
    const prevTenSub = nlCurrent % 10 === 0 ? 10 : nlCurrent % 10;

    return `
      <div class="studio-card glide-in ${solved ? 'is-solved' : ''}" data-pk="s3-${storyIdx}">
        <div class="studio-head">
          <div class="story-header-row">
            <h2>${st.title} <span class="head-count tabular-num">${storyIdx + 1}/${data.storyProblems.length}</span></h2>
            <span class="scratch-paper-badge">${icon('feather', 13)} Scratch Paper Ready</span>
          </div>
          <p class="story-problem-text">${st.story}</p>
        </div>

        <section class="ppw-gate-box ${coachUnlocked ? 'unlocked' : 'locked'} ${!coachUnlocked && pip.ladder.level >= 2 ? 'pip-glow-whole' : ''}">
          <div class="card-tag">PART-PART-WHOLE RETELL GATE</div>
          ${
            coachUnlocked
              ? `<div class="gate-unlocked-pill">${icon('check', 15)} Snow-Bridge unlocked! Hop on the number line and enter your answer.</div>`
              : `
            <p class="muted-note">Map the <strong>WHOLE</strong> and <strong>PARTS</strong> (use <code>?</code> for what we are finding).</p>
            <div class="ppw-diagram">
              <div class="ppw-whole-bar">
                <span>WHOLE</span>
                <select data-ppw="whole">
                  <option value="">Choose...</option>
                  ${numChoices.map((c) => `<option value="${c}" ${ppwSelected.whole === c ? 'selected' : ''}>${c}</option>`).join('')}
                </select>
              </div>
              <div class="ppw-parts-row">
                <div class="ppw-part-box">
                  <span>PART 1</span>
                  <select data-ppw="p1">
                    <option value="">Choose...</option>
                    ${numChoices.map((c) => `<option value="${c}" ${ppwSelected.p1 === c ? 'selected' : ''}>${c}</option>`).join('')}
                  </select>
                </div>
                <div class="ppw-part-box">
                  <span>PART 2</span>
                  <select data-ppw="p2">
                    <option value="">Choose...</option>
                    ${numChoices.map((c) => `<option value="${c}" ${ppwSelected.p2 === c ? 'selected' : ''}>${c}</option>`).join('')}
                  </select>
                </div>
              </div>
            </div>
            <div class="row-actions">
              <button type="button" class="pill-btn primary" data-action="check-ppw">Check Map</button>
              <button type="button" class="big-btn gold" data-action="coach-unlock" ${ppwVerified ? '' : 'disabled'}>
                ${icon('check', 16)}
                <span>Coach: Explained Aloud — Unlock</span>
              </button>
            </div>
          `
          }
        </section>

        ${
          coachUnlocked
            ? `
          <div class="nl-workspace">
            <div class="nl-left">
              ${buildNumberLineSvg(st.startValue, nlHops)}
              <div class="hop-buttons-row">
                <button type="button" class="hop-btn tabular-num" data-hop="-10">-10</button>
                <button type="button" class="hop-btn tabular-num" data-hop="-1">-1</button>
                <button type="button" class="hop-btn friendly tabular-num ${pip.ladder.level >= 2 ? 'is-pip-target' : ''}" data-hop="${st.direction === 'add' ? nextTenAdd : -prevTenSub}">
                  Friendly-10 (${st.direction === 'add' ? `+${nextTenAdd}` : `-${prevTenSub}`})
                </button>
                <button type="button" class="hop-btn tabular-num" data-hop="1">+1</button>
                <button type="button" class="hop-btn tabular-num" data-hop="10">+10</button>
                <button type="button" class="pill-btn secondary" data-action="reset-hops">Reset</button>
              </div>
              ${renderPipStrip({
                message: nlFeedback || `At ${nlCurrent}. Make clean hops, then type your final answer.`,
                tone: nlTone,
                ladder: pip.ladder,
                hints: numberLineHints(st, nlCurrent),
              })}
            </div>
            <div class="nl-keypad-col" data-mount="nl-keypad"></div>
          </div>
        `
            : renderPipStrip({
                message: nlFeedback || 'Complete the Part-Part-Whole map and explain your plan aloud.',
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
      { id: '1', label: '+6 Challenger Deck', done: s1, unlocked: true },
      { id: '2', label: 'Block-Shatter Expanded Form', done: s2, unlocked: s1 },
      { id: '3', label: 'Open Number Line', done: s3, unlocked: s1 && s2 },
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
  };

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
        factFeedback = `Nice fix! ${item.card.a} + ${item.card.b} = ${item.card.answer}. Returns 2 cards later.`;
      } else {
        factStatus.set(item.card.id, 'mastered');
        factMastered++;
        factStreak++;
        sfx.playGoldenCrit();
        const bonus = factStreak >= 3 ? 12 : 8;
        ctx.awardGems(bonus, `Fact ${item.card.a}+${item.card.b}`);
        factTone = 'gold';
        factFeedback = `Clean mastery (+${bonus} Gems)! ${item.card.a} + ${item.card.b} = ${item.card.answer}.`;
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
          if (!alreadyDone) ctx.awardBlocks(10, '+6 Challenger Deck');
          const starRes = ctx.completeArena(3);
          if (starRes.newlyAwarded) {
            ctx.toast('Arena 3 Star & +25 Bonus Blocks earned!', 'gold');
          } else {
            ctx.toast('+6 Deck mastered! Block-Shatter unlocked.', 'gold');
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
        ? `Use the Make-10 Bridge: move ${need} from ${small} to fill 10, then add what is left.`
        : `Check the Ten-Frame dots and try again.`;
    ctx.updateState((s) => logMathFactSlip(s, `${item.card.a} + ${item.card.b}`, item.card.answer));
    slipWithBeat('.fact-main-col');
  };

  const submitExpanded = (problemIdx: number, val: string) => {
    const prob = data.expandedProblems[problemIdx];
    if (!prob || kit.beat.busy || problemIdx !== expIdx) return;
    if (expStep === 'shatter-a' || expStep === 'shatter-b' || expStep === 'bundle') {
      sfx.playSoftBoing();
      expTone = 'neutral';
      expFeedback =
        expStep === 'bundle'
          ? 'Tap the glowing "Bundle 10 Ones -> 1 Ten" button first.'
          : 'Tap the glowing number block to shatter it first.';
      render();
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
        expFeedback = `The tens digit in ${targetNum} stands for ${Math.floor(targetNum / 10)} tens (${Math.floor(targetNum / 10)}0).`;
      } else {
        expFeedback = `Rewind Shield: Count the Ten-Pillars and Ones carefully and try again.`;
      }
      slipWithBeat('.shatter-workspace');
      return;
    }

    sfx.playSparkle();
    expTone = 'good';
    keypad.current()?.setValue('');
    if (expStep === 'split-a-tens') {
      expStep = 'split-a-ones';
      expFeedback = `Yes! ${aT} tens. Now enter the ones in ${prob.a}.`;
    } else if (expStep === 'split-a-ones') {
      expStep = 'shatter-a';
      expFeedback = `${prob.a} = ${aT} + ${aO}. Tap block ${prob.a} to shatter it!`;
    } else if (expStep === 'split-b-tens') {
      expStep = 'split-b-ones';
      expFeedback = `Yes! ${bT} tens. Now enter the ones in ${prob.b}.`;
    } else if (expStep === 'split-b-ones') {
      expStep = 'shatter-b';
      expFeedback = `${prob.b} = ${bT} + ${bO}. Tap block ${prob.b} to shatter it!`;
    } else if (expStep === 'sum-tens') {
      tensSumDone = true;
      expStep = 'sum-ones';
      expFeedback = `${aT} + ${bT} = ${rawTens}. Now add the Ones (${aO} + ${bO}).`;
    } else if (expStep === 'sum-ones') {
      onesSumDone = true;
      expStep = rawOnes >= 10 ? 'bundle' : 'final-sum';
      expFeedback =
        rawOnes >= 10
          ? `${aO} + ${bO} = ${rawOnes}. Tap Bundle 10 Ones -> 1 Ten!`
          : `${aO} + ${bO} = ${rawOnes}. Now combine Tens + Ones.`;
    } else if (expStep === 'final-sum') {
      sfx.playGoldenCrit();
      ctx.awardGems(20, `Expanded Form ${prob.a}+${prob.b}`);
      expFeedback = `${prob.a} + ${prob.b} = ${finalSum}. Cleanly solved!`;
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
          if (!alreadyDone) ctx.awardBlocks(10, 'Block-Shatter Expanded Form');
          const starRes = ctx.completeArena(3);
          if (starRes.newlyAwarded) {
            ctx.toast('Arena 3 Star & +25 Bonus Blocks earned!', 'gold');
          } else {
            ctx.toast('Expanded Form mastered! Number Line unlocked.', 'gold');
          }
        } else {
          initExpandedProblem(expIdx + 1);
          expFeedback = `Next block ready — take your time.`;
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
      nlFeedback = `${st.targetAnswer} — you crossed the Snow-Bridge!`;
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
          if (!alreadyDone) ctx.awardBlocks(10, 'Open Number Line Stories');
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
    nlFeedback = `Rewind Shield: ${st.hint}`;
    slipWithBeat('.nl-workspace');
  };

  const syncKeypads = () => {
    if (activeStage === '1' && factQueue[0]) {
      const item = factQueue[0];
      keypad.sync('[data-mount="fact-keypad"]', `fact-${factTurn}`, () =>
        createTouchKeypad({
          label: 'Type the Sum',
          placeholder: '?',
          maxDigits: 2,
          submitLabel: 'Check Sum',
          onSubmit: (val) => submitFact(item, val),
        }),
      );
      return;
    }

    if (activeStage === '2' && data.expandedProblems[expIdx]) {
      const prob = data.expandedProblems[expIdx];
      const aT = Math.floor(prob.a / 10) * 10;
      const aO = prob.a % 10;
      const bT = Math.floor(prob.b / 10) * 10;
      const bO = prob.b % 10;
      const labelMap: Record<ExpandedSubStep, string> = {
        'split-a-tens': `Tens in ${prob.a}`,
        'split-a-ones': `Ones in ${prob.a}`,
        'shatter-a': `Tap block ${prob.a} first`,
        'split-b-tens': `Tens in ${prob.b}`,
        'split-b-ones': `Ones in ${prob.b}`,
        'shatter-b': `Tap block ${prob.b} first`,
        'sum-tens': `${aT} + ${bT} = ?`,
        'sum-ones': `${aO} + ${bO} = ?`,
        bundle: 'Bundle 10 Ones first',
        'final-sum': `${prob.a} + ${prob.b} = ?`,
      };
      const problemIdx = expIdx;
      const ctrl = keypad.sync('[data-mount="expanded-keypad"]', `exp-${problemIdx}`, () =>
        createTouchKeypad({
          label: labelMap[expStep],
          placeholder: '?',
          maxDigits: 3,
          submitLabel: 'Check',
          onSubmit: (val) => submitExpanded(problemIdx, val),
        }),
      );
      ctrl?.setLabel(labelMap[expStep]);
      return;
    }

    if (activeStage === '3' && coachUnlocked && data.storyProblems[storyIdx]) {
      const problemIdx = storyIdx;
      keypad.sync('[data-mount="nl-keypad"]', `nl-${problemIdx}`, () =>
        createTouchKeypad({
          label: 'Final Answer',
          placeholder: '?',
          maxDigits: 3,
          submitLabel: 'Submit',
          onSubmit: (val) => submitNumberLine(problemIdx, val),
        }),
      );
      return;
    }

    keypad.sync('', null, () => null as never);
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
    aShattered = true;
    aJustShattered = true;
    expStep = prob.guidedModel ? 'shatter-b' : 'split-b-tens';
    expTone = 'good';
    expFeedback = prob.guidedModel
      ? `Shattered ${prob.a} into ${Math.floor(prob.a / 10) * 10} + ${prob.a % 10}. Now tap ${prob.b}!`
      : `Shattered ${prob.a}! Now enter the Tens inside ${prob.b}.`;
    kit.beat.run(BEAT_MS.settle, render);
    render();
  });

  kit.on('click', '[data-action="shatter-b"]', () => {
    const prob = data.expandedProblems[expIdx];
    if (!prob || expStep !== 'shatter-b' || kit.beat.busy) return;
    sfx.playBlockShatter();
    bShattered = true;
    bJustShattered = true;
    expStep = 'sum-tens';
    expTone = 'good';
    expFeedback = `Both blocks shattered! Add the Ten-Pillars first.`;
    kit.beat.run(BEAT_MS.settle, render);
    render();
  });

  kit.on('click', '[data-action="bundle-ten"]', () => {
    if (expStep !== 'bundle' || kit.beat.busy) return;
    sfx.playBundleTen();
    bundled = true;
    expStep = 'final-sum';
    expTone = 'good';
    expFeedback = `10 Ones bundled into 1 new Ten! Now type the final sum.`;
    kit.beat.run(BEAT_MS.settle, render);
    render();
  });

  kit.on('change', '[data-ppw]', (el) => {
    const sel = el as unknown as HTMLSelectElement;
    const key = sel.dataset.ppw as 'whole' | 'p1' | 'p2';
    ppwSelected[key] = sel.value;
    ppwVerified = false;
    sfx.playTap();
    render();
  });

  kit.on('click', '[data-action="check-ppw"]', () => {
    const st = data.storyProblems[storyIdx];
    if (!st || kit.beat.busy) return;
    const expectedWhole = st.missingRole === 'whole' ? '?' : String(st.whole);
    const expectedParts =
      st.missingRole === 'whole'
        ? [String(st.part1), String(st.part2)].sort()
        : [String(st.part1), '?'].sort();
    const chosenParts = [ppwSelected.p1, ppwSelected.p2].sort();

    if (
      ppwSelected.whole === expectedWhole &&
      chosenParts[0] === expectedParts[0] &&
      chosenParts[1] === expectedParts[1]
    ) {
      sfx.playSparkle();
      ppwVerified = true;
      nlTone = 'good';
      nlFeedback = `Spot-on map! Retell your plan aloud to Coach to unlock the bridge.`;
      render();
    } else {
      sfx.playRewindShield();
      ppwVerified = false;
      nlTone = 'warn';
      pip.ladder.recordMiss();
      nlFeedback =
        st.missingRole === 'whole'
          ? `Combining two groups to find the total means WHOLE is "?".`
          : `We already know the starting total (${st.whole}) as WHOLE, so one PART is "?".`;
      kit.beat.run(BEAT_MS.slip);
      render();
      replayClass(container.querySelector('.ppw-gate-box'), 'wobble');
    }
  });

  kit.on('click', '[data-action="coach-unlock"]', () => {
    if (!ppwVerified || kit.beat.busy) return;
    sfx.playBeaconIgnite();
    coachUnlocked = true;
    nlTone = 'good';
    nlFeedback = `Snow-Bridge unlocked! Hop cleanly to the answer, then enter it.`;
    render();
  });

  kit.on('click', '[data-hop]', (btn) => {
    if (kit.beat.busy) return;
    const delta = Number(btn.dataset.hop);
    if (!Number.isFinite(delta) || delta === 0) return;
    const next = Math.max(0, Math.min(120, nlCurrent + delta));
    if (next === nlCurrent) return;
    sfx.playWoodTap(Math.abs(delta) >= 10 ? 2 : 0);
    nlHops.push({
      from: nlCurrent,
      to: next,
      label: delta > 0 ? `+${delta}` : `${delta}`,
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
        ppwSelected = { ...ppwSelected, whole: st.missingRole === 'whole' ? '?' : String(st.whole) };
        ppwVerified = false;
      } else {
        const delta =
          st.direction === 'add'
            ? (Math.floor(nlCurrent / 10) + 1) * 10 - nlCurrent
            : -(nlCurrent % 10 === 0 ? 10 : nlCurrent % 10);
        const next = Math.max(0, Math.min(120, nlCurrent + delta));
        if (next !== nlCurrent) {
          sfx.playWoodTap(0);
          nlHops.push({ from: nlCurrent, to: next, label: delta > 0 ? `+${delta}` : `${delta}` });
          nlCurrent = next;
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
    render();
  });

  render();

  return {
    destroy: () => {
      keypad.destroy();
      pip.destroy();
      kit.destroy();
    },
  };
}
