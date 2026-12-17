/**
 * Prompt-tailored "Ask Pip" hint content for Arenas 1–5 (pure functions, fully unit-tested).
 *
 * Contract: Hint 1 (strategy) and Hint 2 (scaffold caption) NEVER contain the prompt's raw answer.
 * Hint 3 (rescue) only ever describes the single first step Pip performs.
 */
import type { PipHints } from '../ui/PipCoach';
import type {
  AmPmStory,
  CreatureScan,
  ExpandedAdditionProblem,
  GrammarSortWord,
  MathFactCard,
  NumberLineStoryProblem,
  ReadingPassage,
  SpellingWord,
  TimeStoryPuzzle,
  WordPair,
} from '../weeks/types';

// ---------------------------------------------------------------------------
// Arena 0 — Co-Op Beacon Launchpad
// ---------------------------------------------------------------------------

export function beaconHints(opts: {
  ignited: boolean;
  allStepsChecked: boolean;
  igniteMode: 'touch' | 'mouse';
  rescuedStep?: number | null;
}): PipHints {
  if (opts.ignited) {
    return {
      strategy: 'The beacon is already lit! Tap Start Arena 1: Spelling to jump in, or Return to Sanctuary to explore.',
      scaffold: 'Pip lit up the gold Start Arena 1 button for you.',
      rescue: 'Tap the glowing Start Arena 1 button whenever you are ready!',
    };
  }
  return {
    strategy: opts.allStepsChecked
      ? opts.igniteMode === 'touch'
        ? 'Hold both Violet and Coach pads together until the meter reaches 100%.'
        : 'Press and hold the launch button for 1.5 seconds until the meter fills.'
      : 'Say the affirmation together, then tap Ready Check steps 1, 2, and 3 in order.',
    scaffold: opts.allStepsChecked
      ? 'Pip made the launch control glow brighter. Press and hold for 1.5 seconds!'
      : 'Pip lit up your next Ready Check step. Tap it, then watch the beam brighten!',
    rescue: opts.allStepsChecked
      ? opts.igniteMode === 'touch'
        ? 'All 3 steps are ready! Hold both glowing pads together for 1.5 seconds.'
        : 'All 3 steps are ready! Press and hold the glowing launch button for 1.5 seconds.'
      : typeof opts.rescuedStep === 'number'
        ? `Pip checked step ${opts.rescuedStep} for you! Finish the rest, then press and hold to launch.`
        : 'All 3 steps are ready! Press and hold the glowing launch button for 1.5 seconds.',
  };
}

// ---------------------------------------------------------------------------
// Arena 1 — Crystal Anvil Forge
// ---------------------------------------------------------------------------

export interface LetterSkeletonSlot {
  /** Part of the /aw/ vowel team (softly glowing). */
  team: boolean;
}

/** One empty box per letter; the /aw/ team boxes glow. Zero letters revealed. */
export function letterSkeleton(word: SpellingWord): LetterSkeletonSlot[] {
  const w = word.word.toLowerCase();
  const at = w.indexOf(word.pattern);
  return Array.from(w, (_, i) => ({ team: at >= 0 && i >= at && i < at + word.pattern.length }));
}

/** Compact text form used in captions/tests, e.g. `_ [__] _ e`-style without letters: `_ [__] _ _`. */
export function letterSkeletonText(word: SpellingWord): string {
  const slots = letterSkeleton(word);
  let out = '';
  let inTeam = false;
  slots.forEach((s, i) => {
    if (s.team && !inTeam) {
      out += (i > 0 ? ' ' : '') + '[';
      inTeam = true;
    } else if (!s.team && inTeam) {
      out += '] ';
      inTeam = false;
    } else if (i > 0 && !s.team) {
      out += ' ';
    }
    out += '_';
  });
  if (inTeam) out += ']';
  return out;
}

export function forgeHints(word: SpellingWord): PipHints {
  const strategy = word.cStarterSpotlight
    ? 'C-cat comes before a, o, u, and r! Start with C, then listen for the /aw/ team.'
    : 'Tap it out on your arm: first sound, then the /aw/ team, then the last sounds.';
  return {
    strategy,
    scaffold: `Pip drew the letter boxes: ${word.word.length} boxes, and the glowing ones hold the /aw/ team.`,
    rescue: 'Pip placed just the first letter for you. You forge the rest! (It comes back soon for a solo try.)',
  };
}

