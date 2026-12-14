import { sfx } from '../audio/sfx';
import type { UniverseState } from '../state/storage';
import type { WeeklyCartridge } from '../weeks/types';

export interface TopHudCallbacks {
  cartridge: WeeklyCartridge;
  getState: () => UniverseState;
  getActiveArena: () => number | null;
  onToggleSky: () => void;
  onToggleSfx: () => void;
  onResetDaily: () => void;
  onOpenShop: () => void;
  onOpenParentHub: (tab: 'signoff' | 'sync') => void;
  onSelectArena: (arenaIndex: number) => void;
  onResetCamera: () => void;
}

export class TopHudController {
  private topBarEl: HTMLElement;
  private dockEl: HTMLElement;
  private spiritPillEl: HTMLElement;
  private bannerEl: HTMLElement;
  private cb: TopHudCallbacks;

  private sprintDurationMin = 10;
  private sprintRemainingSec = 600;
  private sprintRunning = false;
  private sprintInterval: number | null = null;
  private resetArmed = false;
  private resetArmTimeout: number | null = null;
  private spiritExpanded = false;

  constructor(
    elements: {
      topBarEl: HTMLElement;
      dockEl: HTMLElement;
      spiritPillEl: HTMLElement;
      bannerEl: HTMLElement;
    },
    cb: TopHudCallbacks,
  ) {
    this.topBarEl = elements.topBarEl;
    this.dockEl = elements.dockEl;
    this.spiritPillEl = elements.spiritPillEl;
    this.bannerEl = elements.bannerEl;
    this.cb = cb;
    this.render();
  }

