import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  CITADEL_ISLAND,
  DAILY_CROWN_GEMS,
  DAILY_STATION_GEMS,
  DAILY_TREASURE_GEMS,
  LESSON_OBJECTIVE_GEMS,
  MAX_DAILY_RING_GEMS,
  MAX_WEEKLY_TROPHIES,
  READY_CHECK_GEMS,
  SHOP_COLLECTIBLES,
  SHOP_COMPANION_IDS,
  SHOP_DECOR_IDS,
  SHOP_WEARABLE_IDS,
  SKY_CRATE_GEMS,
  alignRestoredState,
  applyCalendarDayRollover,
  awardHomeworkGems,
  applyStartNewWeek,
  applyStartNextDay,
  availableBiomeTreasures,
  buyShopCollectible,
  claimBiomeTreasure,
  claimDailyCrownChest,
  claimWeeklyTrophy,
  computeRingBridgeState,
  createDefaultState,
  resolveWeeklyMonument,
  sanitizeState,
  setWeeklyMonument,
  smashSkyCrate,
  toggleShopWearable,
  trophyPlaque,
  tryAwardArenaStar,
  type UniverseState,
  type WeeklyTrophyRecord,
} from '../src/state/storage';
import { decodeSyncCode, encodeSyncCode, exportStateJson, importStateJson } from '../src/state/syncCode';
import { CARTRIDGE_2026_12_14 } from '../src/weeks/2026-12-14';
import { MONUMENT_LIBRARY } from '../src/weeks/monuments';
import { MONUMENT_IDS } from '../src/weeks/types';
import { createRecordingPen, drawWeeklyMonument, monumentSignature } from '../src/world/weeklyMonuments';
import { ARCHIPELAGO_ANCHORS, RING_LINKS } from '../src/world/frostcrystalIsland';

const WEEK = '2026-12-14';
const MON = '2026-12-14';
const WORDS = CARTRIDGE_2026_12_14.spellingWords.map((w) => w.word);
const ALL_BOARDS = {
  arena1: { soundboardTapped: WORDS, sorterDone: true, forgeDone: true },
  arena2: { clockDone: true, coinsDone: true },
  arena3: { flashcardsDone: true, expandedDone: true, numberLineDone: true },
  arena4: { grammarDone: true, insectDone: true, movementDone: true },
  arena5: { readingDone: true, writingDone: true, easelDone: true },
};

/** A save on `day` whose every station's homework is finished (so a star can be claimed). */
const ready = (s: UniverseState): UniverseState => ({ ...s, dailyBoards: { ...s.dailyBoards, ...ALL_BOARDS } });
const clear = (s: UniverseState, ...stations: number[]): UniverseState =>
  stations.reduce((acc, i) => tryAwardArenaStar(ready(acc), i, WORDS).state, s);
/** One full homework day: all five stations, every treasure, then the Crown Chest. */
const fullDay = (s: UniverseState, order = [1, 2, 3, 4, 5]): UniverseState => {
  let day = clear(s, ...order);
  for (const isl of order) day = claimBiomeTreasure(day, isl).state;
  return claimDailyCrownChest(day).state;
};

