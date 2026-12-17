export type AwPattern = 'au' | 'aw' | 'augh';

export const EVENT_OVERLAY_LABELS = {
  classic: 'Classic Clear',
  holiday: 'Holiday Spirit',
  winter: 'Winter Snow',
  spring: 'Spring Sakura',
  celebration: 'Celebration Confetti',
} as const;

export type EventOverlay = keyof typeof EVENT_OVERLAY_LABELS;

export function isEventOverlay(value: unknown): value is EventOverlay {
  return typeof value === 'string' && Object.hasOwn(EVENT_OVERLAY_LABELS, value);
}

export interface SpiritWeekDay {
  day: 'Mon' | 'Tue' | 'Wed' | 'Thu' | 'Fri';
  theme: string;
  note?: string;
}

export interface SpellingWord {
  word: string;
  pattern: AwPattern;
  /** Syllable / sound-tap segments for Shoulder -> Elbow -> Wrist */
  armTaps: string[];
  /** Phoneme tiles needed to forge the word in Stage C */
  tiles: string[];
  /** Highlights c-vs-k spelling reinforcement on cause, crawl, caught */
  cStarterSpotlight?: boolean;
  /** Non-spoiler coaching clue for Stage B & Stage C */
  nonSpoilerHint: string;
  /** Blind audio context sentence with _____ blank (no spelling spoilers!) */
  sentenceClue: string;
}

export interface ClockReadChallenge {
  id: string;
  hour: number;
  minute: number;
  label: string;
}

export interface ClockSetChallenge {
  id: string;
  targetHour: number;
  targetMinute: number;
  prompt: string;
}

export interface AmPmStory {
  id: string;
  story: string;
  displayTime: string;
  answer: 'AM' | 'PM';
  hint: string;
}

export interface TimeStoryPuzzle {
  id: string;
  story: string;
  startHour: number;
  startMinute: number;
  answerHour: number;
  answerMinute: number;
  hint: string;
}

export interface CoinChallenge {
  id: string;
  itemName: string;
  targetCents: number;
  story: string;
}

export interface MathFactCard {
  id: string;
  a: number;
  b: number;
  answer: number;
  tier: 'base' | 'plus6';
  tag: string;
}

export interface ExpandedAdditionProblem {
  id: string;
  a: number;
  b: number;
  guidedModel: boolean;
  story: string;
}

export interface NumberLineStoryProblem {
  id: string;
  title: string;
  steps: 1 | 2;
  story: string;
  whole: number;
  part1: number;
  part2: number;
  missingRole: 'whole' | 'part2';
  /** Plural story noun (`lanterns`) for the Parts & Whole bar's kid-plain feedback. */
  unit?: string;
  startValue: number;
  targetAnswer: number;
  direction: 'add' | 'sub';
  hint: string;
}

export interface GrammarSortWord {
  word: string;
  category: 'noun' | 'verb' | 'adjective';
  hint: string;
}

export interface WordPair {
  id: string;
  left: string;
  right: string;
  relation: 'synonym' | 'antonym';
}

/** Animal group shown on the Insect vs. Impostor bouncer card after the verdict. */
export type CreatureGroup = 'insect' | 'arachnid' | 'myriapod' | 'crustacean';

export interface CreatureScan {
  id: string;
  name: string;
  /** Main body regions (insects: Head, Thorax, Abdomen = 3) */
  bodyParts: number;
  legs: number;
  /** Antennae count (insects: 2; spiders: 0) */
  antennae: number;
  group: CreatureGroup;
  habitat: string;
  isInsect: boolean;
  fact: string;
}

export interface MovementBreakItem {
  id: string;
  title: string;
  color: string;
  prompt: string;
}

export interface ReadingPassage {
  id: string;
  title: string;
  paragraphs: string[];
  questions: {
    id: string;
    prompt: string;
    choices: string[];
    correctIndex: number;
    hint: string;
  }[];
}

export interface OpinionBlocks {
  topics: string[];
  reasons1: string[];
  reasons2: string[];
  conclusions: string[];
}

