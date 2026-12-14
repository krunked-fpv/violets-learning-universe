import { describe, expect, it } from 'vitest';
import { CARTRIDGE_2026_12_14 } from '../src/weeks/2026-12-14';
import { getActiveCartridge } from '../src/weeks';

describe('Weekly Cartridge 2026-12-14 Schema & Pedagogy', () => {
  const c = getActiveCartridge('2026-12-14');

  it('matches the active Frostcrystal Sky-Island cartridge', () => {
    expect(c.weekId).toBe('2026-12-14');
    expect(c.title).toBe(CARTRIDGE_2026_12_14.title);
    expect(c.selFocus.word).toBe('Integrity');
    expect(c.affirmation).toContain('I am loved, I am special');
    expect(c.championCheckSteps).toHaveLength(3);
    expect(c.spiritWeek).toHaveLength(5);
  });

  it('includes all 10 required /aw/ spelling words across au, aw, augh with C-starter spotlight', () => {
    const words = c.spellingWords.map((w) => w.word);
    expect(words).toHaveLength(10);
    expect(words).toEqual([
      'pause',
      'cause',
      'sauce',
      'haunt',
      'straw',
      'crawl',
      'awful',
      'hawk',
      'taught',
      'caught',
    ]);

    const byPattern = {
      au: c.spellingWords.filter((w) => w.pattern === 'au').map((w) => w.word),
      aw: c.spellingWords.filter((w) => w.pattern === 'aw').map((w) => w.word),
      augh: c.spellingWords.filter((w) => w.pattern === 'augh').map((w) => w.word),
    };
    expect(byPattern.au).toEqual(['pause', 'cause', 'sauce', 'haunt']);
    expect(byPattern.aw).toEqual(['straw', 'crawl', 'awful', 'hawk']);
    expect(byPattern.augh).toEqual(['taught', 'caught']);

    const cStarters = c.spellingWords.filter((w) => w.cStarterSpotlight).map((w) => w.word);
    expect(cStarters).toEqual(['cause', 'crawl', 'caught']);

    // Verify blind audio sentence clues NEVER leak the spelling word
    for (const item of c.spellingWords) {
      expect(item.sentenceClue).toContain('_____');
      expect(item.sentenceClue.toLowerCase()).not.toContain(item.word.toLowerCase());
      expect(item.tiles.join('')).toBe(item.word);
    }
  });

  it('includes exact Arena 2 times & coin targets and Arena 3 fade-the-scaffold problems', () => {
    const setTargets = c.arena2.setClocks.map(
      (cl) => `${cl.targetHour}:${String(cl.targetMinute).padStart(2, '0')}`,
    );
    expect(setTargets).toEqual(['3:15', '7:40', '11:25', '2:50']);
    expect(c.arena2.coinChallenges.map((co) => co.targetCents)).toEqual([68, 83, 47, 91]);

    // Arena 3 +6 Challenger cards cover 3+6 through 9+6
    const plus6 = c.arena3.flashcards.filter((f) => f.tier === 'plus6');
    expect(plus6.length).toBeGreaterThanOrEqual(7);
    expect(plus6.map((f) => f.a).sort((a, b) => a - b)).toEqual([3, 4, 5, 6, 7, 8, 9]);

    // Fade-the-scaffold: Problem #1 guided model, Problems #2-#4 Violet's Turn
    expect(c.arena3.expandedProblems.map((p) => `${p.a}+${p.b}`)).toEqual([
      '48+35',
      '56+27',
      '39+44',
      '64+28',
    ]);
    expect(c.arena3.expandedProblems[0].guidedModel).toBe(true);
    expect(c.arena3.expandedProblems.slice(1).every((p) => !p.guidedModel)).toBe(true);
  });

  it('defines 6 voxel pets (Pip unlocked free) and 4 island decorations with zero PII', () => {
    expect(c.pets).toHaveLength(6);
    expect(c.pets[0].id).toBe('pip');
    expect(c.pets[0].cost).toBe(0);
    expect(c.pets[0].unlockedFree).toBe(true);
    expect(c.decor).toHaveLength(4);

    // Public repo privacy: ensure no email addresses in cartridge JSON
    const serialized = JSON.stringify(c);
    expect(serialized).not.toMatch(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i);
  });
});
