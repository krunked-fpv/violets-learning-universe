/**
 * Playtest V5 QA sweep (Playwright): keypad-free Coin Checkout with real US coins, premise → question
 * hierarchy on the Time Story, and single-focus Tens & Ones. Drives the real built app (`dist/`), measures
 * and saves PNGs to `%TEMP%/krunked-qa-violet/` (never inside the repo).
 *
 *   npm run build && node scripts/qa-playtest-v5.mjs
 *
 * Env: QA_STRICT=0 to report without failing.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { findChromiumExecutable, startStaticServer } from './snap-universe.mjs';

const DIST_DIR = path.resolve(process.cwd(), 'dist');
const OUT_DIR = path.join(os.tmpdir(), 'krunked-qa-violet');
const STRICT = process.env.QA_STRICT !== '0';
const STORAGE_KEY = 'violets_learning_universe_v1';

const board = (over = {}) => ({
  arena1: { soundboardTapped: [], sorterDone: false, forgeDone: false, ...(over.arena1 ?? {}) },
  arena2: { clockDone: false, coinsDone: false, ...(over.arena2 ?? {}) },
  arena3: { flashcardsDone: false, expandedDone: false, numberLineDone: false, ...(over.arena3 ?? {}) },
  arena4: { grammarDone: false, insectDone: false, movementDone: false, ...(over.arena4 ?? {}) },
  arena5: { readingDone: false, writingDone: false, easelDone: false, ...(over.arena5 ?? {}) },
});

const seedOf = (dailyBoards) => ({
  version: 1,
  skyMode: 'day',
  qualityTier: 'tablet-cozy',
  readyCheckDone: true,
  completedArenas: [0, 1, 2, 3, 4],
  gems: 120,
  dailyBoards,
});

const COIN_SEED = seedOf(board({ arena2: { clockDone: true } }));
const CLOCK_SEED = seedOf(board());
const EXP_SEED = seedOf(board({ arena3: { flashcardsDone: true } }));

const wait = (page, ms) => page.waitForTimeout(ms);

/** Scroll / overflow state of the open Focus Studio. */
function pageMetrics() {
  const backdrop = document.querySelector('.overlay-backdrop.is-focus');
  const panel = backdrop?.querySelector('.overlay-panel');
  const studio = backdrop?.querySelector('.focus-studio');
  const scrollers = [backdrop, panel, studio].filter(Boolean).map((el) => ({
    sel: el.className.split(' ')[0],
    scrollHeight: el.scrollHeight,
    clientHeight: el.clientHeight,
    scrollWidth: el.scrollWidth,
    clientWidth: el.clientWidth,
  }));
  return {
    vScroll: scrollers.some((s) => s.scrollHeight > s.clientHeight + 1),
    hScrollInner: scrollers.some((s) => s.scrollWidth > s.clientWidth + 1),
    scrollers,
    hOverflow: document.documentElement.scrollWidth > window.innerWidth + 1,
    docScrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  };
}

/** Rects (y / height) of the named selectors, for layout-shift probes. */
function rectsOf(sels) {
  const out = {};
  for (const s of sels) {
    const el = document.querySelector(s);
    out[s] = el ? (({ x, y, width, height }) => ({ x, y, width, height }))(el.getBoundingClientRect()) : null;
  }
  return out;
}

/**
 * Layout shift between two rect snapshots: vertical position (and height) of every zone. Centered zones
 * whose text legitimately changes width (kicker, goal pill) are not counted on x.
 */
const maxShift = (a, b) => {
  let worst = 0;
  for (const k of Object.keys(a)) {
    if (!a[k] || !b[k]) continue;
    worst = Math.max(worst, Math.abs(a[k].y - b[k].y), Math.abs(a[k].height - b[k].height));
  }
  return Math.round(worst * 100) / 100;
};

