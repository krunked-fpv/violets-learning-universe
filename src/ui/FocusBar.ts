import { icon, petPortrait } from './icons';
import type { ArenaHostContext } from '../arenas/types';

export interface FocusStepSpec {
  id: string;
  label: string;
  done: boolean;
  unlocked: boolean;
}

export interface FocusBarOptions {
  title: string;
  steps?: FocusStepSpec[];
  activeStepId?: string;
  ctx: ArenaHostContext;
}

/**
 * Whisper-Quiet 1-on-1 Focus Mode top bar shared across every Arena Studio.
 * Left: [<- Sanctuary] | Center: sleek 3-Dot Progress Stepper | Right: [Audio] + [Active Pet Mini-Badge]
 */
export function renderFocusBar(opts: FocusBarOptions): string {
  const state = opts.ctx.getState();
  const pet =
    opts.ctx.cartridge.pets.find((p) => p.id === state.activePetId) ?? opts.ctx.cartridge.pets[0];

  const stepList = opts.steps ?? [];
  const hasSteps = stepList.length > 0;
  const centerHtml = hasSteps
      ? `
      <div class="focus-stepper" role="group" aria-label="${opts.title} Progress">
        ${stepList
          .map((step, i) => {
            const isCurrent = step.id === opts.activeStepId;
            const stateClass = isCurrent
              ? 'is-current'
              : step.done
                ? 'is-done'
                : step.unlocked
                  ? 'is-unlocked'
                  : 'is-locked';
            const disabledAttr = !step.unlocked && !step.done && !isCurrent ? 'disabled' : '';
            const connector =
              i < opts.steps!.length - 1
                ? `<span class="focus-step-line ${step.done ? 'is-done' : ''}" aria-hidden="true"></span>`
                : '';
            return `
              <button
                type="button"
                class="focus-step-dot ${stateClass}"
                data-focus-step="${step.id}"
                title="${step.label}"
                aria-label="Step ${i + 1}: ${step.label}${step.done ? ' (Completed)' : !step.unlocked ? ' (Locked)' : ''}"
                aria-current="${isCurrent ? 'step' : 'false'}"
                ${disabledAttr}
              >
                <span class="focus-dot-core">
                  ${step.done && !isCurrent ? icon('check', 12) : !step.unlocked && !isCurrent ? icon('lock', 11) : `<span class="focus-dot-pip"></span>`}
                </span>
              </button>
              ${connector}
            `;
          })
          .join('')}
      </div>
    `
      : `<div class="focus-title-pill">${opts.title}</div>`;

  return `
    <header class="focus-bar">
      <button type="button" class="focus-back-btn" data-action="close">
        ${icon('back', 16)}
        <span>Sanctuary</span>
      </button>

      <div class="focus-center">
        ${centerHtml}
        ${hasSteps ? `<div class="focus-sub-caption">${opts.title}</div>` : ''}
      </div>

      <div class="focus-right">
        <button
          type="button"
          class="focus-icon-btn"
          data-action="focus-toggle-sfx"
          aria-label="${state.sfxMuted ? 'Unmute Audio' : 'Mute Audio'}"
          title="${state.sfxMuted ? 'Unmute Audio' : 'Mute Audio'}"
        >
          ${icon(state.sfxMuted ? 'volumeOff' : 'volume', 17)}
        </button>
        <div class="focus-pet-badge" title="Active Companion: ${pet?.name ?? 'Pip'}">
          <span class="focus-pet-dot" style="background:${pet?.accentColor ?? '#f9a8d4'}"></span>
          ${petPortrait(pet?.id ?? 'pip', 24)}
          <span>${pet?.name ?? 'Pip'}</span>
        </div>
      </div>
    </header>
  `;
}
