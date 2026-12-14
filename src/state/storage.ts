import { ACTIVE_WEEK_ID } from '../weeks';
import {
  STORAGE_KEY,
  healLocalStorageFromCookies,
  saveStateToCookies,
  stripHeavyFields,
} from './cookieVault';

export type QualityTierSetting = 'auto' | 'ultra-4k' | 'tablet-cozy' | '2d-safe';
export type ResolvedQualityTier = 'ultra-4k' | 'tablet-cozy' | '2d-safe';
export type SkyMode = 'day' | 'aurora';
export type SignOffDay = 'Mon' | 'Tue' | 'Wed' | 'Thu';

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
  gems: number;
  streak: number;
  readyCheckDone: boolean;
  affirmationClaimed: boolean;
  completedArenas: number[]; // Arena IDs 1..5 earning Arena Stars
  unlockedPets: string[];
  activePetId: string;
  unlockedDecor: string[];
  signOffs: Record<SignOffDay, boolean>;
  skyMode: SkyMode;
  qualityTier: QualityTierSetting;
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

export function createDefaultState(weekId = ACTIVE_WEEK_ID): UniverseState {
  return {
    version: 1,
    weekId,
    gems: 40, // Warm welcome crystal pouch!
    streak: 1,
    readyCheckDone: false,
    affirmationClaimed: false,
    completedArenas: [],
    unlockedPets: ['pip'], // Snow-Fox Pip unlocked free on day 1
    activePetId: 'pip',
    unlockedDecor: [],
    signOffs: { Mon: false, Tue: false, Wed: false, Thu: false },
    skyMode: 'aurora',
    qualityTier: 'auto',
    sfxMuted: false,
    mosaicPixels: createStarterMosaic(),
    dailyBoards: createEmptyDailyBoards(),
    coachRadar: createEmptyCoachRadar(),
    updatedAt: Date.now(),
  };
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

  const skyMode: SkyMode = r.skyMode === 'day' || r.skyMode === 'aurora' ? r.skyMode : 'aurora';

  return {
    version: 1,
    weekId: typeof r.weekId === 'string' && SAFE_ID_RE.test(r.weekId) ? r.weekId : base.weekId,
    gems: typeof r.gems === 'number' && Number.isFinite(r.gems) ? Math.max(0, Math.round(r.gems)) : base.gems,
    streak:
      typeof r.streak === 'number' && Number.isFinite(r.streak)
        ? Math.max(1, Math.round(r.streak))
        : base.streak,
    readyCheckDone: Boolean(r.readyCheckDone),
    affirmationClaimed: Boolean(r.affirmationClaimed),
    completedArenas,
    unlockedPets,
    activePetId:
      typeof r.activePetId === 'string' && unlockedPets.includes(r.activePetId)
        ? r.activePetId
        : 'pip',
    unlockedDecor,
    signOffs,
    skyMode,
    qualityTier,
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
 * Reset Daily clears daily exercise boards & ready-check for fresh Tue/Wed/Thu practice
 * while KEEPING permanent Gems, Unlocked Pets/Decor, Mosaic Art, Arena Stars,
 * Mon-Thu Parent Sign-Offs, and Tonight's Coach Radar.
 */
export function applyResetDaily(state: UniverseState): UniverseState {
  return {
    ...state,
    readyCheckDone: false,
    affirmationClaimed: false,
    dailyBoards: createEmptyDailyBoards(),
    streak: state.streak + 1,
    updatedAt: Date.now(),
  };
}

/**
 * Full Weekly Reset clears weekly stars, sign-offs, radar, and daily boards,
 * and advances weekId to the currently active published cartridge
 * while STILL preserving permanent Sanctuary progression (Gems, Pets, Decor, Mosaic).
 */
export function applyFullWeeklyReset(
  state: UniverseState,
  activeWeekId = ACTIVE_WEEK_ID,
): UniverseState {
  return {
    ...state,
    weekId: activeWeekId,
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
 * Preserves permanent Sanctuary progression (Gems, Pets, Decor, Mosaic, Streak, Preferences)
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
      if (!stageADone) missing.push('Stage A (Arm-Tap Soundboard)');
      if (!db.arena1.sorterDone) missing.push('Stage B (3-Crystal Ore Sorter)');
      if (!db.arena1.forgeDone) missing.push('Stage C (Blind Audio Spell-Forge)');
      return { complete: missing.length === 0, missingStages: missing };
    }
    case 2: {
      const missing: string[] = [];
      if (!db.arena2.clockDone) missing.push('Stage A (Frost-Clocktower)');
      if (!db.arena2.coinsDone) missing.push('Stage B (Snow-Village Coin Checkout)');
      return { complete: missing.length === 0, missingStages: missing };
    }
    case 3: {
      const missing: string[] = [];
      if (!db.arena3.flashcardsDone) missing.push('Stage A (+6 Challenger Deck)');
      if (!db.arena3.expandedDone) missing.push('Stage B (Block-Shatter Expanded Form)');
      if (!db.arena3.numberLineDone) missing.push('Stage C (Open Number Line Stories)');
      return { complete: missing.length === 0, missingStages: missing };
    }
    case 4: {
      const missing: string[] = [];
      if (!db.arena4.grammarDone) missing.push('Stage A (Grammar Block-Bridge)');
      if (!db.arena4.insectDone) missing.push('Stage B (Insect Builder & Scanner)');
      if (!db.arena4.movementDone) missing.push('Stage C (5-Min Movement Wheel)');
      return { complete: missing.length === 0, missingStages: missing };
    }
    case 5: {
      const missing: string[] = [];
      if (!db.arena5.readingDone) missing.push('Stage A (Live-Pet Reading Stage)');
      if (!db.arena5.writingDone) missing.push('Stage B (Opinion & Narrative)');
      if (!db.arena5.easelDone) missing.push('Stage C (Live 3D Voxel Easel)');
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
  return {
    state: {
      ...state,
      completedArenas,
      gems: state.gems + 35,
    },
    eligible: true,
    newlyAwarded: true,
    missingStages: [],
  };
}

export function loadUniverseState(activeWeekId = ACTIVE_WEEK_ID): UniverseState {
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
    return createDefaultState(activeWeekId);
  }
  if (loaded.weekId !== activeWeekId) {
    return saveUniverseState(migrateStateToActiveWeek(loaded, activeWeekId));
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
