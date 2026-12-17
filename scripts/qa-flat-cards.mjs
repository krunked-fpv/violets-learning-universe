/**
 * Flat-card QA sweep (Playwright): opens every Arena Focus Studio from a built `dist/`, measures the
 * foreground hero question, zero-scroll / zero-overflow / zero-shift, and saves PNGs to
 * `%TEMP%/krunked-qa-violet/` (never inside the repo).
 *
 *   npm run build && node scripts/qa-flat-cards.mjs
 *
 * Env: QA_PREFIX (default "flat"), QA_ONLY=comma list of scenario ids, QA_STRICT=0 to report without failing.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { findChromiumExecutable, startStaticServer } from './snap-universe.mjs';

const DIST_DIR = path.resolve(process.cwd(), 'dist');
const OUT_DIR = path.join(os.tmpdir(), 'krunked-qa-violet');
const PREFIX = process.env.QA_PREFIX || 'flat';
const STRICT = process.env.QA_STRICT !== '0';
const STORAGE_KEY = 'violets_learning_universe_v1';
const WORDS = ['pause', 'cause', 'sauce', 'haunt', 'straw', 'crawl', 'awful', 'hawk', 'taught', 'caught'];

const board = (over = {}) => ({
  arena1: { soundboardTapped: [], sorterDone: false, forgeDone: false, ...(over.arena1 ?? {}) },
  arena2: { clockDone: false, coinsDone: false, ...(over.arena2 ?? {}) },
  arena3: { flashcardsDone: false, expandedDone: false, numberLineDone: false, ...(over.arena3 ?? {}) },
  arena4: { grammarDone: false, insectDone: false, movementDone: false, ...(over.arena4 ?? {}) },
  arena5: { readingDone: false, writingDone: false, easelDone: false, ...(over.arena5 ?? {}) },
});

const baseSeed = (dailyBoards) => ({
  skyMode: 'day',
  qualityTier: 'tablet-cozy',
  readyCheckDone: true,
  completedArenas: [0, 1, 2, 3, 4],
  gems: 120,
  dailyBoards,
});

const typeDigits = async (page, digits) => {
  for (const d of digits) await page.keyboard.press(d);
};

/** Reads the active Arena 3 expanded-form step from the live prompt and answers it truthfully. */
async function solveExpandedUntil(page, stopAt, stopProblem = 0) {
  let problem = 0;
  let lastA = null;
  for (let guard = 0; guard < 40; guard++) {
    const step = await page.evaluate(() => document.querySelector('[data-exp-step]')?.getAttribute('data-exp-step'));
    const nums = await page.evaluate(() => {
      const el = document.querySelector('[data-exp-a]');
      return el ? { a: Number(el.getAttribute('data-exp-a')), b: Number(el.getAttribute('data-exp-b')) } : null;
    });
    if (!step || !nums) return step;
    if (lastA !== null && nums.a !== lastA) problem++;
    lastA = nums.a;
    if (step === stopAt && problem === stopProblem) return step;
    const { a, b } = nums;
    const aT = Math.floor(a / 10) * 10;
    const bT = Math.floor(b / 10) * 10;
    const answers = {
      'split-a-tens': aT,
      'split-a-ones': a % 10,
      'split-b-tens': bT,
      'split-b-ones': b % 10,
      'sum-tens': aT + bT,
      'sum-ones': (a % 10) + (b % 10),
      'final-sum': a + b,
    };
    if (step === 'shatter-a' || step === 'shatter-b') {
      await page.click(`[data-action="${step}"]`);
    } else if (step === 'bundle') {
      await page.click('[data-action="bundle-ten"]');
    } else {
      await typeDigits(page, String(answers[step]));
      await page.keyboard.press('Enter');
    }
    await page.waitForTimeout(520);
  }
  return null;
}

