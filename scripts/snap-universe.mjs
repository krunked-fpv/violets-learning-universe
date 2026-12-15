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
  '.ico': 'image/x-icon',
};

function findChromiumExecutable() {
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

const STORAGE_KEY = 'violets_learning_universe_v1';
const ALL_PETS = ['pip', 'mochi', 'luna', 'waddles', 'clover', 'sparkle'];
const ALL_DECOR = ['lanterns', 'aurora_arch', 'wishing_fountain', 'snowman_trio'];

// Capture-only driver chatter that Chromium prints when a screenshot reads back the GL surface
const BENIGN_WARNING_RE = /GPU stall due to ReadPixels|Automatic fallback to software WebGL/i;

/** Hardware GL first (RTX laptop target); SwiftShader keeps the script usable on GPU-less CI. */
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
    // Seed a read-only starting save for this capture (the QA hook itself stays strictly read-only)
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
      else if (msg.type() === 'warning' && !BENIGN_WARNING_RE.test(text)) sink.consoleWarnings.push(`[${shot.file}] ${text}`);
    });
    page.on('pageerror', (err) => {
      sink.pageErrors.push(`[${shot.file}] ${err.message}`);
    });

    await page.goto(url, { waitUntil: 'networkidle' });
    await page.waitForFunction(() => Boolean(window.__VIOLET_QA__), null, { timeout: 30000 });

    // Verify strictly read-only QA telemetry hook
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

    // Let smoke wisps, waterfall mist, and strolling pets settle into a living frame
    await page.waitForTimeout(3200);
    if (shot.act) await shot.act(page);
    await assertNoOverflow(page, shot.file);

    // Frame pacing sample (informational; headless Chromium is vsync-capped)
    const fps = await page.evaluate(
      () =>
        new Promise((resolve) => {
          let frames = 0;
          const start = performance.now();
          const tick = (now) => {
            frames++;
            if (now - start >= 1500) resolve(Math.round((frames * 1000) / (now - start)));
            else requestAnimationFrame(tick);
          };
          requestAnimationFrame(tick);
        }),
    );

    const outPath = path.join(OUT_DIR, shot.file);
    await page.screenshot({ path: outPath });
    const s = qaInfo.state;
    return {
      file: outPath,
      viewport: `${shot.width}x${shot.height}`,
      tier: s.tier,
      skyMode: s.skyMode,
      instanceCount: s.instanceCount,
      heroCount: s.heroCount,
      microCount: s.microCount,
      batchCount: s.batchCount,
      fps,
    };
  } finally {
    await context.close();
  }
}

async function run() {
  if (!fs.existsSync(path.join(DIST_DIR, 'index.html'))) {
    throw new Error('dist/index.html not found — run `npm run build` first.');
  }

  fs.mkdirSync(OUT_DIR, { recursive: true });
  const { server, port } = await startStaticServer(DIST_DIR);
  const url = `http://127.0.0.1:${port}/`;
  const executablePath = findChromiumExecutable();

  const sanctuary = { unlockedPets: ALL_PETS, unlockedDecor: ALL_DECOR };
  const shots = [
    // 1) Sunlit Snow-Day hero overlook exactly as a brand-new player first sees it
    {
      file: '01-day-overlook.png',
      width: 1440,
      height: 900,
      seed: { skyMode: 'day', qualityTier: 'ultra-4k' },
    },
    // 2) Starlight Aurora hero overlook with the full sanctuary (lantern garlands lit)
    {
      file: '02-aurora-overlook.png',
      width: 1440,
      height: 900,
      seed: { skyMode: 'aurora', qualityTier: 'ultra-4k', ...sanctuary },
    },
    // 3) Dollhouse Cutaway: `C` slides the cabin roof open; all 6 pets + all 4 decorations out
    {
      file: '03-cabin-cutaway-sanctuary.png',
      width: 1440,
      height: 900,
      seed: { skyMode: 'day', qualityTier: 'ultra-4k', ...sanctuary },
      act: async (page) => {
        await page.keyboard.press('c');
        await page.waitForTimeout(3200);
      },
    },
    // 4) Closer hero angle on the lagoon, arched footbridge, waterfalls & pets (wheel-zoom + a small orbit drag)
    {
      file: '04-closeup-pets-lagoon.png',
      width: 1440,
      height: 900,
      seed: { skyMode: 'day', qualityTier: 'ultra-4k', ...sanctuary },
      act: async (page) => {
        await page.mouse.move(720, 470);
        for (let i = 0; i < 9; i++) {
          await page.mouse.wheel(0, -120);
          await page.waitForTimeout(70);
        }
        await page.waitForTimeout(900);
        await page.mouse.down();
        await page.mouse.move(660, 470, { steps: 12 });
        await page.mouse.up();
        await page.waitForTimeout(1600);
      },
    },
    // 5) Tablet Cozy landscape
    {
      file: '05-tablet-landscape.png',
      width: 1024,
      height: 600,
      seed: { skyMode: 'day', qualityTier: 'tablet-cozy', ...sanctuary },
    },
    // 6) Tablet Cozy portrait
    {
      file: '06-tablet-portrait.png',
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
        // No usable GPU for WebGL2 -> retry the whole pass on SwiftShader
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
