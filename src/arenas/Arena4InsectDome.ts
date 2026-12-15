import { sfx } from '../audio/sfx';
import { voiceEngine } from '../audio/voiceEngine';
import { renderFocusBar, type FocusStepSpec } from '../ui/FocusBar';
import { icon } from '../ui/icons';
import { attachPipCoach, renderPipStrip } from '../ui/PipCoach';
import type { CreatureScan, GrammarSortWord, WordPair } from '../weeks/types';
import {
  creatureHints,
  grammarFrames,
  grammarHints,
  INSECT_SEGMENTS,
  insectBuildHints,
  insectExpectedSegment,
  insectMicroTip,
  insectNextStep,
  insectRescueAllowed,
  pairHints,
  wrongChoiceToClose,
  type InsectSegment,
} from './pipHints';
import {
  BEAT_MS,
  createStudio,
  deckTrack,
  HEAR_WORD_SELECTOR,
  hearWordPill,
  replayClass,
  shuffleDeck,
  solveBurst,
} from './studioKit';
import type { ArenaHostContext, MountedArena } from './types';

type StageKey = '1' | '2' | '3';

/** Grammar Block-Bridge deck: deterministic, never straight down the list, never 3 same word classes in a row. */
export function buildGrammarDeck(words: readonly GrammarSortWord[], seedText: string): GrammarSortWord[] {
  return shuffleDeck(words, (w) => w.category, seedText);
}

/** Synonym Twins vs. Antonym Opposites deck: never 3 synonyms (or 3 antonyms) stacked in a row. */
export function buildPairDeck(pairs: readonly WordPair[], seedText: string): WordPair[] {
  return shuffleDeck(pairs, (p) => p.relation, seedText);
}

/**
 * Insect vs. Impostor Snow-Dome Bouncer round: `size` cards dealt deterministically from the pool,
 * half real insects and half impostors whenever the pool allows, shuffled so neither the kind
 * pattern nor the pool's own order ever runs straight down the list.
 */
export function buildBouncerRound(pool: readonly CreatureScan[], seedText: string, size = 4): CreatureScan[] {
  const insects = shuffleDeck(pool.filter((c) => c.isInsect), (c) => c.id, `${seedText}:insects`);
  const impostors = shuffleDeck(pool.filter((c) => !c.isInsect), (c) => c.id, `${seedText}:impostors`);
  const want = Math.min(size, pool.length);
  let nIn = Math.min(insects.length, Math.ceil(want / 2));
  const nOut = Math.min(impostors.length, want - nIn);
  nIn = Math.min(insects.length, want - nOut);
  const picked = [...insects.slice(0, nIn), ...impostors.slice(0, nOut)];
  const poolOrder = (cards: readonly CreatureScan[]) =>
    [...cards].sort((a, b) => pool.indexOf(a) - pool.indexOf(b)).map((c) => c.id).join(',');
  const sourceOrder = poolOrder(picked);
  let round = picked;
  for (let salt = 0; salt < 16; salt++) {
    round = shuffleDeck(picked, (c) => (c.isInsect ? 'insect' : 'impostor'), `${seedText}:round:${salt}`);
    if (round.length < 2 || round.map((c) => c.id).join(',') !== sourceOrder) return round;
  }
  return round.length > 1 ? [...round.slice(1), round[0]] : round;
}

const SEGMENT_LABEL: Record<InsectSegment, string> = { head: 'Head', thorax: 'Thorax', abdomen: 'Abdomen' };
const SLOT_NAME = ['FRONT', 'MIDDLE', 'BACK'] as const;
const BOUNCER_TINT: Record<CreatureScan['group'], string> = {
  insect: '#a3e635',
  arachnid: '#a78bfa',
  myriapod: '#f59e0b',
  crustacean: '#94a3b8',
};

