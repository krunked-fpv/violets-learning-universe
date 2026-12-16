import { sfx } from '../audio/sfx';
import type { UniverseState } from '../state/storage';
import type { WeeklyCartridge } from '../weeks/types';
import type { CameraGear } from '../world/voxelEngine';
import { BUILD_PALETTE, crownLocked } from '../world/buildTerrace';
import { BLUEPRINTS, BUILD_PLAN_IDS, type BuildPlanId } from '../world/blueprints';
import { captureFocusSelector, restoreFocusSelector } from './focusChrome';
import { icon } from './icons';

export interface TopHudCallbacks {
  getCartridge: () => WeeklyCartridge;
  getState: () => UniverseState;
  getBuildState: () => {
    active: boolean;
    selectedSlot: number;
    tool: 'place' | 'mine';
    canUndo: boolean;
    placedCount: number;
    /** Pass 5B Builder's Wing: Free Build or the active Ghost Blueprint. */
    plan?: BuildPlanId;
    planProgress?: { filled: number; total: number } | null;
    completedPlans?: readonly string[];
    /** Warm homework-fuel nudge (out of blocks with a blueprint unfinished). */
    fuelNudge?: { text: string } | null;
  };
  getGear?: () => CameraGear | null;
  onExplore?: () => void;
  onHome?: () => void;
  onPerspective?: () => void;
  onToggleSky: () => void;
  onToggleSfx: () => void;
  onOpenQuests: () => void;
  onToggleBuild: () => void;
  onSelectBuildSlot: (slotIndex: number) => void;
  onSetBuildTool: (tool: 'place' | 'mine') => void;
  onUndoBuild: () => void;
  onClearBuild: () => void;
  onSelectBuildPlan?: (plan: BuildPlanId) => void;
  onFuelNudge?: () => void;
  onOpenShop: () => void;
  onOpenChapters: () => void;
  onOpenSettings: () => void;
}

/**
 * Apple / visionOS Flattened Floating Glass HUD + 4-Action Dock / Build Hotbar
 * - Top-Left Capsule: Violet's Universe · Ch. 1 · Frostcrystal Winter (opens Chapters)
 * - Top-Center: COMPLETELY EMPTY (sky & island breathe)
 * - Top-Right Capsule: Gems | Stars | Day/Aurora | Audio | Settings Gear
 * - Bottom Dock: 4 clean actions (Play Quest, Build, Sanctuary, Chapters)
 *   OR seven starter blocks and three Crown slots while Build Mode is active.
 */
export class TopHudController {
  private topBarEl: HTMLElement;
  private dockEl: HTMLElement;
  private bannerEl: HTMLElement;
  private cb: TopHudCallbacks;
  private stuck = false;
  private clearArmed = false;
  private clearArmTimer: number | null = null;

  constructor(
    elements: {
      topBarEl: HTMLElement;
      dockEl: HTMLElement;
      bannerEl: HTMLElement;
    },
    cb: TopHudCallbacks,
  ) {
    this.topBarEl = elements.topBarEl;
    this.dockEl = elements.dockEl;
    this.bannerEl = elements.bannerEl;
    this.cb = cb;
    this.render();
  }

  public setStuck(stuck: boolean): void {
    this.stuck = stuck;
    this.topBarEl.querySelector('.home-warp-btn')?.classList.toggle('home-stuck-pulse', stuck);
    const hint = this.topBarEl.querySelector<HTMLElement>('.home-stuck-hint');
    if (hint) hint.hidden = !stuck;
  }