async function openArena(browser, vp, seed, key, errors) {
  const ctx = await browser.newContext({ viewport: { width: vp.w, height: vp.h }, deviceScaleFactor: 1 });
  await ctx.addInitScript(([k, s]) => window.localStorage.setItem(k, JSON.stringify(s)), [STORAGE_KEY, seed]);
  const page = await ctx.newPage();
  const tag = `${key}@${vp.w}x${vp.h}`;
  page.on('console', (m) => m.type() === 'error' && errors.console.push(`[${tag}] ${m.text()}`));
  page.on('pageerror', (e) => errors.page.push(`[${tag}] ${e.message}`));
  await page.goto(globalThis.__QA_URL__, { waitUntil: 'networkidle' });
  await page.waitForFunction(() => Boolean(window.__VIOLET_QA__), null, { timeout: 30000 });
  await wait(page, 900);
  await page.keyboard.press(key);
  await page.waitForSelector('.overlay-backdrop.is-focus .focus-studio', { timeout: 8000 });
  await wait(page, 800);
  return { ctx, page };
}

// ---------------------------------------------------------------------------------------------
// Coin Checkout
// ---------------------------------------------------------------------------------------------
function coinMetrics() {
  const studio = document.querySelector('.overlay-backdrop.is-focus .focus-studio');
  const px = (sel) => {
    const el = document.querySelector(sel);
    return el ? parseFloat(getComputedStyle(el).fontSize) : 0;
  };
  const coins = {};
  for (const btn of document.querySelectorAll('[data-add-coin]')) {
    const svg = btn.querySelector('svg.us-coin');
    coins[btn.dataset.addCoin] = svg ? Math.round(svg.getBoundingClientRect().width * 10) / 10 : 0;
  }
  const labelBottoms = [...document.querySelectorAll('.coin-pick-label')].map((l) => l.getBoundingClientRect().bottom);
  const wells = [...document.querySelectorAll('.coin-well')].map((w) => w.getBoundingClientRect().height);
  const track = document.querySelector('.deck-track')?.getBoundingClientRect();
  const lead = document.querySelector('.coin-lead')?.getBoundingClientRect();
  const cue = document.querySelector('.coin-cue')?.getBoundingClientRect();
  const card = document.querySelector('.coin-card')?.getBoundingClientRect();
  const center = (r) => (r ? r.x + r.width / 2 : 0);
  return {
    keypadCount: studio.querySelectorAll('.touch-keypad, .kp-btn').length,
    howMuchPrompt: /How much money/i.test(studio.textContent),
    typingCopy: /type the (total|answer)/i.test(studio.textContent),
    payButtons: studio.querySelectorAll('[data-action="pay-coins"]').length,
    coinDiameters: coins,
    sizeOrderOk: coins.Q > coins.N && coins.N > coins.P && coins.P > coins.D,
    labelBaselineSpread: Math.round((Math.max(...labelBottoms) - Math.min(...labelBottoms)) * 100) / 100,
    wellHeights: [...new Set(wells)],
    pennyFace: document.querySelector('[data-add-coin="P"] radialGradient stop:nth-child(2)')?.getAttribute('stop-color'),
    premisePx: px('.coin-lead'),
    pricePx: px('.coin-lead .price-pill'),
    cuePx: px('.coin-cue'),
    trackAbovePremise: Boolean(track && lead && track.bottom <= lead.top),
    premiseAboveCue: Boolean(lead && cue && lead.bottom <= cue.top + 1),
    premiseCenterOffset: Math.round(Math.abs(center(lead) - center(card)) * 10) / 10,
    cueCenterOffset: Math.round(Math.abs(center(cue) - center(card)) * 10) / 10,
    trayText: document.querySelector('.mat-count-hint')?.textContent.replace(/\s+/g, ' ').trim(),
  };
}

