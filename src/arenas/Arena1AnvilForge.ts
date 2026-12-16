import { sfx } from '../audio/sfx';
import { voiceEngine } from '../audio/voiceEngine';
import { logSpellingSlip } from '../state/storage';
import { renderFocusBar, type FocusStepSpec } from '../ui/FocusBar';
import { icon } from '../ui/icons';
import { attachPipCoach, renderPipStrip } from '../ui/PipCoach';
import type { AwPattern, SpellingWord } from '../weeks/types';
import { forgeHints, letterSkeleton, oreSorterHints, wrongChoiceToClose } from './pipHints';
import {
  BEAT_MS,
  createStudio,
  deckTrack,
  hashSeed,
  HEAR_WORD_SELECTOR,
  hearWordPill,
  replayClass,
  shuffleNoTriples,
  solveBurst,
} from './studioKit';
import type { ArenaHostContext, MountedArena } from './types';

type StageKey = '1' | '2' | '3';

interface QueueCard {
  word: SpellingWord;
  secondChance: boolean;
  missedThisCard: boolean;
}

const QWERTY_ROWS = [
  ['q', 'w', 'e', 'r', 't', 'y', 'u', 'i', 'o', 'p'],
  ['a', 's', 'd', 'f', 'g', 'h', 'j', 'k', 'l'],
  ['z', 'x', 'c', 'v', 'b', 'n', 'm'],
] as const;

/** Arm-tap wave spacing (ms) between Shoulder -> Elbow -> Wrist. */
const ARM_WAVE_STEP_MS = 380;

/**
 * The Ore Sorter deck: a deterministic shuffle of the 10 words where no 3 consecutive words share
 * the same AU / AW / AUGH team (so the answer is never "straight across").
 */
export function buildOreSorterDeck(words: readonly SpellingWord[], seedText: string): SpellingWord[] {
  return shuffleNoTriples(words, (w) => w.pattern, hashSeed(seedText));
}

/**
 * Arena 1 — Crystal Anvil Forge (1-on-1 Focus Studio)
 * Strict sequential mastery locks with 3-Dot Progress Stepper:
 * - Step 1: Arm-Tap Soundboard (guided Shoulder -> Elbow -> Wrist wave with wooden tap cues)
 * - Step 2: AU / AW / AUGH Ore Sorter (shuffled deck, ~800ms crystal-forge beat with hopper lock,
 *           zero-spoiler Rewind Shield + 2-turn re-queue)
 * - Step 3: Cold Keyboard Boss Forge (speaks word + sentence with ZERO visible spelling hint;
 *           physical keyboard + touch QWERTY, c-vs-k coaching, 2-turn Second-Chance Re-Queue)
 * Every interaction patches the Focus Studio IN PLACE (no card teardown, no blink).
 */
