import { sfx } from '../audio/sfx';
import { logClockSlip, logCoinSlip } from '../state/storage';
import { renderFocusBar, type FocusStepSpec } from '../ui/FocusBar';
import { icon } from '../ui/icons';
import { createTouchKeypad, type TouchKeypadController } from '../ui/TouchKeypad';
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

function buildClockSvg(hour: number, minute: number, draggable: boolean): string {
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
    <svg class="analog-clock-svg ${draggable ? 'draggable' : ''}" viewBox="0 0 240 240" width="240" height="240" data-role="clock-svg">
      <circle cx="120" cy="120" r="115" fill="rgba(26, 20, 54, 0.85)" stroke="rgba(216, 180, 254, 0.45)" stroke-width="3" />
      <circle cx="120" cy="120" r="95" fill="rgba(16, 13, 36, 0.92)" stroke="rgba(255, 255, 255, 0.14)" stroke-width="1.5" />
      ${ticks}
      ${hourNums}
      ${minNums}
      <g transform="rotate(${hourAngle}, 120, 120)">
        <line x1="120" y1="120" x2="120" y2="68" stroke="#d8b4fe" stroke-width="7.5" stroke-linecap="round" />
      </g>
      <g transform="rotate(${minAngle}, 120, 120)">
        <line x1="120" y1="120" x2="120" y2="42" stroke="#f472b6" stroke-width="5" stroke-linecap="round" />
        <circle cx="120" cy="46" r="7" fill="#f472b6" stroke="#ffffff" stroke-width="2" />
      </g>
      <circle cx="120" cy="120" r="8" fill="#fbbf24" stroke="#1a1238" stroke-width="2.5" />
    </svg>
  `;
}

/**
 * Arena 2 — Frost-Clock & Coin Market (1-on-1 Focus Studio)
 * Strict 2-step mastery lock: Clocktower -> Coin Checkout.
 */
export function mountArena2ClockMarket(
  container: HTMLElement,
  ctx: ArenaHostContext,
): MountedArena {
  const data = ctx.cartridge.arena2;
  const isStage1Done = () => ctx.getState().dailyBoards.arena2.clockDone;
  const isStage2Done = () => ctx.getState().dailyBoards.arena2.coinsDone;

  let activeStage: StageKey = !isStage1Done() ? '1' : !isStage2Done() ? '2' : '1';
  let activeKeypad: TouchKeypadController | null = null;

  // Step 1 state
  let clockPhase: ClockPhase = 'read';
  let phaseIdx = 0;
  let userHour = 12;
  let userMinute = 0;
  let clockFeedback = '';
  let clockTone: 'neutral' | 'good' | 'warn' = 'neutral';
  let amPmLever: 'AM' | 'PM' = 'AM';
  let draggingHand = false;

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

  const cleanupKeypad = () => {
    activeKeypad?.destroy();
    activeKeypad = null;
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
    render();
  };

  const handleClockSetSubmit = () => {
    const ch = data.setClocks[phaseIdx];
    if (!ch) return;
    if (userHour === ch.targetHour && userMinute === ch.targetMinute) {
      sfx.playGoldenCrit();
      ctx.awardGems(12, `Set clock ${formatTime(ch.targetHour, ch.targetMinute)}`);
      advanceClockPhase();
    } else {
      sfx.playRewindShield();
      clockTone = 'warn';
      clockFeedback = `Your clock shows ${formatTime(userHour, userMinute)}. Match ${formatTime(ch.targetHour, ch.targetMinute)}.`;
      ctx.updateState((s) => logClockSlip(s, formatTime(ch.targetHour, ch.targetMinute), 'set'));
      render();
    }
  };

  const handleAmPmSubmit = () => {
    const st = data.amPmStories[phaseIdx];
    if (!st) return;
    if (amPmLever === st.answer) {
      sfx.playSparkle();
      ctx.awardGems(10, `AM/PM ${st.displayTime} ${st.answer}`);
      advanceClockPhase();
    } else {
      sfx.playRewindShield();
      clockTone = 'warn';
      clockFeedback = `Rewind Shield: ${st.hint}`;
      ctx.updateState((s) => logClockSlip(s, `${st.displayTime} ${st.answer}`, 'ampm'));
      render();
    }
  };

  const handleAddCoin = (cid: CoinId) => {
    const challenge = data.coinChallenges[coinIdx];
    if (!challenge) return;
    const coinVal = COIN_DEFS.find((c) => c.id === cid)!.value;
    const currentSum = getTraySum();
    const remaining = challenge.targetCents - currentSum;

    const largestFitting = COIN_DEFS.find((c) => c.value <= remaining)?.value ?? 0;
    if (largestFitting > coinVal && remaining > 0) {
      sfx.playRewindShield();
      coinOrderWarn = true;
      coinTone = 'warn';
      coinFeedback = 'Count biggest coins first! Pick the largest coin that fits before smaller ones.';
      ctx.updateState((s) => logCoinSlip(s, 'order'));
      render();
      return;
    }

    if (currentSum + coinVal > 100) {
      sfx.playRewindShield();
      coinTone = 'warn';
      coinFeedback = 'Past $1.00 (100¢) — tap a coin on the mat to remove it.';
      render();
      return;
    }

    sfx.playCoinClink(coinVal);
    coinOrderWarn = false;
    trayCoins.push(cid);
    coinTone = 'neutral';
    coinFeedback = 'Count your coins and enter the cent total on the keypad.';
    render();
  };

  const renderStage1 = (): string => {
    if (clockPhase === 'done') {
      return `
        <div class="studio-card center-stack">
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

    if (clockPhase === 'read') {
      const ch = data.readClocks[phaseIdx];
      return `
        <div class="studio-card">
          <div class="studio-head">
            <h2>Read the Clock <span class="head-count tabular-num">${phaseIdx + 1}/${data.readClocks.length}</span></h2>
            <p>${ch.label} — type the time (like <code>4:15</code>) using the keypad or keyboard.</p>
          </div>
          <div class="clock-split">
            <div class="clock-face-wrap">${buildClockSvg(ch.hour, ch.minute, false)}</div>
            <div class="clock-side-panel">
              <div class="feedback-banner tone-${clockTone}">${clockFeedback || 'Short lavender hand = Hour. Long rose hand = Minutes.'}</div>
              <div data-mount="clock-keypad"></div>
            </div>
          </div>
        </div>
      `;
    }

    if (clockPhase === 'set') {
      const ch = data.setClocks[phaseIdx];
      return `
        <div class="studio-card">
          <div class="studio-head">
            <h2>Set the Clock <span class="head-count tabular-num">${phaseIdx + 1}/${data.setClocks.length}</span></h2>
            <p class="target-callout">${ch.prompt}</p>
          </div>
          <div class="clock-split">
            <div class="clock-face-wrap">
              ${buildClockSvg(userHour, userMinute, true)}
              <div class="clock-digital-readout tabular-num">Clock: <strong>${formatTime(userHour, userMinute)}</strong></div>
              <small class="muted-note">Drag the rose minute hand or tap buttons</small>
            </div>
            <div class="clock-side-panel">
              <div class="clock-controls-grid">
                <button type="button" class="kp-btn" data-clock-delta="h:-1">-1h</button>
                <button type="button" class="kp-btn" data-clock-delta="h:1">+1h</button>
                <button type="button" class="kp-btn" data-clock-delta="m:-5">-5m</button>
                <button type="button" class="kp-btn" data-clock-delta="m:5">+5m</button>
              </div>
              <div class="feedback-banner tone-${clockTone}">${clockFeedback || 'Line up both hands, then tap Check Clock.'}</div>
              <button type="button" class="big-btn gold full-width" data-action="check-set-clock">
                ${icon('check', 17)}
                <span>Check Clock</span>
              </button>
            </div>
          </div>
        </div>
      `;
    }

    if (clockPhase === 'ampm') {
      const st = data.amPmStories[phaseIdx];
      return `
        <div class="studio-card">
          <div class="studio-head">
            <h2>Sun AM or Moon PM <span class="head-count tabular-num">${phaseIdx + 1}/${data.amPmStories.length}</span></h2>
            <p>Choose Sun AM for morning or Moon PM for afternoon and evening.</p>
          </div>
          <div class="ampm-card">
            <div class="ampm-time-badge tabular-num">${st.displayTime}</div>
            <p class="ampm-story">${st.story}</p>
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
            <div class="feedback-banner tone-${clockTone}">${clockFeedback || 'Select AM or PM, then lock in your choice.'}</div>
            <button type="button" class="big-btn gold" data-action="check-ampm">
              ${icon('check', 17)}
              <span>Lock In ${amPmLever}</span>
            </button>
          </div>
        </div>
      `;
    }

    const puzzle = data.timeStories[phaseIdx];
    return `
      <div class="studio-card">
        <div class="studio-head">
          <h2>Time Story <span class="head-count tabular-num">${phaseIdx + 1}/${data.timeStories.length}</span></h2>
          <p class="target-callout">${puzzle.story}</p>
        </div>
        <div class="clock-split">
          <div class="clock-face-wrap">
            ${buildClockSvg(puzzle.startHour, puzzle.startMinute, false)}
            <div class="clock-digital-readout tabular-num">Starts: <strong>${formatTime(puzzle.startHour, puzzle.startMinute)}</strong></div>
          </div>
          <div class="clock-side-panel">
            <div class="feedback-banner tone-${clockTone}">${clockFeedback || 'Count forward by 5s and type the ending time.'}</div>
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
        <div class="studio-card center-stack">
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
    return `
      <div class="studio-card">
        <div class="studio-head">
          <h2>Coin Checkout <span class="head-count tabular-num">${coinIdx + 1}/${data.coinChallenges.length}</span></h2>
          <p><strong>${ch.itemName}</strong> &mdash; Target: <span class="price-pill tabular-num">${ch.targetCents}&cent;</span></p>
        </div>

        <div class="coin-layout">
          <div class="coin-work-area">
            <div class="coin-tray-buttons">
              ${COIN_DEFS.map(
                (c) => `
                <button type="button" class="coin-pick-btn" data-add-coin="${c.id}">
                  <span class="coin-disc tabular-num" style="width:${c.size}px;height:${c.size}px;background:${c.color};border-color:${c.border};">${c.value}&cent;</span>
                  <strong>${c.label}</strong>
                </button>
              `,
              ).join('')}
            </div>

            <div class="checkout-mat ${coinOrderWarn ? 'wobble' : ''}">
              <div class="mat-header">
                <span>Checkout Mat (tap a coin to remove)</span>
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
              <div class="mat-count-hint tabular-num">Coins placed: <strong>${trayCoins.length}</strong>${traySum === ch.targetCents ? ' &middot; Ready to enter total!' : ''}</div>
            </div>

            <div class="feedback-banner tone-${coinTone}">${coinFeedback || 'Build exact change largest-first, then type the total cents.'}</div>
          </div>

          <div class="coin-keypad-col">
            <div data-mount="coin-keypad"></div>
          </div>
        </div>
      </div>
    `;
  };

  const wireClockDrag = () => {
    const svg = container.querySelector<SVGSVGElement>('[data-role="clock-svg"].draggable');
    if (!svg) return;
    const updateFromPointer = (clientX: number, clientY: number) => {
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
    svg.addEventListener('pointerdown', (e) => {
      draggingHand = true;
      updateFromPointer(e.clientX, e.clientY);
    });
    svg.addEventListener('pointermove', (e) => {
      if (!draggingHand) return;
      updateFromPointer(e.clientX, e.clientY);
    });
    svg.addEventListener('pointerup', () => {
      draggingHand = false;
    });
    svg.addEventListener('pointerleave', () => {
      draggingHand = false;
    });
  };

  const render = () => {
    cleanupKeypad();
    const s1 = isStage1Done();
    const s2 = isStage2Done();
    const steps: FocusStepSpec[] = [
      { id: '1', label: 'Frost-Clocktower', done: s1, unlocked: true },
      { id: '2', label: 'Coin Checkout', done: s2, unlocked: s1 },
    ];

    container.innerHTML = `
      <div class="focus-studio">
        ${renderFocusBar({
          title: 'Frost-Clock & Market',
          steps,
          activeStepId: activeStage,
          ctx,
        })}
        ${activeStage === '1' ? renderStage1() : renderStage2()}
      </div>
    `;

    const readMount = container.querySelector<HTMLElement>('[data-mount="clock-keypad"]');
    if (readMount && activeStage === '1' && clockPhase === 'read') {
      const ch = data.readClocks[phaseIdx];
      activeKeypad = createTouchKeypad({
        label: 'Type Time (H:MM)',
        placeholder: '4:15',
        maxDigits: 4,
        allowColon: true,
        submitLabel: 'Check Time',
        onSubmit: (val) => {
          const normalized = val.includes(':')
            ? val
            : val.length === 3
              ? `${val[0]}:${val.slice(1)}`
              : val.length === 4
                ? `${val.slice(0, 2)}:${val.slice(2)}`
                : val;
          const expected = formatTime(ch.hour, ch.minute);
          if (normalized === expected) {
            sfx.playGoldenCrit();
            ctx.awardGems(12, `Read clock ${expected}`);
            advanceClockPhase();
          } else {
            sfx.playRewindShield();
            clockTone = 'warn';
            clockFeedback = `Check the short Hour hand first, then count by 5s around the rose minutes.`;
            ctx.updateState((s) => logClockSlip(s, expected, 'read'));
            render();
          }
        },
      });
      readMount.appendChild(activeKeypad.element);
    }

    const storyMount = container.querySelector<HTMLElement>('[data-mount="story-keypad"]');
    if (storyMount && activeStage === '1' && clockPhase === 'story') {
      const puzzle = data.timeStories[phaseIdx];
      activeKeypad = createTouchKeypad({
        label: 'Ending Time (H:MM)',
        placeholder: '2:25',
        maxDigits: 4,
        allowColon: true,
        submitLabel: 'Check Answer',
        onSubmit: (val) => {
          const normalized = val.includes(':')
            ? val
            : val.length === 3
              ? `${val[0]}:${val.slice(1)}`
              : val.length === 4
                ? `${val.slice(0, 2)}:${val.slice(2)}`
                : val;
          const expected = formatTime(puzzle.answerHour, puzzle.answerMinute);
          if (normalized === expected) {
            sfx.playGoldenCrit();
            ctx.awardGems(15, `Time story ${expected}`);
            advanceClockPhase();
          } else {
            sfx.playRewindShield();
            clockTone = 'warn';
            clockFeedback = `Rewind Shield: ${puzzle.hint}`;
            ctx.updateState((s) => logClockSlip(s, expected, 'story'));
            render();
          }
        },
      });
      storyMount.appendChild(activeKeypad.element);
    }

    const coinMount = container.querySelector<HTMLElement>('[data-mount="coin-keypad"]');
    if (coinMount && activeStage === '2' && data.coinChallenges[coinIdx]) {
      const ch = data.coinChallenges[coinIdx];
      activeKeypad = createTouchKeypad({
        label: 'Enter Cent Total',
        placeholder: '00',
        maxDigits: 3,
        suffix: '¢',
        submitLabel: 'Pay & Check',
        onSubmit: (val) => {
          const entered = parseInt(val, 10);
          const actual = getTraySum();
          if (actual !== ch.targetCents) {
            sfx.playRewindShield();
            coinTone = 'warn';
            coinFeedback =
              actual < ch.targetCents
                ? `Your mat has ${actual}¢ — add more coins (biggest first) to reach ${ch.targetCents}¢.`
                : `Your mat has ${actual}¢ — tap a coin on the mat to take some off.`;
            ctx.updateState((s) => logCoinSlip(s, 'total'));
            render();
            return;
          }
          if (entered !== ch.targetCents) {
            sfx.playRewindShield();
            coinTone = 'warn';
            coinFeedback = `Your coins match! Recount 25s, 10s, 5s, 1s and enter the total.`;
            ctx.updateState((s) => logCoinSlip(s, 'total'));
            render();
            return;
          }
          sfx.playGoldenCrit();
          ctx.awardGems(18, `Paid ${ch.targetCents}¢`);
          coinIdx++;
          trayCoins = [];
          coinFeedback = '';
          coinTone = 'neutral';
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
          }
          render();
        },
      });
      coinMount.appendChild(activeKeypad.element);
    }

    wireEvents();
  };

  const gotoStage = (next: StageKey) => {
    if (next === '2' && !isStage1Done()) return;
    activeStage = next;
    sfx.playTap();
    render();
  };

  const wireEvents = () => {
    container.querySelector('[data-action="close"]')?.addEventListener('click', () => {
      sfx.playTap();
      ctx.closeArena();
    });

    container.querySelector('[data-action="focus-toggle-sfx"]')?.addEventListener('click', () => {
      ctx.toggleSfx();
      render();
    });

    container.querySelectorAll<HTMLButtonElement>('[data-focus-step]').forEach((btn) => {
      btn.addEventListener('click', () => gotoStage(btn.dataset.focusStep as StageKey));
    });

    container.querySelectorAll<HTMLButtonElement>('[data-goto-stage]').forEach((btn) => {
      btn.addEventListener('click', () => gotoStage(btn.dataset.gotoStage as StageKey));
    });

    container.querySelectorAll<HTMLButtonElement>('[data-clock-delta]').forEach((btn) => {
      btn.addEventListener('click', () => {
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
    });

    container.querySelector('[data-action="check-set-clock"]')?.addEventListener('click', () => {
      handleClockSetSubmit();
    });

    container.querySelectorAll<HTMLButtonElement>('[data-lever]').forEach((btn) => {
      btn.addEventListener('click', () => {
        amPmLever = btn.dataset.lever as 'AM' | 'PM';
        sfx.playTap();
        render();
      });
    });

    container.querySelector('[data-action="check-ampm"]')?.addEventListener('click', () => {
      handleAmPmSubmit();
    });

    container.querySelectorAll<HTMLButtonElement>('[data-add-coin]').forEach((btn) => {
      btn.addEventListener('click', () => {
        handleAddCoin(btn.dataset.addCoin as CoinId);
      });
    });

    container.querySelectorAll<HTMLButtonElement>('[data-remove-coin]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.removeCoin);
        sfx.playTap();
        trayCoins.splice(idx, 1);
        render();
      });
    });

    container.querySelector('[data-action="clear-coins"]')?.addEventListener('click', () => {
      sfx.playTap();
      trayCoins = [];
      coinOrderWarn = false;
      render();
    });

    wireClockDrag();
  };

  render();

  return {
    destroy: () => {
      cleanupKeypad();
      window.removeEventListener('pointerup', onWindowPointerUp);
      window.removeEventListener('pointercancel', onWindowPointerUp);
    },
  };
}