export interface SanctuaryPetSpec {
  id: 'pip' | 'mochi' | 'luna' | 'waddles' | 'clover' | 'sparkle';
  name: string;
  species: string;
  cost: number;
  unlockedFree?: boolean;
  accentColor: string;
  bio: string;
}

export interface SanctuaryDecorSpec {
  id: 'lanterns' | 'aurora_arch' | 'wishing_fountain' | 'snowman_trio';
  name: string;
  cost: number;
  bio: string;
}

/** Bespoke weekly centerpiece monuments (sculpts live in world/weeklyMonuments.ts, keyed by id). */
export const MONUMENT_IDS = ['frostcrystal-heart-tree', 'glitter-snowman'] as const;
export type MonumentId = (typeof MONUMENT_IDS)[number];

export function isMonumentId(value: unknown): value is MonumentId {
  return typeof value === 'string' && (MONUMENT_IDS as readonly string[]).includes(value);
}

/** The light the plaza takes on around a monument (tints its aura + Trophy Walk glow). */
export interface MonumentPlazaMood {
  label: string;
  /** Main aura glow colour (0xRRGGBB). */
  glow: number;
  /** Sparkle mote colours that swirl round the finished monument. */
  sparkles: readonly number[];
}

/**
 * Pluggable Weekly Monument contract: each cartridge names the centerpiece Violet grows on Central
 * Sanctuary Plaza, Mon–Thu, one Daily Crown Chest charge at a time (Stage 0 -> 4).
 */
export interface WeeklyMonumentDef {
  monumentId: MonumentId;
  name: string;
  /** One-line Stage 0 clue shown before the first charge. */
  teaser: string;
  /** Exactly five labels: Stage 0 (plinth + clue) .. Stage 4 (Thursday Finale). */
  stageLabels: readonly [string, string, string, string, string];
  /** Name stamped on the Permanent Weekly Trophy (letters, digits, spaces, ' and - only). */
  trophyName: string;
  plazaMood: MonumentPlazaMood;
}

export interface WeeklyCartridge {
  weekId: string;
  /** v6 Weekly Ring: the bespoke centerpiece monument this week's plaza grows (Mon–Thu). */
  monument?: WeeklyMonumentDef;
  chapterNumber: number;
  chapterTitle: string;
  dateRange: string;
  eventOverlay?: EventOverlay;
  calendarBanner?: string;
  themeAccent: string;
  rewardPetId: string;
  rewardTrophyName: string;
  /** Local clip slugs available under ./audio/<weekId>/<slug>.mp3 (empty array = zero 404 probes) */
  voiceManifest: string[];
  title: string;
  subtitle: string;
  themeLabel: string;
  affirmation: string;
  selFocus: {
    word: string;
    definition: string;
    sparkPrompt: string;
  };
  championCheckSteps: string[];
  spiritWeek: SpiritWeekDay[];
  spellingWords: SpellingWord[];
  arena2: {
    readClocks: ClockReadChallenge[];
    setClocks: ClockSetChallenge[];
    amPmStories: AmPmStory[];
    timeStories: TimeStoryPuzzle[];
    coinChallenges: CoinChallenge[];
  };
  arena3: {
    flashcards: MathFactCard[];
    expandedProblems: ExpandedAdditionProblem[];
    storyProblems: NumberLineStoryProblem[];
  };
  arena4: {
    grammarWords: GrammarSortWord[];
    wordPairs: WordPair[];
    /**
     * Insect vs. Impostor pool (Entomologist Phase B). The arena deals a deterministic shuffled
     * 4-card round from it that always mixes real insects with impostors.
     */
    creatures: CreatureScan[];
    movementBreaks: MovementBreakItem[];
  };
  arena5: {
    passages: ReadingPassage[];
    opinionBlocks: OpinionBlocks;
    narrativePrompts: string[];
  };
  pets: SanctuaryPetSpec[];
  decor: SanctuaryDecorSpec[];
}