describe('v6 Weekly Ring — any-order 2-bridge unlocks + Shore Gates', () => {
  it('Station 4 first opens only Island 4 + its two adjacent spans, with Shore Gates on the locked neighbours', () => {
    const s = clear(createDefaultState(WEEK, MON), 4);
    expect(s.dailyCompletedArenas).toEqual([4]);
    const ring = computeRingBridgeState(s.dailyCompletedArenas);
    expect(ring.spokes).toEqual([false, false, false, true, false]);
    expect(ring.openIslands).toEqual([4]);
    expect(ring.citadelSpoke).toBe(false);
    expect(ring.crownChestReady).toBe(false);
    // Ring order 6 → 1 → 3 → 5 → 4 → 2 → 6: Island 4 touches the 5→4 and 4→2 spans
    const lit = ring.outerLinks.filter((l) => l.lit).map((l) => `${l.from}-${l.to}`);
    expect(lit).toEqual(['5-4', '4-2']);
    expect(ring.outerLinks.find((l) => l.from === 5)!.shoreGates).toEqual([5]);
    expect(ring.outerLinks.find((l) => l.from === 4)!.shoreGates).toEqual([2]);
    expect(ring.outerLinks.every((l) => !l.open)).toBe(true);
    // The ring maps 1:1 onto the built RING_LINKS in clockwise order
    expect(RING_LINKS).toHaveLength(ring.outerLinks.length);
  });

  it('a scrambled order 4 → 1 → 5 → 2 → 3 lights all three Citadel #6 bridges and readies the Crown Chest only at 5/5', () => {
    let s = createDefaultState(WEEK, MON);
    const order = [4, 1, 5, 2, 3];
    for (const [n, station] of order.entries()) {
      s = clear(s, station);
      const ring = computeRingBridgeState(s.dailyCompletedArenas, s.dailyCrownClaimed);
      // 5/5 also opens North Crown Citadel #6 itself
      expect(ring.openIslands).toHaveLength(n === 4 ? 6 : n + 1);
      const citadelLinks = ring.outerLinks.filter((l) => l.from === CITADEL_ISLAND || l.to === CITADEL_ISLAND);
      expect(citadelLinks).toHaveLength(2);
      expect(citadelLinks.every((l) => l.lit)).toBe(n === 4);
      expect(ring.citadelSpoke).toBe(n === 4);
      expect(ring.crownChestReady).toBe(n === 4);
    }
    const ring = computeRingBridgeState(s.dailyCompletedArenas, s.dailyCrownClaimed);
    expect(ring.openIslands).toEqual([1, 2, 3, 4, 5, CITADEL_ISLAND]);
    expect(ring.outerLinks.every((l) => l.open && l.shoreGates.length === 0)).toBe(true);
    // Crown Chest refuses before 5/5 and opens once
    expect(claimDailyCrownChest(clear(createDefaultState(WEEK, MON), 1, 2, 3, 4)).claimed).toBe(false);
    const chest = claimDailyCrownChest(s);
    expect(chest).toMatchObject({ claimed: true, gems: DAILY_CROWN_GEMS, stage: 1 });
    expect(computeRingBridgeState(chest.state.dailyCompletedArenas, chest.state.dailyCrownClaimed).crownChestReady).toBe(false);
    expect(claimDailyCrownChest(chest.state).claimed).toBe(false);
  });
});

