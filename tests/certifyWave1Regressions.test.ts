// @ts-expect-error @types/node is not installed; Vitest executes tests under Node
import fs from 'node:fs';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { sfx } from '../src/audio/sfx';
import { mountArena2ClockMarket } from '../src/arenas/Arena2ClockMarket';
import { mountArena3NumberQuarry } from '../src/arenas/Arena3NumberQuarry';
import { expandedHints, friendlyTenTarget, numberLineHints } from '../src/arenas/pipHints';
import type { ArenaHostContext } from '../src/arenas/types';
import { createDefaultState, tryAwardArenaStar, type UniverseState } from '../src/state/storage';
import { TopHudController } from '../src/ui/TopHud';
import { createTouchKeypad } from '../src/ui/TouchKeypad';
import { CARTRIDGE_2026_12_14 as CART } from '../src/weeks/2026-12-14';

vi.mock('three', async (importOriginal) => {
  const actual = await importOriginal<typeof import('three')>();
  class StubWebGLRenderer {
    public domElement = document.createElement('canvas');
    public shadowMap = { enabled: false, type: 0, needsUpdate: false };
    public outputColorSpace = '';
    public toneMapping = 0;
    public toneMappingExposure = 1;
    private pixelRatio = 1;
    public setPixelRatio(v: number): void {
      this.pixelRatio = v;
    }
    public getPixelRatio(): number {
      return this.pixelRatio;
    }
    public setSize(): void {}
    public render(): void {}
    public dispose(): void {}
    public getContext(): { getExtension: () => null; getParameter: () => string } {
      return { getExtension: () => null, getParameter: () => 'Stub GL' };
    }
  }
  return { ...actual, WebGLRenderer: StubWebGLRenderer };
});

import { VoxelEngine } from '../src/world/voxelEngine';

const REQUIRED = CART.spellingWords.map((w) => w.word);
const CSS: string = fs
  .readFileSync('src/styles/main.css', 'utf8')
  .replace(/\r\n/g, '\n');

function arenaHarness(initial: UniverseState) {
  let state = initial;
  const host = document.createElement('div');
  document.body.appendChild(host);
  const ctx: ArenaHostContext = {
    cartridge: CART,
    getState: () => state,
    updateState: (updater) => {
      state = updater(state);
    },
    awardGems: (amount) => {
      state = { ...state, gems: state.gems + amount };
    },
    awardBlocks: (amount) => {
      state = { ...state, blockInventory: state.blockInventory + amount };
    },
    toggleSfx: () => {},
    completeArena: (idx) => {
      const res = tryAwardArenaStar(state, idx, REQUIRED);
      state = res.state;
      return { eligible: res.eligible, newlyAwarded: res.newlyAwarded, missingStages: res.missingStages };
    },
    completeReadyCheck: () => {},
    updateMosaic: () => {},
    closeArena: vi.fn(),
    openArena: () => {},
    toast: () => {},
  };
  return { host, ctx, getState: () => state };
}

function withBoards(patch: Partial<UniverseState['dailyBoards']>): UniverseState {
  const base = createDefaultState();
  return { ...base, dailyBoards: { ...base.dailyBoards, ...patch } };
}