/** Crisp top-down creature sketch drawn from the card's own data (legs / antennae are countable). */
function renderCreatureSvg(cr: CreatureScan): string {
  const tint = BOUNCER_TINT[cr.group];
  const pairs = Math.max(0, Math.round(cr.legs / 2));
  const leg = (x: number, reach: number, lean: number) =>
    `<polyline points="${x},${60 - 10} ${x + lean},${60 - 10 - reach * 0.6} ${x + lean * 1.6},${60 - 10 - reach}" />` +
    `<polyline points="${x},${60 + 10} ${x + lean},${60 + 10 + reach * 0.6} ${x + lean * 1.6},${60 + 10 + reach}" />`;
  let legs = '';
  let body = '';
  let headX = 160;
  if (cr.group === 'insect') {
    for (let i = 0; i < pairs; i++) legs += leg(112 + (i - (pairs - 1) / 2) * 11, 30, (i - 1) * 7);
    body =
      `<ellipse cx="74" cy="60" rx="30" ry="19" fill="${tint}" fill-opacity="0.55" />` +
      `<ellipse cx="74" cy="60" rx="17" ry="10" class="glow-core" fill="#f7fee7" fill-opacity="0.75" />` +
      `<ellipse cx="116" cy="60" rx="16" ry="13" fill="${tint}" fill-opacity="0.8" />`;
    headX = 146;
  } else if (cr.group === 'arachnid') {
    for (let i = 0; i < pairs; i++) legs += leg(118 + (i - (pairs - 1) / 2) * 9, 38, (i - 1.5) * 9);
    body =
      `<ellipse cx="78" cy="60" rx="32" ry="24" fill="${tint}" fill-opacity="0.7" />` +
      `<circle cx="122" cy="60" r="18" fill="${tint}" fill-opacity="0.9" />`;
    headX = 0;
  } else if (cr.group === 'myriapod') {
    const segs = Math.min(pairs, 18);
    for (let i = 0; i < segs; i++) {
      const x = 150 - i * (126 / segs);
      body += `<ellipse cx="${x.toFixed(1)}" cy="60" rx="5.5" ry="8" fill="${tint}" fill-opacity="${0.95 - i * 0.025}" />`;
      legs += leg(x, 14, -3);
    }
    headX = 162;
  } else {
    // Roly-poly legs peek out from under the armour plates (still countable from above)
    for (let i = 0; i < pairs; i++) legs += leg(56 + i * (84 / Math.max(1, pairs - 1)), 24, -2);
    body = `<ellipse cx="98" cy="60" rx="58" ry="26" fill="${tint}" fill-opacity="0.85" />`;
    for (let i = 1; i < 7; i++) {
      body += `<path d="M ${48 + i * 14} 37 Q ${52 + i * 14} 60 ${48 + i * 14} 83" fill="none" stroke="#1e1b3a" stroke-opacity="0.35" stroke-width="2" />`;
    }
    headX = 162;
  }
  const head = headX
    ? `<circle cx="${headX}" cy="60" r="11" fill="${tint}" /><circle cx="${headX + 4}" cy="55" r="2.4" fill="#ffffff" /><circle cx="${headX + 4}" cy="65" r="2.4" fill="#ffffff" />`
    : '<circle cx="134" cy="55" r="2" fill="#ffffff" /><circle cx="134" cy="65" r="2" fill="#ffffff" />';
  let antennae = '';
  if (headX && cr.antennae > 0) {
    antennae += `<path d="M ${headX + 8} 52 Q ${headX + 20} 34 ${headX + 30} 26" /><circle cx="${headX + 30}" cy="26" r="3" fill="#fde68a" stroke="none" />`;
    if (cr.antennae > 1) {
      antennae += `<path d="M ${headX + 8} 68 Q ${headX + 20} 86 ${headX + 30} 94" /><circle cx="${headX + 30}" cy="94" r="3" fill="#fde68a" stroke="none" />`;
    }
  }
  return `
    <svg class="creature-sketch" viewBox="0 0 200 120" width="200" height="120" role="img" aria-label="${cr.name} sketch">
      <g class="sketch-legs" fill="none" stroke="#e9d5ff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">${legs}</g>
      ${body}
      ${head}
      <g fill="none" stroke="#f9a8d4" stroke-width="2.5" stroke-linecap="round">${antennae}</g>
    </svg>
  `;
}

