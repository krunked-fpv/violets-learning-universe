import { sfx } from '../audio/sfx';
import { MOSAIC_PALETTE } from '../state/storage';
import type { ArenaHostContext, MountedArena } from './types';

type StageKey = 'A' | 'B' | 'C';

const STAMPS: Record<string, { label: string; emoji: string; colorIdx: number; coords: [number, number][] }> = {
  heart: {
    label: 'Heart',
    emoji: '💖',
    colorIdx: 2,
    coords: [
      [1, 0], [2, 0], [4, 0], [5, 0],
      [0, 1], [1, 1], [2, 1], [3, 1], [4, 1], [5, 1], [6, 1],
      [0, 2], [1, 2], [2, 2], [3, 2], [4, 2], [5, 2], [6, 2],
      [1, 3], [2, 3], [3, 3], [4, 3], [5, 3],
      [2, 4], [3, 4], [4, 4],
      [3, 5],
    ],
  },
  star: {
    label: 'Star',
    emoji: '⭐',
    colorIdx: 3,
    coords: [
      [3, 0],
      [3, 1],
      [0, 2], [1, 2], [2, 2], [3, 2], [4, 2], [5, 2], [6, 2],
      [1, 3], [2, 3], [3, 3], [4, 3], [5, 3],
      [2, 4], [3, 4], [4, 4],
      [1, 5], [5, 5],
    ],
  },
  snowflake: {
    label: 'Snowflake',
    emoji: '❄️',
    colorIdx: 4,
    coords: [
      [3, 0], [1, 1], [3, 1], [5, 1],
      [2, 2], [3, 2], [4, 2],
      [0, 3], [1, 3], [2, 3], [3, 3], [4, 3], [5, 3], [6, 3],
      [2, 4], [3, 4], [4, 4],
      [1, 5], [3, 5], [5, 5], [3, 6],
    ],
  },
  crown: {
    label: 'Crown',
    emoji: '👑',
    colorIdx: 3,
    coords: [
      [0, 0], [3, 0], [6, 0],
      [0, 1], [1, 1], [3, 1], [5, 1], [6, 1],
      [0, 2], [1, 2], [2, 2], [3, 2], [4, 2], [5, 2], [6, 2],
      [0, 3], [1, 3], [2, 3], [3, 3], [4, 3], [5, 3], [6, 3],
    ],
  },
};

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function highlightQuotes(text: string): string {
  return text.replace(/"([^"]+)"/g, `<span class="quote-highlight">“$1”</span>`);
}

/**
 * Arena 5 — Cozy Cabin Studio (Fluency Reading + Opinion Paragraph + Live 3D Voxel Art Easel)
 * - Stage A: Live-Pet Reading Stage (2 kid-sports passages w/ highlighted quotation marks + 2 comp questions each
 *            + optional pure-local AnalyserNode Mic Sparkle Bar so active pet bounces as she reads aloud!)
 * - Stage B: 4-Block Opinion Paragraph Builder + Personal Narrative Card + 3-Point Self-Editor
 * - Stage C: Live 16x16 Voxel Mosaic Easel + Stamps (Heart, Star, Snowflake, Crown) + "Hang On My 3D Island!"
 */
