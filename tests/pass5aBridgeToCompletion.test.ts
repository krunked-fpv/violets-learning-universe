// @ts-expect-error @types/node is not installed; Vitest executes tests under Node
import fs from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FrostcrystalIslandSpec } from '../src/world/frostcrystalIsland';

// The engine boots for real against a stub WebGLRenderer: scene graph, uniforms, pins and batch
// accounting are all genuine — only the GPU draw itself is skipped.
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

import {
  BRIDGE_SPAN_COUNT,
  STATION_PINS,
  StationPinLayer,
  VoxelEngine,
  compute2DSafeLayout,
  computeProgressionState,
  computeStationPinLayout,
  firstUnfinishedArena,
  shouldShowStationPins,
  stationPinLabel,
  type Rect2D,
  type StationPinAnchor,
  type StationPinObstacle,
  type StationPinState,
} from '../src/world/voxelEngine';

const CSS: string = fs.readFileSync('src/styles/main.css', 'utf8');

const overlaps = (a: Rect2D, b: Rect2D): boolean =>
  a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5;

/** Pin hit-box estimate used before fonts are measured (48px --hit tall). */
const pinSize = (arenaIndex: number, state: StationPinState): { width: number; height: number } => ({
  width: Math.round(50 + stationPinLabel(arenaIndex).length * 7.6 + (state === 'next' ? 50 : 0)),
  height: 48,
});

function expectCleanPinLayout(pins: readonly (Rect2D & { arenaIndex: number })[], w: number, h: number, obstacles: readonly StationPinObstacle[] = []): void {
  const topSafe = w <= 1040 ? 74 : 82;
  for (let i = 0; i < pins.length; i++) {
    const p = pins[i];
    // Clamped inside the safe zone: clear of Top HUD, Bottom Dock and both edges
    expect(p.left, `pin ${p.arenaIndex} left @${w}x${h}`).toBeGreaterThanOrEqual(12 - 0.6);
    expect(p.right, `pin ${p.arenaIndex} right @${w}x${h}`).toBeLessThanOrEqual(w - 12 + 0.6);
    expect(p.top, `pin ${p.arenaIndex} top @${w}x${h}`).toBeGreaterThanOrEqual(topSafe - 0.6);
    expect(p.bottom, `pin ${p.arenaIndex} bottom @${w}x${h}`).toBeLessThanOrEqual(h - 96 + 0.6);
    for (let j = i + 1; j < pins.length; j++) {
      expect(overlaps(p, pins[j]), `pin ${p.arenaIndex} overlaps pin ${pins[j].arenaIndex} @${w}x${h}`).toBe(false);
    }
    for (const o of obstacles) {
      if (o.ignoreFor === p.arenaIndex) continue;
      expect(overlaps(p, o), `pin ${p.arenaIndex} overlaps an obstacle @${w}x${h}`).toBe(false);
    }
  }
}