describe('Certify Wave 1 Regressions — BUG-1, BUG-2, BUG-3, BUG-5 (Arenas 2 & 3 + TouchKeypad)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    sfx.setMuted(true);
    localStorage.clear();
  });

  afterEach(() => {
    vi.useRealTimers();
    sfx.setMuted(false);
    document.body.innerHTML = '';
  });

  it('BUG-1: Arena 3 Story nl1/nl2/nl3 Ask Pip Clue 3/3 quotes the exact friendly-ten landing (never off by 10)', () => {
    expect(friendlyTenTarget({ direction: 'add' }, 37)).toBe(40);
    expect(friendlyTenTarget({ direction: 'sub' }, 64)).toBe(60);
    expect(friendlyTenTarget({ direction: 'sub' }, 42)).toBe(40);
    expect(friendlyTenTarget({ direction: 'add' }, 120)).toBe(120);
    expect(friendlyTenTarget({ direction: 'sub' }, 0)).toBe(0);
    expect(numberLineHints(CART.arena3.storyProblems[0], 40, 40).rescue).toContain('friendly ten, 40.');
    expect(numberLineHints(CART.arena3.storyProblems[0], 120, 'edge').rescue).toContain('Reset');

    const h = arenaHarness(
      withBoards({ arena3: { flashcardsDone: true, expandedDone: true, numberLineDone: false } }),
    );
    const mounted = mountArena3NumberQuarry(h.host, h.ctx);

    const pick = (role: string, value: string) => {
      const sel = h.host.querySelector<HTMLSelectElement>(`[data-ppw="${role}"]`)!;
      sel.value = value;
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    };

    const expectedLandings = [40, 60, 40];
    for (let i = 0; i < CART.arena3.storyProblems.length; i++) {
      const st = CART.arena3.storyProblems[i];
      if (st.missingRole === 'whole') {
        pick('whole', '?');
        pick('p1', String(st.part1));
        pick('p2', String(st.part2));
      } else {
        pick('whole', String(st.whole));
        pick('p1', String(st.part1));
        pick('p2', '?');
      }
      h.host.querySelector<HTMLButtonElement>('[data-action="check-ppw"]')!.click();
      h.host.querySelector<HTMLButtonElement>('[data-action="coach-unlock"]')!.click();

      // Clue 1 -> Clue 2 -> Clue 3
      const askPip = () => h.host.querySelector<HTMLButtonElement>('[data-action="ask-pip"]')!.click();
      askPip();
      expect(h.host.querySelector('.pip-strip-text')!.textContent).toContain('Clue 1/3');
      askPip();
      expect(h.host.querySelector('.pip-strip-text')!.textContent).toContain('Clue 2/3');
      expect(h.host.querySelector('.pip-strip-text')!.textContent).toContain('Next ten');
      askPip();

      const clue3 = h.host.querySelector('.pip-strip-text')!.textContent!;
      const landed = expectedLandings[i];
      expect(clue3, `${st.id} Clue 3 text`).toContain('Clue 3/3');
      expect(clue3, `${st.id} Clue 3 matches exact landing ${landed}`).toContain(`friendly ten, ${landed}.`);

      // Verify SVG number line actually sits at the exact same landing value
      const svgLabels = [...h.host.querySelectorAll('.number-line-svg text')]
        .map((t) => t.textContent?.trim() ?? '')
        .filter((t) => /^\d+$/.test(t));
      expect(svgLabels[svgLabels.length - 1], `${st.id} SVG tick`).toBe(String(landed));

      // Another manual hop + re-clicking Ask Pip still truthfully describes the rescue hop Pip made
      const hopDelta = st.direction === 'add' ? '10' : '-10';
      h.host.querySelector<HTMLButtonElement>(`[data-hop="${hopDelta}"]`)!.click();
      askPip();
      expect(h.host.querySelector('.pip-strip-text')!.textContent).toContain(`friendly ten, ${landed}.`);

      // Complete the story problem cleanly
      for (const ch of String(st.targetAnswer)) {
        h.host.querySelector<HTMLButtonElement>(`.touch-keypad [data-key="${ch}"]`)!.click();
      }
      h.host.querySelector<HTMLButtonElement>('.touch-keypad [data-key="submit"]')!.click();
      vi.advanceTimersByTime(900);
    }

    expect(h.getState().dailyBoards.arena3.numberLineDone).toBe(true);
    mounted.destroy?.();
  });

  it('BUG-2 & BUG-5: Arena 3 Expanded Form blocks invisible keypad digit leaks, avoids empty-Check mismatch, and aligns Trade 10 ones hints', () => {
    // BUG-5: bundle hints name the real on-screen "Trade 10 ones" button (never "Bundle button")
    for (const prob of CART.arena3.expandedProblems) {
      const h = expandedHints(prob, 'bundle', false);
      expect(`${h.strategy} ${h.scaffold} ${h.rescue}`).not.toMatch(/\bBundle\b/i);
      expect(h.scaffold).toContain('Trade 10 ones');
      expect(h.rescue).toContain('Trade 10 ones');
    }

    const h = arenaHarness(
      withBoards({ arena3: { flashcardsDone: true, expandedDone: false, numberLineDone: false } }),
    );
    const mounted = mountArena3NumberQuarry(h.host, h.ctx);
    const pad = () => h.host.querySelector<HTMLElement>('.touch-keypad')!;
    const kpFeedback = () => h.host.querySelector<HTMLElement>('.keypad-feedback')!.textContent!.trim();
    const pipMsg = () => h.host.querySelector<HTMLElement>('.pip-strip-text')!.textContent!.trim();

    // ex1 (48 + 35) starts at shatter-a (tap-only step)
    expect(h.host.querySelector<HTMLElement>('[data-exp-step]')!.dataset.expStep).toBe('shatter-a');
    expect(pad().classList.contains('is-standby')).toBe(true);

    // Mashing digits, physical keys, and Check during shatter-a must NOT buffer digits or say "Type the answer"
    h.host.querySelector<HTMLButtonElement>('.touch-keypad [data-key="7"]')!.click();
    window.dispatchEvent(new KeyboardEvent('keydown', { key: '9', bubbles: true }));
    h.host.querySelector<HTMLButtonElement>('.touch-keypad [data-key="submit"]')!.click();
    expect(kpFeedback()).toBe('');
    expect(pipMsg()).toBe('Tap the glowing block first.');

    // Shatter 48 -> shatter-b (still tap-only)
    h.host.querySelector<HTMLButtonElement>('[data-action="shatter-a"]')!.click();
    vi.advanceTimersByTime(400);
    expect(h.host.querySelector<HTMLElement>('[data-exp-step]')!.dataset.expStep).toBe('shatter-b');
    expect(pad().classList.contains('is-standby')).toBe(true);

    // Mash 7 + Check during shatter-b
    h.host.querySelector<HTMLButtonElement>('.touch-keypad [data-key="7"]')!.click();
    h.host.querySelector<HTMLButtonElement>('.touch-keypad [data-key="submit"]')!.click();
    expect(kpFeedback()).toBe('');
    expect(pipMsg()).toBe('Tap the glowing block first.');

    // Shatter 35 -> sum-tens (40 + 30 = ?): zero leaked digits!
    h.host.querySelector<HTMLButtonElement>('[data-action="shatter-b"]')!.click();
    vi.advanceTimersByTime(400);
    expect(h.host.querySelector<HTMLElement>('[data-exp-step]')!.dataset.expStep).toBe('sum-tens');
    expect(pad().classList.contains('is-standby')).toBe(false);
    expect(h.host.querySelector('.exp-step-math [data-role="live-answer"]')!.textContent).toBe('?');

    // Type 70 -> exact 70 (never 77 or 770!)
    h.host.querySelector<HTMLButtonElement>('.touch-keypad [data-key="7"]')!.click();
    h.host.querySelector<HTMLButtonElement>('.touch-keypad [data-key="0"]')!.click();
    expect(h.host.querySelector('.exp-step-math [data-role="live-answer"]')!.textContent).toBe('70');
    h.host.querySelector<HTMLButtonElement>('.touch-keypad [data-key="submit"]')!.click();
    vi.advanceTimersByTime(400);

    // Sum ones: 8 + 5 = 13 -> enters bundle (tap-only)
    h.host.querySelector<HTMLButtonElement>('.touch-keypad [data-key="1"]')!.click();
    h.host.querySelector<HTMLButtonElement>('.touch-keypad [data-key="3"]')!.click();
    h.host.querySelector<HTMLButtonElement>('.touch-keypad [data-key="submit"]')!.click();
    vi.advanceTimersByTime(400);
    expect(h.host.querySelector<HTMLElement>('[data-exp-step]')!.dataset.expStep).toBe('bundle');
    expect(pad().classList.contains('is-standby')).toBe(true);

    // Mash 8 + Check during bundle -> must guide to "Trade 10 ones" and never buffer 8 or say "Type the answer"
    h.host.querySelector<HTMLButtonElement>('.touch-keypad [data-key="8"]')!.click();
    h.host.querySelector<HTMLButtonElement>('.touch-keypad [data-key="submit"]')!.click();
    expect(kpFeedback()).toBe('');
    expect(pipMsg()).toBe('Tap the gold Trade 10 ones button first.');

    // Tap Trade 10 ones -> final-sum: zero leaked 8, hero starts cleanly at '?'
    h.host.querySelector<HTMLButtonElement>('[data-action="bundle-ten"]')!.click();
    vi.advanceTimersByTime(400);
    expect(h.host.querySelector<HTMLElement>('[data-exp-step]')!.dataset.expStep).toBe('final-sum');
    expect(pad().classList.contains('is-standby')).toBe(false);
    expect(h.host.querySelector('.math-hero-equation [data-role="live-answer"]')!.textContent).toBe('?');

    h.host.querySelector<HTMLButtonElement>('.touch-keypad [data-key="8"]')!.click();
    h.host.querySelector<HTMLButtonElement>('.touch-keypad [data-key="3"]')!.click();
    expect(h.host.querySelector('.math-hero-equation [data-role="live-answer"]')!.textContent).toBe('83');
    h.host.querySelector<HTMLButtonElement>('.touch-keypad [data-key="submit"]')!.click();
    expect(h.host.querySelector('.shatter-workspace')!.classList.contains('is-solved')).toBe(true);
    mounted.destroy?.();
  });

  it('BUG-3: Shared TouchKeypad clears "Type the answer" warning on digit, back, clear, setValue, and coin tap', () => {
    const onSubmit = vi.fn();
    const pad = createTouchKeypad({ externalDisplay: true, onSubmit });
    document.body.appendChild(pad.element);
    const fb = () => pad.element.querySelector<HTMLElement>('.keypad-feedback')!.textContent!.trim();
    const tap = (k: string) => pad.element.querySelector<HTMLButtonElement>(`[data-key="${k}"]`)!.click();

    tap('submit');
    expect(fb()).toBe('Type the answer');
    tap('4');
    expect(fb()).toBe('');

    tap('clear');
    tap('submit');
    expect(fb()).toBe('Type the answer');
    tap('back');
    expect(fb()).toBe('');

    tap('submit');
    expect(fb()).toBe('Type the answer');
    tap('clear');
    expect(fb()).toBe('');

    tap('submit');
    expect(fb()).toBe('Type the answer');
    pad.setValue('9:');
    expect(fb()).toBe('');
    pad.destroy();

    // Live Arena 2 Read Clock + Coin Checkout
    const hClock = arenaHarness(createDefaultState());
    const mClock = mountArena2ClockMarket(hClock.host, hClock.ctx);
    hClock.host.querySelector<HTMLButtonElement>('.touch-keypad [data-key="submit"]')!.click();
    expect(hClock.host.querySelector('.keypad-feedback')!.textContent).toBe('Type the answer');
    hClock.host.querySelector<HTMLButtonElement>('.touch-keypad [data-key="4"]')!.click();
    expect(hClock.host.querySelector('.keypad-feedback')!.textContent).toBe('');
    mClock.destroy?.();

    const hCoin = arenaHarness(withBoards({ arena2: { clockDone: true, coinsDone: false } }));
    const mCoin = mountArena2ClockMarket(hCoin.host, hCoin.ctx);
    hCoin.host.querySelector<HTMLButtonElement>('.touch-keypad [data-key="submit"]')!.click();
    expect(hCoin.host.querySelector('.keypad-feedback')!.textContent).toBe('Type the answer');
    hCoin.host.querySelector<HTMLButtonElement>('[data-add-coin="Q"]')!.click();
    expect(hCoin.host.querySelector('.keypad-feedback')!.textContent).toBe('');
    mCoin.destroy?.();
  });
});

