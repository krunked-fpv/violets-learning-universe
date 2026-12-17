/**
 * Arena 3 Story Problems QA (Playwright): the tap-to-place Parts & Whole bar (no dropdowns, one Check)
 * and the collision-proof Open Number Line. Drives the real built app (`dist/`), measures every
 * number-line `<text>` with getBoundingClientRect, and saves PNGs to `%TEMP%/krunked-qa-violet/`.
 *
 *   npm run build && node scripts/qa-a3-nl-ppw.mjs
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

const SEED = {
  version: 1,
  skyMode: 'day',
  qualityTier: 'tablet-cozy',
  readyCheckDone: true,
  completedArenas: [0, 1, 2, 3, 4],
  gems: 120,
  dailyBoards: {
    arena1: { soundboardTapped: [], sorterDone: false, forgeDone: false },
    arena2: { clockDone: false, coinsDone: false },
    arena3: { flashcardsDone: true, expandedDone: true, numberLineDone: false },
    arena4: { grammarDone: false, insectDone: false, movementDone: false },
    arena5: { readingDone: false, writingDone: false, easelDone: false },
  },
};

/** Story bars, in story order: [chip, slot] taps that build the right bar. */
const BARS = [
  [['?', 'whole'], ['37', 'p1'], ['25', 'p2']],
  [['64', 'whole'], ['28', 'p1'], ['?', 'p2']],
  [['42', 'whole'], ['15', 'p1'], ['?', 'p2']],
];
const ANSWERS = [62, 36, 27];

const wait = (page, ms) => page.waitForTimeout(ms);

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
    hOverflow: document.documentElement.scrollWidth > window.innerWidth + 1,
    scrollers,
  };
}

function rectsOf(sels) {
  const out = {};
  for (const s of sels) {
    const el = document.querySelector(s);
    out[s] = el ? (({ x, y, width, height }) => ({ x, y, width, height }))(el.getBoundingClientRect()) : null;
  }
  return out;
}

const maxShift = (a, b) => {
  let worst = 0;
  for (const k of Object.keys(a)) {
    if (!a[k] || !b[k]) continue;
    worst = Math.max(worst, Math.abs(a[k].y - b[k].y), Math.abs(a[k].height - b[k].height), Math.abs(a[k].x - b[k].x));
  }
  return Math.round(worst * 100) / 100;
};

/** Every number-line <text>: real boxes, pairwise overlaps, same-row min gap, current unobstructed. */
function svgTextMetrics() {
  const svg = document.querySelector('.number-line-svg');
  if (!svg) return null;
  const sr = svg.getBoundingClientRect();
  const texts = [...svg.querySelectorAll('text')].map((t) => {
    const r = t.getBoundingClientRect();
    return { text: t.textContent.trim(), cls: t.getAttribute('class'), l: r.left, r: r.right, t: r.top, b: r.bottom };
  });
  let overlaps = 0;
  let minGap = Infinity;
  const pairs = [];
  for (let i = 0; i < texts.length; i++) {
    for (let j = i + 1; j < texts.length; j++) {
      const a = texts[i];
      const b = texts[j];
      const vOver = a.t < b.b && b.t < a.b;
      if (!vOver) continue;
      const gap = Math.max(a.l, b.l) - Math.min(a.r, b.r);
      minGap = Math.min(minGap, gap);
      if (gap < 4) {
        overlaps++;
        pairs.push(`${a.text}|${b.text}:${gap.toFixed(1)}`);
      }
    }
  }
  const clipped = texts.filter((t) => t.l < sr.left - 0.5 || t.r > sr.right + 0.5 || t.t < sr.top - 0.5 || t.b > sr.bottom + 0.5).map((t) => t.text);
  const cur = svg.querySelector('text.nl-current');
  let currentUnobstructed = false;
  if (cur) {
    const r = cur.getBoundingClientRect();
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    currentUnobstructed = hit === cur && texts.filter((t) => t.cls !== 'nl-current').every((t) => t.r <= r.left || t.l >= r.right || t.b <= r.top || t.t >= r.bottom);
  }
  const tickXs = texts.filter((t) => t.cls !== 'nl-arc-label').map((t) => (t.l + t.r) / 2).sort((a, b) => a - b);
  const minTickCenterGap = tickXs.slice(1).reduce((m, x, i) => Math.min(m, x - tickXs[i]), Infinity);
  return {
    svg: [Math.round(sr.width), Math.round(sr.height)],
    viewBox: svg.getAttribute('viewBox'),
    count: texts.length,
    labels: texts.map((t) => t.text),
    current: cur?.textContent ?? null,
    currentIsLast: texts.at(-1)?.cls === 'nl-current',
    currentUnobstructed,
    overlaps,
    overlapPairs: pairs,
    minSameRowGap: Number.isFinite(minGap) ? Math.round(minGap * 10) / 10 : null,
    minTickCenterGap: Number.isFinite(minTickCenterGap) ? Math.round(minTickCenterGap * 10) / 10 : null,
    clipped,
  };
}

