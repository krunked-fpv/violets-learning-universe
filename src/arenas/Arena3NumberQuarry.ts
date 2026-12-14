import { sfx } from '../audio/sfx';
import { logExpandedFormSlip, logMathFactSlip } from '../state/storage';
import { createTouchKeypad, type TouchKeypadController } from '../ui/TouchKeypad';
import type { MathFactCard } from '../weeks/types';
import type { ArenaHostContext, MountedArena } from './types';

type StageKey = 'A' | 'B' | 'C';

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
            ? `✨ Make-10 Bridge: Move <strong>${need}</strong> to make 10 → <strong>10 + ${rem} = ${a + b}</strong>`
            : `💎 Ten-Frame Visual Helper (${big} + ${small})`
        }
      </div>
      <div class="ten-frames-row">
        <div class="ten-frame">
          <div class="tf-caption">${big}${canBridge && autoBridge ? ` + ${need} = 10` : ''}</div>
          <div class="tf-grid">${frame1Cells}</div>
        </div>
        ${canBridge && autoBridge ? `<div class="bridge-arrow">⬅ Move ${need}!</div>` : `<div class="bridge-plus">+</div>`}
        <div class="ten-frame">
          <div class="tf-caption">${canBridge && autoBridge ? `${rem} left` : `${small}`}</div>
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
      const color = h.label.includes('10') ? '#a855f7' : '#ec4899';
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
        <line x1="${x}" y1="84" x2="${x}" y2="100" stroke="${isCurrent ? '#f59e0b' : '#4c1d95'}" stroke-width="${isCurrent ? 4 : 2.5}" />
        <circle cx="${x}" cy="92" r="${isCurrent ? 6 : 4}" fill="${isCurrent ? '#fbbf24' : '#7e22ce'}" />
        <text x="${x}" y="118" text-anchor="middle" font-size="13" font-weight="800" fill="#2e1065">${v}</text>
      `;
    })
    .join('');

  return `
    <svg class="number-line-svg" viewBox="0 0 520 132" width="100%" height="132">
      <line x1="22" y1="92" x2="498" y2="92" stroke="#6b21a8" stroke-width="4" stroke-linecap="round" />
      <polygon points="16,92 28,85 28,99" fill="#6b21a8" />
      <polygon points="504,92 492,85 492,99" fill="#6b21a8" />
      ${arcs}
      ${ticks}
    </svg>
  `;
}

/**
 * Arena 3 — Number-Block Quarry (Math Unit Test Part B)
 * - Stage A: Staged +6 Challenger Deck via Chunky 0-9 Keypad (NO frantic timer, NO multiple-choice guessing!),
 *            toggleable Ten-Frame + automatic Make-10 Bridge dot transfer on misses, Adaptive Second-Chance Re-Queue!
 * - Stage B: Minecraft Block-Shatter Expanded Addition (48+35 Guided Model, then 56+27, 39+44, 64+28 Fade-the-Scaffold
 *            where Violet enters Tens/Ones splits via keypad before shatter + Bundle 10 Ones -> 1 Ten!)
 * - Stage C: Part-Part-Whole Retell Gate + Coach "Explained Aloud!" unlock + Open Number Line + Chunky Keypad + Scratch Paper badge!
 */
export function mountArena3NumberQuarry(
  container: HTMLElement,
  ctx: ArenaHostContext,
): MountedArena {
  const data = ctx.cartridge.arena3;
  let activeStage: StageKey = 'A';
  let activeKeypad: TouchKeypadController | null = null;

  // Stage A state (+6 Challenger Deck + Adaptive Second-Chance Queue)
  let factQueue: FactQueueItem[] = data.flashcards.map((c) => ({
    card: c,
    secondChance: false,
    missedThisCard: false,
  }));
  let factMastered = 0;
  let factStreak = 0;
  let showTenFrame = false;
  let showMakeTenBridge = false;
  let factFeedback = '';
  let factTone: 'neutral' | 'good' | 'gold' | 'warn' = 'neutral';

  // Stage B state (Minecraft Block-Shatter Expanded Form)
  let expIdx = 0;
  let expStep: ExpandedSubStep = 'shatter-a';
  let aShattered = false;
  let bShattered = false;
  let tensSumDone = false;
  let onesSumDone = false;
  let bundled = false;
  let expFeedback = '';
  let expTone: 'neutral' | 'good' | 'warn' = 'neutral';

  // Stage C state (Part-Part-Whole Retell Gate + Open Number Line)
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
    tensSumDone = false;
    onesSumDone = false;
    bundled = false;
    expFeedback = '';
    expTone = 'neutral';
    if (!prob) return;
    // Problem #1 = Guided Model (auto-fills split when tapping block). Problems #2-#4 = Violet enters Tens & Ones herself!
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

  const cleanupKeypad = () => {
    activeKeypad?.destroy();
    activeKeypad = null;
  };

  const renderTenPillars = (tensVal: number, onesVal: number, colorClass: string): string => {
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
      <div class="shattered-blocks">
        <div class="pillars-group">${pillars}</div>
        <div class="gems-group">${gems}</div>
      </div>
    `;
  };

  const renderStageA = (): string => {
    const item = factQueue[0];
    if (!item) {
      return `
        <div class="stage-card center-stack">
          <h3>⚡ +6 Challenger Deck Mastered!</h3>
          <p>Every base fact and +6 Challenger card answered cleanly without guessing! Time to shatter blocks in Stage B!</p>
          <button type="button" class="big-btn gold" data-goto-stage="B">⛏️ Enter Stage B: Block-Shatter Expanded Addition →</button>
        </div>
      `;
    }
    const { card } = item;
    return `
      <div class="stage-card">
        <div class="stage-intro">
          <h3>Stage A: Staged +6 Challenger Deck (No Countdown!)</h3>
          <p>Take your time, build steady accuracy streaks, and type the sum on the chunky keypad!</p>
        </div>

        <div class="progress-strip">
          <span>Mastered cleanly: <strong>${factMastered} / ${data.flashcards.length}</strong></span>
          <span>Accuracy Streak: <strong>🔥 ${factStreak}</strong></span>
          <button type="button" class="pill-btn secondary" data-action="toggle-ten-frame">
            ${showTenFrame ? 'Hide Ten-Frame Helper' : '💎 Show Ten-Frame Helper'}
          </button>
        </div>

        <div class="fact-layout">
          <div class="fact-main-col">
            ${item.secondChance ? `<div class="second-chance-pill">✨ Second-Chance Sparkle — Clean Mastery Try!</div>` : ''}
            <div class="fact-card-box ${card.tier === 'plus6' ? 'tier-plus6' : ''}">
              <span class="fact-tier-badge">${card.tag}</span>
              <div class="fact-equation">${card.a} + ${card.b} = <span class="eq-q">?</span></div>
            </div>
            ${showTenFrame || showMakeTenBridge ? renderMakeTenBridge(card.a, card.b, showMakeTenBridge) : ''}
            <div class="feedback-banner tone-${factTone}">${factFeedback || 'Enter the sum using the chunky 0-9 keypad!'}</div>
          </div>
          <div class="fact-keypad-col" data-mount="fact-keypad"></div>
        </div>
      </div>
    `;
  };

  const renderStageB = (): string => {
    const prob = data.expandedProblems[expIdx];
    if (!prob) {
      return `
        <div class="stage-card center-stack">
          <h3>💎 All 4 Quarry Blocks Shattered &amp; Bundled!</h3>
          <p>Expanded Form &amp; Regrouping Boss defeated! Ready for the Open Number Line Snow-Bridge?</p>
          <button type="button" class="big-btn gold" data-goto-stage="C">🌉 Enter Stage C: Open Number Line Stories →</button>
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
      'split-a-tens': `Step 1: What is the TENS value inside ${prob.a}? (Hint: ${Math.floor(prob.a / 10)} tens = ?)`,
      'split-a-ones': `Step 2: What is the ONES value inside ${prob.a}?`,
      'shatter-a': `Tap the glowing ${prob.a} Minecraft Block to shatter it into Ten-Pillars & Ones-Gems!`,
      'split-b-tens': `Step 3: What is the TENS value inside ${prob.b}?`,
      'split-b-ones': `Step 4: What is the ONES value inside ${prob.b}?`,
      'shatter-b': `Tap the glowing ${prob.b} Minecraft Block to shatter it into Ten-Pillars & Ones-Gems!`,
      'sum-tens': `Add the Ten-Pillars: ${aT} + ${bT} = ?`,
      'sum-ones': `Add the Ones-Gems: ${aO} + ${bO} = ?`,
      bundle: `Whoa! ${rawOnes} Ones is 10 or more! Tap "Bundle 10 Ones → 1 Ten!" below!`,
      'final-sum': `Now combine ${finalTens} + ${finalOnes} for the final sum!`,
    };

    const needsKeypad =
      expStep !== 'shatter-a' && expStep !== 'shatter-b' && expStep !== 'bundle';

    return `
      <div class="stage-card">
        <div class="stage-intro">
          <h3>
            Stage B: Minecraft Block-Shatter Expanded Addition (${expIdx + 1} / ${data.expandedProblems.length})
            ${prob.guidedModel ? `<span class="guided-pill">⭐ Guided Model</span>` : `<span class="scaffold-pill">💪 Violet's Turn!</span>`}
          </h3>
          <p>${prob.story}</p>
        </div>

        <div class="expanded-equation-banner">${prob.a} + ${prob.b}</div>

        <div class="shatter-workspace">
          <div class="shatter-left">
            <div class="block-pair-grid">
              <div class="shatter-slot">
                ${
                  aShattered
                    ? `
                  <div class="split-equation-tag">${prob.a} = <strong>${aT} + ${aO}</strong></div>
                  ${renderTenPillars(aT, aO, 'col-amethyst')}
                `
                    : `
                  <button type="button" class="voxel-ore-block block-a ${expStep === 'shatter-a' ? 'pulse-ready' : ''}" data-action="shatter-a" ${expStep === 'shatter-a' ? '' : 'disabled'}>
                    <span class="ore-num">${prob.a}</span>
                    <small>${expStep === 'shatter-a' ? '⛏️ TAP TO SHATTER!' : 'Split Tens & Ones First →'}</small>
                  </button>
                `
                }
              </div>

              <div class="shatter-slot">
                ${
                  bShattered
                    ? `
                  <div class="split-equation-tag">${prob.b} = <strong>${bT} + ${bO}</strong></div>
                  ${renderTenPillars(bT, bO, 'col-rose')}
                `
                    : `
                  <button type="button" class="voxel-ore-block block-b ${expStep === 'shatter-b' ? 'pulse-ready' : ''}" data-action="shatter-b" ${expStep === 'shatter-b' ? '' : 'disabled'}>
                    <span class="ore-num">${prob.b}</span>
                    <small>${expStep === 'shatter-b' ? '⛏️ TAP TO SHATTER!' : 'Wait for Block 1 / Split →'}</small>
                  </button>
                `
                }
              </div>
            </div>

            ${
              aShattered && bShattered
                ? `
              <div class="expanded-tally-box">
                <div class="tally-row">
                  <span>Tens: ${aT} + ${bT} =</span>
                  <strong>${tensSumDone ? finalTens : '?'}</strong>
                  ${bundled ? `<span class="bundle-tag">+10 bundled!</span>` : ''}
                </div>
                <div class="tally-row">
                  <span>Ones: ${aO} + ${bO} =</span>
                  <strong>${onesSumDone ? (bundled ? `${finalOnes} (was ${rawOnes})` : rawOnes) : '?'}</strong>
                </div>
                ${
                  expStep === 'bundle'
                    ? `
                  <button type="button" class="big-btn gold bundle-btn" data-action="bundle-ten">
                    ⚡ Bundle 10 Ones → 1 Ten!
                  </button>
                `
                    : ''
                }
              </div>
            `
                : ''
            }

            <div class="feedback-banner tone-${expTone}">${expFeedback || stepPromptMap[expStep]}</div>
          </div>

          ${needsKeypad ? `<div class="shatter-keypad-col" data-mount="expanded-keypad"></div>` : ''}
        </div>
      </div>
    `;
  };

  const renderStageC = (): string => {
    const st = data.storyProblems[storyIdx];
    if (!st) {
      const db = ctx.getState().dailyBoards.arena3;
      if (db.flashcardsDone && db.expandedDone) {
        return `
          <div class="stage-card center-stack">
            <h3>⭐ Number-Block Quarry Boss Defeated!</h3>
            <p>Violet conquered +6 facts, Block-Shatter Expanded Form, Part-Part-Whole Retell, AND Open Number Lines!</p>
            <button type="button" class="big-btn gold" data-action="close">🎉 Celebrate on Island →</button>
          </div>
        `;
      }
      const nextStage: StageKey = !db.flashcardsDone ? 'A' : 'B';
      const nextLabel = !db.flashcardsDone
        ? '⚡ Finish Stage A: +6 Challenger Deck →'
        : '⛏️ Finish Stage B: Block-Shatter Expanded Form →';
      return `
        <div class="stage-card center-stack">
          <h3>🌉 Open Number Line Stories Complete!</h3>
          <p>Awesome hopping! Finish the remaining Quarry stage(s) to unlock your ⭐ Arena 3 Star!</p>
          <button type="button" class="big-btn gold" data-goto-stage="${nextStage}">${nextLabel}</button>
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
      <div class="stage-card">
        <div class="stage-intro">
          <div class="story-header-row">
            <h3>Stage C: ${st.title} (${storyIdx + 1} / ${data.storyProblems.length})</h3>
            <span class="scratch-paper-badge">📝 Grab Your Scratch Paper!</span>
          </div>
          <p class="story-problem-text">${st.story}</p>
        </div>

        <section class="ppw-gate-box ${coachUnlocked ? 'unlocked' : 'locked'}">
          <div class="card-tag">🌉 PART-PART-WHOLE RETELL GATE</div>
          ${
            coachUnlocked
              ? `<div class="gate-unlocked-pill">✅ Snow-Bridge Unlocked! Hop on the Open Number Line &amp; type your answer below!</div>`
              : `
            <p class="muted-note">Before the Snow-Bridge unlocks, pick which value is the <strong>WHOLE</strong> and which are the <strong>PARTS</strong> (use <code>?</code> for what we are finding!).</p>
            <div class="ppw-diagram">
              <div class="ppw-whole-bar">
                <span>WHOLE:</span>
                <select data-ppw="whole">
                  <option value="">Choose…</option>
                  ${numChoices.map((c) => `<option value="${c}" ${ppwSelected.whole === c ? 'selected' : ''}>${c}</option>`).join('')}
                </select>
              </div>
              <div class="ppw-parts-row">
                <div class="ppw-part-box">
                  <span>PART 1:</span>
                  <select data-ppw="p1">
                    <option value="">Choose…</option>
                    ${numChoices.map((c) => `<option value="${c}" ${ppwSelected.p1 === c ? 'selected' : ''}>${c}</option>`).join('')}
                  </select>
                </div>
                <div class="ppw-part-box">
                  <span>PART 2:</span>
                  <select data-ppw="p2">
                    <option value="">Choose…</option>
                    ${numChoices.map((c) => `<option value="${c}" ${ppwSelected.p2 === c ? 'selected' : ''}>${c}</option>`).join('')}
                  </select>
                </div>
              </div>
            </div>
            <div class="row-actions">
              <button type="button" class="pill-btn primary" data-action="check-ppw">Check Whole &amp; Parts ✓</button>
              <button type="button" class="big-btn gold" data-action="coach-unlock" ${ppwVerified ? '' : 'disabled'}>
                🗣️ Coach: Explained Aloud! Unlock Snow-Bridge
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
                <button type="button" class="hop-btn" data-hop="-10">-10</button>
                <button type="button" class="hop-btn" data-hop="-1">-1</button>
                <button type="button" class="hop-btn friendly" data-hop="${st.direction === 'add' ? nextTenAdd : -prevTenSub}">
                  ✨ Friendly-10 (${st.direction === 'add' ? `+${nextTenAdd}` : `-${prevTenSub}`})
                </button>
                <button type="button" class="hop-btn" data-hop="1">+1</button>
                <button type="button" class="hop-btn" data-hop="10">+10</button>
                <button type="button" class="pill-btn secondary" data-action="reset-hops">Reset Hops</button>
              </div>
              <div class="feedback-banner tone-${nlTone}">${nlFeedback || `Landed at ${nlCurrent}. Hop to solve, then type your final answer on the keypad!`}</div>
            </div>
            <div class="nl-keypad-col" data-mount="nl-keypad"></div>
          </div>
        `
            : `<div class="feedback-banner tone-${nlTone}">${nlFeedback || 'Lock in Whole & Parts, then explain your plan aloud to Coach!'}</div>`
        }
      </div>
    `;
  };

  const render = () => {
    cleanupKeypad();
    const db = ctx.getState().dailyBoards.arena3;
    container.innerHTML = `
      <div class="arena-shell">
        <div class="arena-header">
          <div>
            <div class="arena-kicker">ARENA 3 • NUMBER-BLOCK QUARRY</div>
            <h2>⛏️ +6 Facts, Block-Shatter &amp; Open Number Line</h2>
          </div>
          <button type="button" class="pill-btn secondary" data-action="close">Return to Island</button>
        </div>

        <div class="stage-tabs">
          <button type="button" class="stage-tab ${activeStage === 'A' ? 'active' : ''}" data-goto-stage="A">
            A. +6 Challenger Deck ${db.flashcardsDone ? '✓' : ''}
          </button>
          <button type="button" class="stage-tab ${activeStage === 'B' ? 'active' : ''}" data-goto-stage="B">
            B. Block-Shatter Expanded Form ${db.expandedDone ? '✓' : ''}
          </button>
          <button type="button" class="stage-tab ${activeStage === 'C' ? 'active' : ''}" data-goto-stage="C">
            C. Open Number Line Stories ${db.numberLineDone ? '✓' : ''}
          </button>
        </div>

        ${activeStage === 'A' ? renderStageA() : activeStage === 'B' ? renderStageB() : renderStageC()}
      </div>
    `;

    // Mount keypad for Stage A
    const factMount = container.querySelector<HTMLElement>('[data-mount="fact-keypad"]');
    if (factMount && activeStage === 'A' && factQueue[0]) {
      const item = factQueue[0];
      activeKeypad = createTouchKeypad({
        label: 'Type the Sum',
        placeholder: '?',
        maxDigits: 2,
        submitLabel: 'Check Sum ✓',
        onSubmit: (val) => {
          const entered = parseInt(val, 10);
          if (entered === item.card.answer) {
            factQueue.shift();
            showMakeTenBridge = false;

            if (item.missedThisCard) {
              // Adaptive Second-Chance Re-Queue: returns 2 cards later for clean mastery!
              const insertIdx = Math.min(2, factQueue.length);
              factQueue.splice(insertIdx, 0, {
                card: item.card,
                secondChance: true,
                missedThisCard: false,
              });
              sfx.playSparkle();
              factTone = 'good';
              factFeedback = `Nice fix! ${item.card.a} + ${item.card.b} = ${item.card.answer}! It will return 2 cards later for a clean mastery star!`;
            } else {
              factMastered++;
              factStreak++;
              sfx.playGoldenCrit();
              const bonus = factStreak >= 3 ? 12 : 8;
              ctx.awardGems(bonus, `Fact ${item.card.a}+${item.card.b}`);
              factTone = 'gold';
              factFeedback = `⚡ Clean mastery (+${bonus} Gems)! ${item.card.a} + ${item.card.b} = ${item.card.answer}!`;
            }

            if (factQueue.length === 0) {
              ctx.updateState((s) => ({
                ...s,
                dailyBoards: {
                  ...s.dailyBoards,
                  arena3: { ...s.dailyBoards.arena3, flashcardsDone: true },
                },
              }));
              const starRes = ctx.completeArena(3);
              if (starRes.newlyAwarded) {
                ctx.toast('⭐ Arena 3 Star Earned! Math Unit Boss Conquered!', 'gold');
              } else if (starRes.eligible) {
                ctx.toast('⚡ +6 Challenger Deck Complete! All Quarry stages done!', 'gold');
              } else if (ctx.getState().dailyBoards.arena3.expandedDone) {
                ctx.toast(
                  `Stage A Complete! Finish ${starRes.missingStages.join(' & ')} to unlock your ⭐ Arena 3 Star!`,
                  'gold',
                );
              } else {
                ctx.toast('Stage A Complete! Ready to shatter Minecraft Number Blocks!', 'gold');
              }
            }
            render();
          } else {
            // Missed -> reveal Visual Make-10 Bridge + reset streak + log to Coach Radar!
            sfx.playRewindWobble();
            item.missedThisCard = true;
            factStreak = 0;
            showMakeTenBridge = true;
            factTone = 'warn';
            const big = Math.max(item.card.a, item.card.b);
            const small = Math.min(item.card.a, item.card.b);
            const need = 10 - big;
            factFeedback =
              item.card.answer > 10 && need > 0
                ? `🛡️ Look at the Make-10 Bridge! Move ${need} from ${small} to fill 10, then add what's left!`
                : `🛡️ Check the Ten-Frame gems carefully and try again!`;
            ctx.updateState((s) =>
              logMathFactSlip(s, `${item.card.a} + ${item.card.b}`, item.card.answer),
            );
            render();
          }
        },
      });
      factMount.appendChild(activeKeypad.element);
    }

    // Mount keypad for Stage B (Fade-the-Scaffold splits + sums!)
    const expMount = container.querySelector<HTMLElement>('[data-mount="expanded-keypad"]');
    if (expMount && activeStage === 'B' && data.expandedProblems[expIdx]) {
      const prob = data.expandedProblems[expIdx];
      const aT = Math.floor(prob.a / 10) * 10;
      const aO = prob.a % 10;
      const bT = Math.floor(prob.b / 10) * 10;
      const bO = prob.b % 10;
      const rawTens = aT + bT;
      const rawOnes = aO + bO;
      const finalSum = prob.a + prob.b;

      const labelMap: Partial<Record<ExpandedSubStep, string>> = {
        'split-a-tens': `Tens value in ${prob.a}`,
        'split-a-ones': `Ones value in ${prob.a}`,
        'split-b-tens': `Tens value in ${prob.b}`,
        'split-b-ones': `Ones value in ${prob.b}`,
        'sum-tens': `${aT} + ${bT} = ?`,
        'sum-ones': `${aO} + ${bO} = ?`,
        'final-sum': `${prob.a} + ${prob.b} = ?`,
      };

      activeKeypad = createTouchKeypad({
        label: labelMap[expStep] ?? 'Enter Number',
        placeholder: '?',
        maxDigits: 3,
        submitLabel: 'Check ✓',
        onSubmit: (val) => {
          const entered = parseInt(val, 10);
          let expected = 0;
          if (expStep === 'split-a-tens') expected = aT;
          else if (expStep === 'split-a-ones') expected = aO;
          else if (expStep === 'split-b-tens') expected = bT;
          else if (expStep === 'split-b-ones') expected = bO;
          else if (expStep === 'sum-tens') expected = rawTens;
          else if (expStep === 'sum-ones') expected = rawOnes;
          else if (expStep === 'final-sum') expected = finalSum;

          if (entered === expected) {
            sfx.playSparkle();
            expTone = 'good';
            if (expStep === 'split-a-tens') {
              expStep = 'split-a-ones';
              expFeedback = `Yes! ${aT} in the tens place! Now enter the ones in ${prob.a}!`;
            } else if (expStep === 'split-a-ones') {
              expStep = 'shatter-a';
              expFeedback = `Awesome split: ${prob.a} = ${aT} + ${aO}! Now tap block ${prob.a} to shatter it!`;
            } else if (expStep === 'split-b-tens') {
              expStep = 'split-b-ones';
              expFeedback = `Yes! ${bT} in the tens place! Now enter the ones in ${prob.b}!`;
            } else if (expStep === 'split-b-ones') {
              expStep = 'shatter-b';
              expFeedback = `Awesome split: ${prob.b} = ${bT} + ${bO}! Tap block ${prob.b} to shatter it!`;
            } else if (expStep === 'sum-tens') {
              tensSumDone = true;
              expStep = 'sum-ones';
              expFeedback = `Sweet! ${aT} + ${bT} = ${rawTens}! Now add the Ones-Gems (${aO} + ${bO})!`;
            } else if (expStep === 'sum-ones') {
              onesSumDone = true;
              expStep = rawOnes >= 10 ? 'bundle' : 'final-sum';
              expFeedback =
                rawOnes >= 10
                  ? `${aO} + ${bO} = ${rawOnes}! That's 10 or more — tap "Bundle 10 Ones → 1 Ten!"`
                  : `${aO} + ${bO} = ${rawOnes}! Now combine Tens + Ones!`;
            } else if (expStep === 'final-sum') {
              sfx.playGoldenCrit();
              ctx.awardGems(20, `Expanded Form ${prob.a}+${prob.b}`);
              if (expIdx + 1 >= data.expandedProblems.length) {
                expIdx++;
                ctx.updateState((s) => ({
                  ...s,
                  dailyBoards: {
                    ...s.dailyBoards,
                    arena3: { ...s.dailyBoards.arena3, expandedDone: true },
                  },
                }));
                const starRes = ctx.completeArena(3);
                if (starRes.newlyAwarded) {
                  ctx.toast('⭐ Arena 3 Star Earned! Math Unit Boss Conquered!', 'gold');
                } else if (starRes.eligible) {
                  ctx.toast('💎 Expanded Form Complete! All Quarry stages done!', 'gold');
                } else if (ctx.getState().dailyBoards.arena3.numberLineDone) {
                  ctx.toast(
                    `Block-Shatter Complete! Finish ${starRes.missingStages.join(' & ')} to unlock your ⭐ Arena 3 Star!`,
                    'gold',
                  );
                } else {
                  ctx.toast('Block-Shatter Expanded Form Complete! Head to Stage C!', 'gold');
                }
              } else {
                initExpandedProblem(expIdx + 1);
                expFeedback = `🎉 Crushed it! Here comes the next crystal block!`;
                expTone = 'good';
              }
            }
            render();
          } else {
            sfx.playRewindWobble();
            expTone = 'warn';
            ctx.updateState((s) => logExpandedFormSlip(s));
            if (expStep === 'split-a-tens' || expStep === 'split-b-tens') {
              const targetNum = expStep === 'split-a-tens' ? prob.a : prob.b;
              expFeedback = `🛡️ Remember: the tens digit in ${targetNum} stands for ${Math.floor(targetNum / 10)} tens (that's ${Math.floor(targetNum / 10)}0)!`;
            } else {
              expFeedback = `🛡️ Rewind Shield! Count the Ten-Pillars and Ones-Gems carefully and try again.`;
            }
            render();
          }
        },
      });
      expMount.appendChild(activeKeypad.element);
    }

    // Mount keypad for Stage C (Open Number Line final answer)
    const nlMount = container.querySelector<HTMLElement>('[data-mount="nl-keypad"]');
    if (nlMount && activeStage === 'C' && coachUnlocked && data.storyProblems[storyIdx]) {
      const st = data.storyProblems[storyIdx];
      activeKeypad = createTouchKeypad({
        label: 'Type Your Final Answer',
        placeholder: '?',
        maxDigits: 3,
        submitLabel: 'Cross Snow-Bridge ✓',
        onSubmit: (val) => {
          const entered = parseInt(val, 10);
          if (entered === st.targetAnswer) {
            sfx.playGoldenCrit();
            ctx.awardGems(22, `Open Number Line: ${st.title}`);
            if (storyIdx + 1 >= data.storyProblems.length) {
              storyIdx++;
              ctx.updateState((s) => ({
                ...s,
                dailyBoards: {
                  ...s.dailyBoards,
                  arena3: { ...s.dailyBoards.arena3, numberLineDone: true },
                },
              }));
              const starRes = ctx.completeArena(3);
              if (starRes.newlyAwarded) {
                ctx.toast('⭐ Arena 3 Star Earned! Math Unit Boss Conquered!', 'gold');
              } else if (starRes.eligible) {
                ctx.toast('🌉 Open Number Line Complete! Weekly ⭐ already glowing!', 'gold');
              } else {
                ctx.toast(
                  `🌉 Open Number Line Complete! Finish ${starRes.missingStages.join(' & ')} to unlock your ⭐ Arena 3 Star!`,
                  'gold',
                );
              }
            } else {
              initStoryProblem(storyIdx + 1);
            }
            render();
          } else {
            sfx.playRewindWobble();
            nlTone = 'warn';
            nlFeedback = `🛡️ Rewind Shield! ${st.hint}`;
            render();
          }
        },
      });
      nlMount.appendChild(activeKeypad.element);
    }

    wireEvents();
  };

  const wireEvents = () => {
    container.querySelector('[data-action="close"]')?.addEventListener('click', () => {
      sfx.playTap();
      ctx.closeArena();
    });

    container.querySelectorAll<HTMLButtonElement>('[data-goto-stage]').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeStage = btn.dataset.gotoStage as StageKey;
        sfx.playTap();
        render();
      });
    });

    container.querySelector('[data-action="toggle-ten-frame"]')?.addEventListener('click', () => {
      showTenFrame = !showTenFrame;
      sfx.playTap();
      render();
    });

    // Stage B shatter & bundle
    container.querySelector('[data-action="shatter-a"]')?.addEventListener('click', () => {
      const prob = data.expandedProblems[expIdx];
      if (!prob || expStep !== 'shatter-a') return;
      sfx.playBlockShatter();
      aShattered = true;
      expStep = prob.guidedModel ? 'shatter-b' : 'split-b-tens';
      expTone = 'good';
      expFeedback = prob.guidedModel
        ? `💥 Shattered ${prob.a} into ${Math.floor(prob.a / 10) * 10} + ${prob.a % 10}! Now tap ${prob.b}!`
        : `💥 Shattered ${prob.a}! Now enter the Tens value inside ${prob.b}!`;
      render();
    });

    container.querySelector('[data-action="shatter-b"]')?.addEventListener('click', () => {
      const prob = data.expandedProblems[expIdx];
      if (!prob || expStep !== 'shatter-b') return;
      sfx.playBlockShatter();
      bShattered = true;
      expStep = 'sum-tens';
      expTone = 'good';
      expFeedback = `💥 Both blocks shattered! Add the Ten-Pillars together first!`;
      render();
    });

    container.querySelector('[data-action="bundle-ten"]')?.addEventListener('click', () => {
      if (expStep !== 'bundle') return;
      sfx.playGoldenCrit();
      bundled = true;
      expStep = 'final-sum';
      expTone = 'good';
      expFeedback = `⚡ 10 Ones fused into a shiny new Ten-Pillar! Now type the final sum!`;
      render();
    });

    // Stage C PPW gate & Open Number Line hops
    container.querySelectorAll<HTMLSelectElement>('[data-ppw]').forEach((sel) => {
      sel.addEventListener('change', () => {
        const key = sel.dataset.ppw as 'whole' | 'p1' | 'p2';
        ppwSelected[key] = sel.value;
        ppwVerified = false;
      });
    });

    container.querySelector('[data-action="check-ppw"]')?.addEventListener('click', () => {
      const st = data.storyProblems[storyIdx];
      if (!st) return;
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
        nlFeedback = `✅ Spot-on Part-Part-Whole map! Now retell your strategy aloud to Coach to unlock the bridge!`;
      } else {
        sfx.playRewindWobble();
        ppwVerified = false;
        nlTone = 'warn';
        nlFeedback =
          st.missingRole === 'whole'
            ? `🛡️ We are putting two groups together to find the total — so the WHOLE is "?"!`
            : `🛡️ We already know the biggest starting total (${st.whole}) as the WHOLE — so one PART is "?"!`;
      }
      render();
    });

    container.querySelector('[data-action="coach-unlock"]')?.addEventListener('click', () => {
      if (!ppwVerified) return;
      sfx.playBeaconIgnite();
      coachUnlocked = true;
      nlTone = 'good';
      nlFeedback = `🌉 Snow-Bridge Unlocked! Make clean hops on the open number line, then type your answer!`;
      render();
    });

    container.querySelectorAll<HTMLButtonElement>('[data-hop]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const delta = Number(btn.dataset.hop);
        if (!Number.isFinite(delta) || delta === 0) return;
        const next = Math.max(0, Math.min(120, nlCurrent + delta));
        if (next === nlCurrent) return;
        sfx.playTap();
        nlHops.push({
          from: nlCurrent,
          to: next,
          label: delta > 0 ? `+${delta}` : `${delta}`,
        });
        nlCurrent = next;
        render();
      });
    });

    container.querySelector('[data-action="reset-hops"]')?.addEventListener('click', () => {
      const st = data.storyProblems[storyIdx];
      if (!st) return;
      sfx.playTap();
      nlCurrent = st.startValue;
      nlHops = [];
      render();
    });
  };

  render();

  return {
    destroy: () => {
      cleanupKeypad();
    },
  };
}