async function coinScenario(browser, vp, errors, opts) {
  const { ctx, page } = await openArena(browser, vp, COIN_SEED, '2', errors);
  const res = { tag: `coins@${vp.w}x${vp.h}` };
  try {
    res.metrics = await page.evaluate(coinMetrics);
    const shiftSels = ['.coin-card', '.deck-track', '.coin-hero', '.coin-tray-buttons', '.checkout-mat', '.coin-pay-row'];
    const before = await page.evaluate(rectsOf, shiftSels);
    await page.click('[data-add-coin="Q"]');
    await wait(page, 350);
    const afterTap = await page.evaluate(rectsOf, shiftSels);
    res.shiftOnCoinTap = maxShift(before, afterTap);
    await page.click('[data-remove-coin="0"]');
    await wait(page, 300);
    // Pay with the exact change, biggest first (taps only — zero keyboard input)
    const price = await page.evaluate(() => parseInt(document.querySelector('.coin-lead .price-pill').textContent, 10));
    let remaining = price;
    for (const [id, v] of [['Q', 25], ['D', 10], ['N', 5], ['P', 1]]) {
      while (remaining >= v) {
        await page.click(`[data-add-coin="${id}"]`);
        await wait(page, 120);
        remaining -= v;
      }
    }
    await wait(page, 300);
    const afterPlace = await page.evaluate(rectsOf, shiftSels);
    res.shiftAfterPlacing = maxShift(before, afterPlace);
    res.placed = await page.evaluate(() => document.querySelectorAll('.placed-coin').length);
    res.trayTextPlaced = await page.evaluate(() => document.querySelector('.mat-count-hint').textContent.replace(/\s+/g, ' ').trim());
    res.layout = await page.evaluate(pageMetrics);
    if (opts.shot) {
      await page.screenshot({ path: path.join(OUT_DIR, opts.shot) });
      res.shot = path.join(OUT_DIR, opts.shot);
    }
    if (opts.mobileShot) res.mobileBuf = await page.screenshot({ fullPage: false });
    // Every Ask Pip clue level (1–3): still zero scroll, zero shift
    res.layoutWithPip = await page.evaluate(pageMetrics);
    res.shiftWithPip = 0;
    for (let lvl = 1; lvl <= 3; lvl++) {
      await page.click('[data-action="ask-pip"]');
      await wait(page, 300);
      res.shiftWithPip = Math.max(res.shiftWithPip, maxShift(afterPlace, await page.evaluate(rectsOf, shiftSels)));
      const lm = await page.evaluate(pageMetrics);
      if (lm.vScroll) res.layoutWithPip = lm;
    }
    await page.click('[data-action="pay-coins"]');
    await wait(page, 150);
    res.solvedByPay = await page.evaluate(() => document.querySelector('.coin-layout').classList.contains('is-solved'));
    res.paidFeedback = await page.evaluate(() => document.querySelector('.pip-strip-text')?.textContent.trim());
  } finally {
    await ctx.close();
  }
  return res;
}