  public render(): void {
    const state = this.cb.getState();
    const cartridge = this.cb.getCartridge();
    const build = this.cb.getBuildState();
    const stars = state.completedArenas.length;

    // Every render rebuilds the chrome, so carry keyboard focus across to the matching control
    const topFocus = captureFocusSelector(this.topBarEl);
    const dockFocus = captureFocusSelector(this.dockEl);

    // 1) Quiet Floating Top Glass Capsules (Top-Left + Empty Center + Top-Right)
    const gear = this.cb.getGear?.();
    const explore = gear === 'explore-3p' || gear === 'explore-1p';
    this.topBarEl.innerHTML = `
      <button
        type="button"
        class="glass-capsule hud-brand-capsule"
        data-action="open-chapters"
        title="Open Chapters Shelf"
        aria-label="Violet's Universe, Chapter ${cartridge.chapterNumber}: ${cartridge.chapterTitle}. Open Chapters shelf"
      >
        <span class="brand-mark">${icon('sparkle', 16)}</span>
        <span class="brand-name">Violet's Universe</span>
        <span class="capsule-sep" aria-hidden="true"></span>
        <span class="brand-chapter">Ch. ${cartridge.chapterNumber} &middot; ${cartridge.chapterTitle}</span>
      </button>

      ${gear ? `<div class="glass-capsule travel-gear">
        <button data-action="explore" title="Change view (M)">${build.active ? explore ? 'Top-Down' : 'Walk Inside' : explore ? 'Sky-Map' : 'Explore'} <kbd>M</kbd></button>
        ${explore ? `<button data-action="perspective" title="Switch perspective (V)">${gear === 'explore-1p' ? 'Follow' : 'Cozy Walk'} <kbd>V</kbd></button>` : ''}
      </div>` : ''}
      <div class="hud-center-spacer" aria-hidden="true"></div>

      <div class="glass-capsule hud-utility-capsule" role="toolbar" aria-label="Sanctuary Status and Controls">
        <div class="hud-metric metric-gems" role="img" title="Permanent Voxel Gems" aria-label="${state.gems} Gems">
          ${icon('gem', 16, 'icon-amethyst')}
          <span class="tabular-num num-mono">${state.gems}</span>
        </div>
        <div class="hud-metric metric-stars" role="img" title="Chapter Stars" aria-label="${stars} of 5 Chapter Stars">
          ${icon('starFilled', 16, 'icon-gold')}
          <span class="tabular-num num-mono">${stars}/5</span>
        </div>
        <span class="capsule-divider" aria-hidden="true"></span>
        ${explore || gear === 'build' || gear === 'gods-eye' ? `<div class="home-control">
          <button type="button" class="home-warp-btn" data-action="home"
            title="Stuck? Warp to Sanctuary Plaza (H)" aria-label="Stuck? Warp to Sanctuary Plaza (H)">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor"
              stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M2 12 11 4l9 8M4.5 10v10h5v-6h3v6h5V10"/>
              <path d="m20 1 1 3 3 1-3 1-1 3-1-3-3-1 3-1Z" fill="#ffe397" stroke="none"/>
            </svg>
            Home
          </button>
          <span class="home-stuck-hint" role="status" hidden>Stuck? Tap Home!</span>
        </div>` : ''}
        <button
          type="button"
          class="capsule-icon-btn"
          data-action="toggle-sky"
          aria-label="${state.skyMode === 'day' ? 'Switch to Aurora Sky' : 'Switch to Snow-Day Sky'}"
          title="${state.skyMode === 'day' ? 'Day Sky (L)' : 'Aurora Sky (L)'}"
        >
          ${icon(state.skyMode === 'day' ? 'sun' : 'moon', 20)}
        </button>
        <button
          type="button"
          class="capsule-icon-btn"
          data-action="toggle-sfx"
          aria-label="${state.sfxMuted ? 'Unmute Sound' : 'Mute Sound'}"
          title="${state.sfxMuted ? 'Muted' : 'Sound On'}"
        >
          ${icon(state.sfxMuted ? 'volumeOff' : 'volume', 20)}
        </button>
        <button
          type="button"
          class="capsule-icon-btn"
          data-action="open-settings"
          aria-label="Settings and Coach Radar"
          title="Settings & Coach"
        >
          ${icon('settings', 20)}
        </button>
      </div>
    `;

    // 2) Subtle 5/5 Crown Celebration Toast-Capsule (only when 5/5 earned, never crowds top-center)
    const appRoot = this.bannerEl.closest('#app');
    if (stars >= 5 && !build.active) {
      this.bannerEl.hidden = false;
      appRoot?.classList.add('has-crown-banner');
      this.bannerEl.innerHTML = `
        <div class="crown-glass-pill">
          ${icon('crown', 15, 'icon-gold')}
          <span>Frostcrystal Crown Ignited &middot; 30+ Min Free Creative Time Unlocked</span>
        </div>
      `;
    } else {
      this.bannerEl.hidden = true;
      appRoot?.classList.remove('has-crown-banner');
      this.bannerEl.innerHTML = '';
    }

    // 3) macOS / visionOS Floating Bottom Dock (4 Actions) OR Minecraft 2.0 Build Hotbar
    if (build.active) {
      this.dockEl.className = 'floating-dock build-hotbar';
      this.dockEl.setAttribute('aria-label', '3D Build Hotbar');
      const plan = build.plan ?? 'free';
      const done = build.completedPlans ?? [];
      const planLabel = plan === 'free' ? 'Free Build' : BLUEPRINTS[plan].label;
      const progress = build.planProgress;
      const statusHtml = build.fuelNudge
        ? `<button type="button" class="plan-fuel-nudge" data-build-action="fuel" aria-label="${build.fuelNudge.text}">
            <span class="pbn-face" aria-hidden="true">${icon('sparkle', 14, 'icon-gold')}</span>
            <span>${build.fuelNudge.text}</span>
          </button>`
        : progress
          ? `<span class="plan-progress tabular-num ${progress.filled >= progress.total ? 'is-complete' : ''}" role="status">
              ${progress.filled >= progress.total ? icon('check', 14, 'icon-gold') : icon('cube', 14, 'icon-amethyst')}
              <span>${planLabel} &middot; <strong>${progress.filled} / ${progress.total}</strong> blocks</span>
            </span>`
          : `<span class="plan-progress is-free" role="status">${icon('sparkle', 14, 'icon-amethyst')}<span>Builder’s Meadow &middot; Free Build</span></span>`;
      this.dockEl.innerHTML = `
        <div class="hotbar-plan-row">
          <div class="plan-pills" role="radiogroup" aria-label="Builder's Wing Blueprint">
            ${BUILD_PLAN_IDS.map((id) => {
              const label = id === 'free' ? 'Free Build' : BLUEPRINTS[id].short;
              const full = id === 'free' ? 'Free Build' : BLUEPRINTS[id].label;
              const badge = id !== 'free' && done.includes(id);
              return `
              <button type="button" class="plan-pill ${plan === id ? 'selected' : ''} ${badge ? 'has-badge' : ''}" data-build-plan="${id}" role="radio" aria-checked="${plan === id ? 'true' : 'false'}" aria-label="${full}${badge ? ' (completed)' : ''}" title="${full}">
                ${badge ? icon('starFilled', 12, 'icon-gold') : ''}
                <span>${label}${state.savedBuilds[id]?.length ? ' · Saved' : ''}</span>
              </button>`;
            }).join('')}
          </div>
          ${statusHtml}
        </div>

        <div class="hotbar-top-row">
          <div class="hotbar-inventory" title="Blocks Available to Place">
            ${icon('cube', 15, 'icon-amethyst')}
            <span class="tabular-num"><strong>${state.blockInventory}</strong> Blocks</span>
          </div>

          <div class="hotbar-tool-seg" role="group" aria-label="Build Tool">
            <button type="button" class="seg-btn ${build.tool === 'place' ? 'active' : ''}" data-build-tool="place" aria-pressed="${build.tool === 'place'}">
              ${icon('cube', 16)}
              <span>Place</span>
            </button>
            <button type="button" class="seg-btn ${build.tool === 'mine' ? 'active' : ''}" data-build-tool="mine" aria-pressed="${build.tool === 'mine'}">
              ${icon('pickaxe', 16)}
              <span>Mine</span>
            </button>
          </div>

          <div class="hotbar-actions">
            <button type="button" class="hotbar-util-btn" data-build-action="undo" title="Undo (Ctrl+Z)" aria-label="Undo last block" ${build.canUndo ? '' : 'disabled'}>
              ${icon('undo', 17)}
              <span>Undo</span>
            </button>
            <button type="button" class="hotbar-util-btn ${this.clearArmed ? 'armed-danger' : ''}" data-build-action="clear" title="Clear Meadow (Refunds All Blocks)" aria-label="${this.clearArmed ? 'Confirm: clear the terrace and refund all blocks' : 'Clear the terrace'}" ${build.placedCount === 0 ? 'disabled' : ''}>
              ${icon('trash', 17)}
              <span>${this.clearArmed ? 'Confirm Clear?' : 'Clear'}</span>
            </button>
            <button type="button" class="hotbar-done-btn" data-build-action="done" title="Exit Build Mode (B)">
              ${icon('check', 17)}
              <span>Done</span>
            </button>
          </div>
        </div>

        <div class="hotbar-slots" role="radiogroup" aria-label="Block Palette">
          ${BUILD_PALETTE.map(
            (spec, idx) => `
            <button
              type="button"
              ${crownLocked(idx,state.vaultClaimed) ? 'disabled' : ''}
              class="${crownLocked(idx,state.vaultClaimed) ? 'locked-slot' : idx >= 10 ? 'furniture-slot' : 'hotbar-slot'} ${build.selectedSlot === idx ? 'selected' : ''}"
              data-build-slot="${idx}"
              role="radio"
              aria-checked="${build.selectedSlot === idx ? 'true' : 'false'}"
              aria-label="${spec.label} block, key ${spec.key}"
              title="${crownLocked(idx,state.vaultClaimed) ? 'Complete 5-Span Bridge' : spec.id === 'star_bounce' ? 'Step on the star to launch into a glide!' : spec.id === 'chime_note' ? 'Walk across notes to make music' : spec.label + ' (Key ' + spec.key + ')'}"
            >
              <span class="slot-key">${spec.key}</span>
              <span class="slot-cube" style="--block-color:${spec.css};--block-accent:${spec.accent};">${spec.id === 'cozy_pet_bed' ? icon('paw',16) : spec.id === 'crackling_hearth' ? '♨' : spec.id === 'star_bounce' ? '★' : spec.id === 'chime_note' ? '♫' : ''}</span>
              <span class="slot-name">${spec.id === 'star_bounce' && state.vaultClaimed ? 'Step to bounce!' : spec.label}</span>
            </button>
          `,
          ).join('')}
          ${state.vaultClaimed ? '' : '<span class="crown-lock">Complete 5-Span Bridge</span>'}
        </div>
      `;
    } else {
      this.clearArmed = false;
      this.dockEl.className = 'floating-dock island-dock';
      this.dockEl.setAttribute('aria-label', 'Sanctuary Dock');
      const questLabel = stars < 5 ? 'Play Quest' : 'All Quests';
      this.dockEl.innerHTML = `
        <button type="button" class="dock-action dock-primary" data-action="open-quests">
          ${icon('play', 18)}
          <span>${questLabel}</span>
        </button>
        <button type="button" class="dock-action" data-action="toggle-build" title="Builder’s Meadow (B)" aria-label="Build, ${state.blockInventory} blocks ready">
          ${icon('cube', 18)}
          <span>Build</span>
          <span class="dock-badge tabular-num" aria-hidden="true">${state.blockInventory}</span>
        </button>
        <button type="button" class="dock-action" data-action="open-shop">
          ${icon('paw', 18)}
          <span>Sanctuary</span>
        </button>
        <button type="button" class="dock-action" data-action="open-chapters">
          ${icon('layers', 18)}
          <span>Chapters</span>
        </button>
      `;
    }

    this.setStuck(this.stuck);
    this.wireEvents();
    restoreFocusSelector(this.topBarEl, topFocus);
    restoreFocusSelector(this.dockEl, dockFocus);
  }

