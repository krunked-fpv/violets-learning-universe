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

export function sanitizeState(raw: unknown): UniverseState {
  const base = createDefaultState();
  if (!raw || typeof raw !== 'object') return base;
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
    ? Array.from(new Set(['pip', ...r.unlockedPets.filter((p): p is string => typeof p === 'string')]))
    : ['pip'];

  const unlockedDecor = Array.isArray(r.unlockedDecor)
    ? Array.from(new Set(r.unlockedDecor.filter((d): d is string => typeof d === 'string')))
    : [];

  const mosaic =
    typeof r.mosaicPixels === 'string' && r.mosaicPixels.length === 256
      ? r.mosaicPixels
      : base.mosaicPixels;

  const signOffs: Record<SignOffDay, boolean> = {
    Mon: Boolean(r.signOffs?.Mon),
    Tue: Boolean(r.signOffs?.Tue),
    Wed: Boolean(r.signOffs?.Wed),
    Thu: Boolean(r.signOffs?.Thu),
  };

  const db = r.dailyBoards;
  const dailyBoards: DailyArenaBoards = {
    arena1: {
      soundboardTapped: Array.isArray(db?.arena1?.soundboardTapped)
        ? db.arena1.soundboardTapped.filter((w): w is string => typeof w === 'string')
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

  const cr = r.coachRadar;
  const coachRadar: CoachRadarData = {
    spellingSlips: Array.isArray(cr?.spellingSlips) ? cr.spellingSlips.slice(0, 20) : [],
    mathFactSlips: Array.isArray(cr?.mathFactSlips) ? cr.mathFactSlips.slice(0, 20) : [],
    coinOrderSlips: typeof cr?.coinOrderSlips === 'number' ? cr.coinOrderSlips : 0,
    coinTotalSlips: typeof cr?.coinTotalSlips === 'number' ? cr.coinTotalSlips : 0,
    clockErrors: Array.isArray(cr?.clockErrors) ? cr.clockErrors.slice(0, 20) : [],
    expandedFormSlips: typeof cr?.expandedFormSlips === 'number' ? cr.expandedFormSlips : 0,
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
    weekId: typeof r.weekId === 'string' && r.weekId.length > 0 ? r.weekId : base.weekId,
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
    updatedAt: typeof r.updatedAt === 'number' ? r.updatedAt : Date.now(),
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
 * Full Weekly Reset clears weekly stars, sign-offs, radar, and daily boards
 * while STILL preserving permanent Sanctuary progression (Gems, Pets, Decor, Mosaic).
 */
export function applyFullWeeklyReset(state: UniverseState): UniverseState {
  return {
    ...state,
    readyCheckDone: false,
    affirmationClaimed: false,
    completedArenas: [],
    signOffs: { Mon: false, Tue: false, Wed: false, Thu: false },
    dailyBoards: createEmptyDailyBoards(),
    coachRadar: createEmptyCoachRadar(),
    updatedAt: Date.now(),
  };
}

export function loadUniverseState(): UniverseState {
  const healed = healLocalStorageFromCookies();
  if (healed.state) {
    return sanitizeState(healed.state);
  }
  if (typeof window !== 'undefined') {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        return sanitizeState(JSON.parse(raw));
      }
    } catch {
      // Fall back to default state
    }
  }
  return createDefaultState();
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