describe('v6 Weekly Ring — daily rollover vs weekly persistence vs new-week reset', () => {
  it('re-locks bridges each morning (auto rollover or Start Next Day) while keeping monument, Gems, shop and builds', () => {
    let s = fullDay({ ...createDefaultState(WEEK, MON), gems: 200 });
    s = buyShopCollectible(s, 'snowflake_scarf');
    s = buyShopCollectible(s, 'crystal_harp');
    s = { ...s, placedBlocks: [{ x: 1, y: 0, z: 1, type: 'crystal_glass' }] } as UniverseState;
    expect(s.weeklyMonumentStage).toBe(1);

    for (const next of [applyCalendarDayRollover(s, '2026-12-15'), applyStartNextDay(s, '2026-12-15')]) {
      expect(next.dailyCompletedArenas).toEqual([]);
      expect(next.dailyCrownClaimed).toBe(false);
      expect(next.dailyBiomeTreasuresClaimed).toEqual([]);
      expect(computeRingBridgeState(next.dailyCompletedArenas).openIslands).toEqual([]);
      expect(next.weeklyMonumentStage).toBe(1);
      expect(next.gems).toBe(s.gems);
      expect(next.shopOwned).toEqual(['snowflake_scarf', 'crystal_harp']);
      expect(next.shopWorn).toEqual(['snowflake_scarf']);
      expect(next.placedBlocks).toBe(s.placedBlocks);
      expect(next.completedArenas).toEqual([1, 2, 3, 4, 5]);
      expect(next.unlockedPets).toEqual(s.unlockedPets);
    }
    // Same calendar day: the automatic rollover is a no-op
    expect(applyCalendarDayRollover(s, MON)).toBe(s);
  });

  it('Mon–Thu Crown Chests grow the monument 0 → 4, then the Permanent Weekly Trophy survives Start New Week', () => {
    let s = createDefaultState(WEEK, MON);
    const days = [MON, '2026-12-15', '2026-12-16', '2026-12-17'];
    for (const [n, day] of days.entries()) {
      s = applyCalendarDayRollover(s, day);
      // Bridges are frozen each morning, in a different order every day
      expect(s.dailyCompletedArenas).toEqual([]);
      s = fullDay(s, n % 2 ? [5, 3, 1, 4, 2] : [2, 4, 1, 3, 5]);
      expect(s.weeklyMonumentStage).toBe(n + 1);
    }
    // A 5th crowned day (Fri) keeps it at the Finale stage
    s = fullDay(applyCalendarDayRollover(s, '2026-12-18'));
    expect(s.weeklyMonumentStage).toBe(4);

    const won = claimWeeklyTrophy(s, '2026-12-18');
    expect(won.claimed).toBe(true);
    expect(won.trophy).toEqual({
      weekId: WEEK, monumentId: 'frostcrystal-heart-tree', trophyName: 'Frostcrystal Heart-Tree', completedDate: '2026-12-18',
    });
    expect(trophyPlaque(won.trophy!)).toBe('Frostcrystal Heart-Tree · Week of Dec 14 · 4/4 Days!');
    expect(claimWeeklyTrophy(won.state).claimed).toBe(false);

    const gemsBefore = won.state.gems;
    const fresh = applyStartNewWeek(won.state, WEEK, '2026-12-21');
    expect(fresh.weeklyMonumentStage).toBe(0);
    expect(fresh.weeklyTrophyClaimed).toBe(false);
    expect(fresh.dailyCompletedArenas).toEqual([]);
    expect(fresh.weeklyTrophies).toEqual([won.trophy]);
    expect(fresh.gems).toBe(gemsBefore);
    // Trophies survive the save round trips too
    expect(sanitizeState(JSON.parse(JSON.stringify(fresh))).weeklyTrophies).toEqual([won.trophy]);
    const synced = decodeSyncCode(encodeSyncCode(fresh));
    expect(synced.ok && synced.state.weeklyTrophies).toEqual([won.trophy]);
  });

  it('sanitizeState refuses forged ring progress (treasure without its station, chest before 5/5, stage > 4)', () => {
    const forged = sanitizeState({
      ...createDefaultState(WEEK, MON),
      dailyCompletedArenas: [2, 2, 9],
      dailyBiomeTreasuresClaimed: [2, 3],
      dailyCrownClaimed: true,
      weeklyMonumentStage: 11,
      weeklyMonumentId: 'golden-yacht',
    });
    expect(forged.dailyCompletedArenas).toEqual([2]);
    expect(forged.dailyBiomeTreasuresClaimed).toEqual([2]);
    expect(forged.dailyCrownClaimed).toBe(false);
    expect(forged.weeklyMonumentStage).toBe(4);
    expect(forged.weeklyMonumentId).toBeNull();
  });
});

describe('v6 Weekly Monuments — swap truth', () => {
  it('the Parent Hub switcher changes the monument (and next trophy) while keeping the stage', () => {
    const base = { ...createDefaultState(WEEK, MON), weeklyMonumentStage: 4 };
    expect(resolveWeeklyMonument(base).monumentId).toBe('frostcrystal-heart-tree');
    const swapped = setWeeklyMonument(base, 'glitter-snowman');
    expect(swapped.weeklyMonumentStage).toBe(4);
    expect(resolveWeeklyMonument(swapped)).toBe(MONUMENT_LIBRARY['glitter-snowman']);
    expect(claimWeeklyTrophy(swapped, '2026-12-17').trophy).toMatchObject({
      monumentId: 'glitter-snowman', trophyName: 'Giant Glitter Snowman',
    });
    expect(resolveWeeklyMonument(setWeeklyMonument(swapped, null)).monumentId).toBe('frostcrystal-heart-tree');
    expect(sanitizeState(JSON.parse(JSON.stringify(swapped))).weeklyMonumentId).toBe('glitter-snowman');
  });

  it('every (monument, stage) pair draws a distinct, growing voxel model with 5 stage labels', () => {
    const signatures = new Set<string>();
    for (const id of MONUMENT_IDS) {
      const def = MONUMENT_LIBRARY[id];
      expect(def.monumentId).toBe(id);
      expect(def.stageLabels).toHaveLength(5);
      let lastBoxes = 0;
      for (let stage = 0; stage <= 4; stage++) {
        signatures.add(monumentSignature(id, stage));
        const pen = createRecordingPen();
        drawWeeklyMonument(pen, id, stage, { x: 0, y: 0, z: 0 }, 0, null as never, { claimable: false, flash: 0 });
        expect(pen.boxes.length).toBeGreaterThan(lastBoxes);
        lastBoxes = pen.boxes.length;
      }
    }
    expect(signatures.size).toBe(MONUMENT_IDS.length * 5);
  });
});

