import { ACTIVE_WEEK_ID, CARTRIDGES, getChapterEntry } from '../weeks';
import { CARTRIDGE_2026_12_14 } from '../weeks/2026-12-14';
import { DEFAULT_MONUMENT_ID, getMonumentDef } from '../weeks/monuments';
import {
  isEventOverlay,
  isMonumentId,
  type EventOverlay,
  type MonumentId,
  type SanctuaryPetSpec,
  type WeeklyMonumentDef,
} from '../weeks/types';
import {
  STORAGE_KEY,
  healLocalStorageFromCookies,
  saveStateToCookies,
  stripHeavyFields,
} from './cookieVault';

export type QualityTierSetting = 'auto' | 'ultra-4k' | 'tablet-cozy' | '2d-safe';
export type ResolvedQualityTier = 'ultra-4k' | 'tablet-cozy' | '2d-safe';
export type RenderDistanceSetting = 4 | 8 | 16;
export const RENDER_DISTANCES = [4, 8, 16] as const;
export type SkyMode = 'day' | 'aurora';
/**
 * v3.0 Pillar 3 — Ghibli Sky Mood. `auto` keeps the Day / Aurora sky toggle and lets homework
 * progress deepen the light shafts; the other three pin one hand-graded showcase sky.
 */
export type SkyMood = 'auto' | 'golden' | 'twilight' | 'aurora';
export const SKY_MOODS = ['auto', 'golden', 'twilight', 'aurora'] as const satisfies readonly SkyMood[];
export const SKY_MOOD_LABELS: Record<SkyMood, string> = {
  auto: 'Auto · Progress',
  golden: 'Golden Hour',
  twilight: 'Cozy Twilight',
  aurora: 'Aurora',
};
/** v3.0 Pillar 3 — Wearable Wardrobe cosmetics won from Sky-Crates (the Crown stays a Vault reward). */
export type WardrobeId = 'cape' | 'hat' | 'wings';
/** Deterministic unlock order: the first smashed Sky-Crate always gives the first locked item here. */
export const WARDROBE_ORDER = ['cape', 'hat', 'wings'] as const satisfies readonly WardrobeId[];
export const WARDROBE_LABELS: Record<WardrobeId, string> = {
  cape: 'Starlight Cape',
  hat: 'Star-Wizard Hat',
  wings: 'Crystal Wings',
};
/**
 * What every smashed Sky-Crate pays on top of a wardrobe unlock. v6 scarce economy: 0 Gems — the
 * crate's prize is the Wardrobe cosmetic + bonus blocks, so Gems only come from the daily ring.
 */
export const SKY_CRATE_GEMS = 0;
export const SKY_CRATE_BLOCKS = 12;
export type SignOffDay = 'Mon' | 'Tue' | 'Wed' | 'Thu';

// ---------------------------------------------------------------------------
// v6 WEEKLY RING — daily any-order bridge unlocks, Daily Crown Chest, Biome Treasures,
// Mon–Thu Weekly Monument and Permanent Weekly Trophies (scarce, farm-proof Gem economy)
// ---------------------------------------------------------------------------

/** First clear of a homework station on a calendar day (replays the same day pay 0). */
export const DAILY_STATION_GEMS = 3;
/** Each island's once-a-day Biome Treasure. */
export const DAILY_TREASURE_GEMS = 2;
export const DAILY_TREASURE_BLOCKS = 6;
/** North Crown Citadel's Daily Crown Chest (opens after 5/5 stations today). */
export const DAILY_CROWN_GEMS = 8;
export const DAILY_CROWN_BLOCKS = 12;
/** Best possible Gem day from the ring: 5 × 3 + 5 × 2 + 8 = 33 (Mon–Thu = 132). */
export const MAX_DAILY_RING_GEMS = 5 * DAILY_STATION_GEMS + 5 * DAILY_TREASURE_GEMS + DAILY_CROWN_GEMS;
/**
 * v6 scarce economy: the Ready Check, the Daily Affirmation and individual lesson objectives are
 * celebrated (toast + once-per-cartridge record) but pay 0 Gems — the ring above is the only daily
 * Gem source (plus the small capped harvest trickle), so a full day tops out near 33.
 */
export const READY_CHECK_GEMS = 0;
export const LESSON_OBJECTIVE_GEMS = 0;
/** Weekly Monument stages: 0 = plinth + clue … 4 = Thursday Finale. */
export const WEEKLY_MONUMENT_MAX_STAGE = 4;
/**
 * Anti-forgery sanitizer bound only (10 years of weekly trophies; each needs 4 distinct crowned
 * calendar days). A real trophy is never discarded: claims past the bound are refused instead.
 */
export const MAX_WEEKLY_TROPHIES = 520;
/** Trophy Walk pedestal seats in the 3D world; trophy 13+ stacks onto the seats as memory layers. */
export const TROPHY_WALK_SLOTS = 12;
export const HOMEWORK_ISLANDS = [1, 2, 3, 4, 5] as const;

export interface WeeklyTrophyRecord {
  weekId: string;
  monumentId: MonumentId;
  trophyName: string;
  /** Local YYYY-MM-DD the trophy was claimed. */
  completedDate: string;
}

/** Expanded Sanctuary Shop collectibles (real Mon–Thu saving goals, 15–110 Gems). */
export type ShopCollectibleKind = 'wearable' | 'decor' | 'companion';
export const SHOP_COLLECTIBLES = [
  { id: 'berry_bow', kind: 'wearable', name: 'Berry-Pink Bow', cost: 15, tint: '#f472b6', bio: 'A big berry-pink bow for Violet’s hair.' },
  { id: 'snowflake_scarf', kind: 'wearable', name: 'Snowflake Scarf', cost: 25, tint: '#7dd3fc', bio: 'A cozy ice-blue scarf stitched with snowflakes.' },
  { id: 'glow_mushroom_ring', kind: 'decor', name: 'Glowing Mushroom Ring', cost: 30, tint: '#a7f3d0', bio: 'A fairy ring of glowing mushrooms on the plaza lawn.' },
  { id: 'crystal_harp', kind: 'decor', name: 'Crystal Harp', cost: 40, tint: '#c4b5fd', bio: 'A shimmering harp that hums with the aurora.' },
  { id: 'frost_mage_hat', kind: 'wearable', name: 'Frost Mage Hat', cost: 45, tint: '#93c5fd', bio: 'A tall frost-blue mage hat with an ice-crystal tip.' },
  { id: 'snowflake_windmill', kind: 'decor', name: 'Snowflake Windmill', cost: 60, tint: '#e0f2fe', bio: 'A little windmill whose sails are giant snowflakes.' },
  { id: 'mittens', kind: 'companion', name: 'Mittens', species: 'Starlight Kitten', cost: 75, tint: '#fde68a', bio: 'A starlight kitten who loves a cheer and a bounce.' },
  { id: 'aurora_wings', kind: 'wearable', name: 'Aurora Wings', cost: 90, tint: '#a78bfa', bio: 'Wings that shimmer through every aurora colour.' },
  { id: 'nova', kind: 'companion', name: 'Nova', species: 'Mini Pegasus', cost: 110, tint: '#f9a8d4', bio: 'A tiny pegasus with a rainbow mane.' },
] as const satisfies readonly {
  id: string; kind: ShopCollectibleKind; name: string; cost: number; tint: string; bio: string; species?: string;
}[];
export type ShopCollectibleId = (typeof SHOP_COLLECTIBLES)[number]['id'];
export type ShopWearableId = Extract<(typeof SHOP_COLLECTIBLES)[number], { kind: 'wearable' }>['id'];
export type ShopDecorId = Extract<(typeof SHOP_COLLECTIBLES)[number], { kind: 'decor' }>['id'];
export type ShopCompanionId = Extract<(typeof SHOP_COLLECTIBLES)[number], { kind: 'companion' }>['id'];
export const SHOP_WEARABLE_IDS = SHOP_COLLECTIBLES.filter(i => i.kind === 'wearable').map(i => i.id) as ShopWearableId[];
export const SHOP_DECOR_IDS = SHOP_COLLECTIBLES.filter(i => i.kind === 'decor').map(i => i.id) as ShopDecorId[];
export const SHOP_COMPANION_IDS = SHOP_COLLECTIBLES.filter(i => i.kind === 'companion').map(i => i.id) as ShopCompanionId[];

export function isShopCollectibleId(v: unknown): v is ShopCollectibleId {
  return typeof v === 'string' && SHOP_COLLECTIBLES.some(i => i.id === v);
}

export function isShopWearableId(v: unknown): v is ShopWearableId {
  return typeof v === 'string' && (SHOP_WEARABLE_IDS as readonly string[]).includes(v);
}

export const CROWN_BLOCKS = ['rainbow_prism', 'star_bounce', 'chime_note'] as const;
export const BUILD_BLOCK_IDS = [
  'amethyst',
  'rose_glow',
  'snow_pine',
  'starlight_gold',
  'crystal_glass',
  'fairy_lantern',
  'pink_heart',
  ...CROWN_BLOCKS,
  'crackling_hearth',
  'cozy_pet_bed',
] as const;

export type BuildBlockType = (typeof BUILD_BLOCK_IDS)[number];

export interface PlacedBlock {
  /** Untagged v2 blocks use the original 12×12×8 plot. The meadow extends it on all sides. */
  grid?: 'meadow';
  x: number;
  y: number;
  z: number;
  type: BuildBlockType;
  prism?: true;
}

export function isPrismMaterial(type: string): boolean {
  return type === 'crystal_glass' || type === 'starlight_gold';
}