/** Live glowing firefly-beetle: empty slots are identical glowing "?" pads (no shape giveaways). */
function renderBugSvg(parts: ReadonlySet<string>, legs: number, antennae: number, nextSlot: number): string {
  const slotY = [60, 116, 188];
  const pad = (i: number) =>
    `<g class="bug-slot ${i === nextSlot ? 'is-next-slot' : ''}"><rect x="112" y="${slotY[i] - 22}" width="76" height="44" rx="14" /><text x="150" y="${slotY[i] + 6}" text-anchor="middle">?</text></g>`;
  const head = parts.has('head')
    ? `<g class="bug-part is-snapped"><circle cx="150" cy="60" r="24" fill="url(#bugHead)" stroke="#e9d5ff" stroke-width="2" /><circle cx="140" cy="54" r="5" fill="#ffffff" /><circle cx="160" cy="54" r="5" fill="#ffffff" /><circle cx="141" cy="55" r="2.4" fill="#1e1033" /><circle cx="161" cy="55" r="2.4" fill="#1e1033" /><text x="150" y="76" text-anchor="middle" class="bug-part-label">HEAD</text></g>`
    : pad(0);
  const thorax = parts.has('thorax')
    ? `<g class="bug-part is-snapped"><ellipse cx="150" cy="116" rx="30" ry="25" fill="url(#bugThorax)" stroke="#fbcfe8" stroke-width="2" /><text x="150" y="120" text-anchor="middle" class="bug-part-label">THORAX</text></g>`
    : pad(1);
  const abdomen = parts.has('abdomen')
    ? `<g class="bug-part is-snapped"><ellipse cx="150" cy="188" rx="36" ry="44" fill="url(#bugShell)" stroke="#e9d5ff" stroke-width="2" /><ellipse class="bug-lantern" cx="150" cy="204" rx="22" ry="20" fill="#ecfccb" /><line x1="150" y1="146" x2="150" y2="184" stroke="#1e1033" stroke-opacity="0.45" stroke-width="2" /><text x="150" y="176" text-anchor="middle" class="bug-part-label">ABDOMEN</text></g>`
    : pad(2);
  let legLines = '';
  if (legs >= 6) {
    for (let i = 0; i < 3; i++) {
      const y = 104 + i * 12;
      legLines += `<g class="bug-leg-pair" style="animation-delay:${i * 110}ms"><polyline points="122,${y} 88,${y - 10} 70,${y + 10}" /><polyline points="178,${y} 212,${y - 10} 230,${y + 10}" /></g>`;
    }
  }
  let antennaLines = '';
  if (antennae >= 2) {
    antennaLines =
      '<g class="bug-antennae"><path d="M 140 40 Q 122 14 104 16" /><circle cx="104" cy="16" r="4.5" /><path d="M 160 40 Q 178 14 196 16" /><circle cx="196" cy="16" r="4.5" /></g>';
  }
  return `
    <svg class="insect-svg bug-build-svg" viewBox="0 0 300 250" width="280" height="234" role="img" aria-label="Your firefly-beetle build">
      <defs>
        <radialGradient id="bugHead" cx="40%" cy="35%" r="70%"><stop offset="0" stop-color="#8b5cf6" /><stop offset="1" stop-color="#4c1d95" /></radialGradient>
        <radialGradient id="bugThorax" cx="40%" cy="35%" r="70%"><stop offset="0" stop-color="#f9a8d4" /><stop offset="1" stop-color="#be185d" /></radialGradient>
        <radialGradient id="bugShell" cx="40%" cy="30%" r="75%"><stop offset="0" stop-color="#c084fc" /><stop offset="1" stop-color="#581c87" /></radialGradient>
      </defs>
      <rect x="6" y="6" width="288" height="238" rx="18" class="bug-stage-bg" />
      ${antennaLines}
      ${legLines}
      ${abdomen}
      ${thorax}
      ${head}
    </svg>
  `;
}

/**
 * Arena 4 — Insect Snow-Dome & Spirit Break (1-on-1 Focus Studio)
 * Strict 3-step sequential mastery lock:
 * - Step 1: Grammar Block-Bridge + Synonym/Antonym Twins (shuffled decks + "Tap to Hear")
 * - Step 2: Entomologist Build-a-Bug (neutral choices) + Insect vs. Impostor Snow-Dome Bouncer
 * - Step 3: Spirit Week 5-Min Movement Break Wheel
 */