describe('v6 scarce economy lock', () => {
  it('pays 3 per station, 2 per treasure, 8 per crown — once per calendar day (max 33/day)', () => {
    const start = createDefaultState(WEEK, MON);
    const crowned = fullDay(start);
    expect(crowned.gems - start.gems).toBe(MAX_DAILY_RING_GEMS);
    expect(MAX_DAILY_RING_GEMS).toBe(5 * DAILY_STATION_GEMS + 5 * DAILY_TREASURE_GEMS + DAILY_CROWN_GEMS);
    expect(MAX_DAILY_RING_GEMS).toBe(33);

    // Same-day replays pay 0
    const replay = tryAwardArenaStar(ready(crowned), 3, WORDS);
    expect(replay.newlyAwarded).toBe(false);
    expect(replay.state.gems).toBe(crowned.gems);
    expect(claimBiomeTreasure(crowned, 3)).toMatchObject({ claimed: false, gems: 0 });

    // A same-day Start Next Day re-locks the bridges but cannot re-pay anything
    const relocked = applyStartNextDay(crowned, MON);
    const farmed = fullDay(relocked);
    expect(farmed.gems).toBe(crowned.gems);
    expect(farmed.blockInventory).toBe(crowned.blockInventory);
    expect(farmed.dailyCrownClaimed).toBe(true); // the chest still opens for fun...
    expect(farmed.weeklyMonumentStage).toBe(1); // ...but one Monument Day Charge per calendar day

    // The next real day pays again in full
    const tomorrow = fullDay(applyCalendarDayRollover(crowned, '2026-12-15'));
    expect(tomorrow.gems - crowned.gems).toBe(33);
  });

  it('a Biome Treasure needs its station cleared today and pays once', () => {
    const s = clear(createDefaultState(WEEK, MON), 2);
    expect(availableBiomeTreasures(s)).toEqual([2]);
    expect(claimBiomeTreasure(s, 1).claimed).toBe(false);
    const got = claimBiomeTreasure(s, 2);
    expect(got).toMatchObject({ claimed: true, gems: DAILY_TREASURE_GEMS });
    expect(got.blocks).toBeGreaterThan(0);
    expect(availableBiomeTreasures(got.state)).toEqual([]);
    expect(claimBiomeTreasure(got.state, 2).claimed).toBe(false);
  });

  it('shop collectibles cost 15–110 Gems, wearables auto-equip, and everything persists through sanitize + Sync Code', () => {
    const costs = SHOP_COLLECTIBLES.map((i) => i.cost);
    expect(Math.min(...costs)).toBe(15);
    expect(Math.max(...costs)).toBe(110);
    expect(SHOP_WEARABLE_IDS.length).toBeGreaterThan(0);
    expect(SHOP_DECOR_IDS.length).toBeGreaterThan(0);
    expect(SHOP_COMPANION_IDS.length).toBeGreaterThan(0);

    const poor = { ...createDefaultState(WEEK, MON), gems: 14 };
    expect(buyShopCollectible(poor, 'berry_bow')).toBe(poor);
    let s = { ...poor, gems: 15 + 25 + 110 };
    s = buyShopCollectible(s, 'berry_bow');
    s = buyShopCollectible(s, 'snowflake_scarf');
    s = buyShopCollectible(s, 'nova');
    expect(s.gems).toBe(0);
    expect(s.shopOwned).toEqual(['berry_bow', 'snowflake_scarf', 'nova']);
    expect(s.shopWorn).toEqual(['berry_bow', 'snowflake_scarf']);
    expect(buyShopCollectible({ ...s, gems: 999 }, 'nova').gems).toBe(999); // never charged twice
    s = toggleShopWearable(s, 'berry_bow');
    expect(s.shopWorn).toEqual(['snowflake_scarf']);
    expect(toggleShopWearable(s, 'aurora_wings')).toBe(s); // not owned

    const restored = sanitizeState(JSON.parse(JSON.stringify(s)));
    expect(restored.shopOwned).toEqual(s.shopOwned);
    expect(restored.shopWorn).toEqual(s.shopWorn);
    const synced = decodeSyncCode(encodeSyncCode(s));
    expect(synced.ok).toBe(true);
    if (synced.ok) {
      expect(synced.state.shopOwned).toEqual(s.shopOwned);
      expect(synced.state.shopWorn).toEqual(s.shopWorn);
    }
    // Forged saves: unknown ids dropped, worn-but-unowned stripped
    const forged = sanitizeState({ ...s, shopOwned: ['nova', 'gold_yacht'], shopWorn: ['aurora_wings'] });
    expect(forged.shopOwned).toEqual(['nova']);
    expect(forged.shopWorn).toEqual([]);
  });
});