/** Builder's Wing Ghost Blueprints (shapes live in world/blueprints.ts). */
export const BLUEPRINT_IDS = ['snow_fort', 'crystal_pet_house', 'rainbow_heart_arch'] as const;
export type BlueprintId = (typeof BLUEPRINT_IDS)[number];
/** 'free' = Free Build sandbox (no holograms). */
export type BuildPlanId = 'free' | BlueprintId;

export function isBlueprintId(v: unknown): v is BlueprintId {
  return typeof v === 'string' && (BLUEPRINT_IDS as readonly string[]).includes(v);
}

export function isBuildPlanId(v: unknown): v is BuildPlanId {
  return v === 'free' || isBlueprintId(v);
}

export const GRID_MARGIN = 6;
const ORIGINAL_PLOT = 12;
export const BUILD_GRID_X = ORIGINAL_PLOT + 2 * GRID_MARGIN;
export const BUILD_GRID_Y = 20;
export const BUILD_GRID_Z = ORIGINAL_PLOT + 2 * GRID_MARGIN;

export function inBuildBounds(x: number, y: number, z: number, meadow: boolean): boolean {
  const margin = meadow ? GRID_MARGIN : 0;
  return Number.isInteger(x) && Number.isInteger(y) && Number.isInteger(z) &&
    x >= -margin && x < ORIGINAL_PLOT + margin && z >= -margin && z < ORIGINAL_PLOT + margin &&
    y >= 0 && y < (meadow ? BUILD_GRID_Y : 8);
}

export const DAILY_HARVEST_GEM_LIMIT = 8;

export function collectHarvest(
  state: UniverseState,
  blocks: readonly BuildBlockType[],
  gems: number,
  today = getLocalDateString(),
): UniverseState {
  const earned = state.harvestGemDay === today ? state.harvestGemsToday : 0;
  const payout = Math.min(gems, DAILY_HARVEST_GEM_LIMIT - earned);
  return {
    ...state,
    blockInventory: state.blockInventory + blocks.length,
    gems: state.gems + payout,
    harvestGemDay: today,
    harvestGemsToday: earned + payout,
  };
}

export const MAX_PLACED_BLOCKS = 256;
export const STARTER_BLOCK_INVENTORY = 24;

export interface SpellingSlipRecord {
  word: string;
  pattern: 'au' | 'aw' | 'augh';
  cVsKSlip: boolean;
  count: number;
}

export interface MathFactSlipRecord {
  prompt: string;
  answer: number;
  count: number;
}

export interface ClockSlipRecord {
  target: string;
  type: 'read' | 'set' | 'ampm' | 'story';
  count: number;
}

export interface CoachRadarData {
  spellingSlips: SpellingSlipRecord[];
  mathFactSlips: MathFactSlipRecord[];
  coinOrderSlips: number;
  coinTotalSlips: number;
  clockErrors: ClockSlipRecord[];
  expandedFormSlips: number;
}

export interface DailyArenaBoards {
  arena1: {
    soundboardTapped: string[];
    sorterDone: boolean;
    forgeDone: boolean;
  };
  arena2: {
    clockDone: boolean;
    coinsDone: boolean;
  };
  arena3: {
    flashcardsDone: boolean;
    expandedDone: boolean;
    numberLineDone: boolean;
  };
  arena4: {
    grammarDone: boolean;
    insectDone: boolean;
    movementDone: boolean;
  };
  arena5: {
    readingDone: boolean;
    writingDone: boolean;
    easelDone: boolean;
  };
}

export interface ChapterProgress {
  readyCheckDone: boolean;
  affirmationClaimed: boolean;
  /** Each earned station star also unlocks that station's bridge. */
  completedArenas: number[];
  signOffs: Record<SignOffDay, boolean>;
  dailyBoards: DailyArenaBoards;
  coachRadar: CoachRadarData;
  eventOverlay?: EventOverlay;
  calendarBanner?: string;
  rewardedArenas: number[];
  homeworkRewards: string[];
}

/** The top-level chapter fields are the active view used by the arenas and world. */
export interface UniverseState extends ChapterProgress {
  version: number;
  weekId: string;
  /** Local calendar date YYYY-MM-DD for automatic new-day board rollover */
  lastActiveDate: string;
  gems: number;
  streak: number;
  chapterProgress: Record<string, ChapterProgress>;
  completedChapters: string[];
  chapterTrophies: string[];
  unlockedPets: string[];
  activePetId: string;
  unlockedDecor: string[];
  unlockedWonders: WonderId[];
  prismBlocks: number;
  harvestGemDay: string;
  harvestGemsToday: number;
  yardStations: number[];
  blockInventory: number;
  placedBlocks: PlacedBlock[];
  savedBuilds: Partial<Record<BuildPlanId, PlacedBlock[]>>;
  vaultClaimed: boolean;
  crownEquipped: boolean;
  unlockedCrownBlocks: BuildBlockType[];
  /** Homework stations (1–5) whose Sky-Crate is waiting, unsmashed, on the plaza (permanent until smashed). */
  skyCrates: number[];
  /** Wardrobe cosmetics won from Sky-Crates, in the order they were unlocked (permanent). */
  wardrobeUnlocked: WardrobeId[];
  /** Wardrobe cosmetics Violet is wearing right now (always a subset of `wardrobeUnlocked`). */
  wardrobeEquipped: WardrobeId[];
  /** Active Builder's Wing plan: Free Build or a Ghost Blueprint (permanent, never reset weekly). */
  buildPlan: BuildPlanId;
  /** Blueprint badges earned (each paid its one-time +15 Gem Builder Bonus). */
  blueprintsCompleted: BlueprintId[];
  skyMode: SkyMode;
  skyMood: SkyMood;
  qualityTier: QualityTierSetting;
  renderDistance: RenderDistanceSetting;
  sfxMuted: boolean;
  /** Compact 256-char palette index string for 16x16 Voxel Mosaic easel */
  mosaicPixels: string;
  // --- v6 Weekly Ring (daily) ---
  /** Stations (1–5) cleared TODAY, in any order: each opens its island's Inner Spoke + outer-ring links. */
  dailyCompletedArenas: number[];
  /** Island #6's Daily Crown Chest opened today (needs 5/5 today; pours +1 Monument Day Charge). */
  dailyCrownClaimed: boolean;
  /** Islands (1–5) whose sparkling Biome Treasure was already collected today. */
  dailyBiomeTreasuresClaimed: number[];
  /** Calendar day the Gem ledger belongs to (payouts are once per key per calendar day). */
  gemLedgerDay: string;
  /** Daily payout keys already paid on `gemLedgerDay` (`station-3`, `treasure-2`, `crown`). */
  gemLedger: string[];
  // --- v6 Weekly Ring (weekly) ---
  /** Mon–Thu Weekly Monument growth: 0 = plinth + clue … 4 = Thursday Finale. */
  weeklyMonumentStage: number;
  /**
   * Calendar day (YYYY-MM-DD) the last Monument Day Charge was poured ('' = none this week).
   * At most one charge per real calendar day, however often `Start Next Day` re-locks the ring.
   */
  monumentChargeDay: string;
  /** Parent Hub monument preview / swap (null = the active cartridge's default monument). */
  weeklyMonumentId: MonumentId | null;
  /** This week's Permanent Trophy was already claimed (reset by Start New Week). */
  weeklyTrophyClaimed: boolean;
  // --- v6 permanent ---
  /** Permanent Weekly Trophies shown on the 3D Sanctuary Trophy Walk (never reset). */
  weeklyTrophies: WeeklyTrophyRecord[];
  /** Expanded Sanctuary Shop collectibles owned (permanent). */
  shopOwned: ShopCollectibleId[];
  /** Shop wearables Violet has on right now (always a subset of owned wearables). */
  shopWorn: ShopWearableId[];
  updatedAt: number;
}

export const PET_BRIDGE: Record<SanctuaryPetSpec['id'], number> = {
  pip: 0, mochi: 1, waddles: 2, luna: 3, clover: 4, sparkle: 5,
};

export const SANCTUARY_PETS = [...CARTRIDGE_2026_12_14.pets]
  .sort((a, b) => PET_BRIDGE[a.id] - PET_BRIDGE[b.id]);

export const SANCTUARY_WONDERS = [
  { id: 'rainbow_trail', name: 'Rainbow Glide Trail', cost: 450, bridge: 2, citadel: false },
  { id: 'star_aura', name: 'Golden Star-Aura', cost: 650, bridge: 3, citadel: false },
  { id: 'pet_party', name: 'Pet Party Hat / Royal Scarf', cost: 750, bridge: 4, citadel: false },
  { id: 'sky_lanterns', name: 'Sanctuary Sky Lanterns', cost: 1000, bridge: 5, citadel: false },
  { id: 'dragon_wings', name: 'Iridescent Dragon Wings Upgrade', cost: 1500, bridge: 5, citadel: true },
] as const;

export type WonderId = (typeof SANCTUARY_WONDERS)[number]['id'];
export const PRISM_VAULT = { name: 'Grand Prism Block Vault', cost: 600, blocks: 100 } as const;

export function meetsSanctuaryMilestone(state: UniverseState, bridge: number, citadel: boolean): boolean {
  if (citadel) return [1, 2, 3, 4, 5].every(id => state.completedArenas.includes(id));
  return bridge === 0 || state.completedArenas.includes(bridge);
}

export function buySanctuaryPet(state: UniverseState, id: string): UniverseState {
  const pet = SANCTUARY_PETS.find(p => p.id === id);
  if (!pet || state.unlockedPets.includes(pet.id) || state.gems < pet.cost ||
      !meetsSanctuaryMilestone(state, PET_BRIDGE[pet.id], pet.id === 'sparkle')) return state;
  return {
    ...state, gems: state.gems - pet.cost,
    unlockedPets: [...state.unlockedPets, pet.id], activePetId: pet.id,
  };
}