export function oreSorterHints(word: SpellingWord): PipHints {
  return {
    strategy: `Say "${word.word}" slowly. Where does /aw/ live: the middle, the very end (or before l, k), or a quiet gh team?`,
    scaffold: 'Pip drew letter boxes under the word: the glowing boxes show where the /aw/ team sits and how long it is.',
    rescue: 'Pip closed one hopper that does not fit. Pick from the two left! (It comes back soon for a solo try.)',
  };
}

// ---------------------------------------------------------------------------
// Arena 2 — Frost-Clock & Coin Market
// ---------------------------------------------------------------------------

export function clockReadHints(): PipHints {
  return {
    strategy: 'Short lavender Hour hand first: read the number it just passed. Then count the long hand by 5s.',
    scaffold: 'Pip lit up the 5-minute ring: count 5, 10, 15 … 55 around to the long rose hand.',
    rescue: 'Pip typed the hour for you. Now count the minutes by 5s and finish it!',
  };
}

export function clockSetHints(): PipHints {
  return {
    strategy: 'Set the short Hour hand first, then turn the long Minute hand by 5s.',
    scaffold: 'Pip lit up the 5-minute ring: each big number on the clock is 5 more minutes.',
    rescue: 'Pip set the Hour hand for you. Now you set the Minutes!',
  };
}

const AM_PM_CLUE_WORDS = [
  'breakfast', 'morning', 'sunrise', 'wake', 'waking', 'woke', 'school bell', 'lunch', 'afternoon',
  'after school', 'dinner', 'supper', 'evening', 'bedtime', 'bed', 'night', 'moon', 'stars', 'noon', 'midnight',
];

/** Words in an AM/PM story that tell the time of day (highlighted by Hint 2). */
export function amPmClueWords(story: AmPmStory): string[] {
  const lower = story.story.toLowerCase();
  return AM_PM_CLUE_WORDS.filter((w) => new RegExp(`\\b${w}\\b`).test(lower));
}

export function amPmHints(): PipHints {
  return {
    strategy: 'Think about the story: is this before lunch, or after lunch and into the night?',
    scaffold: 'Pip lit up the time-of-day words in the story. What part of the day do they tell you?',
    rescue: 'Sunrise until lunchtime is the Sun side. After lunch until bedtime is the Moon side. Now you choose!',
  };
}

export function timeStoryHints(puzzle: TimeStoryPuzzle): PipHints {
  return {
    strategy: 'Find the start time on the clock, then hop the long hand forward 5 minutes at a time.',
    scaffold: 'Pip lit up the 5-minute ring. Put your finger on the start and count the hops by 5s.',
    rescue:
      puzzle.answerHour === puzzle.startHour
        ? 'Pip typed the hour for you (it stays the same). Now count the minutes and finish it!'
        : 'Pip typed the new hour for you. Now count the minutes and finish it!',
  };
}

export const COIN_VALUES = [25, 10, 5, 1] as const;

/** The biggest coin that still fits (null when the mat is already at or over the target). */
export function biggestFittingCoin(targetCents: number, traySum: number): number | null {
  const remaining = targetCents - traySum;
  return COIN_VALUES.find((v) => v <= remaining) ?? null;
}

export function coinHints(): PipHints {
  return {
    strategy: 'Biggest coin first! Quarters, then dimes, then nickels, then pennies.',
    scaffold: 'Pip outlined the biggest coin that still fits. Tap it, then look again!',
    rescue: 'Pip placed the first big coin on the mat for you. Keep going biggest-first!',
  };
}

// ---------------------------------------------------------------------------
// Arena 3 — Number-Block Quarry
// ---------------------------------------------------------------------------

export function factHints(card: MathFactCard): PipHints {
  const big = Math.max(card.a, card.b);
  const small = Math.min(card.a, card.b);
  const need = 10 - big;
  const bridge = card.a + card.b > 10 && need > 0 && small >= need;
  if (bridge) {
    return {
      strategy: `Make a friendly 10! ${big} needs ${need} more to make 10.`,
      scaffold: 'Pip opened the Make-10 Bridge: watch the dots fill the first ten-frame, then count what is left.',
      rescue: `${big} + ${need} = 10, now add the leftover ${small - need}! (This card comes back soon for a solo try.)`,
    };
  }
  return {
    strategy: `Start at the bigger number, ${big}, and count on ${small} more.`,
    scaffold: 'Pip opened the Ten-Frame: count all the dots, one by one.',
    rescue: `Say ${big} in your head, then count on ${small} fingers! (This card comes back soon for a solo try.)`,
  };
}