describe('v6 sniper-audit blockers stay closed', () => {
  it('legacy reward paths pay 0 Gems: Sky-Crates, Ready Check and lesson objectives', () => {
    expect(SKY_CRATE_GEMS).toBe(0);
    expect(READY_CHECK_GEMS).toBe(0);
    expect(LESSON_OBJECTIVE_GEMS).toBe(0);
    // A first full day: five first-clear Sky-Crates smashed + the whole ring = the ring payout only
    const start = createDefaultState(WEEK, MON);
    let s = fullDay(start, [4, 1, 5, 2, 3]);
    expect(s.skyCrates).toEqual([1, 2, 3, 4, 5]);
    for (const crate of [1, 2, 3, 4, 5]) s = smashSkyCrate(s, crate).state;
    s = awardHomeworkGems(s, READY_CHECK_GEMS, 'arena-0/ready-check');
    s = awardHomeworkGems(s, LESSON_OBJECTIVE_GEMS, 'arena-1/sort/pause');
    expect(s.gems - start.gems).toBe(MAX_DAILY_RING_GEMS);
    expect(s.wardrobeUnlocked).toEqual(['cape', 'hat', 'wings']); // the crates still give their prizes
  });

  it('repeated same-day Start Next Day can never pour more than one Monument charge (no Monday trophy)', () => {
    let s = fullDay(createDefaultState(WEEK, MON));
    for (let i = 0; i < 3; i++) s = fullDay(applyStartNextDay(s, MON));
    expect(s.weeklyMonumentStage).toBe(1);
    expect(s.monumentChargeDay).toBe(MON);
    expect(claimWeeklyTrophy(s, MON).claimed).toBe(false);
    // The charge day survives a reload + a Sync Code round trip, so a reload cannot reopen the tap
    const reloaded = sanitizeState(JSON.parse(JSON.stringify(s)));
    expect(reloaded.monumentChargeDay).toBe(MON);
    expect(fullDay(applyStartNextDay(reloaded, MON)).weeklyMonumentStage).toBe(1);
    const synced = decodeSyncCode(encodeSyncCode(s));
    expect(synced.ok && synced.state.monumentChargeDay).toBe(MON);
    // A forged charge day is dropped
    expect(sanitizeState({ ...s, monumentChargeDay: 'tomorrow' }).monumentChargeDay).toBe('');
    // Start New Week re-plants Stage 0; today's charge is then allowed once for the fresh board
    const week = fullDay(applyStartNewWeek(s, WEEK, MON));
    expect(week.weeklyMonumentStage).toBe(1);
    expect(fullDay(applyStartNextDay(week, MON)).weeklyMonumentStage).toBe(1);
  });

  it('restoring yesterday\'s 5/5 backup re-frosts the ring and refuses yesterday\'s unopened Crown Chest', () => {
    const yesterday = clear(createDefaultState(WEEK, MON), 1, 2, 3, 4, 5);
    expect(computeRingBridgeState(yesterday.dailyCompletedArenas).crownChestReady).toBe(true);
    const backup = importStateJson(exportStateJson(yesterday));
    expect(backup.ok).toBe(true);
    if (!backup.ok) return;
    const restored = alignRestoredState(backup.state, WEEK, '2026-12-15');
    expect(restored.lastActiveDate).toBe('2026-12-15');
    expect(restored.dailyCompletedArenas).toEqual([]);
    expect(computeRingBridgeState(restored.dailyCompletedArenas).openIslands).toEqual([]);
    expect(claimDailyCrownChest(restored).claimed).toBe(false);
    expect(restored.weeklyMonumentStage).toBe(yesterday.weeklyMonumentStage);
    expect(restored.gems).toBe(yesterday.gems);
    // A same-day backup is restored as-is
    expect(alignRestoredState(yesterday, WEEK, MON).dailyCompletedArenas).toEqual([1, 2, 3, 4, 5]);
    // A backup from another cartridge AND another day is re-frosted too
    const otherWeek = alignRestoredState({ ...yesterday, weekId: '2026-12-07' }, WEEK, '2026-12-15');
    expect(otherWeek.weekId).toBe(WEEK);
    expect(otherWeek.dailyCompletedArenas).toEqual([]);
    expect(claimDailyCrownChest(otherWeek).claimed).toBe(false);
  });

  it('trophies are permanent: #13 and #53 never evict the first one, from storage or from sanitize', () => {
    const won = (n: number): WeeklyTrophyRecord => ({
      weekId: WEEK, monumentId: MONUMENT_IDS[n % 2], trophyName: MONUMENT_LIBRARY[MONUMENT_IDS[n % 2]].trophyName,
      completedDate: `2026-12-${String((n % 28) + 1).padStart(2, '0')}`,
    });
    const shelf = Array.from({ length: 52 }, (_, n) => won(n));
    const finale = { ...createDefaultState(WEEK, MON), weeklyMonumentStage: 4, weeklyTrophies: shelf };
    const got = claimWeeklyTrophy(finale, '2026-12-17');
    expect(got.claimed).toBe(true);
    expect(got.state.weeklyTrophies).toHaveLength(53);
    expect(got.state.weeklyTrophies[0]).toEqual(shelf[0]);
    expect(sanitizeState(JSON.parse(JSON.stringify(got.state))).weeklyTrophies).toEqual(got.state.weeklyTrophies);
    const synced = decodeSyncCode(encodeSyncCode(got.state));
    expect(synced.ok && synced.state.weeklyTrophies).toEqual(got.state.weeklyTrophies);
    // At the anti-forgery bound a claim is refused rather than deleting an earned trophy
    const full = { ...finale, weeklyTrophies: Array.from({ length: MAX_WEEKLY_TROPHIES }, (_, n) => won(n)) };
    const refused = claimWeeklyTrophy(full, '2026-12-17');
    expect(refused.claimed).toBe(false);
    expect(refused.state.weeklyTrophies).toBe(full.weeklyTrophies);
    // A forged oversize list keeps the earliest trophies
    const forged = sanitizeState({ ...full, weeklyTrophies: [...full.weeklyTrophies, won(999)] });
    expect(forged.weeklyTrophies).toHaveLength(MAX_WEEKLY_TROPHIES);
    expect(forged.weeklyTrophies[0]).toEqual(full.weeklyTrophies[0]);
  });
});

