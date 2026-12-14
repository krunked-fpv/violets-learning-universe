import { beforeEach, describe, expect, it } from 'vitest';
import {
  applyFullWeeklyReset,
  applyResetDaily,
  createDefaultState,
  getArenaStageStatus,
  loadUniverseState,
  logClockSlip,
  logCoinSlip,
  logExpandedFormSlip,
  logMathFactSlip,
  logSpellingSlip,
  migrateStateToActiveWeek,
  sanitizeState,
  tryAwardArenaStar,
} from '../src/state/storage';
import { STORAGE_KEY } from '../src/state/cookieVault';
import { CARTRIDGE_2026_12_14 } from '../src/weeks/2026-12-14';

describe('Reset Daily Retention, Full Weekly Reset & Coach Radar', () => {
  it('Reset Daily clears daily boards while preserving permanent Gems, Pets, Decor, Stars, Mosaic & Mon-Thu Sign-Offs', () => {
    const customMosaic = '1'.repeat(256);
    let state = {
      ...createDefaultState(),
      gems: 340,
      streak: 2,
      readyCheckDone: true,
      affirmationClaimed: true,
      completedArenas: [1, 2, 4],
      unlockedPets: ['pip', 'mochi', 'waddles'],
      unlockedDecor: ['lanterns', 'wishing_fountain'],
      signOffs: { Mon: true, Tue: true, Wed: false, Thu: false },
      mosaicPixels: customMosaic,
      dailyBoards: {
        arena1: { soundboardTapped: ['pause', 'cause'], sorterDone: true, forgeDone: true },
        arena2: { clockDone: true, coinsDone: true },
        arena3: { flashcardsDone: true, expandedDone: false, numberLineDone: false },
        arena4: { grammarDone: true, insectDone: true, movementDone: true },
        arena5: { readingDone: false, writingDone: false, easelDone: false },
      },
    };
    state = logSpellingSlip(state, 'cause', 'au', true);

    const afterDaily = applyResetDaily(state);

    // Cleared daily boards & ready-check
    expect(afterDaily.readyCheckDone).toBe(false);
    expect(afterDaily.affirmationClaimed).toBe(false);
    expect(afterDaily.dailyBoards.arena1.soundboardTapped).toEqual([]);
    expect(afterDaily.dailyBoards.arena1.sorterDone).toBe(false);
    expect(afterDaily.dailyBoards.arena1.forgeDone).toBe(false);
    expect(afterDaily.dailyBoards.arena2.clockDone).toBe(false);
    expect(afterDaily.dailyBoards.arena4.movementDone).toBe(false);
    expect(afterDaily.streak).toBe(3);

    // Preserved permanent progression & sign-offs
    expect(afterDaily.gems).toBe(340);
    expect(afterDaily.unlockedPets).toEqual(['pip', 'mochi', 'waddles']);
    expect(afterDaily.unlockedDecor).toEqual(['lanterns', 'wishing_fountain']);
    expect(afterDaily.completedArenas).toEqual([1, 2, 4]);
    expect(afterDaily.mosaicPixels).toBe(customMosaic);
    expect(afterDaily.signOffs).toEqual({ Mon: true, Tue: true, Wed: false, Thu: false });
    expect(afterDaily.coachRadar.spellingSlips).toHaveLength(1);
  });

  it('Full Weekly Reset clears weekly stars, sign-offs, and Coach Radar while keeping Sanctuary Gems/Pets/Decor/Mosaic', () => {
    let state = {
      ...createDefaultState(),
      gems: 510,
      completedArenas: [1, 2, 3, 4, 5],
      unlockedPets: ['pip', 'sparkle'],
      unlockedDecor: ['snowman_trio'],
      signOffs: { Mon: true, Tue: true, Wed: true, Thu: true },
    };
    state = logMathFactSlip(state, '8 + 6', 14);
    state = logCoinSlip(state, 'order');
    state = logClockSlip(state, '7:40', 'set');
    state = logExpandedFormSlip(state);

    expect(state.coachRadar.mathFactSlips[0]).toMatchObject({ prompt: '8 + 6', count: 1 });
    expect(state.coachRadar.coinOrderSlips).toBe(1);
    expect(state.coachRadar.clockErrors[0]).toMatchObject({ target: '7:40', type: 'set' });
    expect(state.coachRadar.expandedFormSlips).toBe(1);

    const reset = applyFullWeeklyReset(state);
    expect(reset.completedArenas).toEqual([]);
    expect(reset.signOffs).toEqual({ Mon: false, Tue: false, Wed: false, Thu: false });
    expect(reset.coachRadar.mathFactSlips).toEqual([]);
    expect(reset.coachRadar.coinOrderSlips).toBe(0);
    // Permanent sanctuary preserved!
    expect(reset.gems).toBe(510);
    expect(reset.unlockedPets).toEqual(['pip', 'sparkle']);
    expect(reset.unlockedDecor).toEqual(['snowman_trio']);
  });

  it('migrates saves from older weeks and updates weekId on Full Weekly Reset', () => {
    const oldSave = {
      ...createDefaultState('2026-12-07'),
      gems: 320,
      streak: 6,
      readyCheckDone: true,
      completedArenas: [1, 2, 3],
      unlockedPets: ['pip', 'mochi'],
      unlockedDecor: ['lanterns'],
      mosaicPixels: '3'.repeat(256),
      signOffs: { Mon: true, Tue: true, Wed: true, Thu: false },
    };

    const migrated = migrateStateToActiveWeek(oldSave, '2026-12-21');
    expect(migrated.weekId).toBe('2026-12-21');
    expect(migrated.completedArenas).toEqual([]);
    expect(migrated.readyCheckDone).toBe(false);
    expect(migrated.signOffs).toEqual({ Mon: false, Tue: false, Wed: false, Thu: false });
    // Permanent sanctuary & streak preserved
    expect(migrated.gems).toBe(320);
    expect(migrated.streak).toBe(6);
    expect(migrated.unlockedPets).toEqual(['pip', 'mochi']);
    expect(migrated.unlockedDecor).toEqual(['lanterns']);
    expect(migrated.mosaicPixels).toBe('3'.repeat(256));

    // Same-week save stays untouched
    const sameWeek = migrateStateToActiveWeek(oldSave, '2026-12-07');
    expect(sameWeek).toBe(oldSave);

    // Full weekly reset also advances weekId to the active published cartridge
    const resetToNew = applyFullWeeklyReset(oldSave, '2026-12-21');
    expect(resetToNew.weekId).toBe('2026-12-21');
  });

  describe('loadUniverseState active-week rollover', () => {
    beforeEach(() => {
      localStorage.clear();
      document.cookie.split(';').forEach((part) => {
        const name = part.split('=')[0]?.trim();
        if (name) {
          document.cookie = `${name}=; max-age=0; path=/`;
          document.cookie = `${name}=; max-age=0; path=${window.location.pathname}`;
        }
      });
    });

    it('rolls returning players forward when a subsequent active week cartridge is published', () => {
      const priorWeekSave = {
        ...createDefaultState('2026-12-14'),
        gems: 480,
        completedArenas: [1, 2, 3, 4, 5],
        unlockedPets: ['pip', 'luna'],
      };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(priorWeekSave));

      const booted = loadUniverseState('2026-12-21');
      expect(booted.weekId).toBe('2026-12-21');
      expect(booted.completedArenas).toEqual([]);
      expect(booted.gems).toBe(480);
      expect(booted.unlockedPets).toEqual(['pip', 'luna']);
      // Persisted forward so subsequent reloads stay on the new week
      expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!).weekId).toBe('2026-12-21');
    });
  });

  it('strictly validates Coach Radar entries during sanitizeState and strips malicious payloads', () => {
    const polluted = {
      ...createDefaultState(),
      coachRadar: {
        spellingSlips: [
          { word: '<img src=x onerror=alert(1)>', pattern: 'au', cVsKSlip: false, count: 1 },
          { word: 'pause', pattern: 'bogus', cVsKSlip: false, count: 1 },
          { word: 'cause', pattern: 'au', cVsKSlip: 'yes', count: 1 },
          { word: 'sauce', pattern: 'au', cVsKSlip: false, count: 0 },
          null,
          { word: 'caught', pattern: 'augh', cVsKSlip: true, count: 2 },
        ],
        mathFactSlips: [
          { prompt: '<svg onload=alert(1)>', answer: 14, count: 1 },
          { prompt: '8 + 6', answer: Number.NaN, count: 1 },
          { prompt: '8 + 6', answer: 14, count: 3 },
        ],
        clockErrors: [
          { target: '<b>7:40</b>', type: 'set', count: 1 },
          { target: '7:40', type: 'evil', count: 1 },
          { target: '7:40', type: 'set', count: 2 },
        ],
        coinOrderSlips: -5,
        coinTotalSlips: Number.NaN,
        expandedFormSlips: 4.6,
      },
    };

    const clean = sanitizeState(polluted);
    expect(clean.coachRadar.spellingSlips).toEqual([
      { word: 'caught', pattern: 'augh', cVsKSlip: true, count: 2 },
    ]);
    expect(clean.coachRadar.mathFactSlips).toEqual([{ prompt: '8 + 6', answer: 14, count: 3 }]);
    expect(clean.coachRadar.clockErrors).toEqual([{ target: '7:40', type: 'set', count: 2 }]);
    expect(clean.coachRadar.coinOrderSlips).toBe(0);
    expect(clean.coachRadar.coinTotalSlips).toBe(0);
    expect(clean.coachRadar.expandedFormSlips).toBe(5);
  });

  it('gates Arena Star awards on ALL stage completions for Arenas 1..5', () => {
    const requiredWords = CARTRIDGE_2026_12_14.spellingWords.map((w) => w.word);
    const base = createDefaultState();

    // Final-stage-only completion MUST NOT award stars in any arena
    const partialAll = {
      ...base,
      dailyBoards: {
        arena1: { soundboardTapped: ['pause'], sorterDone: false, forgeDone: true },
        arena2: { clockDone: false, coinsDone: true },
        arena3: { flashcardsDone: false, expandedDone: false, numberLineDone: true },
        arena4: { grammarDone: false, insectDone: false, movementDone: true },
        arena5: { readingDone: false, writingDone: false, easelDone: true },
      },
    };

    for (const arenaId of [1, 2, 3, 4, 5]) {
      const attempt = tryAwardArenaStar(partialAll, arenaId, requiredWords);
      expect(attempt.eligible).toBe(false);
      expect(attempt.newlyAwarded).toBe(false);
      expect(attempt.missingStages.length).toBeGreaterThan(0);
      expect(attempt.state.completedArenas).toEqual([]);
      expect(attempt.state.gems).toBe(base.gems);
    }

    // Invalid arena IDs rejected
    expect(tryAwardArenaStar(partialAll, 0, requiredWords).eligible).toBe(false);
    expect(tryAwardArenaStar(partialAll, 6, requiredWords).eligible).toBe(false);

    // Completing all stages in each arena awards the star + 35 gems exactly once
    const completeAll = {
      ...base,
      dailyBoards: {
        arena1: { soundboardTapped: requiredWords, sorterDone: true, forgeDone: true },
        arena2: { clockDone: true, coinsDone: true },
        arena3: { flashcardsDone: true, expandedDone: true, numberLineDone: true },
        arena4: { grammarDone: true, insectDone: true, movementDone: true },
        arena5: { readingDone: true, writingDone: true, easelDone: true },
      },
    };

    let current = completeAll;
    for (const arenaId of [1, 2, 3, 4, 5]) {
      expect(getArenaStageStatus(current, arenaId, requiredWords).complete).toBe(true);
      const first = tryAwardArenaStar(current, arenaId, requiredWords);
      expect(first.eligible).toBe(true);
      expect(first.newlyAwarded).toBe(true);
      current = first.state;

      // Second call is idempotent (no duplicate star or bonus gems)
      const second = tryAwardArenaStar(current, arenaId, requiredWords);
      expect(second.eligible).toBe(true);
      expect(second.newlyAwarded).toBe(false);
      expect(second.state.gems).toBe(current.gems);
    }
    expect(current.completedArenas).toEqual([1, 2, 3, 4, 5]);
    expect(current.gems).toBe(base.gems + 35 * 5);
  });
});
