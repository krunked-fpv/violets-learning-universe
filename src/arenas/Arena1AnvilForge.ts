import { sfx } from '../audio/sfx';
import { voiceEngine } from '../audio/voiceEngine';
import { logSpellingSlip } from '../state/storage';
import type { AwPattern, SpellingWord } from '../weeks/types';
import type { ArenaHostContext, MountedArena } from './types';

type StageKey = 'A' | 'B' | 'C';

interface QueueCard {
  word: SpellingWord;
  secondChance: boolean;
  missedThisCard: boolean;
}

/**
 * Arena 1 — Crystal Anvil Forge (/aw/ Spelling: au, aw, augh + c-vs-k)
 * - Stage A: Arm-Tap Soundboard (Shoulder -> Elbow -> Wrist + C-starter spotlight on cause, crawl, caught)
 * - Stage B: 3-Crystal Ore Sorter (AU / AW / AUGH) with Anti-Rush Golden Crit (>0.8s), Rewind Shield non-spoiler hints,
 *            and Adaptive Second-Chance Re-Queue (missed words return 2 cards later for clean mastery!)
 * - Stage C: Pure Blind Audio Recall Minecart Spell-Forge (hear spoken word + sentence clue with _____,
 *            ZERO visible spelling hint, consistent tile bank with c & k + all 3 /aw/ teams,
 *            zero-spoiler c-vs-k / /aw/ coaching + Adaptive Second-Chance Re-Queue + Coach Radar logging!)
 */