// ---------------------------------------------------------------------------
// Pure progression model
// ---------------------------------------------------------------------------
describe('Pass 5A progression model (spans, Vault, beacon, pin states)', () => {
  it('names the five stations exactly as Violet reads them on the island', () => {
    expect(BRIDGE_SPAN_COUNT).toBe(5);
    expect(STATION_PINS.map((p) => stationPinLabel(p.arenaIndex))).toEqual([
      '1 · Spelling',
      '2 · Time & Coins',
      '3 · Math',
      '4 · Insects',
      '5 · Read & Art',
    ]);
  });

  it('0/5: five ghost spans, a locked Vault and the beacon on 1 · Spelling', () => {
    const p = computeProgressionState([], firstUnfinishedArena([]));
    expect(p.spans).toEqual([false, false, false, false, false]);
    expect(p.builtCount).toBe(0);
    expect(p.vaultUnlocked).toBe(false);
    expect(p.nextArenaIndex).toBe(1);
    expect(p.stations.map((s) => s.state)).toEqual(['next', 'waiting', 'waiting', 'waiting', 'waiting']);
  });

  it('2/5: spans 1-2 solid, three ghosts left, gold checks on 1 & 2 and the beacon on 3 · Math', () => {
    const p = computeProgressionState([1, 2], firstUnfinishedArena([1, 2]));
    expect(p.spans).toEqual([true, true, false, false, false]);
    expect(p.builtCount).toBe(2);
    expect(p.vaultUnlocked).toBe(false);
    expect(p.nextArenaIndex).toBe(3);
    expect(p.stations.map((s) => s.state)).toEqual(['done', 'done', 'next', 'waiting', 'waiting']);
  });

  it('5/5: the whole bridge is built, the Vault unlocks and no beacon remains', () => {
    const p = computeProgressionState([5, 3, 1, 2, 4], firstUnfinishedArena([5, 3, 1, 2, 4]));
    expect(p.spans).toEqual([true, true, true, true, true]);
    expect(p.builtCount).toBe(5);
    expect(p.vaultUnlocked).toBe(true);
    expect(p.nextArenaIndex).toBeNull();
    expect(p.stations.every((s) => s.state === 'done')).toBe(true);
  });

  it('maps each span to its own Arena Star, in any earning order', () => {
    const p = computeProgressionState([4, 2], firstUnfinishedArena([4, 2]));
    expect(p.spans).toEqual([false, true, false, true, false]);
    expect(p.nextArenaIndex).toBe(1);
    // The Ready Check (arena 0) and unknown ids never build a span
    expect(computeProgressionState([0, 9, -1], 1).builtCount).toBe(0);
  });

  it('never parks the beacon on a mastered or non-existent station', () => {
    expect(computeProgressionState([1, 2], 2).nextArenaIndex).toBeNull();
    expect(computeProgressionState([], 0).nextArenaIndex).toBeNull();
    expect(computeProgressionState([], 6).nextArenaIndex).toBeNull();
    expect(computeProgressionState([], 2.5).nextArenaIndex).toBeNull();
    expect(computeProgressionState([1], 4).nextArenaIndex).toBe(4); // any unfinished station may be "next"
    expect(computeProgressionState([1], 4).stations.map((s) => s.state)).toEqual(['done', 'waiting', 'waiting', 'next', 'waiting']);
  });

  it('shows Station Pins on the calm 3D Hub only', () => {
    const hub = { tier: 'ultra-4k' as const, focusMode: false, buildMode: false, overlayOpen: false, celebrating: false };
    expect(shouldShowStationPins(hub)).toBe(true);
    expect(shouldShowStationPins({ ...hub, tier: 'tablet-cozy' })).toBe(true);
    expect(shouldShowStationPins({ ...hub, focusMode: true })).toBe(false); // Focus Arenas
    expect(shouldShowStationPins({ ...hub, buildMode: true })).toBe(false); // Build Mode
    expect(shouldShowStationPins({ ...hub, overlayOpen: true })).toBe(false); // Drawers
    expect(shouldShowStationPins({ ...hub, revealOpen: true })).toBe(false); // Vault reveal card
    expect(shouldShowStationPins({ ...hub, celebrating: true })).toBe(false); // Star lock-in cinematic
    expect(shouldShowStationPins({ ...hub, tier: '2d-safe' })).toBe(false); // mirrored on the canvas instead
  });
});