// ---------------------------------------------------------------------------------------------
// Time Story (drive read → set → AM/PM through the real UI)
// ---------------------------------------------------------------------------------------------
async function driveToTimeStory(page) {
  for (let guard = 0; guard < 40; guard++) {
    const pk = await page.evaluate(() => document.querySelector('.focus-studio .studio-card')?.getAttribute('data-pk'));
    if (pk === 's1-story') return true;
    if (pk === 's1-read') {
      const t = await page.evaluate(() => {
        const ang = [...document.querySelectorAll('.clock-hand-g')].map((g) => parseFloat(/rotate\(([-\d.]+)/.exec(g.getAttribute('transform'))[1]));
        const minute = Math.round(ang[1] / 6) % 60;
        const hour = Math.floor(ang[0] / 30 + 1e-6) % 12 || 12;
        return `${hour}${String(minute).padStart(2, '0')}`;
      });
      for (const d of t) await page.keyboard.press(d);
      await page.keyboard.press('Enter');
      await wait(page, 950);
    } else if (pk === 's1-set') {
      const goal = await page.evaluate(() => document.querySelector('.clock-goal-time').textContent.trim());
      const [gh, gm] = goal.split(':').map(Number);
      for (let g = 0; g < 12; g++) {
        const [, m] = await page.evaluate(() => document.querySelector('.clock-digital-readout strong').textContent.split(':').map(Number));
        if (m === gm) break;
        await page.click('[data-clock-delta="m:5"]');
      }
      for (let g = 0; g < 12; g++) {
        const [h] = await page.evaluate(() => document.querySelector('.clock-digital-readout strong').textContent.split(':').map(Number));
        if (h % 12 === gh % 12) break;
        await page.click('[data-clock-delta="h:1"]');
      }
      await page.click('[data-action="check-set-clock"]');
      await wait(page, 950);
    } else if (pk === 's1-ampm') {
      const idx = await page.evaluate(() => document.querySelector('.ampm-card')?.getAttribute('data-pk'));
      await page.click('[data-lever="AM"]');
      await page.click('[data-action="check-ampm"]');
      await wait(page, 250);
      const moved = await page.evaluate((prev) => document.querySelector('.ampm-card')?.getAttribute('data-pk') !== prev || document.querySelector('.ampm-card.is-solved') !== null, idx);
      if (!moved) {
        await wait(page, 450);
        await page.click('[data-lever="PM"]');
        await page.click('[data-action="check-ampm"]');
      }
      await wait(page, 950);
    } else {
      return false;
    }
  }
  return false;
}

function storyMetrics() {
  const px = (el) => (el ? parseFloat(getComputedStyle(el).fontSize) : 0);
  const track = document.querySelector('.deck-track');
  const lead = document.querySelector('.story-hero .story-lead');
  const q = document.querySelector('.story-hero .story-question');
  const card = document.querySelector('.focus-studio .studio-card');
  const r = (el) => el?.getBoundingClientRect();
  const center = (b) => (b ? b.x + b.width / 2 : 0);
  const digit0 = document.querySelector('.touch-keypad .kp-digit[data-key="0"]');
  const digit8 = document.querySelector('.touch-keypad .kp-digit[data-key="8"]');
  return {
    premise: lead?.textContent.replace(/\s+/g, ' ').trim(),
    question: q?.textContent.replace(/\s+/g, ' ').trim(),
    premisePx: px(lead),
    premiseColor: lead ? getComputedStyle(lead).color : '',
    numberPills: lead ? [...lead.querySelectorAll('.story-num')].map((s) => s.textContent) : [],
    questionPx: px(q),
    trackAbovePremise: Boolean(track && lead && r(track).bottom <= r(lead).top),
    premiseAboveQuestion: Boolean(lead && q && r(lead).bottom <= r(q).top + 1),
    premiseCenterOffset: Math.round(Math.abs(center(r(lead)) - center(r(card))) * 10) / 10,
    questionCenterOffset: Math.round(Math.abs(center(r(q)) - center(r(card))) * 10) / 10,
    keypadDigitFont: digit0 ? getComputedStyle(digit0).fontFamily : '',
    keypadDigitWeight: digit0 ? getComputedStyle(digit0).fontWeight : '',
    keypadDigitNumeric: digit0 ? getComputedStyle(digit0).fontVariantNumeric : '',
    keypadDigitPx: px(digit0),
    has0and8: Boolean(digit0 && digit8),
  };
}

async function storyScenario(browser, vp, errors, opts) {
  const { ctx, page } = await openArena(browser, vp, CLOCK_SEED, '2', errors);
  const res = { tag: `time-story@${vp.w}x${vp.h}` };
  try {
    res.reached = await driveToTimeStory(page);
    await wait(page, 400);
    res.metrics = await page.evaluate(storyMetrics);
    res.layout = await page.evaluate(pageMetrics);
    if (opts.shot) {
      await page.screenshot({ path: path.join(OUT_DIR, opts.shot) });
      res.shot = path.join(OUT_DIR, opts.shot);
      const kp = await page.$('.touch-keypad .keypad-grid');
      if (kp) {
        const zoom = path.join(OUT_DIR, 'ux-keypad-digits-zoom.png');
        await kp.screenshot({ path: zoom });
        res.keypadZoom = zoom;
      }
    }
    const sels = ['.focus-studio .studio-card', '.deck-track', '.story-hero', '.story-hero .story-question', '.clock-face-wrap', '.clock-side-panel .touch-keypad'];
    const before = await page.evaluate(rectsOf, sels);
    await page.click('.touch-keypad [data-key="4"]');
    await wait(page, 150);
    res.shiftOnKeypadTap = maxShift(before, await page.evaluate(rectsOf, sels));
    await page.click('.touch-keypad [data-key="clear"]');
    // Every Ask Pip clue level (1–3): zero shift, zero scroll
    res.shiftOnPipAndTap = res.shiftOnKeypadTap;
    res.layoutWithPip = await page.evaluate(pageMetrics);
    for (let lvl = 1; lvl <= 3; lvl++) {
      await page.click('[data-action="ask-pip"]');
      await wait(page, 300);
      res.shiftOnPipAndTap = Math.max(res.shiftOnPipAndTap, maxShift(before, await page.evaluate(rectsOf, sels)));
      const lm = await page.evaluate(pageMetrics);
      if (lm.vScroll) res.layoutWithPip = lm;
    }
  } finally {
    await ctx.close();
  }
  return res;
}

// ---------------------------------------------------------------------------------------------
// Add Tens & Ones (single focus)
// ---------------------------------------------------------------------------------------------
function expMetrics() {
  const card = document.querySelector('.exp-card');
  if (!card) return null;
  const visible = (el) => {
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none';
  };
  const boxes = [...card.querySelectorAll('.math-hero-answer')].filter(visible);
  const clone = card.cloneNode(true);
  clone.querySelectorAll('.feedback-banner, .touch-keypad').forEach((el) => el.remove());
  const qMarks = (clone.textContent.match(/\?/g) ?? []).length;
  const eq = card.querySelector('.exp-active-eq');
  const eqPx = eq ? parseFloat(getComputedStyle(eq).fontSize) : 0;
  let biggestOther = 0;
  let biggestOtherSel = '';
  const studio = document.querySelector('.overlay-backdrop.is-focus .focus-studio');
  for (const el of studio.querySelectorAll('*')) {
    if (!(el instanceof HTMLElement) || !visible(el)) continue;
    if (eq && (eq.contains(el) || el.contains(eq))) continue;
    if (el.closest('.kp-btn, .keypad-display, svg')) continue;
    const ownText = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim().length > 0);
    if (!ownText) continue;
    const f = parseFloat(getComputedStyle(el).fontSize);
    if (f > biggestOther) {
      biggestOther = f;
      biggestOtherSel = `${el.tagName.toLowerCase()}.${[...el.classList].join('.')}`;
    }
  }
  const cardR = card.getBoundingClientRect();
  const eqR = eq?.getBoundingClientRect();
  const sumOf = (s) => s.split('+').reduce((a, n) => a + Number(n.trim()), 0);
  const texts = [...card.querySelectorAll('.exp-goal-pill, .math-hero-equation, .split-equation-tag, .tally-math, .feedback-banner')]
    .map((e) => e.textContent.replace(/\s+/g, ' ').trim())
    .join(' | ');
  const falseEqs = [];
  for (const m of texts.matchAll(/(\d+(?:\s*\+\s*\d+)*)\s*=\s*(\d+(?:\s*\+\s*\d+)*)/g)) {
    const end = m.index + m[0].length;
    if (/^\s*\+/.test(texts.slice(end)) || /\+\s*$/.test(texts.slice(0, m.index))) continue;
    if (sumOf(m[1]) !== sumOf(m[2])) falseEqs.push(m[0]);
  }
  const goal = card.querySelector('.exp-goal-pill');
  return {
    step: card.dataset.expStep,
    goal: goal?.textContent.replace(/\s+/g, ' ').trim(),
    goalPx: goal ? parseFloat(getComputedStyle(goal).fontSize) : 0,
    goalDone: goal?.classList.contains('is-done') ?? false,
    goalColor: goal ? getComputedStyle(goal).color : '',
    kicker: card.querySelector('.exp-kicker')?.textContent.trim(),
    active: card.querySelector('.exp-active-slot')?.textContent.replace(/\s+/g, ' ').trim(),
    activeBoxes: boxes.length,
    qMarks,
    eqPx,
    eqIsLargest: eq ? eqPx > biggestOther : null,
    biggestOther: `${biggestOther}px ${biggestOtherSel}`,
    eqCenterOffset: eqR ? Math.round(Math.abs(eqR.x + eqR.width / 2 - (cardR.x + cardR.width / 2)) * 10) / 10 : null,
    falseEqs,
  };
}

