import { sfx } from '../audio/sfx';
import type { UniverseState } from '../state/storage';
import { CHAPTER_REGISTRY } from '../weeks/registry';
import { EVENT_OVERLAY_LABELS } from '../weeks/types';
import { icon } from './icons';

export interface ChaptersDrawerCallbacks {
  getState: () => UniverseState;
  onSelectChapter: (weekId: string) => void;
  onClose: () => void;
}

/**
 * Nintendo-Switch-Style Expansive Weekly Cartridge Shelf
 */
export function mountChaptersDrawer(
  container: HTMLElement,
  cb: ChaptersDrawerCallbacks,
): void {
  const render = () => {
    const state = cb.getState();

    container.innerHTML = `
      <div class="glass-modal chapters-modal">
        <div class="modal-header">
          <div>
            <div class="modal-kicker">WEEKLY CARTRIDGE SHELF</div>
            <h2>Chapters</h2>
          </div>
          <button type="button" class="glass-icon-close" data-action="close" aria-label="Close">
            ${icon('close', 18)}
          </button>
        </div>

        <p class="muted-note">
          Each school week brings a fresh Chapter cartridge. Your Gems, Companion Pets, 3D Builds, and Trophies stay with you across every chapter.
        </p>

        <div class="cartridge-shelf-grid">
          ${CHAPTER_REGISTRY.map((entry) => {
            const isActive = state.weekId === entry.weekId && entry.status === 'active';
            const isCompleted = state.completedChapters.includes(entry.weekId);
            const isLocked = entry.status === 'coming-soon';
            const progress = isActive ? state : state.chapterProgress[entry.weekId];
            const earnedStars = progress?.completedArenas.length ?? (isCompleted ? 5 : 0);
            const overlay = progress?.eventOverlay ?? entry.cartridge?.eventOverlay;
            const banner = progress?.calendarBanner ?? entry.cartridge?.calendarBanner;

            const starsRow = Array.from({ length: 5 }, (_, i) =>
              icon(i < earnedStars ? 'starFilled' : 'star', 15, i < earnedStars ? 'icon-gold' : 'icon-dim'),
            ).join('');

            return `
              <article class="cartridge-card ${isActive ? 'is-active' : ''} ${isLocked ? 'is-locked' : ''}" style="--cartridge-accent:${entry.themeAccent};">
                <div class="cartridge-spine">
                  <span class="cartridge-ch-pill">Chapter ${entry.chapterNumber}</span>
                  <span class="cartridge-date">${entry.dateRange}</span>
                </div>

                <div class="cartridge-hero">
                  <div class="cartridge-emblem">
                    ${icon(isLocked ? 'lock' : isCompleted ? 'crown' : 'snowflake', 26)}
                  </div>
                  <div>
                    <h3 class="cartridge-title">${entry.chapterTitle}</h3>
                    <div class="cartridge-trophy-row">
                      ${icon('trophy', 13, isCompleted ? 'icon-gold' : 'icon-dim')}
                      <span>${isCompleted ? `Trophy Earned: ${entry.rewardTrophyName}` : `Trophy: ${entry.rewardTrophyName}`}</span>
                    </div>
                  </div>
                </div>

                ${banner ? `<p class="cartridge-preview-note" data-calendar-banner></p>` : ''}
                ${overlay ? `<span class="skill-chip">${EVENT_OVERLAY_LABELS[overlay]}</span>` : ''}
                <div class="cartridge-stars-row" aria-label="${earnedStars} of 5 stars earned">
                  <div class="cartridge-stars-icons">${starsRow}</div>
                  <span class="tabular-num"><strong>${earnedStars}/5</strong> Stars</span>
                </div>

                ${
                  entry.previewNote
                    ? `<p class="cartridge-preview-note">${entry.previewNote}</p>`
                    : ''
                }

                <div class="cartridge-skills">
                  ${entry.skills.map((sk) => `<span class="skill-chip">${sk}</span>`).join('')}
                </div>

                <div class="cartridge-foot">
                  ${
                    isLocked
                      ? `<span class="cartridge-coming-pill">${icon('lock', 13)} Coming Soon</span>`
                      : isActive
                        ? `<button type="button" class="pill-btn primary" data-action="close">${icon('check', 15)} Active Chapter</button>`
                        : `<button type="button" class="pill-btn gold" data-select-chapter="${entry.weekId}">${icon('play', 15)} Switch to Chapter</button>`
                  }
                </div>
              </article>
            `;
          }).join('')}
        </div>
      </div>
    `;

    container.querySelectorAll<HTMLElement>('.cartridge-card').forEach((card, index) => {
      const entry = CHAPTER_REGISTRY[index];
      const banner = card.querySelector('[data-calendar-banner]');
      if (banner) banner.textContent = (state.weekId === entry.weekId ? state : state.chapterProgress[entry.weekId])
        ?.calendarBanner ?? entry.cartridge?.calendarBanner ?? '';
    });

    container.querySelectorAll('[data-action="close"]').forEach((btn) => {
      btn.addEventListener('click', () => {
        sfx.playTap();
        cb.onClose();
      });
    });

    container.querySelectorAll<HTMLButtonElement>('[data-select-chapter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const weekId = btn.dataset.selectChapter;
        if (!weekId) return;
        sfx.playSparkle();
        cb.onSelectChapter(weekId);
        render();
      });
    });
  };

  render();
}
