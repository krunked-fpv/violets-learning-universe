import { sfx } from '../audio/sfx';
import { logClockSlip, logCoinSlip } from '../state/storage';
import { renderFocusBar, type FocusStepSpec } from '../ui/FocusBar';
import { icon } from '../ui/icons';
import { attachPipCoach, renderPipStrip } from '../ui/PipCoach';
import {
  createTouchKeypad,
  formatAutoColon,
  mirrorLiveAnswer,
  stepTimeInput,
  type TouchKeypadController,
} from '../ui/TouchKeypad';

export { formatAutoColon, stepTimeInput };
import {
  amPmClueWords,
  amPmHints,
  biggestFittingCoin,
  clockReadHints,
  clockSetHints,
  coinHints,
  timeStoryHints,
} from './pipHints';
import {
  BEAT_MS,
  boldNumbers,
  createKeypadSlot,
  createStudio,
  deckTrack,
  liveAnswerSlot,
  replayClass,
  solveBurst,
  splitStoryQuestion,
} from './studioKit';
import type { ArenaHostContext, MountedArena } from './types';

type StageKey = '1' | '2';
type ClockPhase = 'read' | 'set' | 'ampm' | 'story' | 'done';

const COIN_DEFS = [
  { id: 'Q', label: 'Quarter', value: 25, color: '#cbd5e1', border: '#94a3b8', size: 56 },
  { id: 'D', label: 'Dime', value: 10, color: '#e2e8f0', border: '#64748b', size: 44 },
  { id: 'N', label: 'Nickel', value: 5, color: '#d6d3d1', border: '#78716c', size: 50 },
  { id: 'P', label: 'Penny', value: 1, color: '#f59e0b', border: '#b45309', size: 42 },
] as const;

type CoinId = (typeof COIN_DEFS)[number]['id'];

function formatTime(h: number, m: number): string {
  const hr = ((h - 1 + 12) % 12) + 1;
  const min = String(((m % 60) + 60) % 60).padStart(2, '0');
  return `${hr}:${min}`;
}

function normalizeTimeEntry(val: string): string {
  return formatAutoColon(val);
}

/** Neutral time-entry placeholder: the shape of an answer, never a real time (zero answer leak). */
export const TIME_ENTRY_PLACEHOLDER = 'H:MM';

function buildClockSvg(hour: number, minute: number, draggable: boolean, pipRing = false): string {
  const minAngle = minute * 6;
  const hourAngle = ((hour % 12) + minute / 60) * 30;
  let ticks = '';
  for (let i = 0; i < 60; i++) {
    const rad = ((i * 6 - 90) * Math.PI) / 180;
    const isHour = i % 5 === 0;
    const r1 = isHour ? 82 : 87;
    const r2 = 93;
    ticks += `<line x1="${120 + Math.cos(rad) * r1}" y1="${120 + Math.sin(rad) * r1}" x2="${120 + Math.cos(rad) * r2}" y2="${120 + Math.sin(rad) * r2}" stroke="${isHour ? '#c084fc' : 'rgba(255,255,255,0.22)'}" stroke-width="${isHour ? 3 : 1.4}" stroke-linecap="round" />`;
  }

  let hourNums = '';
  let minNums = '';
  for (let h = 1; h <= 12; h++) {
    const rad = ((h * 30 - 90) * Math.PI) / 180;
    const hx = 120 + Math.cos(rad) * 66;
    const hy = 120 + Math.sin(rad) * 66 + 6;
    hourNums += `<text x="${hx}" y="${hy}" text-anchor="middle" font-size="16" font-weight="700" fill="#f8f7ff">${h}</text>`;

    const mVal = h === 12 ? '00' : String(h * 5).padStart(2, '0');
    const mx = 120 + Math.cos(rad) * 106;
    const my = 120 + Math.sin(rad) * 106 + 4;
    minNums += `<text x="${mx}" y="${my}" text-anchor="middle" font-size="10.5" font-weight="700" fill="#f9a8d4">:${mVal}</text>`;
  }

  return `
    <svg class="analog-clock-svg ${draggable ? 'draggable' : ''} ${pipRing ? 'has-pip-ring' : ''}" viewBox="0 0 240 240" width="240" height="240" data-role="clock-svg">
      <circle cx="120" cy="120" r="115" fill="rgba(26, 20, 54, 0.85)" stroke="rgba(216, 180, 254, 0.45)" stroke-width="3" />
      <circle cx="120" cy="120" r="95" fill="rgba(16, 13, 36, 0.92)" stroke="rgba(255, 255, 255, 0.14)" stroke-width="1.5" />
      ${ticks}
      ${hourNums}
      <g class="clock-min-ring">${minNums}</g>
      <g class="clock-hand-g" transform="rotate(${hourAngle}, 120, 120)">
        <line x1="120" y1="120" x2="120" y2="68" stroke="#d8b4fe" stroke-width="7.5" stroke-linecap="round" />
      </g>
      <g class="clock-hand-g" transform="rotate(${minAngle}, 120, 120)">
        <line x1="120" y1="120" x2="120" y2="42" stroke="#f472b6" stroke-width="5" stroke-linecap="round" />
        <circle cx="120" cy="46" r="7" fill="#f472b6" stroke="#ffffff" stroke-width="2" />
      </g>
      <circle cx="120" cy="120" r="8" fill="#fbbf24" stroke="#1a1238" stroke-width="2.5" />
    </svg>
  `;
}