// ---------------------------------------------------------------------------
// Pin layout solver (pure)
// ---------------------------------------------------------------------------
describe('Pass 5A Station Pin layout (clamped, zero overlap)', () => {
  // Projected landmark anchors on the Hero Overlook, plus the Peek pill + Crown Vault rects
  const VIEWS: { w: number; h: number; anchors: [number, number][]; obstacles: Rect2D[] }[] = [
    {
      w: 1440, h: 900,
      anchors: [[1048, 219], [966, 247], [1034, 308], [971, 346], [442, 258]],
      obstacles: [{ left: 363, top: 247, right: 487, bottom: 293 }, { left: 357, top: 96, right: 444, bottom: 222 }],
    },
    {
      w: 1280, h: 720,
      anchors: [[903, 175], [837, 197], [891, 246], [840, 276], [417, 206]],
      obstacles: [{ left: 343, top: 189, right: 466, bottom: 234 }, { left: 349, top: 76, right: 420, bottom: 178 }],
    },
    {
      w: 600, h: 1024,
      anchors: [[499, 372], [448, 390], [485, 428], [440, 453], [134, 398]],
      obstacles: [{ left: 64, top: 373, right: 188, bottom: 419 }, { left: 68, top: 289, right: 125, bottom: 360 }],
    },
  ];

  for (const view of VIEWS) {
    it(`keeps all five pins readable, apart and inside ${view.w}x${view.h} for every beacon position`, () => {
      for (const next of [1, 2, 3, 4, 5, null]) {
        const done = next === null ? [1, 2, 3, 4, 5] : Array.from({ length: next - 1 }, (_, i) => i + 1);
        const state = computeProgressionState(done, next);
        const anchors: StationPinAnchor[] = state.stations.map((st, i) => ({
          arenaIndex: st.arenaIndex,
          x: view.anchors[i][0],
          y: view.anchors[i][1],
          onScreen: true,
          ...pinSize(st.arenaIndex, st.state),
        }));
        const obstacles: StationPinObstacle[] = [...view.obstacles];
        if (next !== null) {
          const a = view.anchors[next - 1];
          obstacles.push({ left: a[0] - 9, right: a[0] + 9, top: a[1] - 120, bottom: a[1], ignoreFor: next });
        }
        const placed = computeStationPinLayout({ anchors, viewportWidth: view.w, viewportHeight: view.h, obstacles });
        expect(placed).toHaveLength(5);
        expect(placed.every((p) => p.visible)).toBe(true);
        expectCleanPinLayout(placed, view.w, view.h, obstacles);
        // Deterministic: the same inputs always give the same layout
        expect(computeStationPinLayout({ anchors, viewportWidth: view.w, viewportHeight: view.h, obstacles })).toEqual(placed);
      }
    });
  }

  it('floats a lone pin just above its landmark and remembers the anchor for its stem', () => {
    const [pin] = computeStationPinLayout({
      anchors: [{ arenaIndex: 3, x: 640, y: 360, onScreen: true, width: 110, height: 48 }],
      viewportWidth: 1280,
      viewportHeight: 720,
    });
    expect(pin.visible).toBe(true);
    expect((pin.left + pin.right) / 2).toBeCloseTo(640, 5);
    expect(pin.bottom).toBeLessThan(360);
    expect(360 - pin.bottom).toBeLessThanOrEqual(12);
    expect(pin.anchorX).toBe(640);
    expect(pin.anchorY).toBe(360);
  });

  it('clamps pins whose landmark drifts toward any viewport edge', () => {
    for (const [w, h] of [[1280, 720], [600, 1024]] as const) {
      const anchors: StationPinAnchor[] = [
        { arenaIndex: 1, x: 4, y: 10, onScreen: true, width: 160, height: 48 },
        { arenaIndex: 2, x: w - 3, y: 30, onScreen: true, width: 172, height: 48 },
        { arenaIndex: 3, x: 6, y: h - 4, onScreen: true, width: 111, height: 48 },
        { arenaIndex: 4, x: w - 2, y: h - 8, onScreen: true, width: 134, height: 48 },
        { arenaIndex: 5, x: w / 2, y: h / 2, onScreen: true, width: 156, height: 48 },
      ];
      const placed = computeStationPinLayout({ anchors, viewportWidth: w, viewportHeight: h });
      expectCleanPinLayout(placed, w, h);
    }
  });

  it('untangles five pins stacked on the very same landmark', () => {
    for (const [w, h] of [[1280, 720], [600, 1024]] as const) {
      const anchors: StationPinAnchor[] = [1, 2, 3, 4, 5].map((arenaIndex) => ({
        arenaIndex,
        x: w * 0.7,
        y: h * 0.4,
        onScreen: true,
        ...pinSize(arenaIndex, arenaIndex === 1 ? 'next' : 'waiting'),
      }));
      expectCleanPinLayout(computeStationPinLayout({ anchors, viewportWidth: w, viewportHeight: h }), w, h);
    }
  });

  it('never ping-pongs a pin squeezed between two obstacles', () => {
    const vault: Rect2D = { left: 357, top: 96, right: 444, bottom: 222 };
    const peek: Rect2D = { left: 363, top: 247, right: 487, bottom: 293 };
    const [pin] = computeStationPinLayout({
      anchors: [{ arenaIndex: 5, x: 442, y: 258, onScreen: true, width: 156, height: 48 }],
      viewportWidth: 1440,
      viewportHeight: 900,
      obstacles: [vault, peek],
    });
    expect(overlaps(pin, vault)).toBe(false);
    expect(overlaps(pin, peek)).toBe(false);
    expectCleanPinLayout([pin], 1440, 900);
  });

  it('hides pins whose landmark is off screen', () => {
    const placed = computeStationPinLayout({
      anchors: [
        { arenaIndex: 1, x: 300, y: 300, onScreen: true, width: 120, height: 48 },
        { arenaIndex: 2, x: -400, y: 300, onScreen: false, width: 120, height: 48 },
      ],
      viewportWidth: 1280,
      viewportHeight: 720,
    });
    expect(placed.map((p) => p.visible)).toEqual([true, false]);
  });
});