describe('Certify Wave 1 Regressions — BUG-4 (Arena Close & Star Celebration Preserve Cozy Walk + Home Pill)', () => {
  let host: HTMLDivElement;
  let topBarEl: HTMLElement;
  let engine: VoxelEngine;
  let hud: TopHudController;
  let clockMs = 1000;
  let rafQueue: FrameRequestCallback[] = [];

  const step = (frames: number, dtMs = 16): void => {
    for (let f = 0; f < frames; f++) {
      clockMs += dtMs;
      const batch = rafQueue;
      rafQueue = [];
      for (const cb of batch) cb(clockMs);
    }
  };

  beforeAll(() => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    vi.stubGlobal('performance', { now: () => clockMs });
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
      rafQueue.push(cb);
      return rafQueue.length;
    });
    vi.stubGlobal('cancelAnimationFrame', () => {});

    host = document.createElement('div');
    Object.defineProperty(host, 'clientWidth', { configurable: true, value: 1280 });
    Object.defineProperty(host, 'clientHeight', { configurable: true, value: 720 });
    topBarEl = document.createElement('header');
    document.body.append(host, topBarEl);

    engine = new VoxelEngine(
      host,
      {
        onGear: () => hud?.render(),
        onSelectLandmark: () => {},
        onTapPet: () => {},
      },
      {
        qualityTier: 'ultra-4k',
        renderDistance: 16,
        skyMode: 'day',
        completedArenas: [],
        unlockedPets: ['pip'],
        unlockedDecor: [],
        readyCheckDone: false,
        mosaicPixels: '0'.repeat(256),
        placedBlocks: [],
      },
    );

    hud = new TopHudController(
      { topBarEl, dockEl: document.createElement('div'), bannerEl: document.createElement('div') },
      {
        getCartridge: () => CART,
        getState: () => createDefaultState(),
        getGear: () => engine.getTelemetry().gear,
        getBuildState: () => ({
          active: engine.isBuildMode(),
          selectedSlot: 0,
          tool: 'place',
          canUndo: false,
          placedCount: 0,
        }),
        onHome: () => engine.warpHome(),
        onToggleSky: () => {},
        onToggleSfx: () => {},
        onOpenQuests: () => {},
        onToggleBuild: () => {},
        onSelectBuildSlot: () => {},
        onSetBuildTool: () => {},
        onUndoBuild: () => {},
        onClearBuild: () => {},
        onOpenShop: () => {},
        onOpenChapters: () => {},
        onOpenSettings: () => {},
      },
    );
    step(4);
  }, 120_000);

  afterAll(() => {
    hud.destroy();
    engine.dispose();
    host.remove();
    topBarEl.remove();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('closing an Arena without a Star returns directly to grounded explore-3p Cozy Walk with Home pill and live WASD', () => {
    expect(engine.getTelemetry().gear).toBe('explore-3p');
    expect(topBarEl.querySelector('[data-action="home"]')).not.toBeNull();

    let landed = false;
    engine.focusLandmark(1, () => {
      landed = true;
      engine.setFocusMode(true);
      engine.setOverlayPaused(true);
    });
    step(45);
    expect(landed).toBe(true);

    // Close Arena (same path as main.ts closeOverlay(true))
    engine.setFocusMode(false);
    engine.setOverlayPaused(false);
    engine.returnToHubView();

    expect(engine.getTelemetry().gear).toBe('explore-3p');
    expect(topBarEl.querySelector('[data-action="home"]')).not.toBeNull();

    // WASD movement works immediately
    const before = { ...engine.getTelemetry().violet! };
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'w' }));
    step(30);
    window.dispatchEvent(new KeyboardEvent('keyup', { key: 'w' }));
    const after = engine.getTelemetry().violet!;
    expect(Math.hypot(after.x - before.x, after.z - before.z)).toBeGreaterThan(0.5);
  });

  it('completing a Star bridge lock-in celebration returns to grounded explore-3p Cozy Walk with Home pill visible', () => {
    expect(engine.getTelemetry().gear).toBe('explore-3p');
    engine.setOverlayPaused(true);
    engine.syncProgression([1], 2);
    engine.setOverlayPaused(false);
    engine.celebrateStarUnlock(1);
    expect(engine.getTelemetry().gear).toBe('bridge-cinematic');

    step(200);
    expect(engine.isCelebrating()).toBe(false);
    expect(engine.getTelemetry().gear).toBe('explore-3p');
    expect(topBarEl.querySelector('[data-action="home"]')).not.toBeNull();
  });

  it('Arena 0 Ready Check beacon ignition -> Arena 1 -> close still returns to grounded explore-3p Cozy Walk', () => {
    expect(engine.getTelemetry().gear).toBe('explore-3p');
    engine.focusLandmark(0, () => {});
    step(45);
    let beaconDone = false;
    engine.igniteBeacon(() => {
      beaconDone = true;
      engine.focusLandmark(1, () => {});
    });
    step(120);
    expect(beaconDone).toBe(true);
    step(45);
    engine.returnToHubView();
    expect(engine.getTelemetry().gear).toBe('explore-3p');
    expect(topBarEl.querySelector('[data-action="home"]')).not.toBeNull();
  });

  it('deliberately opening Sky-Map first still returns to gods-eye Sky-Map after closing an Arena', () => {
    engine.resetCameraView();
    step(10);
    expect(engine.getTelemetry().gear).toBe('gods-eye');

    engine.focusLandmark(2, () => {});
    step(45);
    engine.returnToHubView();
    expect(engine.getTelemetry().gear).toBe('gods-eye');
    expect(engine.getProgressionSnapshot().pinsHidden).toBe(false);

    // Return engine cleanly to explore-3p
    engine.warpHome();
    engine.toggleExplore();
    step(60);
    expect(engine.getTelemetry().gear).toBe('explore-3p');
  });
});

