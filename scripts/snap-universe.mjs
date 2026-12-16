import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const DIST_DIR = path.resolve(process.cwd(), 'dist');
const OUT_DIR = path.join(os.tmpdir(), 'krunked-qa-violet');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.mp3': 'audio/mpeg',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
};

export function findChromiumExecutable() {
  const localAppData = process.env.LOCALAPPDATA || '';
  const msPlaywright = path.join(localAppData, 'ms-playwright');
  if (fs.existsSync(msPlaywright)) {
    const entries = fs
      .readdirSync(msPlaywright)
      .filter((d) => d.startsWith('chromium-'))
      .sort()
      .reverse();
    for (const dir of entries) {
      const candidates = [
        path.join(msPlaywright, dir, 'chrome-win', 'chrome.exe'),
        path.join(msPlaywright, dir, 'chrome-win64', 'chrome.exe'),
      ];
      for (const c of candidates) {
        if (fs.existsSync(c)) return c;
      }
    }
  }
  const edgePaths = [
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  ];
  for (const p of edgePaths) {
    if (fs.existsSync(p)) return p;
  }
  return undefined;
}

export function isPathInsideRoot(rootRealPath, candidatePath) {
  const rel = path.relative(rootRealPath, candidatePath);
  if (rel === '') return true;
  if (path.isAbsolute(rel)) return false;
  if (rel === '..' || rel.startsWith(`..${path.sep}`) || rel.startsWith('../')) return false;
  return true;
}

export function resolveSafeStaticPath(rootDir, rawUrlPath) {
  const rootRealPath = fs.realpathSync(path.resolve(rootDir));
  let decodedPath;
  try {
    decodedPath = decodeURIComponent(rawUrlPath);
  } catch {
    return { status: 400, filePath: null };
  }
  if (decodedPath.includes('\0')) {
    return { status: 400, filePath: null };
  }

  const normalizedPosix = decodedPath.replace(/\\/g, '/');
  if (normalizedPosix.split('/').some((seg) => seg === '..')) {
    return { status: 403, filePath: null };
  }

  const relativePath = normalizedPosix.replace(/^\/+/, '');
  const candidate = path.resolve(rootRealPath, relativePath);
  if (!isPathInsideRoot(rootRealPath, candidate)) {
    return { status: 403, filePath: null };
  }

  let resolvedPath = candidate;
  if (fs.existsSync(resolvedPath)) {
    const realCandidate = fs.realpathSync(resolvedPath);
    if (!isPathInsideRoot(rootRealPath, realCandidate)) {
      return { status: 403, filePath: null };
    }
    if (fs.statSync(realCandidate).isDirectory()) {
      resolvedPath = path.join(realCandidate, 'index.html');
    } else {
      resolvedPath = realCandidate;
    }
  }

  if (!fs.existsSync(resolvedPath)) {
    resolvedPath = path.join(rootRealPath, 'index.html');
  }

  if (!fs.existsSync(resolvedPath)) {
    return { status: 404, filePath: null };
  }

  const finalRealPath = fs.realpathSync(resolvedPath);
  if (!isPathInsideRoot(rootRealPath, finalRealPath) || !fs.statSync(finalRealPath).isFile()) {
    return { status: 403, filePath: null };
  }

  return { status: 200, filePath: finalRealPath };
}

export function startStaticServer(rootDir) {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Method Not Allowed');
        return;
      }

      let rawPathname;
      try {
        const reqUrl = new URL(req.url || '/', 'http://127.0.0.1');
        rawPathname = reqUrl.pathname;
      } catch {
        res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Bad Request');
        return;
      }

      const resolved = resolveSafeStaticPath(rootDir, rawPathname);
      if (resolved.status !== 200 || !resolved.filePath) {
        const msg =
          resolved.status === 400
            ? 'Bad Request'
            : resolved.status === 403
              ? 'Forbidden'
              : 'Not Found';
        res.writeHead(resolved.status, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end(msg);
        return;
      }

      const ext = path.extname(resolved.filePath).toLowerCase();
      res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
      if (req.method === 'HEAD') {
        res.end();
        return;
      }
      const stream = fs.createReadStream(resolved.filePath);
      stream.on('error', () => {
        if (!res.headersSent) {
          res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
        }
        res.end();
      });
      stream.pipe(res);
    });
    server.on('error', reject);
    // Port 0 = OS ephemeral port (never touches :4242, :4319, or :5050)
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, port: addr.port });
    });
  });
}