// ---------------------------------------------------------------------------
// Pin DOM layer
// ---------------------------------------------------------------------------
describe('Pass 5A Station Pin layer (DOM)', () => {
  let host: HTMLDivElement;
  beforeEach(() => {
    document.body.innerHTML = '';
    host = document.createElement('div');
    document.body.appendChild(host);
  });

  it('renders five labelled buttons with next / waiting / done hierarchy', () => {
    const layer = new StationPinLayer(host, () => undefined);
    layer.setStates(computeProgressionState([1, 2], 3).stations);
    const pins = [...host.querySelectorAll<HTMLButtonElement>('.station-pin')];
    expect(pins).toHaveLength(5);
    expect(pins.map((p) => p.querySelector('.station-pin-label')?.textContent)).toEqual([
      '1 · Spelling',
      '2 · Time & Coins',
      '3 · Math',
      '4 · Insects',
      '5 · Read & Art',
    ]);
    expect(pins.map((p) => p.dataset.state)).toEqual(['done', 'done', 'next', 'waiting', 'waiting']);
    expect(pins.map((p) => p.dataset.action)).toEqual([1, 2, 3, 4, 5].map((n) => `station-pin-${n}`));
    // Mastered: compact gold check, no "Next" chip
    expect(pins[0].classList.contains('is-done')).toBe(true);
    expect(pins[0].querySelector('.station-pin-mark svg')).not.toBeNull();
    expect(pins[0].querySelector('.station-pin-next')).toBeNull();
    // Next: exactly one glowing "Next" chip
    expect(pins[2].classList.contains('is-next')).toBe(true);
    expect(pins[2].querySelector('.station-pin-next')?.textContent).toBe('Next');
    expect(host.querySelectorAll('.station-pin-next')).toHaveLength(1);
    // Waiting: calm dot, still a real button
    expect(pins[3].classList.contains('is-waiting')).toBe(true);
    expect(pins[3].querySelector('.station-pin-dot')).not.toBeNull();
    for (const p of pins) {
      expect(p.type).toBe('button');
      expect(p.getAttribute('aria-label')).toMatch(/^Station \d, /);
    }
    layer.dispose();
    expect(host.querySelector('.station-pin-layer')).toBeNull();
  });

  it('launches the matching Arena when any pin is clicked (mastered ones replay)', () => {
    const picked: number[] = [];
    const layer = new StationPinLayer(host, (i) => picked.push(i));
    layer.setStates(computeProgressionState([1], 2).stations);
    for (const n of [1, 2, 3, 4, 5]) host.querySelector<HTMLButtonElement>(`[data-action="station-pin-${n}"]`)?.click();
    expect(picked).toEqual([1, 2, 3, 4, 5]);
    layer.dispose();
  });

  it('hides as one unit and positions pins from projected anchors', () => {
    const layer = new StationPinLayer(host, () => undefined);
    layer.setStates(computeProgressionState([], 1).stations);
    const anchors = [[903, 175], [837, 197], [891, 246], [840, 276], [417, 206]].map(([x, y], i) => ({ arenaIndex: i + 1, x, y, onScreen: true }));
    const placed = layer.layout(anchors, 1280, 720);
    expectCleanPinLayout(placed, 1280, 720);
    const snap = layer.getSnapshot();
    expect(snap.every((p) => p.visible)).toBe(true);
    expect(snap.map((p) => p.state)).toEqual(['next', 'waiting', 'waiting', 'waiting', 'waiting']);
    expect([...host.querySelectorAll<HTMLElement>('.station-pin')].every((el) => el.style.display !== 'none')).toBe(true);

    layer.setHidden(true);
    expect(layer.isHidden()).toBe(true);
    expect(layer.root.hidden).toBe(true);
    expect(layer.root.classList.contains('is-hidden')).toBe(true);
    expect(layer.getSnapshot().every((p) => !p.visible)).toBe(true);
    layer.setHidden(false);
    expect(layer.root.hidden).toBe(false);
    layer.dispose();
  });

  it('styles pins as 48px tap targets that vanish with Focus Arenas and Drawers', () => {
    expect(CSS).toMatch(/\.station-pin\s*\{[^}]*min-height:\s*var\(--hit\)/);
    const hideRule = CSS.match(/\.station-pin-layer\[hidden\][^{]*\{[^}]*\}/)?.[0] ?? '';
    expect(hideRule).toContain('#app.focus-mode .station-pin-layer');
    expect(hideRule).toContain('#app.overlay-open .station-pin-layer');
    expect(hideRule).toContain('.station-pin-layer.is-hidden');
    expect(hideRule).toMatch(/display:\s*none/);
    expect(CSS).toMatch(/\.station-pin\.is-next \.station-pin-body/);
    expect(CSS).toMatch(/\.station-pin\.is-done \.station-pin-body/);
  });
});