async function open(browser, vp, errors) {
  const ctx = await browser.newContext({ viewport: { width: vp.w, height: vp.h }, deviceScaleFactor: 1 });
  await ctx.addInitScript(([k, s]) => window.localStorage.setItem(k, JSON.stringify(s)), [STORAGE_KEY, SEED]);
  const page = await ctx.newPage();
  const tag = `${vp.w}x${vp.h}`;
  page.on('console', (m) => m.type() === 'error' && errors.console.push(`[${tag}] ${m.text()}`));
  page.on('pageerror', (e) => errors.page.push(`[${tag}] ${e.message}`));
  await page.goto(globalThis.__QA_URL__, { waitUntil: 'networkidle' });
  await page.waitForFunction(() => Boolean(window.__VIOLET_QA__), null, { timeout: 30000 });
  await wait(page, 900);
  await page.keyboard.press('3');
  await page.waitForSelector('.overlay-backdrop.is-focus .ppw-bar-gate', { timeout: 8000 });
  await wait(page, 700);
  return { ctx, page };
}

const tapChip = (page, v) =>
  page.evaluate((val) => [...document.querySelectorAll('[data-ppw-chip]')].find((b) => b.textContent.trim() === val).click(), v);
const tapSlot = (page, s) => page.click(`[data-ppw-slot="${s}"]`);
const hop = (page, d) => page.click(`[data-hop="${d}"]`);

async function buildBar(page, idx) {
  for (const [v, s] of BARS[idx]) {
    await tapChip(page, v);
    await tapSlot(page, s);
  }
  await page.click('[data-action="check-ppw"]');
  await page.waitForSelector('.nl-workspace', { timeout: 4000 });
  await wait(page, 250);
}

async function typeAnswer(page, n) {
  for (const d of String(n)) await page.click(`.touch-keypad [data-key="${d}"]`);
  await page.click('.touch-keypad [data-key="submit"]');
  await wait(page, 1000);
}

async function askPipAll(page, sels, base) {
  let shift = 0;
  let scroll = false;
  for (let i = 0; i < 3; i++) {
    await page.click('[data-action="ask-pip"]');
    await wait(page, 300);
    shift = Math.max(shift, maxShift(base, await page.evaluate(rectsOf, sels)));
    scroll ||= (await page.evaluate(pageMetrics)).vScroll;
  }
  return { shift, scroll };
}

const PPW_ZONES = ['.story-hero', '.ppw-bar-title', '.ppw-bar-model', '.ppw-chip-row'];
const NL_ZONES = ['.story-hero', '.number-line-svg', '.hop-buttons-row', '.nl-keypad-col'];