export function mountArena1AnvilForge(
  container: HTMLElement,
  ctx: ArenaHostContext,
): MountedArena {
  const kit = createStudio(container);
  const words = ctx.cartridge.spellingWords;
  const initDb = ctx.getState().dailyBoards.arena1;
  const tappedWords = new Set<string>(initDb.soundboardTapped);

  const isStage1Done = () => words.every((w) => tappedWords.has(w.word));
  const isStage2Done = () => ctx.getState().dailyBoards.arena1.sorterDone;
  const isStage3Done = () => ctx.getState().dailyBoards.arena1.forgeDone;

  // Auto-resume straight to the first unfinished stage (no shortcuts!)
  let activeStage: StageKey = !isStage1Done() ? '1' : !isStage2Done() ? '2' : !isStage3Done() ? '3' : '1';

  // Step 1 state
  let activeSoundWord: SpellingWord | null = words[0] ?? null;
  let armTapStep = -1;
  let armTimers: number[] = [];

  // Step 2 state (shuffled deck + Adaptive Second-Chance Queue)
  const sorterDeck = buildOreSorterDeck(
    words,
    `${ctx.cartridge.weekId}:${ctx.getState().lastActiveDate}`,
  );
  const sorterQueue: QueueCard[] = sorterDeck.map((w) => ({
    word: w,
    secondChance: false,
    missedThisCard: false,
  }));
  let sorterDoneCount = 0;
  let sorterTurn = 0;
  let sorterCardShownAt = performance.now();
  let sorterFeedback = '';
  let sorterTone: 'neutral' | 'good' | 'gold' | 'warn' = 'neutral';
  let sorterForging: AwPattern | null = null;

  // Step 3 state (Cold Keyboard Boss Forge + Adaptive 2-Turn Re-Queue)
  const forgeQueue: QueueCard[] = words.map((w) => ({
    word: w,
    secondChance: false,
    missedThisCard: false,
  }));
  let forgeDoneCount = 0;
  let forgeTurn = 0;
  let typedLetters = '';
  let forgeFeedback = '';
  let forgeTone: 'neutral' | 'good' | 'warn' = 'neutral';
  let forgeSolving = false;

  // "Ask Pip" 3-step hint ladder (resets on every new prompt)
  const pip = attachPipCoach(container, () => render());
  /** Hint 3 on the Ore Sorter: one hopper that does not fit, gently closed. */
  let closedHopper: AwPattern | null = null;

  const currentPipPrompt = (): string | null => {
    if (activeStage === '2' && sorterQueue[0]) return `sorter-${sorterTurn}`;
    if (activeStage === '3' && forgeQueue[0]) return `forge-${forgeTurn}`;
    return null;
  };

  /** Hint 3 — First-Step Rescue: Pip does just the first step, then quietly re-queues the card. */
  const applyPipRescue = () => {
    if (activeStage === '2') {
      const card = sorterQueue[0];
      if (!card) return;
      const order: AwPattern[] = ['au', 'aw', 'augh'];
      const idx = wrongChoiceToClose(order.indexOf(card.word.pattern), order.length, sorterTurn);
      closedHopper = order[idx] ?? null;
      card.missedThisCard = true; // friendly 2-turn comeback for a solo try
    } else if (activeStage === '3') {
      const card = forgeQueue[0];
      if (!card) return;
      typedLetters = card.word.word.charAt(0).toLowerCase();
      card.missedThisCard = true;
    }
  };

  const renderSkeleton = (word: SpellingWord, typed: string, cls: string): string => {
    const slots = letterSkeleton(word);
    const extra = typed.length > slots.length ? Array.from(typed.slice(slots.length)) : [];
    return `
      <span class="letter-skeleton ${cls}" aria-label="${slots.length} letter boxes">
        ${slots
          .map((slot, i) => `<span class="skel-box ${slot.team ? 'is-team' : ''} ${typed[i] ? 'is-filled' : ''}">${typed[i] ?? ''}</span>`)
          .join('')}
        ${extra.map((ch) => `<span class="skel-box is-extra">${ch}</span>`).join('')}
      </span>
    `;
  };

  const clearArmTimers = () => {
    armTimers.forEach((id) => window.clearTimeout(id));
    armTimers = [];
  };

  const speakWord = (w: string, rate = 0.85) => voiceEngine.speak(w, { wordHint: w, rate });

  const requeueTwoLater = (queue: QueueCard[], word: SpellingWord): void => {
    const insertIdx = Math.min(2, queue.length);
    if (!queue.some((q) => q.word.word === word.word && q.secondChance)) {
      queue.splice(insertIdx, 0, {
        word,
        secondChance: true,
        missedThisCard: false,
      });
    }
  };

  const speakWordAndAnimateArm = (wordObj: SpellingWord) => {
    const waveMs = Math.max(1, wordObj.armTaps.length) * ARM_WAVE_STEP_MS + 220;
    // Anti-mash: one calm arm wave at a time
    if (!kit.beat.run(waveMs)) return;
    clearArmTimers();
    activeSoundWord = wordObj;
    const wasAllTapped = isStage1Done();
    tappedWords.add(wordObj.word);
    ctx.updateState((s) => ({
      ...s,
      dailyBoards: {
        ...s.dailyBoards,
        arena1: { ...s.dailyBoards.arena1, soundboardTapped: Array.from(tappedWords) },
      },
    }));
    const isNowAllTapped = isStage1Done();
    if (!wasAllTapped && isNowAllTapped) {
      ctx.awardBlocks(10, 'Arm-Tap Soundboard');
      const starRes = ctx.completeArena(1);
      if (starRes.newlyAwarded) {
        ctx.toast('Arena 1 Star & +25 Bonus Blocks earned!', 'gold');
      } else {
        ctx.toast('Soundboard complete! +10 Build Blocks earned.', 'gold');
      }
    }
    speakWord(wordObj.word);

    // Guided Shoulder -> Elbow -> Wrist wave, each joint synced to a soft wooden tap
    armTapStep = 0;
    sfx.playWoodTap(0);
    render();
    wordObj.armTaps.forEach((_, idx) => {
      if (idx === 0) return;
      armTimers.push(
        window.setTimeout(() => {
          armTapStep = idx;
          sfx.playWoodTap(idx);
          render();
        }, idx * ARM_WAVE_STEP_MS),
      );
    });
    armTimers.push(
      window.setTimeout(() => {
        armTapStep = -1;
        render();
      }, wordObj.armTaps.length * ARM_WAVE_STEP_MS + 520),
    );
  };

  const finishSorterStage = () => {
    const alreadyDone = isStage2Done();
    ctx.updateState((s) => ({
      ...s,
      dailyBoards: {
        ...s.dailyBoards,
        arena1: { ...s.dailyBoards.arena1, sorterDone: true },
      },
    }));
    if (!alreadyDone) ctx.awardBlocks(10, 'Crystal Ore Sorter');
    const starRes = ctx.completeArena(1);
    if (starRes.newlyAwarded) {
      ctx.toast('Arena 1 Star & +25 Bonus Blocks earned!', 'gold');
    } else {
      ctx.toast('Sorting done! Spell It is open.', 'gold');
    }
  };

  const handleSortChoice = (choice: AwPattern) => {
    const card = sorterQueue[0];
    if (!card || kit.beat.busy) return;
    const elapsedMs = performance.now() - sorterCardShownAt;

    if (closedHopper === choice) return;
    if (choice === card.word.pattern) {
      pip.ladder.hideBubble();
      const goldenCrit = elapsedMs >= 800 && !card.missedThisCard;
      if (card.missedThisCard) {
        sorterTone = 'good';
        sorterFeedback = `Yes! "${card.word.word}" comes back soon for one more try.`;
      } else {
        sorterDoneCount++;
        if (goldenCrit) {
           ctx.awardGems(15, `Golden Crit: ${card.word.word}`, `sort/${card.word.word}`);
          sorterTone = 'gold';
           sorterFeedback = `Super! "${card.word.word}" uses ${choice.toUpperCase()}.`;
        } else {
           ctx.awardGems(8, `Sorted ${card.word.word}`, `sort/${card.word.word}`);
          sorterTone = 'good';
           sorterFeedback = `Yes! "${card.word.word}" uses ${choice.toUpperCase()}.`;
        }
      }
      sfx.playCrystalForge();
      if (goldenCrit) kit.later(() => sfx.playGoldenCrit(), 160);

      // ~800ms crystal-forge beat: hopper glows, word melts into the hopper, hoppers locked
      sorterForging = choice;
      kit.beat.run(BEAT_MS.forge, () => {
        sorterQueue.shift();
        if (card.missedThisCard) requeueTwoLater(sorterQueue, card.word);
        sorterForging = null;
        sorterTurn++;
        sorterCardShownAt = performance.now();
        if (sorterQueue.length === 0) {
          finishSorterStage();
        } else {
          sfx.playGlideIn();
        }
        render();
      });
      render();
      return;
    }

    // Wrong hopper -> gentle boing, zero-spoiler Rewind Shield + Coach Radar log, short calm pause
    sfx.playSoftBoing();
    card.missedThisCard = true;
    pip.ladder.recordMiss();
    sorterTone = 'warn';
    sorterFeedback = `Try again! ${card.word.nonSpoilerHint}`;
    ctx.updateState((s) => logSpellingSlip(s, card.word.word, card.word.pattern, false));
    kit.beat.run(BEAT_MS.slip);
    render();
    replayClass(container.querySelector('.ore-stage-box'), 'wobble');
  };

  const handleForgeCheck = () => {
    const card = forgeQueue[0];
    if (!card || kit.beat.busy) return;
    const attempt = typedLetters.trim().toLowerCase();
    if (!attempt) {
      sfx.playSoftBoing();
      forgeTone = 'warn';
      forgeFeedback = 'Type the word first.';
      render();
      return;
    }

    const target = card.word.word.toLowerCase();
    if (attempt === target) {
      pip.ladder.hideBubble();
      if (card.missedThisCard) {
        sfx.playAnvilStrike();
        forgeTone = 'good';
        forgeFeedback = 'Yes! It comes back soon for one more try.';
      } else {
        forgeDoneCount++;
        // Bell-anvil ping as the word is forged, then the golden shimmer for clean mastery
        sfx.playAnvilStrike();
        kit.later(() => sfx.playGoldenCrit(), 220);
        ctx.awardGems(15, `Boss-forged ${target}`);
        forgeTone = 'good';
         forgeFeedback = 'Yes! You spelled it!';
      }
      forgeSolving = true;
      kit.beat.run(BEAT_MS.advance, () => {
        forgeQueue.shift();
        if (card.missedThisCard) requeueTwoLater(forgeQueue, card.word);
        forgeSolving = false;
        typedLetters = '';
        forgeTurn++;
        if (forgeQueue.length === 0) {
          const alreadyDone = isStage3Done();
          ctx.updateState((s) => ({
            ...s,
            dailyBoards: {
              ...s.dailyBoards,
              arena1: { ...s.dailyBoards.arena1, forgeDone: true },
            },
          }));
          if (!alreadyDone) ctx.awardBlocks(10, 'Cold Keyboard Boss Forge');
          const starRes = ctx.completeArena(1);
          if (starRes.newlyAwarded) {
            ctx.toast('Arena 1 Star & +25 Bonus Blocks earned!', 'gold');
          } else if (starRes.eligible) {
            ctx.toast('Crystal Anvil mastered again!', 'gold');
          }
        } else {
          sfx.playGlideIn();
          const nextWord = forgeQueue[0].word.word;
          kit.later(() => speakWord(nextWord), 260);
        }
        render();
      });
      render();
      return;
    }

    // Wrong spelling -> zero-spoiler coaching + c-vs-k detection + Coach Radar + mandatory 2-turn re-queue
    sfx.playSoftBoing();
    card.missedThisCard = true;
    pip.ladder.recordMiss();
    forgeTone = 'warn';

    const cVsKSlip =
      Boolean(card.word.cStarterSpotlight) && attempt.startsWith('k') && target.startsWith('c');
    const usedWrongAwTeam =
      (attempt.includes('au') || attempt.includes('aw') || attempt.includes('augh')) &&
      !attempt.includes(card.word.pattern);

    ctx.updateState((s) => logSpellingSlip(s, card.word.word, card.word.pattern, cVsKSlip));

    if (cVsKSlip) {
      forgeFeedback =
        'Try again! Before a, o, u, or r, we use C instead of K.';
    } else if (usedWrongAwTeam) {
      forgeFeedback = `Good ear! Try a different /aw/ team. ${card.word.nonSpoilerHint}`;
    } else {
      forgeFeedback = `Try again! Listen and tap each sound. ${card.word.nonSpoilerHint}`;
    }
    kit.beat.run(BEAT_MS.slip);
    render();
    replayClass(container.querySelector('.blind-audio-box'), 'wobble');
  };

  const appendLetter = (ch: string) => {
    if (activeStage !== '3' || !forgeQueue[0] || kit.beat.busy) return;
    if (!/^[a-z]$/i.test(ch) || typedLetters.length >= 14) return;
    sfx.playTap();
    typedLetters += ch.toLowerCase();
    render();
  };

  const backspaceLetter = () => {
    if (activeStage !== '3' || !forgeQueue[0] || typedLetters.length === 0 || kit.beat.busy) return;
    sfx.playTap();
    typedLetters = typedLetters.slice(0, -1);
    render();
  };

  const isExternalInteractive = (el: Element | null): el is HTMLElement => {
    if (!el || el.closest('.touch-qwerty')) return false;
    const tag = el.tagName;
    if (tag === 'BUTTON' || tag === 'A' || tag === 'SELECT' || tag === 'SUMMARY') return true;
    return el.getAttribute('role') === 'button';
  };

  // Physical laptop keyboard support for Stage 3 Cold Keyboard Boss Forge!
  const onWindowKeyDown = (e: KeyboardEvent) => {
    if (activeStage !== '3' || !forgeQueue[0]) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const active = document.activeElement;
    if (active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA' || active.tagName === 'SELECT')) return;

    if (/^[a-z]$/i.test(e.key)) {
      e.preventDefault();
      if (isExternalInteractive(active)) active.blur();
      appendLetter(e.key);
    } else if (e.key === 'Backspace') {
      e.preventDefault();
      if (isExternalInteractive(active)) active.blur();
      backspaceLetter();
    } else if (e.key === 'Enter') {
      if (isExternalInteractive(active)) return;
      e.preventDefault();
      handleForgeCheck();
    } else if (e.key === 'Escape') {
      if (typedLetters.length > 0 && !kit.beat.busy) {
        e.preventDefault();
        typedLetters = '';
        render();
      }
    }
  };

  window.addEventListener('keydown', onWindowKeyDown);

  const renderStage1 = (): string => {
    const sel = activeSoundWord ?? words[0];
    const joints = ['Shoulder', 'Elbow', 'Wrist'];
    const canAdvance = isStage1Done();

    return `
      <div class="studio-card" data-pk="stage-1">
        <div class="studio-head">
          <h2>Tap Each Word</h2>
          <p>Tap a word. Tap your arm for each sound.</p>
        </div>

        <div class="arm-tap-visualizer arena-hero ${armTapStep >= 0 ? 'is-waving' : ''}">
          <div class="arm-word-big">
            <span class="arena-hero-prompt">${sel.word}</span>
            <span class="pattern-pill pat-${sel.pattern}">${sel.pattern.toUpperCase()}</span>
            ${sel.cStarterSpotlight ? `<span class="c-spotlight-badge">Starts with C</span>` : ''}
          </div>
          <div class="arm-dots-row">
            ${sel.armTaps
              .map(
                (seg, idx) => `
              <div class="arm-dot ${armTapStep === idx ? 'active' : ''} ${armTapStep > idx ? 'passed' : ''}">
                <small>${joints[idx] ?? 'Tap'}</small>
                <strong>${seg}</strong>
              </div>
            `,
              )
              .join('<span class="arm-arrow">&rarr;</span>')}
          </div>
          <button type="button" class="pill-btn primary" data-action="replay-sound">
            ${icon('volume', 16)}
            <span>Hear "${sel.word}"</span>
          </button>
        </div>

        <div class="word-grid">
          ${words
            .map(
              (w) => `
            <button type="button" class="word-chip ${tappedWords.has(w.word) ? 'explored' : ''} ${sel.word === w.word ? 'selected' : ''}" data-sound-word="${w.word}">
              <span class="wc-word">${w.word}</span>
              <span class="wc-tags">
                <span class="mini-pat pat-${w.pattern}">${w.pattern}</span>
                ${w.cStarterSpotlight ? `<span class="mini-c">C</span>` : ''}
              </span>
            </button>
          `,
            )
            .join('')}
        </div>

        <div class="stage-footer">
          <span class="tabular-num">Tapped <strong>${tappedWords.size} / ${words.length}</strong></span>
          <button type="button" class="big-btn ${canAdvance ? 'gold' : 'secondary'}" data-goto-stage="2" ${canAdvance ? '' : 'disabled'}>
            ${canAdvance ? icon('chevronRight', 17) : icon('lock', 15)}
            <span>${canAdvance ? 'Next: Sort the Words' : 'Tap all 10 words first'}</span>
          </button>
        </div>
      </div>
    `;
  };

  const renderStage2 = (): string => {
    const card = sorterQueue[0];
    if (!card) {
      return `
        <div class="studio-card center-stack" data-pk="stage-2-done">
          <div class="complete-emblem">${icon('check', 28)}</div>
          <h2>All 10 Words Sorted!</h2>
          <p>Great sorting! Next up: spell the words.</p>
          <button type="button" class="big-btn gold" data-goto-stage="3">
            ${icon('anvil', 17)}
            <span>Next: Spell It</span>
            ${icon('chevronRight', 16)}
          </button>
        </div>
      `;
    }
    const forging = sorterForging !== null;
    return `
      <div class="studio-card" data-pk="stage-2">
        <div class="studio-head">
          <h2>Sort the Words</h2>
          <p>Which /aw/ spelling is in the word?</p>
        </div>

        ${deckTrack('Words', sorterDoneCount, words.length, {
          current: !forging,
          countHtml: `Mastered: <strong>${sorterDoneCount} / ${words.length}</strong>`,
        })}

        <div class="ore-stage-box ${forging ? 'is-forging' : ''}">
          <div class="ore-card-slot arena-hero">
            <div class="ore-card" data-pk="ore-${sorterTurn}-${card.word.word}">
              ${card.secondChance ? `<div class="second-chance-pill">${icon('sparkle', 13)} Try it again</div>` : ''}
              <div class="ore-crystal-block">
                <span class="ore-word arena-hero-prompt" data-role="ore-word">${card.word.word}</span>
                ${pip.ladder.level >= 2 ? renderSkeleton(card.word, '', 'is-compact') : ''}
                ${hearWordPill(card.word.word)}
              </div>
              <span class="forge-sparkles" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i><i></i></span>
            </div>
          </div>
          ${renderPipStrip({
            message: sorterFeedback || 'Tap the team that spells /aw/ in this word.',
            tone: sorterTone,
            ladder: pip.ladder,
            hints: oreSorterHints(card.word),
          })}
        </div>

        <div class="hopper-row">
          ${(
            [
              ['au', 'AU', 'Middle /aw/'],
              ['aw', 'AW', 'End or before l, k'],
              ['augh', 'AUGH', 'Silent-gh team'],
            ] as const
          )
            .map(
              ([pat, label, hint]) => `
            <button type="button" class="hopper-btn pat-${pat} ${sorterForging === pat ? 'is-chosen' : ''} ${closedHopper === pat ? 'is-pip-closed' : ''}" data-hopper="${pat}" ${forging ? 'aria-disabled="true"' : ''} ${closedHopper === pat ? 'disabled' : ''}>
              <strong>${label}</strong>
              <small>${hint}</small>
            </button>
          `,
            )
            .join('')}
        </div>
      </div>
    `;
  };

  const renderStage3 = (): string => {
    const card = forgeQueue[0];
    if (!card) {
      return `
        <div class="studio-card center-stack" data-pk="stage-3-done">
          <div class="complete-emblem is-gold">${icon('starFilled', 30)}</div>
          <h2>Spelling Forge Done!</h2>
          <p>You spelled every /aw/ word! +25 bonus blocks.</p>
          <button type="button" class="big-btn gold" data-action="close">
            ${icon('sparkle', 17)}
            <span>Return to Sanctuary</span>
          </button>
        </div>
      `;
    }

    const letters = Array.from(typedLetters);

    return `
      <div class="studio-card" data-pk="stage-3">
        <div class="studio-head">
          <h2>Spell It</h2>
          <p>Listen, then type the word.</p>
        </div>

        ${deckTrack('Words', forgeDoneCount, words.length, {
          current: !forgeSolving,
          countHtml: `Mastered: <strong>${forgeDoneCount} / ${words.length}</strong> <span class="deck-track-sub">Remaining: <strong>${forgeQueue.length}</strong></span>`,
        })}

        <div class="blind-audio-box ${forgeSolving ? 'is-solved' : ''}">
          ${solveBurst()}
          <div class="forge-top-row" data-pk="forge-${forgeTurn}">
            ${card.secondChance ? `<div class="second-chance-pill">${icon('sparkle', 13)} Try it again</div>` : ''}
            <div class="blind-audio-controls">
              <button type="button" class="big-btn primary" data-action="speak-forge-word">
                ${icon('volume', 17)}
                <span>Hear Word</span>
              </button>
              <button type="button" class="pill-btn secondary" data-action="speak-forge-clue">
                ${icon('book', 15)}
                <span>Hear Sentence</span>
              </button>
            </div>
            <p class="sentence-clue">&ldquo;${card.word.sentenceClue}&rdquo;</p>
          </div>

          <div class="arena-hero forge-hero">
          <div class="cold-type-display arena-hero-prompt ${pip.ladder.level >= 2 ? 'has-skeleton' : ''}" data-role="forge-typed" aria-live="polite">
            ${
              pip.ladder.level >= 2
                ? renderSkeleton(card.word, typedLetters, '')
                : letters.length === 0
                  ? `<span class="anvil-placeholder">Spell the word you hear</span>`
                  : letters.map((ch) => `<span class="typed-letter-tile">${ch}</span>`).join('')
            }
            <span class="typed-caret" aria-hidden="true"></span>
          </div>
          </div>

          ${renderPipStrip({
            message: forgeFeedback || 'Press Enter or tap Check.',
            tone: forgeTone,
            ladder: pip.ladder,
            hints: forgeHints(card.word),
          })}

          <div class="touch-qwerty" role="group" aria-label="Touch Keyboard">
            ${QWERTY_ROWS.map(
              (row, rIdx) => `
              <div class="qwerty-row">
                ${row
                  .map(
                    (ch) =>
                      `<button type="button" class="qwerty-key" data-type-char="${ch}">${ch}</button>`,
                  )
                  .join('')}
                ${
                  rIdx === 2
                    ? `<button type="button" class="qwerty-key qwerty-action" data-action="backspace" aria-label="Backspace">${icon('delete', 17)}</button>`
                    : ''
                }
              </div>
            `,
            ).join('')}
          </div>

          <div class="row-actions center-actions">
            <button type="button" class="pill-btn secondary" data-action="clear-anvil">Clear</button>
            <button type="button" class="big-btn gold" data-action="check-forge">
              ${icon('anvil', 17)}
              <span>Check</span>
            </button>
          </div>
        </div>
      </div>
    `;
  };

  const render = () => {
    if (pip.ladder.setPrompt(currentPipPrompt())) closedHopper = null;
    const step1Done = isStage1Done();
    const step2Done = isStage2Done();
    const step3Done = isStage3Done();

    const steps: FocusStepSpec[] = [
      { id: '1', label: 'Tap Each Word', done: step1Done, unlocked: true },
      { id: '2', label: 'Sort the Words', done: step2Done, unlocked: step1Done },
      { id: '3', label: 'Spell It', done: step3Done, unlocked: step1Done && step2Done },
    ];

    kit.patch(`
      <div class="focus-studio arena-forge">
        ${renderFocusBar({
          title: 'Crystal Anvil Forge',
          steps,
          activeStepId: activeStage,
          ctx,
        })}
        ${activeStage === '1' ? renderStage1() : activeStage === '2' ? renderStage2() : renderStage3()}
      </div>
    `);
  };

  const gotoStage = (next: StageKey) => {
    // Enforce strict mastery locks
    if (next === '2' && !isStage1Done()) return;
    if (next === '3' && (!isStage1Done() || !isStage2Done())) return;
    if (next === activeStage) return;
    kit.beat.cancel();
    clearArmTimers();
    armTapStep = -1;
    sorterForging = null;
    forgeSolving = false;
    activeStage = next;
    sfx.playTap();
    if (next === '2') {
      sorterCardShownAt = performance.now();
    } else if (next === '3' && forgeQueue[0]) {
      const w = forgeQueue[0].word.word;
      kit.later(() => speakWord(w), 220);
    }
    render();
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

  // Step 1
  kit.on('click', '[data-sound-word]', (btn) => {
    const w = words.find((item) => item.word === btn.dataset.soundWord);
    if (w) speakWordAndAnimateArm(w);
  });
  kit.on('click', '[data-action="replay-sound"]', () => {
    if (activeSoundWord) speakWordAndAnimateArm(activeSoundWord);
  });

  // Step 2 — "Hear <word>" speaker pill on the ore card (voiceEngine: baked clip, else synthesis)
  kit.on('click', HEAR_WORD_SELECTOR, (btn) => {
    const card = sorterQueue[0];
    const word = btn.dataset.hearWord || '';
    if (card && activeStage === '2' && word === card.word.word) speakWord(word);
  });
  kit.on('click', '[data-hopper]', (btn) => handleSortChoice(btn.dataset.hopper as AwPattern));

  // Step 3
  kit.on('click', '[data-action="speak-forge-word"]', () => {
    const card = forgeQueue[0];
    if (card) speakWord(card.word.word, 0.84);
  });
  kit.on('click', '[data-action="speak-forge-clue"]', () => {
    const card = forgeQueue[0];
    if (!card) return;
    // Audio-only, so the full sentence (word included) is never a spelling spoiler
    const spoken = card.word.sentenceClue.replace(/_{3,}/g, card.word.word);
    voiceEngine.speak(spoken, { rate: 0.9, clipSlug: `${card.word.word}-sentence` });
  });
  kit.on('click', '[data-type-char]', (btn) => appendLetter(btn.dataset.typeChar || ''));
  kit.on('click', '[data-action="backspace"]', () => backspaceLetter());
  kit.on('click', '[data-action="clear-anvil"]', () => {
    if (kit.beat.busy) return;
    sfx.playTap();
    typedLetters = '';
    render();
  });
  kit.on('click', '[data-action="check-forge"]', () => handleForgeCheck());

  // Ask Pip (zero penalty: never costs Gems, never reveals the answer)
  kit.on('click', '[data-action="ask-pip"]', () => {
    if (kit.beat.busy || currentPipPrompt() === null) return;
    const before = pip.ladder.level;
    const lvl = pip.ladder.ask();
    sfx.playPipWhisper(lvl);
    if (lvl === 3 && before < 3) applyPipRescue();
    render();
  });

  render();

  return {
    destroy: () => {
      clearArmTimers();
      pip.destroy();
      kit.destroy();
      window.removeEventListener('keydown', onWindowKeyDown);
      voiceEngine.stop();
    },
  };
}