// ---------------------------------------------------------------------------
// 2D Safe mirror
// ---------------------------------------------------------------------------
describe('Pass 5A 2D Safe mirror', () => {
  it('lays five bridge tiles beside the Vault without touching any hotspot, label or pet', () => {
    for (const [w, h] of [[1440, 900], [1280, 720], [600, 1024], [360, 640]] as const) {
      const layout = compute2DSafeLayout(w, h, 6);
      expect(layout.bridgeSpans).toHaveLength(5);
      const others: Rect2D[] = [layout.crownRect, layout.easelFrameRect];
      for (const n of layout.landmarks) others.push(n.circleRect, n.labelRect);
      for (const p of layout.pets) others.push(p.rect);
      layout.bridgeSpans.forEach((tile, i) => {
        expect(tile.right - tile.left).toBeGreaterThan(6);
        expect(tile.left).toBeGreaterThanOrEqual(0);
        expect(tile.right).toBeLessThanOrEqual(w);
        expect(tile.top).toBeGreaterThanOrEqual(0);
        for (const o of others) expect(overlaps(tile, o), `tile ${i} @${w}x${h}`).toBe(false);
        for (let j = i + 1; j < 5; j++) expect(overlaps(tile, layout.bridgeSpans[j])).toBe(false);
      });
      // Span 1 starts at the island, span 5 reaches the Vault
      for (let i = 1; i < 5; i++) expect(layout.bridgeSpans[i].left).toBeGreaterThan(layout.bridgeSpans[i - 1].left);
      expect(layout.bridgeSpans[4].right).toBeLessThanOrEqual(layout.crownRect.left + 0.5);
    }
  });
});

