import { sfx } from '../audio/sfx';
import { voiceEngine } from '../audio/voiceEngine';
import { logSpellingSlip } from '../state/storage';
import { renderFocusBar, type FocusStepSpec } from '../ui/FocusBar';
import { icon } from '../ui/icons';
import type { AwPattern, SpellingWord } from '../weeks/types';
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

/**
 * Arena 1 — Crystal Anvil Forge (1-on-1 Focus Studio)
 * Strict sequential mastery locks with 3-Dot Progress Stepper:
 * - Step 1: Arm-Tap Soundboard (tap all 10 /aw/ words -> unlocks Step 2 + 10 Blocks)
 * - Step 2: AU / AW / AUGH Ore Sorter (zero-spoiler Rewind Shield + 2-turn re-queue -> unlocks Step 3 + 10 Blocks)
 * - Step 3: Cold Keyboard Boss Forge (speaks word + clue with ZERO visible spelling hint;
 *           physical laptop keyboard A-Z / Backspace / Enter + touch QWERTY keyboard underneath;
 *           c-vs-k zero-spoiler coaching + mandatory 2-turn Second-Chance Re-Queue -> Arena 1 Star + 25 Bonus Blocks!)
 */
export function mountArena1AnvilForge(
  container: HTMLElement,
  ctx: ArenaHostContext,
): MountedArena {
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

  // Step 2 state (Adaptive Second-Chance Queue)
  let sorterQueue: QueueCard[] = words.map((w) => ({
    word: w,
    secondChance: false,
    missedThisCard: false,
  }));
  let sorterDoneCount = 0;
  let sorterCardShownAt = performance.now();
  let sorterFeedback = '';
  let sorterTone: 'neutral' | 'good' | 'gold' | 'warn' = 'neutral';
  let sorterWobble = false;

  // Step 3 state (Cold Keyboard Boss Forge + Adaptive 2-Turn Re-Queue)
  let forgeQueue: QueueCard[] = words.map((w) => ({
    word: w,
    secondChance: false,
    missedThisCard: false,
  }));
  let forgeDoneCount = 0;
  let typedLetters = '';
  let forgeFeedback = '';
  let forgeTone: 'neutral' | 'good' | 'warn' = 'neutral';
  let forgeWobble = false;

  const clearArmTimers = () => {
    armTimers.forEach((id) => window.clearTimeout(id));
    armTimers = [];
  };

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
    sfx.playTap();
    voiceEngine.speak(wordObj.word, { wordHint: wordObj.word, rate: 0.85 });

    armTapStep = 0;
    render();
    wordObj.armTaps.forEach((_, idx) => {
      if (idx === 0) return;
      const tid = window.setTimeout(() => {
        armTapStep = idx;
        render();
      }, idx * 360);
      armTimers.push(tid);
    });
    const resetTid = window.setTimeout(() => {
      armTapStep = -1;
      render();
    }, wordObj.armTaps.length * 360 + 500);
    armTimers.push(resetTid);
  };

  const handleSortChoice = (choice: AwPattern) => {
    const card = sorterQueue[0];
    if (!card) return;
    const elapsedMs = performance.now() - sorterCardShownAt;

    if (choice === card.word.pattern) {
      const goldenCrit = elapsedMs >= 800 && !card.missedThisCard;
      sorterWobble = false;
      sorterQueue.shift();

      if (card.missedThisCard) {
        requeueTwoLater(sorterQueue, card.word);
        sfx.playSparkle();
        sorterTone = 'good';
        sorterFeedback = `Nice fix on "${card.word.word}" — it returns 2 cards later for clean mastery.`;
      } else {
        sorterDoneCount++;
        if (goldenCrit) {
          sfx.playGoldenCrit();
          ctx.awardGems(15, `Golden Crit: ${card.word.word}`);
          sorterTone = 'gold';
          sorterFeedback = `Golden Crit (+15 Gems)! "${card.word.word}" uses ${choice.toUpperCase()}.`;
        } else {
          sfx.playSparkle();
          ctx.awardGems(8, `Sorted ${card.word.word}`);
          sorterTone = 'good';
          sorterFeedback = `Sorted (+8 Gems)! "${card.word.word}" belongs in ${choice.toUpperCase()}.`;
        }
      }

      sorterCardShownAt = performance.now();

      if (sorterQueue.length === 0) {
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
          ctx.toast('Ore Sorter mastered! Boss Forge unlocked.', 'gold');
        }
      }
      render();
      return;
    }

    // Wrong hopper -> zero-spoiler Rewind Shield + Coach Radar log
    sfx.playRewindShield();
    card.missedThisCard = true;
    sorterWobble = true;
    sorterTone = 'warn';
    sorterFeedback = `Rewind Shield: ${card.word.nonSpoilerHint}`;
    ctx.updateState((s) => logSpellingSlip(s, card.word.word, card.word.pattern, false));
    render();
  };

  const handleForgeCheck = () => {
    const card = forgeQueue[0];
    if (!card) return;
    const attempt = typedLetters.trim().toLowerCase();
    if (!attempt) {
      sfx.playRewindShield();
      forgeTone = 'warn';
      forgeFeedback = 'Type the mystery word on your keyboard first.';
      render();
      return;
    }

    const target = card.word.word.toLowerCase();
    if (attempt === target) {
      forgeWobble = false;
      forgeQueue.shift();
      typedLetters = '';

      if (card.missedThisCard) {
        requeueTwoLater(forgeQueue, card.word);
        sfx.playAnvilStrike();
        forgeTone = 'good';
        forgeFeedback = 'Forged cleanly! It returns 2 turns later for a hint-free star.';
      } else {
        forgeDoneCount++;
        // Bell-anvil ping as the word is forged, then the golden shimmer for clean mastery
        sfx.playAnvilStrike();
        window.setTimeout(() => sfx.playGoldenCrit(), 220);
        ctx.awardGems(15, `Boss-forged ${target}`);
        forgeTone = 'good';
        forgeFeedback = `Clean mastery forge (+15 Gems)!`;
      }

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
        const nextWord = forgeQueue[0].word.word;
        const tid = window.setTimeout(
          () => voiceEngine.speak(nextWord, { wordHint: nextWord, rate: 0.85 }),
          320,
        );
        armTimers.push(tid);
      }
      render();
      return;
    }

    // Wrong spelling -> zero-spoiler coaching + c-vs-k detection + Coach Radar + mandatory 2-turn re-queue
    sfx.playRewindShield();
    card.missedThisCard = true;
    forgeWobble = true;
    forgeTone = 'warn';

    const cVsKSlip =
      Boolean(card.word.cStarterSpotlight) && attempt.startsWith('k') && target.startsWith('c');
    const usedWrongAwTeam =
      (attempt.includes('au') || attempt.includes('aw') || attempt.includes('augh')) &&
      !attempt.includes(card.word.pattern);

    ctx.updateState((s) => logSpellingSlip(s, card.word.word, card.word.pattern, cVsKSlip));

    if (cVsKSlip) {
      forgeFeedback =
        'Rewind Shield: Check the opening /k/ sound — before a, o, u, or r, use C instead of K!';
    } else if (usedWrongAwTeam) {
      forgeFeedback = `Good ear for /aw/! Try a different /aw/ team. ${card.word.nonSpoilerHint}`;
    } else {
      forgeFeedback = `Rewind Shield: Listen again and tap out each sound. ${card.word.nonSpoilerHint}`;
    }
    render();
  };

  const appendLetter = (ch: string) => {
    if (activeStage !== '3' || !forgeQueue[0]) return;
    if (!/^[a-z]$/i.test(ch) || typedLetters.length >= 14) return;
    sfx.playTap();
    typedLetters += ch.toLowerCase();
    forgeWobble = false;
    render();
  };

  const backspaceLetter = () => {
    if (activeStage !== '3' || !forgeQueue[0] || typedLetters.length === 0) return;
    sfx.playTap();
    typedLetters = typedLetters.slice(0, -1);
    forgeWobble = false;
    render();
  };

  // Physical laptop keyboard support for Stage 3 Cold Keyboard Boss Forge!
  const onWindowKeyDown = (e: KeyboardEvent) => {
    if (activeStage !== '3' || !forgeQueue[0]) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const active = document.activeElement;
    if (active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA')) return;

    if (/^[a-z]$/i.test(e.key)) {
      e.preventDefault();
      appendLetter(e.key);
    } else if (e.key === 'Backspace') {
      e.preventDefault();
      backspaceLetter();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      handleForgeCheck();
    } else if (e.key === 'Escape') {
      if (typedLetters.length > 0) {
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
      <div class="studio-card">
        <div class="studio-head">
          <h2>Arm-Tap Soundboard</h2>
          <p>Tap all 10 words to arm-tap each /aw/ sound and unlock the Ore Sorter.</p>
        </div>

        <div class="arm-tap-visualizer">
          <div class="arm-word-big">
            <span>${sel.word}</span>
            <span class="pattern-pill pat-${sel.pattern}">${sel.pattern.toUpperCase()}</span>
            ${sel.cStarterSpotlight ? `<span class="c-spotlight-badge">C-Starter Rule</span>` : ''}
          </div>
          <div class="arm-dots-row">
            ${sel.armTaps
              .map(
                (seg, idx) => `
              <div class="arm-dot ${armTapStep === idx ? 'active' : ''}">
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
          <span class="tabular-num">Explored <strong>${tappedWords.size} / ${words.length}</strong></span>
          <button type="button" class="big-btn ${canAdvance ? 'gold' : 'secondary'}" data-goto-stage="2" ${canAdvance ? '' : 'disabled'}>
            ${canAdvance ? icon('chevronRight', 17) : icon('lock', 15)}
            <span>${canAdvance ? 'Continue to Ore Sorter' : 'Tap all 10 words to unlock'}</span>
          </button>
        </div>
      </div>
    `;
  };

  const renderStage2 = (): string => {
    const card = sorterQueue[0];
    if (!card) {
      return `
        <div class="studio-card center-stack">
          <div class="complete-emblem">${icon('check', 28)}</div>
          <h2>All 10 Crystal Ores Sorted</h2>
          <p>Zero guesses — pure /aw/ pattern mastery. Ready for the Cold Keyboard Boss Forge?</p>
          <button type="button" class="big-btn gold" data-goto-stage="3">
            ${icon('anvil', 17)}
            <span>Enter Boss Forge</span>
            ${icon('chevronRight', 16)}
          </button>
        </div>
      `;
    }
    return `
      <div class="studio-card">
        <div class="studio-head">
          <h2>3-Crystal Ore Sorter</h2>
          <p>Take a calm beat (&gt;0.8s) before tapping the matching /aw/ hopper for a Golden Crit.</p>
        </div>

        <div class="progress-strip">
          <span class="tabular-num">Mastered: <strong>${sorterDoneCount} / ${words.length}</strong></span>
          <span class="tabular-num">In queue: <strong>${sorterQueue.length}</strong></span>
        </div>

        <div class="ore-stage-box ${sorterWobble ? 'wobble' : ''}">
          ${card.secondChance ? `<div class="second-chance-pill">${icon('sparkle', 13)} Second-Chance Mastery Try</div>` : ''}
          <div class="ore-crystal-block">
            <span class="ore-word">${card.word.word}</span>
            <button type="button" class="pill-btn secondary" data-action="speak-sorter">
              ${icon('volume', 15)}
              <span>Hear</span>
            </button>
          </div>
          <div class="feedback-banner tone-${sorterTone}">${sorterFeedback || 'Pick the /aw/ crystal team for this word.'}</div>
        </div>

        <div class="hopper-row">
          <button type="button" class="hopper-btn pat-au" data-hopper="au">
            <strong>AU</strong>
            <small>Middle /aw/</small>
          </button>
          <button type="button" class="hopper-btn pat-aw" data-hopper="aw">
            <strong>AW</strong>
            <small>End or before l, k</small>
          </button>
          <button type="button" class="hopper-btn pat-augh" data-hopper="augh">
            <strong>AUGH</strong>
            <small>Silent-gh team</small>
          </button>
        </div>
      </div>
    `;
  };

  const renderStage3 = (): string => {
    const card = forgeQueue[0];
    if (!card) {
      return `
        <div class="studio-card center-stack">
          <div class="complete-emblem is-gold">${icon('starFilled', 30)}</div>
          <h2>Crystal Anvil Mastered</h2>
          <p>Every /aw/ word blind-forged cleanly from memory. +25 Bonus Build Blocks added to your Terrace!</p>
          <button type="button" class="big-btn gold" data-action="close">
            ${icon('sparkle', 17)}
            <span>Return to Sanctuary</span>
          </button>
        </div>
      `;
    }

    const letters = Array.from(typedLetters);

    return `
      <div class="studio-card">
        <div class="studio-head">
          <h2>Cold Keyboard Boss Forge</h2>
          <p>Listen with zero spelling hints, then type the word on your keyboard and press Enter.</p>
        </div>

        <div class="progress-strip">
          <span class="tabular-num">Mastered: <strong>${forgeDoneCount} / ${words.length}</strong></span>
          <span class="tabular-num">Remaining: <strong>${forgeQueue.length}</strong></span>
        </div>

        <div class="blind-audio-box ${forgeWobble ? 'wobble' : ''}">
          ${card.secondChance ? `<div class="second-chance-pill">${icon('sparkle', 13)} Second-Chance Mastery Try</div>` : ''}
          <div class="blind-audio-controls">
            <button type="button" class="big-btn primary" data-action="speak-forge-word">
              ${icon('volume', 17)}
              <span>Hear Word</span>
            </button>
            <button type="button" class="pill-btn secondary" data-action="speak-forge-clue">
              ${icon('book', 15)}
              <span>Read Sentence</span>
            </button>
          </div>
          <p class="sentence-clue">&ldquo;${card.word.sentenceClue}&rdquo;</p>

          <div class="cold-type-display" data-role="forge-typed" aria-live="polite">
            ${
              letters.length === 0
                ? `<span class="anvil-placeholder">Type on your keyboard or tap letters below</span>`
                : letters.map((ch) => `<span class="typed-letter-tile">${ch}</span>`).join('')
            }
            <span class="typed-caret" aria-hidden="true"></span>
          </div>

          <div class="feedback-banner tone-${forgeTone}">${forgeFeedback || 'Press Enter or tap Forge Word when ready.'}</div>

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
              <span>Forge Word</span>
            </button>
          </div>
        </div>
      </div>
    `;
  };

  const render = () => {
    const step1Done = isStage1Done();
    const step2Done = isStage2Done();
    const step3Done = isStage3Done();

    const steps: FocusStepSpec[] = [
      { id: '1', label: 'Arm-Tap Soundboard', done: step1Done, unlocked: true },
      { id: '2', label: '3-Crystal Ore Sorter', done: step2Done, unlocked: step1Done },
      { id: '3', label: 'Cold Keyboard Boss Forge', done: step3Done, unlocked: step1Done && step2Done },
    ];

    container.innerHTML = `
      <div class="focus-studio">
        ${renderFocusBar({
          title: 'Crystal Anvil Forge',
          steps,
          activeStepId: activeStage,
          ctx,
        })}
        ${activeStage === '1' ? renderStage1() : activeStage === '2' ? renderStage2() : renderStage3()}
      </div>
    `;

    wireEvents();
  };

  const gotoStage = (next: StageKey) => {
    // Enforce strict mastery locks
    if (next === '2' && !isStage1Done()) return;
    if (next === '3' && (!isStage1Done() || !isStage2Done())) return;
    activeStage = next;
    sfx.playTap();
    if (next === '2') {
      sorterCardShownAt = performance.now();
    } else if (next === '3' && forgeQueue[0]) {
      const w = forgeQueue[0].word.word;
      const tid = window.setTimeout(
        () => voiceEngine.speak(w, { wordHint: w, rate: 0.85 }),
        220,
      );
      armTimers.push(tid);
    }
    render();
  };

  const wireEvents = () => {
    container.querySelector('[data-action="close"]')?.addEventListener('click', () => {
      sfx.playTap();
      ctx.closeArena();
    });

    container.querySelector('[data-action="focus-toggle-sfx"]')?.addEventListener('click', () => {
      ctx.toggleSfx();
      render();
    });

    container.querySelectorAll<HTMLButtonElement>('[data-focus-step]').forEach((btn) => {
      btn.addEventListener('click', () => {
        gotoStage(btn.dataset.focusStep as StageKey);
      });
    });

    container.querySelectorAll<HTMLButtonElement>('[data-goto-stage]').forEach((btn) => {
      btn.addEventListener('click', () => {
        gotoStage(btn.dataset.gotoStage as StageKey);
      });
    });

    // Step 1 events
    container.querySelectorAll<HTMLButtonElement>('[data-sound-word]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const w = words.find((item) => item.word === btn.dataset.soundWord);
        if (w) speakWordAndAnimateArm(w);
      });
    });

    container.querySelector('[data-action="replay-sound"]')?.addEventListener('click', () => {
      if (activeSoundWord) speakWordAndAnimateArm(activeSoundWord);
    });

    // Step 2 events
    container.querySelector('[data-action="speak-sorter"]')?.addEventListener('click', () => {
      const card = sorterQueue[0];
      if (card) voiceEngine.speak(card.word.word, { wordHint: card.word.word, rate: 0.85 });
    });

    container.querySelectorAll<HTMLButtonElement>('[data-hopper]').forEach((btn) => {
      btn.addEventListener('click', () => {
        handleSortChoice(btn.dataset.hopper as AwPattern);
      });
    });

    // Step 3 events
    container.querySelector('[data-action="speak-forge-word"]')?.addEventListener('click', () => {
      const card = forgeQueue[0];
      if (card) voiceEngine.speak(card.word.word, { wordHint: card.word.word, rate: 0.84 });
    });

    container.querySelector('[data-action="speak-forge-clue"]')?.addEventListener('click', () => {
      const card = forgeQueue[0];
      if (card) {
        const spoken = card.word.sentenceClue.replace('_____', 'blank');
        voiceEngine.speak(spoken, { rate: 0.9 });
      }
    });

    container.querySelectorAll<HTMLButtonElement>('[data-type-char]').forEach((btn) => {
      btn.addEventListener('click', () => {
        appendLetter(btn.dataset.typeChar || '');
      });
    });

    container.querySelector('[data-action="backspace"]')?.addEventListener('click', () => {
      backspaceLetter();
    });

    container.querySelector('[data-action="clear-anvil"]')?.addEventListener('click', () => {
      sfx.playTap();
      typedLetters = '';
      render();
    });

    container.querySelector('[data-action="check-forge"]')?.addEventListener('click', () => {
      handleForgeCheck();
    });
  };

  render();

  return {
    destroy: () => {
      clearArmTimers();
      window.removeEventListener('keydown', onWindowKeyDown);
      voiceEngine.stop();
    },
  };
}