export function buySanctuaryWonder(state: UniverseState, id: WonderId): UniverseState {
  const wonder = SANCTUARY_WONDERS.find(w => w.id === id);
  if (!wonder || state.unlockedWonders.includes(id) || state.gems < wonder.cost ||
      !meetsSanctuaryMilestone(state, wonder.bridge, wonder.citadel)) return state;
  return { ...state, gems: state.gems - wonder.cost, unlockedWonders: [...state.unlockedWonders, id] };
}

export function buyPrismVault(state: UniverseState): UniverseState {
  if (state.gems < PRISM_VAULT.cost) return state;
  return {
    ...state,
    gems: state.gems - PRISM_VAULT.cost,
    blockInventory: state.blockInventory + PRISM_VAULT.blocks,
    prismBlocks: state.prismBlocks + PRISM_VAULT.blocks,
  };
}

export function getYardStations(state: UniverseState): number[] {
  return [...new Set([...state.yardStations, ...state.completedArenas])];
}

export const MOSAIC_PALETTE = [
  '#f8fafc', // 0 snow-white (canvas background)
  '#9333ea', // 1 frosted amethyst
  '#ec4899', // 2 rose-quartz pink
  '#f59e0b', // 3 starlight gold
  '#38bdf8', // 4 glacier ice-blue
  '#34d399', // 5 snow-mint
  '#4c1d95', // 6 deep midnight violet
  '#f472b6', // 7 sparkle pastel pink
] as const;