// ---------------------------------------------------------------------------
// Live engine: <= 80 draw batches with the whole v6 ring on screen
// ---------------------------------------------------------------------------

let sceneBatches = 0;

vi.mock('three', async (importOriginal) => {
  const actual = await importOriginal<typeof import('three')>();
  class StubWebGLRenderer {
    public domElement = document.createElement('canvas');
    public shadowMap = { enabled: false, type: 0, needsUpdate: false };
    public outputColorSpace = '';
    public toneMapping = 0;
    public toneMappingExposure = 1;
    private pixelRatio = 1;
    public setPixelRatio(v: number): void {
      this.pixelRatio = v;
    }
    public getPixelRatio(): number {
      return this.pixelRatio;
    }
    public setSize(): void {}
    public render(scene: import('three').Scene): void {
      let batches = 0;
      scene.traverse((o) => {
        const drawable = o as import('three').Mesh;
        if (!drawable.material) return;
        for (const m of Array.isArray(drawable.material) ? drawable.material : [drawable.material]) {
          if (m.visible) batches += m.transparent && m.side === actual.DoubleSide && !m.forceSinglePass ? 2 : 1;
        }
      });
      sceneBatches = batches;
    }
    public dispose(): void {}
    public getContext(): { getExtension: () => null; getParameter: () => string } {
      return { getExtension: () => null, getParameter: () => 'Stub GL' };
    }
  }
  return { ...actual, WebGLRenderer: StubWebGLRenderer };
});