export function mountArena1AnvilForge(
  container: HTMLElement,
  ctx: ArenaHostContext,
): MountedArena {
  const words = ctx.cartridge.spellingWords;
  let activeStage: StageKey = 'A';

  // Stage A state
  const tappedWords = new Set<string>(ctx.getState().dailyBoards.arena1.soundboardTapped);
  let activeSoundWord: SpellingWord | null = words[0] ?? null;
  let armTapStep = -1;
  let armTimers: number[] = [];

  // Stage B state (Adaptive Second-Chance Queue)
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

  // Stage C state (Pure Blind Audio Recall + Adaptive Second-Chance Queue)
  let forgeQueue: QueueCard[] = words.map((w) => ({
    word: w,
    secondChance: false,
    missedThisCard: false,
  }));
  let forgeDoneCount = 0;
  let forgedTiles: string[] = [];
  let forgeFeedback = '';
  let forgeTone: 'neutral' | 'good' | 'warn' = 'neutral';
  let forgeWobble = false;

  const clearArmTimers = () => {
    armTimers.forEach((id) => window.clearTimeout(id));
    armTimers = [];
  };

  const requeueTwoLater = (queue: QueueCard[], word: SpellingWord): void => {
    // Re-queue 2 cards later (index 2 in remaining queue, or end if fewer remain)
    const insertIdx = Math.min(2, queue.length);
    // Avoid duplicating if already scheduled as secondChance right ahead
    if (!queue.some((q) => q.word.word === word.word && q.secondChance)) {
      queue.splice(insertIdx, 0, {
        word,
        secondChance: true,
        missedThisCard: false,
      });
    }
  };

  /**
   * Consistent, non-spoiling tile bank for Stage C Pure Blind Audio Recall.
   * Always includes all three /aw/ crystal teams (au, aw, augh) + both c and k
   * plus the needed single letters and decoys sorted alphabetically so tiles never give away the pattern!
   */
  const buildBlindTileBank = (target: SpellingWord): string[] => {
    const core = new Set<string>(['au', 'aw', 'augh', 'c', 'k', 's', 't', 'e', 'l', 'n', 'r', 'p', 'h', 'f', 'u']);
    for (const tile of target.tiles) {
      core.add(tile);
    }
    const teams = ['au', 'aw', 'augh'];
    const singles = Array.from(core)
      .filter((t) => !teams.includes(t))
      .sort();
    return [...teams, ...singles];
  };

  const speakWordAndAnimateArm = (wordObj: SpellingWord) => {
    clearArmTimers();
    activeSoundWord = wordObj;
    const wasAllTapped = words.every((w) => tappedWords.has(w.word));
    tappedWords.add(wordObj.word);
    ctx.updateState((s) => ({
      ...s,
      dailyBoards: {
        ...s.dailyBoards,
        arena1: { ...s.dailyBoards.arena1, soundboardTapped: Array.from(tappedWords) },
      },
    }));
    const isNowAllTapped = words.every((w) => tappedWords.has(w.word));
    if (!wasAllTapped && isNowAllTapped) {
      const starRes = ctx.completeArena(1);
      if (starRes.newlyAwarded) {
        ctx.toast('⭐ Arena 1 Star Earned! Crystal Anvil Mastered!', 'gold');
      } else if (starRes.eligible) {
        ctx.toast('✨ All 3 Crystal Anvil stages mastered again!', 'gold');
      } else {
        ctx.toast('✨ All 10 Arm-Tap words explored! Ready for Stage B & C!', 'gold');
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
        // Missed earlier on this card -> must return 2 cards later for clean mastery!
        requeueTwoLater(sorterQueue, card.word);
        sfx.playSparkle();
        sorterTone = 'good';
        sorterFeedback = `Nice fix on "${card.word.word}"! It will sparkle back 2 cards later for a clean Golden mastery try!`;
      } else {
        sorterDoneCount++;
        if (goldenCrit) {
          sfx.playGoldenCrit();
          ctx.awardGems(15, `Golden Crit: ${card.word.word}`);
          sorterTone = 'gold';
          sorterFeedback = `⚡ GOLDEN CRIT (+15 Gems)! Steady beat on "${card.word.word}" (${choice.toUpperCase()})!`;
        } else {
          sfx.playSparkle();
          ctx.awardGems(8, `Sorted ${card.word.word}`);
          sorterTone = 'good';
          sorterFeedback = `Great sort (+8 Gems)! "${card.word.word}" belongs in ${choice.toUpperCase()}!`;
        }
      }

      sorterCardShownAt = performance.now();

      if (sorterQueue.length === 0) {
        ctx.updateState((s) => ({
          ...s,
          dailyBoards: {
            ...s.dailyBoards,
            arena1: { ...s.dailyBoards.arena1, sorterDone: true },
          },
        }));
        const starRes = ctx.completeArena(1);
        if (starRes.newlyAwarded) {
          ctx.toast('⭐ Arena 1 Star Earned! Crystal Anvil Mastered!', 'gold');
        } else if (starRes.eligible) {
          ctx.toast('✨ Stage B Complete! All Arena 1 stages mastered!', 'gold');
        } else if (ctx.getState().dailyBoards.arena1.forgeDone) {
          ctx.toast(
            `Stage B Complete! Finish ${starRes.missingStages.join(' & ')} to unlock your ⭐ Arena 1 Star!`,
            'gold',
          );
        } else {
          ctx.toast('Stage B Complete! Ready for Blind Audio Spell-Forge!', 'gold');
        }
      }
      render();
      return;
    }

    // Wrong hopper -> Rewind Shield wobble + non-spoiler hint + Coach Radar log!
    sfx.playRewindWobble();
    card.missedThisCard = true;
    sorterWobble = true;
    sorterTone = 'warn';
    sorterFeedback = `🛡️ Rewind Shield! ${card.word.nonSpoilerHint}`;
    ctx.updateState((s) => logSpellingSlip(s, card.word.word, card.word.pattern, false));
    render();
  };

  const handleForgeCheck = () => {
    const card = forgeQueue[0];
    if (!card) return;
    const attempt = forgedTiles.join('').toLowerCase();
    if (!attempt) {
      sfx.playRewindWobble();
      forgeTone = 'warn';
      forgeFeedback = 'Tap crystal phoneme tiles onto the anvil first!';
      render();
      return;
    }

    const target = card.word.word.toLowerCase();
    if (attempt === target) {
      forgeWobble = false;
      forgeQueue.shift();
      forgedTiles = [];

      if (card.missedThisCard) {
        requeueTwoLater(forgeQueue, card.word);
        sfx.playAnvilForge();
        forgeTone = 'good';
        forgeFeedback = `⚒️ Forged cleanly! We'll revisit this word 2 cards later for a hint-free mastery star!`;
      } else {
        forgeDoneCount++;
        sfx.playGoldenCrit();
        ctx.awardGems(15, `Blind-forged ${target}`);
        forgeTone = 'good';
        forgeFeedback = `⚒️ PURE MASTERY FORGE (+15 Gems)!`;
      }

      if (forgeQueue.length === 0) {
        ctx.updateState((s) => ({
          ...s,
          dailyBoards: {
            ...s.dailyBoards,
            arena1: { ...s.dailyBoards.arena1, forgeDone: true },
          },
        }));
        const starRes = ctx.completeArena(1);
        if (starRes.newlyAwarded) {
          ctx.toast('⭐ Arena 1 Star Earned! Crystal Anvil Mastered!', 'gold');
        } else if (starRes.eligible) {
          ctx.toast('⚒️ Crystal Anvil Mastered again! Weekly ⭐ already glowing!', 'gold');
        } else {
          ctx.toast(
            `⚒️ Spell-Forge Complete! Finish ${starRes.missingStages.join(' & ')} to unlock your ⭐ Arena 1 Star!`,
            'gold',
          );
        }
      } else {
        const nextWord = forgeQueue[0].word.word;
        const tid = window.setTimeout(
          () => voiceEngine.speak(nextWord, { wordHint: nextWord, rate: 0.85 }),
          350,
        );
        armTimers.push(tid);
      }
      render();
      return;
    }

    // Wrong spelling -> zero-spoiler coaching + detect c-vs-k slip + Coach Radar + Re-Queue flag!
    sfx.playRewindWobble();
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
        '🛡️ Rewind Shield! Check that opening /k/ sound: before a, o, u, or r, try the C-cat letter instead of K!';
    } else if (usedWrongAwTeam) {
      forgeFeedback = `🛡️ Good ear for the /aw/ sound! Try a different /aw/ crystal team. ${card.word.nonSpoilerHint}`;
    } else {
      forgeFeedback = `🛡️ Rewind Shield! Tap 🔊 Hear Word again and tap out each sound slowly. ${card.word.nonSpoilerHint}`;
    }
    render();
  };

  const renderStageA = (): string => {
    const sel = activeSoundWord ?? words[0];
    const joints = ['Shoulder', 'Elbow', 'Wrist'];
    return `
      <div class="stage-card">
        <div class="stage-intro">
          <h3>Stage A: Arm-Tap Soundboard</h3>
          <p>Tap any crystal word to hear it aloud and arm-tap Shoulder → Elbow → Wrist! Watch for the <strong>C-Starter Spotlight</strong> badge on <em>cause, crawl, caught</em>.</p>
        </div>

        <div class="arm-tap-visualizer">
          <div class="arm-word-big">
            <span>${sel.word}</span>
            <span class="pattern-pill pat-${sel.pattern}">${sel.pattern.toUpperCase()} team</span>
            ${
              sel.cStarterSpotlight
                ? `<span class="c-spotlight-badge">🐱 C-Starter Rule! (C before a/r)</span>`
                : ''
            }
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
              .join('<span class="arm-arrow">→</span>')}
          </div>
          <button type="button" class="pill-btn primary" data-action="replay-sound">🔊 Hear "${sel.word}" Again</button>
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
          <span>Explored ${tappedWords.size} / ${words.length} crystal words</span>
          <button type="button" class="big-btn primary" data-goto-stage="B">Next: Stage B Ore Sorter →</button>
        </div>
      </div>
    `;
  };

  const renderStageB = (): string => {
    const card = sorterQueue[0];
    if (!card) {
      return `
        <div class="stage-card center-stack">
          <h3>✨ All 10 Crystal Ores Sorted Cleanly!</h3>
          <p>Zero guesses — pure /aw/ team mastery! Ready for the Blind Audio Spell-Forge?</p>
          <button type="button" class="big-btn gold" data-goto-stage="C">⚒️ Enter Stage C: Blind Audio Spell-Forge →</button>
        </div>
      `;
    }
    return `
      <div class="stage-card">
        <div class="stage-intro">
          <h3>Stage B: 3-Crystal Ore Sorter</h3>
          <p>Take a calm steady beat (&gt;0.8s) before tapping the right crystal hopper to score a <strong>⚡ Golden Crit (+15 Gems)</strong>!</p>
        </div>

        <div class="progress-strip">
          <span>Mastered cleanly: <strong>${sorterDoneCount} / ${words.length}</strong></span>
          <span>Cards in minecart: <strong>${sorterQueue.length}</strong></span>
        </div>

        <div class="ore-stage-box ${sorterWobble ? 'wobble' : ''}">
          ${card.secondChance ? `<div class="second-chance-pill">✨ Second-Chance Sparkle — Clean Mastery Try!</div>` : ''}
          <div class="ore-crystal-block">
            <span class="ore-word">${card.word.word}</span>
            <button type="button" class="pill-btn secondary" data-action="speak-sorter">🔊 Hear Word</button>
          </div>
          <div class="feedback-banner tone-${sorterTone}">${sorterFeedback || 'Pick the crystal hopper that matches its /aw/ spelling team!'}</div>
        </div>

        <div class="hopper-row">
          <button type="button" class="hopper-btn pat-au" data-hopper="au">
            <strong>AU</strong>
            <small>Middle /aw/ crystal</small>
          </button>
          <button type="button" class="hopper-btn pat-aw" data-hopper="aw">
            <strong>AW</strong>
            <small>End or /l/, /k/ crystal</small>
          </button>
          <button type="button" class="hopper-btn pat-augh" data-hopper="augh">
            <strong>AUGH</strong>
            <small>4-letter silent-gh team</small>
          </button>
        </div>
      </div>
    `;
  };

  const renderStageC = (): string => {
    const card = forgeQueue[0];
    if (!card) {
      const db = ctx.getState().dailyBoards.arena1;
      const stageADone = words.every((w) => db.soundboardTapped.includes(w.word));
      const allDone = stageADone && db.sorterDone && db.forgeDone;
      if (allDone) {
        return `
          <div class="stage-card center-stack">
            <h3>⭐ Crystal Anvil Mastered!</h3>
            <p>Violet explored every word, sorted every ore, and blind-forged every /aw/ word cleanly!</p>
            <button type="button" class="big-btn gold" data-action="close">🎉 Celebrate on Island →</button>
          </div>
        `;
      }
      const nextStage: StageKey = !stageADone ? 'A' : 'B';
      const nextLabel = !stageADone
        ? '🔊 Finish Stage A: Arm-Tap Soundboard →'
        : '💎 Finish Stage B: 3-Crystal Ore Sorter →';
      return `
        <div class="stage-card center-stack">
          <h3>⚒️ Blind Audio Spell-Forge Complete!</h3>
          <p>Awesome blind spelling! Finish the remaining stage(s) to unlock your ⭐ Arena 1 Star!</p>
          <button type="button" class="big-btn gold" data-goto-stage="${nextStage}">${nextLabel}</button>
        </div>
      `;
    }

    const tileBank = buildBlindTileBank(card.word);
    return `
      <div class="stage-card">
        <div class="stage-intro">
          <h3>Stage C: Blind Audio Minecart Spell-Forge</h3>
          <p><strong>Pure Blind Audio Recall:</strong> Listen to the word and sentence clue (zero spelling hints!), then forge the word on the crystal anvil!</p>
        </div>

        <div class="progress-strip">
          <span>Mastered cleanly: <strong>${forgeDoneCount} / ${words.length}</strong></span>
          <span>Remaining in queue: <strong>${forgeQueue.length}</strong></span>
        </div>

        <div class="blind-audio-box ${forgeWobble ? 'wobble' : ''}">
          ${card.secondChance ? `<div class="second-chance-pill">✨ Second-Chance Sparkle — Answer Cleanly to Master!</div>` : ''}
          <div class="blind-audio-controls">
            <button type="button" class="big-btn primary" data-action="speak-forge-word">🔊 Hear Mystery Word</button>
            <button type="button" class="pill-btn secondary" data-action="speak-forge-clue">📖 Read Sentence Clue</button>
          </div>
          <p class="sentence-clue">“${card.word.sentenceClue}”</p>

          <div class="anvil-slots" aria-label="Forged spelling">
            ${
              forgedTiles.length === 0
                ? `<span class="anvil-placeholder">Tap crystal phoneme tiles below onto the anvil…</span>`
                : forgedTiles
                    .map(
                      (t, i) =>
                        `<button type="button" class="forged-tile" data-remove-tile="${i}" title="Tap to remove">${t}</button>`,
                    )
                    .join('')
            }
          </div>

          <div class="feedback-banner tone-${forgeTone}">${forgeFeedback || 'Tap tiles in order, then press Forge Word!'}</div>

          <div class="forge-tile-bank">
            ${tileBank
              .map(
                (t) =>
                  `<button type="button" class="tile-btn ${['au', 'aw', 'augh'].includes(t) ? 'tile-team' : ''}" data-add-tile="${t}">${t}</button>`,
              )
              .join('')}
          </div>

          <div class="row-actions">
            <button type="button" class="pill-btn secondary" data-action="clear-anvil">Clear Anvil</button>
            <button type="button" class="big-btn gold" data-action="check-forge">⚒️ Forge Word ✓</button>
          </div>
        </div>
      </div>
    `;
  };

  const render = () => {
    const db = ctx.getState().dailyBoards.arena1;
    container.innerHTML = `
      <div class="arena-shell">
        <div class="arena-header">
          <div>
            <div class="arena-kicker">ARENA 1 • CRYSTAL ANVIL FORGE</div>
            <h2>⚒️ /aw/ Spelling Foundry (au • aw • augh)</h2>
          </div>
          <button type="button" class="pill-btn secondary" data-action="close">Return to Island</button>
        </div>

        <div class="stage-tabs">
          <button type="button" class="stage-tab ${activeStage === 'A' ? 'active' : ''}" data-goto-stage="A">
            A. Arm-Tap Soundboard ${tappedWords.size >= words.length ? '✓' : ''}
          </button>
          <button type="button" class="stage-tab ${activeStage === 'B' ? 'active' : ''}" data-goto-stage="B">
            B. 3-Crystal Ore Sorter ${db.sorterDone ? '✓' : ''}
          </button>
          <button type="button" class="stage-tab ${activeStage === 'C' ? 'active' : ''}" data-goto-stage="C">
            C. Blind Audio Spell-Forge ${db.forgeDone ? '✓' : ''}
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
        const next = btn.dataset.gotoStage as StageKey;
        activeStage = next;
        sfx.playTap();
        if (next === 'B') {
          sorterCardShownAt = performance.now();
        } else if (next === 'C' && forgeQueue[0]) {
          const w = forgeQueue[0].word.word;
          const tid = window.setTimeout(
            () => voiceEngine.speak(w, { wordHint: w, rate: 0.85 }),
            220,
          );
          armTimers.push(tid);
        }
        render();
      });
    });

    // Stage A events
    container.querySelectorAll<HTMLButtonElement>('[data-sound-word]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const w = words.find((item) => item.word === btn.dataset.soundWord);
        if (w) speakWordAndAnimateArm(w);
      });
    });

    container.querySelector('[data-action="replay-sound"]')?.addEventListener('click', () => {
      if (activeSoundWord) speakWordAndAnimateArm(activeSoundWord);
    });

    // Stage B events
    container.querySelector('[data-action="speak-sorter"]')?.addEventListener('click', () => {
      const card = sorterQueue[0];
      if (card) voiceEngine.speak(card.word.word, { wordHint: card.word.word, rate: 0.85 });
    });

    container.querySelectorAll<HTMLButtonElement>('[data-hopper]').forEach((btn) => {
      btn.addEventListener('click', () => {
        handleSortChoice(btn.dataset.hopper as AwPattern);
      });
    });

    // Stage C events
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

    container.querySelectorAll<HTMLButtonElement>('[data-add-tile]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const tile = btn.dataset.addTile;
        if (!tile || forgedTiles.length >= 9) return;
        sfx.playTap();
        forgedTiles.push(tile);
        forgeWobble = false;
        render();
      });
    });

    container.querySelectorAll<HTMLButtonElement>('[data-remove-tile]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.removeTile);
        sfx.playTap();
        forgedTiles.splice(idx, 1);
        render();
      });
    });

    container.querySelector('[data-action="clear-anvil"]')?.addEventListener('click', () => {
      sfx.playTap();
      forgedTiles = [];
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
      voiceEngine.stop();
    },
  };
}