export type ExpandedStepKey =
  | 'split-a-tens'
  | 'split-a-ones'
  | 'shatter-a'
  | 'split-b-tens'
  | 'split-b-ones'
  | 'shatter-b'
  | 'sum-tens'
  | 'sum-ones'
  | 'bundle'
  | 'final-sum';

export function expandedHints(prob: ExpandedAdditionProblem, step: ExpandedStepKey, bundled: boolean): PipHints {
  const aT = Math.floor(prob.a / 10) * 10;
  const aO = prob.a % 10;
  const bT = Math.floor(prob.b / 10) * 10;
  const bO = prob.b % 10;
  const num = step.endsWith('-a') || step.startsWith('split-a') ? prob.a : prob.b;
  switch (step) {
    case 'split-a-tens':
    case 'split-b-tens':
      return {
        strategy: `Split Tens & Ones first: the left digit of ${num} counts the tens, and each ten is one whole Ten-Pillar.`,
        scaffold: `Pip lit up the tens digit of ${num}. How many tens is that worth?`,
        rescue: `The left digit is ${Math.floor(num / 10)}. Now count by 10s that many times!`,
      };
    case 'split-a-ones':
    case 'split-b-ones':
      return {
        strategy: `Split Tens & Ones first: the right digit of ${num} counts the ones.`,
        scaffold: `Pip lit up the ones digit of ${num}. That digit is your ones!`,
        rescue: `Cover the tens with your finger: only the right digit of ${num} is left. Type it!`,
      };
    case 'shatter-a':
    case 'shatter-b':
      return {
        strategy: 'Tap the glowing number block to shatter it into Ten-Pillars and Ones.',
        scaffold: 'Pip made the glowing block shimmer. Tap it!',
        rescue: 'Tap the shimmering block — that is the whole first step!',
      };
    case 'sum-tens':
      return {
        strategy: 'Add just the Ten-Pillars first. Count them by 10s!',
        scaffold: 'Pip lit up the Tens row. Count every Ten-Pillar by 10s!',
        rescue: `Start at ${aT} and count on ${bT / 10} more ten${bT === 10 ? '' : 's'}.`,
      };
    case 'sum-ones':
      return {
        strategy: 'Now add just the little Ones gems.',
        scaffold: 'Pip lit up the Ones row. Count every little gem!',
        rescue: `Start at ${Math.max(aO, bO)} and count on ${Math.min(aO, bO)} more.`,
      };
    case 'bundle':
      return {
        strategy: '10 ones make 1 new ten! Trade 10 ones for 1 ten.',
        scaffold: 'Pip made the gold Trade 10 ones button shimmer. Tap it!',
        rescue: 'Tap the shimmering Trade 10 ones button — that is the whole first step!',
      };
    case 'final-sum':
    default: {
      const tens = aT + bT + (bundled ? 10 : 0);
      return {
        strategy: 'Put your Tens and Ones back together: Tens + Ones.',
        scaffold: 'Pip lit up your Tens and Ones totals. Join them into one number!',
        rescue: `Start at ${tens}, then add your Ones on top.`,
      };
    }
  }
}

export function ppwHints(st: NumberLineStoryProblem): PipHints {
  return {
    strategy:
      st.missingRole === 'whole'
        ? 'Are we putting two groups together? Then the total is the WHOLE we are finding.'
        : 'Do we already know the starting total? That total is the WHOLE, and one PART is missing.',
    scaffold: 'Pip lit up the ALL TOGETHER bar. The WHOLE is the biggest amount in the story.',
    rescue: 'Pip put a chip on the ALL TOGETHER bar for you. Now put the other two chips on the PARTS!',
  };
}

/** Target value of the single "Next ten" hop from `current` along `st.direction` (clamped to 0..120). */
export function friendlyTenTarget(
  st: Pick<NumberLineStoryProblem, 'direction'>,
  current: number,
): number {
  const delta =
    st.direction === 'add'
      ? (Math.floor(current / 10) + 1) * 10 - current
      : -(current % 10 === 0 ? 10 : current % 10);
  return Math.max(0, Math.min(120, current + delta));
}

export function numberLineHints(
  st: NumberLineStoryProblem,
  current: number,
  landedAt?: number | 'edge' | null,
): PipHints {
  const friendly = typeof landedAt === 'number' ? landedAt : friendlyTenTarget(st, current);
  return {
    strategy:
      st.direction === 'add'
        ? 'Hop to a friendly ten first, then take big +10 hops, then little +1 hops.'
        : 'Hop back to a friendly ten first, then take big -10 hops, then little -1 hops.',
    scaffold: 'Pip made the Next ten hop glow. That is a great first jump!',
    rescue:
      landedAt === 'edge'
        ? 'You are at the edge of the number line. Tap Reset, then hop from the start!'
        : `Pip made your first hop to the friendly ten, ${friendly}. Keep hopping!`,
  };
}