describe('Certify Wave 1 Regressions — BUG-6 (Focus Studio Toast Clearance & 390px Mobile Hub Home Gap)', () => {
  it('places Focus Studio toasts in the calm bottom-left margin clear of bottom-center Check/Clear buttons', () => {
    const focusRule = /#app\.focus-mode \.toast-host\s*\{([^}]*)\}/.exec(CSS);
    expect(focusRule, '#app.focus-mode .toast-host rule').not.toBeNull();
    const body = focusRule![1];
    expect(body).toMatch(/top:\s*auto;/);
    expect(body).toMatch(/bottom:\s*12px;/);
    expect(body).toMatch(/left:\s*16px;/);
    expect(body).toMatch(/transform:\s*none;/);
    expect(body).toMatch(/align-items:\s*flex-start;/);
  });

  it('gives the Mobile Hub Home pill explicit left separation from the 5/5 star counter under @media (max-width: 520px)', () => {
    const idx = CSS.lastIndexOf('@media (max-width: 520px)');
    expect(idx).toBeGreaterThan(-1);
    const mobileBlock = CSS.slice(idx, CSS.indexOf('@media (max-width: 380px)', idx));
    expect(mobileBlock).toMatch(
      /\.hud-utility-capsule:has\(\.home-control\)\s+\.home-control\s*\{[^}]*margin-left:\s*6px;/,
    );
  });
});
