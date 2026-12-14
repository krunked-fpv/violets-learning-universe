import { sfx } from '../audio/sfx';
import {
  createEmptyCoachRadar,
  type CoachRadarData,
  type QualityTierSetting,
  type ResolvedQualityTier,
  type SignOffDay,
  type UniverseState,
} from '../state/storage';
import {
  decodeSyncCode,
  encodeSyncCode,
  exportStateJson,
  importStateJson,
} from '../state/syncCode';

export type ParentHubTab = 'signoff' | 'sync';

export interface ParentHubCallbacks {
  initialTab: ParentHubTab;
  getState: () => UniverseState;
  getResolvedTier: () => ResolvedQualityTier;
  onToggleSignOff: (day: SignOffDay) => void;
  onChangeQualityTier: (tier: QualityTierSetting) => void;
  onClearCoachRadar: () => void;
  onFullWeeklyReset: () => void;
  onApplyImportedState: (next: UniverseState) => void;
  onPrintMats: () => void;
  onClose: () => void;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function buildCoachRadarTips(radar: CoachRadarData): { badge: string; detail: string; tip: string }[] {
  const rows: { badge: string; detail: string; tip: string }[] = [];

  const cVsKWords = radar.spellingSlips.filter((s) => s.cVsKSlip);
  if (cVsKWords.length > 0) {
    rows.push({
      badge: '🐱 C-vs-K Spelling',
      detail: cVsKWords.map((w) => `${w.word} (${w.count}x)`).join(', '),
      tip: 'Warm up tomorrow with a 30-second C-cat chant: "C comes before a, o, u, and r" on cause, crawl, and caught.',
    });
  }

  const otherSpelling = radar.spellingSlips.filter((s) => !s.cVsKSlip);
  if (otherSpelling.length > 0) {
    rows.push({
      badge: '⚒️ /aw/ Word Teams',
      detail: otherSpelling.map((w) => `${w.word} [${w.pattern}] (${w.count}x)`).join(', '),
      tip: 'Arm-tap these words slowly tomorrow and listen for where /aw/ sits (middle au, ending/before-l aw, or silent-gh augh).',
    });
  }

  if (radar.mathFactSlips.length > 0) {
    const sample = radar.mathFactSlips[0];
    rows.push({
      badge: '➕ +6 & Base Facts',
      detail: radar.mathFactSlips.map((m) => `${m.prompt} (${m.count}x)`).join(', '),
      tip: `Use the Make-10 Bridge on ${sample.prompt} tomorrow — ask "How many to make 10?" before adding the leftovers.`,
    });
  }

  if (radar.coinOrderSlips > 0 || radar.coinTotalSlips > 0) {
    rows.push({
      badge: '🪙 Coin Counting',
      detail: `${radar.coinOrderSlips} biggest-first slip(s), ${radar.coinTotalSlips} cent-total slip(s)`,
      tip: 'Line up real quarters, dimes, nickels, and pennies biggest-first on the table and skip-count aloud by 25s and 10s.',
    });
  }

  if (radar.clockErrors.length > 0) {
    rows.push({
      badge: '🕰️ Analog Clock',
      detail: radar.clockErrors.map((c) => `${c.target} [${c.type}] (${c.count}x)`).join(', '),
      tip: 'Point to an analog clock together tomorrow and trace the short Hour hand first, then count by 5s around the minutes.',
    });
  }

  if (radar.expandedFormSlips > 0) {
    rows.push({
      badge: '🧱 Expanded Form',
      detail: `${radar.expandedFormSlips} tens/ones slip(s)`,
      tip: 'Ask "How much is the tens digit worth?" (e.g., the 5 in 56 means 50) before bundling 10 ones into a new ten.',
    });
  }

  return rows;
}

export function mountParentHub(
  container: HTMLElement,
  cb: ParentHubCallbacks,
): void {
  let activeTab: ParentHubTab = cb.initialTab;
  let fullResetArm = false;
  let syncNotice = '';
  let syncTone: 'neutral' | 'good' | 'warn' = 'neutral';

  const renderCoachRadarHtml = (radar: CoachRadarData): string => {
    const items = buildCoachRadarTips(radar);
    if (items.length === 0) {
      return `
        <div class="radar-empty">
          ✨ <strong>Smooth Sailing!</strong> No tricky spots logged yet — Coach Radar quietly notes missed spelling words (including c-vs-k slips), math facts, coin-order slips, and clock errors as Violet plays.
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
            <p class="radar-tip">💡 <em>Tomorrow Tip:</em> ${escapeHtml(row.tip)}</p>
          </div>
        `,
          )
          .join('')}
      </div>
    `;
  };

  const render = () => {
    const state = cb.getState();
    const resolvedTier = cb.getResolvedTier();
    const syncCode = encodeSyncCode(state);
    const updatedLabel = new Date(state.updatedAt).toLocaleString();
    const days: SignOffDay[] = ['Mon', 'Tue', 'Wed', 'Thu'];

    container.innerHTML = `
      <div class="modal-card parent-modal">
        <div class="arena-header">
          <div>
            <div class="arena-kicker">COACH &amp; FAMILY PORTAL</div>
            <h2>🏡 Parent Hub, Coach Radar &amp; Local Sync</h2>
          </div>
          <button type="button" class="pill-btn secondary" data-action="close">Close</button>
        </div>

        <div class="stage-tabs">
          <button type="button" class="stage-tab ${activeTab === 'signoff' ? 'active' : ''}" data-tab="signoff">
            📋 Sign-Off, Coach Radar &amp; Settings
          </button>
          <button type="button" class="stage-tab ${activeTab === 'sync' ? 'active' : ''}" data-tab="sync">
            🔄 Sync Code &amp; JSON Backup
          </button>
        </div>

        ${
          activeTab === 'signoff'
            ? `
          <section class="glass-card radar-card">
            <div class="radar-card-header">
              <div>
                <div class="card-tag">🎯 TONIGHT'S COACH RADAR</div>
                <p class="muted-note">Gentle 1-sentence pointers on what to warmly reinforce tomorrow.</p>
              </div>
              <button type="button" class="pill-btn secondary" data-action="clear-radar">Clear Radar</button>
            </div>
            ${renderCoachRadarHtml(state.coachRadar)}
          </section>

          <section class="glass-card">
            <div class="card-tag">✅ MONDAY – THURSDAY COACH SIGN-OFF</div>
            <div class="signoff-grid">
              ${days
                .map(
                  (d) => `
                <button type="button" class="signoff-btn ${state.signOffs[d] ? 'signed' : ''}" data-signoff="${d}">
                  <span>${state.signOffs[d] ? '⭐' : '⬜'}</span>
                  <strong>${d}</strong>
                  <small>${state.signOffs[d] ? 'Signed Off!' : 'Tap to Sign'}</small>
                </button>
              `,
                )
                .join('')}
            </div>
          </section>

          <section class="glass-card">
            <div class="card-tag">🖥️ 3D GRAPHICS QUALITY TIER (Active: ${escapeHtml(resolvedTier.toUpperCase())})</div>
            <p class="muted-note">Auto picks Ultra 4K on desktop and Tablet Cozy on Amazon Fire Kids tablets, with automatic 2D Safe fallback.</p>
            <div class="tier-btn-row">
              ${(
                [
                  { id: 'auto', label: 'Auto (Recommended)' },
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
          </section>

          <div class="parent-bottom-actions">
            <button type="button" class="big-btn primary" data-action="print-mats">
              🖨️ Print Ink-Friendly Practice Mats
            </button>
            <button type="button" class="pill-btn ${fullResetArm ? 'danger-armed' : 'danger'}" data-action="full-weekly-reset">
              ${fullResetArm ? '⚠️ Tap Again to Confirm Full Weekly Reset' : '🔄 Full Weekly Reset'}
            </button>
          </div>
        `
            : `
          <section class="glass-card">
            <div class="sync-stamp-row">
              <span class="sync-live-pill">🟢 Local Vault &amp; Shadow-Cookie Synced: ${escapeHtml(updatedLabel)}</span>
            </div>

            <div class="card-tag">📋 COMPACT SYNC CODE (MOVE BETWEEN FIRE TABLET, LAPTOP &amp; PHONE)</div>
            <textarea class="sync-code-box" rows="3" readonly data-role="export-code">${escapeHtml(syncCode)}</textarea>
            <div class="row-actions">
              <button type="button" class="pill-btn primary" data-action="copy-code">📋 Copy Compact Sync Code</button>
              <button type="button" class="pill-btn secondary" data-action="export-json">⬇️ Export JSON File</button>
              <label class="pill-btn secondary file-btn">
                ⬆️ Import JSON File
                <input type="file" accept=".json,application/json" data-action="import-json" hidden />
              </label>
            </div>
          </section>

          <section class="glass-card">
            <div class="card-tag">📥 PASTE SYNC CODE FROM ANOTHER DEVICE</div>
            <textarea class="sync-code-box" rows="3" placeholder="Paste VLU1.xxxxxxxx.payload here…" data-role="import-code"></textarea>
            <div class="feedback-banner tone-${syncTone}">${escapeHtml(syncNotice || 'Checksum verification protects against accidental typos.')}</div>
            <button type="button" class="big-btn gold" data-action="apply-code">✨ Apply Compact Sync Code</button>
          </section>
        `
        }
      </div>
    `;

    wireEvents();
  };

  const wireEvents = () => {
    container.querySelector('[data-action="close"]')?.addEventListener('click', () => {
      sfx.playTap();
      cb.onClose();
    });

    container.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeTab = btn.dataset.tab as ParentHubTab;
        fullResetArm = false;
        sfx.playTap();
        render();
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

    container.querySelector('[data-action="clear-radar"]')?.addEventListener('click', () => {
      sfx.playTap();
      cb.onClearCoachRadar();
      // Ensure local view updates immediately
      void createEmptyCoachRadar();
      render();
    });

    container.querySelector('[data-action="print-mats"]')?.addEventListener('click', () => {
      sfx.playTap();
      cb.onPrintMats();
    });

    container.querySelector('[data-action="full-weekly-reset"]')?.addEventListener('click', () => {
      if (!fullResetArm) {
        fullResetArm = true;
        sfx.playRewindWobble();
        render();
        return;
      }
      fullResetArm = false;
      sfx.playSparkle();
      cb.onFullWeeklyReset();
      render();
    });

    container.querySelector('[data-action="copy-code"]')?.addEventListener('click', async () => {
      const box = container.querySelector<HTMLTextAreaElement>('[data-role="export-code"]');
      if (!box) return;
      try {
        await navigator.clipboard.writeText(box.value);
        sfx.playSparkle();
        syncTone = 'good';
        syncNotice = '✅ Compact Sync Code copied! Paste it on your other device.';
      } catch {
        box.select();
        syncTone = 'neutral';
        syncNotice = 'Selected Sync Code — press Ctrl+C (or long-press Copy)!';
      }
      render();
    });

    container.querySelector('[data-action="apply-code"]')?.addEventListener('click', () => {
      const box = container.querySelector<HTMLTextAreaElement>('[data-role="import-code"]');
      const raw = box?.value.trim() || '';
      const res = decodeSyncCode(raw);
      if (!res.ok) {
        sfx.playRewindWobble();
        syncTone = 'warn';
        syncNotice = `🛡️ ${res.error}`;
        render();
        return;
      }
      sfx.playStarFanfare();
      cb.onApplyImportedState(res.state);
      syncTone = 'good';
      syncNotice = '✨ Progress synced cleanly across devices!';
      render();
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
      syncTone = 'good';
      syncNotice = '⬇️ Downloaded local JSON backup file!';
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
          sfx.playRewindWobble();
          syncTone = 'warn';
          syncNotice = `🛡️ ${res.error}`;
          render();
          return;
        }
        sfx.playStarFanfare();
        cb.onApplyImportedState(res.state);
        syncTone = 'good';
        syncNotice = '✨ JSON backup restored cleanly!';
        render();
      });
  };

  render();
}