// ---------------------------------------------------------------------------
// Arena 4 — Insect Snow-Dome
// ---------------------------------------------------------------------------

export function grammarHints(w: GrammarSortWord): PipHints {
  return {
    strategy: `Ask about "${w.word}": can you see or hold it? Can you do it? Or does it tell what something is like?`,
    scaffold: `Pip lit up 3 test sentences. Which one sounds right with "${w.word}"?`,
    rescue: 'Pip closed one pillar that does not fit. Pick from the two left!',
  };
}

/** Three "does it sound right?" frames for Hint 2 (no category names). */
export function grammarFrames(w: GrammarSortWord): [string, string, string] {
  return [`I can see a ${w.word}.`, `I can ${w.word}.`, `It looks so ${w.word}.`];
}

export function pairHints(pair: WordPair): PipHints {
  return {
    strategy: 'Twins mean the same thing. Opposites flip the meaning, like hot and cold.',
    scaffold: `Pip lit up both words. Picture "${pair.left}" — then picture "${pair.right}". Same picture or flipped?`,
    rescue: `Try the sentence: "If it is ${pair.left}, it is ${pair.right}." Does that sound right, or silly?`,
  };
}

/** The three insect body segments, front -> middle -> back. */
export type InsectSegment = 'head' | 'thorax' | 'abdomen';
export const INSECT_SEGMENTS: readonly InsectSegment[] = ['head', 'thorax', 'abdomen'];

/**
 * Entomologist Build-a-Bug (v2.5 Wave B): 5 neutral-choice decisions — the front, middle and back
 * body slots, then where all 6 legs connect, then where both antennae go.
 */
export interface InsectBuildState {
  /** Segments already snapped into the front / middle / back slots (always filled front-first). */
  parts: ReadonlySet<string>;
  /** 0 until the legs question is solved, then 6. */
  legs: number;
  /** 0 until the antennae question is solved, then 2. */
  antennae: number;
}

export type InsectNextStep = 'body' | 'legs' | 'antennae';

export function insectNextStep(s: InsectBuildState): InsectNextStep {
  if (s.parts.size < 3) return 'body';
  if (s.legs < 6) return 'legs';
  return 'antennae';
}

/** The segment that answers the current Build-a-Bug question (never shown to Violet). */
export function insectExpectedSegment(s: InsectBuildState): InsectSegment {
  const next = insectNextStep(s);
  if (next === 'body') return INSECT_SEGMENTS[Math.min(s.parts.size, INSECT_SEGMENTS.length - 1)];
  return next === 'legs' ? 'thorax' : 'head';
}

/** Decisions still needed (each body slot, the legs question and the antennae question count once). */
export function insectStepsLeft(s: InsectBuildState): number {
  return Math.max(0, 3 - s.parts.size) + (s.legs < 6 ? 1 : 0) + (s.antennae < 2 ? 1 : 0);
}

/** Pip never makes the winning snap: with one decision left, Violet finishes it herself. */
export function insectRescueAllowed(s: InsectBuildState): boolean {
  return insectStepsLeft(s) > 1;
}

/** Hint 1 names each part's JOB (eyes / walking / tummy), never which part answers the question. */
const INSECT_STRATEGY =
  'Picture a real ladybug: the front part has the eyes, the middle part is the walking motor, and the back part is the tummy. Match each job!';

export function insectBuildHints(s: InsectBuildState): PipHints {
  const next = insectNextStep(s);
  if (!insectRescueAllowed(s)) {
    return {
      strategy: INSECT_STRATEGY,
      scaffold: 'Pip lit up your last question. Feelers smell and touch — which part has the eyes, too?',
      rescue: 'Just one snap left — you get to finish your insect!',
    };
  }
  return {
    strategy: INSECT_STRATEGY,
    scaffold:
      next === 'body'
        ? 'Pip lit up the glowing slot on your bug. Think about its job: eyes, walking, or tummy?'
        : next === 'legs'
          ? 'Pip lit up the leg question. Which part works like the bug\'s walking motor?'
          : 'Pip lit up the antenna question. Feelers smell and touch — which part has the eyes, too?',
    rescue: 'Pip closed one choice that does not fit. Pick from the two left!',
  };
}

