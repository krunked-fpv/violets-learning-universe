import { sfx } from '../audio/sfx';
import type { UniverseState } from '../state/storage';
import type { WeeklyCartridge } from '../weeks/types';
import { icon, type IconName } from './icons';

export interface QuestDrawerCallbacks {
  cartridge: WeeklyCartridge;
  getState: () => UniverseState;
  onSelectArena: (arenaIndex: number) => void;
  onClose: () => void;
}

interface QuestCardDef {
  arenaIndex: number;
  title: string;
  subtitle: string;
  iconName: IconName;
  accent: string;
  done: boolean;
  progressText: string;
}

export function mountQuestDrawer(
  container: HTMLElement,
  cb: QuestDrawerCallbacks,
): void {
  const render = () => {
    const state = cb.getState();
    const { cartridge } = cb;
    const db = state.dailyBoards;
    const stars = state.completedArenas.length;

    const quests: QuestCardDef[] = [
      {
        arenaIndex: 0,
        title: 'Beacon Launchpad',
        subtitle: 'Affirmation & Co-Op Check',
        iconName: 'sparkle',
        accent: '#f472b6',
        done: state.readyCheckDone,
        progressText: state.readyCheckDone ? 'Online' : 'Start Here',
      },
      {
        arenaIndex: 1,
        title: 'Crystal Anvil Forge',
        subtitle: '/aw/ Spelling Studio',
        iconName: 'anvil',
        accent: '#c084fc',
        done: state.completedArenas.includes(1),
        progressText: state.completedArenas.includes(1)
          ? 'Star Earned'
          : `${[db.arena1.soundboardTapped.length >= cartridge.spellingWords.length, db.arena1.sorterDone, db.arena1.forgeDone].filter(Boolean).length}/3 stages`,
      },
      {
        arenaIndex: 2,
        title: 'Frost-Clock & Market',
        subtitle: 'Analog Time & Coins',
        iconName: 'clock',
        accent: '#fbbf24',
        done: state.completedArenas.includes(2),
        progressText: state.completedArenas.includes(2)
          ? 'Star Earned'
          : `${[db.arena2.clockDone, db.arena2.coinsDone].filter(Boolean).length}/2 stages`,
      },
      {
        arenaIndex: 3,
        title: 'Number-Block Quarry',
        subtitle: '+6 Facts & Expanded Math',
        iconName: 'pickaxe',
        accent: '#38bdf8',
        done: state.completedArenas.includes(3),
        progressText: state.completedArenas.includes(3)
          ? 'Star Earned'
          : `${[db.arena3.flashcardsDone, db.arena3.expandedDone, db.arena3.numberLineDone].filter(Boolean).length}/3 stages`,
      },
      {
        arenaIndex: 4,
        title: 'Insect Snow-Dome',
        subtitle: 'Grammar, Insects & Move',
        iconName: 'bug',
        accent: '#34d399',
        done: state.completedArenas.includes(4),
        progressText: state.completedArenas.includes(4)
          ? 'Star Earned'
          : `${[db.arena4.grammarDone, db.arena4.insectDone, db.arena4.movementDone].filter(Boolean).length}/3 stages`,
      },
      {
        arenaIndex: 5,
        title: 'Cozy Cabin Studio',
        subtitle: 'Reading, Writing & Mosaic',
        iconName: 'book',
        accent: '#f472b6',
        done: state.completedArenas.includes(5),
        progressText: state.completedArenas.includes(5)
          ? 'Star Earned'
          : `${[db.arena5.readingDone, db.arena5.writingDone, db.arena5.easelDone].filter(Boolean).length}/3 stages`,
      },
    ];

    const nextQuest =
      !state.readyCheckDone
        ? quests[0]
        : quests.slice(1).find((q) => !q.done) ?? quests[1];

    container.innerHTML = `
      <div class="glass-modal quest-modal">
        <div class="modal-header">
          <div>
            <div class="modal-kicker">CHAPTER ${cartridge.chapterNumber} &middot; ${cartridge.dateRange.toUpperCase()}</div>
            <h2>${cartridge.chapterTitle}</h2>
          </div>
          <div class="modal-header-right">
            <span class="glass-stat-pill">
              ${icon('starFilled', 14, 'icon-gold')}
              <span class="tabular-num"><strong>${stars} / 5</strong> Stars</span>
            </span>
            <button type="button" class="glass-icon-close" data-action="close" aria-label="Close">
              ${icon('close', 18)}
            </button>
          </div>
        </div>

        <div class="quest-hero-strip">
          <div class="quest-hero-copy">
            <div class="quest-hero-label">Up Next</div>
            <strong>${nextQuest.title}</strong>
            <span>${nextQuest.subtitle} &middot; Earn Gems &amp; +10 Build Blocks per stage</span>
          </div>
          <button type="button" class="big-btn primary" data-launch-arena="${nextQuest.arenaIndex}">
            ${icon('play', 16)}
            <span>${!state.readyCheckDone ? 'Start Beacon Check' : `Continue: ${nextQuest.title}`}</span>
          </button>
        </div>

        <div class="quest-grid">
          ${quests
            .map(
              (q) => `
            <button
              type="button"
              class="quest-card ${q.done ? 'is-done' : ''} ${q.arenaIndex === nextQuest.arenaIndex ? 'is-next' : ''}"
              data-launch-arena="${q.arenaIndex}"
            >
              <div class="quest-card-top">
                <span class="quest-icon-badge" style="--badge-accent:${q.accent};">
                  ${icon(q.iconName, 19)}
                </span>
                <span class="quest-status-pill ${q.done ? 'done' : ''}">
                  ${q.done ? icon('starFilled', 12, 'icon-gold') : ''}
                  <span>${q.progressText}</span>
                </span>
              </div>
              <div class="quest-card-title">${q.title}</div>
              <div class="quest-card-sub">${q.subtitle}</div>
            </button>
          `,
            )
            .join('')}
        </div>

        <section class="glass-subcard spirit-inline-card">
          <div class="spirit-inline-head">
            <span class="card-tag">${icon('snowflake', 14)} SPIRIT WEEK &amp; ${cartridge.selFocus.word.toUpperCase()}</span>
            <span class="spirit-def-inline"><strong>${cartridge.selFocus.word}:</strong> ${cartridge.selFocus.definition}</span>
          </div>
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

    container.querySelector('[data-action="close"]')?.addEventListener('click', () => {
      sfx.playTap();
      cb.onClose();
    });

    container.querySelectorAll<HTMLButtonElement>('[data-launch-arena]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.launchArena);
        sfx.playTap();
        cb.onSelectArena(idx);
      });
    });
  };

  render();
}