function markClueWords(story: string, words: readonly string[]): string {
  if (words.length === 0) return story;
  // Clue words are plain lowercase letters/spaces (see AM_PM_CLUE_WORDS), so no escaping is needed
  const re = new RegExp(`\\b(${words.join('|')})\\b`, 'gi');
  return story.replace(re, '<mark class="pip-clue-word">$1</mark>');
}

/**
 * Arena 2 — Frost-Clock & Coin Market (1-on-1 Focus Studio)
 * Strict 2-step mastery lock: Clocktower -> Coin Checkout.
 * Patched in place (no blink); every solved prompt holds a calm guided beat with input locked.
 */
export function mountArena2ClockMarket(
  container: HTMLElement,
  ctx: ArenaHostContext,
): MountedArena {
  const kit = createStudio(container);
  const keypad = createKeypadSlot<TouchKeypadController>(container);
  const data = ctx.cartridge.arena2;
  const isStage1Done = () => ctx.getState().dailyBoards.arena2.clockDone;
  const isStage2Done = () => ctx.getState().dailyBoards.arena2.coinsDone;

  let activeStage: StageKey = !isStage1Done() ? '1' : !isStage2Done() ? '2' : '1';

  // Step 1 state
  let clockPhase: ClockPhase = 'read';
  let phaseIdx = 0;
  let userHour = 12;
  let userMinute = 0;
  let clockFeedback = '';
  let clockTone: 'neutral' | 'good' | 'warn' = 'neutral';
  let amPmLever: 'AM' | 'PM' = 'AM';
  let draggingHand = false;
  let solved = false;

  const onWindowPointerUp = () => {
    draggingHand = false;
  };
  window.addEventListener('pointerup', onWindowPointerUp);
  window.addEventListener('pointercancel', onWindowPointerUp);

  // Step 2 state (Coins)
  let coinIdx = 0;
  let trayCoins: CoinId[] = [];
  let coinFeedback = '';
  let coinTone: 'neutral' | 'good' | 'warn' = 'neutral';
  let coinOrderWarn = false;

  // "Ask Pip" 3-step hint ladder (resets on every new prompt)
  const pip = attachPipCoach(container, () => render());

  const currentPipPrompt = (): string | null => {
    if (activeStage === '1') return clockPhase === 'done' ? null : `${clockPhase}-${phaseIdx}`;
    return data.coinChallenges[coinIdx] ? `coin-${coinIdx}` : null;
  };

  const getTraySum = (): number =>
    trayCoins.reduce((acc, cid) => acc + (COIN_DEFS.find((c) => c.id === cid)?.value ?? 0), 0);

  const advanceClockPhase = () => {
    phaseIdx++;
    clockFeedback = '';
    clockTone = 'neutral';
    if (clockPhase === 'read' && phaseIdx >= data.readClocks.length) {
      clockPhase = 'set';
      phaseIdx = 0;
      userHour = 12;
      userMinute = 0;
    } else if (clockPhase === 'set' && phaseIdx >= data.setClocks.length) {
      clockPhase = 'ampm';
      phaseIdx = 0;
      amPmLever = 'AM';
    } else if (clockPhase === 'ampm' && phaseIdx >= data.amPmStories.length) {
      clockPhase = 'story';
      phaseIdx = 0;
    } else if (clockPhase === 'story' && phaseIdx >= data.timeStories.length) {
      clockPhase = 'done';
      const alreadyDone = isStage1Done();
      ctx.updateState((s) => ({
        ...s,
        dailyBoards: {
          ...s.dailyBoards,
          arena2: { ...s.dailyBoards.arena2, clockDone: true },
        },
      }));
      if (!alreadyDone) ctx.awardBlocks(10, 'Frost-Clocktower');
      const starRes = ctx.completeArena(2);
      if (starRes.newlyAwarded) {
        ctx.toast('Arena 2 Star & +25 Bonus Blocks earned!', 'gold');
      } else {
        ctx.toast('Clocktower mastered! Coin Market unlocked.', 'gold');
      }
    }
    if (clockPhase !== 'done') sfx.playGlideIn();
  };

  /** Solved prompt: warm feedback + locked calm beat, then the next prompt glides in. */
  const solveClockPrompt = (message: string) => {
    pip.ladder.hideBubble();
    clockTone = 'good';
    clockFeedback = message;
    solved = true;
    kit.beat.run(BEAT_MS.advance, () => {
      solved = false;
      advanceClockPhase();
      render();
    });
    render();
  };

  const slip = (selector: string) => {
    kit.beat.run(BEAT_MS.slip);
    keypad.current()?.setValue('');
    render();
    replayClass(container.querySelector(selector), 'wobble');
  };

  const handleClockSetSubmit = () => {
    const ch = data.setClocks[phaseIdx];
    if (!ch || kit.beat.busy) return;
    if (userHour === ch.targetHour && userMinute === ch.targetMinute) {
      sfx.playGoldenCrit();
      ctx.awardGems(12, `Set clock ${formatTime(ch.targetHour, ch.targetMinute)}`);
      solveClockPrompt(`Perfect! The clock shows ${formatTime(ch.targetHour, ch.targetMinute)}.`);
    } else {
      sfx.playRewindShield();
      clockTone = 'warn';
      clockFeedback = `Your clock shows ${formatTime(userHour, userMinute)}. Match ${formatTime(ch.targetHour, ch.targetMinute)}.`;
      pip.ladder.recordMiss();
      ctx.updateState((s) => logClockSlip(s, formatTime(ch.targetHour, ch.targetMinute), 'set'));
      slip('.clock-side-panel');
    }
  };

  const handleAmPmSubmit = () => {
    const st = data.amPmStories[phaseIdx];
    if (!st || kit.beat.busy) return;
    if (amPmLever === st.answer) {
      sfx.playSparkle();
      ctx.awardGems(10, `AM/PM ${st.displayTime} ${st.answer}`);
      solveClockPrompt(`Yes — ${st.displayTime} ${st.answer}!`);
    } else {
      sfx.playRewindShield();
      clockTone = 'warn';
      clockFeedback = `Try again! ${st.hint}`;
      pip.ladder.recordMiss();
      ctx.updateState((s) => logClockSlip(s, `${st.displayTime} ${st.answer}`, 'ampm'));
      slip('.ampm-card .lever-row');
    }
  };

  const handleAddCoin = (cid: CoinId) => {
    const challenge = data.coinChallenges[coinIdx];
    if (!challenge || kit.beat.busy) return;
    const coinVal = COIN_DEFS.find((c) => c.id === cid)!.value;
    const currentSum = getTraySum();
    const remaining = challenge.targetCents - currentSum;

    const largestFitting = COIN_DEFS.find((c) => c.value <= remaining)?.value ?? 0;
    if (largestFitting > coinVal && remaining > 0) {
      sfx.playRewindShield();
      coinOrderWarn = true;
      coinTone = 'warn';
      coinFeedback = 'Biggest coins first! Pick the biggest coin that fits.';
      pip.ladder.recordMiss();
      ctx.updateState((s) => logCoinSlip(s, 'order'));
      render();
      replayClass(container.querySelector('.checkout-mat'), 'wobble');
      return;
    }

    if (currentSum + coinVal > 100) {
      sfx.playRewindShield();
      coinTone = 'warn';
      coinFeedback = 'That is more than $1.00. Tap a coin to take it back.';
      render();
      return;
    }

    sfx.playCoinClink(coinVal);
    coinOrderWarn = false;
    trayCoins.push(cid);
    coinTone = 'neutral';
    coinFeedback = 'Count your coins. Then type the total.';
    keypad.current()?.setFeedback('', 'neutral');
    render();
  };

  /** One segmented track across the whole Clocktower (read → set → AM/PM → story). */
  const renderClockTrack = (): string => {
    const lens: Record<Exclude<ClockPhase, 'done'>, number> = {
      read: data.readClocks.length,
      set: data.setClocks.length,
      ampm: data.amPmStories.length,
      story: data.timeStories.length,
    };
    const order = ['read', 'set', 'ampm', 'story'] as const;
    const total = order.reduce((acc, p) => acc + lens[p], 0);
    if (clockPhase === 'done') return deckTrack('Clocktower', total, total, { current: false });
    const before = order.slice(0, order.indexOf(clockPhase)).reduce((acc, p) => acc + lens[p], 0);
    return deckTrack('Clocktower', before + phaseIdx + (solved ? 1 : 0), total, { current: !solved });
  };

  const renderStage1 = (): string => {
    if (clockPhase === 'done') {
      return `
        <div class="studio-card center-stack" data-pk="s1-done">
          <div class="complete-emblem">${icon('check', 28)}</div>
          <h2>Frost-Clocktower Mastered</h2>
          <p>Ready to count coins largest-first in the Snow-Village Market?</p>
          <button type="button" class="big-btn gold" data-goto-stage="2">
            ${icon('coins', 17)}
            <span>Enter Coin Market</span>
            ${icon('chevronRight', 16)}
          </button>
        </div>
      `;
    }

    const solvedCls = solved ? 'is-solved' : '';
    const clockTrack = renderClockTrack();

    if (clockPhase === 'read') {
      const ch = data.readClocks[phaseIdx];
      return `
        <div class="studio-card" data-pk="s1-read">
          <div class="studio-head">
            <h2>Read the Clock <span class="head-count tabular-num">${phaseIdx + 1}/${data.readClocks.length}</span></h2>
            <p>Type it like <code>${TIME_ENTRY_PLACEHOLDER}</code>. We add the <code>:</code> for you!</p>
          </div>
          ${clockTrack}
          <div class="arena-hero clock-hero">
            <div class="arena-hero-prompt math-hero-equation">What time is it? ${solved ? liveAnswerSlot(formatTime(ch.hour, ch.minute), { chars: 4, locked: true }) : liveAnswerSlot('', { placeholder: TIME_ENTRY_PLACEHOLDER, chars: 4 })}</div>
          </div>
          <div class="clock-split glide-in ${solvedCls}" data-pk="read-${phaseIdx}">
            ${solveBurst()}
            <div class="clock-face-wrap">${buildClockSvg(ch.hour, ch.minute, false, pip.ladder.level >= 2)}</div>
            <div class="clock-side-panel">
              ${renderPipStrip({
                message: clockFeedback || 'Short hand = hour. Long hand = minutes.',
                tone: clockTone,
                ladder: pip.ladder,
                hints: clockReadHints(),
              })}
              <div data-mount="clock-keypad"></div>
            </div>
          </div>
        </div>
      `;
    }

    if (clockPhase === 'set') {
      const ch = data.setClocks[phaseIdx];
      return `
        <div class="studio-card" data-pk="s1-set">
          <div class="studio-head">
            <h2>Set the Clock <span class="head-count tabular-num">${phaseIdx + 1}/${data.setClocks.length}</span></h2>
            <p>Drag the long hand or tap the buttons.</p>
          </div>
          ${clockTrack}
          <div class="arena-hero clock-hero" data-role="clock-goal-banner">
            <div class="arena-hero-prompt math-hero-equation">Make it <span class="clock-goal-time tabular-num">${formatTime(ch.targetHour, ch.targetMinute)}</span></div>
          </div>
          <div class="clock-split glide-in ${solvedCls}" data-pk="set-${phaseIdx}">
            ${solveBurst()}
            <div class="clock-face-wrap">
              ${buildClockSvg(userHour, userMinute, true, pip.ladder.level >= 2)}
              <div class="clock-digital-readout is-current tabular-num">Your clock: <strong>${formatTime(userHour, userMinute)}</strong></div>
            </div>
            <div class="clock-side-panel">
              <div class="clock-controls-grid">
                <button type="button" class="kp-btn" data-clock-delta="h:-1">-1h</button>
                <button type="button" class="kp-btn" data-clock-delta="h:1">+1h</button>
                <button type="button" class="kp-btn" data-clock-delta="m:-5">-5m</button>
                <button type="button" class="kp-btn" data-clock-delta="m:5">+5m</button>
              </div>
              ${renderPipStrip({
                message: clockFeedback || 'Move both hands, then tap Check.',
                tone: clockTone,
                ladder: pip.ladder,
                hints: clockSetHints(),
              })}
              <button type="button" class="big-btn gold full-width" data-action="check-set-clock">
                ${icon('check', 17)}
                <span>Check</span>
              </button>
            </div>
          </div>
        </div>
      `;
    }

    if (clockPhase === 'ampm') {
      const st = data.amPmStories[phaseIdx];
      return `
        <div class="studio-card" data-pk="s1-ampm">
          <div class="studio-head">
            <h2>AM or PM <span class="head-count tabular-num">${phaseIdx + 1}/${data.amPmStories.length}</span></h2>
            <p>AM is morning. PM is afternoon and night.</p>
          </div>
          ${clockTrack}
          <div class="ampm-card glide-in ${solvedCls}" data-pk="ampm-${phaseIdx}">
            ${solveBurst()}
            <div class="arena-hero ampm-hero">
              <div class="arena-hero-prompt math-hero-equation"><span class="ampm-time-badge tabular-num">${st.displayTime}</span> &mdash; AM or PM?</div>
            </div>
            <p class="ampm-story">${pip.ladder.level >= 2 ? markClueWords(st.story, amPmClueWords(st)) : st.story}</p>
            <div class="lever-row">
              <button type="button" class="lever-btn ${amPmLever === 'AM' ? 'active-am' : ''}" data-lever="AM">
                <span class="lever-icon">${icon('sun', 22)}</span>
                <strong>SUN &middot; AM</strong>
                <small>Morning</small>
              </button>
              <button type="button" class="lever-btn ${amPmLever === 'PM' ? 'active-pm' : ''}" data-lever="PM">
                <span class="lever-icon">${icon('moon', 22)}</span>
                <strong>MOON &middot; PM</strong>
                <small>Afternoon &amp; Evening</small>
              </button>
            </div>
            ${renderPipStrip({
              message: clockFeedback || 'Pick AM or PM, then tap Check.',
              tone: clockTone,
              ladder: pip.ladder,
              hints: amPmHints(),
            })}
            <button type="button" class="big-btn gold" data-action="check-ampm">
              ${icon('check', 17)}
              <span>Check ${amPmLever}</span>
            </button>
          </div>
        </div>
      `;
    }

    const puzzle = data.timeStories[phaseIdx];
    const { body: storyBody, question: storyQuestion } = splitStoryQuestion(puzzle.story);
    const endTime = formatTime(puzzle.answerHour, puzzle.answerMinute);
    return `
      <div class="studio-card" data-pk="s1-story">
        <div class="studio-head">
          <h2>Time Story <span class="head-count tabular-num">${phaseIdx + 1}/${data.timeStories.length}</span></h2>
          ${storyBody ? `<p class="target-callout">${boldNumbers(storyBody)}</p>` : ''}
        </div>
        ${clockTrack}
        <div class="arena-hero clock-hero">
          <div class="arena-hero-prompt math-hero-question">${storyQuestion} ${solved ? liveAnswerSlot(endTime, { chars: 4, locked: true }) : liveAnswerSlot('', { placeholder: TIME_ENTRY_PLACEHOLDER, chars: 4 })}</div>
        </div>
        <div class="clock-split glide-in ${solvedCls}" data-pk="story-${phaseIdx}">
          ${solveBurst()}
          <div class="clock-face-wrap">
            ${buildClockSvg(puzzle.startHour, puzzle.startMinute, false, pip.ladder.level >= 2)}
            <div class="clock-digital-readout tabular-num">Starts: <strong>${formatTime(puzzle.startHour, puzzle.startMinute)}</strong></div>
          </div>
          <div class="clock-side-panel">
            ${renderPipStrip({
              message: clockFeedback || 'Count forward by 5s and type the ending time.',
              tone: clockTone,
              ladder: pip.ladder,
              hints: timeStoryHints(puzzle),
            })}
            <div data-mount="story-keypad"></div>
          </div>
        </div>
      </div>
    `;
  };

  const renderStage2 = (): string => {
    const ch = data.coinChallenges[coinIdx];
    if (!ch) {
      return `
        <div class="studio-card center-stack" data-pk="s2-done">
          <div class="complete-emblem is-gold">${icon('starFilled', 30)}</div>
          <h2>Time &amp; Coin Market Mastered</h2>
          <p>You conquered the Frost-Clocktower and counted every coin largest-first! +25 Bonus Blocks added.</p>
          <button type="button" class="big-btn gold" data-action="close">
            ${icon('sparkle', 17)}
            <span>Return to Sanctuary</span>
          </button>
        </div>
      `;
    }
    const traySum = getTraySum();
    const pipCoin = pip.ladder.level >= 2 ? biggestFittingCoin(ch.targetCents, traySum) : null;
    return `
      <div class="studio-card" data-pk="s2-coins">
        <div class="studio-head">
          <h2>Coin Checkout <span class="head-count tabular-num">${coinIdx + 1}/${data.coinChallenges.length}</span></h2>
          <p><strong>${ch.itemName}</strong> costs <span class="price-pill tabular-num">${ch.targetCents}&cent;</span>. Pay with coins, biggest first.</p>
        </div>

        ${deckTrack('Market', coinIdx + (solved ? 1 : 0), data.coinChallenges.length, { current: !solved })}

        <div class="arena-hero coin-hero">
          <div class="arena-hero-prompt math-hero-equation">How much money? <span class="math-hero-keep">${liveAnswerSlot(solved ? String(ch.targetCents) : '', { placeholder: '?', chars: 3, locked: solved })}&cent;</span></div>
        </div>

        <div class="coin-layout glide-in ${solved ? 'is-solved' : ''}" data-pk="coin-${coinIdx}">
          ${solveBurst()}
          <div class="coin-work-area">
            <div class="coin-tray-buttons">
              ${COIN_DEFS.map(
                (c) => `
                <button type="button" class="coin-pick-btn ${pipCoin === c.value ? 'is-pip-target' : ''}" data-add-coin="${c.id}">
                  <span class="coin-disc tabular-num" style="width:${c.size}px;height:${c.size}px;background:${c.color};border-color:${c.border};">${c.value}&cent;</span>
                  <strong>${c.label}</strong>
                </button>
              `,
              ).join('')}
            </div>

            <div class="checkout-mat ${coinOrderWarn ? 'wobble' : ''}">
              <div class="mat-header">
                <span>Your coins (tap one to take it back)</span>
                <button type="button" class="pill-btn secondary" data-action="clear-coins">Clear</button>
              </div>
              <div class="placed-coins">
                ${
                  trayCoins.length === 0
                    ? `<span class="anvil-placeholder">Start with your biggest coin first</span>`
                    : trayCoins
                        .map((cid, idx) => {
                          const def = COIN_DEFS.find((c) => c.id === cid)!;
                          return `<button type="button" class="placed-coin tabular-num" data-remove-coin="${idx}" style="background:${def.color};border-color:${def.border};">${def.value}&cent;</button>`;
                        })
                        .join('')
                }
              </div>
              <div class="mat-count-hint tabular-num">Coins: <strong>${trayCoins.length}</strong>${traySum === ch.targetCents ? ' &middot; Now type the total!' : ''}</div>
            </div>

            ${renderPipStrip({
              message: coinFeedback || 'Add coins, biggest first. Then type the total.',
              tone: coinTone,
              ladder: pip.ladder,
              hints: coinHints(),
            })}
          </div>

          <div class="coin-keypad-col">
            <div data-mount="coin-keypad"></div>
          </div>
        </div>
      </div>
    `;
  };

  const syncKeypads = () => {
    if (activeStage === '1' && clockPhase === 'read' && data.readClocks[phaseIdx]) {
      const ch = data.readClocks[phaseIdx];
      keypad.sync('[data-mount="clock-keypad"]', `read-${phaseIdx}`, () =>
        createTouchKeypad({
          placeholder: TIME_ENTRY_PLACEHOLDER,
          externalDisplay: true,
          onChange: mirror,
          maxDigits: 4,
          autoColon: true,
          submitLabel: 'Check Time',
          onSubmit: (val) => {
            if (kit.beat.busy) return;
            const expected = formatTime(ch.hour, ch.minute);
            if (normalizeTimeEntry(val) === expected) {
              sfx.playGoldenCrit();
              ctx.awardGems(12, `Read clock ${expected}`);
              solveClockPrompt(`Yes! It's ${expected}.`);
            } else {
              sfx.playRewindShield();
              clockTone = 'warn';
              clockFeedback = `Try again! Read the short hand first, then count the long hand by 5s.`;
              pip.ladder.recordMiss();
              ctx.updateState((s) => logClockSlip(s, expected, 'read'));
              slip('.clock-side-panel');
            }
          },
        }),
      );
      return;
    }

    if (activeStage === '1' && clockPhase === 'story' && data.timeStories[phaseIdx]) {
      const puzzle = data.timeStories[phaseIdx];
      keypad.sync('[data-mount="story-keypad"]', `story-${phaseIdx}`, () =>
        createTouchKeypad({
          placeholder: TIME_ENTRY_PLACEHOLDER,
          externalDisplay: true,
          onChange: mirror,
          maxDigits: 4,
          autoColon: true,
          submitLabel: 'Check Time',
          onSubmit: (val) => {
            if (kit.beat.busy) return;
            const expected = formatTime(puzzle.answerHour, puzzle.answerMinute);
            if (normalizeTimeEntry(val) === expected) {
              sfx.playGoldenCrit();
              ctx.awardGems(15, `Time story ${expected}`);
              solveClockPrompt(`Spot on — it ends at ${expected}.`);
            } else {
              sfx.playRewindShield();
              clockTone = 'warn';
              clockFeedback = `Try again! ${puzzle.hint}`;
              pip.ladder.recordMiss();
              ctx.updateState((s) => logClockSlip(s, expected, 'story'));
              slip('.clock-side-panel');
            }
          },
        }),
      );
      return;
    }

    if (activeStage === '2' && data.coinChallenges[coinIdx]) {
      const ch = data.coinChallenges[coinIdx];
      keypad.sync('[data-mount="coin-keypad"]', `coin-${coinIdx}`, () =>
        createTouchKeypad({
          placeholder: '00',
          maxDigits: 3,
          suffix: '¢',
          submitLabel: 'Pay',
          externalDisplay: true,
          onChange: mirror,
          onSubmit: (val) => {
            if (kit.beat.busy) return;
            const entered = parseInt(val, 10);
            const actual = getTraySum();
            if (actual !== ch.targetCents) {
              sfx.playRewindShield();
              coinTone = 'warn';
              coinFeedback =
                actual < ch.targetCents
                  ? `You have ${actual}¢. Add more coins to make ${ch.targetCents}¢.`
                  : `You have ${actual}¢. That is too much. Tap a coin to take it back.`;
              ctx.updateState((s) => logCoinSlip(s, 'total'));
              pip.ladder.recordMiss();
              slip('.checkout-mat');
              return;
            }
            if (entered !== ch.targetCents) {
              sfx.playRewindShield();
              coinTone = 'warn';
              coinFeedback = `Your coins are right! Count them again and type the total.`;
              pip.ladder.recordMiss();
              ctx.updateState((s) => logCoinSlip(s, 'total'));
              slip('.checkout-mat');
              return;
            }
            sfx.playGoldenCrit();
            ctx.awardGems(18, `Paid ${ch.targetCents}¢`);
            pip.ladder.hideBubble();
            coinTone = 'good';
            coinFeedback = `Yes! You paid ${ch.targetCents}¢.`;
            solved = true;
            kit.beat.run(BEAT_MS.advance, () => {
              solved = false;
              coinIdx++;
              trayCoins = [];
              coinFeedback = '';
              coinTone = 'neutral';
              coinOrderWarn = false;
              if (coinIdx >= data.coinChallenges.length) {
                const alreadyDone = isStage2Done();
                ctx.updateState((s) => ({
                  ...s,
                  dailyBoards: {
                    ...s.dailyBoards,
                    arena2: { ...s.dailyBoards.arena2, coinsDone: true },
                  },
                }));
                if (!alreadyDone) ctx.awardBlocks(10, 'Snow-Village Coin Market');
                const starRes = ctx.completeArena(2);
                if (starRes.newlyAwarded) {
                  ctx.toast('Arena 2 Star & +25 Bonus Blocks earned!', 'gold');
                }
              } else {
                sfx.playGlideIn();
              }
              render();
            });
            render();
          },
        }),
      );
      return;
    }

    keypad.sync('', null, () => null as never);
  };

  /** The live answer shows up in the huge foreground question, so the keypad keeps no 2nd readout. */
  const mirror = (val: string) => mirrorLiveAnswer(container, val);

  const render = () => {
    pip.ladder.setPrompt(currentPipPrompt());
    const s1 = isStage1Done();
    const s2 = isStage2Done();
    const steps: FocusStepSpec[] = [
      { id: '1', label: 'Frost-Clocktower', done: s1, unlocked: true },
      { id: '2', label: 'Coin Checkout', done: s2, unlocked: s1 },
    ];

    kit.patch(`
      <div class="focus-studio arena-market">
        ${renderFocusBar({
          title: 'Frost-Clock & Market',
          steps,
          activeStepId: activeStage,
          ctx,
        })}
        ${activeStage === '1' ? renderStage1() : renderStage2()}
      </div>
    `);

    syncKeypads();
    keypad.current()?.setStandby(solved);
    // Re-renders rebuild the answer box empty: put the typed digits straight back (same frame, no blink)
    mirror(keypad.current()?.getValue() ?? '');
  };

  const gotoStage = (next: StageKey) => {
    if (next === '2' && !isStage1Done()) return;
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

  kit.on('click', '[data-clock-delta]', (btn) => {
    if (kit.beat.busy) return;
    const [unit, raw] = (btn.dataset.clockDelta || '').split(':');
    const delta = Number(raw);
    // Wooden clockwork tick-tock on every 5-minute (and hour) turn
    sfx.playClockTick();
    if (unit === 'h') {
      userHour = ((userHour - 1 + delta + 12) % 12) + 1;
    } else {
      let totalMin = userMinute + delta;
      if (totalMin >= 60) {
        totalMin -= 60;
        userHour = (userHour % 12) + 1;
      } else if (totalMin < 0) {
        totalMin += 60;
        userHour = ((userHour - 2 + 12) % 12) + 1;
      }
      userMinute = totalMin;
    }
    render();
  });

  kit.on('click', '[data-action="check-set-clock"]', () => handleClockSetSubmit());

  kit.on('click', '[data-lever]', (btn) => {
    if (kit.beat.busy) return;
    const next = btn.dataset.lever as 'AM' | 'PM';
    if (next === amPmLever) return;
    amPmLever = next;
    sfx.playTap();
    render();
  });

  kit.on('click', '[data-action="check-ampm"]', () => handleAmPmSubmit());

  /** Hint 3 — First-Step Rescue: Pip does only the first step (the hour / the first big coin). */
  const applyPipRescue = () => {
    if (activeStage === '1' && clockPhase === 'read') {
      const ch = data.readClocks[phaseIdx];
      if (ch) keypad.current()?.setValue(`${((ch.hour - 1 + 12) % 12) + 1}:`);
    } else if (activeStage === '1' && clockPhase === 'set') {
      const ch = data.setClocks[phaseIdx];
      if (ch) userHour = ch.targetHour;
    } else if (activeStage === '1' && clockPhase === 'story') {
      const puzzle = data.timeStories[phaseIdx];
      if (puzzle) keypad.current()?.setValue(`${((puzzle.answerHour - 1 + 12) % 12) + 1}:`);
    } else if (activeStage === '2') {
      const ch = data.coinChallenges[coinIdx];
      const v = ch ? biggestFittingCoin(ch.targetCents, getTraySum()) : null;
      const coin = COIN_DEFS.find((c) => c.value === v);
      if (coin) {
        sfx.playCoinClink(coin.value);
        trayCoins.push(coin.id);
        coinOrderWarn = false;
      }
    }
  };

  // Ask Pip (zero penalty: never costs Gems, never reveals the answer)
  kit.on('click', '[data-action="ask-pip"]', () => {
    if (kit.beat.busy || currentPipPrompt() === null) return;
    const before = pip.ladder.level;
    const lvl = pip.ladder.ask();
    sfx.playPipWhisper(lvl);
    if (lvl === 3 && before < 3) applyPipRescue();
    render();
  });
  kit.on('click', '[data-add-coin]', (btn) => handleAddCoin(btn.dataset.addCoin as CoinId));

  kit.on('click', '[data-remove-coin]', (btn) => {
    if (kit.beat.busy) return;
    const idx = Number(btn.dataset.removeCoin);
    sfx.playTap();
    trayCoins.splice(idx, 1);
    coinOrderWarn = false;
    coinTone = 'neutral';
    coinFeedback = trayCoins.length > 0 ? 'Count your coins. Then type the total.' : '';
    keypad.current()?.setFeedback('', 'neutral');
    render();
  });

  kit.on('click', '[data-action="clear-coins"]', () => {
    if (kit.beat.busy) return;
    sfx.playTap();
    trayCoins = [];
    coinOrderWarn = false;
    coinTone = 'neutral';
    coinFeedback = '';
    keypad.current()?.setFeedback('', 'neutral');
    render();
  });

  // Draggable minute hand (delegated: the SVG is patched in place, never re-bound)
  const updateFromPointer = (svg: Element, clientX: number, clientY: number) => {
    const rect = svg.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const deg = (Math.atan2(clientY - cy, clientX - cx) * 180) / Math.PI + 90;
    const norm = ((deg % 360) + 360) % 360;
    const snappedMin = (Math.round(norm / 30) * 5) % 60;
    if (snappedMin !== userMinute) {
      userMinute = snappedMin;
      sfx.playClockTick();
      render();
    }
  };
  kit.on<PointerEvent>('pointerdown', '[data-role="clock-svg"].draggable', (svg, e) => {
    if (kit.beat.busy) return;
    draggingHand = true;
    updateFromPointer(svg, e.clientX, e.clientY);
  });
  kit.on<PointerEvent>('pointermove', '[data-role="clock-svg"].draggable', (svg, e) => {
    if (!draggingHand || kit.beat.busy) return;
    updateFromPointer(svg, e.clientX, e.clientY);
  });

  render();

  return {
    destroy: () => {
      keypad.destroy();
      pip.destroy();
      kit.destroy();
      window.removeEventListener('pointerup', onWindowPointerUp);
      window.removeEventListener('pointercancel', onWindowPointerUp);
    },
  };
}