const SLOT_TIPS: Record<InsectSegment, string> = {
  head: 'Not quite! The front slot holds the part with the eyes and the mouth.',
  thorax: 'Not quite! The middle slot holds the strong walking motor.',
  abdomen: 'Not quite! The back slot holds the big soft tummy.',
};

/** Gentle Pip micro-tip after a wrong Build-a-Bug pick: teaches the part's job, never names the answer. */
export function insectMicroTip(s: InsectBuildState, picked: InsectSegment): string {
  const next = insectNextStep(s);
  if (next === 'body') {
    if (s.parts.has(picked)) return 'Your bug already has that part — each part snaps on just once!';
    return SLOT_TIPS[insectExpectedSegment(s)];
  }
  if (next === 'legs') {
    return picked === 'head'
      ? 'Legs on the front part would bump the eyes! Legs grow from the sturdy walking motor.'
      : 'The tummy part is too soft for legs. Legs need the sturdy walking motor!';
  }
  return picked === 'thorax'
    ? 'The walking motor is busy with legs! Feelers smell and touch, so they sit right by the eyes.'
    : 'Feelers on the tummy could never smell flowers! They sit right by the eyes.';
}

export function creatureHints(cr: CreatureScan): PipHints {
  return {
    strategy: 'Scientist rule: count the body parts, the legs and the antennae. A true insect has exactly 3, 6 and 2.',
    scaffold: 'Pip lit up the legs, body parts and antennae right on the critter — count them closely!',
    rescue: `Pip checked the first rule: ${cr.bodyParts} body part${cr.bodyParts === 1 ? '' : 's'} (insects need 3). Now you check the legs and antennae!`,
  };
}

// ---------------------------------------------------------------------------
// Arena 5 — Cozy Cabin (Reading)
// ---------------------------------------------------------------------------

const STOP_WORDS = new Set(
  'a an the and or but to of in on at for with from by is was were are be been it its this that what why how who when did do does he she they his her their them i you we my your our as so not no yes up out into over then than there here have has had'.split(' '),
);

function contentWords(text: string): string[] {
  return (text.toLowerCase().match(/[a-z']+/g) ?? []).filter((w) => w.length > 2 && !STOP_WORDS.has(w));
}

/** Splits a paragraph into sentences (keeps closing quotes with their sentence). */
export function splitSentences(paragraph: string): string[] {
  return (paragraph.match(/[^.!?]+[.!?]+["”']?\s*/g) ?? [paragraph]).map((s) => s.trim()).filter(Boolean);
}

/**
 * The single passage sentence that holds the clue for `questionId` (Hint 2 highlights it).
 * Scored by content-word overlap with the question and its correct choice; a "paragraph N" /
 * "final sentence" hint is honoured first.
 */
export function findClueSentence(
  passage: ReadingPassage,
  questionId: string,
): { paragraph: number; sentence: number; text: string } | null {
  const q = passage.questions.find((item) => item.id === questionId);
  if (!q) return null;
  const all: { paragraph: number; sentence: number; text: string }[] = [];
  passage.paragraphs.forEach((para, p) => splitSentences(para).forEach((text, s) => all.push({ paragraph: p, sentence: s, text })));
  if (all.length === 0) return null;
  if (/final sentence|last sentence/i.test(q.hint)) return all[all.length - 1];
  const paraMatch = q.hint.match(/paragraph\s+(\d+)/i);
  const restrictTo = paraMatch ? Number(paraMatch[1]) - 1 : null;
  const keys = new Set([...contentWords(q.prompt), ...contentWords(q.choices[q.correctIndex] ?? '')]);
  let best = all[0];
  let bestScore = -1;
  for (const cand of all) {
    if (restrictTo !== null && cand.paragraph !== restrictTo) continue;
    const words = contentWords(cand.text);
    const score = words.reduce((acc, w) => acc + (keys.has(w) ? 1 : 0), 0);
    if (score > bestScore) {
      bestScore = score;
      best = cand;
    }
  }
  return best;
}

/** One wrong choice Pip gently closes on Hint 3 (deterministic: the first wrong one). */
export function wrongChoiceToClose(correctIndex: number, choiceCount: number, seed = 0): number {
  const wrong = Array.from({ length: choiceCount }, (_, i) => i).filter((i) => i !== correctIndex);
  return wrong.length ? wrong[Math.abs(seed) % wrong.length] : -1;
}

export function readingHints(): PipHints {
  return {
    strategy: 'Detective tip: find the question words in the story, then read the sentence right there.',
    scaffold: 'Pip lit up the clue sentence in the story. Read it again slowly!',
    rescue: 'Pip closed one choice that does not fit. Pick from the ones left!',
  };
}
