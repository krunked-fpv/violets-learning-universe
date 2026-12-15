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
  'breakfast', 'morning', 'sunrise', 'wake', 'woke', 'school bell', 'lunch', 'afternoon',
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
        strategy: '10 Ones make 1 new Ten! Bundle them up.',
        scaffold: 'Pip made the Bundle button shimmer. Tap it!',
        rescue: 'Tap the shimmering Bundle button — that is the whole first step!',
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
    scaffold: 'Pip lit up the WHOLE bar. The WHOLE is the biggest amount in the story.',
    rescue: 'Pip set the WHOLE for you. Now you choose the two PARTS!',
  };
}

export function numberLineHints(st: NumberLineStoryProblem, current: number): PipHints {
  const friendly =
    st.direction === 'add' ? (Math.floor(current / 10) + 1) * 10 : current % 10 === 0 ? current - 10 : current - (current % 10);
  return {
    strategy:
      st.direction === 'add'
        ? 'Hop to a friendly ten first, then take big +10 hops, then little +1 hops.'
        : 'Hop back to a friendly ten first, then take big -10 hops, then little -1 hops.',
    scaffold: 'Pip made the Friendly-10 hop glow. That is a great first jump!',
    rescue: `Pip made your first hop to the friendly ten, ${friendly}. Keep hopping!`,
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

export interface InsectBuildState {
  parts: ReadonlySet<string>;
  legs: number;
  antennae: number;
}

export type InsectNextStep = 'body' | 'legs' | 'antennae';

export function insectNextStep(s: InsectBuildState): InsectNextStep {
  if (s.parts.size < 3) return 'body';
  if (s.legs < 6) return 'legs';
  return 'antennae';
}

/** Snaps still needed (each leg pair counts as one snap). */
export function insectStepsLeft(s: InsectBuildState): number {
  return Math.max(0, 3 - s.parts.size) + Math.ceil(Math.max(0, 6 - s.legs) / 2) + Math.max(0, 2 - s.antennae);
}

/** Pip never makes the winning snap: with one snap left, Violet finishes it herself. */
export function insectRescueAllowed(s: InsectBuildState): boolean {
  return insectStepsLeft(s) > 1;
}

export function insectBuildHints(s: InsectBuildState): PipHints {
  const next = insectNextStep(s);
  if (!insectRescueAllowed(s)) {
    return {
      strategy: 'Every true insect has 3 body parts, 6 legs on the middle part, and 2 antennae on the head.',
      scaffold: 'Pip lit up the last group you still need. One more snap!',
      rescue: 'Just one snap left — you get to finish your insect!',
    };
  }
  return {
    strategy: 'Every true insect has 3 body parts, 6 legs on the middle part, and 2 antennae on the head.',
    scaffold:
      next === 'body'
        ? 'Pip lit up the body-part buttons. Snap on all 3 parts first!'
        : next === 'legs'
          ? 'Pip lit up the leg buttons. Which body part holds all 6 legs?'
          : 'Pip lit up the antenna button. Antennae go on the head!',
    rescue:
      next === 'body'
        ? 'Pip snapped on the next body part for you. Keep building!'
        : next === 'legs'
          ? 'Pip attached the first pair of legs for you. You add the rest!'
          : 'Pip added one antenna for you. You add the last one!',
  };
}

export function creatureHints(cr: CreatureScan): PipHints {
  return {
    strategy: 'Scientist rule: count the body parts, then count the legs. Insects have exactly 3 and 6.',
    scaffold: 'Pip lit up Body Parts and Legs. Compare each number to 3 and 6.',
    rescue: `Pip checked the first rule: ${cr.bodyParts} body part${cr.bodyParts === 1 ? '' : 's'} (insects need 3). Now you check the legs!`,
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
