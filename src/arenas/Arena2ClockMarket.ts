import { sfx } from '../audio/sfx';
import { logClockSlip, logCoinSlip } from '../state/storage';
import { createTouchKeypad, type TouchKeypadController } from '../ui/TouchKeypad';
import type { ArenaHostContext, MountedArena } from './types';

type StageKey = 'A' | 'B';
type ClockPhase = 'read' | 'set' | 'ampm' | 'story' | 'done';

const COIN_DEFS = [
  { id: 'Q', label: 'Quarter', value: 25, color: '#cbd5e1', border: '#94a3b8', size: 58 },
  { id: 'D', label: 'Dime', value: 10, color: '#e2e8f0', border: '#64748b', size: 46 },
  { id: 'N', label: 'Nickel', value: 5, color: '#d6d3d1', border: '#78716c', size: 52 },
  { id: 'P', label: 'Penny', value: 1, color: '#f59e0b', border: '#b45309', size: 44 },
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
    ticks += `<line x1="${120 + Math.cos(rad) * r1}" y1="${120 + Math.sin(rad) * r1}" x2="${120 + Math.cos(rad) * r2}" y2="${120 + Math.sin(rad) * r2}" stroke="${isHour ? '#6b21a8' : '#cbd5e1'}" stroke-width="${isHour ? 3 : 1.5}" />`;
  }

  let hourNums = '';
  let minNums = '';
  for (let h = 1; h <= 12; h++) {
    const rad = ((h * 30 - 90) * Math.PI) / 180;
    const hx = 120 + Math.cos(rad) * 66;
    const hy = 120 + Math.sin(rad) * 66 + 6;
    hourNums += `<text x="${hx}" y="${hy}" text-anchor="middle" font-size="16" font-weight="800" fill="#2e1065">${h}</text>`;

    const mVal = h === 12 ? '00' : String(h * 5).padStart(2, '0');
    const mx = 120 + Math.cos(rad) * 106;
    const my = 120 + Math.sin(rad) * 106 + 4;
    minNums += `<text x="${mx}" y="${my}" text-anchor="middle" font-size="10.5" font-weight="700" fill="#ec4899">:${mVal}</text>`;
  }

  return `
    <svg class="analog-clock-svg ${draggable ? 'draggable' : ''}" viewBox="0 0 240 240" width="240" height="240" data-role="clock-svg">
      <circle cx="120" cy="120" r="115" fill="#fdf4ff" stroke="#c084fc" stroke-width="5" />
      <circle cx="120" cy="120" r="95" fill="#ffffff" stroke="#e9d5ff" stroke-width="2" />
      ${ticks}
      ${hourNums}
      ${minNums}
      <g transform="rotate(${hourAngle}, 120, 120)">
        <line x1="120" y1="120" x2="120" y2="68" stroke="#6b21a8" stroke-width="7.5" stroke-linecap="round" />
      </g>
      <g transform="rotate(${minAngle}, 120, 120)">
        <line x1="120" y1="120" x2="120" y2="42" stroke="#ec4899" stroke-width="5" stroke-linecap="round" />
        <circle cx="120" cy="46" r="7" fill="#ec4899" stroke="#ffffff" stroke-width="2" />
      </g>
      <circle cx="120" cy="120" r="8" fill="#fbbf24" stroke="#6b21a8" stroke-width="2.5" />
    </svg>
  `;
}

/**
 * Arena 2 — Frost-Clock & Village Market (Math Unit Test Part A: Time + Coins to $1.00)
 * - Stage A: Interactive Analog Clocktower (4 Read via Keypad, 4 Set with -5m/+5m/-1h/+1h + draggable minute hand,
 *            4 Sun AM / Moon PM lever stories, 2 Time-Story Puzzles via Keypad)
 * - Stage B: Snow-Village Coin Checkout (68c, 83c, 47c, 91c) with Largest-Coin-First Anti-Rush Coach
 *            AND Chunky 0-9 Touch Keypad to verify the counted total!
 */
