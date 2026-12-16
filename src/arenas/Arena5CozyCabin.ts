import { sfx } from '../audio/sfx';
import { MOSAIC_PALETTE } from '../state/storage';
import { renderFocusBar, type FocusStepSpec } from '../ui/FocusBar';
import { icon, petPortrait, type IconName } from '../ui/icons';
import { attachPipCoach, renderPipStrip } from '../ui/PipCoach';
import type { ReadingPassage } from '../weeks/types';
import { findClueSentence, readingHints, splitSentences, wrongChoiceToClose } from './pipHints';
import { BEAT_MS, createStudio, replayClass, solveBurst } from './studioKit';
import type { ArenaHostContext, MountedArena } from './types';

type StageKey = '1' | '2' | '3';

const STAMPS: Record<string, { label: string; iconName: IconName; colorIdx: number; coords: [number, number][] }> = {
  heart: {
    label: 'Heart',
    iconName: 'heart',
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
    iconName: 'starFilled',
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
    iconName: 'snowflake',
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
    iconName: 'crown',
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

const NARRATIVE_PLACEHOLDER = 'Example: Today I showed Integrity by helping clean up our snowy art table.';

/** Requires the student to actually write a sentence (at least 2 words containing letters). */
export function hasWrittenSentence(text: string): boolean {
  const wordsWithLetters = text
    .trim()
    .split(/\s+/)
    .filter((w) => /\p{L}/u.test(w));
  return wordsWithLetters.length >= 2;
}

type StorySceneTheme = 'soccer' | 'skating';

function getStorySceneTheme(pas: ReadingPassage, idx: number): StorySceneTheme {
  const hint = `${pas.id} ${pas.title}`.toLowerCase();
  if (hint.includes('skate') || hint.includes('ice')) return 'skating';
  if (hint.includes('soccer') || hint.includes('pass')) return 'soccer';
  return idx % 2 === 0 ? 'soccer' : 'skating';
}

function renderStoryPropsSvg(theme: StorySceneTheme): string {
  if (theme === 'soccer') {
    return `
      <svg class="stage-props-svg props-soccer" viewBox="0 0 150 96" width="140" height="90" aria-hidden="true">
        <rect x="6" y="68" width="138" height="22" rx="10" fill="rgba(52, 211, 153, 0.24)" stroke="rgba(110, 231, 183, 0.45)" stroke-width="1.5" />
        <line x1="22" y1="79" x2="128" y2="79" stroke="rgba(255,255,255,0.22)" stroke-width="1.5" stroke-dasharray="6 5" />
        <g class="prop-goal">
          <path d="M 88 26 H 136 V 72 H 88 Z" fill="rgba(255,255,255,0.08)" stroke="#e9d5ff" stroke-width="3" stroke-linejoin="round" />
          <path d="M 100 26 V 72 M 112 26 V 72 M 124 26 V 72 M 88 41 H 136 M 88 56 H 136" stroke="rgba(233, 213, 255, 0.34)" stroke-width="1.3" />
        </g>
        <g class="prop-hero-piece prop-ball">
          <circle cx="42" cy="64" r="15" fill="#f8fafc" stroke="#312e81" stroke-width="2.2" />
          <polygon points="42,55 48,60 46,68 38,68 36,60" fill="#4c1d95" />
          <path d="M 42 55 L 42 49 M 48 60 L 55 58 M 36 60 L 29 58 M 46 68 L 51 74 M 38 68 L 33 74" stroke="#4c1d95" stroke-width="1.6" />
          <circle cx="37" cy="58" r="2.5" fill="#fde047" fill-opacity="0.7" />
        </g>
      </svg>
    `;
  }
  return `
    <svg class="stage-props-svg props-skating" viewBox="0 0 150 96" width="140" height="90" aria-hidden="true">
      <ellipse cx="76" cy="76" rx="68" ry="15" fill="rgba(125, 211, 252, 0.24)" stroke="rgba(186, 230, 253, 0.58)" stroke-width="1.8" />
      <path d="M 28 76 Q 58 66 94 76 T 132 72" fill="none" stroke="rgba(255,255,255,0.45)" stroke-width="1.6" stroke-dasharray="5 4" />
      <g class="prop-cone">
        <polygon points="116,32 103,72 129,72" fill="#f472b6" stroke="#fbcfe8" stroke-width="2" stroke-linejoin="round" />
        <line x1="108" y1="56" x2="124" y2="56" stroke="#ffffff" stroke-width="3" />
        <circle cx="116" cy="27" r="4" fill="#fde047" />
      </g>
      <g class="prop-hero-piece prop-skate">
        <path d="M 28 34 H 46 V 52 C 46 57 54 57 62 59 C 68 60 70 64 68 68 H 26 Z" fill="#c084fc" stroke="#f5d0fe" stroke-width="2" stroke-linejoin="round" />
        <line x1="22" y1="74" x2="72" y2="74" stroke="#e0f2fe" stroke-width="3.2" stroke-linecap="round" />
        <path d="M 33 68 V 74 M 58 68 V 74" stroke="#bae6fd" stroke-width="2.5" />
        <path d="M 72 74 Q 78 74 79 69" fill="none" stroke="#e0f2fe" stroke-width="3" stroke-linecap="round" />
        <circle cx="38" cy="45" r="2.2" fill="#fde047" /><circle cx="44" cy="49" r="2" fill="#fde047" />
      </g>
    </svg>
  `;
}

function highlightQuoteCues(
  text: string,
  activeQuoteKey: string | null,
  counter: { idx: number },
  passageIdx: number,
): string {
  const parts: string[] = [];
  const re = /"([^"]+)"/g;
  let last = 0;
  let match: RegExpExecArray | null;
  while ((match = re.exec(text)) !== null) {
    if (match.index > last) {
      parts.push(escapeHtml(text.slice(last, match.index)));
    }
    const quote = match[1];
    const cueKey = `${passageIdx}-${counter.idx++}`;
    const isActive = activeQuoteKey === cueKey;
    parts.push(
      `<button type="button" class="quote-highlight quote-cue-btn ${isActive ? 'is-active-cue' : ''}" data-quote-cue="${cueKey}" data-quote-text="${escapeHtml(quote)}">&ldquo;${escapeHtml(quote)}&rdquo;</button>`,
    );
    last = re.lastIndex;
  }
  if (last < text.length) {
    parts.push(escapeHtml(text.slice(last)));
  }
  return parts.join('');
}

