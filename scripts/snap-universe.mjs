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

async function run() {
  if (!fs.existsSync(path.join(DIST_DIR, 'index.html'))) {
    throw new Error('dist/index.html not found — run `npm run build` first.');
  }

  fs.mkdirSync(OUT_DIR, { recursive: true });
  const { server, port } = await startStaticServer(DIST_DIR);
  const url = `http://127.0.0.1:${port}/`;
  const executablePath = findChromiumExecutable();

  let browser;
  const consoleErrors = [];
  const pageErrors = [];
  const savedFiles = [];

  try {
    browser = await chromium.launch({
      headless: true,
      executablePath,
      args: [
        '--use-gl=angle',
        '--use-angle=swiftshader',
        '--enable-unsafe-swiftshader',
        '--ignore-gpu-blocklist',
      ],
    });

    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      deviceScaleFactor: 1,
    });
    const page = await context.newPage();

    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        consoleErrors.push(msg.text());
      }
    });
    page.on('pageerror', (err) => {
      pageErrors.push(err.message);
    });

    await page.goto(url, { waitUntil: 'networkidle' });
    await page.waitForTimeout(900);

    // Verify strictly read-only QA telemetry hook
    const qaInfo = await page.evaluate(() => {
      const api = window.__VIOLET_QA__;
      if (!api) return null;
      return {
        keys: Object.keys(api),
        frozen: Object.isFrozen(api),
        state: api.getState(),
      };
    });
    if (!qaInfo || !qaInfo.frozen || qaInfo.keys.length !== 1 || qaInfo.keys[0] !== 'getState') {
      throw new Error(`Unexpected __VIOLET_QA__ surface: ${JSON.stringify(qaInfo)}`);
    }
    if (qaInfo.state.batchCount > 80) {
      throw new Error(`Batch ceiling exceeded: ${qaInfo.state.batchCount} > 80`);
    }

    // 1) Desktop 1440x900 — Starlight Aurora Hub
    await assertNoOverflow(page, 'desktop-aurora-hub');
    const p1 = path.join(OUT_DIR, '01-desktop-aurora-hub-1440x900.png');
    await page.screenshot({ path: p1 });
    savedFiles.push(p1);

    // 2) Desktop 1440x900 — Sunlit Day Hub
    await page.click('[data-action="toggle-sky"]');
    await page.waitForTimeout(450);
    await assertNoOverflow(page, 'desktop-day-hub');
    const p2 = path.join(OUT_DIR, '02-desktop-day-hub-1440x900.png');
    await page.screenshot({ path: p2 });
    savedFiles.push(p2);

    // Switch back to Aurora for contrasty arena captures
    await page.click('[data-action="toggle-sky"]');
    await page.waitForTimeout(250);

    // 3) Desktop 1440x900 — Arena 1 Crystal Anvil Forge
    await page.click('[data-dock-arena="1"]');
    await page.waitForTimeout(350);
    await assertNoOverflow(page, 'desktop-arena1');
    const p3 = path.join(OUT_DIR, '03-desktop-arena1-forge-1440x900.png');
    await page.screenshot({ path: p3 });
    savedFiles.push(p3);
    await page.click('[data-action="close"]');
    await page.waitForTimeout(250);

    // 4) Desktop 1440x900 — Arena 3 Stage B Block-Shatter Expanded Addition
    await page.click('[data-dock-arena="3"]');
    await page.waitForTimeout(300);
    await page.click('[data-goto-stage="B"]');
    await page.waitForTimeout(300);
    // Shatter guided model Block 1 (48) so the Ten-Pillars & Ones-Gems are visible in screenshot!
    await page.click('[data-action="shatter-a"]');
    await page.waitForTimeout(300);
    await assertNoOverflow(page, 'desktop-arena3-shatter');
    const p4 = path.join(OUT_DIR, '04-desktop-arena3-shatter-1440x900.png');
    await page.screenshot({ path: p4 });
    savedFiles.push(p4);
    await page.click('[data-action="close"]');
    await page.waitForTimeout(250);

    // 5) Desktop 1440x900 — Sanctuary Shop
    await page.click('[data-action="open-shop"]');
    await page.waitForTimeout(300);
    await assertNoOverflow(page, 'desktop-sanctuary-shop');
    const p5 = path.join(OUT_DIR, '05-desktop-sanctuary-shop-1440x900.png');
    await page.screenshot({ path: p5 });
    savedFiles.push(p5);
    await page.click('[data-action="close"]');
    await page.waitForTimeout(250);

    // 6) Desktop 1440x900 — Parent Hub (Coach Radar & Sign-Off)
    await page.click('[data-action="open-parent"]');
    await page.waitForTimeout(300);
    await assertNoOverflow(page, 'desktop-parent-hub');
    const p6 = path.join(OUT_DIR, '06-desktop-parent-hub-1440x900.png');
    await page.screenshot({ path: p6 });
    savedFiles.push(p6);
    await page.click('[data-action="close"]');
    await page.waitForTimeout(250);

    // 7) Amazon Fire Kids Landscape 1024x600
    await page.setViewportSize({ width: 1024, height: 600 });
    await page.waitForTimeout(500);
    await assertNoOverflow(page, 'firekids-landscape-1024x600');
    const p7 = path.join(OUT_DIR, '07-firekids-landscape-1024x600.png');
    await page.screenshot({ path: p7 });
    savedFiles.push(p7);

    // 8) Amazon Fire Kids Portrait 600x1024
    await page.setViewportSize({ width: 600, height: 1024 });
    await page.waitForTimeout(500);
    await assertNoOverflow(page, 'firekids-portrait-600x1024');
    const p8 = path.join(OUT_DIR, '08-firekids-portrait-600x1024.png');
    await page.screenshot({ path: p8 });
    savedFiles.push(p8);

    if (consoleErrors.length > 0 || pageErrors.length > 0) {
      throw new Error(
        `Runtime errors detected! consoleErrors=${JSON.stringify(consoleErrors)} pageErrors=${JSON.stringify(pageErrors)}`,
      );
    }

    console.log(
      JSON.stringify(
        {
          ok: true,
          qaState: qaInfo.state,
          outDir: OUT_DIR,
          screenshots: savedFiles,
        },
        null,
        2,
      ),
    );
  } finally {
    if (browser) await browser.close();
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
