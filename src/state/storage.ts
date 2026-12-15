import { ACTIVE_WEEK_ID, getChapterEntry } from '../weeks';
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
/** What every smashed Sky-Crate pays on top of a wardrobe unlock. */
export const SKY_CRATE_GEMS = 20;
export const SKY_CRATE_BLOCKS = 12;
export type SignOffDay = 'Mon' | 'Tue' | 'Wed' | 'Thu';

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

export function collectHarvest(state: UniverseState, blocks: readonly BuildBlockType[], gems: number): UniverseState {
  // Materials share the existing spendable block balance across all four decks.
  return { ...state, blockInventory: state.blockInventory + blocks.length, gems: state.gems + gems };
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

export interface UniverseState {
  version: number;
  weekId: string;
  /** Local calendar date YYYY-MM-DD for automatic new-day board rollover */
  lastActiveDate: string;
  gems: number;
  streak: number;
  readyCheckDone: boolean;
  affirmationClaimed: boolean;
  completedArenas: number[]; // Arena IDs 1..5 earning Arena Stars
  completedChapters: string[];
  chapterTrophies: string[];
  unlockedPets: string[];
  activePetId: string;
  unlockedDecor: string[];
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
  signOffs: Record<SignOffDay, boolean>;
  skyMode: SkyMode;
  skyMood: SkyMood;
  qualityTier: QualityTierSetting;
  renderDistance: RenderDistanceSetting;
  sfxMuted: boolean;
  /** Compact 256-char palette index string for 16x16 Voxel Mosaic easel */
  mosaicPixels: string;
  dailyBoards: DailyArenaBoards;
  coachRadar: CoachRadarData;
  updatedAt: number;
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
    completedChapters: [],
    chapterTrophies: [],
    unlockedPets: ['pip'], // Snow-Fox Pip unlocked free on day 1
    activePetId: 'pip',
    unlockedDecor: [],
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
    updatedAt: Date.now(),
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
    out.push({ x, y, z, type: type as BuildBlockType, ...(item.grid === 'meadow' && { grid: 'meadow' as const }) });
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

export function sanitizeState(raw: unknown): UniverseState {
  const base = createDefaultState();
  if (!isRecord(raw)) return base;
  const r = raw as Partial<UniverseState>;

  const completedArenas = Array.isArray(r.completedArenas)
    ? Array.from(
        new Set(
          r.completedArenas.filter(
            (n): n is number => typeof n === 'number' && Number.isInteger(n) && n >= 1 && n <= 5,
          ),
        ),
      ).sort((a, b) => a - b)
    : [];

  const completedChapters = Array.isArray(r.completedChapters)
    ? Array.from(
        new Set(
          r.completedChapters.filter(
            (id): id is string => typeof id === 'string' && SAFE_ID_RE.test(id),
          ),
        ),
      ).slice(0, 50)
    : [];

  const chapterTrophies = Array.isArray(r.chapterTrophies)
    ? Array.from(
        new Set(
          r.chapterTrophies
            .filter((t): t is string => typeof t === 'string' && SAFE_TROPHY_RE.test(t.trim()))
            .map((t) => t.trim()),
        ),
      ).slice(0, 50)
    : [];

  const unlockedPets = Array.isArray(r.unlockedPets)
    ? Array.from(
        new Set([
          'pip',
          ...r.unlockedPets.filter((p): p is string => typeof p === 'string' && SAFE_ID_RE.test(p)),
        ]),
      )
    : ['pip'];

  const unlockedDecor = Array.isArray(r.unlockedDecor)
    ? Array.from(
        new Set(
          r.unlockedDecor.filter((d): d is string => typeof d === 'string' && SAFE_ID_RE.test(d)),
        ),
      )
    : [];

  const mosaic =
    typeof r.mosaicPixels === 'string' && /^[0-7]{256}$/.test(r.mosaicPixels)
      ? r.mosaicPixels
      : base.mosaicPixels;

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
  const cleanDeck = (raw: unknown) => sanitizePlacedBlocks(raw).filter(b =>
    vaultClaimed || !CROWN_BLOCKS.some(id => id === b.type));
  const buildPlan = isBuildPlanId(r.buildPlan) ? r.buildPlan : 'free';
  const savedBuilds: UniverseState['savedBuilds'] = {};
  for (const id of ['free', ...BLUEPRINT_IDS] as const) {
    if (id !== buildPlan && isRecord(r.savedBuilds) && Array.isArray(r.savedBuilds[id])) {
      savedBuilds[id] = cleanDeck(r.savedBuilds[id]);
    }
  }
  return {
    version: 1,
    weekId: typeof r.weekId === 'string' && SAFE_ID_RE.test(r.weekId) ? r.weekId : base.weekId,
    lastActiveDate,
    gems:
      typeof r.gems === 'number' && Number.isFinite(r.gems) ? Math.max(0, Math.round(r.gems)) : base.gems,
    streak:
      typeof r.streak === 'number' && Number.isFinite(r.streak)
        ? Math.max(1, Math.round(r.streak))
        : base.streak,
    readyCheckDone: Boolean(r.readyCheckDone),
    affirmationClaimed: Boolean(r.affirmationClaimed),
    completedArenas,
    completedChapters,
    chapterTrophies,
    unlockedPets,
    activePetId:
      typeof r.activePetId === 'string' && unlockedPets.includes(r.activePetId)
        ? r.activePetId
        : 'pip',
    unlockedDecor,
    blockInventory: sanitizeBoundedInt(r.blockInventory, 0, Number.MAX_SAFE_INTEGER, STARTER_BLOCK_INVENTORY),
    placedBlocks: cleanDeck(r.placedBlocks),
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
    signOffs,
    skyMode,
    skyMood,
    qualityTier,
    renderDistance,
    sfxMuted: Boolean(r.sfxMuted),
    mosaicPixels: mosaic,
    dailyBoards,
    coachRadar,
    updatedAt:
      typeof r.updatedAt === 'number' && Number.isFinite(r.updatedAt) && r.updatedAt > 0
        ? r.updatedAt
        : Date.now(),
  };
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
    streak: state.streak + 1,
    updatedAt: Date.now(),
  };
}

/**
 * Start Fresh Today / Reset Daily clears daily exercise boards & ready-check
 * while KEEPING permanent Gems, Unlocked Pets/Decor, Block Inventory, Placed Builds,
 * Mosaic Art, Arena Stars, Completed Chapters, Trophies, Mon-Thu Sign-Offs, and Coach Radar.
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
    streak: state.streak + 1,
    updatedAt: Date.now(),
  };
}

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
  return {
    ...state,
    weekId: activeWeekId,
    lastActiveDate: todayStr,
    readyCheckDone: false,
    affirmationClaimed: false,
    completedArenas: [],
    signOffs: { Mon: false, Tue: false, Wed: false, Thu: false },
    dailyBoards: createEmptyDailyBoards(),
    coachRadar: createEmptyCoachRadar(),
    updatedAt: Date.now(),
  };
}

/**
 * Transitions a returning save from a previous week onto the newly published active cartridge.
 * Preserves permanent Sanctuary progression (Gems, Pets, Decor, Blocks, Builds, Mosaic, Chapters, Trophies, Streak)
 * while resetting weekly-scoped stars, sign-offs, daily boards, and Coach Radar.
 */
export function migrateStateToActiveWeek(
  state: UniverseState,
  activeWeekId = ACTIVE_WEEK_ID,
): UniverseState {
  if (state.weekId === activeWeekId) {
    return state;
  }
  return applyFullWeeklyReset(state, activeWeekId);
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
  if (state.completedArenas.includes(arenaIndex)) {
    return { state, eligible: true, newlyAwarded: false, missingStages: [] };
  }
  const completedArenas = [...state.completedArenas, arenaIndex].sort((a, b) => a - b);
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
      ...state,
      completedArenas,
      completedChapters,
      chapterTrophies,
      gems: state.gems + 35,
      blockInventory: state.blockInventory + 25,
      // v3.0 Pillar 3: every newly earned Star drops one Sky-Crate on the plaza. It waits there,
      // across reloads and weekly resets, until Violet smashes it with her pickaxe.
      skyCrates: state.skyCrates.includes(arenaIndex)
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
  if (loaded.weekId !== activeWeekId) {
    return saveUniverseState(applyFullWeeklyReset(loaded, activeWeekId, todayStr));
  }
  if (loaded.lastActiveDate !== todayStr) {
    return saveUniverseState(applyCalendarDayRollover(loaded, todayStr));
  }
  return loaded;
}

export function saveUniverseState(state: UniverseState): UniverseState {
  const stamped: UniverseState = {
    ...stripHeavyFields(state),
    updatedAt: Date.now(),
  };
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(stamped));
    } catch {
      // Ignore storage quota errors; cookie vault still mirrors compact payload
    }
  }
  saveStateToCookies(stamped);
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
