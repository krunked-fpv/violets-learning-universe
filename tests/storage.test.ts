import { describe, expect, it } from 'vitest';
import {
  applyFullWeeklyReset,
  applyResetDaily,
  createDefaultState,
  logClockSlip,
  logCoinSlip,
  logExpandedFormSlip,
  logMathFactSlip,
  logSpellingSlip,
} from '../src/state/storage';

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
});