/**
 * Arena 5 — Cozy Cabin Studio (1-on-1 Focus Studio)
 * Strict 3-step sequential mastery lock:
 * - Step 1: Live-Pet Reading Stage (local AnalyserNode Mic Sparkle Bar + race-safe cancellation)
 * - Step 2: 4-Block Opinion & Personal Narrative Studio
 * - Step 3: Live 16x16 Voxel Mosaic Easel synced straight to the 3D Island Easel
 */
export function mountArena5CozyCabin(
  container: HTMLElement,
  ctx: ArenaHostContext,
): MountedArena {
  const kit = createStudio(container);
  const data = ctx.cartridge.arena5;
  /** Question id holding its calm solved beat (input locked). */
  let solvingQuestion: string | null = null;
  const isStage1Done = () => ctx.getState().dailyBoards.arena5.readingDone;
  const isStage2Done = () => ctx.getState().dailyBoards.arena5.writingDone;
  const isStage3Done = () => ctx.getState().dailyBoards.arena5.easelDone;

  let activeStage: StageKey = !isStage1Done() ? '1' : !isStage2Done() ? '2' : !isStage3Done() ? '3' : '1';

  // Step 1: Pip's Story Director & Optional Local Mic Sparkle Bar
  let passageIdx = 0;
  const answeredQuestions = new Set<string>();
  let readingFeedback = '';
  let readingTone: 'neutral' | 'good' | 'warn' = 'neutral';
  let activeQuoteKey: string | null = null;
  let stageReaction: 'idle' | 'quote' | 'celebrate' | 'nudge' = 'idle';
  let stageBadge = 'READY';
  let stageSpeech = 'Tap a yellow quote and I will act it out!';
  let micActive = false;
  let micPending = false;
  let micRequestToken = 0;
  let destroyed = false;
  let micStatus = '100% local, never recorded';
  let micStream: MediaStream | null = null;
  let micAudioCtx: AudioContext | null = null;
  let micRaf: number | null = null;

  // Step 2: Opinion & Narrative
  let topicIdx = 0;
  let r1Idx = 0;
  let r2Idx = 0;
  let concIdx = 0;
  let narrativePromptIdx = 0;
  let narrativeText = '';
  const selfChecks = new Set<string>();

  // Step 3: 16x16 Mosaic Easel
  let pixels: number[] = Array.from(ctx.getState().mosaicPixels).map((ch) => parseInt(ch, 10) || 0);
  let activeColor = 1;
  let activeStamp: string | null = null;
  let painting = false;

  const onWindowPointerUp = () => {
    painting = false;
  };

  // "Ask Pip" 3-step hint ladder on the Reading Stage (resets on every new question)
  const pip = attachPipCoach(container, () => render());
  /** The question Pip is helping with (the one she last tried, else the first unanswered). */
  let pipQuestionId: string | null = null;
  /** Hint 3: one choice that does not fit, gently closed. */
  let closedChoice: { qId: string; idx: number } | null = null;
  const pipQuestion = (): ReadingPassage['questions'][number] | null => {
    if (activeStage !== '1') return null;
    const pas = data.passages[passageIdx];
    if (!pas) return null;
    const open = pas.questions.filter((q) => !answeredQuestions.has(q.id));
    return open.find((q) => q.id === pipQuestionId) ?? open[0] ?? null;
  };
  const currentPipPrompt = (): string | null => {
    const q = pipQuestion();
    return q ? `read-${passageIdx}-${q.id}` : null;
  };
  /** Passage paragraph with interactive quote cues and optional clue sentence highlight (Hint 2). */
  const renderParagraph = (pas: ReadingPassage, pIdx: number, counter: { idx: number }): string => {
    const q = pip.ladder.level >= 2 ? pipQuestion() : null;
    const clue = q ? findClueSentence(pas, q.id) : null;
    const para = pas.paragraphs[pIdx];
    if (!clue || clue.paragraph !== pIdx) {
      return `<p>${highlightQuoteCues(para, activeQuoteKey, counter, passageIdx)}</p>`;
    }
    const rendered = splitSentences(para)
      .map((sentence, i) => {
        const html = highlightQuoteCues(sentence, activeQuoteKey, counter, passageIdx);
        return i === clue.sentence ? `<mark class="pip-clue-sentence">${html}</mark>` : html;
      })
      .join(' ');
    return `<p>${rendered}</p>`;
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
      micStatus = 'Mic Sparkle Bar paused — keep reading aloud anytime.';
      if (!destroyed && activeStage === '1') render();
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      micStatus = 'No microphone detected — reading aloud without mic works great.';
      if (!destroyed && activeStage === '1') render();
      return;
    }

    const myToken = ++micRequestToken;
    micPending = true;
    micStatus = 'Waiting for microphone permission...';
    if (!destroyed && activeStage === '1') render();

    let stream: MediaStream | null = null;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (destroyed || activeStage !== '1' || myToken !== micRequestToken) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }

      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) {
        stream.getTracks().forEach((t) => t.stop());
        micPending = false;
        micStatus = 'Audio meter unavailable — reading aloud without mic works great.';
        if (!destroyed && activeStage === '1') render();
        return;
      }

      const audioCtx = new AudioCtx();
      if (destroyed || activeStage !== '1' || myToken !== micRequestToken) {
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
      micStatus = 'Mic Sparkle Bar live (100% local, never recorded). Read with expression!';
      render();

      const samples = new Uint8Array(analyser.frequencyBinCount);
      const loop = () => {
        if (!micActive || destroyed || activeStage !== '1' || myToken !== micRequestToken) {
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
          const lift = Math.min(18, Math.round(peak * 56));
          pet.style.transform = `translateY(-${lift}px) scale(${1 + peak * 0.22})`;
        }
      };
      micRaf = requestAnimationFrame(loop);
    } catch {
      stream?.getTracks().forEach((t) => t.stop());
      if (destroyed || activeStage !== '1' || myToken !== micRequestToken) {
        return;
      }
      stopMic();
      micStatus = 'Microphone declined — read aloud with your pet cheering you on!';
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

  const renderStage1 = (): string => {
    const p = data.passages[passageIdx];
    const activePetId = ctx.getState().activePetId;
    const petSpec = ctx.cartridge.pets.find((pet) => pet.id === activePetId) ?? ctx.cartridge.pets[0];
    const canAdvance = isStage1Done();
    const allQuestions = data.passages.flatMap((pas, sIdx) =>
      pas.questions.map((q) => ({ q, sIdx, title: pas.title })),
    );
    const totalBeats = allQuestions.length;
    const sceneTheme = getStorySceneTheme(p, passageIdx);

    // Current single Scene Director Beat (keeps solved beat visible during calm celebration beat)
    const activeBeat =
      (solvingQuestion ? p.questions.find((q) => q.id === solvingQuestion) : null) ??
      p.questions.find((q) => !answeredQuestions.has(q.id)) ??
      null;
    const activeGlobalIdx = activeBeat ? allQuestions.findIndex((entry) => entry.q.id === activeBeat.id) : -1;
    const unfinishedStoryIdx = data.passages.findIndex((pas) =>
      pas.questions.some((q) => !answeredQuestions.has(q.id)),
    );
    const displayedBeatNum = Math.min(
      totalBeats,
      activeGlobalIdx >= 0 ? activeGlobalIdx + 1 : answeredQuestions.size || 1,
    );
    const quoteCounter = { idx: 0 };
    const takeLetters = ['A', 'B', 'C', 'D'];
    // The active question is the huge foreground prompt (the beat card below only holds the choices)
    const heroQuestion = activeBeat
      ? activeBeat.prompt
      : unfinishedStoryIdx >= 0
        ? `${escapeHtml(p.title)} is done!`
        : `All ${totalBeats} questions done!`;

    return `
      <div class="studio-card story-director-card" data-pk="s1-reading">
        <div class="studio-head reading-head">
          <div class="director-title-col">
            <h2>Pip's Story Director <span class="head-count tabular-num">${displayedBeatNum}/${totalBeats}</span></h2>
            <p>Tap a <span class="quote-highlight">yellow quote</span> to hear Pip act it out.</p>
          </div>

          <div class="director-head-controls">
            <div class="passage-tabs" role="tablist" aria-label="Stories">
              ${data.passages
                .map((pas, idx) => {
                  const storyDone = pas.questions.every((q) => answeredQuestions.has(q.id));
                  return `
                    <button type="button" class="pill-btn ${idx === passageIdx ? 'primary' : 'secondary'}" data-passage="${idx}">
                      ${storyDone ? icon('check', 14) : icon('book', 14)}
                      <span>Story ${idx + 1}: ${pas.title}</span>
                    </button>
                  `;
                })
                .join('')}
            </div>

            <div class="reading-pet-bar director-mic-strip" title="${escapeHtml(micStatus)}">
              <button type="button" class="pill-btn ${micActive || micPending ? 'gold' : 'secondary'}" data-action="toggle-mic">
                ${icon('mic', 14)}
                <span>${micPending ? 'Cancel Mic' : micActive ? 'Mic On' : 'Mic'}</span>
              </button>
              <div class="mic-meter" aria-hidden="true"><div class="mic-meter-fill" data-role="mic-bar-fill" style="width:${micActive ? 16 : 0}%"></div></div>
              <small class="muted-note">${escapeHtml(micStatus)}</small>
            </div>
          </div>
        </div>

        <div class="director-clapboard" role="progressbar" aria-label="Scene Director Beats" aria-valuemin="0" aria-valuemax="${totalBeats}" aria-valuenow="${answeredQuestions.size}">
          <span class="clapboard-stripes" aria-hidden="true"></span>
          <span class="clapboard-label">DIRECTOR BEATS</span>
          <div class="clapboard-pips">
            ${allQuestions
              .map((entry, idx) => {
                const isDone = answeredQuestions.has(entry.q.id);
                const isCur = activeBeat?.id === entry.q.id;
                return `<span class="clapboard-pip ${isDone ? 'is-done' : isCur ? 'is-current' : ''}" title="Beat ${idx + 1}: ${escapeHtml(entry.title)}"></span>`;
              })
              .join('')}
          </div>
          <span class="clapboard-count tabular-num">${answeredQuestions.size}/${totalBeats}</span>
        </div>

        <div class="arena-hero director-hero">
          <div class="arena-hero-prompt math-hero-question" data-role="director-question">${heroQuestion}</div>
        </div>

        <div class="reading-split director-split">
          <div class="reading-left">
            <article class="passage-box director-script-box glide-in" data-pk="passage-${passageIdx}">
              <div class="script-head-row">
                <h4>${p.title}</h4>
                </div>
              ${p.paragraphs.map((_para, pIdx) => renderParagraph(p, pIdx, quoteCounter)).join('')}
            </article>
          </div>

          <div class="reading-right">
            <section class="story-stage scene-${sceneTheme} reaction-${stageReaction} ${stageReaction === 'celebrate' ? 'is-solved' : ''}" data-scene="${sceneTheme}" data-reaction="${stageReaction}" aria-live="polite">
              ${solveBurst()}
              <div class="stage-actors">
                <div class="stage-pip-actor">
                  <div class="reading-pet-avatar stage-actor-avatar" data-role="reading-pet" style="--pet-accent:#f9a8d4;">
                    ${petPortrait('pip', 42)}
                  </div>
                  <span class="stage-actor-tag">Pip</span>
                </div>
                ${
                  petSpec.id !== 'pip'
                    ? `<div class="stage-costar" title="${escapeHtml(petSpec.name)} the ${escapeHtml(petSpec.species)}">${petPortrait(petSpec.id, 28)}</div>`
                    : ''
                }
                ${renderStoryPropsSvg(sceneTheme)}
              </div>
              <div class="stage-speech-bubble" data-role="stage-speech">
                <span class="stage-speech-badge">${escapeHtml(stageBadge)}</span>
                <p class="stage-speech-text">${escapeHtml(stageSpeech)}</p>
              </div>
            </section>

            <div class="comp-questions director-beat-wrap">
              ${
                activeBeat
                  ? `
                <div class="comp-q-card director-beat-card glide-in ${answeredQuestions.has(activeBeat.id) ? 'done' : ''} ${solvingQuestion === activeBeat.id ? 'is-solved' : ''}" data-pk="q-${activeBeat.id}">
                  <div class="director-beat-kicker tabular-num">
                    <span>${icon('sparkle', 13)} QUESTION ${activeGlobalIdx + 1} OF ${totalBeats}</span>
                  </div>
                  <div class="comp-choices director-action-cards">
                    ${activeBeat.choices
                      .map(
                        (c, ci) => `
                      <button type="button" class="comp-choice-btn director-action-card ${closedChoice?.qId === activeBeat.id && closedChoice.idx === ci ? 'is-pip-closed' : ''}" data-q-id="${activeBeat.id}" data-choice="${ci}" ${closedChoice?.qId === activeBeat.id && closedChoice.idx === ci ? 'disabled' : ''}>
                        <span class="action-card-badge" aria-hidden="true">${takeLetters[ci] ?? ci + 1}</span>
                        <span class="action-card-copy">${c}</span>
                      </button>
                    `,
                      )
                      .join('')}
                  </div>
                </div>
              `
                  : unfinishedStoryIdx >= 0
                    ? `
                <div class="comp-q-card director-beat-card director-story-done done" data-pk="story-done-${passageIdx}">
                  <p class="muted-note">Now try Story ${unfinishedStoryIdx + 1}.</p>
                  <button type="button" class="big-btn gold" data-passage="${unfinishedStoryIdx}">
                    ${icon('play', 15)}
                    <span>Go to Story ${unfinishedStoryIdx + 1}</span>
                  </button>
                </div>
              `
                    : `
                <div class="comp-q-card director-beat-card director-story-done done" data-pk="all-beats-done">
                  <p class="muted-note">Great job! Tap Next to start writing.</p>
                  <button type="button" class="big-btn gold" data-goto-stage="2">
                    ${icon('chevronRight', 16)}
                    <span>Next: Writing</span>
                  </button>
                </div>
              `
              }
            </div>
          </div>
        </div>

        <div class="stage-footer reading-footer">
          ${renderPipStrip({
            message: readingFeedback || 'Pick the best answer.',
            tone: readingTone,
            ladder: pip.ladder,
            hints: pipQuestion() ? readingHints() : null,
            extraClass: 'footer-feedback',
          })}
          <button type="button" class="big-btn ${canAdvance ? 'gold' : 'secondary'}" data-goto-stage="2" ${canAdvance ? '' : 'disabled'}>
            ${canAdvance ? icon('chevronRight', 17) : icon('lock', 15)}
            <span>${canAdvance ? 'Next: Writing' : `Answer all ${totalBeats} to go on`}</span>
          </button>
        </div>
      </div>
    `;
  };

  const renderStage2 = (): string => {
    const ob = data.opinionBlocks;
    const paragraph = `${ob.topics[topicIdx]} ${ob.reasons1[r1Idx]} ${ob.reasons2[r2Idx]} ${ob.conclusions[concIdx]}`;
    const hasSentence = hasWrittenSentence(narrativeText);
    const allSelfChecked = selfChecks.size >= 3;
    const readyToSave = hasSentence && allSelfChecked;
    const footerHint = readyToSave
      ? 'Ready to open the Easel!'
      : !hasSentence && !allSelfChecked
        ? 'Write a sentence and check all 3 boxes.'
        : !hasSentence
          ? 'Write your sentence above first.'
          : 'Check all 3 boxes.';

    return `
      <div class="studio-card" data-pk="s2-writing">
        <div class="studio-head">
          <h2>Writing Time</h2>
        </div>

        <div class="arena-hero writing-hero">
          <div class="arena-hero-prompt">Build your opinion!</div>
        </div>

        <div class="writing-split">
        <div class="opinion-builder writing-col writing-col-opinion">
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
            <div class="card-tag">YOUR PARAGRAPH</div>
            <p>${paragraph}</p>
          </div>
        </div>

        <div class="narrative-card writing-col writing-col-narrative">
          <div class="card-tag">WRITE ABOUT YOU</div>
          <div class="row-actions">
            ${data.narrativePrompts
              .map(
                (_np, i) =>
                  `<button type="button" class="pill-btn ${i === narrativePromptIdx ? 'primary' : 'secondary'}" data-nar-prompt="${i}">Prompt ${i + 1}</button>`,
              )
              .join('')}
          </div>
          <p class="muted-note"><strong>Idea:</strong> ${data.narrativePrompts[narrativePromptIdx]}</p>
          <textarea class="narrative-input" rows="3" data-role="narrative-text" placeholder="${escapeHtml(NARRATIVE_PLACEHOLDER)}" aria-label="Write your own sentence">${escapeHtml(narrativeText)}</textarea>

          <div class="self-editor-row">
            <strong>Check your writing:</strong>
            ${[
              { id: 'cap', label: 'Capital Letter' },
              { id: 'space', label: 'Finger Spaces' },
              { id: 'end', label: 'Ending Punctuation' },
            ]
              .map(
                (item) => `
              <button type="button" class="check-chip ${selfChecks.has(item.id) ? 'checked' : ''}" data-self-check="${item.id}">
                ${selfChecks.has(item.id) ? icon('check', 14) : ''}
                <span>${item.label}</span>
              </button>
            `,
              )
              .join('')}
          </div>

          <div class="stage-footer">
            <span data-role="writing-status">${footerHint}</span>
            <button type="button" class="big-btn ${readyToSave ? 'gold' : 'primary'}" data-action="save-writing">
              ${icon('palette', 17)}
              <span>Done! Open the Easel</span>
            </button>
          </div>
        </div>
        </div>
      </div>
    `;
  };

  const renderStage3 = (): string => {
    const paletteNames = ['Snow', 'Amethyst', 'Rose', 'Gold', 'Ice Blue', 'Mint', 'Midnight', 'Pastel Pink'];
    const gridCells = pixels
      .map(
        (ci, idx) =>
          `<button type="button" class="mosaic-cell" data-px="${idx}" style="background:${MOSAIC_PALETTE[ci] ?? '#fff'};" aria-label="Pixel ${idx + 1}"></button>`,
      )
      .join('');

    return `
      <div class="studio-card" data-pk="s3-easel">
        <div class="studio-head">
          <h2>Art Easel</h2>
        </div>

        <div class="arena-hero easel-hero">
          <div class="arena-hero-prompt">Paint a picture!</div>
        </div>

        <div class="mosaic-studio-layout">
          <div class="mosaic-grid" data-role="mosaic-grid">${gridCells}</div>

          <div class="mosaic-tools">
            <div class="card-tag">PALETTE</div>
            <div class="palette-swatches">
              ${MOSAIC_PALETTE.map(
                (hex, i) => `
                <button type="button" class="swatch-btn ${activeColor === i && !activeStamp ? 'active' : ''}" data-color="${i}" style="background:${hex};" title="${paletteNames[i]}" aria-label="${paletteNames[i]}"></button>
              `,
              ).join('')}
            </div>

            <div class="card-tag">STAMPS</div>
            <div class="stamp-buttons">
              ${Object.entries(STAMPS)
                .map(
                  ([key, st]) => `
                <button type="button" class="pill-btn ${activeStamp === key ? 'gold' : 'secondary'}" data-stamp="${key}">
                  ${icon(st.iconName, 15)}
                  <span>${st.label}</span>
                </button>
              `,
                )
                .join('')}
            </div>

            <div class="row-actions">
              <button type="button" class="pill-btn secondary" data-action="clear-mosaic">Clear</button>
            </div>

            <button type="button" class="big-btn gold hang-art-btn" data-action="hang-art">
              ${icon('sparkle', 17)}
              <span>Hang It in My Cabin</span>
            </button>
          </div>
        </div>
      </div>
    `;
  };

  const render = () => {
    if (destroyed) return;
    if (pip.ladder.setPrompt(currentPipPrompt())) closedChoice = null;
    const s1 = isStage1Done();
    const s2 = isStage2Done();
    const s3 = isStage3Done();
    const steps: FocusStepSpec[] = [
      { id: '1', label: 'Story Director', done: s1, unlocked: true },
      { id: '2', label: 'Writing', done: s2, unlocked: s1 },
      { id: '3', label: 'Art Easel', done: s3, unlocked: s1 && s2 },
    ];

    kit.patch(`
      <div class="focus-studio arena-cabin">
        ${renderFocusBar({
          title: 'Cozy Cabin Studio',
          steps,
          activeStepId: activeStage,
          ctx,
        })}
        ${activeStage === '1' ? renderStage1() : activeStage === '2' ? renderStage2() : renderStage3()}
      </div>
    `);
  };

  const gotoStage = (next: StageKey) => {
    if (next === '2' && !isStage1Done()) return;
    if (next === '3' && (!isStage1Done() || !isStage2Done())) return;
    if (next === activeStage) return;
    if (activeStage === '1' && next !== '1') stopMic();
    kit.beat.cancel();
    solvingQuestion = null;
    activeStage = next;
    sfx.playTap();
    render();
  };

  // ---- Delegated events (bound once per arena open) ----
  kit.on('click', '[data-action="close"]', () => {
    stopMic();
    sfx.playTap();
    ctx.closeArena();
  });

  kit.on('click', '[data-action="focus-toggle-sfx"]', () => {
    ctx.toggleSfx();
    render();
  });

  kit.on('click', '[data-focus-step]', (btn) => gotoStage(btn.dataset.focusStep as StageKey));
  kit.on('click', '[data-goto-stage]', (btn) => gotoStage(btn.dataset.gotoStage as StageKey));

  kit.on('click', '[data-action="toggle-mic"]', () => {
    void startMic();
  });

  kit.on('click', '[data-passage]', (btn) => {
    const next = Number(btn.dataset.passage);
    if (next === passageIdx || kit.beat.busy) return;
    passageIdx = next;
    activeQuoteKey = null;
    stageReaction = 'idle';
    stageBadge = 'READY';
    stageSpeech = `Here is "${data.passages[next].title}"! Tap a yellow quote.`;
    sfx.playGlideIn();
    render();
  });

  // Interactive Quote Cues: tapping any highlighted quotation line makes Pip act it out live on stage!
  kit.on('click', '[data-quote-cue]', (btn) => {
    const quoteText = btn.dataset.quoteText || btn.textContent?.trim() || '';
    const cueKey = btn.dataset.quoteCue || null;
    if (!quoteText) return;
    activeQuoteKey = cueKey;
    stageReaction = 'quote';
    stageBadge = 'STAGE CUE';
    stageSpeech = `"${quoteText}"`;
    sfx.playSparkle();
    render();
    replayClass(container.querySelector('.story-stage'), 'is-cue-pop');
  });

  kit.on('click', '[data-q-id]', (btn) => {
    if (kit.beat.busy) return;
    const qId = btn.dataset.qId!;
    const ci = Number(btn.dataset.choice);
    const pas = data.passages[passageIdx];
    const q = pas?.questions.find((item) => item.id === qId);
    if (!q || answeredQuestions.has(q.id)) return;
    if (pipQuestionId !== q.id) {
      pipQuestionId = q.id;
      if (pip.ladder.setPrompt(currentPipPrompt())) closedChoice = null;
    }
    if (ci === q.correctIndex) {
      pip.ladder.hideBubble();
      sfx.playGoldenCrit();
      answeredQuestions.add(q.id);
      ctx.awardGems(10, 'Story Director Beat', q.id);
      readingTone = 'good';
      readingFeedback = 'Yes! Great answer!';
      stageReaction = 'celebrate';
      stageBadge = 'YES!';
      stageSpeech = 'Great answer! You really read that story.';
      solvingQuestion = q.id;
      const totalQuestions = data.passages.reduce((acc, item) => acc + item.questions.length, 0);
      kit.beat.run(BEAT_MS.advance, () => {
        solvingQuestion = null;
        if (answeredQuestions.size >= totalQuestions) {
          const alreadyDone = isStage1Done();
          ctx.updateState((s) => ({
            ...s,
            dailyBoards: {
              ...s.dailyBoards,
              arena5: { ...s.dailyBoards.arena5, readingDone: true },
            },
          }));
          if (!alreadyDone) ctx.awardBlocks(10, "Pip's Story Director");
          const starRes = ctx.completeArena(5);
          if (starRes.newlyAwarded) ctx.toast('Arena 5 Star & +25 Bonus Blocks earned!', 'gold');
          stageBadge = 'ALL DONE!';
          stageSpeech = 'You answered every question! Writing is open.';
        } else {
          // Smoothly cue Story 2 (or whichever story still has beats) when current story finishes
          const currentDone = pas.questions.every((item) => answeredQuestions.has(item.id));
          if (currentDone) {
            const nextStoryIdx = data.passages.findIndex((item) =>
              item.questions.some((qq) => !answeredQuestions.has(qq.id)),
            );
            if (nextStoryIdx >= 0 && nextStoryIdx !== passageIdx) {
              passageIdx = nextStoryIdx;
              activeQuoteKey = null;
              stageReaction = 'idle';
              stageBadge = 'NEXT STORY';
              stageSpeech = `On to "${data.passages[nextStoryIdx].title}"!`;
              sfx.playGlideIn();
            }
          } else {
            stageReaction = 'idle';
            stageBadge = 'NEXT';
            stageSpeech = 'Nice! Ready for the next question?';
          }
        }
        render();
      });
      render();
      replayClass(container.querySelector('.story-stage'), 'is-cue-pop');
    } else {
      sfx.playSoftBoing();
      readingTone = 'warn';
      readingFeedback = `Try again! ${q.hint}`;
      stageReaction = 'nudge';
      stageBadge = 'TRY AGAIN';
      stageSpeech = 'Let us read the story again and try one more time!';
      pip.ladder.recordMiss();
      kit.beat.run(BEAT_MS.slip);
      render();
      replayClass(btn.closest('.comp-q-card'), 'wobble');
    }
  });

  // Ask Pip (zero penalty: never costs Gems, never reveals the answer)
  kit.on('click', '[data-action="ask-pip"]', () => {
    if (kit.beat.busy) return;
    const q = pipQuestion();
    if (!q) return;
    const before = pip.ladder.level;
    const lvl = pip.ladder.ask();
    sfx.playPipWhisper(lvl);
    if (lvl === 3 && before < 3) {
      closedChoice = { qId: q.id, idx: wrongChoiceToClose(q.correctIndex, q.choices.length, passageIdx) };
    }
    render();
  });

  kit.on('change', '[data-op]', (el) => {
    const sel = el as unknown as HTMLSelectElement;
    const val = Number(sel.value);
    if (sel.dataset.op === 'topic') topicIdx = val;
    if (sel.dataset.op === 'r1') r1Idx = val;
    if (sel.dataset.op === 'r2') r2Idx = val;
    if (sel.dataset.op === 'conc') concIdx = val;
    sfx.playTap();
    render();
  });

  kit.on('click', '[data-nar-prompt]', (btn) => {
    narrativePromptIdx = Number(btn.dataset.narPrompt);
    sfx.playTap();
    render();
  });

  const updateWritingFooter = () => {
    const hasSentence = hasWrittenSentence(narrativeText);
    const allSelfChecked = selfChecks.size >= 3;
    const ready = hasSentence && allSelfChecked;
    const statusEl = container.querySelector<HTMLElement>('[data-role="writing-status"]');
    if (statusEl) {
      statusEl.textContent = ready
        ? 'Ready to open the Easel!'
        : !hasSentence && !allSelfChecked
          ? 'Write a sentence and check all 3 boxes.'
          : !hasSentence
            ? 'Write your sentence above first.'
            : 'Check all 3 boxes.';
    }
    const saveBtn = container.querySelector<HTMLButtonElement>('[data-action="save-writing"]');
    if (saveBtn) {
      saveBtn.classList.toggle('gold', ready);
      saveBtn.classList.toggle('primary', !ready);
    }
  };

  kit.on('input', '[data-role="narrative-text"]', (el) => {
    narrativeText = (el as unknown as HTMLTextAreaElement).value;
    updateWritingFooter();
  });

  kit.on('click', '[data-self-check]', (btn) => {
    const key = btn.dataset.selfCheck!;
    if (selfChecks.has(key)) {
      selfChecks.delete(key);
      sfx.playSoftUntick();
    } else {
      selfChecks.add(key);
      sfx.playChampionStep(Math.min(2, selfChecks.size - 1));
    }
    render();
  });

  kit.on('click', '[data-action="save-writing"]', () => {
    if (kit.beat.busy) return;
    const hasSentence = hasWrittenSentence(narrativeText);
    if (!hasSentence || selfChecks.size < 3) {
      sfx.playSoftBoing();
      const msg =
        !hasSentence && selfChecks.size < 3
          ? 'Write a sentence and check all 3 Self-Editor boxes first.'
          : !hasSentence
            ? 'Write your own sentence in the box first!'
            : 'Check all 3 Self-Editor boxes first.';
      ctx.toast(msg, 'warn');
      if (!hasSentence) {
        const ta = container.querySelector<HTMLTextAreaElement>('[data-role="narrative-text"]');
        ta?.focus();
        replayClass(ta, 'wobble');
      }
      return;
    }
    sfx.playGoldenCrit();
    const alreadyDone = isStage2Done();
    if (!alreadyDone) {
      ctx.awardGems(15, 'Opinion & Narrative Writer');
      ctx.awardBlocks(10, 'Opinion & Narrative Studio');
    }
    ctx.updateState((s) => ({
      ...s,
      dailyBoards: {
        ...s.dailyBoards,
        arena5: { ...s.dailyBoards.arena5, writingDone: true },
      },
    }));
    const starRes = ctx.completeArena(5);
    if (starRes.newlyAwarded) ctx.toast('Arena 5 Star & +25 Bonus Blocks earned!', 'gold');
    kit.beat.run(BEAT_MS.advance, () => {
      activeStage = '3';
      sfx.playGlideIn();
      render();
    });
  });

  kit.on('click', '[data-color]', (btn) => {
    activeColor = Number(btn.dataset.color);
    activeStamp = null;
    sfx.playTap();
    render();
  });

  kit.on('click', '[data-stamp]', (btn) => {
    const key = btn.dataset.stamp!;
    activeStamp = activeStamp === key ? null : key;
    sfx.playTap();
    render();
  });

  const paintCell = (cellEl: HTMLElement) => {
    const idx = Number(cellEl.dataset.px);
    if (Number.isNaN(idx)) return;
    if (activeStamp) {
      applyStampAt(idx % 16, Math.floor(idx / 16), activeStamp);
      sfx.playSparkle();
      activeStamp = null;
      render();
    } else if (pixels[idx] !== activeColor) {
      pixels[idx] = activeColor;
      cellEl.style.background = MOSAIC_PALETTE[activeColor] ?? '#fff';
    }
  };

  kit.on<PointerEvent>('pointerdown', '[data-role="mosaic-grid"] [data-px]', (cell) => {
    painting = true;
    sfx.playTap();
    paintCell(cell);
  });
  kit.on<PointerEvent>('pointermove', '[data-role="mosaic-grid"]', (_grid, e) => {
    if (!painting || activeStamp) return;
    const el = document.elementFromPoint(e.clientX, e.clientY);
    const cell = el?.closest<HTMLElement>('[data-px]');
    if (cell && container.contains(cell)) paintCell(cell);
  });

  kit.on('click', '[data-action="clear-mosaic"]', () => {
    sfx.playTap();
    pixels = new Array(256).fill(0);
    render();
  });

  kit.on('click', '[data-action="hang-art"]', () => {
    const encoded = pixels.map((n) => String(Math.max(0, Math.min(7, n)))).join('');
    sfx.playStarFanfare();
    ctx.updateMosaic(encoded);
    const alreadyDone = isStage3Done();
    if (!alreadyDone) {
      ctx.awardGems(30, 'Hung 3D Mosaic Art');
      ctx.awardBlocks(10, '3D Voxel Mosaic Easel');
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
      ctx.toast('Masterpiece hung! Arena 5 Star & +25 Bonus Blocks earned!', 'gold');
      ctx.closeArena();
    } else if (starRes.eligible) {
      ctx.toast('Masterpiece hung on your 3D Island!', 'gold');
      ctx.closeArena();
    } else {
      render();
    }
  });

  render();

  return {
    destroy: () => {
      destroyed = true;
      stopMic();
      pip.destroy();
      kit.destroy();
      window.removeEventListener('pointerup', onWindowPointerUp);
      window.removeEventListener('pointercancel', onWindowPointerUp);
    },
  };
}
