import { sfx } from '../audio/sfx';
import {
  SKY_MOODS,
  SKY_MOOD_LABELS,
  createEmptyCoachRadar,
  isSkyMood,
  resolveWeeklyMonument,
  type CoachRadarData,
  type QualityTierSetting,
  type RenderDistanceSetting,
  type ResolvedQualityTier,
  type SignOffDay,
  type SkyMood,
  type UniverseState,
} from '../state/storage';
import { exportStateJson, importStateJson } from '../state/syncCode';
import { MONUMENT_LIBRARY } from '../weeks/monuments';
import {
  EVENT_OVERLAY_LABELS,
  MONUMENT_IDS,
  isEventOverlay,
  isMonumentId,
  type EventOverlay,
  type MonumentId,
  type WeeklyCartridge,
} from '../weeks/types';
import { icon } from './icons';

export type ParentHubTab = 'coach' | 'print' | 'system' | 'signoff' | 'sync';

export interface ParentHubCallbacks {
  initialTab?: ParentHubTab;
  cartridge?: WeeklyCartridge;
  getState: () => UniverseState;
  getResolvedTier: () => ResolvedQualityTier;
  /** Active WebGL GPU diagnostics for the System tab (optional; row hidden when absent) */
  getGpuInfo?: () => ParentHubGpuInfo | null;
  onToggleSignOff: (day: SignOffDay) => void;
  onChangeQualityTier: (tier: QualityTierSetting) => void;
  onChangeRenderDistance?: (distance: RenderDistanceSetting) => void;
  /** v3.0 Pillar 3: Ghibli Sky Mood (Auto · Progress / Golden Hour / Cozy Twilight / Aurora) */
  onChangeSkyMood?: (mood: SkyMood) => void;
  onChangeEventOverlay?: (overlay: EventOverlay | undefined) => void;
  /** Master audio (same as the top-right Speaker icon) */
  onToggleSfx?: () => void;
  /** Per-device Music / SFX channel mix (persisted in localStorage) */
  getAudioPrefs?: () => { music: boolean; sfx: boolean };
  onToggleMusic?: () => void;
  onToggleSfxChannel?: () => void;
  onClearCoachRadar: () => void;
  /** `Start Next Day (Re-Lock Bridges)`: daily boards + today's ring re-frost (permanent progress kept). */
  onResetDaily?: () => void;
  /** `Start New Week (Reset Monument Board)` (armed confirmation in the sheet). */
  onFullWeeklyReset: () => void;
  /** v6 Weekly Monument / Theme Switcher: current Parent pick (null = Auto · Chapter default). */
  getMonumentChoice?: () => MonumentId | null;
  onSelectMonument?: (id: MonumentId | null) => void;
  onResetAdventure?: () => void;
  onApplyImportedState: (next: UniverseState) => void;
  onPrintMats: () => void;
  onClose: () => void;
}

/** Structural slice of the engine's GpuInfo (kept local so the sheet never imports the 3D engine). */
export interface ParentHubGpuInfo {
  readonly renderer: string;
  readonly integrated: boolean;
  readonly software: boolean;
}