export function mountArena4InsectDome(
  container: HTMLElement,
  ctx: ArenaHostContext,
): MountedArena {
  const kit = createStudio(container);
  const data = ctx.cartridge.arena4;
  const seedBase = `${ctx.cartridge.weekId}:${ctx.getState().lastActiveDate}`;
  const grammarDeck = buildGrammarDeck(data.grammarWords, `${seedBase}:grammar`);
  const pairDeck = buildPairDeck(data.wordPairs, `${seedBase}:pairs`);
  const bouncerRound = buildBouncerRound(data.creatures, `${seedBase}:bouncer`);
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

  // Step 2 — Phase A: Build-a-Bug, Phase B: Insect vs. Impostor bouncer
  const placedParts = new Set<InsectSegment>();
  let thoraxLegs = 0;
  let antennaeCount = 0;
  let insectBuilt = false;
  let creatureIdx = 0;
  let admitted = 0;
  let bounced = 0;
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
  /** Hint 3 on Build-a-Bug: one segment choice that does not fit, gently closed. */
  let closedSegment: InsectSegment | null = null;
  const GRAM_ORDER = ['noun', 'verb', 'adjective'] as const;
  const insectState = () => ({ parts: placedParts, legs: thoraxLegs, antennae: antennaeCount });
  /** Each Build-a-Bug question is its own prompt (front / middle / back slot, legs, antennae). */
  const buildQuestionKey = (): string => {
    const next = insectNextStep(insectState());
    return next === 'body' ? `body-${placedParts.size}` : next;
  };
  const currentPipPrompt = (): string | null => {
    if (activeStage === '1') {
      if (grammarIdx < grammarDeck.length) return `gram-${grammarIdx}`;
      if (pairIdx < pairDeck.length) return `pair-${pairIdx}`;
      return null;
    }
    if (activeStage === '2') {
      if (!insectBuilt) return `insect-${buildQuestionKey()}`;
      return bouncerRound[creatureIdx] ? `scan-${creatureIdx}` : null;
    }
    return null;
  };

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

  /** Segmented progress bar: solved pips glow gold, the current pip pulses softly. */
  const renderDeckTrack = (label: string, idx: number, total: number): string =>
    deckTrack(label, idx + (solved ? 1 : 0), total, { current: !solved });

  const renderStage1 = (): string => {
    if (grammarIdx < grammarDeck.length) {
      const w = grammarDeck[grammarIdx];
      return `
        <div class="studio-card word-sort-card" data-pk="s1-gram">
          <div class="studio-head">
            <h2>Grammar Block-Bridge <span class="head-count tabular-num">${grammarIdx + 1}/${grammarDeck.length}</span></h2>
            <p>Sort each word into Noun, Verb, or Adjective.</p>
          </div>
          ${renderDeckTrack('Word Blocks', grammarIdx, grammarDeck.length)}

          <div class="ore-stage-box word-stage ${solved ? 'is-solved' : ''}">
            ${solveBurst()}
            <div class="word-stage-row">
              <div class="ore-crystal-block glide-in" data-pk="gram-${grammarIdx}">
                <span class="ore-word" data-role="gram-word">${w.word}</span>
                ${
                  pip.ladder.level >= 2
                    ? `<span class="pip-frames" aria-label="Test sentences">${grammarFrames(w)
                        .map((f) => `<span class="pip-frame-chip">${f}</span>`)
                        .join('')}</span>`
                    : ''
                }
              </div>
              ${hearWordPill(w.word)}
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

    if (pairIdx < pairDeck.length) {
      const pair = pairDeck[pairIdx];
      return `
        <div class="studio-card word-sort-card" data-pk="s1-pair">
          <div class="studio-head">
            <h2>Synonyms vs. Antonyms <span class="head-count tabular-num">${pairIdx + 1}/${pairDeck.length}</span></h2>
            <p>Do these words mean the same or the opposite?</p>
          </div>
          ${renderDeckTrack('Word Twins', pairIdx, pairDeck.length)}

          <div class="pair-stage-box word-stage ${solved ? 'is-solved' : ''}">
            ${solveBurst()}
            <div class="pair-pills glide-in ${pip.ladder.level >= 2 ? 'is-pip-lit' : ''}" data-pk="pair-${pairIdx}">
              <span class="pair-word"><span class="pair-chip">${pair.left}</span>${hearWordPill(pair.left, 'is-compact')}</span>
              <span class="pair-vs">&harr;</span>
              <span class="pair-word"><span class="pair-chip">${pair.right}</span>${hearWordPill(pair.right, 'is-compact')}</span>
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

  /** Neutral choice order is shuffled per question, so the answer never sits in a fixed spot. */
  const choiceOrder = (key: string): InsectSegment[] =>
    shuffleDeck(INSECT_SEGMENTS, (s) => s, `${seedBase}:bug:${key}`);

  const renderBuildPhase = (): string => {
    const state = insectState();
    const next = insectNextStep(state);
    const qKey = buildQuestionKey();
    const slot = Math.min(placedParts.size, 2);
    const question =
      next === 'body'
        ? `Which body part snaps into the ${SLOT_NAME[slot]} slot?`
        : next === 'legs'
          ? 'Where do all 6 legs connect?'
          : 'Where do the 2 antennae go?';
    const tag = next === 'body' ? `STEP 1 &middot; BODY (${placedParts.size + 1}/3)` : next === 'legs' ? 'STEP 2 &middot; LEGS' : 'STEP 3 &middot; ANTENNAE';
    const stepState = (s: 'body' | 'legs' | 'antennae') => {
      const order = ['body', 'legs', 'antennae'];
      const cur = order.indexOf(next);
      const me = order.indexOf(s);
      return me < cur ? 'is-done' : me === cur ? 'is-current' : '';
    };
    return `
      <div class="studio-card bug-lab-card" data-pk="s2-build">
        <div class="studio-head">
          <h2>Entomologist Build-a-Bug <span class="head-count">Part 1 of 2</span></h2>
          <p>Build a glowing firefly-beetle: pick each body part, then decide where the legs and antennae belong.</p>
        </div>

        <div class="bug-lab-grid">
          <div class="bug-canvas-col">
            ${renderBugSvg(placedParts, thoraxLegs, antennaeCount, next === 'body' ? placedParts.size : -1)}
            <div class="insect-checklist tabular-num">
              <span class="${placedParts.size === 3 ? 'is-done' : ''}">Body <strong>${placedParts.size}/3</strong></span>
              <span class="${thoraxLegs === 6 ? 'is-done' : ''}">Legs <strong>${thoraxLegs}/6</strong></span>
              <span class="${antennaeCount === 2 ? 'is-done' : ''}">Antennae <strong>${antennaeCount}/2</strong></span>
            </div>
          </div>

          <div class="bug-question-col">
            <ol class="bug-steps" aria-label="Build steps">
              <li class="bug-step ${stepState('body')}">${icon('layers', 14)} Body</li>
              <li class="bug-step ${stepState('legs')}">${icon('bug', 14)} Legs</li>
              <li class="bug-step ${stepState('antennae')}">${icon('sparkle', 14)} Antennae</li>
            </ol>

            <div class="bug-question glide-in ${pip.ladder.level >= 2 ? 'is-pip-target' : ''}" data-pk="bugq-${qKey}">
              <div class="card-tag">${tag}</div>
              <h3 class="bug-question-text">${question}</h3>
              <div class="bug-choice-row" role="group" aria-label="${question}">
                ${choiceOrder(qKey)
                  .map(
                    (seg) =>
                      `<button type="button" class="bug-choice-btn${closedSegment === seg ? ' is-pip-closed' : ''}" data-bug-pick="${seg}" ${closedSegment === seg ? 'disabled' : ''}><span class="bug-choice-dot" aria-hidden="true"></span><strong>${SEGMENT_LABEL[seg]}</strong></button>`,
                  )
                  .join('')}
              </div>
            </div>

            ${renderPipStrip({
              message: insectFeedback || 'Tap the body part that belongs there.',
              tone: insectTone,
              ladder: pip.ladder,
              hints: insectBuildHints(state),
            })}
          </div>
        </div>
      </div>
    `;
  };

  const renderDome = (): string => {
    const fireflies = Array.from({ length: admitted }, (_, i) => {
      const x = 56 + i * 24;
      const y = 92 - (i % 2) * 18;
      return `<circle class="dome-firefly" cx="${x}" cy="${y}" r="7" style="animation-delay:${i * 240}ms" />`;
    }).join('');
    const flakes = [28, 62, 98, 128].map((x, i) => `<circle cx="${x}" cy="${40 + (i % 2) * 22}" r="2" fill="#ffffff" fill-opacity="0.7" />`).join('');
    return `
      <svg class="snow-dome-svg" viewBox="0 0 160 150" width="160" height="150" role="img" aria-label="Snow-Dome: ${admitted} insects inside">
        <path d="M 14 118 A 66 66 0 0 1 146 118 Z" class="dome-glass" />
        ${flakes}
        ${fireflies}
        <rect x="8" y="116" width="144" height="22" rx="8" class="dome-base" />
      </svg>
    `;
  };

  const renderBouncerPhase = (): string => {
    const cr = bouncerRound[creatureIdx];
    if (!cr) {
      return `
        <div class="studio-card center-stack" data-pk="s2-done">
          <div class="complete-emblem">${icon('check', 28)}</div>
          <h2>Certified Snow-Dome Entomologist</h2>
          <p>You built a true 6-legged insect and bounced every sneaky impostor out of the Snow-Dome.</p>
          <button type="button" class="big-btn gold" data-goto-stage="3">
            ${icon('sparkle', 17)}
            <span>Enter Movement Break</span>
            ${icon('chevronRight', 16)}
          </button>
        </div>
      `;
    }
    const pips = bouncerRound
      .map((_, i) => `<span class="deck-pip ${i < creatureIdx || (i === creatureIdx && solved) ? 'is-done' : i === creatureIdx ? 'is-current' : ''}"></span>`)
      .join('');
    return `
      <div class="studio-card bouncer-card" data-pk="s2-bouncer">
        <div class="studio-head">
          <h2>Insect vs. Impostor <span class="head-count tabular-num">${creatureIdx + 1}/${bouncerRound.length}</span></h2>
          <p>Snow-Dome Bouncer: check the legs, body parts and antennae. Let real insects in — bounce the impostors!</p>
        </div>

        <div class="bouncer-grid">
          <div class="bouncer-dome-col">
            ${renderDome()}
            <div class="bouncer-tally tabular-num">
              <span>${icon('snowflake', 13)} In the Dome <strong>${admitted}</strong></span>
              <span>${icon('refresh', 13)} Bounced <strong>${bounced}</strong></span>
            </div>
            <div class="deck-track-pips bouncer-pips" aria-hidden="true">${pips}</div>
          </div>

          <div class="bouncer-main-col">
            <div class="creature-scan-card bouncer-creature glide-in ${solved ? 'is-solved' : ''}" data-pk="cr-${creatureIdx}">
              ${solveBurst()}
              <div class="creature-portrait">${renderCreatureSvg(cr)}</div>
              <h4>${cr.name}</h4>
              <div class="creature-habitat">Found in: ${cr.habitat}</div>
              <div class="creature-stats tabular-num ${pip.ladder.level >= 2 ? 'is-pip-lit' : ''}">
                <span class="stat-pill">Body Parts: <strong>${cr.bodyParts}</strong></span>
                <span class="stat-pill">Legs: <strong>${cr.legs}</strong></span>
                <span class="stat-pill">Antennae: <strong>${cr.antennae}</strong></span>
              </div>
            </div>
            ${renderPipStrip({
              message: insectFeedback || 'Scientist rule: 3 body parts + 6 legs + 2 antennae = True Insect.',
              tone: insectTone,
              ladder: pip.ladder,
              hints: creatureHints(cr),
            })}
            <div class="lever-row bouncer-row">
              <button type="button" class="lever-btn bouncer-btn" data-bounce-ans="in">
                <strong>${icon('snowflake', 16)} LET IN</strong>
                <small>Into the Snow-Dome</small>
              </button>
              <button type="button" class="lever-btn bouncer-btn" data-bounce-ans="out">
                <strong>${icon('refresh', 16)} BOUNCE</strong>
                <small>Impostor out!</small>
              </button>
            </div>
          </div>
        </div>
      </div>
    `;
  };

  const renderStage2 = (): string => (insectBuilt ? renderBouncerPhase() : renderBuildPhase());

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
    if (pip.ladder.setPrompt(currentPipPrompt())) {
      closedGram = null;
      closedSegment = null;
    }
    const s1 = isStage1Done();
    const s2 = isStage2Done();
    const s3 = isStage3Done();
    const steps: FocusStepSpec[] = [
      { id: '1', label: 'Grammar Block-Bridge', done: s1, unlocked: true },
      { id: '2', label: 'Insect Builder & Bouncer', done: s2, unlocked: s1 },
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

  /** All 5 Build-a-Bug decisions made: the firefly-beetle glows, then the Bouncer opens. */
  const checkInsectComplete = () => {
    if (placedParts.size === 3 && thoraxLegs === 6 && antennaeCount === 2) {
      sfx.playGoldenCrit();
      ctx.awardGems(20, 'Built True Insect');
      insectTone = 'good';
      insectFeedback = 'Your firefly-beetle glows! 3 body parts, 6 legs, 2 antennae. Now guard the Snow-Dome!';
      solveWithBeat(() => {
        insectBuilt = true;
        insectFeedback = '';
        insectTone = 'neutral';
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

  // "Tap to Hear": baked local MP3 when the cartridge ships one, clean speech fallback otherwise.
  // Never an answer, never a miss, never advances.
  kit.on('click', HEAR_WORD_SELECTOR, (btn) => {
    const word = btn.dataset.hearWord;
    if (!word) return;
    voiceEngine.speak(word, { wordHint: word, rate: 0.9 });
  });

  kit.on('click', '[data-gram]', (btn) => {
    const w = grammarDeck[grammarIdx];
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
    const pair = pairDeck[pairIdx];
    if (!pair || kit.beat.busy) return;
    if (btn.dataset.pairAns === pair.relation) {
      pip.ladder.hideBubble();
      sfx.playGoldenCrit();
      ctx.awardGems(8, `Pair: ${pair.left}/${pair.right}`);
      grammarTone = 'good';
      grammarFeedback = `"${pair.left}" and "${pair.right}" are ${pair.relation}s.`;
      solveWithBeat(() => {
        pairIdx++;
        if (pairIdx >= pairDeck.length) {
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

  // Phase A — every choice is neutral; only the bug itself shows what clicked into place
  kit.on('click', '[data-bug-pick]', (btn) => {
    if (kit.beat.busy || insectBuilt) return;
    const picked = btn.dataset.bugPick as InsectSegment;
    if (!INSECT_SEGMENTS.includes(picked) || picked === closedSegment) return;
    const state = insectState();
    const next = insectNextStep(state);
    if (picked !== insectExpectedSegment(state)) {
      sfx.playSoftBoing();
      insectTone = 'warn';
      insectFeedback = insectMicroTip(state, picked);
      pip.ladder.recordMiss();
      slipWithBeat('.bug-question');
      return;
    }
    pip.ladder.hideBubble();
    insectTone = 'good';
    if (next === 'body') {
      sfx.playBlockPlace('amethyst');
      placedParts.add(picked);
      insectFeedback = `Snap! The ${SEGMENT_LABEL[picked]} clicks into the ${SLOT_NAME[placedParts.size - 1].toLowerCase()} slot.`;
    } else if (next === 'legs') {
      sfx.playSparkle();
      thoraxLegs = 6;
      insectFeedback = 'Click, click, click! 3 pairs of legs snap onto the Thorax.';
    } else {
      sfx.playSparkle();
      antennaeCount = 2;
      insectFeedback = 'Boop, boop! 2 feelers pop onto the Head.';
    }
    if (!checkInsectComplete()) render();
  });

  // Phase B — Insect vs. Impostor bouncer
  kit.on('click', '[data-bounce-ans]', (btn) => {
    const cr = bouncerRound[creatureIdx];
    if (!cr || kit.beat.busy) return;
    const letIn = btn.dataset.bounceAns === 'in';
    if (letIn === cr.isInsect) {
      pip.ladder.hideBubble();
      sfx.playGoldenCrit();
      ctx.awardGems(12, `Bouncer: ${cr.name}`);
      insectTone = 'good';
      insectFeedback = cr.fact;
      if (letIn) admitted++;
      else bounced++;
      solveWithBeat(() => {
        creatureIdx++;
        if (creatureIdx >= bouncerRound.length) {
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
          insectFeedback = '';
          insectTone = 'neutral';
          sfx.playGlideIn();
        }
      });
    } else {
      sfx.playSoftBoing();
      insectTone = 'warn';
      insectFeedback = `${cr.name}: ${cr.bodyParts} body parts, ${cr.legs} legs, ${cr.antennae} antennae. A true insect needs exactly 3, 6 and 2 — check each one!`;
      pip.ladder.recordMiss();
      slipWithBeat('.bouncer-row');
    }
  });

  /** Hint 3 — First-Step Rescue: Pip only narrows the choices; Violet makes every snap herself. */
  const applyPipRescue = () => {
    if (activeStage === '1' && grammarIdx < grammarDeck.length) {
      const w = grammarDeck[grammarIdx];
      const idx = wrongChoiceToClose(GRAM_ORDER.indexOf(w.category), GRAM_ORDER.length, grammarIdx);
      closedGram = GRAM_ORDER[idx] ?? null;
    } else if (activeStage === '2' && !insectBuilt && insectRescueAllowed(insectState())) {
      const expected = insectExpectedSegment(insectState());
      const idx = wrongChoiceToClose(INSECT_SEGMENTS.indexOf(expected), INSECT_SEGMENTS.length, placedParts.size);
      closedSegment = INSECT_SEGMENTS[idx] ?? null;
      sfx.playSparkle();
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
