import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sfx } from '../src/audio/sfx';
import { voiceEngine } from '../src/audio/voiceEngine';
import { mountArena1AnvilForge } from '../src/arenas/Arena1AnvilForge';
import { STORAGE_KEY } from '../src/state/cookieVault';
import {
  STARTER_BLOCK_INVENTORY,
  applyCalendarDayRollover,
  createDefaultState,
  loadUniverseState,
  logSpellingSlip,
  sanitizeState,
  tryAwardArenaStar,
  type PlacedBlock,
  type UniverseState,
} from '../src/state/storage';
import { TopHudController } from '../src/ui/TopHud';
import { CARTRIDGE_2026_12_14 } from '../src/weeks/2026-12-14';
import { CHAPTER_REGISTRY, getChapterEntry, getPlayableChapters } from '../src/weeks/registry';
import {
  BUILD_BLOCK_CATALOG,
  clearAllBuildBlocks,
  mineBuildBlock,
  placeBuildBlock,
  undoLastBuildAction,
  type BuildUndoEntry,
} from '../src/world/buildTerrace';

function clearCookies() {
  document.cookie.split(';').forEach((part) => {
    const name = part.split('=')[0]?.trim();
    if (name) {
      document.cookie = `${name}=; max-age=0; path=/`;
      document.cookie = `${name}=; max-age=0; path=${window.location.pathname}`;
    }
  });
}