async function scenario(browser, vp, errors, shots) {
  const { ctx, page } = await open(browser, vp, errors);
  const res = { vp: `${vp.w}x${vp.h}` };
  try {
    // ---- Parts & Whole bar ----
    res.ppw = await page.evaluate(() => ({
      selects: document.querySelectorAll('.focus-studio select').length,
      coachText: /I told Coach my plan/.test(document.querySelector('.focus-studio').textContent),
      coachBtn: document.querySelectorAll('[data-action="coach-unlock"]').length,
      checkBtns: document.querySelectorAll('[data-action="check-ppw"]').length,
      chips: [...document.querySelectorAll('[data-ppw-chip]')].map((b) => b.textContent.trim()),
      title: document.querySelector('.ppw-bar-title')?.textContent.trim(),
      wholeTag: document.querySelector('[data-ppw-slot="whole"] .ppw-slot-tag')?.textContent.trim(),
      minChipH: Math.min(...[...document.querySelectorAll('[data-ppw-chip], [data-ppw-slot]')].map((b) => b.getBoundingClientRect().height)),
    }));
    res.ppw.layout = await page.evaluate(pageMetrics);
    const base = await page.evaluate(rectsOf, PPW_ZONES);
    if (shots.ppw) {
      await tapChip(page, '?');
      await tapSlot(page, 'whole');
      await tapChip(page, '37');
      await wait(page, 250);
      await page.screenshot({ path: path.join(OUT_DIR, shots.ppw) });
      res.ppw.shot = path.join(OUT_DIR, shots.ppw);
    }
    // Wrong Whole -> grounded feedback; tap-shift and Ask Pip shift
    await page.evaluate(() => {
      document.querySelector('.ppw-chip.is-picked')?.click(); // un-pick first, then take every chip back
      for (let el; (el = document.querySelector('.ppw-slot.is-filled')); ) el.click();
    });
    for (const [v, s] of [['37', 'whole'], ['25', 'p1'], ['?', 'p2']]) {
      await tapChip(page, v);
      await tapSlot(page, s);
    }
    res.ppw.shiftOnTaps = maxShift(base, await page.evaluate(rectsOf, PPW_ZONES));
    await page.click('[data-action="check-ppw"]');
    await wait(page, 520);
    res.ppw.wrongFeedback = await page.evaluate(() => document.querySelector('.pip-strip-text').textContent.trim());
    res.ppw.shiftOnWrong = maxShift(base, await page.evaluate(rectsOf, PPW_ZONES));
    const pipP = await askPipAll(page, PPW_ZONES, base);
    res.ppw.shiftWithPip = pipP.shift;
    res.ppw.vScrollWithPip = pipP.scroll;
    // Pip Clue 3 put ? on the Whole: finish the bar by hand
    await page.evaluate(() => {
      for (let el; (el = document.querySelector('.ppw-bar-parts .ppw-slot.is-filled')); ) el.click();
    });
    await tapChip(page, '37');
    await tapSlot(page, 'p1');
    await tapChip(page, '25');
    await tapSlot(page, 'p2');
    await page.click('[data-action="check-ppw"]');
    await page.waitForSelector('.nl-workspace', { timeout: 4000 });
    await wait(page, 250);
    res.nlOpenedFromSingleCheck = true;

    // Story 1 (+): next ten, +10, +10 (wait: 37 -> 40 -> 50 -> 60), then +1, +1
    for (const d of ['3', '10', '10', '1', '1']) await hop(page, d);
    res.story1 = await page.evaluate(svgTextMetrics);
    await typeAnswer(page, ANSWERS[0]);

    // Story 2: 64 -> 36 exactly as in the playtest
    await buildBar(page, 1);
    const nlBase = await page.evaluate(rectsOf, NL_ZONES);
    await hop(page, '-10');
    await hop(page, '-10');
    for (let i = 0; i < 8; i++) await hop(page, '-1');
    await wait(page, 150);
    res.nl64to36 = await page.evaluate(svgTextMetrics);
    res.nl64to36.shiftWhileHopping = maxShift(nlBase, await page.evaluate(rectsOf, NL_ZONES));
    res.nl64to36.layout = await page.evaluate(pageMetrics);
    if (shots.nl36) {
      await page.screenshot({ path: path.join(OUT_DIR, shots.nl36) });
      res.nl64to36.shot = path.join(OUT_DIR, shots.nl36);
    }
    if (shots.mobile) res.mobileBufs = [await page.screenshot()];
    const pipN = await askPipAll(page, NL_ZONES, nlBase);
    res.nl64to36.shiftWithPip = pipN.shift;
    res.nl64to36.vScrollWithPip = pipN.scroll;
    // Stacked phones: the keypad sits UNDER the Pip strip, so only the zones above the strip must hold still
    res.nl64to36.shiftWithPipAboveStrip = maxShift(nlBase, await page.evaluate(rectsOf, NL_ZONES.slice(0, 3)));

    // Stress: Reset, then 15x -1 (and the worst case: -10, -10, 15x -1)
    await page.click('[data-action="reset-hops"]');
    for (let i = 0; i < 15; i++) await hop(page, '-1');
    await wait(page, 150);
    res.spam15 = await page.evaluate(svgTextMetrics);
    res.spam15.layout = await page.evaluate(pageMetrics);
    res.spam15.shiftWhileHopping = maxShift(nlBase, await page.evaluate(rectsOf, NL_ZONES));
    if (shots.spam) {
      await page.screenshot({ path: path.join(OUT_DIR, shots.spam) });
      res.spam15.shot = path.join(OUT_DIR, shots.spam);
    }
    if (shots.mobile) res.mobileBufs.push(await page.screenshot());
    await page.click('[data-action="reset-hops"]');
    await hop(page, '-10');
    await hop(page, '-10');
    for (let i = 0; i < 15; i++) await hop(page, '-1');
    await wait(page, 150);
    res.spam15After20 = await page.evaluate(svgTextMetrics);
    // Land on 36 and solve
    await page.click('[data-action="reset-hops"]');
    await hop(page, '-10');
    await hop(page, '-10');
    for (let i = 0; i < 8; i++) await hop(page, '-1');
    await typeAnswer(page, ANSWERS[1]);

    // Story 3
    await buildBar(page, 2);
    for (const d of ['-2', '-10', '-1', '-1', '-1']) await hop(page, d);
    res.story3 = await page.evaluate(svgTextMetrics);
    await typeAnswer(page, ANSWERS[2]);
    res.completed = await page.evaluate(() => /Number-Block Quarry Mastered/.test(document.querySelector('.focus-studio').textContent));

    if (shots.mobile) {
      await page.close();
      const { ctx: c2, page: p2 } = await open(browser, vp, errors);
      await tapChip(p2, '?');
      await tapSlot(p2, 'whole');
      await tapChip(p2, '37');
      await wait(p2, 250);
      res.mobileBufs.unshift(await p2.screenshot());
      await c2.close();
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
  const report = { outDir: OUT_DIR, runs: [] };
  try {
    report.runs.push(
      await scenario(browser, { w: 1280, h: 720 }, errors, {
        ppw: 'a3-ppw-tap-bar-1280x720.png',
        nl36: 'a3-nl-64-to-36-1280x720.png',
        spam: 'a3-nl-spam-15x-1280x720.png',
      }),
    );
    const mobile = await scenario(browser, { w: 390, h: 844 }, errors, { mobile: true });
    report.mobileShot = await composite(browser, mobile.mobileBufs, 'a3-mobile-390x844.png');
    report.runs.push(mobile);
    report.runs.push(await scenario(browser, { w: 1024, h: 600 }, errors, {}));
  } finally {
    await browser.close();
    await new Promise((r) => server.close(r));
  }

  for (const r of report.runs) {
    const desk = r.vp === '1280x720' || r.vp === '1024x600';
    const p = r.ppw;
    if (p.selects || p.coachText || p.coachBtn) failures.push(`${r.vp}: old PPW controls still present`);
    if (p.checkBtns !== 1) failures.push(`${r.vp}: ${p.checkBtns} Check buttons`);
    if (p.minChipH < 48) failures.push(`${r.vp}: tap target ${p.minChipH}px < 48`);
    if (!/^Build the story bar — put \? on what we need to find$/.test(p.title)) failures.push(`${r.vp}: title ${p.title}`);
    if (!/PART/.test(p.wrongFeedback)) failures.push(`${r.vp}: wrong-whole feedback ${p.wrongFeedback}`);
    if (p.shiftOnTaps > 1 || p.shiftOnWrong > 1 || p.shiftWithPip > 1) failures.push(`${r.vp}: PPW shift taps=${p.shiftOnTaps} wrong=${p.shiftOnWrong} pip=${p.shiftWithPip}`);
    if (p.layout.hOverflow || p.layout.hScrollInner) failures.push(`${r.vp}: PPW horizontal overflow`);
    if (desk && (p.layout.vScroll || p.vScrollWithPip)) failures.push(`${r.vp}: PPW vertical scroll`);
    for (const k of ['story1', 'nl64to36', 'spam15', 'spam15After20', 'story3']) {
      const m = r[k];
      if (!m) {
        failures.push(`${r.vp} ${k}: no number line`);
        continue;
      }
      if (m.overlaps) failures.push(`${r.vp} ${k}: ${m.overlaps} overlapping text boxes ${m.overlapPairs}`);
      if (m.clipped.length) failures.push(`${r.vp} ${k}: clipped ${m.clipped}`);
      if (!m.currentIsLast || !m.currentUnobstructed) failures.push(`${r.vp} ${k}: current landing obstructed`);
      if (m.minTickCenterGap !== null && m.minTickCenterGap < 34) failures.push(`${r.vp} ${k}: tick gap ${m.minTickCenterGap}`);
    }
    if (r.nl64to36.current !== '36') failures.push(`${r.vp}: 64->36 landed on ${r.nl64to36.current}`);
    for (const v of ['64', '54', '44', '36']) if (!r.nl64to36.labels.includes(v)) failures.push(`${r.vp}: 64->36 missing ${v}`);
    const pipShift = desk ? r.nl64to36.shiftWithPip : r.nl64to36.shiftWithPipAboveStrip;
    if (r.nl64to36.shiftWhileHopping > 1 || r.spam15.shiftWhileHopping > 1 || pipShift > 1) failures.push(`${r.vp}: NL shift ${r.nl64to36.shiftWhileHopping}/${r.spam15.shiftWhileHopping}/${pipShift}`);
    for (const m of [r.nl64to36.layout, r.spam15.layout]) if (m.hOverflow || m.hScrollInner) failures.push(`${r.vp}: NL horizontal overflow`);
    if (desk && (r.nl64to36.layout.vScroll || r.nl64to36.vScrollWithPip)) failures.push(`${r.vp}: NL vertical scroll`);
    if (!r.completed) failures.push(`${r.vp}: Story Problems did not complete`);
  }
  if (errors.console.length || errors.page.length) failures.push(`runtime errors ${JSON.stringify(errors)}`);

  const strip = (o) => JSON.parse(JSON.stringify(o, (k, v) => (k === 'mobileBufs' || k === 'scrollers' ? undefined : v)));
  console.log(JSON.stringify({ ...strip(report), consoleErrors: errors.console.length, pageErrors: errors.page.length, failures }, null, 2));
  if (STRICT && failures.length) process.exit(1);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