async function expandedScenario(browser, vp, errors, opts) {
  const { ctx, page } = await openArena(browser, vp, EXP_SEED, '3', errors);
  const res = { tag: `expanded@${vp.w}x${vp.h}`, steps: [] };
  const sels = ['.exp-card', '.exp-goal-pill', '.exp-hero', '.exp-kicker', '.exp-active-slot', '.block-pair-grid'];
  let base = null;
  try {
    for (let guard = 0; guard < 24; guard++) {
      const m = await page.evaluate(expMetrics);
      if (!m) break;
      const rects = await page.evaluate(rectsOf, sels);
      base ??= rects;
      m.shiftVsFirstStep = maxShift(base, rects);
      m.zoneY = Object.fromEntries(Object.entries(rects).map(([k, r]) => [k, r ? [Math.round(r.y * 10) / 10, Math.round(r.height * 10) / 10] : null]));
      m.layout = await page.evaluate(pageMetrics);
      const shot = opts.shots?.[m.step];
      if (shot) {
        await page.screenshot({ path: path.join(OUT_DIR, shot) });
        m.shot = path.join(OUT_DIR, shot);
      }
      if (opts.mobileStep === m.step && !res.mobileBuf) res.mobileBuf = await page.screenshot();
      res.steps.push(m);
      const nums = await page.evaluate(() => {
        const el = document.querySelector('[data-exp-a]');
        return { a: Number(el.dataset.expA), b: Number(el.dataset.expB) };
      });
      const aT = Math.floor(nums.a / 10) * 10;
      const bT = Math.floor(nums.b / 10) * 10;
      const answers = {
        'split-a-tens': aT,
        'split-a-ones': nums.a % 10,
        'split-b-tens': bT,
        'split-b-ones': nums.b % 10,
        'sum-tens': aT + bT,
        'sum-ones': (nums.a % 10) + (nums.b % 10),
        'final-sum': nums.a + nums.b,
      };
      if (m.step === 'shatter-a' || m.step === 'shatter-b') {
        await page.click(`[data-action="${m.step}"]`);
      } else if (m.step === 'bundle') {
        await page.click('[data-action="bundle-ten"]');
      } else {
        if (m.step === 'sum-tens' && opts.pipAt === 'sum-tens' && !res.layoutWithPip) {
          res.shiftWithPip = 0;
          res.layoutWithPip = await page.evaluate(pageMetrics);
          for (let lvl = 1; lvl <= 3; lvl++) {
            await page.click('[data-action="ask-pip"]');
            await wait(page, 300);
            res.shiftWithPip = Math.max(res.shiftWithPip, maxShift(rects, await page.evaluate(rectsOf, sels)));
            const lm = await page.evaluate(pageMetrics);
            if (lm.vScroll) res.layoutWithPip = lm;
          }
        }
        for (const d of String(answers[m.step])) await page.keyboard.press(d);
        const typed = await page.evaluate(rectsOf, sels);
        m.shiftWhileTyping = maxShift(rects, typed);
        await page.keyboard.press('Enter');
        if (m.step === 'final-sum') {
          await wait(page, 200);
          const solved = await page.evaluate(expMetrics);
          res.solved = { goal: solved.goal, goalDone: solved.goalDone, goalColor: solved.goalColor, active: solved.active, falseEqs: solved.falseEqs };
          if (opts.shots?.solved) {
            await page.screenshot({ path: path.join(OUT_DIR, opts.shots.solved) });
            res.solved.shot = path.join(OUT_DIR, opts.shots.solved);
          }
          if (opts.onlyFirst) break;
          await wait(page, 900);
          base = null;
          continue;
        }
      }
      await wait(page, 520);
    }
  } finally {
    await ctx.close();
  }
  return res;
}