const SCENARIOS = [
  { id: 'arena0-launchpad', key: '0', seed: baseSeed(board()), hero: '.arena-hero-prompt' },
  {
    id: 'arena1-spelling',
    key: '1',
    seed: baseSeed(board({ arena1: { soundboardTapped: WORDS } })),
    hero: '.arena-hero-prompt',
  },
  {
    id: 'arena1-forge',
    key: '1',
    seed: baseSeed(board({ arena1: { soundboardTapped: WORDS, sorterDone: true } })),
    hero: '.arena-hero-prompt',
  },
  { id: 'arena2-clock', key: '2', seed: baseSeed(board()), hero: '.arena-hero-prompt', math: true },
  {
    id: 'arena2-coins',
    key: '2',
    seed: baseSeed(board({ arena2: { clockDone: true } })),
    // Keypad-free checkout (Playtest V5): the hero is the 1-line "Tap coins to pay" cue under the price premise
    hero: '.arena-hero-prompt',
    sentence: true,
  },
  { id: 'arena3-facts', key: '3', seed: baseSeed(board()), hero: '.math-hero-equation', math: true },
  {
    id: 'arena3-expanded',
    key: '3',
    seed: baseSeed(board({ arena3: { flashcardsDone: true } })),
    hero: '.math-hero-equation',
    math: true,
    // Solve the guided 48 + 35, then walk 56 + 27 up to its final total: truthful tens/ones/trade lines on screen
    act: async (page) => {
      await solveExpandedUntil(page, 'final-sum', 1);
    },
  },
  {
    id: 'arena3-numberline',
    key: '3',
    seed: baseSeed(board({ arena3: { flashcardsDone: true, expandedDone: true } })),
    hero: '.arena-hero-prompt',
    math: true,
    sentence: true,
  },
  { id: 'arena4-grammar', key: '4', seed: baseSeed(board()), hero: '.arena-hero-prompt' },
  { id: 'arena5-story', key: '5', seed: baseSeed(board()), hero: '.arena-hero-prompt' },
  {
    id: 'arena5-writing',
    key: '5',
    seed: baseSeed(board({ arena5: { readingDone: true } })),
    hero: '.arena-hero-prompt',
  },
];

const SHOT_FILES = {
  'arena3-expanded@1280x720': 'flat-arena3-expanded-1280x720.png',
  'arena3-facts@1280x720': 'flat-arena3-facts-1280x720.png',
  'arena3-numberline@1280x720': 'flat-arena3-numberline-1280x720.png',
  'arena2-clock@1280x720': 'flat-arena2-clock-1280x720.png',
  'arena1-spelling@1280x720': 'flat-arena1-spelling-1280x720.png',
  'arena4-grammar@1280x720': 'flat-arena4-grammar-1280x720.png',
  'arena5-story@1280x720': 'flat-arena5-story-1280x720.png',
  'arena3-expanded@390x844': 'flat-arena3-mobile-390x844.png',
};

const VIEWPORTS = [
  { w: 1280, h: 720, full: true },
  { w: 390, h: 844 },
  { w: 844, h: 390 },
  { w: 1024, h: 600 },
];