describe('Pass 1 — Path A Persistence, Chapters, Build Terrace & Focus Studios', () => {
  beforeEach(() => {
    localStorage.clear();
    clearCookies();
    sfx.setMuted(true);
  });

  afterEach(() => {
    sfx.setMuted(false);
    document.body.innerHTML = '';
  });

  it('automatically rolls over daily boards on new calendar day while preserving all permanent state', () => {
    const placed: PlacedBlock[] = [
      { x: 2, y: 0, z: 3, type: 'amethyst' },
      { x: 2, y: 1, z: 3, type: 'starlight_gold' },
    ];
    let yesterday: UniverseState = {
      ...createDefaultState('2026-12-14', '2026-12-13'),
      gems: 295,
      streak: 4,
      readyCheckDone: true,
      affirmationClaimed: true,
      completedArenas: [1, 2],
      completedChapters: ['2026-12-07'],
      chapterTrophies: ['Snowflake Medallion'],
      unlockedPets: ['pip', 'mochi', 'luna'],
      unlockedDecor: ['lanterns'],
      blockInventory: 58,
      placedBlocks: placed,
      mosaicPixels: '4'.repeat(256),
      signOffs: { Mon: true, Tue: true, Wed: false, Thu: false },
      dailyBoards: {
        arena1: { soundboardTapped: ['pause', 'cause'], sorterDone: true, forgeDone: true },
        arena2: { clockDone: true, coinsDone: true },
        arena3: { flashcardsDone: true, expandedDone: false, numberLineDone: false },
        arena4: { grammarDone: false, insectDone: false, movementDone: false },
        arena5: { readingDone: false, writingDone: false, easelDone: false },
      },
    };
    yesterday = logSpellingSlip(yesterday, 'cause', 'au', true);

    localStorage.setItem(STORAGE_KEY, JSON.stringify(yesterday));

    // Boot on next local calendar day -> automatic rollover!
    const todayState = loadUniverseState('2026-12-14', '2026-12-14');
    expect(todayState.lastActiveDate).toBe('2026-12-14');
    expect(todayState.streak).toBe(5);
    expect(todayState.readyCheckDone).toBe(false);
    expect(todayState.affirmationClaimed).toBe(false);
    expect(todayState.dailyBoards.arena1.sorterDone).toBe(false);
    expect(todayState.dailyBoards.arena2.clockDone).toBe(false);

    // Every permanent item survives untouched
    expect(todayState.gems).toBe(295);
    expect(todayState.unlockedPets).toEqual(['pip', 'mochi', 'luna']);
    expect(todayState.unlockedDecor).toEqual(['lanterns']);
    expect(todayState.blockInventory).toBe(58);
    expect(todayState.placedBlocks).toEqual(placed);
    expect(todayState.mosaicPixels).toBe('4'.repeat(256));
    expect(todayState.completedArenas).toEqual([1, 2]);
    expect(todayState.completedChapters).toEqual(['2026-12-07']);
    expect(todayState.chapterTrophies).toEqual(['Snowflake Medallion']);
    expect(todayState.coachRadar.spellingSlips).toHaveLength(1);
    expect(todayState.signOffs).toEqual({ Mon: true, Tue: true, Wed: false, Thu: false });

    // Same-day boot is a no-op
    expect(applyCalendarDayRollover(todayState, '2026-12-14')).toBe(todayState);
  });

  it('supports 12x12x8 Build Terrace place, mine, undo, clear, bounds & sanitization', () => {
    let state = createDefaultState();
    let undo: BuildUndoEntry[] = [];
    expect(state.blockInventory).toBe(STARTER_BLOCK_INVENTORY);
    expect(BUILD_BLOCK_CATALOG).toHaveLength(7);

    // Place 2 stacked blocks
    const p1 = placeBuildBlock(state, { x: 5, y: 0, z: 5, type: 'amethyst' }, undo);
    expect(p1.ok).toBe(true);
    state = p1.state;
    undo = p1.undoStack;
    expect(state.blockInventory).toBe(23);
    expect(state.placedBlocks).toHaveLength(1);

    const p2 = placeBuildBlock(state, { x: 5, y: 1, z: 5, type: 'fairy_lantern' }, undo);
    expect(p2.ok).toBe(true);
    state = p2.state;
    undo = p2.undoStack;
    expect(state.blockInventory).toBe(22);
    expect(state.placedBlocks).toHaveLength(2);

    // Reject duplicate cell and out-of-bounds coords
    expect(placeBuildBlock(state, { x: 5, y: 1, z: 5, type: 'rose_glow' }, undo).ok).toBe(false);
    expect(placeBuildBlock(state, { x: 12, y: 0, z: 0, type: 'rose_glow' }, undo).ok).toBe(false);
    expect(placeBuildBlock(state, { x: 0, y: 8, z: 0, type: 'rose_glow' }, undo).ok).toBe(false);

    // Mine refunds block cleanly
    const m1 = mineBuildBlock(state, { x: 5, y: 1, z: 5 }, undo);
    expect(m1.ok).toBe(true);
    state = m1.state;
    undo = m1.undoStack;
    expect(state.blockInventory).toBe(23);
    expect(state.placedBlocks).toHaveLength(1);

    // Undo restores mined block
    const u1 = undoLastBuildAction(state, undo);
    expect(u1.ok).toBe(true);
    state = u1.state;
    undo = u1.undoStack;
    expect(state.blockInventory).toBe(22);
    expect(state.placedBlocks).toHaveLength(2);

    // Clear refunds all blocks and can also be undone
    const clr = clearAllBuildBlocks(state, undo);
    expect(clr.ok).toBe(true);
    state = clr.state;
    undo = clr.undoStack;
    expect(state.placedBlocks).toEqual([]);
    expect(state.blockInventory).toBe(24);

    const uClr = undoLastBuildAction(state, undo);
    expect(uClr.ok).toBe(true);
    expect(uClr.state.placedBlocks).toHaveLength(2);
    expect(uClr.state.blockInventory).toBe(22);

    // sanitizeState strips malformed/out-of-bounds blocks & duplicates
    const dirty = sanitizeState({
      ...state,
      placedBlocks: [
        { x: 1, y: 0, z: 1, type: 'amethyst' },
        { x: 1, y: 0, z: 1, type: 'rose_glow' }, // duplicate
        { x: -1, y: 0, z: 0, type: 'amethyst' }, // OOB
        { x: 2, y: 0, z: 2, type: 'bogus_block' }, // invalid type
      ],
    });
    expect(dirty.placedBlocks).toEqual([{ x: 1, y: 0, z: 1, type: 'amethyst' }]);
  });

  it('awards +25 Bonus Blocks per Arena Star and records Chapter Trophy at 5/5 Stars', () => {
    const requiredWords = CARTRIDGE_2026_12_14.spellingWords.map((w) => w.word);
    let state: UniverseState = {
      ...createDefaultState(),
      dailyBoards: {
        arena1: { soundboardTapped: requiredWords, sorterDone: true, forgeDone: true },
        arena2: { clockDone: true, coinsDone: true },
        arena3: { flashcardsDone: true, expandedDone: true, numberLineDone: true },
        arena4: { grammarDone: true, insectDone: true, movementDone: true },
        arena5: { readingDone: true, writingDone: true, easelDone: true },
      },
    };
    const startBlocks = state.blockInventory;
    for (const id of [1, 2, 3, 4, 5]) {
      const res = tryAwardArenaStar(state, id, requiredWords);
      expect(res.newlyAwarded).toBe(true);
      state = res.state;
    }
    expect(state.blockInventory).toBe(startBlocks + 25 * 5);
    expect(state.completedChapters).toContain('2026-12-14');
    expect(state.chapterTrophies).toContain('Frostcrystal Crown');
  });

  it('registers Chapter 1 active cartridge, Chapter 2 preview card, and safe voiceManifest hook', () => {
    expect(CHAPTER_REGISTRY).toHaveLength(2);
    const ch1 = getChapterEntry('2026-12-14');
    const ch2 = getChapterEntry('2027-01-04');
    expect(ch1?.status).toBe('active');
    expect(ch1?.chapterNumber).toBe(1);
    expect(ch1?.chapterTitle).toBe('Frostcrystal Winter');
    // Warm pre-baked neural voice clips (affirmation + 10 words + 10 sentences + 23 Arena 4 words)
    expect(ch1?.cartridge?.voiceManifest).toHaveLength(44);
    expect(ch1?.cartridge?.voiceManifest).toEqual(
      expect.arrayContaining(['affirmation', 'pause', 'pause-sentence', 'caught-sentence', 'snowflake', 'fierce']),
    );

    expect(ch2?.status).toBe('coming-soon');
    expect(ch2?.chapterTitle).toBe('Starlight Crystal Studio');
    expect(ch2?.previewNote).toContain('all your Pets, Gems, and 3D Builds come with you');
    expect(getPlayableChapters()).toHaveLength(1);

    // Voice manifest returns null when empty (zero 404 probes), and local URL only when listed
    voiceEngine.setCartridgeManifest('2026-12-14', []);
    expect(voiceEngine.getLocalClipUrl('pause')).toBeNull();
    voiceEngine.setCartridgeManifest('2026-12-14', ['pause', 'cause']);
    expect(voiceEngine.getLocalClipUrl('pause')).toBe('./audio/2026-12-14/pause.mp3');
    expect(voiceEngine.getLocalClipUrl('straw')).toBeNull();
    voiceEngine.setCartridgeManifest('2026-12-14', []);
  });

  it('Arena 1 Stage 3 accepts physical keyboard input, detects c-vs-k slips, and enforces 2-turn re-queue', () => {
    vi.useFakeTimers();
    const requiredWords = CARTRIDGE_2026_12_14.spellingWords.map((w) => w.word);
    // Pre-complete Steps 1 & 2 so Arena 1 auto-resumes right on Step 3 (Cold Keyboard Boss Forge)
    let state: UniverseState = {
      ...createDefaultState(),
      dailyBoards: {
        ...createDefaultState().dailyBoards,
        arena1: { soundboardTapped: requiredWords, sorterDone: true, forgeDone: false },
      },
    };
    const host = document.createElement('div');
    document.body.appendChild(host);

    const mounted = mountArena1AnvilForge(host, {
      cartridge: CARTRIDGE_2026_12_14,
      getState: () => state,
      updateState: (updater) => {
        state = updater(state);
      },
      awardGems: (amount) => {
        state = { ...state, gems: state.gems + amount };
      },
      awardBlocks: (amount) => {
        state = { ...state, blockInventory: state.blockInventory + amount };
      },
      toggleSfx: () => {},
      completeArena: (idx) => {
        const res = tryAwardArenaStar(state, idx, requiredWords);
        state = res.state;
        return {
          eligible: res.eligible,
          newlyAwarded: res.newlyAwarded,
          missingStages: res.missingStages,
        };
      },
      completeReadyCheck: () => {},
      updateMosaic: () => {},
      closeArena: () => {},
      openArena: () => {},
      toast: () => {},
    });

    // Verify Focus Bar 3-dot stepper (NO legacy Stage A/B/C tab bar!)
    expect(host.querySelectorAll('[data-focus-step]')).toHaveLength(3);
    expect(host.querySelector('.stage-tabs')).toBeNull();
    expect(host.textContent).toContain('Cold Keyboard Boss Forge');

    // Pass 4: every solved / slipped prompt holds a calm transition beat (input locked) — let it settle
    const typeWord = (word: string) => {
      for (const ch of word) {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: ch, bubbles: true }));
      }
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      vi.advanceTimersByTime(900);
    };

    // Word 1: "pause" -> type cleanly via physical keyboard
    typeWord('pause');
    expect(host.textContent).toContain('Mastered: 1 / 10');

    // Word 2: "cause" -> type "kause" to trigger c-vs-k zero-spoiler coaching + Coach Radar
    typeWord('kause');
    expect(host.textContent).toContain('use C instead of K');
    expect(state.coachRadar.spellingSlips[0]).toMatchObject({ word: 'cause', cVsKSlip: true, count: 1 });

    // Clear with Backspace x5 and fix "cause" -> must be re-queued 2 turns later (Mastered stays 1/10!)
    for (let i = 0; i < 5; i++) {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Backspace', bubbles: true }));
    }
    typeWord('cause');
    expect(host.textContent).toContain('Mastered: 1 / 10');
    expect(host.textContent).toContain('returns 2 turns later');

    // Word 3 ("sauce") & Word 4 ("haunt") pass -> then "cause" returns as Second-Chance Mastery Try!
    typeWord('sauce');
    typeWord('haunt');
    expect(host.textContent).toContain('Second-Chance Mastery Try');
    typeWord('cause');
    expect(host.textContent).toContain('Mastered: 4 / 10');

    mounted.destroy?.();
    vi.useRealTimers();
  });

  it('TopHud renders flattened 2-capsule floating HUD + 4-action dock with zero legacy chrome or emojis', () => {
    const topBarEl = document.createElement('header');
    const dockEl = document.createElement('nav');
    const bannerEl = document.createElement('div');
    document.body.append(topBarEl, dockEl, bannerEl);

    const state = createDefaultState();
    const hud = new TopHudController(
      { topBarEl, dockEl, bannerEl },
      {
        getCartridge: () => CARTRIDGE_2026_12_14,
        getState: () => state,
        getBuildState: () => ({
          active: false,
          selectedSlot: 0,
          tool: 'place',
          canUndo: false,
          placedCount: 0,
        }),
        onToggleSky: () => {},
        onToggleSfx: () => {},
        onOpenQuests: () => {},
        onToggleBuild: () => {},
        onSelectBuildSlot: () => {},
        onSetBuildTool: () => {},
        onUndoBuild: () => {},
        onClearBuild: () => {},
        onOpenShop: () => {},
        onOpenChapters: () => {},
        onOpenSettings: () => {},
      },
    );

    // Top bar has brand capsule + empty center spacer + utility capsule (zero Reset Daily / Sync / Timer / Parent Hub)
    expect(topBarEl.querySelectorAll('.glass-capsule')).toHaveLength(2);
    expect(topBarEl.textContent).not.toContain('Reset Daily');
    expect(topBarEl.textContent).not.toContain('Sync');
    expect(topBarEl.textContent).not.toContain('Parent Hub');
    expect(topBarEl.textContent).not.toContain('10:00');

    // Floating dock has exactly 4 crisp actions
    const dockBtns = Array.from(dockEl.querySelectorAll('.dock-action')).map((el) => el.textContent?.trim());
    expect(dockBtns).toHaveLength(4);
    expect(dockBtns[0]).toContain('Play Quest');
    expect(dockBtns[1]).toContain('Build');
    expect(dockBtns[2]).toContain('Sanctuary');
    expect(dockBtns[3]).toContain('Chapters');

    // Zero raw emoji characters in HUD chrome
    const combined = `${topBarEl.textContent} ${dockEl.textContent}`;
    expect(combined).not.toMatch(/[\u{1F300}-\u{1FAFF}]/u);

    hud.destroy();
  });
});