  private formatClock(sec: number): string {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${m}:${String(s).padStart(2, '0')}`;
  }

  private stopSprint(): void {
    if (this.sprintInterval !== null) {
      window.clearInterval(this.sprintInterval);
      this.sprintInterval = null;
    }
    this.sprintRunning = false;
  }

  public render(): void {
    const state = this.cb.getState();
    const activeArena = this.cb.getActiveArena();
    const stars = state.completedArenas.length;

    // 1) Sticky Compact Top HUD Bar
    this.topBarEl.innerHTML = `
      <div class="hud-brand" data-action="reset-cam" title="Center Island View">
        <span class="hud-logo">✨</span>
        <span class="hud-title">Violet's Universe</span>
      </div>

      <div class="hud-stats">
        <span class="hud-pill pill-gems" title="Permanent Voxel Gems">💎 <strong>${state.gems}</strong></span>
        <span class="hud-pill pill-stars" title="Weekly Arena Stars">⭐ <strong>${stars}/5</strong></span>
      </div>

      <div class="hud-sprint" aria-label="Sprint Timer">
        <select class="sprint-select" data-action="sprint-preset" aria-label="Sprint Duration">
          ${[10, 5, 15, 3]
            .map(
              (m) =>
                `<option value="${m}" ${this.sprintDurationMin === m ? 'selected' : ''}>${m}m</option>`,
            )
            .join('')}
        </select>
        <button type="button" class="hud-btn sprint-toggle ${this.sprintRunning ? 'running' : ''}" data-action="sprint-toggle">
          ${this.sprintRunning ? '⏸' : '▶'} <span data-role="sprint-clock">${this.formatClock(this.sprintRemainingSec)}</span>
        </button>
      </div>

      <div class="hud-actions">
        <button type="button" class="hud-btn" data-action="toggle-sky" title="Switch Sky Mode">
          ${state.skyMode === 'day' ? '☀️ Day' : '🌌 Aurora'}
        </button>
        <button type="button" class="hud-btn" data-action="toggle-sfx" title="Toggle Sound Effects">
          ${state.sfxMuted ? '🔇 Mute' : '🔊 SFX'}
        </button>
        <button type="button" class="hud-btn ${this.resetArmed ? 'btn-armed' : ''}" data-action="reset-daily" title="Clear daily practice boards while keeping Gems, Pets, Decor, Stars & Sign-Offs">
          ${this.resetArmed ? 'Tap Again? 🔄' : '🔄 Reset Daily'}
        </button>
        <button type="button" class="hud-btn btn-shop" data-action="open-shop">🛍️ Sanctuary Shop</button>
        <button type="button" class="hud-btn" data-action="open-sync">🔁 Sync</button>
        <button type="button" class="hud-btn btn-parent" data-action="open-parent">🏡 Parent Hub</button>
      </div>
    `;

    // 2) Spirit Week Schedule Pill (compact collapsible floating badge)
    this.spiritPillEl.innerHTML = `
      <button type="button" class="spirit-pill-toggle" data-action="toggle-spirit">
        <span>❄️ Spirit Week &amp; ${this.cb.cartridge.selFocus.word}</span>
        <span>${this.spiritExpanded ? '▲' : '▼'}</span>
      </button>
      ${
        this.spiritExpanded
          ? `
        <div class="spirit-dropdown">
          <div class="spirit-sel-line"><strong>${this.cb.cartridge.selFocus.word}:</strong> ${this.cb.cartridge.selFocus.definition}</div>
          <ul class="spirit-list">
            ${this.cb.cartridge.spiritWeek
              .map(
                (d) =>
                  `<li><strong>${d.day}:</strong> ${d.theme}${d.note ? ` <em>(${d.note})</em>` : ''}</li>`,
              )
              .join('')}
          </ul>
        </div>
      `
          : ''
      }
    `;

    // 3) 5/5 Arena Stars Crown Celebration Banner
    if (stars >= 5) {
      this.bannerEl.hidden = false;
      this.bannerEl.innerHTML = `
        <div class="crown-celebration-banner">
          👑 <strong>FROSTCRYSTAL CROWN IGNITED!</strong> 30+ Minutes of Free Creative Time Unlocked! 🎉
        </div>
      `;
    } else {
      this.bannerEl.hidden = true;
      this.bannerEl.innerHTML = '';
    }

    // 4) Accessible Bottom Crystal Landmark Dock (1-tap access on tablets & desktop)
    const dockItems = [
      { idx: 0, icon: '✨', label: '0. Beacon', done: state.readyCheckDone, spotlight: !state.readyCheckDone },
      { idx: 1, icon: '⚒️', label: '1. Spelling', done: state.completedArenas.includes(1), spotlight: state.readyCheckDone && !state.completedArenas.includes(1) },
      { idx: 2, icon: '🕰️', label: '2. Time & Coins', done: state.completedArenas.includes(2), spotlight: false },
      { idx: 3, icon: '⛏️', label: '3. Math Boss', done: state.completedArenas.includes(3), spotlight: false },
      { idx: 4, icon: '🦋', label: '4. Insects', done: state.completedArenas.includes(4), spotlight: false },
      { idx: 5, icon: '🎨', label: '5. Read & Art', done: state.completedArenas.includes(5), spotlight: false },
    ];

    this.dockEl.innerHTML = dockItems
      .map(
        (item) => `
      <button type="button" class="dock-pill ${item.done ? 'done' : ''} ${item.spotlight ? 'spotlight' : ''} ${activeArena === item.idx ? 'active' : ''}" data-dock-arena="${item.idx}">
        <span class="dock-icon">${item.icon}</span>
        <span class="dock-label">${item.label}</span>
        ${item.done ? `<span class="dock-star">⭐</span>` : ''}
      </button>
    `,
      )
      .join('');

    this.wireEvents();
  }

  private wireEvents(): void {
    this.topBarEl.querySelector('[data-action="reset-cam"]')?.addEventListener('click', () => {
      sfx.playTap();
      this.cb.onResetCamera();
    });

    this.topBarEl
      .querySelector<HTMLSelectElement>('[data-action="sprint-preset"]')
      ?.addEventListener('change', (e) => {
        const mins = Number((e.target as HTMLSelectElement).value);
        this.stopSprint();
        this.sprintDurationMin = mins;
        this.sprintRemainingSec = mins * 60;
        sfx.playTap();
        this.render();
      });

    this.topBarEl.querySelector('[data-action="sprint-toggle"]')?.addEventListener('click', () => {
      sfx.playTap();
      if (this.sprintRunning) {
        this.stopSprint();
      } else {
        if (this.sprintRemainingSec <= 0) {
          this.sprintRemainingSec = this.sprintDurationMin * 60;
        }
        this.sprintRunning = true;
        this.sprintInterval = window.setInterval(() => {
          if (this.sprintRemainingSec > 0) {
            this.sprintRemainingSec--;
            const clock = this.topBarEl.querySelector('[data-role="sprint-clock"]');
            if (clock) clock.textContent = this.formatClock(this.sprintRemainingSec);
          } else {
            this.stopSprint();
            sfx.playStarFanfare();
            this.render();
          }
        }, 1000);
      }
      this.render();
    });

    this.topBarEl.querySelector('[data-action="toggle-sky"]')?.addEventListener('click', () => {
      sfx.playTap();
      this.cb.onToggleSky();
    });

    this.topBarEl.querySelector('[data-action="toggle-sfx"]')?.addEventListener('click', () => {
      this.cb.onToggleSfx();
    });

    this.topBarEl.querySelector('[data-action="reset-daily"]')?.addEventListener('click', () => {
      if (!this.resetArmed) {
        this.resetArmed = true;
        sfx.playTap();
        if (this.resetArmTimeout !== null) window.clearTimeout(this.resetArmTimeout);
        this.resetArmTimeout = window.setTimeout(() => {
          this.resetArmed = false;
          this.render();
        }, 4200);
        this.render();
        return;
      }
      this.resetArmed = false;
      if (this.resetArmTimeout !== null) window.clearTimeout(this.resetArmTimeout);
      sfx.playSparkle();
      this.cb.onResetDaily();
    });

    this.topBarEl.querySelector('[data-action="open-shop"]')?.addEventListener('click', () => {
      sfx.playTap();
      this.cb.onOpenShop();
    });

    this.topBarEl.querySelector('[data-action="open-sync"]')?.addEventListener('click', () => {
      sfx.playTap();
      this.cb.onOpenParentHub('sync');
    });

    this.topBarEl.querySelector('[data-action="open-parent"]')?.addEventListener('click', () => {
      sfx.playTap();
      this.cb.onOpenParentHub('signoff');
    });

    this.spiritPillEl.querySelector('[data-action="toggle-spirit"]')?.addEventListener('click', () => {
      this.spiritExpanded = !this.spiritExpanded;
      sfx.playTap();
      this.render();
    });

    this.dockEl.querySelectorAll<HTMLButtonElement>('[data-dock-arena]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.dockArena);
        sfx.playTap();
        this.cb.onSelectArena(idx);
      });
    });
  }

  public destroy(): void {
    this.stopSprint();
    if (this.resetArmTimeout !== null) window.clearTimeout(this.resetArmTimeout);
  }
}