/** In-page metrics for the open Focus Studio. */
function measure(heroSel) {
  const panel = document.querySelector('.overlay-backdrop.is-focus .overlay-panel');
  const studio = document.querySelector('.overlay-backdrop.is-focus .focus-studio');
  const backdrop = document.querySelector('.overlay-backdrop.is-focus');
  const hero = document.querySelector(heroSel);
  const px = (el) => (el ? parseFloat(getComputedStyle(el).fontSize) : 0);
  const visible = (el) => {
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none';
  };
  const heroSize = px(hero);
  // Largest helper/title text on the card that is NOT part of the hero question itself
  let biggestOther = 0;
  let biggestOtherSel = '';
  if (studio) {
    for (const el of studio.querySelectorAll('*')) {
      if (!(el instanceof HTMLElement) || !visible(el)) continue;
      if (hero && (hero.contains(el) || el.contains(hero))) continue;
      if (el.closest('.math-hero-answer, .keypad-display, .kp-btn, .qwerty-key, svg, .complete-emblem')) continue;
      const ownText = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim().length > 0);
      if (!ownText) continue;
      const fs = px(el);
      if (fs > biggestOther) {
        biggestOther = fs;
        biggestOtherSel = `${el.tagName.toLowerCase()}.${[...el.classList].join('.')}`;
      }
    }
  }
  const scrollers = [backdrop, panel, studio].filter(Boolean).map((el) => ({
    sel: el.className.split(' ')[0],
    scrollHeight: el.scrollHeight,
    clientHeight: el.clientHeight,
  }));
  const vScroll = scrollers.some((s) => s.scrollHeight > s.clientHeight + 1);
  return {
    heroFound: Boolean(hero),
    heroText: hero ? hero.textContent.replace(/\s+/g, ' ').trim() : '',
    heroFontPx: heroSize,
    heroWhiteSpace: hero ? getComputedStyle(hero).whiteSpace : '',
    heroLines: hero ? Math.round(hero.getBoundingClientRect().height / (parseFloat(getComputedStyle(hero).lineHeight) || heroSize * 1.2)) : 0,
    biggestOther,
    biggestOtherSel,
    scrollers,
    vScroll,
    docScrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
    hOverflow: document.documentElement.scrollWidth > window.innerWidth + 1,
    studioBox: studio ? studio.getBoundingClientRect().toJSON() : null,
    // A nowrap hero wider than its own box (or poking past the studio) is clipped even with no page overflow
    heroClipped: hero
      ? hero.scrollWidth > hero.clientWidth + 1 ||
        (studio ? hero.getBoundingClientRect().right > studio.getBoundingClientRect().right + 1 : false)
      : false,
  };
}

async function openArena(page, scenario) {
  await page.keyboard.press(scenario.key);
  await page.waitForSelector('.overlay-backdrop.is-focus .focus-studio', { timeout: 8000 });
  await page.waitForTimeout(700);
  if (scenario.act) await scenario.act(page);
  await page.waitForTimeout(300);
}

/** Layout-shift probe: card box before vs. after a harmless interaction (Ask Pip open + a keypad tap). */
async function shiftProbe(page) {
  const box = () =>
    page.evaluate(() => {
      const el = document.querySelector('.overlay-backdrop.is-focus .studio-card, .overlay-backdrop.is-focus .beacon-layout');
      const hero = document.querySelector('.math-hero-equation, .arena-hero-prompt');
      return {
        card: el ? el.getBoundingClientRect().toJSON() : null,
        hero: hero ? hero.getBoundingClientRect().toJSON() : null,
      };
    });
  const before = await box();
  const pipBtn = await page.$('[data-action="ask-pip"]');
  if (pipBtn) {
    await pipBtn.click();
    await page.waitForTimeout(250);
  }
  const kp = await page.$('.touch-keypad [data-key="1"]');
  if (kp) {
    await kp.click();
    await page.waitForTimeout(120);
  }
  const after = await box();
  const d = (a, b, k) => (a && b ? Math.abs(a[k] - b[k]) : 0);
  return {
    pipOpened: Boolean(pipBtn),
    heroShift: Math.max(d(before.hero, after.hero, 'y'), d(before.hero, after.hero, 'height')),
    cardTopShift: d(before.card, after.card, 'y'),
  };
}