// ---------------------------------------------------------------------------
// The real engine (stub renderer): batches, syncProgression, pins, lock-in cinematic
// ---------------------------------------------------------------------------
describe('Pass 5A VoxelEngine progression (real scene graph, stub renderer)', () => {
  type EngineInternals = { island: FrostcrystalIslandSpec | null; elapsed: number };
  let host: HTMLDivElement;
  let engine: VoxelEngine;
  let clock = 1000;
  let rafQueue: ((now: number) => void)[] = [];
  const events = { lockIns: [] as [number, number][], vaultOpened: 0, selected: [] as number[], tapVault: [] as [boolean, number][] };

  /** Runs `frames` render-loop ticks of `ms` each. */
  const step = (frames: number, ms = 16): void => {
    for (let i = 0; i < frames; i++) {
      clock += ms;
      const due = rafQueue;
      rafQueue = [];
      for (const cb of due) cb(clock);
    }
  };
  const setViewport = (w: number, h: number): void => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: w });
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: h });
    window.dispatchEvent(new Event('resize'));
  };
  const world = (): FrostcrystalIslandSpec['progression'] => {
    const island = (engine as unknown as EngineInternals).island;
    if (!island) throw new Error('3D island missing: the engine fell back to 2D Safe');
    return island.progression;
  };
  const alpha = (part: number): number => world().uniforms.parts.value[part].w;
  const fake2d = (canvas: HTMLCanvasElement): unknown => {
    const fn = (): unknown => proxy;
    const proxy: unknown = new Proxy(fn, {
      get: (_t, key) => (key === 'canvas' ? canvas : key === 'width' ? 10 : key === 'data' ? new Uint8ClampedArray(4) : proxy),
      set: () => true,
      apply: () => proxy,
    });
    return proxy;
  };

  beforeAll(() => {
    vi.stubGlobal('requestAnimationFrame', (cb: (now: number) => void) => {
      rafQueue.push(cb);
      return rafQueue.length;
    });
    vi.stubGlobal('cancelAnimationFrame', () => {
      rafQueue = [];
    });
    vi.spyOn(performance, 'now').mockImplementation(() => clock);
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement, kind: string) {
      return (kind === '2d' ? fake2d(this) : null) as never;
    });
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1280 });
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 720 });
    document.body.innerHTML = '';
    host = document.createElement('div');
    document.body.appendChild(host);
    engine = new VoxelEngine(
      host,
      {
        onSelectLandmark: (i) => events.selected.push(i),
        onTapPet: () => undefined,
        onBridgeSpanLockIn: (arenaIndex, built) => events.lockIns.push([arenaIndex, built]),
        onVaultOpened: () => {
          events.vaultOpened++;
        },
        onTapVault: (unlocked, built) => events.tapVault.push([unlocked, built]),
      },
      {
        qualityTier: 'ultra-4k',
        skyMode: 'day',
        completedArenas: [],
        unlockedPets: ['pip', 'mochi', 'luna', 'waddles', 'clover', 'sparkle'],
        unlockedDecor: ['lanterns', 'aurora_arch', 'wishing_fountain', 'snowman_trio'],
        readyCheckDone: true,
        mosaicPixels: '',
      },
    );
    step(4);
  }, 120_000);

  afterAll(() => {
    engine.dispose();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('boots the full Ultra 4K scene at <= 80 combined draw batches', () => {
    const t = engine.getTelemetry();
    expect(t.tier).toBe('ultra-4k'); // no silent fallback to 2D Safe
    // Island + all six pets + atmosphere/particle FX + Build Terrace + Bridge/Vault/Beacon
    expect(t.batchCount).toBeLessThanOrEqual(80);
    expect(t.batchCount).toBeGreaterThan(40);
    expect(t.instanceCount).toBeGreaterThanOrEqual(40_000);
    expect(t.microCount).toBeGreaterThanOrEqual(35_000);
    expect(t.pointLightCount).toBeLessThanOrEqual(10);
  });

  it('0/5: every span is a ghost, the Vault is locked and the beacon stands on 1 · Spelling', () => {
    engine.syncProgression([], 1);
    step(60);
    const snap = engine.getProgressionSnapshot();
    expect(snap.spans).toEqual([false, false, false, false, false]);
    expect(snap.builtCount).toBe(0);
    expect(snap.vaultUnlocked).toBe(false);
    expect(snap.nextArenaIndex).toBe(1);
    expect(snap.beaconArenaIndex).toBe(1);
    expect(snap.stations.map((s) => s.state)).toEqual(['next', 'waiting', 'waiting', 'waiting', 'waiting']);

    const P = world();
    expect(P.uniforms.spanPop.value).toEqual([0, 0, 0, 0, 0]);
    for (let i = 0; i < 5; i++) {
      expect(alpha(P.parts.ghost[i]), `ghost ${i}`).toBeGreaterThan(0.3);
      expect(alpha(P.parts.veil[i]), `veil ${i}`).toBeGreaterThan(0.3); // dormant: frosted
      expect(alpha(P.parts.halo[i]), `halo ${i}`).toBe(0);
    }
    expect(alpha(P.parts.beacon[0])).toBeGreaterThan(0.5);
    for (let i = 1; i < 5; i++) expect(alpha(P.parts.beacon[i])).toBe(0);
    expect(alpha(P.parts.vaultLock)).toBeGreaterThan(0.9);
    expect(alpha(P.parts.vaultDome)).toBeGreaterThan(0.3);
    expect(P.uniforms.bridgeGlow.value).toBe(0);
    expect(engine.getQaSceneSnapshot().crownVisible).toBe(false);
  });

  it('2/5: two spans snap solid, three stay ghosts, stations 1 & 2 awaken and the beacon moves to 3 · Math', () => {
    engine.syncProgression([1, 2], 3);
    step(120);
    const snap = engine.getProgressionSnapshot();
    expect(snap.spans).toEqual([true, true, false, false, false]);
    expect(snap.builtCount).toBe(2);
    expect(snap.vaultUnlocked).toBe(false);
    expect(snap.nextArenaIndex).toBe(3);
    expect(snap.pins.map((p) => p.state)).toEqual(['done', 'done', 'next', 'waiting', 'waiting']);

    const P = world();
    expect(P.uniforms.spanPop.value).toEqual([1, 1, 0, 0, 0]);
    for (const i of [0, 1]) {
      expect(alpha(P.parts.ghost[i])).toBe(0); // built: no ghost left behind
      expect(alpha(P.parts.veil[i])).toBe(0); // awakened: frost cleared
      expect(alpha(P.parts.halo[i])).toBeGreaterThan(0.2); // warm golden-amber glow
    }
    for (const i of [2, 3, 4]) {
      expect(alpha(P.parts.ghost[i])).toBeGreaterThan(0.3);
      expect(alpha(P.parts.veil[i])).toBeGreaterThan(0.3);
      expect(alpha(P.parts.halo[i])).toBe(0);
    }
    expect(P.parts.beacon.map((b) => alpha(b) > 0.5)).toEqual([false, false, true, false, false]);
    expect(alpha(P.parts.beacon[0])).toBe(0);
    expect(alpha(P.parts.vaultLock)).toBeGreaterThan(0.9);
    expect(events.vaultOpened).toBe(0);
  });

  it('5/5: the whole bridge glows, the Vault lock is gone and the Crown rises free', () => {
    engine.syncProgression([1, 2, 3, 4, 5], null);
    step(260);
    const snap = engine.getProgressionSnapshot();
    expect(snap.spans).toEqual([true, true, true, true, true]);
    expect(snap.vaultUnlocked).toBe(true);
    expect(snap.nextArenaIndex).toBeNull();
    expect(snap.beaconArenaIndex).toBeNull();
    expect(snap.pins.every((p) => p.state === 'done')).toBe(true);

    const P = world();
    expect(P.uniforms.spanPop.value).toEqual([1, 1, 1, 1, 1]);
    for (let i = 0; i < 5; i++) {
      expect(alpha(P.parts.ghost[i])).toBe(0);
      expect(alpha(P.parts.veil[i])).toBe(0);
      expect(alpha(P.parts.beacon[i])).toBe(0);
    }
    expect(alpha(P.parts.vaultLock)).toBe(0);
    expect(alpha(P.parts.vaultKeyhole)).toBe(0);
    expect(alpha(P.parts.vaultDome)).toBe(0);
    expect(P.uniforms.bridgeGlow.value).toBeGreaterThan(0.3);
    expect(events.vaultOpened).toBe(1); // the lock shatters exactly once
    expect(engine.getQaSceneSnapshot().crownVisible).toBe(true);
    const crown = (engine as unknown as EngineInternals).island!.crownGroup;
    expect(crown.position.y).toBeGreaterThan(P.vault.crownLockedY + 1);
    expect(crown.scale.x).toBeCloseTo(1, 2);
  });

  it('a weekly reset drops every span straight back to a ghost and re-locks the Vault', () => {
    engine.syncProgression([], 1);
    step(120);
    const P = world();
    expect(P.uniforms.spanPop.value).toEqual([0, 0, 0, 0, 0]);
    expect(alpha(P.parts.vaultLock)).toBeGreaterThan(0.9);
    expect(P.uniforms.bridgeGlow.value).toBe(0);
    expect(engine.getProgressionSnapshot().vaultUnlocked).toBe(false);
    expect(alpha(P.parts.beacon[0])).toBeGreaterThan(0.5);
  });

  it('keeps all five pins clamped and apart at 1280x720 and 600x1024 in every progression state', () => {
    // Open Sky-Map (M) so Station Pins float above all 5 spread-out archipelago islands
    engine.resetCameraView();
    step(65);
    for (const [w, h] of [[1280, 720], [600, 1024]] as const) {
      setViewport(w, h);
      for (const done of [[], [1], [1, 2], [1, 2, 3], [1, 2, 3, 4], [1, 2, 3, 4, 5], [2, 4]]) {
        engine.syncProgression(done, firstUnfinishedArena(done));
        step(30);
        const snap = engine.getProgressionSnapshot();
        expect(snap.pinsHidden).toBe(false);
        expect(snap.pins).toHaveLength(5);
        expect(snap.pins.every((p) => p.visible), `all pins on screen @${w}x${h}`).toBe(true);
        expectCleanPinLayout(snap.pins, w, h);
      }
    }
    setViewport(1280, 720);
    engine.syncProgression([], 1);
    step(30);
  });

  it('hides the pins during Focus Arenas, Build Mode, Drawers and the Vault reveal (the Cabin Cutaway is gone)', () => {
    engine.resetCameraView();
    step(65);
    const layer = host.querySelector<HTMLElement>('.station-pin-layer');
    expect(layer).not.toBeNull();
    const hidden = (): boolean => engine.getProgressionSnapshot().pinsHidden && Boolean(layer?.hidden);
    expect(hidden()).toBe(false);

    engine.setFocusMode(true); // Focus Arena
    expect(hidden()).toBe(true);
    engine.setFocusMode(false);
    expect(hidden()).toBe(false);

    engine.setBuildMode(true); // Build Mode
    expect(hidden()).toBe(true);
    engine.setBuildMode(false);
    expect(hidden()).toBe(false);

    engine.setOverlayPaused(true); // Quests / Sanctuary / Chapters / Settings drawers
    expect(hidden()).toBe(true);
    engine.setOverlayPaused(false);
    expect(hidden()).toBe(false);

    engine.setVaultRevealOpen(true); // Vault reveal card
    expect(hidden()).toBe(true);
    engine.setVaultRevealOpen(false);
    expect(hidden()).toBe(false);

    // v5.2: the Cabin Cutaway is gone (real walk-in interiors replaced it). No Peek Inside / Close Roof
    // control exists any more, and the `C` shortcut no longer hijacks the camera or hides the pins.
    expect(host.querySelector('.peek-cabin-pill, [data-action="peek-cabin"]')).toBeNull();
    expect(host.textContent ?? '').not.toMatch(/Peek Inside|Close Roof/);
    expect('toggleCabinCutaway' in engine).toBe(false);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'c' }));
    step(200);
    expect(hidden()).toBe(false);
    expect(host.querySelector('.peek-cabin-pill')).toBeNull();
  });

  it('clicking a pin launches its Arena exactly like tapping the 3D building', () => {
    events.selected.length = 0;
    host.querySelector<HTMLButtonElement>('[data-action="station-pin-4"]')?.click();
    host.querySelector<HTMLButtonElement>('[data-action="station-pin-1"]')?.click();
    expect(events.selected).toEqual([4, 1]);
    engine.resetCameraView();
    step(200);
  });

  it('celebrateStarUnlock: the new span waits as a ghost behind the Arena, then locks in once on the live Hub', () => {
    events.lockIns.length = 0;
    engine.syncProgression([1], 2);
    step(120);
    const P = world();
    expect(P.uniforms.spanPop.value).toEqual([1, 0, 0, 0, 0]);

    // Arena 2 is open (render loop paused) when its Star is earned
    engine.setOverlayPaused(true);
    step(10);
    engine.syncProgression([1, 2], 3);
    step(10);
    expect(P.uniforms.spanPop.value[1]).toBe(0); // still a ghost: nothing is spent behind the glass
    expect(events.lockIns).toEqual([]);

    // Back to the Sanctuary: rendering resumes first, then the cinematic plays
    engine.setOverlayPaused(false);
    expect(engine.isRenderPaused()).toBe(false);
    engine.celebrateStarUnlock(2);
    engine.celebrateStarUnlock(2); // idempotent: never queued twice
    expect(engine.isCelebrating()).toBe(true);
    expect(engine.getProgressionSnapshot().pinsHidden).toBe(true); // pins step aside for the cinematic
    expect(P.uniforms.spanPop.value[1]).toBe(0);
    expect(alpha(P.parts.ghost[1])).toBeGreaterThan(0.3);

    step(40); // 0.64s: the Star Shard is still flying
    expect(events.lockIns).toEqual([]);
    step(400); // well past the ~2.2s cinematic
    expect(events.lockIns).toEqual([[2, 2]]); // one chime cue, for arena 2, with 2 of 5 built
    expect(P.uniforms.spanPop.value).toEqual([1, 1, 0, 0, 0]);
    expect(alpha(P.parts.ghost[1])).toBe(0);
    expect(alpha(P.parts.veil[1])).toBe(0);
    expect(engine.isCelebrating()).toBe(false);
    expect(engine.getProgressionSnapshot().pinsHidden).toBe(false);

    // Stars that are not earned (or not Arena Stars) never celebrate
    engine.celebrateStarUnlock(5);
    engine.celebrateStarUnlock(0);
    engine.celebrateStarUnlock(9);
    expect(engine.isCelebrating()).toBe(false);
  });

  it('a cinematic interrupted by an overlay lands instantly instead of freezing half-built', () => {
    events.lockIns.length = 0;
    engine.syncProgression([1, 2, 3], 4);
    engine.celebrateStarUnlock(3);
    step(10);
    expect(engine.isCelebrating()).toBe(true);
    engine.setOverlayPaused(true);
    expect(engine.isCelebrating()).toBe(false);
    expect(world().uniforms.spanPop.value).toEqual([1, 1, 1, 0, 0]); // solid at once, never stuck as a ghost
    expect(alpha(world().parts.ghost[2])).toBe(0);
    expect(events.lockIns).toEqual([]); // and no chime rings out from behind the glass
    engine.setOverlayPaused(false);
    step(60);
    expect(engine.getProgressionSnapshot().pinsHidden).toBe(false);
  });

  it('mirrors the same progression on the 2D Safe canvas without pins or 3D batches', () => {
    engine.syncProgression([1, 2], 3);
    engine.setQualityTier('2d-safe');
    step(20); // draws the bridge tiles, locked Vault and beacon ring on the canvas mirror
    const t = engine.getTelemetry();
    expect(t.tier).toBe('2d-safe');
    expect(t.batchCount).toBe(0);
    const snap = engine.getProgressionSnapshot();
    expect(snap.spans).toEqual([true, true, false, false, false]);
    expect(snap.nextArenaIndex).toBe(3);
    expect(snap.pinsHidden).toBe(true);

    events.lockIns.length = 0;
    engine.syncProgression([1, 2, 3], 4);
    engine.celebrateStarUnlock(3);
    step(20);
    expect(events.lockIns).toEqual([[3, 3]]); // the chime cue still fires in 2D Safe
    expect(engine.isCelebrating()).toBe(false);
  });
});