export function mountArena2ClockMarket(
  container: HTMLElement,
  ctx: ArenaHostContext,
): MountedArena {
  const data = ctx.cartridge.arena2;
  let activeStage: StageKey = 'A';
  let activeKeypad: TouchKeypadController | null = null;

  // Stage A state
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

  // Stage B state (Coins)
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
      ctx.updateState((s) => ({
        ...s,
        dailyBoards: {
          ...s.dailyBoards,
          arena2: { ...s.dailyBoards.arena2, clockDone: true },
        },
      }));
      const starRes = ctx.completeArena(2);
      if (starRes.newlyAwarded) {
        ctx.toast('⭐ Arena 2 Star Earned! Time & Coin Champion!', 'gold');
      } else if (starRes.eligible) {
        ctx.toast('🕰️ Frost-Clocktower Complete! All Arena 2 stages mastered!', 'gold');
      } else {
        ctx.toast('Frost-Clocktower Complete! Head to Snow-Village Coin Checkout!', 'gold');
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
      sfx.playRewindWobble();
      clockTone = 'warn';
      clockFeedback = `Almost! Your clock shows ${formatTime(userHour, userMinute)}. Check the short Hour hand and long Minute hand for ${formatTime(ch.targetHour, ch.targetMinute)}!`;
      ctx.updateState((s) =>
        logClockSlip(s, formatTime(ch.targetHour, ch.targetMinute), 'set'),
      );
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
      sfx.playRewindWobble();
      clockTone = 'warn';
      clockFeedback = `🛡️ Rewind Shield! ${st.hint}`;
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

    // Largest-Coin-First Anti-Rush Coach:
    // If she taps a smaller coin while a strictly larger coin fits cleanly into the remaining amount
    // AND she hasn't switched down yet (or still has room for Quarters/Dimes before Pennies)
    const largestFitting = COIN_DEFS.find((c) => c.value <= remaining)?.value ?? 0;
    if (largestFitting > coinVal && remaining > 0) {
      sfx.playRewindWobble();
      coinOrderWarn = true;
      coinTone = 'warn';
      coinFeedback =
        '🛡️ Count your biggest coins first so none hide! Try the biggest coin that fits before smaller coins.';
      ctx.updateState((s) => logCoinSlip(s, 'order'));
      render();
      return;
    }

    if (currentSum + coinVal > 100) {
      sfx.playRewindWobble();
      coinTone = 'warn';
      coinFeedback = 'Whoa — that goes past $1.00 (100¢)! Tap a coin on the mat to take it off.';
      render();
      return;
    }

    sfx.playCoinClink();
    coinOrderWarn = false;
    trayCoins.push(cid);
    coinTone = 'neutral';
    coinFeedback = `Nice coin! Count your coins carefully, then enter the cent total on the keypad to check out!`;
    render();
  };

  const renderStageA = (): string => {
    if (clockPhase === 'done') {
      return `
        <div class="stage-card center-stack">
          <h3>🕰️ Frost-Clocktower Mastered!</h3>
          <p>You read clocks, set hands, flipped Sun AM / Moon PM, and solved every time puzzle!</p>
          <button type="button" class="big-btn gold" data-goto-stage="B">🪙 Enter Stage B: Snow-Village Coin Checkout →</button>
        </div>
      `;
    }

    if (clockPhase === 'read') {
      const ch = data.readClocks[phaseIdx];
      return `
        <div class="stage-card">
          <div class="stage-intro">
            <h3>Stage A1: Read the Frost-Clock (${phaseIdx + 1} / ${data.readClocks.length})</h3>
            <p>Look at the <strong>short purple Hour hand</strong> and <strong>long pink Minute hand</strong> for <em>${ch.label}</em>, then type the time (like <code>4:15</code>) on the keypad!</p>
          </div>
          <div class="clock-split">
            <div class="clock-face-wrap">
              ${buildClockSvg(ch.hour, ch.minute, false)}
            </div>
            <div class="clock-side-panel">
              <div class="feedback-banner tone-${clockTone}">${clockFeedback || 'Tap the digits and : on the keypad — no guessing!'}</div>
              <div data-mount="clock-keypad"></div>
            </div>
          </div>
        </div>
      `;
    }

    if (clockPhase === 'set') {
      const ch = data.setClocks[phaseIdx];
      return `
        <div class="stage-card">
          <div class="stage-intro">
            <h3>Stage A2: Set the Clock Hands (${phaseIdx + 1} / ${data.setClocks.length})</h3>
            <p class="target-callout">${ch.prompt}</p>
          </div>
          <div class="clock-split">
            <div class="clock-face-wrap">
              ${buildClockSvg(userHour, userMinute, true)}
              <div class="clock-digital-readout">Your Clock: <strong>${formatTime(userHour, userMinute)}</strong></div>
              <small class="muted-note">Drag the pink minute hand or tap the chunky buttons!</small>
            </div>
            <div class="clock-side-panel">
              <div class="clock-controls-grid">
                <button type="button" class="kp-btn" data-clock-delta="h:-1">-1 Hour</button>
                <button type="button" class="kp-btn" data-clock-delta="h:1">+1 Hour</button>
                <button type="button" class="kp-btn" data-clock-delta="m:-5">-5 Min</button>
                <button type="button" class="kp-btn" data-clock-delta="m:5">+5 Min</button>
              </div>
              <div class="feedback-banner tone-${clockTone}">${clockFeedback || 'Line up both hands, then press Check Clock!'}</div>
              <button type="button" class="big-btn gold" data-action="check-set-clock">🕰️ Check Clock ✓</button>
            </div>
          </div>
        </div>
      `;
    }

    if (clockPhase === 'ampm') {
      const st = data.amPmStories[phaseIdx];
      return `
        <div class="stage-card">
          <div class="stage-intro">
            <h3>Stage A3: Sun (AM) / Moon (PM) Lever (${phaseIdx + 1} / ${data.amPmStories.length})</h3>
            <p>Flip the tactile lever to <strong>Sun (AM)</strong> for morning or <strong>Moon (PM)</strong> for afternoon/evening!</p>
          </div>
          <div class="ampm-card">
            <div class="ampm-time-badge">${st.displayTime}</div>
            <p class="ampm-story">${st.story}</p>
            <div class="lever-row">
              <button type="button" class="lever-btn ${amPmLever === 'AM' ? 'active-am' : ''}" data-lever="AM">
                ☀️ SUN • AM<br/><small>Morning (before noon)</small>
              </button>
              <button type="button" class="lever-btn ${amPmLever === 'PM' ? 'active-pm' : ''}" data-lever="PM">
                🌙 MOON • PM<br/><small>Afternoon &amp; Evening</small>
              </button>
            </div>
            <div class="feedback-banner tone-${clockTone}">${clockFeedback || 'Flip the lever, then lock in your choice!'}</div>
            <button type="button" class="big-btn gold" data-action="check-ampm">Lock In ${amPmLever} ✓</button>
          </div>
        </div>
      `;
    }

    const puzzle = data.timeStories[phaseIdx];
    return `
      <div class="stage-card">
        <div class="stage-intro">
          <h3>Stage A4: Friendly Time-Story Puzzle (${phaseIdx + 1} / ${data.timeStories.length})</h3>
          <p class="target-callout">${puzzle.story}</p>
        </div>
        <div class="clock-split">
          <div class="clock-face-wrap">
            ${buildClockSvg(puzzle.startHour, puzzle.startMinute, false)}
            <div class="clock-digital-readout">Starts at: <strong>${formatTime(puzzle.startHour, puzzle.startMinute)}</strong></div>
          </div>
          <div class="clock-side-panel">
            <div class="feedback-banner tone-${clockTone}">${clockFeedback || 'Count forward by 5s and enter the ending time (like 2:25)!'}</div>
            <div data-mount="story-keypad"></div>
          </div>
        </div>
      </div>
    `;
  };

  const renderStageB = (): string => {
    const ch = data.coinChallenges[coinIdx];
    if (!ch) {
      const clockDone = ctx.getState().dailyBoards.arena2.clockDone;
      if (clockDone) {
        return `
          <div class="stage-card center-stack">
            <h3>⭐ Snow-Village Market Mastered!</h3>
            <p>You conquered the Frost-Clocktower AND counted every coin largest-first!</p>
            <button type="button" class="big-btn gold" data-action="close">🎉 Celebrate on Island →</button>
          </div>
        `;
      }
      return `
        <div class="stage-card center-stack">
          <h3>🪙 Snow-Village Coin Checkout Complete!</h3>
          <p>Awesome coin counting! Finish Stage A (Frost-Clocktower) to unlock your ⭐ Arena 2 Star!</p>
          <button type="button" class="big-btn gold" data-goto-stage="A">🕰️ Finish Stage A: Frost-Clocktower →</button>
        </div>
      `;
    }
    const traySum = getTraySum();
    return `
      <div class="stage-card">
        <div class="stage-intro">
          <h3>Stage B: Snow-Village Coin Checkout (${coinIdx + 1} / ${data.coinChallenges.length})</h3>
          <p>${ch.itemEmoji} <strong>${ch.itemName}</strong> — Target Price: <span class="price-pill">${ch.targetCents}¢</span></p>
          <p class="muted-note">${ch.story}</p>
        </div>

        <div class="coin-layout">
          <div class="coin-work-area">
            <div class="coin-tray-buttons">
              ${COIN_DEFS.map(
                (c) => `
                <button type="button" class="coin-pick-btn" data-add-coin="${c.id}">
                  <span class="coin-disc" style="width:${c.size}px;height:${c.size}px;background:${c.color};border-color:${c.border};">${c.value}¢</span>
                  <strong>${c.label}</strong>
                </button>
              `,
              ).join('')}
            </div>

            <div class="checkout-mat ${coinOrderWarn ? 'wobble' : ''}">
              <div class="mat-header">
                <span>Checkout Coin Mat (Tap a placed coin to remove)</span>
                <button type="button" class="pill-btn secondary" data-action="clear-coins">Clear Mat</button>
              </div>
              <div class="placed-coins">
                ${
                  trayCoins.length === 0
                    ? `<span class="anvil-placeholder">Start with your biggest coin first!</span>`
                    : trayCoins
                        .map((cid, idx) => {
                          const def = COIN_DEFS.find((c) => c.id === cid)!;
                          return `<button type="button" class="placed-coin" data-remove-coin="${idx}" style="background:${def.color};border-color:${def.border};">${def.value}¢</button>`;
                        })
                        .join('')
                }
              </div>
              <div class="mat-count-hint">Coins on mat: <strong>${trayCoins.length}</strong> ${traySum === ch.targetCents ? '✨ Ready to count & type total!' : ''}</div>
            </div>

            <div class="feedback-banner tone-${coinTone}">${coinFeedback || 'Build the exact coins largest-first, then type the total cents on the keypad!'}</div>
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
        sfx.playTap();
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
    const db = ctx.getState().dailyBoards.arena2;
    container.innerHTML = `
      <div class="arena-shell">
        <div class="arena-header">
          <div>
            <div class="arena-kicker">ARENA 2 • FROST-CLOCK &amp; VILLAGE MARKET</div>
            <h2>🕰️ Time &amp; Coins to $1.00</h2>
          </div>
          <button type="button" class="pill-btn secondary" data-action="close">Return to Island</button>
        </div>

        <div class="stage-tabs">
          <button type="button" class="stage-tab ${activeStage === 'A' ? 'active' : ''}" data-goto-stage="A">
            A. Interactive Analog Clocktower ${db.clockDone ? '✓' : ''}
          </button>
          <button type="button" class="stage-tab ${activeStage === 'B' ? 'active' : ''}" data-goto-stage="B">
            B. Snow-Village Coin Checkout ${db.coinsDone ? '✓' : ''}
          </button>
        </div>

        ${activeStage === 'A' ? renderStageA() : renderStageB()}
      </div>
    `;

    // Mount keypad when active
    const readMount = container.querySelector<HTMLElement>('[data-mount="clock-keypad"]');
    if (readMount && activeStage === 'A' && clockPhase === 'read') {
      const ch = data.readClocks[phaseIdx];
      activeKeypad = createTouchKeypad({
        label: 'Type Time (Hour : Minutes)',
        placeholder: '4:15',
        maxDigits: 4,
        allowColon: true,
        submitLabel: 'Check Time ✓',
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
            sfx.playRewindWobble();
            clockTone = 'warn';
            clockFeedback = `🛡️ Check the short Hour hand first, then count by 5s around the pink numbers! (Example format: 4:15)`;
            ctx.updateState((s) => logClockSlip(s, expected, 'read'));
            render();
          }
        },
      });
      readMount.appendChild(activeKeypad.element);
    }

    const storyMount = container.querySelector<HTMLElement>('[data-mount="story-keypad"]');
    if (storyMount && activeStage === 'A' && clockPhase === 'story') {
      const puzzle = data.timeStories[phaseIdx];
      activeKeypad = createTouchKeypad({
        label: 'Ending Time (H:MM)',
        placeholder: '2:25',
        maxDigits: 4,
        allowColon: true,
        submitLabel: 'Check Answer ✓',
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
            sfx.playRewindWobble();
            clockTone = 'warn';
            clockFeedback = `🛡️ ${puzzle.hint}`;
            ctx.updateState((s) => logClockSlip(s, expected, 'story'));
            render();
          }
        },
      });
      storyMount.appendChild(activeKeypad.element);
    }

    const coinMount = container.querySelector<HTMLElement>('[data-mount="coin-keypad"]');
    if (coinMount && activeStage === 'B' && data.coinChallenges[coinIdx]) {
      const ch = data.coinChallenges[coinIdx];
      activeKeypad = createTouchKeypad({
        label: 'Count Your Coins & Enter Total',
        placeholder: '00',
        maxDigits: 3,
        suffix: '¢',
        submitLabel: 'Pay & Check ✓',
        onSubmit: (val) => {
          const entered = parseInt(val, 10);
          const actual = getTraySum();
          if (actual !== ch.targetCents) {
            sfx.playRewindWobble();
            coinTone = 'warn';
            coinFeedback =
              actual < ch.targetCents
                ? `🛡️ Your mat has ${actual}¢ — add more coins (biggest first!) to reach ${ch.targetCents}¢.`
                : `🛡️ Your mat has ${actual}¢ — that is too much! Tap a coin on the mat to take some off.`;
            ctx.updateState((s) => logCoinSlip(s, 'total'));
            render();
            return;
          }
          if (entered !== ch.targetCents) {
            sfx.playRewindWobble();
            coinTone = 'warn';
            coinFeedback = `🛡️ Your coins on the mat are right! Re-count them carefully (25s, 10s, 5s, 1s) and type the cent total.`;
            ctx.updateState((s) => logCoinSlip(s, 'total'));
            render();
            return;
          }
          sfx.playGoldenCrit();
          ctx.awardGems(18, `Paid ${ch.targetCents}¢ for ${ch.itemName}`);
          coinIdx++;
          trayCoins = [];
          coinFeedback = '';
          coinTone = 'neutral';
          if (coinIdx >= data.coinChallenges.length) {
            ctx.updateState((s) => ({
              ...s,
              dailyBoards: {
                ...s.dailyBoards,
                arena2: { ...s.dailyBoards.arena2, coinsDone: true },
              },
            }));
            const starRes = ctx.completeArena(2);
            if (starRes.newlyAwarded) {
              ctx.toast('⭐ Arena 2 Star Earned! Time & Coin Champion!', 'gold');
            } else if (starRes.eligible) {
              ctx.toast('🪙 Coin Checkout Complete! Weekly ⭐ already glowing!', 'gold');
            } else {
              ctx.toast(
                `🪙 Coin Checkout Complete! Finish ${starRes.missingStages.join(' & ')} to unlock your ⭐ Arena 2 Star!`,
                'gold',
              );
            }
          }
          render();
        },
      });
      coinMount.appendChild(activeKeypad.element);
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

    container.querySelectorAll<HTMLButtonElement>('[data-clock-delta]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const [unit, raw] = (btn.dataset.clockDelta || '').split(':');
        const delta = Number(raw);
        sfx.playTap();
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