async function run() {
  if (!fs.existsSync(path.join(DIST_DIR, 'index.html'))) throw new Error('Run `npm run build` first.');
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const { server, port } = await startStaticServer(DIST_DIR);
  const url = `http://127.0.0.1:${port}/`;
  const browser = await chromium.launch({
    headless: true,
    executablePath: findChromiumExecutable(),
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
  });
  const only = process.env.QA_ONLY ? process.env.QA_ONLY.split(',') : null;
  const report = [];
  const errors = { console: [], page: [] };
  const failures = [];
  try {
    for (const sc of SCENARIOS.filter((s) => !only || only.includes(s.id))) {
      for (const vp of VIEWPORTS) {
        const ctx = await browser.newContext({ viewport: { width: vp.w, height: vp.h }, deviceScaleFactor: 1 });
        await ctx.addInitScript(
          ([key, seed]) => window.localStorage.setItem(key, JSON.stringify(seed)),
          [STORAGE_KEY, { version: 1, ...sc.seed }],
        );
        const page = await ctx.newPage();
        const tag = `${sc.id}@${vp.w}x${vp.h}`;
        page.on('console', (m) => m.type() === 'error' && errors.console.push(`[${tag}] ${m.text()}`));
        page.on('pageerror', (e) => errors.page.push(`[${tag}] ${e.message}`));
        await page.goto(url, { waitUntil: 'networkidle' });
        await page.waitForFunction(() => Boolean(window.__VIOLET_QA__), null, { timeout: 30000 });
        await page.waitForTimeout(900);
        await openArena(page, sc);
        const m = await page.evaluate(measure, sc.hero);
        const row = { tag, ...m };
        const shotName = SHOT_FILES[tag] ?? `${PREFIX}-${sc.id}-${vp.w}x${vp.h}.png`;
        if (vp.full || SHOT_FILES[tag]) {
          await page.screenshot({ path: path.join(OUT_DIR, shotName) });
          row.shot = path.join(OUT_DIR, shotName);
        }
        if (vp.full) {
          Object.assign(row, await shiftProbe(page));
          const pipM = await page.evaluate(measure, sc.hero);
          row.vScrollWithPip = pipM.vScroll;
          row.pipScrollers = pipM.scrollers;
          if (!m.heroFound) failures.push(`${tag}: no hero ${sc.hero}`);
          // Equations stay >= 36px; multi-word sentence questions are a balanced 28–34px (Playtest V5)
          if (sc.math && !sc.sentence && m.heroFontPx < 36) failures.push(`${tag}: math hero ${m.heroFontPx}px < 36px`);
          if (sc.sentence && (m.heroFontPx < 28 || m.heroFontPx > 34))
            failures.push(`${tag}: sentence question ${m.heroFontPx}px outside 28–34px`);
          if (m.heroFound && m.heroFontPx <= m.biggestOther)
            failures.push(`${tag}: hero ${m.heroFontPx}px not larger than ${m.biggestOtherSel} ${m.biggestOther}px`);
          if (sc.math && !sc.sentence && m.heroWhiteSpace !== 'nowrap') failures.push(`${tag}: math hero white-space ${m.heroWhiteSpace}`);
          if (m.vScroll) failures.push(`${tag}: vertical scroll ${JSON.stringify(m.scrollers)}`);
          if (pipM.vScroll) failures.push(`${tag}: vertical scroll with Ask Pip ${JSON.stringify(pipM.scrollers)}`);
          if (row.heroShift > 1) failures.push(`${tag}: hero shifted ${row.heroShift}px on interaction`);
        }
        if (m.heroClipped) failures.push(`${tag}: hero text clipped`);
        if (m.hOverflow) failures.push(`${tag}: horizontal overflow ${m.docScrollWidth} > ${m.innerWidth}`);
        report.push(row);
        await ctx.close();
      }
    }
  } finally {
    await browser.close();
    await new Promise((r) => server.close(r));
  }
  if (errors.console.length || errors.page.length) failures.push(`runtime errors ${JSON.stringify(errors)}`);
  const summary = report.map((r) => ({
    tag: r.tag,
    hero: r.heroText.slice(0, 60),
    heroPx: r.heroFontPx,
    nowrap: r.heroWhiteSpace,
    nextBiggest: `${r.biggestOther}px ${r.biggestOtherSel}`,
    vScroll: r.vScroll,
    vScrollPip: r.vScrollWithPip,
    hOverflow: r.hOverflow,
    heroClipped: r.heroClipped,
    heroShift: r.heroShift,
    shot: r.shot,
  }));
  console.log(JSON.stringify({ outDir: OUT_DIR, consoleErrors: errors.console.length, pageErrors: errors.page.length, summary, failures }, null, 2));
  if (STRICT && failures.length) process.exit(1);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