async function assertNoOverflow(page, label) {
  const metrics = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  if (metrics.scrollWidth > metrics.innerWidth + 1) {
    throw new Error(
      `Horizontal overflow on ${label}: scrollWidth=${metrics.scrollWidth} > innerWidth=${metrics.innerWidth}`,
    );
  }
}

/**
 * Typography audit: the self-hosted faces must actually be loaded and in use, no element may
 * fall back to an OS face as its primary family, and nothing may render in (faux) italics.
 */
async function auditTypography(page, label) {
  const report = await page.evaluate(async () => {
    await document.fonts.ready;
    const loaded = [...document.fonts].filter((f) => f.status === 'loaded').map((f) => f.family.replace(/["']/g, ''));
    const italic = [];
    const offStack = [];
    for (const el of document.querySelectorAll('body *')) {
      if (!(el instanceof HTMLElement) || !el.offsetParent || !el.textContent?.trim()) continue;
      const cs = getComputedStyle(el);
      if (cs.fontStyle !== 'normal') italic.push(`${el.tagName}.${el.className}`);
      const first = cs.fontFamily.split(',')[0].replace(/["']/g, '').trim();
      if (first !== 'Plus Jakarta Sans Variable' && first !== 'JetBrains Mono Variable') {
        offStack.push(`${el.tagName}.${el.className}: ${first}`);
      }
    }
    return { loaded: [...new Set(loaded)], italic: italic.slice(0, 5), offStack: offStack.slice(0, 5) };
  });
  if (!report.loaded.includes('Plus Jakarta Sans Variable')) {
    throw new Error(`[${label}] Plus Jakarta Sans Variable not loaded: ${JSON.stringify(report.loaded)}`);
  }
  if (report.italic.length > 0) throw new Error(`[${label}] italic text found: ${JSON.stringify(report.italic)}`);
  if (report.offStack.length > 0) throw new Error(`[${label}] off-stack fonts: ${JSON.stringify(report.offStack)}`);
  return report.loaded;
}

function cleanStalePngs(dir) {
  fs.mkdirSync(dir, { recursive: true });
  for (const name of fs.readdirSync(dir)) {
    if (name.toLowerCase().endsWith('.png')) {
      fs.unlinkSync(path.join(dir, name));
    }
  }
}

const STORAGE_KEY = 'violets_learning_universe_v1';
const ALL_PETS = ['pip', 'mochi', 'luna', 'waddles', 'clover', 'sparkle'];
const ALL_DECOR = ['lanterns', 'aurora_arch', 'wishing_fountain', 'snowman_trio'];
const ALL_SPELLING_WORDS = [
  'pause',
  'cause',
  'sauce',
  'haunt',
  'straw',
  'crawl',
  'awful',
  'hawk',
  'taught',
  'caught',
];

const SHOWCASE_BLOCKS = [
  // Mini glowing crystal castle arch on the 12x12 Build Terrace
  { x: 3, y: 0, z: 4, type: 'amethyst' },
  { x: 3, y: 1, z: 4, type: 'amethyst' },
  { x: 3, y: 2, z: 4, type: 'amethyst' },
  { x: 3, y: 3, z: 4, type: 'fairy_lantern' },
  { x: 8, y: 0, z: 4, type: 'amethyst' },
  { x: 8, y: 1, z: 4, type: 'amethyst' },
  { x: 8, y: 2, z: 4, type: 'amethyst' },
  { x: 8, y: 3, z: 4, type: 'fairy_lantern' },
  { x: 4, y: 2, z: 4, type: 'rose_glow' },
  { x: 5, y: 3, z: 4, type: 'starlight_gold' },
  { x: 6, y: 3, z: 4, type: 'starlight_gold' },
  { x: 7, y: 2, z: 4, type: 'rose_glow' },
  { x: 5, y: 0, z: 6, type: 'pink_heart' },
  { x: 6, y: 0, z: 6, type: 'pink_heart' },
  { x: 2, y: 0, z: 7, type: 'snow_pine' },
  { x: 2, y: 1, z: 7, type: 'snow_pine' },
  { x: 9, y: 0, z: 7, type: 'snow_pine' },
  { x: 9, y: 1, z: 7, type: 'snow_pine' },
  { x: 5, y: 0, z: 8, type: 'crystal_glass' },
  { x: 6, y: 0, z: 8, type: 'crystal_glass' },
];

// Capture-only driver chatter that Chromium prints when a screenshot reads back the GL surface
const BENIGN_WARNING_RE = /GPU stall due to ReadPixels|Automatic fallback to software WebGL/i;

function glLaunchArgs(mode) {
  if (mode === 'swiftshader') {
    return ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
  }
  return ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'];
}

async function captureScene(browser, url, shot, sink) {
  const context = await browser.newContext({
    viewport: { width: shot.width, height: shot.height },
    deviceScaleFactor: 1,
  });
  try {
    await context.addInitScript(
      ([key, seed]) => {
        window.localStorage.setItem(key, JSON.stringify(seed));
      },
      [STORAGE_KEY, { version: 1, ...shot.seed }],
    );
    const page = await context.newPage();
    page.on('console', (msg) => {
      const text = msg.text();
      if (msg.type() === 'error') sink.consoleErrors.push(`[${shot.file}] ${text}`);
      else if (msg.type() === 'warning' && !BENIGN_WARNING_RE.test(text))
        sink.consoleWarnings.push(`[${shot.file}] ${text}`);
    });
    page.on('pageerror', (err) => {
      sink.pageErrors.push(`[${shot.file}] ${err.message}`);
    });

    await page.goto(url, { waitUntil: 'networkidle' });
    await page.waitForFunction(() => Boolean(window.__VIOLET_QA__), null, { timeout: 30000 });

    const qaInfo = await page.evaluate(() => {
      const api = window.__VIOLET_QA__;
      return { keys: Object.keys(api), frozen: Object.isFrozen(api), state: api.getState() };
    });
    if (!qaInfo.frozen || qaInfo.keys.length !== 1 || qaInfo.keys[0] !== 'getState') {
      throw new Error(`Unexpected __VIOLET_QA__ surface: ${JSON.stringify(qaInfo)}`);
    }
    if (qaInfo.state.tier !== shot.seed.qualityTier) {
      const err = new Error(`Expected tier ${shot.seed.qualityTier} for ${shot.file} but booted ${qaInfo.state.tier}`);
      err.code = 'TIER_MISMATCH';
      throw err;
    }
    if (qaInfo.state.batchCount > 80) {
      throw new Error(`Batch ceiling exceeded on ${shot.file}: ${qaInfo.state.batchCount} > 80`);
    }

    await page.waitForTimeout(2400);
    if (shot.act) await shot.act(page);
    await assertNoOverflow(page, shot.file);
    const fontsLoaded = await auditTypography(page, shot.file);

    const outPath = path.join(OUT_DIR, shot.file);
    await page.screenshot({ path: outPath });
    const extras = shot.after ? await shot.after(page, OUT_DIR) : [];
    const s = await page.evaluate(() => window.__VIOLET_QA__.getState());
    return {
      file: outPath,
      extras,
      fontsLoaded,
      viewport: `${shot.width}x${shot.height}`,
      tier: s.tier,
      skyMode: s.skyMode,
      focusMode: s.focusMode,
      buildMode: s.buildMode,
      instanceCount: s.instanceCount,
      heroCount: s.heroCount,
      microCount: s.microCount,
      batchCount: s.batchCount,
    };
  } finally {
    await context.close();
  }
}

async function run() {
  if (!fs.existsSync(path.join(DIST_DIR, 'index.html'))) {
    throw new Error('dist/index.html not found — run `npm run build` first.');
  }

  cleanStalePngs(OUT_DIR);
  const { server, port } = await startStaticServer(DIST_DIR);
  const url = `http://127.0.0.1:${port}/`;
  const executablePath = findChromiumExecutable();

  const sanctuary = {
    gems: 185,
    completedArenas: [1, 2],
    unlockedPets: ALL_PETS,
    unlockedDecor: ALL_DECOR,
    blockInventory: 44,
    placedBlocks: SHOWCASE_BLOCKS,
  };

  const shots = [
    {
      file: '01-apple-hub-day-1440x900.png',
      width: 1440,
      height: 900,
      seed: { skyMode: 'day', qualityTier: 'ultra-4k', ...sanctuary },
    },
    {
      file: '02-apple-hub-aurora-1440x900.png',
      width: 1440,
      height: 900,
      seed: { skyMode: 'aurora', qualityTier: 'ultra-4k', ...sanctuary },
    },
    {
      file: '03-build-mode-terrace-1440x900.png',
      width: 1440,
      height: 900,
      seed: { skyMode: 'aurora', qualityTier: 'ultra-4k', ...sanctuary },
      act: async (page) => {
        await page.keyboard.press('b');
        await page.waitForTimeout(1600);
      },
    },
    {
      file: '04-focus-arena1-boss-1440x900.png',
      width: 1440,
      height: 900,
      seed: {
        skyMode: 'aurora',
        qualityTier: 'ultra-4k',
        ...sanctuary,
        dailyBoards: {
          arena1: { soundboardTapped: ALL_SPELLING_WORDS, sorterDone: true, forgeDone: false },
          arena2: { clockDone: false, coinsDone: false },
          arena3: { flashcardsDone: false, expandedDone: false, numberLineDone: false },
          arena4: { grammarDone: false, insectDone: false, movementDone: false },
          arena5: { readingDone: false, writingDone: false, easelDone: false },
        },
      },
      act: async (page) => {
        await page.keyboard.press('1');
        await page.waitForTimeout(500);
        await page.keyboard.type('pau');
        await page.waitForTimeout(300);
      },
    },
    {
      file: '05-focus-arena3-math-1440x900.png',
      width: 1440,
      height: 900,
      seed: { skyMode: 'aurora', qualityTier: 'ultra-4k', ...sanctuary },
      act: async (page) => {
        await page.keyboard.press('3');
        await page.waitForTimeout(500);
        await page.click('[data-action="toggle-ten-frame"]');
        await page.waitForTimeout(300);
      },
    },
    {
      file: '06-sanctuary-and-chapters-1440x900.png',
      width: 1440,
      height: 900,
      seed: { skyMode: 'aurora', qualityTier: 'ultra-4k', ...sanctuary },
      act: async (page) => {
        await page.click('[data-action="open-chapters"]');
        await page.waitForTimeout(450);
      },
    },
    {
      file: '06b-sanctuary-showcase-1440x900.png',
      width: 1440,
      height: 900,
      seed: { skyMode: 'aurora', qualityTier: 'ultra-4k', ...sanctuary },
      act: async (page) => {
        await page.click('[data-action="open-shop"]');
        await page.waitForTimeout(450);
      },
      after: async (page, outDir) => {
        // Close-up of the six custom voxel pet portraits (incl. Waddles' scarf & beanie copy)
        const section = page.locator('.shop-section').nth(1);
        await section.scrollIntoViewIfNeeded();
        await page.waitForTimeout(250);
        const ids = await section.locator('[data-pet-portrait]').evaluateAll((els) =>
          els.map((el) => el.getAttribute('data-pet-portrait')),
        );
        if (ids.join(',') !== 'pip,mochi,luna,waddles,clover,sparkle') {
          throw new Error(`Unexpected pet portraits: ${ids.join(',')}`);
        }
        const text = await section.innerText();
        if (!/rose-pink scarf/.test(text) || /bow tie/i.test(text)) {
          throw new Error('Waddles copy does not match his 3D scarf & beanie');
        }
        const out = path.join(outDir, '06c-sanctuary-pet-portraits.png');
        await section.screenshot({ path: out });
        return [out];
      },
    },
    {
      file: '07b-settings-system-audio-1440x900.png',
      width: 1440,
      height: 900,
      seed: { skyMode: 'day', qualityTier: 'ultra-4k', ...sanctuary },
      act: async (page) => {
        await page.click('[data-action="open-settings"]');
        await page.waitForTimeout(350);
        await page.click('[data-tab="system"]');
        await page.waitForTimeout(250);
        await page.locator('.audio-mix-card').scrollIntoViewIfNeeded();
        await page.waitForTimeout(200);
      },
    },
    {
      file: '10-focus-arena5-reading-pet-1440x900.png',
      width: 1440,
      height: 900,
      seed: { skyMode: 'day', qualityTier: 'ultra-4k', ...sanctuary, activePetId: 'waddles' },
      act: async (page) => {
        await page.keyboard.press('5');
        await page.waitForTimeout(600);
      },
    },
    {
      file: '07-settings-coach-radar-1440x900.png',
      width: 1440,
      height: 900,
      seed: {
        skyMode: 'aurora',
        qualityTier: 'ultra-4k',
        ...sanctuary,
        signOffs: { Mon: true, Tue: true, Wed: false, Thu: false },
        coachRadar: {
          spellingSlips: [
            { word: 'cause', pattern: 'au', cVsKSlip: true, count: 2 },
            { word: 'caught', pattern: 'augh', cVsKSlip: true, count: 1 },
          ],
          mathFactSlips: [{ prompt: '8 + 6', answer: 14, count: 2 }],
          coinOrderSlips: 1,
          coinTotalSlips: 0,
          clockErrors: [{ target: '7:40', type: 'set', count: 1 }],
          expandedFormSlips: 1,
        },
      },
      act: async (page) => {
        await page.click('[data-action="open-settings"]');
        await page.waitForTimeout(450);
      },
    },
    {
      file: '08-tablet-landscape-1024x600.png',
      width: 1024,
      height: 600,
      seed: { skyMode: 'day', qualityTier: 'tablet-cozy', ...sanctuary },
    },
    {
      file: '09-tablet-portrait-600x1024.png',
      width: 600,
      height: 1024,
      seed: { skyMode: 'aurora', qualityTier: 'tablet-cozy', ...sanctuary },
    },
  ];

  const only = process.env.SNAP_ONLY ? process.env.SNAP_ONLY.split(',') : null;
  const selected = only ? shots.filter((s) => only.some((o) => s.file.startsWith(o))) : shots;

  const modes = process.env.SNAP_GL === 'swiftshader' ? ['swiftshader'] : ['hardware', 'swiftshader'];
  let lastError = null;
  try {
    for (const mode of modes) {
      const sink = { consoleErrors: [], consoleWarnings: [], pageErrors: [] };
      const results = [];
      let browser;
      try {
        browser = await chromium.launch({ headless: true, executablePath, args: glLaunchArgs(mode) });
        for (const shot of selected) {
          results.push(await captureScene(browser, url, shot, sink));
        }
      } catch (err) {
        lastError = err;
        if (err && err.code === 'TIER_MISMATCH' && mode !== modes[modes.length - 1]) continue;
        throw err;
      } finally {
        if (browser) await browser.close();
      }

      if (sink.consoleErrors.length > 0 || sink.pageErrors.length > 0 || sink.consoleWarnings.length > 0) {
        throw new Error(
          `Runtime errors detected! consoleErrors=${JSON.stringify(sink.consoleErrors)} consoleWarnings=${JSON.stringify(sink.consoleWarnings)} pageErrors=${JSON.stringify(sink.pageErrors)}`,
        );
      }
      console.log(JSON.stringify({ ok: true, gl: mode, outDir: OUT_DIR, captures: results }, null, 2));
      return;
    }
    throw lastError ?? new Error('No GL mode produced a capture.');
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

const isDirectRun = (() => {
  if (!process.argv[1]) return false;
  const a = path.resolve(process.argv[1]);
  const b = path.resolve(fileURLToPath(import.meta.url));
  return process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b;
})();

if (isDirectRun) {
  run().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
