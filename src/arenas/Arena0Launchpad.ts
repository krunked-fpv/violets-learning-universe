import { sfx } from '../audio/sfx';
import { voiceEngine } from '../audio/voiceEngine';
import { renderFocusBar } from '../ui/FocusBar';
import { icon } from '../ui/icons';
import { attachPipCoach, renderPipStrip } from '../ui/PipCoach';
import { beaconHints } from './pipHints';
import { BEAT_MS, createStudio } from './studioKit';
import type { ArenaHostContext, MountedArena } from './types';

type IgniteMode = 'touch' | 'mouse';

function defaultIgniteMode(): IgniteMode {
  try {
    return typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches
      ? 'touch'
      : 'mouse';
  } catch {
    return 'mouse';
  }
}

/**
 * Arena 0 — Co-Op Beacon Launchpad (Focus Studio)
 * Daily Sparkle Affirmation (+15 Gems), Spirit Week & Integrity Card,
 * guided 3-Step Champion Check (C5 -> E5 -> G5 kalimba triad, ~350ms settle between steps),
 * Co-Op Ignition: "Touch Together" dual pads (tablet) or "1-Mouse Mode" Hold-to-Launch (laptop).
 */
export function mountArena0Launchpad(
  container: HTMLElement,
  ctx: ArenaHostContext,
): MountedArena {
  const { cartridge } = ctx;
  const kit = createStudio(container);
  const stepCount = cartridge.championCheckSteps.length;
  let checkedCount = 0;
  let igniteMode: IgniteMode = defaultIgniteMode();
  let violetHolding = false;
  let coachHolding = false;
  let mouseHolding = false;
  let holdElapsed = 0;
  let ignited = ctx.getState().readyCheckDone;
  let pipRescuedStep: number | null = null;
  let rafId: number | null = null;
  let lastTick = 0;
  const HOLD_TARGET_MS = 1500;

  if (ignited) checkedCount = stepCount;

  const pip = attachPipCoach(container, () => render());
  const currentPipPrompt = (): string => (ignited ? 'beacon-lit' : 'beacon-ready');

  const isCharging = () =>
    igniteMode === 'touch' ? violetHolding && coachHolding : mouseHolding;

  /**
   * v2.5 Wave B beacon preview: a mini Plaza + Aurora Beam that brightens with every Champion
   * step (charge-0..3) and with the live hold (--hold), so the launch visibly "flows" into the
   * island's Aurora Sky-Beam celebration (engine.igniteBeacon) that plays right after ignition.
   */
  const BEACON_PREVIEW_TITLE = 'Light the Beacon &amp; Wake Station 1';
  const renderBeaconPreview = (note: string): string => {
    const charge = ignited ? 3 : Math.min(3, checkedCount);
    return `
      <div class="beacon-preview charge-${charge} ${ignited ? 'is-lit' : ''}" data-role="beacon-preview">
        <svg class="beacon-preview-svg" viewBox="0 0 72 56" width="72" height="56" aria-hidden="true" focusable="false">
          <defs>
            <linearGradient id="beaconPreviewBeam" x1="0" y1="1" x2="0" y2="0">
              <stop offset="0" stop-color="#c084fc" />
              <stop offset="0.55" stop-color="#f472b6" />
              <stop offset="1" stop-color="#fde68a" stop-opacity="0" />
            </linearGradient>
          </defs>
          <path class="bp-aurora" d="M3 15 Q 18 5 30 12 T 52 9 T 70 12" fill="none" stroke-width="3.5" stroke-linecap="round" />
          <rect class="bp-beam" x="21" y="3" width="8" height="42" rx="4" fill="url(#beaconPreviewBeam)" />
          <path class="bp-plaza" d="M7 52 L43 52 L38 45 L12 45 Z" />
          <circle class="bp-core" cx="25" cy="44" r="4.5" />
          <g class="bp-station">
            <rect x="52" y="34" width="12" height="18" rx="2.5" />
            <path d="M50 35 L58 27 L66 35 Z" />
            <circle class="bp-station-light" cx="58" cy="42" r="2.6" />
          </g>
        </svg>
        <div class="beacon-preview-copy">
          <strong>${BEACON_PREVIEW_TITLE}</strong>
          <small>${note}</small>
        </div>
      </div>
    `;
  };

  const render = () => {
    pip.ladder.setPrompt(currentPipPrompt());
    const state = ctx.getState();
    const allStepsChecked = checkedCount >= stepCount;
    const settling = kit.beat.busy;
    const pipGlow = pip.ladder.level >= 2;
    // One plain line that always matches the CURRENT step (never a stale instruction)
    const heroText = ignited
      ? 'The beacon is on. Let&rsquo;s go!'
      : allStepsChecked
        ? 'Hold together to light the beacon!'
        : `Ready check: step ${Math.min(checkedCount + 1, stepCount)} of ${stepCount}`;

    const ignitionBody = ignited
      ? `
          <div class="ignited-banner">
            <span class="ignited-label">${icon('sparkle', 16, 'icon-gold')} Beacon is on!</span>
            <div class="row-actions">
              <button type="button" class="big-btn gold ${pipGlow ? 'is-pip-target' : ''}" data-action="launch-arena1">
                ${icon('anvil', 17)}
                <span>Start Arena 1: Spelling</span>
                ${icon('chevronRight', 16)}
              </button>
              <button type="button" class="pill-btn secondary" data-action="close">
                ${icon('back', 15)}
                <span>Return to Sanctuary</span>
              </button>
            </div>
          </div>
        `
      : `
          <div class="ignite-mode-switch" role="radiogroup" aria-label="How are you launching?">
            <button type="button" class="ignite-mode-btn ${igniteMode === 'touch' ? 'is-active' : ''}" data-ignite-mode="touch" role="radio" aria-checked="${igniteMode === 'touch'}">
              ${icon('heart', 15)}
              <span><strong>Touch Together</strong><small>2 hands on a tablet</small></span>
            </button>
            <button type="button" class="ignite-mode-btn ${igniteMode === 'mouse' ? 'is-active' : ''}" data-ignite-mode="mouse" role="radio" aria-checked="${igniteMode === 'mouse'}">
              ${icon('sparkle', 15)}
              <span><strong>1-Mouse Mode</strong><small>Laptop or desktop</small></span>
            </button>
          </div>
          <div class="ignition-meter-wrap">
            <div class="ignition-meter-bar" data-role="meter" style="width:0%"></div>
          </div>
          ${
            igniteMode === 'mouse'
              ? `
            <div class="single-ignite-wrap">
              <button type="button" class="big-btn primary mega-ignite hold-launch-btn ${allStepsChecked && pipGlow ? 'is-pip-target' : ''}" data-action="hold-launch" ${allStepsChecked ? '' : 'disabled'}>
                ${icon('sparkle', 17)}
                <span data-role="hold-label">${allStepsChecked ? 'Press &amp; Hold to Launch' : 'Check all 3 steps first'}</span>
              </button>
            </div>
          `
              : `
            <div class="dual-pad-row">
              <button type="button" class="crystal-pad pad-violet ${allStepsChecked && pipGlow ? 'is-pip-target' : ''}" data-pad="violet" ${allStepsChecked ? '' : 'disabled'}>
                <span class="pad-icon">${icon('heart', 22)}</span>
                <strong>Violet's Pad</strong>
                <small>Press &amp; Hold</small>
              </button>
              <div class="pad-spark tabular-num" data-role="spark-status">${icon('sparkle', 20)}</div>
              <button type="button" class="crystal-pad pad-coach ${allStepsChecked && pipGlow ? 'is-pip-target' : ''}" data-pad="coach" ${allStepsChecked ? '' : 'disabled'}>
                <span class="pad-icon">${icon('starFilled', 22)}</span>
                <strong>Coach's Pad</strong>
                <small>Press &amp; Hold</small>
              </button>
            </div>
          `
          }
        `;

    kit.patch(`
      <div class="focus-studio arena-beacon">
        ${renderFocusBar({ title: 'Co-Op Beacon Launchpad', ctx })}

        <div class="arena-hero beacon-hero">
          <div class="arena-hero-prompt" data-role="beacon-hero">${heroText}</div>
        </div>

        <div class="beacon-layout">
          <div class="beacon-col">
            <section class="glass-subcard affirmation-card">
              <div class="card-tag">${icon('heart', 13)} SAY IT TOGETHER</div>
              <blockquote class="affirmation-quote">&ldquo;${cartridge.affirmation}&rdquo;</blockquote>
              <div class="row-actions">
                <button type="button" class="big-btn primary" data-action="read-affirmation">
                  ${icon('volume', 17)}
                   <span>${state.affirmationClaimed ? 'Hear It Again' : 'Read It Together'}</span>
                </button>
              </div>
            </section>

            <section class="glass-subcard integrity-card">
              <div class="card-tag">${icon('sparkle', 13)} FOCUS: ${cartridge.selFocus.word.toUpperCase()}</div>
              <p class="integrity-def"><strong>${cartridge.selFocus.word}:</strong> ${cartridge.selFocus.definition}</p>
              <p class="muted-note">${cartridge.selFocus.sparkPrompt}</p>
            </section>

            <section class="glass-subcard spirit-inline-card">
              <div class="card-tag">${icon('snowflake', 13)} SPIRIT DAYS</div>
              <div class="spirit-days-strip">
                ${cartridge.spiritWeek
                  .map(
                    (d) => `
                  <div class="spirit-day-chip" title="${d.note ?? ''}">
                    <strong>${d.day}</strong>
                    <span>${d.theme}</span>
                  </div>
                `,
                  )
                  .join('')}
              </div>
            </section>

            ${renderPipStrip({
              message: ignited
                ? 'Beacon is lit — tap Start Arena 1 when ready.'
                : allStepsChecked
                  ? 'All 3 steps checked! Press and hold to launch.'
                  : 'Check off steps 1, 2, and 3 to wake the beacon.',
              tone: ignited ? 'good' : 'neutral',
              ladder: pip.ladder,
              hints: beaconHints({ ignited, allStepsChecked, igniteMode, rescuedStep: pipRescuedStep }),
            })}
          </div>

          <div class="beacon-col">
            <section class="glass-subcard champion-check-card">
              <div class="card-tag">${icon('check', 13)} READY CHECK</div>
              <div class="check-steps">
                ${cartridge.championCheckSteps
                  .map((step, i) => {
                    const checked = i < checkedCount;
                    const isNext = i === checkedCount && !settling;
                    const waiting = i > checkedCount || (i === checkedCount && settling);
                    return `
                  <button type="button" class="check-step-btn ${checked ? 'checked' : ''} ${isNext ? 'is-next' : ''} ${isNext && pipGlow ? 'is-pip-target' : ''} ${waiting ? 'is-waiting' : ''}" data-step="${i}" aria-pressed="${checked}" ${waiting ? 'disabled' : ''}>
                    <span class="step-num"><span class="step-num-digit">${i + 1}</span><span class="step-num-check">${icon('check', 14)}</span></span>
                    <span class="step-text">${step}</span>
                    <span class="step-shimmer" aria-hidden="true"></span>
                  </button>
                `;
                  })
                  .join('')}
              </div>
            </section>

            <section class="glass-subcard coop-ignition-card ${allStepsChecked ? 'ready' : 'locked'}">
              <div class="card-tag">${icon('sparkle', 13)} LIGHT THE BEACON</div>
              ${renderBeaconPreview(
                ignited
                  ? 'The beam is lit and Station 1 is awake!'
                  : !allStepsChecked
                    ? 'Check all 3 steps first.'
                    : igniteMode === 'touch'
                      ? 'Both of you hold a pad together for 1.5 seconds.'
                      : 'Press and hold the button for 1.5 seconds.',
              )}
              ${ignitionBody}
            </section>
          </div>
        </div>
      </div>
    `);
  };

  const finishIgnition = () => {
    if (ignited) return;
    ignited = true;
    violetHolding = false;
    coachHolding = false;
    mouseHolding = false;
    sfx.playBeaconIgnite();
    ctx.completeReadyCheck();
    ctx.toast('Plaza Aurora Beam ignited — Station 1 is waking up!', 'gold');
    render();
  };

  const paintMeter = () => {
    const pct = Math.round((holdElapsed / HOLD_TARGET_MS) * 100);
    const meter = container.querySelector<HTMLElement>('[data-role="meter"]');
    if (meter) meter.style.width = `${pct}%`;
    // The preview beam swells with the hold (CSS reads --hold 0..1)
    container.querySelector<HTMLElement>('[data-role="beacon-preview"]')?.style.setProperty('--hold', String(pct / 100));
    const spark = container.querySelector<HTMLElement>('[data-role="spark-status"]');
    if (spark) {
      if (violetHolding && coachHolding) spark.textContent = `${pct}%`;
      else if (!spark.querySelector('svg')) spark.innerHTML = icon('sparkle', 20);
    }
    const holdLabel = container.querySelector<HTMLElement>('[data-role="hold-label"]');
    if (holdLabel && mouseHolding) holdLabel.textContent = `Charging… ${pct}%`;
    else if (holdLabel && checkedCount >= stepCount && pct === 0) {
      holdLabel.textContent = 'Press & Hold to Launch';
    }
  };

  const startHoldLoop = () => {
    if (rafId !== null) return;
    lastTick = performance.now();
    const tick = (now: number) => {
      if (ignited || (!isCharging() && holdElapsed <= 0)) {
        rafId = null;
        paintMeter();
        return;
      }
      const dt = Math.min(80, now - lastTick);
      lastTick = now;
      holdElapsed = isCharging()
        ? Math.min(HOLD_TARGET_MS, holdElapsed + dt)
        : Math.max(0, holdElapsed - dt * 1.4);
      paintMeter();
      if (holdElapsed >= HOLD_TARGET_MS) {
        rafId = null;
        finishIgnition();
        return;
      }
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
  };

  // ---- Delegated events (bound once; every matching button is live) ----
  kit.on('click', '[data-action="close"]', () => {
    sfx.playTap();
    ctx.closeArena();
  });

  kit.on('click', '[data-action="focus-toggle-sfx"]', () => {
    ctx.toggleSfx();
    render();
  });

  kit.on('click', '[data-action="read-affirmation"]', () => {
    sfx.playSparkle();
    voiceEngine.speak(cartridge.affirmation, { rate: 0.9, clipSlug: 'affirmation' });
    if (!ctx.getState().affirmationClaimed) {
      ctx.updateState((s) => ({ ...s, affirmationClaimed: true }));
      ctx.awardGems(15, 'Daily Affirmation');
      render();
    }
  });

  kit.on('click', '[data-step]', (btn) => {
    if (ignited || kit.beat.busy) return;
    const idx = Number(btn.dataset.step);
    if (idx === checkedCount) {
      // Next step: spring-fill + kalimba tine, then a calm breath before the next one lights up
      checkedCount++;
      if (checkedCount >= stepCount) pipRescuedStep = null;
      sfx.playChampionStep(idx);
      kit.beat.run(BEAT_MS.settle, render);
      render();
    } else if (idx < checkedCount) {
      // Un-tick this step (and anything after it)
      checkedCount = idx;
      holdElapsed = 0;
      pipRescuedStep = null;
      pip.ladder.setPrompt(null);
      sfx.playSoftUntick();
      render();
    }
  });

  // Ask Pip (zero penalty: 3-step progressive clue ladder, checks one Ready Check step on Clue 3/3)
  kit.on('click', '[data-action="ask-pip"]', () => {
    if (kit.beat.busy) return;
    const before = pip.ladder.level;
    const lvl = pip.ladder.ask();
    sfx.playPipWhisper(lvl);
    if (lvl === 3 && before < 3 && !ignited && checkedCount < stepCount) {
      checkedCount++;
      pipRescuedStep = checkedCount;
      sfx.playChampionStep(checkedCount - 1);
      kit.beat.run(BEAT_MS.settle, render);
    }
    render();
  });

  kit.on('click', '[data-ignite-mode]', (btn) => {
    const next = btn.dataset.igniteMode === 'touch' ? 'touch' : 'mouse';
    if (next === igniteMode) return;
    igniteMode = next;
    violetHolding = false;
    coachHolding = false;
    mouseHolding = false;
    holdElapsed = 0;
    sfx.playTap();
    render();
  });

  kit.on('click', '[data-action="launch-arena1"]', () => {
    sfx.playTap();
    ctx.openArena(1);
  });

  // Hold-to-charge: pads (Touch Together) or the single Hold-to-Launch button (1-Mouse Mode)
  const setHold = (el: HTMLElement, on: boolean) => {
    if (el.dataset.pad === 'violet') violetHolding = on;
    else if (el.dataset.pad === 'coach') coachHolding = on;
    else if (el.dataset.action === 'hold-launch') mouseHolding = on;
    el.classList.toggle('holding', on);
  };

  kit.on<PointerEvent>('pointerdown', '[data-pad], [data-action="hold-launch"]', (el, e) => {
    e.preventDefault();
    if (ignited || checkedCount < stepCount) return;
    try {
      el.setPointerCapture?.(e.pointerId);
    } catch {
      /* synthetic pointer ids can't be captured */
    }
    setHold(el, true);
    sfx.playTap();
    startHoldLoop();
  });

  const release = (el: HTMLElement) => {
    if (!el.classList.contains('holding')) return;
    setHold(el, false);
  };
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    kit.on(type, '[data-pad], [data-action="hold-launch"]', (el) => release(el));
  }
  // Keyboard: Space / Enter held on the Hold-to-Launch button charges too
  kit.on<KeyboardEvent>('keydown', '[data-action="hold-launch"]', (el, e) => {
    if ((e.key === ' ' || e.key === 'Enter') && !e.repeat && checkedCount >= stepCount) {
      e.preventDefault();
      setHold(el, true);
      startHoldLoop();
    }
  });
  kit.on<KeyboardEvent>('keyup', '[data-action="hold-launch"]', (el, e) => {
    if (e.key === ' ' || e.key === 'Enter') release(el);
  });

  render();

  return {
    destroy: () => {
      if (rafId !== null) cancelAnimationFrame(rafId);
      pip.destroy();
      kit.destroy();
      voiceEngine.stop();
    },
  };
}
