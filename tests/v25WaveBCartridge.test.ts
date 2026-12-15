import { describe, expect, it } from 'vitest';
import { hashSeed, hearWordPill, shuffleDeck, shuffleNoTriples } from '../src/arenas/studioKit';
import { CARTRIDGE_2026_12_14 as CART } from '../src/weeks/2026-12-14';

const pad2 = (n: number) => String(n).padStart(2, '0');

/** True when `text` contains `token` as a whole word / whole number (so 25 never matches 125 or 2:25's "2"). */
function hasToken(text: string, token: string | number): boolean {
  const esc = String(token).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(^|[^A-Za-z0-9])${esc}($|[^A-Za-z0-9])`, 'i').test(text);
}

describe('v2.5 Wave B — cartridge zero-spoiler lock (every built-in hint is strategy-only)', () => {
  it('Arena 3 Open Number Line hints never reveal the landing number', () => {
    expect(CART.arena3.storyProblems).toHaveLength(3);
    for (const st of CART.arena3.storyProblems) {
      expect(hasToken(st.hint, st.targetAnswer), `${st.id}: ${st.hint}`).toBe(false);
      // No "= answer" arithmetic and no hop chain that spells the landing spot
      expect(st.hint, st.id).not.toMatch(new RegExp(`=\\s*${st.targetAnswer}\\b`));
      if (st.missingRole === 'whole') expect(hasToken(st.hint, st.whole), st.id).toBe(false);
      else expect(hasToken(st.hint, st.part2), st.id).toBe(false);
    }
  });

  it('Arena 2 elapsed-time hints never count out the finish time (cocoa break included)', () => {
    for (const p of CART.arena2.timeStories) {
      expect(hasToken(p.hint, `${p.answerHour}:${pad2(p.answerMinute)}`), `${p.id}: ${p.hint}`).toBe(false);
      expect(hasToken(p.hint, p.answerMinute), `${p.id} names the finish minute: ${p.hint}`).toBe(false);
      expect(p.hint, p.id).not.toMatch(/\bpast\s+\d{1,2}:\d{2}/i);
    }
    const cocoa = CART.arena2.timeStories.find((p) => p.id === 'ts1')!;
    expect(cocoa.hint).not.toMatch(/5, 10, 15, 20/);
  });

  it('Arena 2 AM/PM hints never say AM or PM', () => {
    for (const s of CART.arena2.amPmStories) {
      expect(s.hint, s.id).not.toMatch(/\b(AM|PM)\b|a\.m\.|p\.m\./i);
    }
  });

  it('Arena 4 grammar coaching never names a word class; Arena 5 reading hints never quote the right choice', () => {
    for (const w of CART.arena4.grammarWords) {
      // The answer is the word class (the word itself is printed on the card)
      expect(w.hint, w.word).not.toMatch(/\b(noun|verb|adjective)s?\b/i);
    }
    for (const p of CART.arena5.passages) {
      for (const q of p.questions) {
        expect(q.hint.toLowerCase(), q.id).not.toContain(q.choices[q.correctIndex].toLowerCase());
      }
    }
  });

  it('Arena 1 spelling hints never spell the word', () => {
    for (const w of CART.spellingWords) {
      expect(hasToken(w.nonSpoilerHint, w.word), w.word).toBe(false);
      expect(hasToken(w.sentenceClue, w.word), w.word).toBe(false);
    }
  });
});

describe('v2.5 Wave B — Insect vs. Impostor creature pool', () => {
  const pool = CART.arena4.creatures;

  it('mixes real 6-legged insects with classic impostors (spider, centipede, roly-poly)', () => {
    const insects = pool.filter((c) => c.isInsect);
    const impostors = pool.filter((c) => !c.isInsect);
    expect(insects.length).toBeGreaterThanOrEqual(3);
    expect(impostors.length).toBeGreaterThanOrEqual(3);
    expect(new Set(pool.map((c) => c.id)).size).toBe(pool.length);
    for (const name of ['Ladybug', 'Firefly', 'Monarch']) {
      expect(insects.some((c) => c.name.includes(name)), name).toBe(true);
    }
    for (const name of ['Spider', 'Centipede', 'Roly-Poly']) {
      expect(impostors.some((c) => c.name.includes(name)), name).toBe(true);
    }
  });

  it('every verdict is scientifically consistent with the scientist rule (3 parts + 6 legs + 2 antennae)', () => {
    for (const c of pool) {
      const followsRule = c.bodyParts === 3 && c.legs === 6 && c.antennae === 2;
      expect(c.isInsect, c.id).toBe(followsRule);
      expect(c.group === 'insect', c.id).toBe(c.isInsect);
      expect(c.fact.length, c.id).toBeGreaterThan(20);
    }
  });
});

describe('v2.5 Wave B — shared deterministic deck helpers', () => {
  const SEEDS = ['2026-12-14:2026-12-14', '2026-12-14:2026-12-15', '2026-12-14:2026-12-16', 'a', 'b', 'zzz', ''];

  it('shuffleDeck never returns the raw source order, keeps every card and never stacks 3 of a kind', () => {
    const src = ['n1', 'n2', 'n3', 'n4', 'v1', 'v2', 'v3', 'v4', 'j1', 'j2', 'j3', 'j4'];
    const group = (s: string) => s[0];
    for (const seed of SEEDS) {
      const deck = shuffleDeck(src, group, seed);
      expect(deck).toHaveLength(src.length);
      expect([...deck].sort()).toEqual([...src].sort());
      expect(deck.join(',')).not.toBe(src.join(','));
      expect(deck.map(group).join('')).not.toBe(src.map(group).join(''));
      for (let i = 2; i < deck.length; i++) {
        expect(group(deck[i]) === group(deck[i - 1]) && group(deck[i]) === group(deck[i - 2]), `${seed}: ${deck}`).toBe(false);
      }
      expect(shuffleDeck(src, group, seed)).toEqual(deck); // deterministic
    }
  });

  it('shuffleDeck reorders a single-group deck and leaves tiny decks alone', () => {
    const one = ['a', 'b', 'c', 'd'];
    for (const seed of SEEDS) expect(shuffleDeck(one, () => 'x', seed).join('')).not.toBe('abcd');
    expect(shuffleDeck(['only'], () => 'x', 'seed')).toEqual(['only']);
    expect(shuffleDeck([], () => 'x', 'seed')).toEqual([]);
  });

  it('hashSeed is stable FNV-1a and shuffleNoTriples stays deterministic', () => {
    expect(hashSeed('')).toBe(2166136261);
    expect(hashSeed('2026-12-14')).toBe(hashSeed('2026-12-14'));
    expect(hashSeed('a')).not.toBe(hashSeed('b'));
    expect(shuffleNoTriples([1, 2, 3, 4, 5], String, 9)).toEqual(shuffleNoTriples([1, 2, 3, 4, 5], String, 9));
  });

  it('hearWordPill renders a crisp "Hear <word>" speaker pill with safe text only', () => {
    const html = hearWordPill('snowflake');
    expect(html).toContain('data-hear-word="snowflake"');
    expect(html).toContain('Hear &ldquo;snowflake&rdquo;');
    expect(html).toContain('<svg');
    expect(hearWordPill('<img src=x onerror=1>')).not.toMatch(/<img|onerror=1|[<>]img/);
  });
});