  private wireEvents(): void {
    this.topBarEl.querySelector('[data-action="home"]')?.addEventListener('click', () => this.cb.onHome?.());
    this.topBarEl.querySelector('[data-action="open-chapters"]')?.addEventListener('click', () => {
      sfx.playTap();
      this.cb.onOpenChapters();
    });

    this.topBarEl.querySelector('[data-action="explore"]')?.addEventListener('click', () => this.cb.onExplore?.());
    this.topBarEl.querySelector('[data-action="perspective"]')?.addEventListener('click', () => this.cb.onPerspective?.());
    this.topBarEl.querySelector('[data-action="toggle-sky"]')?.addEventListener('click', () => {
      sfx.playTap();
      this.cb.onToggleSky();
    });

    this.topBarEl.querySelector('[data-action="toggle-sfx"]')?.addEventListener('click', () => {
      this.cb.onToggleSfx();
    });

    this.topBarEl.querySelector('[data-action="open-settings"]')?.addEventListener('click', () => {
      sfx.playTap();
      this.cb.onOpenSettings();
    });

    // Normal Dock events
    this.dockEl.querySelector('[data-action="open-quests"]')?.addEventListener('click', () => {
      sfx.playTap();
      this.cb.onOpenQuests();
    });

    this.dockEl.querySelector('[data-action="toggle-build"]')?.addEventListener('click', () => {
      sfx.playTap();
      this.cb.onToggleBuild();
    });

    this.dockEl.querySelector('[data-action="open-shop"]')?.addEventListener('click', () => {
      sfx.playTap();
      this.cb.onOpenShop();
    });

    this.dockEl.querySelector('[data-action="open-chapters"]')?.addEventListener('click', () => {
      sfx.playTap();
      this.cb.onOpenChapters();
    });

    // Build Hotbar events
    this.dockEl.querySelectorAll<HTMLButtonElement>('[data-build-slot]').forEach((btn) => {
      btn.addEventListener('click', () => {
        sfx.playTap();
        this.cb.onSelectBuildSlot(Number(btn.dataset.buildSlot));
      });
    });

    this.dockEl.querySelectorAll<HTMLButtonElement>('[data-build-tool]').forEach((btn) => {
      btn.addEventListener('click', () => {
        sfx.playTap();
        this.cb.onSetBuildTool(btn.dataset.buildTool as 'place' | 'mine');
      });
    });

    this.dockEl.querySelector('[data-build-action="undo"]')?.addEventListener('click', () => {
      sfx.playTap();
      this.cb.onUndoBuild();
    });

    this.dockEl.querySelector('[data-build-action="clear"]')?.addEventListener('click', () => {
      if (!this.clearArmed) {
        this.clearArmed = true;
        sfx.playRewindShield();
        if (this.clearArmTimer !== null) window.clearTimeout(this.clearArmTimer);
        this.clearArmTimer = window.setTimeout(() => {
          this.clearArmed = false;
          this.render();
        }, 4000);
        this.render();
        return;
      }
      this.clearArmed = false;
      if (this.clearArmTimer !== null) window.clearTimeout(this.clearArmTimer);
      sfx.playSparkle();
      this.cb.onClearBuild();
    });

    this.dockEl.querySelectorAll<HTMLButtonElement>('[data-build-plan]').forEach((btn) => {
      btn.addEventListener('click', () => {
        sfx.playTap();
        this.clearArmed = false;
        this.cb.onSelectBuildPlan?.(btn.dataset.buildPlan as BuildPlanId);
      });
    });

    this.dockEl.querySelector('[data-build-action="fuel"]')?.addEventListener('click', () => {
      sfx.playTap();
      this.cb.onFuelNudge?.();
    });

    this.dockEl.querySelector('[data-build-action="done"]')?.addEventListener('click', () => {
      sfx.playTap();
      this.cb.onToggleBuild();
    });
  }

  public destroy(): void {
    if (this.clearArmTimer !== null) window.clearTimeout(this.clearArmTimer);
  }
}
