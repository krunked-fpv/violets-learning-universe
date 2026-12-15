import { sfx } from '../audio/sfx';
import { renderFocusBar, type FocusStepSpec } from '../ui/FocusBar';
import { icon } from '../ui/icons';
import { attachPipCoach, renderPipStrip } from '../ui/PipCoach';
import {
  creatureHints,
  grammarFrames,
  grammarHints,
  insectBuildHints,
  insectNextStep,
  insectRescueAllowed,
  pairHints,
  wrongChoiceToClose,
} from './pipHints';
import { BEAT_MS, createStudio, replayClass } from './studioKit';
import type { ArenaHostContext, MountedArena } from './types';

type StageKey = '1' | '2' | '3';

/**
 * Arena 4 — Insect Snow-Dome & Spirit Break (1-on-1 Focus Studio)
 * Strict 3-step sequential mastery lock:
 * - Step 1: Grammar Block-Bridge + Synonym/Antonym Twins
 * - Step 2: Entomologist Insect Builder + Habitat Creature Scanner
 * - Step 3: Spirit Week 5-Min Movement Break Wheel
 */
export function mountArena4InsectDome(
  container: HTMLElement,
  ctx: ArenaHostContext,
): MountedArena {
  const kit = createStudio(container);
  const data = ctx.cartridge.arena4;
  /** True while a solved prompt holds its calm guided beat. */
  let solved = false;
  const isStage1Done = () => ctx.getState().dailyBoards.arena4.grammarDone;
  const isStage2Done = () => ctx.getState().dailyBoards.arena4.insectDone;
  const isStage3Done = () => ctx.getState().dailyBoards.arena4.movementDone;

  let activeStage: StageKey = !isStage1Done() ? '1' : !isStage2Done() ? '2' : !isStage3Done() ? '3' : '1';

  // Step 1
  let grammarIdx = 0;
  let pairIdx = 0;
  let grammarFeedback = '';
  let grammarTone: 'neutral' | 'good' | 'warn' = 'neutral';

  // Step 2
  const placedParts = new Set<string>();
  let thoraxLegs = 0;
  let antennaeCount = 0;
  let insectBuilt = false;
  let creatureIdx = 0;
  let insectFeedback = '';
  let insectTone: 'neutral' | 'good' | 'warn' = 'neutral';

  // Step 3
  let wheelDeg = 0;
  let selectedBreakIdx = -1;
  let timerSec = 300;
  let timerRunning = false;
  let timerInterval: number | null = null;

  // "Ask Pip" 3-step hint ladder (resets on every new prompt)
  const pip = attachPipCoach(container, () => render());
  /** Hint 3 on the Grammar Block-Bridge: one pillar that does not fit, gently closed. */
  let closedGram: string | null = null;
  const GRAM_ORDER = ['noun', 'verb', 'adjective'] as const;
  const currentPipPrompt = (): string | null => {
    if (activeStage === '1') {
      if (grammarIdx < data.grammarWords.length) return `gram-${grammarIdx}`;
      if (pairIdx < data.wordPairs.length) return `pair-${pairIdx}`;
      return null;
    }
    if (activeStage === '2') {
      if (!insectBuilt) return 'insect-build';
      return data.creatures[creatureIdx] ? `scan-${creatureIdx}` : null;
    }
    return null;
  };
  const insectState = () => ({ parts: placedParts, legs: thoraxLegs, antennae: antennaeCount });

  const stopTimer = () => {
    if (timerInterval !== null) {
      window.clearInterval(timerInterval);
      timerInterval = null;
    }
    timerRunning = false;
  };

  const formatTimer = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${m}:${String(s).padStart(2, '0')}`;
  };

  const renderInsectSvg = (): string => {
    const hasHead = placedParts.has('head');
    const hasThorax = placedParts.has('thorax');
    const hasAbdomen = placedParts.has('abdomen');

    let legLines = '';
    const leftCount = Math.min(3, Math.ceil(thoraxLegs / 2));
    const rightCount = Math.min(3, Math.floor(thoraxLegs / 2));
    for (let i = 0; i < leftCount; i++) {
      const y = 96 + i * 16;
      legLines += `<polyline points="124,${y} 84,${y - 8} 68,${y + 12}" fill="none" stroke="#d8b4fe" stroke-width="5" stroke-linecap="round" />`;
    }
    for (let i = 0; i < rightCount; i++) {
      const y = 96 + i * 16;
      legLines += `<polyline points="176,${y} 216,${y - 8} 232,${y + 12}" fill="none" stroke="#d8b4fe" stroke-width="5" stroke-linecap="round" />`;
    }

    let antennaeLines = '';
    if (antennaeCount >= 1) {
      antennaeLines += `<path d="M 140 50 Q 124 22 108 26" fill="none" stroke="#f472b6" stroke-width="4" stroke-linecap="round" /><circle cx="108" cy="26" r="4" fill="#fbbf24" />`;
    }
    if (antennaeCount >= 2) {
      antennaeLines += `<path d="M 160 50 Q 176 22 192 26" fill="none" stroke="#f472b6" stroke-width="4" stroke-linecap="round" /><circle cx="192" cy="26" r="4" fill="#fbbf24" />`;
    }

    return `
      <svg class="insect-svg" viewBox="0 0 300 245" width="280" height="230">
        <rect x="6" y="6" width="288" height="233" rx="18" fill="rgba(18, 14, 42, 0.85)" stroke="rgba(216,180,254,0.3)" stroke-width="2" />
        ${antennaeLines}
        ${legLines}
        ${
          hasAbdomen
            ? `<ellipse cx="150" cy="182" rx="34" ry="44" fill="#a855f7" stroke="#e9d5ff" stroke-width="2.5" /><text x="150" y="186" text-anchor="middle" font-size="11" font-weight="800" fill="#ffffff">ABDOMEN</text>`
            : `<ellipse cx="150" cy="182" rx="34" ry="44" fill="none" stroke="rgba(255,255,255,0.28)" stroke-dasharray="6 4" stroke-width="2" /><text x="150" y="186" text-anchor="middle" font-size="11" fill="rgba(255,255,255,0.45)">Abdomen</text>`
        }
        ${
          hasThorax
            ? `<ellipse cx="150" cy="112" rx="28" ry="26" fill="#ec4899" stroke="#fbcfe8" stroke-width="2.5" /><text x="150" y="116" text-anchor="middle" font-size="11" font-weight="800" fill="#ffffff">THORAX</text>`
            : `<ellipse cx="150" cy="112" rx="28" ry="26" fill="none" stroke="rgba(255,255,255,0.28)" stroke-dasharray="6 4" stroke-width="2" /><text x="150" y="116" text-anchor="middle" font-size="11" fill="rgba(255,255,255,0.45)">Thorax</text>`
        }
        ${
          hasHead
            ? `<circle cx="150" cy="64" r="22" fill="#7c3aed" stroke="#e9d5ff" stroke-width="2.5" /><circle cx="142" cy="58" r="3.5" fill="#fff" /><circle cx="158" cy="58" r="3.5" fill="#fff" /><text x="150" y="75" text-anchor="middle" font-size="10" font-weight="800" fill="#ffffff">HEAD</text>`
            : `<circle cx="150" cy="64" r="22" fill="none" stroke="rgba(255,255,255,0.28)" stroke-dasharray="6 4" stroke-width="2" /><text x="150" y="68" text-anchor="middle" font-size="11" fill="rgba(255,255,255,0.45)">Head</text>`
        }
      </svg>
    `;
  };

  const renderStage1 = (): string => {
    if (grammarIdx < data.grammarWords.length) {
      const w = data.grammarWords[grammarIdx];
      return `
        <div class="studio-card" data-pk="s1-gram">
          <div class="studio-head">
            <h2>Grammar Block-Bridge <span class="head-count tabular-num">${grammarIdx + 1}/${data.grammarWords.length}</span></h2>
            <p>Sort each word into Noun, Verb, or Adjective.</p>
          </div>

          <div class="ore-stage-box ${solved ? 'is-solved' : ''}">
            <div class="ore-crystal-block glide-in" data-pk="gram-${grammarIdx}">
              <span class="ore-word">${w.word}</span>
              ${
                pip.ladder.level >= 2
                  ? `<span class="pip-frames" aria-label="Test sentences">${grammarFrames(w)
                      .map((f) => `<span class="pip-frame-chip">${f}</span>`)
                      .join('')}</span>`
                  : ''
              }
            </div>
            ${renderPipStrip({
              message: grammarFeedback || 'Pick the matching grammar pillar.',
              tone: grammarTone,
              ladder: pip.ladder,
              hints: grammarHints(w),
            })}
          </div>

          <div class="hopper-row">
            <button type="button" class="hopper-btn pat-au ${closedGram === 'noun' ? 'is-pip-closed' : ''}" data-gram="noun" ${closedGram === 'noun' ? 'disabled' : ''}><strong>NOUN</strong><small>Person, Place, Thing</small></button>
            <button type="button" class="hopper-btn pat-aw ${closedGram === 'verb' ? 'is-pip-closed' : ''}" data-gram="verb" ${closedGram === 'verb' ? 'disabled' : ''}><strong>VERB</strong><small>Action Word</small></button>
            <button type="button" class="hopper-btn pat-augh ${closedGram === 'adjective' ? 'is-pip-closed' : ''}" data-gram="adjective" ${closedGram === 'adjective' ? 'disabled' : ''}><strong>ADJECTIVE</strong><small>Describes a Noun</small></button>
          </div>
        </div>
      `;
    }

    if (pairIdx < data.wordPairs.length) {
      const pair = data.wordPairs[pairIdx];
      return `
        <div class="studio-card" data-pk="s1-pair">
          <div class="studio-head">
            <h2>Synonyms vs. Antonyms <span class="head-count tabular-num">${pairIdx + 1}/${data.wordPairs.length}</span></h2>
            <p>Do these words mean the same or the opposite?</p>
          </div>

          <div class="pair-stage-box ${solved ? 'is-solved' : ''}">
            <div class="pair-pills glide-in ${pip.ladder.level >= 2 ? 'is-pip-lit' : ''}" data-pk="pair-${pairIdx}">
              <span class="pair-chip">${pair.left}</span>
              <span class="pair-vs">&harr;</span>
              <span class="pair-chip">${pair.right}</span>
            </div>
            ${renderPipStrip({
              message: grammarFeedback || 'Pick Synonym Twins or Antonym Opposites.',
              tone: grammarTone,
              ladder: pip.ladder,
              hints: pairHints(pair),
            })}
            <div class="lever-row">
              <button type="button" class="lever-btn active-am" data-pair-ans="synonym">
                <strong>SYNONYM TWINS</strong>
                <small>Same meaning</small>
              </button>
              <button type="button" class="lever-btn active-pm" data-pair-ans="antonym">
                <strong>ANTONYM OPPOSITES</strong>
                <small>Opposite meaning</small>
              </button>
            </div>
          </div>
        </div>
      `;
    }

    return `
      <div class="studio-card center-stack" data-pk="s1-done">
        <div class="complete-emblem">${icon('check', 28)}</div>
        <h2>Grammar Block-Bridge Complete</h2>
        <p>Every Noun, Verb, Adjective, Synonym, and Antonym snapped cleanly into place.</p>
        <button type="button" class="big-btn gold" data-goto-stage="2">
          ${icon('bug', 17)}
          <span>Enter Insect Lab</span>
          ${icon('chevronRight', 16)}
        </button>
      </div>
    `;
  };

  const renderStage2 = (): string => {
    if (!insectBuilt) {
      const pipNext = pip.ladder.level >= 2 ? insectNextStep(insectState()) : null;
      return `
        <div class="studio-card" data-pk="s2-build">
          <div class="studio-head">
            <h2>Entomologist Insect Builder</h2>
            <p>Snap 3 body parts, attach 6 legs to the Thorax, and add 2 antennae to the Head.</p>
          </div>

          <div class="insect-lab-grid">
            <div class="insect-canvas-col">
              ${renderInsectSvg()}
              <div class="insect-checklist tabular-num">
                <span>Body: <strong>${placedParts.size}/3</strong></span>
                <span>Thorax Legs: <strong>${thoraxLegs}/6</strong></span>
                <span>Antennae: <strong>${antennaeCount}/2</strong></span>
              </div>
            </div>

            <div class="insect-parts-col">
              <div class="parts-group ${pipNext === 'body' ? 'is-pip-target' : ''}">
                <div class="card-tag">1. BODY PARTS</div>
                <div class="row-actions">
                  <button type="button" class="pill-btn ${placedParts.has('head') ? 'gold' : 'primary'}" data-snap-part="head">${placedParts.has('head') ? `${icon('check', 14)} Head` : '+ Head'}</button>
                  <button type="button" class="pill-btn ${placedParts.has('thorax') ? 'gold' : 'primary'}" data-snap-part="thorax">${placedParts.has('thorax') ? `${icon('check', 14)} Thorax` : '+ Thorax'}</button>
                  <button type="button" class="pill-btn ${placedParts.has('abdomen') ? 'gold' : 'primary'}" data-snap-part="abdomen">${placedParts.has('abdomen') ? `${icon('check', 14)} Abdomen` : '+ Abdomen'}</button>
                </div>
              </div>

              <div class="parts-group ${pipNext === 'legs' ? 'is-pip-target' : ''}">
                <div class="card-tag">2. WHERE DO THE 6 LEGS CONNECT?</div>
                <div class="row-actions">
                  <button type="button" class="pill-btn secondary" data-leg-target="head">Head</button>
                  <button type="button" class="pill-btn primary" data-leg-target="thorax">Thorax (+2 Legs)</button>
                  <button type="button" class="pill-btn secondary" data-leg-target="abdomen">Abdomen</button>
                </div>
              </div>

              <div class="parts-group ${pipNext === 'antennae' ? 'is-pip-target' : ''}">
                <div class="card-tag">3. SENSORY ANTENNAE</div>
                <div class="row-actions">
                  <button type="button" class="pill-btn primary" data-action="add-antennae">+ Antenna to Head (${antennaeCount}/2)</button>
                </div>
              </div>

              ${renderPipStrip({
                message: insectFeedback || 'Build a complete 6-legged insect!',
                tone: insectTone,
                ladder: pip.ladder,
                hints: insectBuildHints(insectState()),
              })}
            </div>
          </div>
        </div>
      `;
    }

    const cr = data.creatures[creatureIdx];
    if (!cr) {
      return `
        <div class="studio-card center-stack" data-pk="s2-done">
          <div class="complete-emblem">${icon('check', 28)}</div>
          <h2>Certified Snow-Dome Entomologist</h2>
          <p>You built a true 6-legged insect and spotted why an 8-legged spider is an Arachnid.</p>
          <button type="button" class="big-btn gold" data-goto-stage="3">
            ${icon('sparkle', 17)}
            <span>Enter Movement Break</span>
            ${icon('chevronRight', 16)}
          </button>
        </div>
      `;
    }

    return `
      <div class="studio-card" data-pk="s2-scan">
        <div class="studio-head">
          <h2>Habitat Creature Scanner <span class="head-count tabular-num">${creatureIdx + 1}/${data.creatures.length}</span></h2>
          <p>Check the scan — is this creature a True Insect?</p>
        </div>

        <div class="creature-scan-card glide-in ${solved ? 'is-solved' : ''}" data-pk="cr-${creatureIdx}">
          <div class="creature-emblem">${icon('bug', 36)}</div>
          <h4>${cr.name}</h4>
          <div class="creature-stats tabular-num ${pip.ladder.level >= 2 ? 'is-pip-lit' : ''}">
            <span class="stat-pill">Body Parts: <strong>${cr.bodyParts}</strong></span>
            <span class="stat-pill">Legs: <strong>${cr.legs}</strong></span>
            <span class="stat-pill">Habitat: <strong>${cr.habitat}</strong></span>
          </div>
          ${renderPipStrip({
            message: insectFeedback || 'Scientist rule: 3 body parts + 6 thorax legs = True Insect.',
            tone: insectTone,
            ladder: pip.ladder,
            hints: creatureHints(cr),
          })}
          <div class="lever-row">
            <button type="button" class="lever-btn active-am" data-scan-ans="true">
              <strong>TRUE INSECT</strong>
              <small>3 Body Parts + 6 Legs</small>
            </button>
            <button type="button" class="lever-btn active-pm" data-scan-ans="false">
              <strong>NOT AN INSECT</strong>
              <small>Arachnid / Other</small>
            </button>
          </div>
        </div>
      </div>
    `;
  };

  const renderStage3 = (): string => {
    const items = data.movementBreaks;
    const chosen = selectedBreakIdx >= 0 ? items[selectedBreakIdx] : null;
    const sliceDeg = 360 / items.length;
    const slicesSvg = items
      .map((item, i) => {
        const startRad = ((i * sliceDeg - 90) * Math.PI) / 180;
        const endRad = (((i + 1) * sliceDeg - 90) * Math.PI) / 180;
        const x1 = 110 + Math.cos(startRad) * 100;
        const y1 = 110 + Math.sin(startRad) * 100;
        const x2 = 110 + Math.cos(endRad) * 100;
        const y2 = 110 + Math.sin(endRad) * 100;
        const midRad = (((i + 0.5) * sliceDeg - 90) * Math.PI) / 180;
        const tx = 110 + Math.cos(midRad) * 62;
        const ty = 110 + Math.sin(midRad) * 62 + 5;
        return `
          <path d="M 110 110 L ${x1} ${y1} A 100 100 0 0 1 ${x2} ${y2} Z" fill="${item.color}" stroke="rgba(18,16,36,0.8)" stroke-width="2.5" />
          <text x="${tx}" y="${ty}" text-anchor="middle" font-size="14" font-weight="800" fill="#1a0d2e">${i + 1}</text>
        `;
      })
      .join('');

    const canClaimBreak = selectedBreakIdx >= 0;

    return `
      <div class="studio-card" data-pk="s3-wheel">
        <div class="studio-head">
          <h2>5-Minute Spirit Movement Break</h2>
          <p>Spin the wheel for a cozy body reset and claim your Arena 4 Star.</p>
        </div>

        <div class="wheel-layout">
          <div class="wheel-col">
            <div class="wheel-pointer" aria-hidden="true"></div>
            <svg class="spin-wheel-svg" viewBox="0 0 220 220" width="220" height="220" style="transform: rotate(${wheelDeg}deg); transition: transform 1.2s cubic-bezier(0.2, 0.8, 0.2, 1);">
              ${slicesSvg}
              <circle cx="110" cy="110" r="20" fill="#1a1335" stroke="#fde68a" stroke-width="3" />
            </svg>
            <button type="button" class="big-btn primary" data-action="spin-wheel">
              ${icon('refresh', 16)}
              <span>Spin Wheel</span>
            </button>
          </div>

          <div class="wheel-info-col">
            ${
              chosen
                ? `
              <div class="movement-result-card">
                <div class="mv-title">${chosen.title}</div>
                <p>${chosen.prompt}</p>
              </div>
            `
                : `<div class="movement-result-card"><p>Tap <strong>Spin Wheel</strong> to pick your movement break.</p></div>`
            }

            <div class="movement-timer-box">
              <div class="mv-clock tabular-num">${formatTimer(timerSec)}</div>
              <div class="row-actions center-actions">
                <button type="button" class="pill-btn primary" data-action="toggle-mv-timer">
                  ${icon(timerRunning ? 'pause' : 'play', 15)}
                  <span>${timerRunning ? 'Pause' : 'Start 5:00'}</span>
                </button>
                <button type="button" class="pill-btn secondary" data-action="reset-mv-timer">Reset</button>
              </div>
            </div>

            <button type="button" class="big-btn gold full-width" data-action="claim-movement" ${canClaimBreak ? '' : 'disabled'}>
              ${icon(canClaimBreak ? 'starFilled' : 'lock', 16)}
              <span>${canClaimBreak ? 'Finish Movement Break & Claim Star' : 'Spin Wheel First'}</span>
            </button>
          </div>
        </div>
      </div>
    `;
  };

  const render = () => {
    if (pip.ladder.setPrompt(currentPipPrompt())) closedGram = null;
    const s1 = isStage1Done();
    const s2 = isStage2Done();
    const s3 = isStage3Done();
    const steps: FocusStepSpec[] = [
      { id: '1', label: 'Grammar Block-Bridge', done: s1, unlocked: true },
      { id: '2', label: 'Insect Builder & Scanner', done: s2, unlocked: s1 },
      { id: '3', label: 'Movement Break Wheel', done: s3, unlocked: s1 && s2 },
    ];

    kit.patch(`
      <div class="focus-studio arena-dome">
        ${renderFocusBar({
          title: 'Insect Snow-Dome',
          steps,
          activeStepId: activeStage,
          ctx,
        })}
        ${activeStage === '1' ? renderStage1() : activeStage === '2' ? renderStage2() : renderStage3()}
      </div>
    `);
  };

  /** Solved prompt: calm guided beat with input locked, then the next prompt glides in. */
  const solveWithBeat = (advance: () => void) => {
    solved = true;
    kit.beat.run(BEAT_MS.advance, () => {
      solved = false;
      advance();
      render();
    });
    render();
  };

  const slipWithBeat = (selector: string) => {
    kit.beat.run(BEAT_MS.slip);
    render();
    replayClass(container.querySelector(selector), 'wobble');
  };

  const gotoStage = (next: StageKey) => {
    if (next === '2' && !isStage1Done()) return;
    if (next === '3' && (!isStage1Done() || !isStage2Done())) return;
    if (next === activeStage) return;
    kit.beat.cancel();
    solved = false;
    activeStage = next;
    sfx.playTap();
    render();
  };

  const checkInsectComplete = () => {
    if (placedParts.size === 3 && thoraxLegs === 6 && antennaeCount === 2) {
      sfx.playGoldenCrit();
      ctx.awardGems(20, 'Built True Insect');
      insectTone = 'good';
      insectFeedback = 'True insect complete! Now scan 4 creatures.';
      solveWithBeat(() => {
        insectBuilt = true;
        sfx.playGlideIn();
      });
      return true;
    }
    return false;
  };

  // ---- Delegated events (bound once per arena open) ----
  kit.on('click', '[data-action="close"]', () => {
    sfx.playTap();
    ctx.closeArena();
  });

  kit.on('click', '[data-action="focus-toggle-sfx"]', () => {
    ctx.toggleSfx();
    render();
  });

  kit.on('click', '[data-focus-step]', (btn) => gotoStage(btn.dataset.focusStep as StageKey));
  kit.on('click', '[data-goto-stage]', (btn) => gotoStage(btn.dataset.gotoStage as StageKey));

  kit.on('click', '[data-gram]', (btn) => {
    const w = data.grammarWords[grammarIdx];
    if (!w || kit.beat.busy) return;
    if (btn.dataset.gram === closedGram) return;
    if (btn.dataset.gram === w.category) {
      pip.ladder.hideBubble();
      sfx.playCrystalForge();
      ctx.awardGems(6, `Grammar: ${w.word}`);
      grammarTone = 'good';
      grammarFeedback = `"${w.word}" is a ${w.category}.`;
      solveWithBeat(() => {
        grammarIdx++;
        sfx.playGlideIn();
      });
    } else {
      sfx.playSoftBoing();
      grammarTone = 'warn';
      grammarFeedback = `Rewind Shield: ${w.hint}`;
      pip.ladder.recordMiss();
      slipWithBeat('.ore-stage-box');
    }
  });

  kit.on('click', '[data-pair-ans]', (btn) => {
    const pair = data.wordPairs[pairIdx];
    if (!pair || kit.beat.busy) return;
    if (btn.dataset.pairAns === pair.relation) {
      pip.ladder.hideBubble();
      sfx.playGoldenCrit();
      ctx.awardGems(8, `Pair: ${pair.left}/${pair.right}`);
      grammarTone = 'good';
      grammarFeedback = `"${pair.left}" and "${pair.right}" are ${pair.relation}s.`;
      solveWithBeat(() => {
        pairIdx++;
        if (pairIdx >= data.wordPairs.length) {
          const alreadyDone = isStage1Done();
          ctx.updateState((s) => ({
            ...s,
            dailyBoards: {
              ...s.dailyBoards,
              arena4: { ...s.dailyBoards.arena4, grammarDone: true },
            },
          }));
          if (!alreadyDone) ctx.awardBlocks(10, 'Grammar Block-Bridge');
          const starRes = ctx.completeArena(4);
          if (starRes.newlyAwarded) ctx.toast('Arena 4 Star & +25 Bonus Blocks earned!', 'gold');
        } else {
          sfx.playGlideIn();
        }
      });
    } else {
      sfx.playSoftBoing();
      grammarTone = 'warn';
      grammarFeedback = `Compare "${pair.left}" and "${pair.right}" — same or opposite?`;
      pip.ladder.recordMiss();
      slipWithBeat('.pair-stage-box');
    }
  });

  kit.on('click', '[data-snap-part]', (btn) => {
    if (kit.beat.busy || insectBuilt) return;
    const part = btn.dataset.snapPart!;
    if (placedParts.has(part)) return;
    sfx.playBlockPlace('amethyst');
    placedParts.add(part);
    insectTone = 'good';
    insectFeedback = `Snapped on the ${part.toUpperCase()}.`;
    if (!checkInsectComplete()) render();
  });

  kit.on('click', '[data-leg-target]', (btn) => {
    if (kit.beat.busy || insectBuilt) return;
    const target = btn.dataset.legTarget!;
    if (!placedParts.has('thorax')) {
      sfx.playSoftBoing();
      insectTone = 'warn';
      insectFeedback = 'Snap on the middle Thorax first.';
      pip.ladder.recordMiss();
      slipWithBeat('.insect-parts-col');
      return;
    }
    if (target !== 'thorax') {
      sfx.playSoftBoing();
      insectTone = 'warn';
      insectFeedback = `Insect legs never attach to the ${target} — all 6 legs connect to the Thorax!`;
      pip.ladder.recordMiss();
      slipWithBeat('.insect-parts-col');
      return;
    }
    if (thoraxLegs < 6) {
      sfx.playSparkle();
      thoraxLegs = Math.min(6, thoraxLegs + 2);
      insectTone = 'good';
      insectFeedback = `Attached pair to Thorax (${thoraxLegs}/6).`;
      if (!checkInsectComplete()) render();
    }
  });

  kit.on('click', '[data-action="add-antennae"]', () => {
    if (kit.beat.busy || insectBuilt) return;
    if (!placedParts.has('head')) {
      sfx.playSoftBoing();
      insectTone = 'warn';
      insectFeedback = 'Snap on the Head first for the antennae.';
      pip.ladder.recordMiss();
      slipWithBeat('.insect-parts-col');
      return;
    }
    if (antennaeCount < 2) {
      sfx.playSparkle();
      antennaeCount++;
      insectTone = 'good';
      insectFeedback = `Added antenna #${antennaeCount} to Head.`;
      if (!checkInsectComplete()) render();
    }
  });

  kit.on('click', '[data-scan-ans]', (btn) => {
    const cr = data.creatures[creatureIdx];
    if (!cr || kit.beat.busy) return;
    const guess = btn.dataset.scanAns === 'true';
    if (guess === cr.isInsect) {
      pip.ladder.hideBubble();
      sfx.playGoldenCrit();
      ctx.awardGems(12, `Scanned ${cr.name}`);
      insectTone = 'good';
      insectFeedback = cr.fact;
      solveWithBeat(() => {
        creatureIdx++;
        if (creatureIdx >= data.creatures.length) {
          const alreadyDone = isStage2Done();
          ctx.updateState((s) => ({
            ...s,
            dailyBoards: {
              ...s.dailyBoards,
              arena4: { ...s.dailyBoards.arena4, insectDone: true },
            },
          }));
          if (!alreadyDone) ctx.awardBlocks(10, 'Insect Lab');
          const starRes = ctx.completeArena(4);
          if (starRes.newlyAwarded) ctx.toast('Arena 4 Star & +25 Bonus Blocks earned!', 'gold');
        } else {
          sfx.playGlideIn();
        }
      });
    } else {
      sfx.playSoftBoing();
      insectTone = 'warn';
      insectFeedback = `${cr.name} has ${cr.bodyParts} body parts and ${cr.legs} legs. True insects have 3 parts and 6 legs.`;
      pip.ladder.recordMiss();
      slipWithBeat('.creature-scan-card .lever-row');
    }
  });

  /** Hint 3 — First-Step Rescue: Pip does only the first step; Violet finishes the win. */
  const applyPipRescue = () => {
    if (activeStage === '1' && grammarIdx < data.grammarWords.length) {
      const w = data.grammarWords[grammarIdx];
      const idx = wrongChoiceToClose(GRAM_ORDER.indexOf(w.category), GRAM_ORDER.length, grammarIdx);
      closedGram = GRAM_ORDER[idx] ?? null;
    } else if (activeStage === '2' && !insectBuilt && insectRescueAllowed(insectState())) {
      const next = insectNextStep(insectState());
      if (next === 'body') {
        const part = (['head', 'thorax', 'abdomen'] as const).find((p) => !placedParts.has(p));
        if (part) {
          sfx.playBlockPlace('amethyst');
          placedParts.add(part);
        }
      } else if (next === 'legs') {
        sfx.playSparkle();
        thoraxLegs = Math.min(6, thoraxLegs + 2);
      } else if (antennaeCount < 2) {
        sfx.playSparkle();
        antennaeCount++;
      }
      checkInsectComplete();
    }
  };

  // Ask Pip (zero penalty: never costs Gems, never reveals the answer)
  kit.on('click', '[data-action="ask-pip"]', () => {
    if (kit.beat.busy || currentPipPrompt() === null) return;
    const before = pip.ladder.level;
    const lvl = pip.ladder.ask();
    sfx.playPipWhisper(lvl);
    if (lvl === 3 && before < 3) applyPipRescue();
    render();
  });

  kit.on('click', '[data-action="spin-wheel"]', () => {
    // The wheel glides for 1.2s (patched in place, so the CSS transition actually plays)
    if (!kit.beat.run(1250)) return;
    sfx.playSparkle();
    const idx = Math.floor(Math.random() * data.movementBreaks.length);
    const sliceDeg = 360 / data.movementBreaks.length;
    const targetAngle = 360 - (idx + 0.5) * sliceDeg;
    wheelDeg = wheelDeg + 720 + ((targetAngle - (wheelDeg % 360) + 360) % 360);
    render();
    kit.later(() => {
      selectedBreakIdx = idx;
      sfx.playChampionStep(2);
      render();
    }, 1250);
  });

  kit.on('click', '[data-action="toggle-mv-timer"]', () => {
    sfx.playTap();
    if (timerRunning) {
      stopTimer();
    } else {
      timerRunning = true;
      timerInterval = window.setInterval(() => {
        if (timerSec > 0) {
          timerSec--;
          const clockEl = container.querySelector('.mv-clock');
          if (clockEl) clockEl.textContent = formatTimer(timerSec);
        } else {
          stopTimer();
          sfx.playStarFanfare();
          render();
        }
      }, 1000);
    }
    render();
  });

  kit.on('click', '[data-action="reset-mv-timer"]', () => {
    stopTimer();
    timerSec = 300;
    sfx.playTap();
    render();
  });

  kit.on('click', '[data-action="claim-movement"]', () => {
    if (kit.beat.busy) return;
    if (selectedBreakIdx < 0) {
      sfx.playSoftBoing();
      ctx.toast('Spin the wheel first to pick your break!', 'warn');
      return;
    }
    stopTimer();
    sfx.playGoldenCrit();
    const alreadyDone = isStage3Done();
    if (!alreadyDone) {
      ctx.awardGems(25, 'Spirit Movement Break');
      ctx.awardBlocks(10, 'Spirit Movement Break');
    }
    ctx.updateState((s) => ({
      ...s,
      dailyBoards: {
        ...s.dailyBoards,
        arena4: { ...s.dailyBoards.arena4, movementDone: true },
      },
    }));
    const starRes = ctx.completeArena(4);
    if (starRes.newlyAwarded) {
      ctx.toast('Arena 4 Star & +25 Bonus Blocks earned!', 'gold');
      ctx.closeArena();
    } else if (starRes.eligible) {
      ctx.toast('Snow-Dome complete!', 'gold');
      ctx.closeArena();
    } else {
      render();
    }
  });

  render();

  return {
    destroy: () => {
      stopTimer();
      pip.destroy();
      kit.destroy();
    },
  };
}