const { VoxelEngine } = await import('../src/world/voxelEngine');
type Engine = InstanceType<typeof VoxelEngine>;

describe('v6 Weekly Ring — live engine at crowned 5/5 Ultra 4K stays <= 80 draw batches', () => {
  let host: HTMLDivElement;
  let engine: Engine;
  let clockMs = 1000;
  let rafQueue: FrameRequestCallback[] = [];
  const MOSAIC = '0'.repeat(256);

  const step = (frames: number, dtMs = 16): void => {
    for (let f = 0; f < frames; f++) {
      clockMs += dtMs;
      const batch = rafQueue;
      rafQueue = [];
      for (const cb of batch) cb(clockMs);
    }
  };
  const trophies = Array.from({ length: 14 }, (_, i) => {
    const monumentId = MONUMENT_IDS[i % 2];
    const def = MONUMENT_LIBRARY[monumentId];
    return { monumentId, plaque: trophyPlaque({ weekId: WEEK, monumentId, trophyName: def.trophyName, completedDate: MON }) };
  });
  const syncRing = (monumentId: (typeof MONUMENT_IDS)[number] | null): void => {
    const def = MONUMENT_LIBRARY[monumentId ?? 'frostcrystal-heart-tree'];
    const crowned = {
      completedArenas: [1, 2, 3, 4, 5],
      unlockedPets: ['pip', 'mochi', 'luna', 'waddles', 'clover', 'sparkle'],
      unlockedDecor: ['lanterns', 'aurora_arch', 'wishing_fountain', 'snowman_trio'],
      readyCheckDone: true,
      mosaicPixels: MOSAIC,
      placedBlocks: [],
      vaultClaimed: true,
      crownEquipped: true,
      skyCrates: [1, 2, 3, 4, 5],
      wardrobe: ['cape', 'hat', 'wings'] as const,
    };
    if (!monumentId) {
      engine.syncProgress(crowned);
      return;
    }
    engine.syncProgress({
      ...crowned,
      shopOwned: SHOP_COLLECTIBLES.map((c) => c.id),
      shopWorn: [...SHOP_WEARABLE_IDS],
      ring: {
        dailyCompletedArenas: [1, 2, 3, 4, 5],
        treasures: [1, 2, 3, 4, 5],
        crownChestReady: true,
        monumentId,
        monumentName: def.name,
        monumentStage: 4,
        stageLabel: def.stageLabels[4],
        trophyClaimable: true,
        trophies,
      },
    });
  };

  beforeAll(() => {
    vi.stubGlobal('performance', { now: () => clockMs });
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
      rafQueue.push(cb);
      return rafQueue.length;
    });
    vi.stubGlobal('cancelAnimationFrame', () => {});
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    host = document.createElement('div');
    Object.defineProperty(host, 'clientWidth', { configurable: true, value: 1280 });
    Object.defineProperty(host, 'clientHeight', { configurable: true, value: 720 });
    document.body.appendChild(host);
    engine = new VoxelEngine(
      host,
      { onSelectLandmark: () => {}, onTapPet: () => {} },
      {
        qualityTier: 'ultra-4k',
        renderDistance: 16,
        skyMode: 'day',
        completedArenas: [1, 2, 3, 4, 5],
        unlockedPets: ['pip'],
        unlockedDecor: [],
        readyCheckDone: true,
        mosaicPixels: MOSAIC,
        placedBlocks: [],
      },
    );
    step(4);
  }, 120_000);

  afterAll(() => {
    engine.dispose();
    host.remove();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('draws the Stage 4 monument, a full Trophy Walk, 5 treasures, shop decor, wearables + companions within budget', () => {
    const relocate = (): void =>
      (engine as unknown as { walker: { relocate: (v: unknown) => void } }).walker.relocate(ARCHIPELAGO_ANCHORS.spawn.clone());
    // Baseline: the same crowned 5/5 world with no v6 ring props at all
    syncRing(null);
    relocate();
    step(120);
    const baseline = engine.getTelemetry().batchCount;
    expect(baseline).toBe(sceneBatches);
    for (const id of MONUMENT_IDS) {
      syncRing(id);
      (engine as unknown as { walker: { relocate: (v: unknown) => void } }).walker.relocate(ARCHIPELAGO_ANCHORS.spawn.clone());
      step(120);
      const qa = engine.getWeeklyRingQa();
      expect(qa.monument).toMatchObject({ id, stage: 4, claimable: true });
      // All 14 trophies stay in the world: 12 seats, trophies 13 + 14 stack onto seats 0 + 1
      expect(qa.trophies).toHaveLength(trophies.length);
      expect(qa.trophies.map((t) => t.plaque)).toEqual(trophies.map((t) => t.plaque));
      expect(new Set(qa.trophies.map((t) => t.seat)).size).toBe(12);
      expect(qa.trophies.slice(12).map((t) => [t.seat, t.tier])).toEqual([[0, 1], [1, 1]]);
      expect(new Set(qa.trophies.map((t) => t.plaque.split(' · ')[0]))).toEqual(
        new Set(['Frostcrystal Heart-Tree', 'Giant Glitter Snowman']),
      );
      expect(qa.treasures.map((t) => t.island)).toEqual([1, 2, 3, 4, 5]);
      expect(qa.litLinks).toHaveLength(RING_LINKS.length);
      expect(qa.shoreGates).toEqual([]);
      expect(qa.decor).toEqual(expect.arrayContaining([...SHOP_DECOR_IDS]));
      expect(qa.companions).toEqual(expect.arrayContaining([...SHOP_COMPANION_IDS]));

      const t = engine.getTelemetry();
      expect(t.tier).toBe('ultra-4k');
      expect(t.batchCount).toBe(sceneBatches);
      expect(t.batchCount).toBeLessThanOrEqual(80);
      // Monument, trophies, treasures, link glows, decor and companions all ride the shared MeadowBatch pen
      expect(t.batchCount).toBe(baseline);
      // ...and no prop is silently dropped: both shared pools keep head-room at full load
      const scene = (engine as unknown as { scene: import('three').Scene }).scene;
      for (const name of ['meadow-crystals-furniture-and-loot', 'meadow-glow-and-target-face']) {
        const pool = scene.getObjectByName(name) as import('three').InstancedMesh;
        expect(pool.count).toBeGreaterThan(0);
        expect(pool.count).toBeLessThan(pool.instanceMatrix.count);
      }
      console.info(`[weeklyRing] ${id} Stage 4 crowned 5/5 Ultra 4K: ${t.batchCount} draw batches (baseline ${baseline})`);

      engine.togglePerspective();
      step(10);
      const t1p = engine.getTelemetry();
      expect(t1p.batchCount).toBe(sceneBatches);
      expect(t1p.batchCount).toBeLessThanOrEqual(80);
      engine.togglePerspective();
      step(10);
    }
  }, 60_000);

  it('a fresh morning shows Shore Gates on the locked neighbours of the only island cleared so far', () => {
    const def = MONUMENT_LIBRARY['glitter-snowman'];
    engine.syncProgress({
      completedArenas: [1, 2, 3, 4, 5],
      unlockedPets: ['pip'],
      unlockedDecor: [],
      readyCheckDone: true,
      mosaicPixels: MOSAIC,
      placedBlocks: [],
      ring: {
        dailyCompletedArenas: [4],
        treasures: [4],
        crownChestReady: false,
        monumentId: 'glitter-snowman',
        monumentName: def.name,
        monumentStage: 1,
        stageLabel: def.stageLabels[1],
        trophyClaimable: false,
        trophies: [],
      },
    });
    step(20);
    const qa = engine.getWeeklyRingQa();
    expect(qa.litLinks).toHaveLength(2);
    expect(qa.shoreGates.map((g) => g.island).sort()).toEqual([2, 5]);
    expect(qa.treasures.map((t) => t.island)).toEqual([4]);
    expect(qa.trophies).toEqual([]);
    expect(engine.getTelemetry().batchCount).toBeLessThanOrEqual(80);
  });
});