export function mountArena5CozyCabin(
  container: HTMLElement,
  ctx: ArenaHostContext,
): MountedArena {
  const data = ctx.cartridge.arena5;
  let activeStage: StageKey = 'A';

  // Stage A: Fluency Reading & optional local Mic Sparkle Bar
  let passageIdx = 0;
  const answeredQuestions = new Set<string>();
  let readingFeedback = '';
  let readingTone: 'neutral' | 'good' | 'warn' = 'neutral';
  let micActive = false;
  let micPending = false;
  let micRequestToken = 0;
  let destroyed = false;
  let micStatus = 'Optional: Turn on Mic Sparkle Bar so your pet dances while you read aloud!';
  let micStream: MediaStream | null = null;
  let micAudioCtx: AudioContext | null = null;
  let micRaf: number | null = null;

  // Stage B: Opinion Paragraph + Personal Narrative
  let topicIdx = 0;
  let r1Idx = 0;
  let r2Idx = 0;
  let concIdx = 0;
  let narrativePromptIdx = 0;
  let narrativeText = 'Today I showed Integrity by helping clean up our snowy art table.';
  const selfChecks = new Set<string>();

  // Stage C: Live 16x16 Voxel Mosaic Easel
  let pixels: number[] = Array.from(ctx.getState().mosaicPixels).map((ch) => parseInt(ch, 10) || 0);
  let activeColor = 1; // Frosted amethyst
  let activeStamp: string | null = null;
  let painting = false;

  const onWindowPointerUp = () => {
    painting = false;
  };
  window.addEventListener('pointerup', onWindowPointerUp);
  window.addEventListener('pointercancel', onWindowPointerUp);

  const stopMic = () => {
    micRequestToken++;
    micPending = false;
    if (micRaf !== null) {
      cancelAnimationFrame(micRaf);
      micRaf = null;
    }
    micStream?.getTracks().forEach((t) => t.stop());
    micStream = null;
    micAudioCtx?.close().catch(() => {});
    micAudioCtx = null;
    micActive = false;
  };

  const startMic = async () => {
    if (micActive || micPending) {
      stopMic();
      micStatus = 'Mic Sparkle Bar paused — you can keep reading aloud anytime!';
      if (!destroyed && activeStage === 'A') render();
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      micStatus = 'No microphone detected on this browser — reading aloud without mic works great!';
      if (!destroyed && activeStage === 'A') render();
      return;
    }

    const myToken = ++micRequestToken;
    micPending = true;
    micStatus = 'Waiting for microphone permission…';
    if (!destroyed && activeStage === 'A') render();

    let stream: MediaStream | null = null;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (destroyed || activeStage !== 'A' || myToken !== micRequestToken) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }

      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) {
        stream.getTracks().forEach((t) => t.stop());
        micPending = false;
        micStatus = 'Audio meter unavailable on this browser — reading aloud without mic works great!';
        if (!destroyed && activeStage === 'A') render();
        return;
      }

      const audioCtx = new AudioCtx();
      if (destroyed || activeStage !== 'A' || myToken !== micRequestToken) {
        stream.getTracks().forEach((t) => t.stop());
        audioCtx.close().catch(() => {});
        return;
      }

      const source = audioCtx.createMediaStreamSource(stream);
      const analyser = audioCtx.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);

      micPending = false;
      micStream = stream;
      micAudioCtx = audioCtx;
      micActive = true;
      micStatus = '✨ Mic Sparkle Bar LIVE (100% local — never recorded)! Read with expressive voices!';
      render();

      const samples = new Uint8Array(analyser.frequencyBinCount);
      const loop = () => {
        if (!micActive || destroyed || activeStage !== 'A' || myToken !== micRequestToken) {
          micRaf = null;
          return;
        }
        micRaf = requestAnimationFrame(loop);
        analyser.getByteTimeDomainData(samples);
        let peak = 0;
        for (let i = 0; i < samples.length; i++) {
          const v = Math.abs(samples[i] - 128) / 128;
          if (v > peak) peak = v;
        }
        const pct = Math.min(100, Math.round(peak * 260));
        const fill = container.querySelector<HTMLElement>('[data-role="mic-bar-fill"]');
        const pet = container.querySelector<HTMLElement>('[data-role="reading-pet"]');
        if (fill) fill.style.width = `${pct}%`;
        if (pet) {
          const lift = Math.min(22, Math.round(peak * 65));
          pet.style.transform = `translateY(-${lift}px) scale(${1 + peak * 0.25})`;
        }
      };
      micRaf = requestAnimationFrame(loop);
    } catch {
      stream?.getTracks().forEach((t) => t.stop());
      if (destroyed || activeStage !== 'A' || myToken !== micRequestToken) {
        return;
      }
      stopMic();
      micStatus = 'Microphone permission declined — no problem! Read aloud with your pet cheering you on!';
      render();
    }
  };

  const applyStampAt = (col: number, row: number, stampKey: string) => {
    const stamp = STAMPS[stampKey];
    if (!stamp) return;
    const offC = Math.max(0, Math.min(9, col - 3));
    const offR = Math.max(0, Math.min(9, row - 3));
    for (const [dx, dy] of stamp.coords) {
      const c = offC + dx;
      const r = offR + dy;
      if (c >= 0 && c < 16 && r >= 0 && r < 16) {
        pixels[r * 16 + c] = stamp.colorIdx;
      }
    }
  };

  const renderStageA = (): string => {
    const p = data.passages[passageIdx];
    const activePetId = ctx.getState().activePetId;
    const petSpec = ctx.cartridge.pets.find((pet) => pet.id === activePetId) ?? ctx.cartridge.pets[0];
    const allQsAnswered = data.passages.every((pas) =>
      pas.questions.every((q) => answeredQuestions.has(q.id)),
    );

    return `
      <div class="stage-card">
        <div class="stage-intro">
          <h3>Stage A: Live-Pet Reading Stage (${passageIdx + 1} / ${data.passages.length})</h3>
          <p>Use expressive character voices inside the glowing <span class="quote-highlight">“quotation marks”</span>!</p>
        </div>

        <div class="reading-pet-bar">
          <div class="reading-pet-avatar" data-role="reading-pet">${petSpec.emoji}</div>
          <div class="mic-bar-info">
            <div class="mic-status-row">
              <strong>${petSpec.name} the ${petSpec.species} is listening!</strong>
              <button type="button" class="pill-btn ${micActive || micPending ? 'gold' : 'secondary'}" data-action="toggle-mic">
                ${micPending ? '⏳ Cancel Mic Request' : micActive ? '🎤 Stop Mic Sparkle Bar' : '🎤 Optional Mic Sparkle Bar'}
              </button>
            </div>
            <div class="mic-meter"><div class="mic-meter-fill" data-role="mic-bar-fill" style="width:${micActive ? 12 : 0}%"></div></div>
            <small class="muted-note">${micStatus}</small>
          </div>
        </div>

        <div class="passage-tabs">
          ${data.passages
            .map(
              (pas, idx) => `
            <button type="button" class="pill-btn ${idx === passageIdx ? 'primary' : 'secondary'}" data-passage="${idx}">
              ${pas.sportEmoji} Story ${idx + 1}: ${pas.title}
            </button>
          `,
            )
            .join('')}
        </div>

        <article class="passage-box">
          <h4>${p.sportEmoji} ${p.title}</h4>
          ${p.paragraphs.map((para) => `<p>${highlightQuotes(para)}</p>`).join('')}
        </article>

        <div class="comp-questions">
          ${p.questions
            .map(
              (q) => `
            <div class="comp-q-card ${answeredQuestions.has(q.id) ? 'done' : ''}">
              <div class="comp-q-prompt">${answeredQuestions.has(q.id) ? '✅ ' : '❓ '}${q.prompt}</div>
              <div class="comp-choices">
                ${q.choices
                  .map(
                    (c, ci) => `
                  <button type="button" class="comp-choice-btn" data-q-id="${q.id}" data-choice="${ci}">${c}</button>
                `,
                  )
                  .join('')}
              </div>
            </div>
          `,
            )
            .join('')}
        </div>

        <div class="feedback-banner tone-${readingTone}">${readingFeedback || 'Read aloud with expression, then answer both story questions!'}</div>

        <div class="stage-footer">
          <span>Questions mastered: ${answeredQuestions.size} / 4</span>
          <button type="button" class="big-btn ${allQsAnswered ? 'gold' : 'primary'}" data-goto-stage="B">
            Next: Stage B Opinion &amp; Narrative Studio →
          </button>
        </div>
      </div>
    `;
  };

  const renderStageB = (): string => {
    const ob = data.opinionBlocks;
    const paragraph = `${ob.topics[topicIdx]} ${ob.reasons1[r1Idx]} ${ob.reasons2[r2Idx]} ${ob.conclusions[concIdx]}`;
    const allSelfChecked = selfChecks.size >= 3;

    return `
      <div class="stage-card">
        <div class="stage-intro">
          <h3>Stage B: 4-Block Opinion &amp; Personal Narrative Studio</h3>
          <p>Snap together a strong 4-part Opinion Paragraph, then polish your mini Personal Narrative with the 3-Point Self-Editor!</p>
        </div>

        <div class="opinion-builder">
          <div class="opinion-row">
            <label>1. Topic Sentence</label>
            <select data-op="topic">
              ${ob.topics.map((t, i) => `<option value="${i}" ${i === topicIdx ? 'selected' : ''}>${t}</option>`).join('')}
            </select>
          </div>
          <div class="opinion-row">
            <label>2. Reason 1</label>
            <select data-op="r1">
              ${ob.reasons1.map((t, i) => `<option value="${i}" ${i === r1Idx ? 'selected' : ''}>${t}</option>`).join('')}
            </select>
          </div>
          <div class="opinion-row">
            <label>3. Reason 2</label>
            <select data-op="r2">
              ${ob.reasons2.map((t, i) => `<option value="${i}" ${i === r2Idx ? 'selected' : ''}>${t}</option>`).join('')}
            </select>
          </div>
          <div class="opinion-row">
            <label>4. Conclusion</label>
            <select data-op="conc">
              ${ob.conclusions.map((t, i) => `<option value="${i}" ${i === concIdx ? 'selected' : ''}>${t}</option>`).join('')}
            </select>
          </div>

          <div class="assembled-paragraph">
            <div class="card-tag">✨ YOUR ASSEMBLED OPINION PARAGRAPH</div>
            <p>${paragraph}</p>
          </div>
        </div>

        <div class="narrative-card">
          <div class="card-tag">📖 MINI PERSONAL NARRATIVE CARD</div>
          <div class="row-actions">
            ${data.narrativePrompts
              .map(
                (_np, i) =>
                  `<button type="button" class="pill-btn ${i === narrativePromptIdx ? 'primary' : 'secondary'}" data-nar-prompt="${i}">Prompt ${i + 1}</button>`,
              )
              .join('')}
          </div>
          <p class="muted-note"><strong>Spark:</strong> ${data.narrativePrompts[narrativePromptIdx]}</p>
          <textarea class="narrative-input" rows="3" data-role="narrative-text">${escapeHtml(narrativeText)}</textarea>

          <div class="self-editor-row">
            <strong>3-Point Self-Editor:</strong>
            ${[
              { id: 'cap', label: 'Capital Letter' },
              { id: 'space', label: 'Finger Spaces' },
              { id: 'end', label: 'Ending Punctuation (. ! ?)' },
            ]
              .map(
                (item) => `
              <button type="button" class="check-chip ${selfChecks.has(item.id) ? 'checked' : ''}" data-self-check="${item.id}">
                ${selfChecks.has(item.id) ? '✅' : '⬜'} ${item.label}
              </button>
            `,
              )
              .join('')}
          </div>

          <div class="stage-footer">
            <span>${allSelfChecked ? '✨ Writer Badge Ready!' : 'Check all 3 Self-Editor boxes to earn Writer Gems!'}</span>
            <button type="button" class="big-btn ${allSelfChecked ? 'gold' : 'primary'}" data-action="save-writing">
              ✍️ Lock In Writing &amp; Open 3D Mosaic Easel →
            </button>
          </div>
        </div>
      </div>
    `;
  };

  const renderStageC = (): string => {
    const paletteNames = ['Eraser', 'Amethyst', 'Rose Pink', 'Gold', 'Ice Blue', 'Mint', 'Midnight', 'Pastel Pink'];
    const gridCells = pixels
      .map(
        (ci, idx) =>
          `<button type="button" class="mosaic-cell" data-px="${idx}" style="background:${MOSAIC_PALETTE[ci] ?? '#fff'};" aria-label="Pixel ${idx + 1}"></button>`,
      )
      .join('');

    return `
      <div class="stage-card">
        <div class="stage-intro">
          <h3>Stage C: Live 16×16 Voxel Mosaic Easel</h3>
          <p>Paint with sparkles or stamp a Heart, Star, Snowflake, or Crown — then press <strong>Hang On My 3D Island!</strong> to see your art live on the Cozy Cabin wooden easel!</p>
        </div>

        <div class="mosaic-studio-layout">
          <div class="mosaic-grid" data-role="mosaic-grid">${gridCells}</div>

          <div class="mosaic-tools">
            <div class="card-tag">🎨 SPARKLE PALETTE</div>
            <div class="palette-swatches">
              ${MOSAIC_PALETTE.map(
                (hex, i) => `
                <button type="button" class="swatch-btn ${activeColor === i && !activeStamp ? 'active' : ''}" data-color="${i}" style="background:${hex};" title="${paletteNames[i]}">
                  ${i === 0 ? '⬜' : ''}
                </button>
              `,
              ).join('')}
            </div>

            <div class="card-tag">✨ STAMP TOOLS</div>
            <div class="stamp-buttons">
              ${Object.entries(STAMPS)
                .map(
                  ([key, st]) => `
                <button type="button" class="pill-btn ${activeStamp === key ? 'gold' : 'secondary'}" data-stamp="${key}">
                  ${st.emoji} ${st.label}
                </button>
              `,
                )
                .join('')}
            </div>

            <div class="row-actions">
              <button type="button" class="pill-btn secondary" data-action="clear-mosaic">Clear Snow Canvas</button>
            </div>

            <button type="button" class="big-btn gold hang-art-btn" data-action="hang-art">
              ${
                ctx.getState().dailyBoards.arena5.readingDone &&
                ctx.getState().dailyBoards.arena5.writingDone
                  ? '🖼️ Hang On My 3D Island! (+30 Gems & ⭐)'
                  : '🖼️ Hang On My 3D Island! (+30 Gems)'
              }
            </button>
          </div>
        </div>
      </div>
    `;
  };

  const render = () => {
    const db = ctx.getState().dailyBoards.arena5;
    container.innerHTML = `
      <div class="arena-shell">
        <div class="arena-header">
          <div>
            <div class="arena-kicker">ARENA 5 • COZY CABIN STUDIO</div>
            <h2>🎨 Fluency Reading, Opinion Writing &amp; 3D Mosaic Easel</h2>
          </div>
          <button type="button" class="pill-btn secondary" data-action="close">Return to Island</button>
        </div>

        <div class="stage-tabs">
          <button type="button" class="stage-tab ${activeStage === 'A' ? 'active' : ''}" data-goto-stage="A">
            A. Live-Pet Reading Stage ${db.readingDone ? '✓' : ''}
          </button>
          <button type="button" class="stage-tab ${activeStage === 'B' ? 'active' : ''}" data-goto-stage="B">
            B. Opinion &amp; Narrative ${db.writingDone ? '✓' : ''}
          </button>
          <button type="button" class="stage-tab ${activeStage === 'C' ? 'active' : ''}" data-goto-stage="C">
            C. Live 3D Voxel Easel ${db.easelDone ? '✓' : ''}
          </button>
        </div>

        ${activeStage === 'A' ? renderStageA() : activeStage === 'B' ? renderStageB() : renderStageC()}
      </div>
    `;

    wireEvents();
  };

  const wireEvents = () => {
    container.querySelector('[data-action="close"]')?.addEventListener('click', () => {
      stopMic();
      sfx.playTap();
      ctx.closeArena();
    });

    container.querySelectorAll<HTMLButtonElement>('[data-goto-stage]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextStage = btn.dataset.gotoStage as StageKey;
        if (activeStage === 'A' && nextStage !== 'A') stopMic();
        activeStage = nextStage;
        sfx.playTap();
        render();
      });
    });

    // Stage A events
    container.querySelector('[data-action="toggle-mic"]')?.addEventListener('click', () => {
      void startMic();
    });

    container.querySelectorAll<HTMLButtonElement>('[data-passage]').forEach((btn) => {
      btn.addEventListener('click', () => {
        passageIdx = Number(btn.dataset.passage);
        sfx.playTap();
        render();
      });
    });

    container.querySelectorAll<HTMLButtonElement>('[data-q-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const qId = btn.dataset.qId!;
        const ci = Number(btn.dataset.choice);
        const pas = data.passages[passageIdx];
        const q = pas?.questions.find((item) => item.id === qId);
        if (!q) return;
        if (ci === q.correctIndex) {
          sfx.playGoldenCrit();
          if (!answeredQuestions.has(q.id)) {
            answeredQuestions.add(q.id);
            ctx.awardGems(10, 'Reading Comprehension');
          }
          readingTone = 'good';
          readingFeedback = '✨ Spot-on reading detective work!';
          const totalQuestions = data.passages.reduce((acc, item) => acc + item.questions.length, 0);
          if (answeredQuestions.size >= totalQuestions) {
            ctx.updateState((s) => ({
              ...s,
              dailyBoards: {
                ...s.dailyBoards,
                arena5: { ...s.dailyBoards.arena5, readingDone: true },
              },
            }));
            const starRes = ctx.completeArena(5);
            if (starRes.newlyAwarded) {
              ctx.toast('⭐ Arena 5 Star Earned! Cozy Cabin Master!', 'gold');
            }
          }
        } else {
          sfx.playRewindWobble();
          readingTone = 'warn';
          readingFeedback = `🛡️ Rewind Shield! ${q.hint}`;
        }
        render();
      });
    });

    // Stage B events
    container.querySelectorAll<HTMLSelectElement>('[data-op]').forEach((sel) => {
      sel.addEventListener('change', () => {
        const val = Number(sel.value);
        if (sel.dataset.op === 'topic') topicIdx = val;
        if (sel.dataset.op === 'r1') r1Idx = val;
        if (sel.dataset.op === 'r2') r2Idx = val;
        if (sel.dataset.op === 'conc') concIdx = val;
        sfx.playTap();
        render();
      });
    });

    container.querySelectorAll<HTMLButtonElement>('[data-nar-prompt]').forEach((btn) => {
      btn.addEventListener('click', () => {
        narrativePromptIdx = Number(btn.dataset.narPrompt);
        sfx.playTap();
        render();
      });
    });

    container
      .querySelector<HTMLTextAreaElement>('[data-role="narrative-text"]')
      ?.addEventListener('input', (e) => {
        narrativeText = (e.target as HTMLTextAreaElement).value;
      });

    container.querySelectorAll<HTMLButtonElement>('[data-self-check]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.dataset.selfCheck!;
        sfx.playTap();
        if (selfChecks.has(key)) selfChecks.delete(key);
        else selfChecks.add(key);
        render();
      });
    });

    container.querySelector('[data-action="save-writing"]')?.addEventListener('click', () => {
      if (selfChecks.size < 3 || narrativeText.trim().length === 0) {
        sfx.playRewindWobble();
        ctx.toast('Check all 3 Self-Editor boxes and write a sentence to lock in your story!', 'warn');
        return;
      }
      sfx.playGoldenCrit();
      if (!ctx.getState().dailyBoards.arena5.writingDone) {
        ctx.awardGems(15, 'Opinion & Narrative Writer');
      }
      ctx.updateState((s) => ({
        ...s,
        dailyBoards: {
          ...s.dailyBoards,
          arena5: { ...s.dailyBoards.arena5, writingDone: true },
        },
      }));
      const starRes = ctx.completeArena(5);
      if (starRes.newlyAwarded) {
        ctx.toast('⭐ Arena 5 Star Earned! Cozy Cabin Master!', 'gold');
      }
      activeStage = 'C';
      render();
    });

    // Stage C Mosaic Easel events
    container.querySelectorAll<HTMLButtonElement>('[data-color]').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeColor = Number(btn.dataset.color);
        activeStamp = null;
        sfx.playTap();
        render();
      });
    });

    container.querySelectorAll<HTMLButtonElement>('[data-stamp]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.dataset.stamp!;
        activeStamp = activeStamp === key ? null : key;
        sfx.playTap();
        render();
      });
    });

    const paintCell = (cellEl: HTMLButtonElement) => {
      const idx = Number(cellEl.dataset.px);
      if (Number.isNaN(idx)) return;
      if (activeStamp) {
        applyStampAt(idx % 16, Math.floor(idx / 16), activeStamp);
        sfx.playSparkle();
        activeStamp = null;
        render();
      } else {
        pixels[idx] = activeColor;
        cellEl.style.background = MOSAIC_PALETTE[activeColor] ?? '#fff';
      }
    };

    const gridEl = container.querySelector<HTMLElement>('[data-role="mosaic-grid"]');
    if (gridEl) {
      gridEl.addEventListener('pointerdown', (e) => {
        const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-px]');
        if (!btn) return;
        painting = true;
        sfx.playTap();
        paintCell(btn);
      });
      gridEl.addEventListener('pointermove', (e) => {
        if (!painting || activeStamp) return;
        const el = document.elementFromPoint(e.clientX, e.clientY);
        const btn = el?.closest<HTMLButtonElement>('[data-px]');
        if (btn) paintCell(btn);
      });
    }

    container.querySelector('[data-action="clear-mosaic"]')?.addEventListener('click', () => {
      sfx.playTap();
      pixels = new Array(256).fill(0);
      render();
    });

    container.querySelector('[data-action="hang-art"]')?.addEventListener('click', () => {
      const encoded = pixels.map((n) => String(Math.max(0, Math.min(7, n)))).join('');
      sfx.playStarFanfare();
      ctx.updateMosaic(encoded);
      if (!ctx.getState().dailyBoards.arena5.easelDone) {
        ctx.awardGems(30, 'Hung 3D Voxel Mosaic Art');
      }
      ctx.updateState((s) => ({
        ...s,
        mosaicPixels: encoded,
        dailyBoards: {
          ...s.dailyBoards,
          arena5: { ...s.dailyBoards.arena5, easelDone: true },
        },
      }));
      const starRes = ctx.completeArena(5);
      if (starRes.newlyAwarded) {
        ctx.toast('🖼️ Masterpiece Hung On Your 3D Island! ⭐ Arena 5 Star Earned!', 'gold');
        ctx.closeArena();
      } else if (starRes.eligible) {
        ctx.toast('🖼️ Masterpiece Hung On Your 3D Island! Weekly ⭐ already glowing!', 'gold');
        ctx.closeArena();
      } else {
        ctx.toast(
          `🖼️ Masterpiece Hung On Your 3D Island! Finish ${starRes.missingStages.join(' & ')} to unlock your ⭐ Arena 5 Star!`,
          'gold',
        );
        render();
      }
    });
  };

  render();

  return {
    destroy: () => {
      destroyed = true;
      stopMic();
      window.removeEventListener('pointerup', onWindowPointerUp);
      window.removeEventListener('pointercancel', onWindowPointerUp);
    },
  };
}