async function composite(browser, bufs, file) {
  const ctx = await browser.newContext({ viewport: { width: 390 * bufs.length + 12 * (bufs.length + 1), height: 844 + 24 } });
  const page = await ctx.newPage();
  const imgs = bufs.map((b) => `<img src="data:image/png;base64,${b.toString('base64')}" width="390" height="844">`).join('');
  await page.setContent(`<body style="margin:0;padding:12px;display:flex;gap:12px;background:#0b0820">${imgs}</body>`);
  await page.screenshot({ path: path.join(OUT_DIR, file) });
  await ctx.close();
  return path.join(OUT_DIR, file);
}

async function run() {
  if (!fs.existsSync(path.join(DIST_DIR, 'index.html'))) throw new Error('Run `npm run build` first.');
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const { server, port } = await startStaticServer(DIST_DIR);
  globalThis.__QA_URL__ = `http://127.0.0.1:${port}/`;
  const browser = await chromium.launch({
    headless: true,
    executablePath: findChromiumExecutable(),
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
  });
  const errors = { console: [], page: [] };
  const failures = [];
  const report = { outDir: OUT_DIR };
  const desk = { w: 1280, h: 720 };
  try {
    // ---- 1280x720 ----
    report.coins = await coinScenario(browser, desk, errors, { shot: 'ux-coin-checkout-1280x720.png' });
    report.story = await storyScenario(browser, desk, errors, { shot: 'ux-time-story-1280x720.png' });
    report.expanded = await expandedScenario(browser, desk, errors, {
      shots: {
        'sum-tens': 'ux-expanded-step1-tens-1280x720.png',
        'sum-ones': 'ux-expanded-step2-ones-1280x720.png',
        'final-sum': 'ux-expanded-step3-total-1280x720.png',
        solved: 'ux-expanded-solved-1280x720.png',
      },
      pipAt: 'sum-tens',
    });

    // ---- Mobile / tablet overflow sweep ----
    report.sweep = [];
    for (const vp of [{ w: 390, h: 844 }, { w: 844, h: 390 }, { w: 1024, h: 600 }]) {
      const mobile = vp.w === 390;
      const c = await coinScenario(browser, vp, errors, { mobileShot: mobile });
      const s = await storyScenario(browser, vp, errors, {});
      const e = await expandedScenario(browser, vp, errors, { onlyFirst: true, mobileStep: mobile ? 'sum-tens' : null });
      if (mobile && c.mobileBuf && e.mobileBuf) {
        report.mobileShot = await composite(browser, [c.mobileBuf, e.mobileBuf], 'ux-coin-and-expanded-mobile-390x844.png');
      }
      report.sweep.push({
        vp: `${vp.w}x${vp.h}`,
        coins: { hOverflow: c.layout.hOverflow || c.layoutWithPip.hOverflow, hScrollInner: c.layout.hScrollInner, vScroll: c.layout.vScroll, solvedByPay: c.solvedByPay, keypadCount: c.metrics.keypadCount, sizes: c.metrics.coinDiameters, labelSpread: c.metrics.labelBaselineSpread },
        story: { reached: s.reached, hOverflow: s.layout.hOverflow, hScrollInner: s.layout.hScrollInner, vScroll: s.layout.vScroll, premisePx: s.metrics.premisePx, questionPx: s.metrics.questionPx },
        expanded: {
          hOverflow: e.steps.some((x) => x.layout.hOverflow),
          hScrollInner: e.steps.some((x) => x.layout.hScrollInner),
          vScroll: e.steps.some((x) => x.layout.vScroll),
          maxBoxes: Math.max(...e.steps.map((x) => x.activeBoxes)),
          eqPx: [...new Set(e.steps.filter((x) => x.eqPx).map((x) => x.eqPx))],
          maxShift: Math.max(...e.steps.map((x) => x.shiftVsFirstStep)),
          zones: e.steps.map((x) => `${x.step}: grid ${x.zoneY['.block-pair-grid']} hero ${x.zoneY['.exp-hero']}`),
        },
      });
    }
  } finally {
    await browser.close();
    await new Promise((r) => server.close(r));
  }

  // ---- Assertions ----
  const c = report.coins;
  if (c.metrics.keypadCount !== 0) failures.push(`coin keypad count ${c.metrics.keypadCount}`);
  if (c.metrics.howMuchPrompt || c.metrics.typingCopy) failures.push('coin checkout still shows typing copy');
  if (!c.metrics.sizeOrderOk) failures.push(`coin size order ${JSON.stringify(c.metrics.coinDiameters)}`);
  if (c.metrics.labelBaselineSpread > 0.5) failures.push(`coin label baseline spread ${c.metrics.labelBaselineSpread}px`);
  if (!c.metrics.trackAbovePremise || !c.metrics.premiseAboveCue) failures.push('coin: progress → premise → cue order broken');
  if (c.payButtons === 0) failures.push('no pay button');
  if (!c.solvedByPay) failures.push('coin checkout did not solve via ✓ Pay');
  if (c.layout.vScroll || c.layoutWithPip.vScroll) failures.push(`coin vertical scroll ${JSON.stringify(c.layoutWithPip.scrollers)}`);
  if (c.shiftOnCoinTap > 1 || c.shiftAfterPlacing > 1 || c.shiftWithPip > 1) failures.push(`coin layout shift tap=${c.shiftOnCoinTap} place=${c.shiftAfterPlacing} pip=${c.shiftWithPip}`);
  const s = report.story;
  if (!s.reached) failures.push('could not reach Time Story');
  if (!s.metrics.trackAbovePremise || !s.metrics.premiseAboveQuestion) failures.push('time story: progress → premise → question order broken');
  if (s.metrics.premisePx < 20 || s.metrics.premisePx > 24) failures.push(`premise ${s.metrics.premisePx}px not 20–24`);
  if (s.metrics.questionPx < 28 || s.metrics.questionPx > 34) failures.push(`question ${s.metrics.questionPx}px not 28–34`);
  if (!/Plus Jakarta/.test(s.metrics.keypadDigitFont)) failures.push(`keypad digit font ${s.metrics.keypadDigitFont}`);
  if (s.layout.vScroll || s.layoutWithPip.vScroll) failures.push('time story vertical scroll');
  if (s.shiftOnPipAndTap > 1) failures.push(`time story shift ${s.shiftOnPipAndTap}`);
  const e = report.expanded;
  for (const st of e.steps) {
    if (st.activeBoxes > 1 || st.qMarks > 1) failures.push(`expanded ${st.step}: ${st.activeBoxes} boxes / ${st.qMarks} ?`);
    if (st.falseEqs.length) failures.push(`expanded ${st.step}: false math ${st.falseEqs}`);
    if (st.eqPx && st.eqPx < 38) failures.push(`expanded ${st.step}: eq ${st.eqPx}px < 38`);
    if (st.eqIsLargest === false) failures.push(`expanded ${st.step}: eq not largest (${st.biggestOther})`);
    if (st.eqCenterOffset !== null && st.eqCenterOffset > 2) failures.push(`expanded ${st.step}: eq off-center ${st.eqCenterOffset}px`);
    if (st.layout.vScroll) failures.push(`expanded ${st.step}: vertical scroll`);
    if (st.shiftVsFirstStep > 1) failures.push(`expanded ${st.step}: hero shifted ${st.shiftVsFirstStep}px between steps`);
    if ((st.shiftWhileTyping ?? 0) > 1) failures.push(`expanded ${st.step}: shift while typing ${st.shiftWhileTyping}`);
  }
  if (e.layoutWithPip?.vScroll) failures.push('expanded vertical scroll with Ask Pip');
  if ((e.shiftWithPip ?? 0) > 1) failures.push(`expanded shift with Ask Pip ${e.shiftWithPip}`);
  for (const row of report.sweep) {
    for (const k of ['coins', 'story', 'expanded']) {
      if (row[k].hOverflow || row[k].hScrollInner) failures.push(`${k}@${row.vp}: horizontal overflow`);
    }
    if (!row.story.reached) failures.push(`story@${row.vp}: not reached`);
    if (!row.coins.solvedByPay) failures.push(`coins@${row.vp}: pay failed`);
    if (row.expanded.maxBoxes > 1) failures.push(`expanded@${row.vp}: ${row.expanded.maxBoxes} boxes`);
  }
  if (errors.console.length || errors.page.length) failures.push(`runtime errors ${JSON.stringify(errors)}`);

  const strip = (o) => JSON.parse(JSON.stringify(o, (k, v) => (k === 'mobileBuf' ? undefined : v)));
  console.log(JSON.stringify({ ...strip(report), consoleErrors: errors.console.length, pageErrors: errors.page.length, failures }, null, 2));
  if (STRICT && failures.length) process.exit(1);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