/** One friendly sentence for parents — only when the GPU is integrated or a software renderer. */
export function describeGpuTip(
  info: ParentHubGpuInfo,
  userAgent: string = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '',
): string | null {
  if (info.software) {
    return 'Graphics acceleration looks switched off — turn on "Use graphics acceleration when available" in your browser settings, then restart the browser.';
  }
  if (!info.integrated) return null;
  if (/Windows/i.test(userAgent)) {
    return 'Running on the built-in graphics chip. For smoother 3D: Windows Settings → System → Display → Graphics → pick your browser → "High performance".';
  }
  return 'Running on the built-in graphics chip. If this computer has a second graphics card, set your browser to use it ("High performance") in the system graphics settings.';
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** v2.5 Wave B: the three tabs of the centered Settings & Coach sheet (legacy ids normalize onto these). */
export const HUB_TABS: readonly { id: 'coach' | 'print' | 'system'; label: string }[] = [
  { id: 'coach', label: 'Coach Radar' },
  { id: 'print', label: 'Print &amp; Timer' },
  { id: 'system', label: 'System' },
];

function normalizeTab(tab?: ParentHubTab): 'coach' | 'print' | 'system' {
  if (tab === 'print') return 'print';
  if (tab === 'system' || tab === 'sync') return 'system';
  return 'coach';
}

function buildCoachRadarTips(radar: CoachRadarData): { badge: string; detail: string; tip: string }[] {
  const rows: { badge: string; detail: string; tip: string }[] = [];

  const cVsKWords = radar.spellingSlips.filter((s) => s.cVsKSlip);
  if (cVsKWords.length > 0) {
    rows.push({
      badge: 'C-vs-K Spelling',
      detail: cVsKWords.map((w) => `${w.word} (${w.count}x)`).join(', '),
      tip: 'Warm up tomorrow with a 30-second C-cat chant: "C comes before a, o, u, and r" on cause, crawl, and caught.',
    });
  }

  const otherSpelling = radar.spellingSlips.filter((s) => !s.cVsKSlip);
  if (otherSpelling.length > 0) {
    rows.push({
      badge: '/aw/ Word Teams',
      detail: otherSpelling.map((w) => `${w.word} [${w.pattern}] (${w.count}x)`).join(', '),
      tip: 'Arm-tap these words slowly tomorrow and listen for where /aw/ sits (middle au, ending/before-l aw, or silent-gh augh).',
    });
  }

  if (radar.mathFactSlips.length > 0) {
    const sample = radar.mathFactSlips[0];
    rows.push({
      badge: '+6 & Base Facts',
      detail: radar.mathFactSlips.map((m) => `${m.prompt} (${m.count}x)`).join(', '),
      tip: `Use the Make-10 Bridge on ${sample.prompt} tomorrow — ask "How many to make 10?" before adding the leftovers.`,
    });
  }

  if (radar.coinOrderSlips > 0 || radar.coinTotalSlips > 0) {
    rows.push({
      badge: 'Coin Counting',
      detail: `${radar.coinOrderSlips} biggest-first slip(s), ${radar.coinTotalSlips} cent-total slip(s)`,
      tip: 'Line up real quarters, dimes, nickels, and pennies biggest-first on the table and skip-count aloud by 25s and 10s.',
    });
  }

  if (radar.clockErrors.length > 0) {
    rows.push({
      badge: 'Analog Clock',
      detail: radar.clockErrors.map((c) => `${c.target} [${c.type}] (${c.count}x)`).join(', '),
      tip: 'Point to an analog clock together tomorrow and trace the short Hour hand first, then count by 5s around the minutes.',
    });
  }

  if (radar.expandedFormSlips > 0) {
    rows.push({
      badge: 'Expanded Form',
      detail: `${radar.expandedFormSlips} tens/ones slip(s)`,
      tip: 'Ask "How much is the tens digit worth?" (e.g., the 5 in 56 means 50) before bundling 10 ones into a new ten.',
    });
  }

  return rows;
}

/**
 * Calm visionOS Slide-Over Settings & Coach Sheet
 * 3 minimal segmented tabs: Coach Radar | Print & Timer | System (with tucked-away Transfer & Reset)
 */
export function mountParentHub(
  container: HTMLElement,
  cb: ParentHubCallbacks,
): { destroy: () => void } {
  let activeTab: 'coach' | 'print' | 'system' = normalizeTab(cb.initialTab);
  let fullResetArm = false;
  let adventureResetArm = false;
  let backupNotice = '';
  let backupTone: 'neutral' | 'good' | 'warn' = 'neutral';

  // Quiet optional Sprint Timer inside Print & Timer tab
  let timerMinutes = 10;
  let timerSec = 600;
  let timerRunning = false;
  let timerInterval: number | null = null;

  const stopTimer = () => {
    if (timerInterval !== null) {
      window.clearInterval(timerInterval);
      timerInterval = null;
    }
    timerRunning = false;
  };

  const formatClock = (sec: number): string => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${m}:${String(s).padStart(2, '0')}`;
  };

  const renderCoachRadarHtml = (radar: CoachRadarData): string => {
    const items = buildCoachRadarTips(radar);
    if (items.length === 0) {
      return `
        <div class="radar-empty">
          <strong>Smooth Sailing.</strong> No tricky spots logged yet — Coach Radar quietly tracks missed spelling words (including c-vs-k slips), math facts, coin order, and clock readings as Violet plays.
        </div>
      `;
    }
    return `
      <div class="radar-list">
        ${items
          .map(
            (row) => `
          <div class="radar-row">
            <div class="radar-row-head">
              <span class="radar-badge">${escapeHtml(row.badge)}</span>
              <span class="radar-detail">${escapeHtml(row.detail)}</span>
            </div>
            <p class="radar-tip"><strong class="radar-tip-label">Tomorrow Script:</strong> ${escapeHtml(row.tip)}</p>
          </div>
        `,
          )
          .join('')}
      </div>
    `;
  };

  const renderGpuRowHtml = (): string => {
    let info: ParentHubGpuInfo | null = null;
    try {
      info = cb.getGpuInfo?.() ?? null;
    } catch {
      info = null;
    }
    if (!info) return '';
    const tip = describeGpuTip(info);
    return `
      <div class="gpu-diag-row" data-role="gpu-row">
        <p class="muted-note gpu-diag-name"><strong>Active GPU:</strong> ${escapeHtml(info.renderer)}</p>
        ${tip ? `<p class="muted-note gpu-diag-tip" data-role="gpu-tip">${escapeHtml(tip)}</p>` : ''}
      </div>
    `;
  };

  const render = () => {
    const state = cb.getState();
    const resolvedTier = cb.getResolvedTier();
    const audioPrefs = cb.getAudioPrefs?.() ?? { music: true, sfx: true };
    const days: SignOffDay[] = ['Mon', 'Tue', 'Wed', 'Thu'];
    const cartridge = cb.cartridge;

    container.innerHTML = `
      <aside class="glass-modal settings-sheet hub-tab-sheet" aria-label="Settings and Coach Sheet" data-hub-active="${activeTab}">
        <div class="modal-header">
          <div>
            <div class="modal-kicker">SETTINGS &amp; COACH</div>
            <h2>Parent &amp; Sanctuary</h2>
          </div>
          <button type="button" class="glass-icon-close" data-action="close" aria-label="Close">
            ${icon('close', 18)}
          </button>
        </div>

        <div class="segmented-tabs" role="tablist" aria-label="Settings sections">
          ${HUB_TABS.map(
            (t) => `
          <button type="button" class="seg-tab ${activeTab === t.id ? 'active' : ''}" data-tab="${t.id}" role="tab" id="hub-tab-${t.id}" aria-controls="hub-panel-${t.id}" aria-selected="${activeTab === t.id}" tabindex="${activeTab === t.id ? '0' : '-1'}">
            ${t.label}
          </button>`,
          ).join('')}
        </div>

        <div class="settings-body hub-grid hub-grid-${activeTab}" role="tabpanel" id="hub-panel-${activeTab}" aria-labelledby="hub-tab-${activeTab}" data-hub-panel="${activeTab}">
          ${
            activeTab === 'coach'
              ? `
            <section class="glass-subcard hub-span-2 hub-radar-card">
              <div class="radar-card-header">
                <div>
                  <div class="card-tag">COACH RADAR</div>
                  <p class="muted-note">1-sentence coaching scripts from tonight's practice.</p>
                </div>
                <button type="button" class="pill-btn secondary" data-action="clear-radar">Clear</button>
              </div>
              ${renderCoachRadarHtml(state.coachRadar)}
            </section>

            <section class="glass-subcard hub-signoff-card">
              <div class="card-tag">MONDAY – THURSDAY CHECKMARKS</div>
              <div class="signoff-grid">
                ${days
                  .map(
                    (d) => `
                  <button type="button" class="signoff-btn ${state.signOffs[d] ? 'signed' : ''}" data-signoff="${d}">
                    <span class="signoff-check">${state.signOffs[d] ? icon('check', 16) : ''}</span>
                    <strong>${d}</strong>
                    <small>${state.signOffs[d] ? 'Done' : 'Tap'}</small>
                  </button>
                `,
                  )
                  .join('')}
              </div>
            </section>

            ${
              cartridge
                ? `
              <section class="glass-subcard hub-spirit-card">
                <div class="card-tag">${icon('calendar', 14)} SPIRIT WEEK &amp; ${escapeHtml(cartridge.selFocus.word.toUpperCase())}</div>
                <p class="muted-note"><strong>${escapeHtml(cartridge.selFocus.word)}:</strong> ${escapeHtml(cartridge.selFocus.definition)}</p>
                <ul class="spirit-clean-list">
                  ${cartridge.spiritWeek
                    .map(
                      (d) =>
                        `<li><strong>${escapeHtml(d.day)}:</strong> ${escapeHtml(d.theme)}${d.note ? ` <span class="spirit-note">(${escapeHtml(d.note)})</span>` : ''}</li>`,
                    )
                    .join('')}
                </ul>
              </section>
            `
                : ''
            }
          `
              : activeTab === 'print'
                ? `
            <section class="glass-subcard hub-print-card">
              <div class="card-tag">${icon('print', 14)} OFFLINE PRACTICE MATS</div>
              <p class="muted-note">Ink-friendly sheets: /aw/ spelling, blank clocks, coin grids, expanded form &amp; number lines.</p>
              <button type="button" class="big-btn primary full-width" data-action="print-mats">
                ${icon('print', 18)}
                <span>Print Practice Mats</span>
              </button>
            </section>

            <section class="glass-subcard hub-timer-card">
              <div class="card-tag">QUIET SPRINT TIMER</div>
              <p class="muted-note">Optional gentle pace timer for cozy homework.</p>
              <div class="timer-preset-row">
                ${[5, 10, 15]
                  .map(
                    (m) => `
                  <button type="button" class="pill-btn ${timerMinutes === m ? 'primary' : 'secondary'}" data-timer-min="${m}">
                    ${m} min
                  </button>
                `,
                  )
                  .join('')}
              </div>
              <div class="sheet-timer-readout tabular-num" data-role="sheet-clock">${formatClock(timerSec)}</div>
              <div class="row-actions">
                <button type="button" class="pill-btn gold" data-action="timer-toggle">
                  ${icon(timerRunning ? 'pause' : 'play', 16)}
                  <span>${timerRunning ? 'Pause' : 'Start Timer'}</span>
                </button>
                <button type="button" class="pill-btn secondary" data-action="timer-reset">
                  ${icon('refresh', 15)}
                  <span>Reset</span>
                </button>
              </div>
            </section>
          `
                : `
            <section class="glass-subcard hub-gfx-card">
              <div class="card-tag">${icon('monitor', 14)} 3D GRAPHICS TIER (ACTIVE: ${escapeHtml(resolvedTier.toUpperCase())})</div>
              <p class="muted-note">Auto: Ultra 4K on laptops, Tablet Cozy on tablets, 2D Safe as fallback.</p>
              <div class="tier-btn-row">
                ${(
                  [
                    { id: 'auto', label: 'Auto' },
                    { id: 'ultra-4k', label: 'Ultra 4K' },
                    { id: 'tablet-cozy', label: 'Tablet Cozy' },
                    { id: '2d-safe', label: '2D Safe' },
                  ] as { id: QualityTierSetting; label: string }[]
                )
                  .map(
                    (t) => `
                  <button type="button" class="pill-btn ${state.qualityTier === t.id ? 'gold' : 'secondary'}" data-tier="${t.id}">${t.label}</button>
                `,
                  )
                  .join('')}
              </div>
              <div class="render-dist-block">
                <div class="card-tag render-dist-tag">RENDER DISTANCE (EXPLORE)</div>
                <div class="tier-btn-row" role="group" aria-label="Explore Render Distance">
                  ${(
                    [
                      { id: 4, label: 'Near · 4×' },
                      { id: 8, label: 'Mid · 8×' },
                      { id: 16, label: 'Far · 16×' },
                    ] as { id: RenderDistanceSetting; label: string }[]
                  )
                    .map(
                      (d) => `
                    <button type="button" class="pill-btn ${state.renderDistance === d.id ? 'gold' : 'secondary'}" data-render-distance="${d.id}" aria-pressed="${state.renderDistance === d.id}">${d.label}</button>
                  `,
                    )
                    .join('')}
                </div>
              </div>
              ${renderGpuRowHtml()}
            </section>

            <div class="hub-side-col">
            <section class="glass-subcard audio-mix-card hub-audio-card">
              <div class="card-tag">${icon('volume', 14)} AUDIO</div>
              <p class="muted-note">Speaker icon = master switch. Music whispers during Focus Studios &amp; spoken words.</p>
              <div class="row-actions">
                <button type="button" class="pill-btn ${state.sfxMuted ? 'secondary' : 'primary'}" data-action="toggle-audio" aria-pressed="${!state.sfxMuted}">
                  ${icon(state.sfxMuted ? 'volumeOff' : 'volume', 16)}
                  <span>${state.sfxMuted ? 'All Sound Muted' : 'All Sound On'}</span>
                </button>
              </div>
              <div class="audio-channel-list" ${state.sfxMuted ? 'data-master-muted="true"' : ''}>
                ${[
                  { id: 'music', label: 'Cozy Music', hint: 'Felt-piano snow days & music-box aurora nights', on: audioPrefs.music },
                  { id: 'sfx', label: 'Sound Effects', hint: 'Blocks, pets, coins, chimes & fanfares', on: audioPrefs.sfx },
                ]
                  .map(
                    (ch) => `
                  <button type="button" class="audio-channel-row" role="switch" aria-checked="${ch.on}" data-audio-channel="${ch.id}">
                    <span class="audio-channel-text">
                      <strong>${ch.label}</strong>
                      <small>${ch.hint}</small>
                    </span>
                    <span class="toggle-switch ${ch.on ? 'is-on' : ''}" aria-hidden="true"><span class="toggle-knob"></span></span>
                  </button>
                `,
                  )
                  .join('')}
              </div>
            </section>

            <section class="glass-subcard hub-sky-card">
              <div class="card-tag">${icon('moon', 14)} SKY MOOD</div>
              <p class="muted-note">Auto follows the Day / Aurora toggle and glows brighter with every Star.</p>
              <div class="tier-btn-row sky-mood-row" role="group" aria-label="Sky Mood">
                ${SKY_MOODS.map(
                  (mood) => `
                  <button type="button" class="pill-btn ${state.skyMood === mood ? 'gold' : 'secondary'}" data-sky-mood="${mood}" aria-pressed="${state.skyMood === mood}">${SKY_MOOD_LABELS[mood]}</button>
                `,
                ).join('')}
              </div>
              ${cb.onChangeEventOverlay ? `
                <label class="event-overlay-field">
                  <span>World Event / Season Overlay</span>
                  <select data-event-overlay>
                    <option value="auto">Auto · Chapter</option>
                    ${Object.entries(EVENT_OVERLAY_LABELS).map(([id, label]) =>
                      `<option value="${id}" ${state.eventOverlay === id ? 'selected' : ''}>${label}</option>`).join('')}
                  </select>
                </label>` : ''}
            </section>
            </div>

            <section class="glass-subcard transfer-reset-card hub-reset-card">
              <div class="card-tag">TRANSFER &amp; RESET</div>
              <p class="muted-note">
                Auto-saves after every tap; daily boards refresh each new day (${escapeHtml(state.lastActiveDate)}).
              </p>

              <div class="row-actions">
                <button type="button" class="pill-btn secondary" data-action="export-json">
                  ${icon('download', 15)}
                  <span>Download Backup (.json)</span>
                </button>
                <label class="pill-btn secondary file-btn">
                  ${icon('upload', 15)}
                  <span>Restore Backup (.json)</span>
                  <input type="file" accept=".json,application/json" data-action="import-json" hidden />
                </label>
              </div>

              ${
                backupNotice
                  ? `<div class="feedback-banner tone-${backupTone}">${escapeHtml(backupNotice)}</div>`
                  : ''
              }

              <div class="reset-divider"></div>
              <p class="muted-note weekly-ring-status" data-role="weekly-ring-status">
                Today: ${state.dailyCompletedArenas.length}/5 bridges${state.dailyCrownClaimed ? ' · Crown Chest opened' : ''}
                · ${escapeHtml(resolveWeeklyMonument(state).name)} ${state.weeklyMonumentStage}/4
                · ${state.weeklyTrophies.length} Trophies
              </p>
              ${cb.onSelectMonument ? `
                <label class="event-overlay-field monument-switch-field">
                  <span>Weekly Monument / Theme</span>
                  <select data-monument-choice>
                    <option value="auto" ${(cb.getMonumentChoice?.() ?? state.weeklyMonumentId) === null ? 'selected' : ''}>Auto · Chapter (${escapeHtml(resolveWeeklyMonument({ weekId: state.weekId, weeklyMonumentId: null }).name)})</option>
                    ${MONUMENT_IDS.map((id) =>
                      `<option value="${id}" ${state.weeklyMonumentId === id ? 'selected' : ''}>${escapeHtml(MONUMENT_LIBRARY[id].name)}</option>`).join('')}
                  </select>
                </label>` : ''}
              <div class="row-actions">
                <button type="button" class="pill-btn secondary" data-action="reset-daily">
                  ${icon('refresh', 15)}
                  <span>Start Next Day (Re-Lock Bridges)</span>
                </button>
                <button type="button" class="pill-btn ${fullResetArm ? 'danger-armed' : 'danger'}" data-action="full-weekly-reset">
                  ${icon('trash', 15)}
                  <span>${fullResetArm ? 'Tap Again to Start New Week' : 'Start New Week (Reset Monument Board)'}</span>
                </button>
                ${fullResetArm ? `<p class="muted-note" role="status">Resets this week's stars and the Monument to Stage 0. Trophies, Gems, Pets, Wardrobe, Decor and builds stay.</p>` : ''}
                ${cb.onResetAdventure ? `
                  <button type="button" class="pill-btn adventure-reset ${adventureResetArm ? 'danger-armed' : 'danger'}" data-action="reset-adventure">
                    ${icon('trash', 15)}
                    <span>${adventureResetArm ? 'Confirm Reset Adventure' : 'Reset Adventure (Fresh Economy)'}</span>
                  </button>
                  ${adventureResetArm ? `<p class="muted-note adventure-reset" role="status">Clears all chapter progress, Gems, pets, purchases and builds on this device.</p>` : ''}` : ''}
              </div>
            </section>
          `
          }
        </div>
      </aside>
    `;

    wireEvents();
  };

  const wireEvents = () => {
    container.querySelector('[data-action="close"]')?.addEventListener('click', () => {
      stopTimer();
      sfx.playTap();
      cb.onClose();
    });

    const selectTab = (next: 'coach' | 'print' | 'system', focus: boolean) => {
      activeTab = next;
      fullResetArm = false;
      adventureResetArm = false;
      sfx.playTap();
      render();
      if (focus) container.querySelector<HTMLButtonElement>(`[data-tab="${next}"]`)?.focus();
    };

    container.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach((btn) => {
      btn.addEventListener('click', () => selectTab(normalizeTab(btn.dataset.tab as ParentHubTab), false));
      // Roving tabindex: Left / Right / Home / End move between the three tabs
      btn.addEventListener('keydown', (e: KeyboardEvent) => {
        if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft' && e.key !== 'Home' && e.key !== 'End') return;
        e.preventDefault();
        const idx = HUB_TABS.findIndex((t) => t.id === activeTab);
        const n = HUB_TABS.length;
        const nextIdx =
          e.key === 'Home' ? 0 : e.key === 'End' ? n - 1 : (idx + (e.key === 'ArrowRight' ? 1 : -1) + n) % n;
        selectTab(HUB_TABS[nextIdx].id, true);
      });
    });

    container.querySelectorAll<HTMLButtonElement>('[data-signoff]').forEach((btn) => {
      btn.addEventListener('click', () => {
        sfx.playSparkle();
        cb.onToggleSignOff(btn.dataset.signoff as SignOffDay);
        render();
      });
    });

    container.querySelectorAll<HTMLButtonElement>('[data-tier]').forEach((btn) => {
      btn.addEventListener('click', () => {
        sfx.playTap();
        cb.onChangeQualityTier(btn.dataset.tier as QualityTierSetting);
        render();
      });
    });

    container.querySelectorAll<HTMLButtonElement>('[data-render-distance]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const next = Number(btn.dataset.renderDistance) as RenderDistanceSetting;
        if (next !== 4 && next !== 8 && next !== 16) return;
        sfx.playTap();
        cb.onChangeRenderDistance?.(next);
        render();
      });
    });

    container.querySelectorAll<HTMLButtonElement>('[data-sky-mood]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const mood = btn.dataset.skyMood;
        if (!isSkyMood(mood)) return;
        sfx.playTap();
        cb.onChangeSkyMood?.(mood);
        render();
        container.querySelector<HTMLButtonElement>(`[data-sky-mood="${mood}"]`)?.focus();
      });
    });

    container.querySelector('[data-action="toggle-audio"]')?.addEventListener('click', () => {
      cb.onToggleSfx?.();
      render();
    });

    container.querySelectorAll<HTMLButtonElement>('[data-audio-channel]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (btn.dataset.audioChannel === 'music') cb.onToggleMusic?.();
        else cb.onToggleSfxChannel?.();
        render();
      });
    });

    container.querySelector('[data-action="clear-radar"]')?.addEventListener('click', () => {
      sfx.playTap();
      cb.onClearCoachRadar();
      void createEmptyCoachRadar();
      render();
    });

    container.querySelector('[data-action="print-mats"]')?.addEventListener('click', () => {
      sfx.playTap();
      cb.onPrintMats();
    });

    container.querySelectorAll<HTMLButtonElement>('[data-timer-min]').forEach((btn) => {
      btn.addEventListener('click', () => {
        stopTimer();
        timerMinutes = Number(btn.dataset.timerMin);
        timerSec = timerMinutes * 60;
        sfx.playTap();
        render();
      });
    });

    container.querySelector('[data-action="timer-toggle"]')?.addEventListener('click', () => {
      sfx.playTap();
      if (timerRunning) {
        stopTimer();
      } else {
        if (timerSec <= 0) timerSec = timerMinutes * 60;
        timerRunning = true;
        timerInterval = window.setInterval(() => {
          if (timerSec > 0) {
            timerSec--;
            const clock = container.querySelector('[data-role="sheet-clock"]');
            if (clock) clock.textContent = formatClock(timerSec);
          } else {
            stopTimer();
            sfx.playStarFanfare();
            render();
          }
        }, 1000);
      }
      render();
    });

    container.querySelector('[data-action="timer-reset"]')?.addEventListener('click', () => {
      stopTimer();
      timerSec = timerMinutes * 60;
      sfx.playTap();
      render();
    });

    container.querySelector('[data-action="reset-daily"]')?.addEventListener('click', () => {
      sfx.playSparkle();
      cb.onResetDaily?.();
      backupTone = 'good';
      backupNotice = 'New day started! Bridges re-frosted and Biome Treasures respawned. Gems, Pets, 3D Builds, Monument progress and Trophies stayed safe.';
      render();
    });

    container.querySelector<HTMLSelectElement>('[data-monument-choice]')?.addEventListener('change', (event) => {
      const value = (event.currentTarget as HTMLSelectElement).value;
      cb.onSelectMonument?.(isMonumentId(value) ? value : null);
      sfx.playSparkle();
      render();
    });

    container.querySelector('[data-action="full-weekly-reset"]')?.addEventListener('click', () => {
      if (!fullResetArm) {
        adventureResetArm = false;
        fullResetArm = true;
        sfx.playRewindShield();
        render();
        return;
      }
      fullResetArm = false;
      sfx.playSparkle();
      cb.onFullWeeklyReset();
      backupTone = 'good';
      backupNotice = 'New week started! Monument re-planted at Stage 0. Trophies and all permanent Sanctuary progression stayed safe.';
      render();
    });

    container.querySelector<HTMLSelectElement>('[data-event-overlay]')?.addEventListener('change', (event) => {
      const select = event.currentTarget as HTMLSelectElement;
      cb.onChangeEventOverlay?.(isEventOverlay(select.value) ? select.value : undefined);
      sfx.playSparkle();
    });

    container.querySelector('[data-action="reset-adventure"]')?.addEventListener('click', () => {
      fullResetArm = false;
      if (adventureResetArm) {
        adventureResetArm = false;
        cb.onResetAdventure?.();
        backupTone = 'good';
        backupNotice = 'Fresh adventure started.';
        sfx.playSparkle();
      } else {
        adventureResetArm = true;
        sfx.playRewindShield();
      }
      render();
      container.querySelector<HTMLButtonElement>('[data-action="reset-adventure"]')?.focus();
    });

    container.querySelector('[data-action="export-json"]')?.addEventListener('click', () => {
      const json = exportStateJson(cb.getState());
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `violets-learning-universe-${cb.getState().weekId}.json`;
      a.click();
      URL.revokeObjectURL(url);
      sfx.playSparkle();
      backupTone = 'good';
      backupNotice = 'Backup downloaded (.json).';
      render();
    });

    container
      .querySelector<HTMLInputElement>('[data-action="import-json"]')
      ?.addEventListener('change', async (e) => {
        const file = (e.target as HTMLInputElement).files?.[0];
        if (!file) return;
        const text = await file.text();
        const res = importStateJson(text);
        if (!res.ok) {
          sfx.playRewindShield();
          backupTone = 'warn';
          backupNotice = res.error;
          render();
          return;
        }
        sfx.playStarFanfare();
        cb.onApplyImportedState(res.state);
        backupTone = 'good';
        backupNotice = 'Backup restored cleanly.';
        render();
      });
  };

  render();

  return {
    destroy: () => {
      stopTimer();
    },
  };
}
