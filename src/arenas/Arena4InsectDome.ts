import { sfx } from '../audio/sfx';
import type { ArenaHostContext, MountedArena } from './types';

type StageKey = 'A' | 'B' | 'C';

/**
 * Arena 4 — Insect Snow-Dome & Spirit Break (Insects + Grammar + 5-Min Movement Reset)
 * - Stage A: Grammar Block-Bridge (Sort 12 Noun/Verb/Adjective words + 6 Synonym Twins vs Antonym Opposites pairs)
 * - Stage B: Entomologist Insect Builder (Head, Thorax, Abdomen + 6 Legs on Thorax + 2 Antennae on Head)
 *            & 4 Habitat/Creature scans (proving 8-leg, 2-part spider = Arachnid, not an insect!)
 * - Stage C: Spirit Week 5-Min Movement Break Wheel + 5:00 timer
 */
export function mountArena4InsectDome(
  container: HTMLElement,
  ctx: ArenaHostContext,
): MountedArena {
  const data = ctx.cartridge.arena4;
  let activeStage: StageKey = 'A';

  // Stage A: Grammar & Syn/Ant
  let grammarIdx = 0;
  let pairIdx = 0;
  let grammarFeedback = '';
  let grammarTone: 'neutral' | 'good' | 'warn' = 'neutral';

  // Stage B: Insect Builder & Habitat Scanner
  const placedParts = new Set<string>();
  let thoraxLegs = 0;
  let antennaeCount = 0;
  let insectBuilt = false;
  let creatureIdx = 0;
  let insectFeedback = '';
  let insectTone: 'neutral' | 'good' | 'warn' = 'neutral';

  // Stage C: Spirit Week Movement Break Wheel
  let wheelDeg = 0;
  let selectedBreakIdx = -1;
  let timerSec = 300;
  let timerRunning = false;
  let timerInterval: number | null = null;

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
      legLines += `<polyline points="124,${y} 84,${y - 8} 68,${y + 12}" fill="none" stroke="#4c1d95" stroke-width="5" stroke-linecap="round" />`;
    }
    for (let i = 0; i < rightCount; i++) {
      const y = 96 + i * 16;
      legLines += `<polyline points="176,${y} 216,${y - 8} 232,${y + 12}" fill="none" stroke="#4c1d95" stroke-width="5" stroke-linecap="round" />`;
    }

    let antennaeLines = '';
    if (antennaeCount >= 1) {
      antennaeLines += `<path d="M 140 50 Q 124 22 108 26" fill="none" stroke="#ec4899" stroke-width="4" stroke-linecap="round" /><circle cx="108" cy="26" r="4" fill="#fbbf24" />`;
    }
    if (antennaeCount >= 2) {
      antennaeLines += `<path d="M 160 50 Q 176 22 192 26" fill="none" stroke="#ec4899" stroke-width="4" stroke-linecap="round" /><circle cx="192" cy="26" r="4" fill="#fbbf24" />`;
    }

    return `
      <svg class="insect-svg" viewBox="0 0 300 245" width="280" height="230">
        <rect x="6" y="6" width="288" height="233" rx="18" fill="#fdf4ff" stroke="#d8b4fe" stroke-width="3" />
        ${antennaeLines}
        ${legLines}
        ${
          hasAbdomen
            ? `<ellipse cx="150" cy="182" rx="34" ry="44" fill="#c084fc" stroke="#6b21a8" stroke-width="3" /><text x="150" y="186" text-anchor="middle" font-size="11" font-weight="800" fill="#ffffff">ABDOMEN</text>`
            : `<ellipse cx="150" cy="182" rx="34" ry="44" fill="none" stroke="#cbd5e1" stroke-dasharray="6 4" stroke-width="2.5" /><text x="150" y="186" text-anchor="middle" font-size="11" fill="#94a3b8">Abdomen</text>`
        }
        ${
          hasThorax
            ? `<ellipse cx="150" cy="112" rx="28" ry="26" fill="#f472b6" stroke="#9d174d" stroke-width="3" /><text x="150" y="116" text-anchor="middle" font-size="11" font-weight="800" fill="#ffffff">THORAX</text>`
            : `<ellipse cx="150" cy="112" rx="28" ry="26" fill="none" stroke="#cbd5e1" stroke-dasharray="6 4" stroke-width="2.5" /><text x="150" y="116" text-anchor="middle" font-size="11" fill="#94a3b8">Thorax</text>`
        }
        ${
          hasHead
            ? `<circle cx="150" cy="64" r="22" fill="#a855f7" stroke="#581c87" stroke-width="3" /><circle cx="142" cy="58" r="3.5" fill="#fff" /><circle cx="158" cy="58" r="3.5" fill="#fff" /><text x="150" y="75" text-anchor="middle" font-size="10" font-weight="800" fill="#ffffff">HEAD</text>`
            : `<circle cx="150" cy="64" r="22" fill="none" stroke="#cbd5e1" stroke-dasharray="6 4" stroke-width="2.5" /><text x="150" y="68" text-anchor="middle" font-size="11" fill="#94a3b8">Head</text>`
        }
      </svg>
    `;
  };

  const renderStageA = (): string => {
    if (grammarIdx < data.grammarWords.length) {
      const w = data.grammarWords[grammarIdx];
      return `
        <div class="stage-card">
          <div class="stage-intro">
            <h3>Stage A1: Grammar Block-Bridge (${grammarIdx + 1} / ${data.grammarWords.length})</h3>
            <p>Sort each winter word into its <strong>Noun</strong> (person/place/thing), <strong>Verb</strong> (action), or <strong>Adjective</strong> (describing word) crystal pillar!</p>
          </div>

          <div class="ore-stage-box">
            <div class="ore-crystal-block">
              <span class="ore-word">${w.word}</span>
            </div>
            <div class="feedback-banner tone-${grammarTone}">${grammarFeedback || 'Pick the crystal grammar pillar to lay the next bridge block!'}</div>
          </div>

          <div class="hopper-row">
            <button type="button" class="hopper-btn pat-au" data-gram="noun"><strong>NOUN</strong><small>Person, Place, or Thing</small></button>
            <button type="button" class="hopper-btn pat-aw" data-gram="verb"><strong>VERB</strong><small>Action Word!</small></button>
            <button type="button" class="hopper-btn pat-augh" data-gram="adjective"><strong>ADJECTIVE</strong><small>Describes a Noun</small></button>
          </div>
        </div>
      `;
    }

    if (pairIdx < data.wordPairs.length) {
      const pair = data.wordPairs[pairIdx];
      return `
        <div class="stage-card">
          <div class="stage-intro">
            <h3>Stage A2: Synonym Twins vs. Antonym Opposites (${pairIdx + 1} / ${data.wordPairs.length})</h3>
            <p>Are these two winter words <strong>Synonym Twins</strong> (same meaning) or <strong>Antonym Opposites</strong> (opposite meaning)?</p>
          </div>

          <div class="pair-stage-box">
            <div class="pair-pills">
              <span class="pair-chip">${pair.left}</span>
              <span class="pair-vs">↔</span>
              <span class="pair-chip">${pair.right}</span>
            </div>
            <div class="feedback-banner tone-${grammarTone}">${grammarFeedback || 'Decide if they mean the same or the opposite!'}</div>
            <div class="lever-row">
              <button type="button" class="lever-btn active-am" data-pair-ans="synonym">👯 SYNONYM TWINS<br/><small>Same / Almost Same Meaning</small></button>
              <button type="button" class="lever-btn active-pm" data-pair-ans="antonym">⚡ ANTONYM OPPOSITES<br/><small>Opposite Meaning</small></button>
            </div>
          </div>
        </div>
      `;
    }

    return `
      <div class="stage-card center-stack">
        <h3>🌉 Grammar Block-Bridge Complete!</h3>
        <p>Every Noun, Verb, Adjective, Synonym, and Antonym snapped into place!</p>
        <button type="button" class="big-btn gold" data-goto-stage="B">🦋 Enter Stage B: Entomologist Insect Lab →</button>
      </div>
    `;
  };

  const renderStageB = (): string => {
    if (!insectBuilt) {
      return `
        <div class="stage-card">
          <div class="stage-intro">
            <h3>Stage B1: Entomologist Insect Builder</h3>
            <p>Build a real Snow-Dome Insect: snap on the <strong>3 Body Parts (Head, Thorax, Abdomen)</strong>, attach <strong>6 Legs to the Thorax</strong>, and add <strong>2 Antennae to the Head</strong>!</p>
          </div>

          <div class="insect-lab-grid">
            <div class="insect-canvas-col">
              ${renderInsectSvg()}
              <div class="insect-checklist">
                <span>Body Parts: <strong>${placedParts.size}/3</strong></span>
                <span>Thorax Legs: <strong>${thoraxLegs}/6</strong></span>
                <span>Antennae: <strong>${antennaeCount}/2</strong></span>
              </div>
            </div>

            <div class="insect-parts-col">
              <div class="parts-group">
                <div class="card-tag">1. SNAP 3 MAIN BODY PARTS</div>
                <div class="row-actions">
                  <button type="button" class="pill-btn ${placedParts.has('head') ? 'gold' : 'primary'}" data-snap-part="head">${placedParts.has('head') ? '✓ Head' : '+ Head'}</button>
                  <button type="button" class="pill-btn ${placedParts.has('thorax') ? 'gold' : 'primary'}" data-snap-part="thorax">${placedParts.has('thorax') ? '✓ Thorax' : '+ Thorax'}</button>
                  <button type="button" class="pill-btn ${placedParts.has('abdomen') ? 'gold' : 'primary'}" data-snap-part="abdomen">${placedParts.has('abdomen') ? '✓ Abdomen' : '+ Abdomen'}</button>
                </div>
              </div>

              <div class="parts-group">
                <div class="card-tag">2. ATTACH 6 LEGS — WHERE DO INSECT LEGS CONNECT?</div>
                <div class="row-actions">
                  <button type="button" class="pill-btn secondary" data-leg-target="head">Attach to Head</button>
                  <button type="button" class="pill-btn primary" data-leg-target="thorax">Attach Pair to Thorax (+2)</button>
                  <button type="button" class="pill-btn secondary" data-leg-target="abdomen">Attach to Abdomen</button>
                </div>
              </div>

              <div class="parts-group">
                <div class="card-tag">3. ADD 2 SENSORY ANTENNAE</div>
                <div class="row-actions">
                  <button type="button" class="pill-btn primary" data-action="add-antennae">+ Add Antenna to Head (${antennaeCount}/2)</button>
                </div>
              </div>

              <div class="feedback-banner tone-${insectTone}">${insectFeedback || 'Snap together all 3 body parts, 6 thorax legs, and 2 antennae!'}</div>
            </div>
          </div>
        </div>
      `;
    }

    const cr = data.creatures[creatureIdx];
    if (!cr) {
      return `
        <div class="stage-card center-stack">
          <h3>🦋 Certified Snow-Dome Entomologist!</h3>
          <p>You built a true 6-legged insect AND spotted why an 8-legged spider is an Arachnid! Time for a Spirit Week Movement Reset!</p>
          <button type="button" class="big-btn gold" data-goto-stage="C">🪩 Enter Stage C: Spirit Week Movement Wheel →</button>
        </div>
      `;
    }

    return `
      <div class="stage-card">
        <div class="stage-intro">
          <h3>Stage B2: Habitat &amp; Creature Scanner (${creatureIdx + 1} / ${data.creatures.length})</h3>
          <p>Inspect each creature's body parts, legs, and habitat — is it a <strong>True Insect</strong> or <strong>Not an Insect</strong>?</p>
        </div>

        <div class="creature-scan-card">
          <div class="creature-emoji">${cr.emoji}</div>
          <h4>${cr.name}</h4>
          <div class="creature-stats">
            <span class="stat-pill">Body Parts: <strong>${cr.bodyParts}</strong></span>
            <span class="stat-pill">Legs: <strong>${cr.legs}</strong></span>
            <span class="stat-pill">Habitat: <strong>${cr.habitat}</strong></span>
          </div>
          <div class="feedback-banner tone-${insectTone}">${insectFeedback || 'Remember the Scientist Rule: 3 body parts + 6 thorax legs = True Insect!'}</div>
          <div class="lever-row">
            <button type="button" class="lever-btn active-am" data-scan-ans="true">🦋 TRUE INSECT!<br/><small>3 Body Parts + 6 Legs</small></button>
            <button type="button" class="lever-btn active-pm" data-scan-ans="false">🕷️ NOT AN INSECT<br/><small>Arachnid / Different Group</small></button>
          </div>
        </div>
      </div>
    `;
  };

  const renderStageC = (): string => {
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
        const ty = 110 + Math.sin(midRad) * 62 + 6;
        return `
          <path d="M 110 110 L ${x1} ${y1} A 100 100 0 0 1 ${x2} ${y2} Z" fill="${item.color}" stroke="#ffffff" stroke-width="2.5" />
          <text x="${tx}" y="${ty}" text-anchor="middle" font-size="22">${item.emoji}</text>
        `;
      })
      .join('');

    const db = ctx.getState().dailyBoards.arena4;
    const readyForStar = db.grammarDone && db.insectDone;
    const canClaimBreak = selectedBreakIdx >= 0;

    return `
      <div class="stage-card">
        <div class="stage-intro">
          <h3>Stage C: Spirit Week 5-Min Movement Break Wheel</h3>
          <p>Spin the wheel for a fun body reset! Shake out the wiggles and claim instant Gems${readyForStar ? ' + your Arena 4 Star' : ''}!</p>
        </div>

        <div class="wheel-layout">
          <div class="wheel-col">
            <div class="wheel-pointer">▼</div>
            <svg class="spin-wheel-svg" viewBox="0 0 220 220" width="220" height="220" style="transform: rotate(${wheelDeg}deg); transition: transform 1.2s cubic-bezier(0.2, 0.8, 0.2, 1);">
              ${slicesSvg}
              <circle cx="110" cy="110" r="20" fill="#ffffff" stroke="#6b21a8" stroke-width="4" />
            </svg>
            <button type="button" class="big-btn primary" data-action="spin-wheel">🎡 Spin Movement Wheel!</button>
          </div>

          <div class="wheel-info-col">
            ${
              chosen
                ? `
              <div class="movement-result-card">
                <div class="mv-title">${chosen.emoji} ${chosen.title}</div>
                <p>${chosen.prompt}</p>
              </div>
            `
                : `<div class="movement-result-card"><p>Tap <strong>Spin Movement Wheel!</strong> to pick your Spirit Week movement break!</p></div>`
            }

            <div class="movement-timer-box">
              <div class="mv-clock">${formatTimer(timerSec)}</div>
              <div class="row-actions">
                <button type="button" class="pill-btn primary" data-action="toggle-mv-timer">${timerRunning ? '⏸ Pause' : '▶ Start 5:00 Timer'}</button>
                <button type="button" class="pill-btn secondary" data-action="reset-mv-timer">Reset</button>
              </div>
            </div>

            <button type="button" class="big-btn gold" data-action="claim-movement" ${canClaimBreak ? '' : 'disabled'}>
              ${
                !canClaimBreak
                  ? '🎡 Spin the Wheel First to Pick Your Break!'
                  : readyForStar
                    ? '⭐ Movement Break Complete! Claim Gems & Arena 4 Star'
                    : '🪩 Movement Break Complete! Claim +25 Gems'
              }
            </button>
          </div>
        </div>
      </div>
    `;
  };

  const render = () => {
    const db = ctx.getState().dailyBoards.arena4;
    container.innerHTML = `
      <div class="arena-shell">
        <div class="arena-header">
          <div>
            <div class="arena-kicker">ARENA 4 • INSECT SNOW-DOME &amp; SPIRIT BREAK</div>
            <h2>🦋 Grammar, Insects &amp; Movement Reset</h2>
          </div>
          <button type="button" class="pill-btn secondary" data-action="close">Return to Island</button>
        </div>

        <div class="stage-tabs">
          <button type="button" class="stage-tab ${activeStage === 'A' ? 'active' : ''}" data-goto-stage="A">
            A. Grammar Block-Bridge ${db.grammarDone ? '✓' : ''}
          </button>
          <button type="button" class="stage-tab ${activeStage === 'B' ? 'active' : ''}" data-goto-stage="B">
            B. Insect Builder &amp; Scanner ${db.insectDone ? '✓' : ''}
          </button>
          <button type="button" class="stage-tab ${activeStage === 'C' ? 'active' : ''}" data-goto-stage="C">
            C. 5-Min Movement Wheel ${db.movementDone ? '✓' : ''}
          </button>
        </div>

        ${activeStage === 'A' ? renderStageA() : activeStage === 'B' ? renderStageB() : renderStageC()}
      </div>
    `;

    wireEvents();
  };

  const wireEvents = () => {
    container.querySelector('[data-action="close"]')?.addEventListener('click', () => {
      sfx.playTap();
      ctx.closeArena();
    });

    container.querySelectorAll<HTMLButtonElement>('[data-goto-stage]').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeStage = btn.dataset.gotoStage as StageKey;
        sfx.playTap();
        render();
      });
    });

    // Stage A: Grammar & Syn/Ant
    container.querySelectorAll<HTMLButtonElement>('[data-gram]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const w = data.grammarWords[grammarIdx];
        if (!w) return;
        if (btn.dataset.gram === w.category) {
          sfx.playSparkle();
          ctx.awardGems(6, `Grammar: ${w.word}`);
          grammarIdx++;
          grammarTone = 'good';
          grammarFeedback = `✨ "${w.word}" is a ${w.category}!`;
        } else {
          sfx.playRewindWobble();
          grammarTone = 'warn';
          grammarFeedback = `🛡️ Rewind Shield! ${w.hint}`;
        }
        render();
      });
    });

    container.querySelectorAll<HTMLButtonElement>('[data-pair-ans]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const pair = data.wordPairs[pairIdx];
        if (!pair) return;
        if (btn.dataset.pairAns === pair.relation) {
          sfx.playGoldenCrit();
          ctx.awardGems(8, `Word Pair: ${pair.left}/${pair.right}`);
          pairIdx++;
          grammarTone = 'good';
          grammarFeedback = `✨ Correct! "${pair.left}" and "${pair.right}" are ${pair.relation}s!`;
          if (pairIdx >= data.wordPairs.length) {
            ctx.updateState((s) => ({
              ...s,
              dailyBoards: {
                ...s.dailyBoards,
                arena4: { ...s.dailyBoards.arena4, grammarDone: true },
              },
            }));
            const starRes = ctx.completeArena(4);
            if (starRes.newlyAwarded) {
              ctx.toast('⭐ Arena 4 Star Earned! Snow-Dome Explorer!', 'gold');
            }
          }
        } else {
          sfx.playRewindWobble();
          grammarTone = 'warn';
          grammarFeedback = `🛡️ Think about "${pair.left}" and "${pair.right}" — do they match like twins or stand on opposite sides?`;
        }
        render();
      });
    });

    // Stage B: Insect Builder & Scanner
    container.querySelectorAll<HTMLButtonElement>('[data-snap-part]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const part = btn.dataset.snapPart!;
        sfx.playTap();
        placedParts.add(part);
        insectTone = 'good';
        insectFeedback = `Snapped on the ${part.toUpperCase()}!`;
        checkInsectComplete();
        render();
      });
    });

    container.querySelectorAll<HTMLButtonElement>('[data-leg-target]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const target = btn.dataset.legTarget!;
        if (!placedParts.has('thorax')) {
          sfx.playRewindWobble();
          insectTone = 'warn';
          insectFeedback = '🛡️ Snap on the middle Thorax body part first so the legs have a place to attach!';
          render();
          return;
        }
        if (target !== 'thorax') {
          sfx.playRewindWobble();
          insectTone = 'warn';
          insectFeedback = `🛡️ Good scientist check! Insect legs NEVER grow on the ${target} — all 6 legs attach right to the middle THORAX!`;
          render();
          return;
        }
        if (thoraxLegs < 6) {
          sfx.playSparkle();
          thoraxLegs = Math.min(6, thoraxLegs + 2);
          insectTone = 'good';
          insectFeedback = `✨ Attached a pair of legs to the Thorax (${thoraxLegs}/6)!`;
          checkInsectComplete();
          render();
        }
      });
    });

    container.querySelector('[data-action="add-antennae"]')?.addEventListener('click', () => {
      if (!placedParts.has('head')) {
        sfx.playRewindWobble();
        insectTone = 'warn';
        insectFeedback = '🛡️ Snap on the HEAD first so your insect has a spot for its 2 antennae!';
        render();
        return;
      }
      if (antennaeCount < 2) {
        sfx.playSparkle();
        antennaeCount++;
        insectTone = 'good';
        insectFeedback = `✨ Added glowing antenna #${antennaeCount} to the Head!`;
        checkInsectComplete();
        render();
      }
    });

    container.querySelectorAll<HTMLButtonElement>('[data-scan-ans]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const cr = data.creatures[creatureIdx];
        if (!cr) return;
        const guess = btn.dataset.scanAns === 'true';
        if (guess === cr.isInsect) {
          sfx.playGoldenCrit();
          ctx.awardGems(12, `Scanned ${cr.name}`);
          creatureIdx++;
          insectTone = 'good';
          insectFeedback = `✅ ${cr.fact}`;
          if (creatureIdx >= data.creatures.length) {
            ctx.updateState((s) => ({
              ...s,
              dailyBoards: {
                ...s.dailyBoards,
                arena4: { ...s.dailyBoards.arena4, insectDone: true },
              },
            }));
            const starRes = ctx.completeArena(4);
            if (starRes.newlyAwarded) {
              ctx.toast('⭐ Arena 4 Star Earned! Snow-Dome Explorer!', 'gold');
            }
          }
        } else {
          sfx.playRewindWobble();
          insectTone = 'warn';
          insectFeedback = `🛡️ Check the scanner numbers! ${cr.name} has ${cr.bodyParts} body parts and ${cr.legs} legs. Remember: insects have 3 body parts and 6 legs!`;
        }
        render();
      });
    });

    // Stage C: Movement Break Wheel
    container.querySelector('[data-action="spin-wheel"]')?.addEventListener('click', () => {
      sfx.playSparkle();
      const idx = Math.floor(Math.random() * data.movementBreaks.length);
      selectedBreakIdx = idx;
      const sliceDeg = 360 / data.movementBreaks.length;
      const targetAngle = 360 - (idx + 0.5) * sliceDeg;
      wheelDeg = wheelDeg + 720 + ((targetAngle - (wheelDeg % 360) + 360) % 360);
      render();
    });

    container.querySelector('[data-action="toggle-mv-timer"]')?.addEventListener('click', () => {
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

    container.querySelector('[data-action="reset-mv-timer"]')?.addEventListener('click', () => {
      stopTimer();
      timerSec = 300;
      sfx.playTap();
      render();
    });

    container.querySelector('[data-action="claim-movement"]')?.addEventListener('click', () => {
      if (selectedBreakIdx < 0) {
        sfx.playRewindWobble();
        ctx.toast('🎡 Spin the Movement Wheel first to pick your Spirit Week break!', 'warn');
        return;
      }
      stopTimer();
      sfx.playGoldenCrit();
      if (!ctx.getState().dailyBoards.arena4.movementDone) {
        ctx.awardGems(25, 'Spirit Week Movement Break');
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
        ctx.toast('⭐ Arena 4 Star Earned! Snow-Dome Explorer!', 'gold');
        ctx.closeArena();
      } else if (starRes.eligible) {
        ctx.toast('🪩 Movement Break Complete! Weekly ⭐ already glowing!', 'gold');
        ctx.closeArena();
      } else {
        ctx.toast(
          `🪩 Movement Break Complete! Finish ${starRes.missingStages.join(' & ')} to unlock your ⭐ Arena 4 Star!`,
          'gold',
        );
        render();
      }
    });
  };

  const checkInsectComplete = () => {
    if (placedParts.size === 3 && thoraxLegs === 6 && antennaeCount === 2) {
      sfx.playGoldenCrit();
      ctx.awardGems(20, 'Built True Insect');
      insectBuilt = true;
      insectTone = 'good';
      insectFeedback = '🎉 True Insect Complete! Now test your scientist eyes on 4 Snow-Dome creatures!';
    }
  };

  render();

  return {
    destroy: () => {
      stopTimer();
    },
  };
}