export function getLocalDateString(date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function createStarterMosaic(): string {
  // Cute default 16x16 amethyst crystal heart on snow background
  const rows = [
    '0000000000000000',
    '0000300000030000',
    '0002220000222000',
    '0027772002777200',
    '0271177227711720',
    '0271317777131720',
    '0271111771111720',
    '0027111111117200',
    '0002711331172000',
    '0000271111720000',
    '0000027117200000',
    '0000002772000000',
    '0000000220000000',
    '0040000000000400',
    '0444000330004440',
    '0040000000000400',
  ];
  return rows.join('');
}

export function createEmptyDailyBoards(): DailyArenaBoards {
  return {
    arena1: { soundboardTapped: [], sorterDone: false, forgeDone: false },
    arena2: { clockDone: false, coinsDone: false },
    arena3: { flashcardsDone: false, expandedDone: false, numberLineDone: false },
    arena4: { grammarDone: false, insectDone: false, movementDone: false },
    arena5: { readingDone: false, writingDone: false, easelDone: false },
  };
}

export function createEmptyCoachRadar(): CoachRadarData {
  return {
    spellingSlips: [],
    mathFactSlips: [],
    coinOrderSlips: 0,
    coinTotalSlips: 0,
    clockErrors: [],
    expandedFormSlips: 0,
  };
}

export function createDefaultState(
  weekId = ACTIVE_WEEK_ID,
  todayStr = getLocalDateString(),
): UniverseState {
  return {
    version: 1,
    weekId,
    lastActiveDate: todayStr,
    gems: 40, // Warm welcome crystal pouch
    streak: 1,
    readyCheckDone: false,
    affirmationClaimed: false,
    completedArenas: [],
    rewardedArenas: [],
    homeworkRewards: [],
    chapterProgress: {},
    completedChapters: [],
    chapterTrophies: [],
    unlockedPets: ['pip'], // Snow-Fox Pip unlocked free on day 1
    activePetId: 'pip',
    unlockedDecor: [],
    unlockedWonders: [],
    prismBlocks: 0,
    harvestGemDay: todayStr,
    harvestGemsToday: 0,
    yardStations: [],
    blockInventory: STARTER_BLOCK_INVENTORY,
    placedBlocks: [],
    savedBuilds: {},
    vaultClaimed: false,
    crownEquipped: false,
    unlockedCrownBlocks: [],
    skyCrates: [],
    wardrobeUnlocked: [],
    wardrobeEquipped: [],
    buildPlan: 'free',
    blueprintsCompleted: [],
    signOffs: { Mon: false, Tue: false, Wed: false, Thu: false },
    skyMode: 'aurora',
    skyMood: 'auto',
    qualityTier: 'auto',
    renderDistance: 8,
    sfxMuted: false,
    mosaicPixels: createStarterMosaic(),
    dailyBoards: createEmptyDailyBoards(),
    coachRadar: createEmptyCoachRadar(),
    ...createFreshDailyRing(),
    gemLedgerDay: todayStr,
    gemLedger: [],
    weeklyMonumentStage: 0,
    monumentChargeDay: '',
    weeklyMonumentId: null,
    weeklyTrophyClaimed: false,
    weeklyTrophies: [],
    shopOwned: [],
    shopWorn: [],
    updatedAt: Date.now(),
  };
}

/** Every morning all 5 biome bridges + North Crown Citadel (#6) start frosted again. */
export function createFreshDailyRing(): Pick<UniverseState, 'dailyCompletedArenas' | 'dailyCrownClaimed' | 'dailyBiomeTreasuresClaimed'> {
  return { dailyCompletedArenas: [], dailyCrownClaimed: false, dailyBiomeTreasuresClaimed: [] };
}

// ---------------------------------------------------------------------------
// v6 Weekly Ring — pure rules (shared by storage, the 3D world, the Sky-Map and the tests)
// ---------------------------------------------------------------------------

/** Outer-ring order clockwise from North: Citadel(6) → 1 → 3 → 5 → 4 → 2 → Citadel(6). */
export const RING_ISLAND_ORDER = [6, 1, 3, 5, 4, 2] as const;
export const CITADEL_ISLAND = 6;

export interface RingBridgeState {
  /** Inner Spokes: Central Sanctuary ↔ island i (index 0..4 = island 1..5). */
  readonly spokes: readonly boolean[];
  /** North spoke: Central Sanctuary ↔ North Crown Citadel (#6). */
  readonly citadelSpoke: boolean;
  /** Islands Violet may stand on today (1–5 cleared today, 6 once 5/5). */
  readonly openIslands: readonly number[];
  /** One entry per outer-ring span, in RING_ISLAND_ORDER: from → to. */
  readonly outerLinks: readonly {
    readonly from: number;
    readonly to: number;
    /** Glowing/active: either neighbour is open (Citadel links: only at 5/5). */
    readonly lit: boolean;
    /** Fully walkable end to end: both neighbours open today. */
    readonly open: boolean;
    /** Still-locked neighbours guarded by a shimmer Shore Gate at their end of the span. */
    readonly shoreGates: readonly number[];
  }[];
  readonly crownChestReady: boolean;
}

/** The 2-bridge daily unlock model: what today's cleared stations open on the hex ring. */
export function computeRingBridgeState(
  dailyCompletedArenas: readonly number[],
  dailyCrownClaimed = false,
): RingBridgeState {
  const done = new Set(dailyCompletedArenas.filter(i => Number.isInteger(i) && i >= 1 && i <= 5));
  const all = done.size === 5;
  const isOpen = (island: number): boolean => island === CITADEL_ISLAND ? all : done.has(island);
  const outerLinks = RING_ISLAND_ORDER.map((from, i) => {
    const to = RING_ISLAND_ORDER[(i + 1) % RING_ISLAND_ORDER.length];
    const citadel = from === CITADEL_ISLAND || to === CITADEL_ISLAND;
    const lit = citadel ? all : isOpen(from) || isOpen(to);
    return {
      from,
      to,
      lit,
      open: isOpen(from) && isOpen(to),
      shoreGates: lit ? [from, to].filter(n => !isOpen(n)) : [],
    };
  });
  return {
    spokes: HOMEWORK_ISLANDS.map(i => done.has(i)),
    citadelSpoke: all,
    openIslands: [...HOMEWORK_ISLANDS.filter(i => done.has(i)), ...(all ? [CITADEL_ISLAND] : [])],
    outerLinks,
    crownChestReady: all && !dailyCrownClaimed,
  };
}

/** Pays `amount` Gems once per `key` per calendar day (`state.lastActiveDate`); repeats pay 0. */
function payDailyGems(state: UniverseState, key: string, amount: number): { state: UniverseState; paid: number } {
  const day = state.lastActiveDate;
  const ledger = state.gemLedgerDay === day ? state.gemLedger : [];
  if (ledger.includes(key)) return { state: { ...state, gemLedgerDay: day, gemLedger: ledger }, paid: 0 };
  return {
    state: { ...state, gems: state.gems + amount, gemLedgerDay: day, gemLedger: [...ledger, key] },
    paid: amount,
  };
}

/** The monument the plaza is growing this week (Parent Hub swap, else the cartridge's default). */
export function resolveWeeklyMonument(state: Pick<UniverseState, 'weeklyMonumentId' | 'weekId'>): WeeklyMonumentDef {
  if (state.weeklyMonumentId) return getMonumentDef(state.weeklyMonumentId);
  return CARTRIDGES[state.weekId]?.monument ?? getMonumentDef(DEFAULT_MONUMENT_ID);
}

export interface BiomeTreasureResult {
  state: UniverseState;
  claimed: boolean;
  gems: number;
  blocks: number;
}

/** Biome Treasure crystals: one per unlocked island per day (only islands cleared today). */
export function availableBiomeTreasures(state: Pick<UniverseState, 'dailyCompletedArenas' | 'dailyBiomeTreasuresClaimed'>): number[] {
  return HOMEWORK_ISLANDS.filter(i =>
    state.dailyCompletedArenas.includes(i) && !state.dailyBiomeTreasuresClaimed.includes(i));
}

export function claimBiomeTreasure(state: UniverseState, island: number): BiomeTreasureResult {
  if (!availableBiomeTreasures(state).includes(island)) return { state, claimed: false, gems: 0, blocks: 0 };
  const paid = payDailyGems(state, `treasure-${island}`, DAILY_TREASURE_GEMS);
  // A treasure re-spawned by a same-day parent "Start Next Day" still sparkles, but pays nothing twice
  const blocks = paid.paid ? DAILY_TREASURE_BLOCKS : 0;
  return {
    state: {
      ...paid.state,
      dailyBiomeTreasuresClaimed: [...state.dailyBiomeTreasuresClaimed, island].sort((a, b) => a - b),
      blockInventory: state.blockInventory + blocks,
    },
    claimed: true,
    gems: paid.paid,
    blocks,
  };
}

export interface CrownChestResult {
  state: UniverseState;
  claimed: boolean;
  gems: number;
  blocks: number;
  /** Weekly Monument stage after this chest (unchanged when nothing was claimed). */
  stage: number;
  /** True when this chest pushed the monument to its Thursday Finale. */
  finale: boolean;
}

/**
 * Island #6's Daily Crown Chest: needs 5/5 today, once per day, +1 Monument Day Charge (max 4).
 * The charge is keyed to the real calendar day (`monumentChargeDay`), exactly like the Gem ledger:
 * a same-day `Start Next Day` re-run still opens the chest for fun but never pours a second charge,
 * so the Thursday Finale always takes 4 distinct crowned days.
 */
export function claimDailyCrownChest(state: UniverseState): CrownChestResult {
  if (!computeRingBridgeState(state.dailyCompletedArenas, state.dailyCrownClaimed).crownChestReady) {
    return { state, claimed: false, gems: 0, blocks: 0, stage: state.weeklyMonumentStage, finale: false };
  }
  const paid = payDailyGems(state, 'crown', DAILY_CROWN_GEMS);
  const today = state.lastActiveDate;
  const charged = state.monumentChargeDay !== today;
  const stage = charged ? Math.min(WEEKLY_MONUMENT_MAX_STAGE, state.weeklyMonumentStage + 1) : state.weeklyMonumentStage;
  const blocks = paid.paid ? DAILY_CROWN_BLOCKS : 0;
  return {
    state: {
      ...paid.state,
      dailyCrownClaimed: true,
      weeklyMonumentStage: stage,
      monumentChargeDay: charged ? today : state.monumentChargeDay,
      blockInventory: state.blockInventory + blocks,
    },
    claimed: true,
    gems: paid.paid,
    blocks,
    stage,
    finale: stage === WEEKLY_MONUMENT_MAX_STAGE && state.weeklyMonumentStage < WEEKLY_MONUMENT_MAX_STAGE,
  };
}

export function canClaimWeeklyTrophy(state: Pick<UniverseState, 'weeklyMonumentStage' | 'weeklyTrophyClaimed'>): boolean {
  return state.weeklyMonumentStage >= WEEKLY_MONUMENT_MAX_STAGE && !state.weeklyTrophyClaimed;
}

/** "Week of Dec 14" from a cartridge week id (falls back to the raw id). */
export function weekOfLabel(weekId: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(weekId);
  if (!m) return weekId;
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const month = months[Number(m[2]) - 1];
  return month ? `Week of ${month} ${Number(m[3])}` : weekId;
}

/** Victory plaque on a Trophy Walk pedestal. */
export function trophyPlaque(trophy: WeeklyTrophyRecord): string {
  return `${trophy.trophyName} · ${weekOfLabel(trophy.weekId)} · 4/4 Days!`;
}

export interface WeeklyTrophyResult {
  state: UniverseState;
  claimed: boolean;
  trophy: WeeklyTrophyRecord | null;
}

/** Thursday Finale reward: one Permanent Miniature 3D Voxel Trophy for the Sanctuary Trophy Walk. */
export function claimWeeklyTrophy(state: UniverseState, today = state.lastActiveDate): WeeklyTrophyResult {
  if (!canClaimWeeklyTrophy(state)) return { state, claimed: false, trophy: null };
  // Permanent means permanent: an earned trophy is never evicted to make room for a new one
  if (state.weeklyTrophies.length >= MAX_WEEKLY_TROPHIES) return { state, claimed: false, trophy: null };
  const def = resolveWeeklyMonument(state);
  const trophy: WeeklyTrophyRecord = {
    weekId: state.weekId,
    monumentId: def.monumentId,
    trophyName: def.trophyName,
    completedDate: today,
  };
  return {
    state: {
      ...state,
      weeklyTrophyClaimed: true,
      weeklyTrophies: [...state.weeklyTrophies, trophy],
    },
    claimed: true,
    trophy,
  };
}

/** Parent Hub Weekly Monument / Theme Switcher (keeps the stage, so a swap previews live). */
export function setWeeklyMonument(state: UniverseState, id: MonumentId | null): UniverseState {
  const next = id && isMonumentId(id) ? id : null;
  return next === state.weeklyMonumentId ? state : { ...state, weeklyMonumentId: next };
}

/** Buy an expanded Sanctuary Shop collectible (wearables are put on straight away). */
export function buyShopCollectible(state: UniverseState, id: ShopCollectibleId): UniverseState {
  const item = SHOP_COLLECTIBLES.find(i => i.id === id);
  if (!item || state.shopOwned.includes(item.id) || state.gems < item.cost) return state;
  return {
    ...state,
    gems: state.gems - item.cost,
    shopOwned: [...state.shopOwned, item.id],
    shopWorn: isShopWearableId(item.id)
      ? SHOP_WEARABLE_IDS.filter(w => w === item.id || state.shopWorn.includes(w))
      : state.shopWorn,
  };
}

/** Put an owned shop wearable on or take it off. */
export function toggleShopWearable(state: UniverseState, id: ShopWearableId): UniverseState {
  if (!isShopWearableId(id) || !state.shopOwned.includes(id)) return state;
  const wearing = state.shopWorn.includes(id);
  return {
    ...state,
    shopWorn: wearing
      ? state.shopWorn.filter(w => w !== id)
      : SHOP_WEARABLE_IDS.filter(w => w === id || state.shopWorn.includes(w)),
  };
}

export function claimVault(state: UniverseState): UniverseState {
  if (state.vaultClaimed || ![1, 2, 3, 4, 5].every(i => state.completedArenas.includes(i))) return state;
  return { ...state, vaultClaimed: true, crownEquipped: true, unlockedCrownBlocks: [...CROWN_BLOCKS] };
}

export function isWardrobeId(v: unknown): v is WardrobeId {
  return (WARDROBE_ORDER as readonly unknown[]).includes(v);
}

export function isSkyMood(v: unknown): v is SkyMood {
  return (SKY_MOODS as readonly unknown[]).includes(v);
}

/** The next cosmetic a Sky-Crate will unlock (fixed order), or null once the wardrobe is complete. */
export function nextWardrobeUnlock(state: Pick<UniverseState, 'wardrobeUnlocked'>): WardrobeId | null {
  return WARDROBE_ORDER.find(id => !state.wardrobeUnlocked.includes(id)) ?? null;
}

export interface SkyCrateSmashResult {
  state: UniverseState;
  smashed: boolean;
  /** Wardrobe cosmetic this crate unlocked (auto-equipped), or null when the wardrobe was already full. */
  unlocked: WardrobeId | null;
  gems: number;
  blocks: number;
}

/**
 * Violet's pickaxe broke a waiting Sky-Crate: remove it, bank the Gems + bonus blocks and unlock
 * (and put on) the next Wardrobe cosmetic. A crate that is not waiting changes nothing, so a
 * replayed or forged smash can never pay twice.
 */
export function smashSkyCrate(state: UniverseState, arena: number): SkyCrateSmashResult {
  if (!state.skyCrates.includes(arena)) return { state, smashed: false, unlocked: null, gems: 0, blocks: 0 };
  const unlocked = nextWardrobeUnlock(state);
  return {
    state: {
      ...state,
      skyCrates: state.skyCrates.filter(a => a !== arena),
      gems: state.gems + SKY_CRATE_GEMS,
      blockInventory: state.blockInventory + SKY_CRATE_BLOCKS,
      wardrobeUnlocked: unlocked ? [...state.wardrobeUnlocked, unlocked] : state.wardrobeUnlocked,
      wardrobeEquipped: unlocked ? [...state.wardrobeEquipped, unlocked] : state.wardrobeEquipped,
    },
    smashed: true,
    unlocked,
    gems: SKY_CRATE_GEMS,
    blocks: SKY_CRATE_BLOCKS,
  };
}

/** Put an unlocked cosmetic on or take it off. Locked cosmetics cannot be worn. */
export function toggleWardrobe(state: UniverseState, id: WardrobeId): UniverseState {
  if (!state.wardrobeUnlocked.includes(id)) return state;
  const wearing = state.wardrobeEquipped.includes(id);
  return {
    ...state,
    wardrobeEquipped: wearing
      ? state.wardrobeEquipped.filter(w => w !== id)
      : WARDROBE_ORDER.filter(w => w === id || state.wardrobeEquipped.includes(w)),
  };
}

/** The Day / Aurora base a Sky Mood runs on (Auto keeps whatever the sky toggle last chose). */
export function skyModeForMood(mood: SkyMood, current: SkyMode): SkyMode {
  return mood === 'auto' ? current : mood === 'golden' ? 'day' : 'aurora';
}

/** Pick a Sky Mood in Settings → System. */
export function applySkyMood(state: UniverseState, mood: SkyMood): UniverseState {
  return { ...state, skyMood: mood, skyMode: skyModeForMood(mood, state.skyMode) };
}

/** The HUD Day / Aurora toggle: flips the base sky and hands the mood back to Auto. */
export function toggleSkyMode(state: UniverseState): UniverseState {
  return { ...state, skyMode: state.skyMode === 'aurora' ? 'day' : 'aurora', skyMood: 'auto' };
}

// Inactive decks retain their own blocks. Inventory is shared and only mining refunds it.
export function switchDeck(state: UniverseState, plan: BuildPlanId): UniverseState {
  if (plan === state.buildPlan) return state;
  const savedBuilds = { ...state.savedBuilds, [state.buildPlan]: state.placedBlocks };
  const placedBlocks = savedBuilds[plan] ?? [];
  delete savedBuilds[plan];
  return { ...state, buildPlan: plan, placedBlocks, savedBuilds };
}

export function enterBuilder(state: UniverseState): UniverseState {
  const next = BLUEPRINT_IDS.find(id => !state.blueprintsCompleted.includes(id));
  return next && !state.placedBlocks.length ? switchDeck(state, next) : state;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function sanitizeBoundedInt(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.max(min, Math.min(max, Math.round(value)));
}

const SAFE_WORD_RE = /^[a-zA-Z][a-zA-Z\s'-]{0,31}$/;
const SAFE_MATH_PROMPT_RE = /^[0-9\s+\-×÷=()?]{1,32}$/;
const SAFE_CLOCK_TARGET_RE = /^[0-9:\sAPMapm-]{1,32}$/;
const SAFE_ID_RE = /^[a-z0-9_-]{1,32}$/i;
const SAFE_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const SAFE_TROPHY_RE = /^[a-zA-Z0-9\s'-]{1,48}$/;
const VALID_BLOCK_SET = new Set<string>(BUILD_BLOCK_IDS);
// Keep the cookie's material order stable when extending the build palette.
const COOKIE_BLOCK_TYPES = [
  'amethyst', 'rose_glow', 'snow_pine', 'starlight_gold', 'crystal_glass', 'fairy_lantern',
  'pink_heart', 'rainbow_prism', 'star_bounce', 'chime_note', 'crackling_hearth', 'cozy_pet_bed',
] as const satisfies readonly BuildBlockType[];
const COOKIE_BLOCK_DIGITS = '0123456789abcdefghijklmnopqrstuv';

function packCookieDeck(blocks: readonly PlacedBlock[]): string {
  return sanitizePlacedBlocks(blocks).map(({ x, y, z, type, grid, prism }) =>
    COOKIE_BLOCK_DIGITS[x + GRID_MARGIN] + COOKIE_BLOCK_DIGITS[y] + COOKIE_BLOCK_DIGITS[z + GRID_MARGIN] +
    COOKIE_BLOCK_DIGITS[COOKIE_BLOCK_TYPES.indexOf(type)] + (grid ? (prism ? '3' : '1') : (prism ? '2' : '0')),
  ).join('');
}

function unpackCookieDeck(raw: unknown): unknown[] | undefined {
  if (typeof raw !== 'string' || !/^(?:[0-9a-v]{4}[0-3])*$/.test(raw)) return undefined;
  const blocks: unknown[] = [];
  for (let at = 0; at < raw.length && blocks.length < MAX_PLACED_BLOCKS; at += 5) {
    const flags = Number(raw[at + 4]);
    blocks.push({
      x: COOKIE_BLOCK_DIGITS.indexOf(raw[at]) - GRID_MARGIN,
      y: COOKIE_BLOCK_DIGITS.indexOf(raw[at + 1]),
      z: COOKIE_BLOCK_DIGITS.indexOf(raw[at + 2]) - GRID_MARGIN,
      type: COOKIE_BLOCK_TYPES[COOKIE_BLOCK_DIGITS.indexOf(raw[at + 3])],
      grid: flags & 1 ? 'meadow' : undefined,
      prism: Boolean(flags & 2),
    });
  }
  return blocks;
}

function sanitizePlacedBlocks(raw: unknown): PlacedBlock[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: PlacedBlock[] = [];
  for (const item of raw) {
    if (out.length >= MAX_PLACED_BLOCKS) break;
    if (!isRecord(item)) continue;
    const { x, y, z, type } = item;
    if (
      typeof x !== 'number' ||
      typeof y !== 'number' ||
      typeof z !== 'number' ||
      !Number.isInteger(x) ||
      !Number.isInteger(y) ||
      !Number.isInteger(z)
    ) {
      continue;
    }
    if (!inBuildBounds(x, y, z, item.grid === 'meadow')) {
      continue;
    }
    if (typeof type !== 'string' || !VALID_BLOCK_SET.has(type)) continue;
    const key = `${x},${y},${z}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      x, y, z, type: type as BuildBlockType,
      ...(item.grid === 'meadow' && { grid: 'meadow' as const }),
      ...(item.prism === true && isPrismMaterial(type) && { prism: true as const }),
    });
  }
  return out;
}

function sanitizeSpellingSlips(raw: unknown): SpellingSlipRecord[] {
  if (!Array.isArray(raw)) return [];
  const out: SpellingSlipRecord[] = [];
  for (const item of raw) {
    if (out.length >= 20) break;
    if (!isRecord(item) || typeof item.word !== 'string') continue;
    const word = item.word.trim();
    if (!SAFE_WORD_RE.test(word)) continue;
    if (item.pattern !== 'au' && item.pattern !== 'aw' && item.pattern !== 'augh') continue;
    if (typeof item.cVsKSlip !== 'boolean') continue;
    if (typeof item.count !== 'number' || !Number.isFinite(item.count) || item.count < 1) continue;
    out.push({
      word,
      pattern: item.pattern,
      cVsKSlip: item.cVsKSlip,
      count: sanitizeBoundedInt(item.count, 1, 999, 1),
    });
  }
  return out;
}

function sanitizeMathFactSlips(raw: unknown): MathFactSlipRecord[] {
  if (!Array.isArray(raw)) return [];
  const out: MathFactSlipRecord[] = [];
  for (const item of raw) {
    if (out.length >= 20) break;
    if (!isRecord(item) || typeof item.prompt !== 'string') continue;
    const prompt = item.prompt.trim();
    if (!SAFE_MATH_PROMPT_RE.test(prompt)) continue;
    if (typeof item.answer !== 'number' || !Number.isFinite(item.answer)) continue;
    if (typeof item.count !== 'number' || !Number.isFinite(item.count) || item.count < 1) continue;
    out.push({
      prompt,
      answer: sanitizeBoundedInt(item.answer, -999, 9999, 0),
      count: sanitizeBoundedInt(item.count, 1, 999, 1),
    });
  }
  return out;
}

function sanitizeClockErrors(raw: unknown): ClockSlipRecord[] {
  if (!Array.isArray(raw)) return [];
  const out: ClockSlipRecord[] = [];
  for (const item of raw) {
    if (out.length >= 20) break;
    if (!isRecord(item) || typeof item.target !== 'string') continue;
    const target = item.target.trim();
    if (!SAFE_CLOCK_TARGET_RE.test(target)) continue;
    if (
      item.type !== 'read' &&
      item.type !== 'set' &&
      item.type !== 'ampm' &&
      item.type !== 'story'
    ) {
      continue;
    }
    if (typeof item.count !== 'number' || !Number.isFinite(item.count) || item.count < 1) continue;
    out.push({
      target,
      type: item.type,
      count: sanitizeBoundedInt(item.count, 1, 999, 1),
    });
  }
  return out;
}

function sanitizeStations(raw: unknown): number[] {
  return Array.isArray(raw)
    ? [...new Set(raw.filter((n): n is number => Number.isInteger(n) && n >= 1 && n <= 5))].sort((a, b) => a - b)
    : [];
}

function sanitizeChapterProgress(raw: unknown): ChapterProgress {
  const r = (isRecord(raw) ? raw : {}) as Partial<ChapterProgress>;
  const completedArenas = sanitizeStations(r.completedArenas);
  const rewardedArenas = [...new Set([...sanitizeStations(r.rewardedArenas), ...completedArenas])];
  const homeworkRewards = Array.isArray(r.homeworkRewards)
    ? [...new Set(r.homeworkRewards.filter(id => typeof id === 'string' && /^[a-f0-9]{8}$/.test(id)))]
    : [];

  const signOffs: Record<SignOffDay, boolean> = {
    Mon: Boolean(r.signOffs?.Mon),
    Tue: Boolean(r.signOffs?.Tue),
    Wed: Boolean(r.signOffs?.Wed),
    Thu: Boolean(r.signOffs?.Thu),
  };

  const db = isRecord(r.dailyBoards) ? (r.dailyBoards as Partial<DailyArenaBoards>) : undefined;
  const dailyBoards: DailyArenaBoards = {
    arena1: {
      soundboardTapped: Array.isArray(db?.arena1?.soundboardTapped)
        ? Array.from(
            new Set(
              db.arena1.soundboardTapped
                .filter((w): w is string => typeof w === 'string' && SAFE_WORD_RE.test(w.trim()))
                .map((w) => w.trim()),
            ),
          ).slice(0, 40)
        : [],
      sorterDone: Boolean(db?.arena1?.sorterDone),
      forgeDone: Boolean(db?.arena1?.forgeDone),
    },
    arena2: {
      clockDone: Boolean(db?.arena2?.clockDone),
      coinsDone: Boolean(db?.arena2?.coinsDone),
    },
    arena3: {
      flashcardsDone: Boolean(db?.arena3?.flashcardsDone),
      expandedDone: Boolean(db?.arena3?.expandedDone),
      numberLineDone: Boolean(db?.arena3?.numberLineDone),
    },
    arena4: {
      grammarDone: Boolean(db?.arena4?.grammarDone),
      insectDone: Boolean(db?.arena4?.insectDone),
      movementDone: Boolean(db?.arena4?.movementDone),
    },
    arena5: {
      readingDone: Boolean(db?.arena5?.readingDone),
      writingDone: Boolean(db?.arena5?.writingDone),
      easelDone: Boolean(db?.arena5?.easelDone),
    },
  };

  const cr = isRecord(r.coachRadar) ? (r.coachRadar as Partial<CoachRadarData>) : undefined;
  const coachRadar: CoachRadarData = {
    spellingSlips: sanitizeSpellingSlips(cr?.spellingSlips),
    mathFactSlips: sanitizeMathFactSlips(cr?.mathFactSlips),
    coinOrderSlips: sanitizeBoundedInt(cr?.coinOrderSlips, 0, 999, 0),
    coinTotalSlips: sanitizeBoundedInt(cr?.coinTotalSlips, 0, 999, 0),
    clockErrors: sanitizeClockErrors(cr?.clockErrors),
    expandedFormSlips: sanitizeBoundedInt(cr?.expandedFormSlips, 0, 999, 0),
  };

  return {
    completedArenas, rewardedArenas, homeworkRewards, signOffs, dailyBoards, coachRadar,
    readyCheckDone: Boolean(r.readyCheckDone),
    affirmationClaimed: Boolean(r.affirmationClaimed),
    eventOverlay: isEventOverlay(r.eventOverlay) ? r.eventOverlay : undefined,
    calendarBanner: typeof r.calendarBanner === 'string' && SAFE_TROPHY_RE.test(r.calendarBanner.trim())
      ? r.calendarBanner.trim() : undefined,
  };
}

function chapterSnapshot(state: ChapterProgress): ChapterProgress {
  const { completedArenas, rewardedArenas, homeworkRewards, signOffs, dailyBoards, coachRadar,
    readyCheckDone, affirmationClaimed, eventOverlay, calendarBanner } = state;
  return { completedArenas, rewardedArenas, homeworkRewards, signOffs, dailyBoards, coachRadar,
    readyCheckDone, affirmationClaimed, eventOverlay, calendarBanner };
}

function archiveActiveChapter(state: UniverseState): UniverseState {
  const rewardedArenas = sanitizeStations([...state.rewardedArenas, ...state.completedArenas]);
  return {
    ...state,
    rewardedArenas,
    chapterProgress: { ...state.chapterProgress, [state.weekId]: chapterSnapshot({ ...state, rewardedArenas }) },
    yardStations: getYardStations(state),
  };
}

export function sanitizeState(raw: unknown): UniverseState {
  const base = createDefaultState();
  if (!isRecord(raw)) return base;
  const r = raw as Partial<UniverseState>;
  const ids = (values: unknown): string[] => Array.isArray(values)
    ? [...new Set(values.filter((id): id is string => typeof id === 'string' && SAFE_ID_RE.test(id)))]
    : [];
  const completedChapters = ids(r.completedChapters);
  const chapterTrophies = Array.isArray(r.chapterTrophies)
    ? [...new Set(r.chapterTrophies
        .filter((t): t is string => typeof t === 'string' && SAFE_TROPHY_RE.test(t.trim()))
        .map(t => t.trim()))]
    : [];
  const unlockedPets = [...new Set(['pip', ...ids(r.unlockedPets)])];
  const unlockedDecor = ids(r.unlockedDecor);
  const unlockedWonders = SANCTUARY_WONDERS.filter(w =>
    Array.isArray(r.unlockedWonders) && r.unlockedWonders.includes(w.id)).map(w => w.id);
  const mosaic = typeof r.mosaicPixels === 'string' && /^[0-7]{256}$/.test(r.mosaicPixels)
    ? r.mosaicPixels : base.mosaicPixels;
  const weekId = typeof r.weekId === 'string' && SAFE_ID_RE.test(r.weekId) ? r.weekId : base.weekId;
  const chapterProgress: UniverseState['chapterProgress'] = Object.assign(Object.create(null),
    Object.fromEntries(Object.entries(isRecord(r.chapterProgress) ? r.chapterProgress : {})
    .filter(([id, progress]) => SAFE_ID_RE.test(id) && isRecord(progress))
    .map(([id, progress]) => [id, sanitizeChapterProgress(progress)])));
  for (const id of completedChapters) {
    if (id !== weekId && !Object.hasOwn(chapterProgress, id)) {
      chapterProgress[id] = sanitizeChapterProgress({ completedArenas: [1, 2, 3, 4, 5] });
    }
  }
  const activeProgress = sanitizeChapterProgress(Object.hasOwn(r, 'completedArenas') ? r : chapterProgress[weekId] ?? r);
  const yardStations = sanitizeStations([
    ...sanitizeStations(r.yardStations), ...activeProgress.rewardedArenas,
    ...Object.values(chapterProgress).flatMap(p => p.rewardedArenas),
    ...(completedChapters.length ? [1, 2, 3, 4, 5] : []),
  ]);

  const qualityTier: QualityTierSetting =
    r.qualityTier === 'ultra-4k' ||
    r.qualityTier === 'tablet-cozy' ||
    r.qualityTier === '2d-safe' ||
    r.qualityTier === 'auto'
      ? r.qualityTier
      : 'auto';

  const renderDistance: RenderDistanceSetting =
    r.renderDistance === 4 || r.renderDistance === 8 || r.renderDistance === 16
      ? r.renderDistance
      : 8;

  const skyMood: SkyMood = isSkyMood(r.skyMood) ? r.skyMood : 'auto';
  // A pinned mood always runs on its own base sky, whatever a hand-edited save claims
  const skyMode: SkyMode = skyModeForMood(skyMood, r.skyMode === 'day' || r.skyMode === 'aurora' ? r.skyMode : 'aurora');
  const skyCrates = Array.isArray(r.skyCrates)
    ? Array.from(new Set(r.skyCrates.filter((a): a is number => Number.isInteger(a) && a >= 1 && a <= 5))).sort((a, b) => a - b)
    : [];
  const wardrobeRaw = Array.isArray(r.wardrobeUnlocked) ? r.wardrobeUnlocked.filter(isWardrobeId) : [];
  const wardrobeUnlocked = Array.from(new Set(wardrobeRaw));
  const wardrobeEquipped = WARDROBE_ORDER.filter(id =>
    wardrobeUnlocked.includes(id) && Array.isArray(r.wardrobeEquipped) && r.wardrobeEquipped.includes(id));

  const lastActiveDate =
    typeof r.lastActiveDate === 'string' && SAFE_DATE_RE.test(r.lastActiveDate)
      ? r.lastActiveDate
      : base.lastActiveDate;

  const vaultClaimed = r.vaultClaimed === true;
  const blockInventory = sanitizeBoundedInt(r.blockInventory, 0, Number.MAX_SAFE_INTEGER, STARTER_BLOCK_INVENTORY);
  const cleanDeck = (raw: unknown) => sanitizePlacedBlocks(raw).filter(b =>
    vaultClaimed || !CROWN_BLOCKS.some(id => id === b.type));
  const buildPlan = isBuildPlanId(r.buildPlan) ? r.buildPlan : 'free';
  const savedBuilds: UniverseState['savedBuilds'] = {};
  const packedDecks = isRecord(raw.cookieDecks) ? raw.cookieDecks : {};
  for (const id of ['free', ...BLUEPRINT_IDS] as const) {
    const saved = r.savedBuilds?.[id] ?? unpackCookieDeck(packedDecks[id]);
    if (id !== buildPlan && Array.isArray(saved)) savedBuilds[id] = cleanDeck(saved);
  }
  // v6 Weekly Ring: a treasure can only have been claimed on an island cleared today, and the
  // Crown Chest only after a full 5/5 day.
  const dailyCompletedArenas = sanitizeStations(r.dailyCompletedArenas);
  const dailyBiomeTreasuresClaimed = sanitizeStations(r.dailyBiomeTreasuresClaimed)
    .filter(i => dailyCompletedArenas.includes(i));
  const dailyCrownClaimed = r.dailyCrownClaimed === true && dailyCompletedArenas.length === 5;
  const gemLedgerDay = typeof r.gemLedgerDay === 'string' && SAFE_DATE_RE.test(r.gemLedgerDay) ? r.gemLedgerDay : lastActiveDate;
  const gemLedger = Array.isArray(r.gemLedger)
    ? [...new Set(r.gemLedger.filter((k): k is string => typeof k === 'string' && /^(?:station-[1-5]|treasure-[1-5]|crown)$/.test(k)))]
    : [];
  const weeklyTrophies: WeeklyTrophyRecord[] = Array.isArray(r.weeklyTrophies)
    ? r.weeklyTrophies.filter(isRecord).flatMap((t): WeeklyTrophyRecord[] => {
        const name = typeof t.trophyName === 'string' ? t.trophyName.trim() : '';
        if (typeof t.weekId !== 'string' || !SAFE_ID_RE.test(t.weekId) || !isMonumentId(t.monumentId) ||
            !SAFE_TROPHY_RE.test(name) || typeof t.completedDate !== 'string' || !SAFE_DATE_RE.test(t.completedDate)) return [];
        return [{ weekId: t.weekId, monumentId: t.monumentId, trophyName: name, completedDate: t.completedDate }];
      }).slice(0, MAX_WEEKLY_TROPHIES) // forged oversize lists only: the earliest (real) trophies always survive
    : [];
  const monumentChargeDay = typeof r.monumentChargeDay === 'string' && SAFE_DATE_RE.test(r.monumentChargeDay)
    ? r.monumentChargeDay : '';
  const shopOwned = Array.isArray(r.shopOwned)
    ? SHOP_COLLECTIBLES.map(i => i.id).filter(id => (r.shopOwned as unknown[]).includes(id))
    : [];
  const shopWorn = Array.isArray(r.shopWorn)
    ? SHOP_WEARABLE_IDS.filter(id => shopOwned.includes(id) && (r.shopWorn as unknown[]).includes(id))
    : [];
  return archiveActiveChapter({
    ...activeProgress,
    version: 1,
    weekId,
    chapterProgress,
    lastActiveDate,
    gems:
      typeof r.gems === 'number' && Number.isFinite(r.gems) ? Math.max(0, Math.round(r.gems)) : base.gems,
    streak:
      typeof r.streak === 'number' && Number.isFinite(r.streak)
        ? Math.max(1, Math.round(r.streak))
        : base.streak,
    completedChapters,
    chapterTrophies,
    unlockedPets,
    activePetId:
      typeof r.activePetId === 'string' && unlockedPets.includes(r.activePetId)
        ? r.activePetId
        : 'pip',
    unlockedDecor,
    unlockedWonders,
    prismBlocks: sanitizeBoundedInt(r.prismBlocks, 0, blockInventory, 0),
    harvestGemDay: typeof r.harvestGemDay === 'string' && SAFE_DATE_RE.test(r.harvestGemDay)
      ? r.harvestGemDay : lastActiveDate,
    harvestGemsToday: sanitizeBoundedInt(r.harvestGemsToday, 0, DAILY_HARVEST_GEM_LIMIT, 0),
    yardStations,
    blockInventory,
    placedBlocks: cleanDeck(r.placedBlocks ?? unpackCookieDeck(packedDecks[buildPlan])),
    savedBuilds,
    vaultClaimed,
    crownEquipped: vaultClaimed && r.crownEquipped !== false,
    unlockedCrownBlocks: vaultClaimed ? [...CROWN_BLOCKS] : [],
    skyCrates,
    wardrobeUnlocked,
    wardrobeEquipped,
    buildPlan,
    blueprintsCompleted: Array.isArray(r.blueprintsCompleted)
      ? Array.from(new Set(r.blueprintsCompleted.filter(isBlueprintId)))
      : [],
    skyMode,
    skyMood,
    qualityTier,
    renderDistance,
    sfxMuted: Boolean(r.sfxMuted),
    mosaicPixels: mosaic,
    dailyCompletedArenas,
    dailyCrownClaimed,
    dailyBiomeTreasuresClaimed,
    gemLedgerDay,
    gemLedger,
    weeklyMonumentStage: sanitizeBoundedInt(r.weeklyMonumentStage, 0, WEEKLY_MONUMENT_MAX_STAGE, 0),
    monumentChargeDay,
    weeklyMonumentId: isMonumentId(r.weeklyMonumentId) ? r.weeklyMonumentId : null,
    weeklyTrophyClaimed: r.weeklyTrophyClaimed === true,
    weeklyTrophies,
    shopOwned,
    shopWorn,
    updatedAt:
      typeof r.updatedAt === 'number' && Number.isFinite(r.updatedAt) && r.updatedAt > 0
        ? r.updatedAt
        : Date.now(),
  });
}

/**
 * Automatic Calendar-Day Rollover (Path A Silent Persistence):
 * When local date changes (lastActiveDate !== today), rolls daily practice boards
 * cleanly while preserving ALL permanent progression forever:
 * Gems, Unlocked Pets, Decor, Block Inventory, Placed 3D Builds, Mosaic,
 * Arena Stars, Completed Chapters, Trophies, Coach Radar, and Sign-Offs.
 */
export function applyCalendarDayRollover(
  state: UniverseState,
  todayStr = getLocalDateString(),
): UniverseState {
  if (state.lastActiveDate === todayStr) {
    return state;
  }
  return {
    ...state,
    lastActiveDate: todayStr,
    readyCheckDone: false,
    affirmationClaimed: false,
    dailyBoards: createEmptyDailyBoards(),
    // v6 Weekly Ring: a new morning re-frosts every bridge + the Citadel and respawns the treasures
    // (Weekly Monument stage, Trophies, Gems, Pets, Wardrobe, Shop Decor and builds all stay)
    ...createFreshDailyRing(),
    streak: state.streak + 1,
    updatedAt: Date.now(),
  };
}

/**
 * Start Next Day (Re-Lock Bridges) — the parent's manual new-morning button: clears daily exercise
 * boards & ready-check and re-freezes today's bridges / Crown Chest / Biome Treasures while KEEPING
 * permanent Gems, Unlocked Pets/Decor, Block Inventory, Placed Builds, Mosaic Art, Arena Stars,
 * Weekly Monument progress, Weekly Trophies, Shop collectibles, Mon-Thu Sign-Offs, and Coach Radar.
 * Gem payouts stay keyed to the real calendar day, so a same-day re-run can never farm Gems.
 */
export function applyResetDaily(
  state: UniverseState,
  todayStr = getLocalDateString(),
): UniverseState {
  return {
    ...state,
    lastActiveDate: todayStr,
    readyCheckDone: false,
    affirmationClaimed: false,
    dailyBoards: createEmptyDailyBoards(),
    ...createFreshDailyRing(),
    streak: state.streak + 1,
    updatedAt: Date.now(),
  };
}

/** Alias used by the Parent Hub's `Start Next Day (Re-Lock Bridges)` button. */
export const applyStartNextDay = applyResetDaily;

/**
 * Full Weekly / Chapter Reset clears weekly stars, sign-offs, radar, and daily boards,
 * and advances weekId to the currently active published cartridge
 * while STILL preserving permanent Sanctuary progression (Gems, Pets, Decor, Blocks, Builds, Mosaic, Trophies).
 */
export function applyFullWeeklyReset(
  state: UniverseState,
  activeWeekId = ACTIVE_WEEK_ID,
  todayStr = getLocalDateString(),
): UniverseState {
  const active = state.weekId === activeWeekId
    ? archiveActiveChapter(state)
    : migrateStateToActiveWeek(state, activeWeekId, todayStr);
  return archiveActiveChapter({
    ...active,
    lastActiveDate: todayStr,
    readyCheckDone: false,
    affirmationClaimed: false,
    completedArenas: [],
    signOffs: { Mon: false, Tue: false, Wed: false, Thu: false },
    dailyBoards: createEmptyDailyBoards(),
    coachRadar: createEmptyCoachRadar(),
    // v6: a fresh week re-plants the Monument plinth and re-frosts today's ring; Weekly Trophies,
    // Gems, Pets, Wardrobe, Shop collectibles and builds are untouched
    ...createFreshDailyRing(),
    weeklyMonumentStage: 0,
    // The fresh board may take today's charge; the reset to Stage 0 means re-pressing gains nothing
    monumentChargeDay: '',
    weeklyTrophyClaimed: false,
    updatedAt: Date.now(),
  });
}

/** `Start New Week (Reset Monument Board)` in the Parent Hub. */
export const applyStartNewWeek = applyFullWeeklyReset;

/**
 * Save the departing chapter and restore the destination's weekly state.
 * Normal day rollover still refreshes daily practice for the active chapter on boot.
 */
export function migrateStateToActiveWeek(
  state: UniverseState,
  activeWeekId = ACTIVE_WEEK_ID,
  todayStr = getLocalDateString(),
): UniverseState {
  if (state.weekId === activeWeekId) {
    return state;
  }
  const archived = archiveActiveChapter(state);
  const progress = Object.hasOwn(archived.chapterProgress, activeWeekId)
    ? archived.chapterProgress[activeWeekId]
    : sanitizeChapterProgress(undefined);
  return archiveActiveChapter({
    ...archived,
    ...progress,
    // A save from an earlier day never carries its unlocked bridges / unopened Crown Chest into today
    ...(state.lastActiveDate === todayStr ? {} : createFreshDailyRing()),
    weekId: activeWeekId,
    lastActiveDate: todayStr,
    updatedAt: Date.now(),
  });
}

/**
 * Parent Hub backup restore: line an imported save up with today and the active cartridge exactly
 * like a boot would. A backup from another day gets the calendar rollover first (bridges re-frosted,
 * Crown Chest + Biome Treasures reset, Weekly Monument / Trophies / Gems kept), so restoring
 * yesterday's 5/5 save can never re-open yesterday's ring or its unclaimed Crown Chest today.
 */
export function alignRestoredState(
  imported: UniverseState,
  activeWeekId = ACTIVE_WEEK_ID,
  todayStr = getLocalDateString(),
): UniverseState {
  const rolled = applyCalendarDayRollover(imported, todayStr);
  return rolled.weekId === activeWeekId ? rolled : migrateStateToActiveWeek(rolled, activeWeekId, todayStr);
}

export function resetAdventure(state: UniverseState): UniverseState {
  return {
    ...createDefaultState(state.weekId),
    qualityTier: state.qualityTier,
    renderDistance: state.renderDistance,
    sfxMuted: state.sfxMuted,
    skyMode: state.skyMode,
    skyMood: state.skyMood,
  };
}

/** Awards a lesson objective once per cartridge, across remounts and practice resets. */
export function awardHomeworkGems(state: UniverseState, amount: number, objective: string): UniverseState {
  let hash = 0x811c9dc5;
  for (let i = 0; i < objective.length; i++) {
    hash = Math.imul(hash ^ objective.charCodeAt(i), 0x01000193);
  }
  const id = (hash >>> 0).toString(16).padStart(8, '0');
  if (state.homeworkRewards.includes(id)) return state;
  return { ...state, gems: state.gems + amount, homeworkRewards: [...state.homeworkRewards, id] };
}

export interface ArenaStageStatus {
  complete: boolean;
  missingStages: string[];
}

export function getArenaStageStatus(
  state: UniverseState,
  arenaIndex: number,
  requiredSpellingWords?: readonly string[],
): ArenaStageStatus {
  const db = state.dailyBoards;
  switch (arenaIndex) {
    case 1: {
      const tapped = new Set(db.arena1.soundboardTapped);
      const stageADone = requiredSpellingWords
        ? requiredSpellingWords.every((w) => tapped.has(w))
        : tapped.size >= 10;
      const missing: string[] = [];
      if (!stageADone) missing.push('Arm-Tap Soundboard');
      if (!db.arena1.sorterDone) missing.push('3-Crystal Ore Sorter');
      if (!db.arena1.forgeDone) missing.push('Cold Keyboard Boss Forge');
      return { complete: missing.length === 0, missingStages: missing };
    }
    case 2: {
      const missing: string[] = [];
      if (!db.arena2.clockDone) missing.push('Frost-Clocktower');
      if (!db.arena2.coinsDone) missing.push('Snow-Village Coin Checkout');
      return { complete: missing.length === 0, missingStages: missing };
    }
    case 3: {
      const missing: string[] = [];
      if (!db.arena3.flashcardsDone) missing.push('+6 Challenger Deck');
      if (!db.arena3.expandedDone) missing.push('Block-Shatter Expanded Form');
      if (!db.arena3.numberLineDone) missing.push('Open Number Line Stories');
      return { complete: missing.length === 0, missingStages: missing };
    }
    case 4: {
      const missing: string[] = [];
      if (!db.arena4.grammarDone) missing.push('Grammar Block-Bridge');
      if (!db.arena4.insectDone) missing.push('Insect Builder & Bouncer');
      if (!db.arena4.movementDone) missing.push('Movement Break');
      return { complete: missing.length === 0, missingStages: missing };
    }
    case 5: {
      const missing: string[] = [];
      if (!db.arena5.readingDone) missing.push('Live-Pet Reading Stage');
      if (!db.arena5.writingDone) missing.push('Opinion & Narrative');
      if (!db.arena5.easelDone) missing.push('Live 3D Voxel Easel');
      return { complete: missing.length === 0, missingStages: missing };
    }
    default:
      return { complete: false, missingStages: ['Invalid Arena'] };
  }
}

export interface AwardArenaStarResult {
  state: UniverseState;
  eligible: boolean;
  newlyAwarded: boolean;
  missingStages: string[];
}

export function tryAwardArenaStar(
  state: UniverseState,
  arenaIndex: number,
  requiredSpellingWords?: readonly string[],
): AwardArenaStarResult {
  if (!Number.isInteger(arenaIndex) || arenaIndex < 1 || arenaIndex > 5) {
    return { state, eligible: false, newlyAwarded: false, missingStages: ['Invalid Arena'] };
  }
  const status = getArenaStageStatus(state, arenaIndex, requiredSpellingWords);
  if (!status.complete) {
    return { state, eligible: false, newlyAwarded: false, missingStages: status.missingStages };
  }
  // v6 Weekly Ring: any order, once per day. A replay of a station already cleared today is
  // welcome practice but changes nothing (0 Gems, no new bridge).
  if (state.dailyCompletedArenas.includes(arenaIndex)) {
    return { state, eligible: true, newlyAwarded: false, missingStages: [] };
  }
  const dailyCompletedArenas = [...state.dailyCompletedArenas, arenaIndex].sort((a, b) => a - b);
  const daily = payDailyGems({ ...state, dailyCompletedArenas }, `station-${arenaIndex}`, DAILY_STATION_GEMS);
  if (state.completedArenas.includes(arenaIndex)) {
    // Already starred this week: today's clear only opens its island's bridges (+ the daily Gems)
    return { state: daily.state, eligible: true, newlyAwarded: true, missingStages: [] };
  }
  const completedArenas = [...state.completedArenas, arenaIndex].sort((a, b) => a - b);
  const firstClear = !state.rewardedArenas.includes(arenaIndex);
  let completedChapters = state.completedChapters;
  let chapterTrophies = state.chapterTrophies;
  if (completedArenas.length >= 5) {
    if (!completedChapters.includes(state.weekId)) {
      completedChapters = [...completedChapters, state.weekId];
    }
    const trophyName = getChapterEntry(state.weekId)?.rewardTrophyName ?? 'Frostcrystal Crown';
    if (!chapterTrophies.includes(trophyName)) {
      chapterTrophies = [...chapterTrophies, trophyName];
    }
  }
  return {
    state: {
      ...daily.state,
      completedArenas,
      rewardedArenas: firstClear ? [...state.rewardedArenas, arenaIndex] : state.rewardedArenas,
      yardStations: [...new Set([...getYardStations(state), arenaIndex])],
      completedChapters,
      chapterTrophies,
      // v6 scarce economy: Gems come only from the once-a-day station payout above
      blockInventory: state.blockInventory + (firstClear ? 25 : 0),
      // v3.0 Pillar 3: every newly earned Star drops one Sky-Crate on the plaza. It waits there,
      // across reloads and weekly resets, until Violet smashes it with her pickaxe.
      skyCrates: !firstClear || state.skyCrates.includes(arenaIndex)
        ? state.skyCrates
        : [...state.skyCrates, arenaIndex].sort((a, b) => a - b),
    },
    eligible: true,
    newlyAwarded: true,
    missingStages: [],
  };
}

export function loadUniverseState(
  activeWeekId = ACTIVE_WEEK_ID,
  todayStr = getLocalDateString(),
  resumeVisitedChapter = false,
): UniverseState {
  let loaded: UniverseState | null = null;
  const healed = healLocalStorageFromCookies();
  if (healed.state) {
    loaded = sanitizeState(healed.state);
  } else if (typeof window !== 'undefined') {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        loaded = sanitizeState(JSON.parse(raw));
      }
    } catch {
      // Fall back to default state
    }
  }
  if (!loaded) {
    return createDefaultState(activeWeekId, todayStr);
  }
  if (loaded.weekId !== activeWeekId &&
      !(resumeVisitedChapter && Object.hasOwn(CARTRIDGES, loaded.weekId))) {
    return saveUniverseState(migrateStateToActiveWeek(loaded, activeWeekId, todayStr));
  }
  if (loaded.lastActiveDate !== todayStr) {
    return saveUniverseState(applyCalendarDayRollover(loaded, todayStr));
  }
  return loaded;
}

export function saveUniverseState(state: UniverseState): UniverseState {
  const stamped: UniverseState = {
    ...stripHeavyFields(archiveActiveChapter(state)),
    updatedAt: Date.now(),
  };
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(stamped));
    } catch {
      // Ignore storage quota errors; cookie vault still mirrors compact payload
    }
  }
  const chapterProgress = { ...stamped.chapterProgress };
  delete chapterProgress[stamped.weekId];
  if (!saveStateToCookies({ ...stamped, chapterProgress })) {
    const { placedBlocks, savedBuilds, ...cookieState } = stamped;
    const cookieDecks = Object.fromEntries(Object.entries({ ...savedBuilds, [stamped.buildPlan]: placedBlocks })
      .map(([id, blocks]) => [id, packCookieDeck(blocks)]));
    saveStateToCookies({ ...cookieState, chapterProgress, cookieDecks });
  }
  return stamped;
}

export function logSpellingSlip(
  state: UniverseState,
  word: string,
  pattern: 'au' | 'aw' | 'augh',
  cVsKSlip: boolean,
): UniverseState {
  const list = [...state.coachRadar.spellingSlips];
  const idx = list.findIndex((item) => item.word === word);
  if (idx >= 0) {
    list[idx] = {
      ...list[idx],
      cVsKSlip: list[idx].cVsKSlip || cVsKSlip,
      count: list[idx].count + 1,
    };
  } else {
    list.push({ word, pattern, cVsKSlip, count: 1 });
  }
  return {
    ...state,
    coachRadar: { ...state.coachRadar, spellingSlips: list },
  };
}

export function logMathFactSlip(
  state: UniverseState,
  prompt: string,
  answer: number,
): UniverseState {
  const list = [...state.coachRadar.mathFactSlips];
  const idx = list.findIndex((item) => item.prompt === prompt);
  if (idx >= 0) {
    list[idx] = { ...list[idx], count: list[idx].count + 1 };
  } else {
    list.push({ prompt, answer, count: 1 });
  }
  return {
    ...state,
    coachRadar: { ...state.coachRadar, mathFactSlips: list },
  };
}

export function logClockSlip(
  state: UniverseState,
  target: string,
  type: 'read' | 'set' | 'ampm' | 'story',
): UniverseState {
  const list = [...state.coachRadar.clockErrors];
  const idx = list.findIndex((item) => item.target === target && item.type === type);
  if (idx >= 0) {
    list[idx] = { ...list[idx], count: list[idx].count + 1 };
  } else {
    list.push({ target, type, count: 1 });
  }
  return {
    ...state,
    coachRadar: { ...state.coachRadar, clockErrors: list },
  };
}

export function logCoinSlip(state: UniverseState, kind: 'order' | 'total'): UniverseState {
  return {
    ...state,
    coachRadar: {
      ...state.coachRadar,
      coinOrderSlips:
        kind === 'order' ? state.coachRadar.coinOrderSlips + 1 : state.coachRadar.coinOrderSlips,
      coinTotalSlips:
        kind === 'total' ? state.coachRadar.coinTotalSlips + 1 : state.coachRadar.coinTotalSlips,
    },
  };
}

export function logExpandedFormSlip(state: UniverseState): UniverseState {
  return {
    ...state,
    coachRadar: {
      ...state.coachRadar,
      expandedFormSlips: state.coachRadar.expandedFormSlips + 1,
    },
  };
}
