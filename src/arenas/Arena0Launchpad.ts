import { sfx } from '../audio/sfx';
import { voiceEngine } from '../audio/voiceEngine';
import type { ArenaHostContext, MountedArena } from './types';

/**
 * Arena 0 — Co-Op Beacon Launchpad
 * - Daily Sparkle Affirmation with spoken Read-Aloud button (+15 Gems)
 * - December Integrity Spark Card
 * - 3-Step Champion Check
 * - Dual-Thumb Co-Op Ignition (1.5s hold) + accessible 1-click Keyboard/Mouse Ignite toggle -> +50 Gems & spotlight Arena 1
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
      <div class="arena-shell arena-beacon">
        <div class="arena-header">
          <div>
            <div class="arena-kicker">CO-OP BEACON LAUNCHPAD • ${cartridge.title}</div>
            <h2>✨ Power Up the Frostcrystal Beacon!</h2>
          </div>
          <button type="button" class="pill-btn secondary" data-action="close">Return to Island</button>
        </div>

        <div class="beacon-grid">
          <section class="glass-card affirmation-card">
            <div class="card-tag">💖 DAILY SPARKLE AFFIRMATION</div>
            <blockquote class="affirmation-quote">“${cartridge.affirmation}”</blockquote>
            <div class="row-actions">
              <button type="button" class="big-btn primary" data-action="read-affirmation">
                🔊 Read Aloud Together ${state.affirmationClaimed ? '✓ (+15 Claimed)' : '(+15 Gems)'}
              </button>
            </div>
          </section>

          <section class="glass-card integrity-card">
            <div class="card-tag">🌟 DECEMBER SPARK: ${cartridge.selFocus.word.toUpperCase()}</div>
            <p class="integrity-def"><strong>${cartridge.selFocus.word}:</strong> ${cartridge.selFocus.definition}</p>
            <p class="muted-note">${cartridge.selFocus.sparkPrompt}</p>
          </section>
        </div>

        <section class="glass-card champion-check-card">
          <div class="card-tag">✅ 3-STEP CHAMPION CHECK</div>
          <div class="check-steps">
            ${cartridge.championCheckSteps
              .map(
                (step, i) => `
              <button type="button" class="check-step-btn ${checkedSteps.has(i) ? 'checked' : ''}" data-step="${i}">
                <span class="step-num">${checkedSteps.has(i) ? '✓' : i + 1}</span>
                <span>${step}</span>
              </button>
            `,
              )
              .join('')}
          </div>
        </section>

        <section class="glass-card coop-ignition-card ${allStepsChecked ? 'ready' : 'locked'}">
          <div class="coop-top-row">
            <div>
              <div class="card-tag">🚀 DUAL-THUMB CO-OP IGNITION</div>
              <p class="muted-note">
                ${
                  ignited
                    ? 'Beacon Ignited! Crystal Anvil Forge (Arena 1) is spotlighted and ready!'
                    : allStepsChecked
                      ? 'Hold BOTH Crystal Pads together for 1.5 seconds — or switch on single-click mode below!'
                      : 'Tap all 3 Champion Check steps above to unlock the Co-Op Ignition Pads.'
                }
              </p>
            </div>
            <label class="toggle-chip">
              <input type="checkbox" data-action="single-toggle" ${singlePointerMode ? 'checked' : ''} />
              <span>Keyboard / Mouse Ignite</span>
            </label>
          </div>

          <div class="ignition-meter-wrap">
            <div class="ignition-meter-bar" data-role="meter" style="width:${ignited ? 100 : 0}%"></div>
          </div>

          ${
            ignited
              ? `
            <div class="ignited-banner">
              <span>⚡ Beacon Online! (+50 Voxel Gems)</span>
              <button type="button" class="big-btn gold" data-action="launch-arena1">
                ⚒️ Launch Arena 1: Crystal Anvil Forge →
              </button>
            </div>
          `
              : singlePointerMode
                ? `
            <div class="single-ignite-wrap">
              <button type="button" class="big-btn primary mega-ignite" data-action="single-ignite" ${allStepsChecked ? '' : 'disabled'}>
                ✨ Ignite Island Beacon Together! (+50 Gems)
              </button>
            </div>
          `
                : `
            <div class="dual-pad-row">
              <button type="button" class="crystal-pad pad-violet" data-pad="violet" ${allStepsChecked ? '' : 'disabled'}>
                <span class="pad-icon">💜</span>
                <strong>Violet's Crystal Pad</strong>
                <small>Press & Hold</small>
              </button>
              <div class="pad-spark" data-role="spark-status">⚡</div>
              <button type="button" class="crystal-pad pad-coach" data-pad="coach" ${allStepsChecked ? '' : 'disabled'}>
                <span class="pad-icon">🌟</span>
                <strong>Coach's Crystal Pad</strong>
                <small>Press & Hold</small>
              </button>
            </div>
          `
          }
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
    ctx.toast('Beacon Ignited! +50 Voxel Gems! Arena 1 Spotlighted!', 'gold');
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
        spark.textContent = violetHolding && coachHolding ? `${pct}% ⚡` : '⚡';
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

    container.querySelector('[data-action="read-affirmation"]')?.addEventListener('click', () => {
      sfx.playSparkle();
      voiceEngine.speak(cartridge.affirmation, { rate: 0.9 });
      if (!ctx.getState().affirmationClaimed) {
        ctx.updateState((s) => ({ ...s, affirmationClaimed: true }));
        ctx.awardGems(15, 'Daily Sparkle Affirmation');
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
