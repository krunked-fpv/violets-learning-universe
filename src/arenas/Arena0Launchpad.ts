import { sfx } from '../audio/sfx';
import { voiceEngine } from '../audio/voiceEngine';
import { renderFocusBar } from '../ui/FocusBar';
import { icon } from '../ui/icons';
import type { ArenaHostContext, MountedArena } from './types';

/**
 * Arena 0 — Co-Op Beacon Launchpad (Focus Studio)
 * Daily Sparkle Affirmation (+15 Gems), Spirit Week & Integrity Card,
 * 3-Step Champion Check, Dual-Thumb Co-Op Ignition (+50 Gems).
 */
export function mountArena0Launchpad(
  container: HTMLElement,
  ctx: ArenaHostContext,
): MountedArena {
  const { cartridge } = ctx;
  const checkedSteps = new Set<number>();
  let singlePointerMode = false;
  let violetHolding = false;
  let coachHolding = false;
  let holdElapsed = 0;
  let ignited = ctx.getState().readyCheckDone;
  let rafId: number | null = null;
  let lastTick = 0;
  const HOLD_TARGET_MS = 1500;

  if (ignited) {
    cartridge.championCheckSteps.forEach((_, idx) => checkedSteps.add(idx));
  }

  const render = () => {
    const state = ctx.getState();
    const allStepsChecked = checkedSteps.size >= cartridge.championCheckSteps.length;

    container.innerHTML = `
      <div class="focus-studio arena-beacon">
        ${renderFocusBar({ title: 'Co-Op Beacon Launchpad', ctx })}

        <div class="beacon-grid">
          <section class="glass-subcard affirmation-card">
            <div class="card-tag">${icon('heart', 13)} DAILY AFFIRMATION</div>
            <blockquote class="affirmation-quote">&ldquo;${cartridge.affirmation}&rdquo;</blockquote>
            <div class="row-actions">
              <button type="button" class="big-btn primary" data-action="read-affirmation">
                ${icon('volume', 17)}
                <span>${state.affirmationClaimed ? 'Read Aloud Again (+15 Claimed)' : 'Read Aloud Together (+15 Gems)'}</span>
              </button>
            </div>
          </section>

          <section class="glass-subcard integrity-card">
            <div class="card-tag">${icon('sparkle', 13)} FOCUS: ${cartridge.selFocus.word.toUpperCase()}</div>
            <p class="integrity-def"><strong>${cartridge.selFocus.word}:</strong> ${cartridge.selFocus.definition}</p>
            <p class="muted-note">${cartridge.selFocus.sparkPrompt}</p>
          </section>
        </div>

        <section class="glass-subcard champion-check-card">
          <div class="card-tag">${icon('check', 13)} 3-STEP CHAMPION CHECK</div>
          <div class="check-steps">
            ${cartridge.championCheckSteps
              .map(
                (step, i) => `
              <button type="button" class="check-step-btn ${checkedSteps.has(i) ? 'checked' : ''}" data-step="${i}">
                <span class="step-num">${checkedSteps.has(i) ? icon('check', 14) : i + 1}</span>
                <span>${step}</span>
              </button>
            `,
              )
              .join('')}
          </div>
        </section>

        <section class="glass-subcard coop-ignition-card ${allStepsChecked ? 'ready' : 'locked'}">
          <div class="coop-top-row">
            <div>
              <div class="card-tag">${icon('sparkle', 13)} CO-OP BEACON IGNITION</div>
              <p class="muted-note">
                ${
                  ignited
                    ? 'Beacon online. Arena 1 is ready.'
                    : allStepsChecked
                      ? 'Hold both Crystal Pads together for 1.5s, or toggle 1-click mode.'
                      : 'Check all 3 Champion steps above to unlock ignition.'
                }
              </p>
            </div>
            <label class="toggle-chip">
              <input type="checkbox" data-action="single-toggle" ${singlePointerMode ? 'checked' : ''} />
              <span>1-Click Ignite</span>
            </label>
          </div>

          <div class="ignition-meter-wrap">
            <div class="ignition-meter-bar" data-role="meter" style="width:${ignited ? 100 : 0}%"></div>
          </div>

          ${
            ignited
              ? `
            <div class="ignited-banner">
              <span class="ignited-label">${icon('sparkle', 16, 'icon-gold')} Beacon Online (+50 Gems)</span>
              <button type="button" class="big-btn gold" data-action="launch-arena1">
                ${icon('anvil', 17)}
                <span>Start Arena 1: Spelling Forge</span>
                ${icon('chevronRight', 16)}
              </button>
            </div>
          `
              : singlePointerMode
                ? `
            <div class="single-ignite-wrap">
              <button type="button" class="big-btn primary mega-ignite" data-action="single-ignite" ${allStepsChecked ? '' : 'disabled'}>
                ${icon('sparkle', 17)}
                <span>Ignite Island Beacon (+50 Gems)</span>
              </button>
            </div>
          `
                : `
            <div class="dual-pad-row">
              <button type="button" class="crystal-pad pad-violet" data-pad="violet" ${allStepsChecked ? '' : 'disabled'}>
                <span class="pad-icon">${icon('heart', 24)}</span>
                <strong>Violet's Pad</strong>
                <small>Press &amp; Hold</small>
              </button>
              <div class="pad-spark tabular-num" data-role="spark-status">${icon('sparkle', 20)}</div>
              <button type="button" class="crystal-pad pad-coach" data-pad="coach" ${allStepsChecked ? '' : 'disabled'}>
                <span class="pad-icon">${icon('starFilled', 24)}</span>
                <strong>Coach's Pad</strong>
                <small>Press &amp; Hold</small>
              </button>
            </div>
          `
          }
        </section>

        <section class="glass-subcard spirit-inline-card">
          <div class="card-tag">${icon('snowflake', 13)} THIS WEEK'S SPIRIT DAYS</div>
          <div class="spirit-days-strip">
            ${cartridge.spiritWeek
              .map(
                (d) => `
              <div class="spirit-day-chip">
                <strong>${d.day}</strong>
                <span>${d.theme}</span>
                ${d.note ? `<small>${d.note}</small>` : ''}
              </div>
            `,
              )
              .join('')}
          </div>
        </section>
      </div>
    `;

    wireEvents();
  };

  const finishIgnition = () => {
    if (ignited) return;
    ignited = true;
    violetHolding = false;
    coachHolding = false;
    sfx.playBeaconIgnite();
    ctx.completeReadyCheck();
    ctx.toast('Beacon ignited! +50 Gems earned.', 'gold');
    render();
  };

  const startHoldLoop = () => {
    if (rafId !== null) return;
    lastTick = performance.now();
    const tick = (now: number) => {
      if (ignited || (!violetHolding && !coachHolding && holdElapsed <= 0)) {
        rafId = null;
        return;
      }
      const dt = Math.min(80, now - lastTick);
      lastTick = now;

      if (violetHolding && coachHolding) {
        holdElapsed = Math.min(HOLD_TARGET_MS, holdElapsed + dt);
      } else {
        holdElapsed = Math.max(0, holdElapsed - dt * 1.4);
      }

      const pct = Math.round((holdElapsed / HOLD_TARGET_MS) * 100);
      const meter = container.querySelector<HTMLElement>('[data-role="meter"]');
      if (meter) meter.style.width = `${pct}%`;

      const spark = container.querySelector<HTMLElement>('[data-role="spark-status"]');
      if (spark) {
        spark.textContent = violetHolding && coachHolding ? `${pct}%` : '';
        if (!(violetHolding && coachHolding)) spark.innerHTML = icon('sparkle', 20);
      }

      if (holdElapsed >= HOLD_TARGET_MS) {
        rafId = null;
        finishIgnition();
        return;
      }
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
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

    container.querySelector('[data-action="read-affirmation"]')?.addEventListener('click', () => {
      sfx.playSparkle();
      voiceEngine.speak(cartridge.affirmation, { rate: 0.9 });
      if (!ctx.getState().affirmationClaimed) {
        ctx.updateState((s) => ({ ...s, affirmationClaimed: true }));
        ctx.awardGems(15, 'Daily Affirmation');
        render();
      }
    });

    container.querySelectorAll<HTMLButtonElement>('[data-step]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.step);
        sfx.playTap();
        if (checkedSteps.has(idx)) checkedSteps.delete(idx);
        else checkedSteps.add(idx);
        render();
      });
    });

    container
      .querySelector<HTMLInputElement>('[data-action="single-toggle"]')
      ?.addEventListener('change', (e) => {
        singlePointerMode = (e.target as HTMLInputElement).checked;
        sfx.playTap();
        render();
      });

    container.querySelector('[data-action="single-ignite"]')?.addEventListener('click', () => {
      finishIgnition();
    });

    container.querySelector('[data-action="launch-arena1"]')?.addEventListener('click', () => {
      sfx.playTap();
      ctx.openArena(1);
    });

    const bindPad = (selector: string, setter: (v: boolean) => void) => {
      const pad = container.querySelector<HTMLButtonElement>(selector);
      if (!pad) return;
      const onDown = (e: Event) => {
        e.preventDefault();
        if (pad.disabled) return;
        pad.classList.add('holding');
        setter(true);
        sfx.playTap();
        startHoldLoop();
      };
      const onUp = () => {
        pad.classList.remove('holding');
        setter(false);
      };
      pad.addEventListener('pointerdown', onDown);
      pad.addEventListener('pointerup', onUp);
      pad.addEventListener('pointerleave', onUp);
      pad.addEventListener('pointercancel', onUp);
    };

    bindPad('[data-pad="violet"]', (v) => {
      violetHolding = v;
    });
    bindPad('[data-pad="coach"]', (v) => {
      coachHolding = v;
    });
  };

  render();

  return {
    destroy: () => {
      if (rafId !== null) cancelAnimationFrame(rafId);
      voiceEngine.stop();
    },
  };
}
