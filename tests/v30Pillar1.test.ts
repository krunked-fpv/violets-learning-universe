import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

// Real VoxelEngine harness with stub WebGLRenderer (same contract as Pass 5A / 5B / v2.5 Wave B)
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

import * as THREE from 'three';
import {
  formatAutoColon,
  mountArena2ClockMarket,
  stepTimeInput,
  TIME_ENTRY_PLACEHOLDER,
} from '../src/arenas/Arena2ClockMarket';
import type { ArenaHostContext } from '../src/arenas/types';
import { sfx } from '../src/audio/sfx';
import {
  createDefaultState,
  sanitizeState,
  type RenderDistanceSetting,
  type UniverseState,
} from '../src/state/storage';
import { decodeSyncCode, encodeSyncCode } from '../src/state/syncCode';
import { mountParentHub } from '../src/ui/ParentHub';
import { CARTRIDGE_2026_12_14 } from '../src/weeks/2026-12-14';
import {
  CharacterBatch,
  VIOLET_AVATAR_UNIT,
  VIOLET_PALETTE,
  VIOLET_STANDING_HEIGHT,
} from '../src/world/characterBatch';
import { buildFrostcrystalIsland } from '../src/world/frostcrystalIsland';
import { WalkMap, Walker } from '../src/world/violetWalk';
import { VoxelEngine } from '../src/world/voxelEngine';
import { createVoxelPet, type CharacterBox, type PetId } from '../src/world/voxelPets';

// ---------------------------------------------------------------------------
// 1. Character-to-Pet Proportion Proof (Pip strictly 0.45x - 0.58x of Violet)
// ---------------------------------------------------------------------------
describe('v3.0 Pillar 1 — Character-to-Pet Proportions', () => {
  const PET_IDS: PetId[] = ['pip', 'mochi', 'luna', 'waddles', 'clover', 'sparkle'];

  function measureVioletStandingHeight(): number {
    const batch = new CharacterBatch([]);
    const boxes = (batch as unknown as { boxes: CharacterBox[] }).boxes;
    const dummyWalker = {
      position: new THREE.Vector3(0, 0, 0),
      lift: 0,
      moving: false,
      heading: 0,
      velocity: 0,
      gliding: false,
      wingOpen: 0,
    } as unknown as Walker;
    // Measure uncrowned standing Violet so crown height doesn't distort ratio
    batch.update(dummyWalker, 0, false, false, false, false);
    const m = new THREE.Matrix4();
    const pos = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    const scl = new THREE.Vector3();
    let minY = Infinity;
    let maxY = -Infinity;
    const crownColors = new Set<number>([
      VIOLET_PALETTE.crownBand,
      VIOLET_PALETTE.crownPoint,
      VIOLET_PALETTE.crownGem,
      VIOLET_PALETTE.crownHeartGem,
    ]);
    for (let i = 0; i < batch.violetBoxCount; i++) {
      if (crownColors.has(boxes[i].color)) continue;
      batch.mesh.getMatrixAt(i, m);
      m.decompose(pos, quat, scl);
      if (scl.lengthSq() === 0) continue;
      minY = Math.min(minY, pos.y - scl.y / 2);
      maxY = Math.max(maxY, pos.y + scl.y / 2);
    }
    return maxY - minY;
  }

  it('scales Pip to waist/knee-high companion size (strictly 0.45x - 0.58x of Violet standing height)', () => {
    const violetH = measureVioletStandingHeight();
    expect(violetH).toBeCloseTo(VIOLET_STANDING_HEIGHT, 2);
    expect(violetH).toBeCloseTo(22.4 * VIOLET_AVATAR_UNIT, 2);

    const pip = createVoxelPet('pip', new THREE.Vector3(0, 0, 0), 0);
    pip.root.updateMatrixWorld(true);
    const pipBox = new THREE.Box3();
    pip.bodyPivot.traverse((obj) => {
      if (obj instanceof THREE.Mesh && obj !== pip.hitCollider) {
        obj.geometry.computeBoundingBox();
        if (obj.geometry.boundingBox) {
          const b = obj.geometry.boundingBox.clone().applyMatrix4(obj.matrixWorld);
          pipBox.union(b);
        }
      }
    });
    const pipH = pipBox.max.y - pipBox.min.y;
    const ratio = pipH / violetH;
    console.log(
      `[v3.0 Pillar 1] Violet standing height = ${violetH.toFixed(3)}u, Pip height = ${pipH.toFixed(3)}u (ratio = ${ratio.toFixed(3)}x)`,
    );
    expect(ratio).toBeGreaterThanOrEqual(0.45);
    expect(ratio).toBeLessThanOrEqual(0.58);
  });

  it('scales all 6 Sanctuary pets cleanly to ~45% - 58% of Violet standing height', () => {
    const violetH = measureVioletStandingHeight();
    for (const id of PET_IDS) {
      const pet = createVoxelPet(id, new THREE.Vector3(0, 0, 0), 0);
      pet.root.updateMatrixWorld(true);
      const box = new THREE.Box3();
      pet.bodyPivot.traverse((obj) => {
        if (obj instanceof THREE.Mesh && obj !== pet.hitCollider) {
          obj.geometry.computeBoundingBox();
          if (obj.geometry.boundingBox) {
            box.union(obj.geometry.boundingBox.clone().applyMatrix4(obj.matrixWorld));
          }
        }
      });
      const h = box.max.y - box.min.y;
      const ratio = h / violetH;
      expect(ratio, `pet ${id} height ratio ${ratio.toFixed(3)}`).toBeGreaterThanOrEqual(0.45);
      expect(ratio, `pet ${id} height ratio ${ratio.toFixed(3)}`).toBeLessThanOrEqual(0.58);
    }
  });
});

// ---------------------------------------------------------------------------
// 2. Spatial Chunk Culling, Render Distance (4x/8x/16x), 88° 1P Body & Glide
// ---------------------------------------------------------------------------
describe('v3.0 Pillar 1 — Spatial Chunks, 88° 1st-Person Body & Crystal-Wing Glide', () => {
  let host: HTMLDivElement;
  let engine: VoxelEngine;
  let clock = 1000;
  let rafQueue: ((now: number) => void)[] = [];

  const step = (frames: number, ms = 16): void => {
    for (let i = 0; i < frames; i++) {
      clock += ms;
      const due = rafQueue;
      rafQueue = [];
      for (const cb of due) cb(clock);
    }
  };

  const fake2d = (canvas: HTMLCanvasElement): unknown => {
    const fn = (): unknown => proxy;
    const proxy: unknown = new Proxy(fn, {
      get: (_t, key) =>
        key === 'canvas' ? canvas : key === 'width' ? 10 : key === 'data' ? new Uint8ClampedArray(4) : proxy,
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
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (
      this: HTMLCanvasElement,
      kind: string,
    ) {
      return (kind === '2d' ? fake2d(this) : null) as never;
    });
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1280 });
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 720 });
    document.body.innerHTML = '';
    host = document.createElement('div');
    document.body.appendChild(host);
    engine = new VoxelEngine(
      host,
      { onSelectLandmark: () => undefined, onTapPet: () => undefined },
      {
        qualityTier: 'ultra-4k',
        skyMode: 'day',
        renderDistance: 8,
        completedArenas: [1, 2, 3, 4, 5],
        unlockedPets: ['pip', 'mochi', 'luna', 'waddles', 'clover', 'sparkle'],
        unlockedDecor: ['lanterns', 'aurora_arch', 'wishing_fountain', 'snowman_trio'],
        readyCheckDone: true,
        mosaicPixels: '',
        placedBlocks: [],
      },
    );
    step(4);
  }, 120_000);

  afterAll(() => {
    engine.dispose();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('shows full island overview in Sky-Map (M) and culls strictly fewer chunks at Near 4x vs Far 16x in Explore Mode (<= 80 batches)', () => {
    // Fresh boot starts directly in grounded 3P Explore (not floating-cake orbit)
    expect(engine.getTelemetry().gear).toBe('explore-3p');
    // Toggle Sky-Map (M) to view all 7 islands unculled
    engine.resetCameraView();
    step(4);
    const godsEye = engine.getTelemetry();
    expect(godsEye.gear).toBe('gods-eye');
    expect(godsEye.batchCount).toBeLessThanOrEqual(80);
    expect(godsEye.totalChunks).toBeGreaterThan(20);
    expect(godsEye.visibleChunks).toBe(godsEye.totalChunks);

    // Dive back into Explore Mode (750ms swoop -> explore-3p)
    engine.toggleExplore();
    step(65, 16);
    expect(engine.getTelemetry().gear).toBe('explore-3p');

    const island = (engine as unknown as { island: { chunkController: { getActiveInstanceCount?: () => number }; group: THREE.Group } }).island;
    const drawnStaticInstances = (): number => {
      let sum = 0;
      island.group.traverse((o) => {
        if (o instanceof THREE.InstancedMesh) sum += o.count;
      });
      return sum;
    };

    // Near · 4x
    engine.setRenderDistance(4);
    step(4);
    const t4 = engine.getTelemetry();
    const snap4 = engine.getQaSceneSnapshot();
    const inst4 = drawnStaticInstances();

    // Mid · 8x
    engine.setRenderDistance(8);
    step(4);
    const t8 = engine.getTelemetry();
    const inst8 = drawnStaticInstances();

    // Far · 16x
    engine.setRenderDistance(16);
    step(4);
    const t16 = engine.getTelemetry();
    const snap16 = engine.getQaSceneSnapshot();
    const inst16 = drawnStaticInstances();

    console.log(
      `[v3.0 Pillar 1] Chunks total=${t16.totalChunks} | Near 4x=${t4.visibleChunks} (${inst4} inst) | Mid 8x=${t8.visibleChunks} (${inst8} inst) | Far 16x=${t16.visibleChunks} (${inst16} inst) | combined batchCount=${t16.batchCount}`,
    );

    expect(t4.renderDistance).toBe(4);
    expect(t8.renderDistance).toBe(8);
    expect(t16.renderDistance).toBe(16);
    expect(t4.visibleChunks).toBeGreaterThan(0);
    expect(t4.visibleChunks).toBeLessThan(t8.visibleChunks);
    expect(t4.visibleChunks).toBeLessThan(t16.visibleChunks);
    expect(inst4).toBeLessThan(inst16);
    expect(snap4.chunks.visible).toBe(t4.visibleChunks);
    expect(snap16.chunks.visible).toBe(t16.visibleChunks);
    expect(snap4.chunks.total).toBe(t4.totalChunks);
    expect(t4.batchCount).toBeLessThanOrEqual(80);
    expect(t16.batchCount).toBeLessThanOrEqual(80);

    // Returning to God's-Eye restores the full island overview immediately
    engine.resetCameraView();
    step(4);
    const backGods = engine.getTelemetry();
    expect(backGods.visibleChunks).toBe(backGods.totalChunks);
    expect(backGods.batchCount).toBeLessThanOrEqual(80);
  });

  it('raises 1st-person FoV to 88°, renders 1P body strictly in explore-1p, and restores standard FoV on exit', () => {
    const standardFov = engine.getCameraFov();
    expect(standardFov).toBeLessThan(60);

    // Enter Explore 3P -> verify 1P body hidden
    engine.toggleExplore();
    step(65, 16);
    expect(engine.getTelemetry().gear).toBe('explore-3p');
    const scene = (engine as unknown as { scene: THREE.Scene }).scene;
    const fpMesh = scene.getObjectByName('violet-first-person-body') as THREE.InstancedMesh;
    expect(fpMesh).toBeInstanceOf(THREE.InstancedMesh);
    expect(fpMesh.visible).toBe(false);
    expect(fpMesh.count).toBe(0);

    // Switch to Explore 1P -> FoV rises smoothly to 88°, 1P body visible
    engine.togglePerspective();
    step(60, 16);
    const fov1p = engine.getCameraFov();
    expect(engine.getTelemetry().gear).toBe('explore-1p');
    expect(fov1p).toBeGreaterThanOrEqual(85);
    expect(fov1p).toBeLessThanOrEqual(92);
    expect(fov1p).toBeCloseTo(88, 0);
    expect(fpMesh.visible).toBe(true);
    expect(fpMesh.count).toBeGreaterThan(20);

    // Exit to 3P -> 1P body hides immediately and FoV returns smoothly to standard (< 60°)
    engine.togglePerspective();
    step(60, 16);
    expect(engine.getTelemetry().gear).toBe('explore-3p');
    expect(fpMesh.visible).toBe(false);
    expect(fpMesh.count).toBe(0);
    expect(engine.getCameraFov()).toBeLessThan(60);

    // Exit back to God's-Eye
    engine.resetCameraView();
    step(4);
    expect(fpMesh.visible).toBe(false);
  });

  it('Crystal-Wing Glide slows airborne descent, unfolds glowing wings, and clamps strictly against void falls', () => {
    const island = buildFrostcrystalIsland('');
    const map = new WalkMap(island.walkHeightAt);

    // 1) Compare free-fall vs Crystal-Wing Glide descent speed from an airborne hop
    const origin = new THREE.Vector3(0, map.height(0, 0), 0);
    const freeWalker = new Walker(map, origin);
    const glideWalker = new Walker(map, origin);

    // Jump on frame 0
    freeWalker.jump();
    glideWalker.jump();

    // Advance until both reach apex (~0.40s) and begin descending
    for (let i = 0; i < 27; i++) {
      freeWalker.step(0.016, 0, 0, false);
      glideWalker.step(0.016, 0, 0, false);
    }
    expect(freeWalker.velocity).toBeLessThan(0);
    expect(glideWalker.velocity).toBeLessThan(0);

    // Hold Space on glideWalker while freeWalker keeps falling
    let glideEngaged = false;
    let maxWingOpen = 0;
    let freeMinVel = 0;
    let glideVelWhileGliding = 0;
    for (let i = 0; i < 20; i++) {
      freeWalker.step(0.016, 0, 0, false);
      glideWalker.step(0.016, 0, 0, true);
      if (freeWalker.lift > 0) freeMinVel = Math.min(freeMinVel, freeWalker.velocity);
      if (glideWalker.gliding) {
        glideEngaged = true;
        maxWingOpen = Math.max(maxWingOpen, glideWalker.wingOpen);
        glideVelWhileGliding = glideWalker.velocity;
      }
    }
    expect(glideEngaged).toBe(true);
    expect(maxWingOpen).toBeGreaterThan(0.5);
    // Glide descent is strictly gentler (less negative) than free-fall
    expect(glideVelWhileGliding).toBeGreaterThan(freeMinVel);
    expect(Math.abs(glideVelWhileGliding)).toBeLessThan(Math.abs(freeMinVel));
    // Glide stays airborne longer than free-fall
    expect(glideWalker.lift).toBeGreaterThan(freeWalker.lift);

    // 2) Verify CharacterBatch displays translucent Crystal Wings in both 3P and 1P when gliding
    const batch = new CharacterBatch([]);
    const cam = new THREE.PerspectiveCamera(88, 16 / 9, 0.08, 200);
    batch.update(glideWalker, 1.0, false, false, false, false, cam);
    expect(batch.wingsMesh.visible).toBe(true);
    expect(batch.wingsMesh.count).toBeGreaterThan(10);
    batch.update(glideWalker, 1.0, true, false, false, false, cam);
    expect(batch.wingsMesh.visible).toBe(true);
    expect(batch.wingsMesh.count).toBeGreaterThan(10);

    // 3) Hard void-safety clamp: gliding straight outward in all 4 cardinal directions can NEVER enter the void
    const dirs: [number, number][] = [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ];
    for (const [dx, dz] of dirs) {
      const w = new Walker(map, origin);
      for (let i = 0; i < 600; i++) {
        // Repeatedly jump + hold Space in mid-air to try gliding past the rim
        if (w.lift === 0) w.jump();
        const holdGlide = w.lift > 0.05 && w.velocity <= 1.2;
        w.step(0.05, dx, dz, holdGlide);
        expect(map.height(w.position.x, w.position.z)).toBeGreaterThan(-100);
        expect(w.position.y).toBeGreaterThanOrEqual(-0.5);
      }
    }
  });

  it('airborne leaps can drop onto lower ledges but never climb a ledge taller than the 1-block step rule', () => {
    const ledge = (high: 'east' | 'west') =>
      new WalkMap((x, z) =>
        Math.abs(x) < 20 && Math.abs(z) < 20 ? ((high === 'east' ? x >= 0 : x < 0) ? 1.2 : 0) : -999,
      );
    const run = (map: WalkMap, startX: number): Walker => {
      const w = new Walker(map, new THREE.Vector3(startX, map.height(startX, 0.1), 0.1));
      for (let i = 0; i < 240; i++) {
        if (w.lift === 0) w.jump();
        w.step(0.016, 1, 0, w.lift > 0.05 && w.velocity <= 1.2);
      }
      return w;
    };
    // 1.2u rise: jumping + gliding east must stay below the ledge (no wall/roof scaling)
    const up = run(ledge('east'), -1.5);
    expect(up.position.x).toBeLessThan(0);
    // 1.2u drop: leaping off the upper ledge lands on the lower ground
    const down = run(ledge('west'), -1.5);
    expect(down.position.x).toBeGreaterThan(0);
  });
});

// ---------------------------------------------------------------------------
// 3. Arena 2 Automatic Colon Proof + No Live-Answer Spoilers
// ---------------------------------------------------------------------------
describe('v3.0 Pillar 1 — Arena 2 Automatic Colon', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(sfx, 'playTap').mockImplementation(() => undefined);
    vi.spyOn(sfx, 'playGoldenCrit').mockImplementation(() => undefined);
    vi.spyOn(sfx, 'playRewindShield').mockImplementation(() => undefined);
    vi.spyOn(sfx, 'playGlideIn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    document.body.innerHTML = '';
  });

  it('formats 930 -> 9:30, 1215 -> 12:15, preserves 9:30, prevents double colons, and backspaces cleanly', () => {
    expect(formatAutoColon('930')).toBe('9:30');
    expect(formatAutoColon('1215')).toBe('12:15');
    expect(formatAutoColon('9:30')).toBe('9:30');
    expect(formatAutoColon('9::30')).toBe('9:30');
    expect(formatAutoColon('12:15')).toBe('12:15');
    expect(formatAutoColon('1005')).toBe('10:05');
    // Leading-zero hours are dropped so 0930 reads as 9:30 (not 0:93)
    expect(formatAutoColon('0930')).toBe('9:30');
    expect(formatAutoColon('0415')).toBe('4:15');

    // Step-by-step typing 9, 3, 0
    let v = '';
    v = stepTimeInput(v, '9');
    expect(v).toBe('9');
    v = stepTimeInput(v, '3');
    expect(v).toBe('93');
    v = stepTimeInput(v, '0');
    expect(v).toBe('9:30');
    // Manual ':' never doubles
    expect(stepTimeInput(v, ':')).toBe('9:30');
    // Backspace edits cleanly back through digits without getting stuck on ':'
    v = stepTimeInput(v, 'back');
    expect(v).toBe('9:3');
    v = stepTimeInput(v, 'back');
    expect(v).toBe('9');
    v = stepTimeInput(v, 'back');
    expect(v).toBe('');

    // Step-by-step typing 1, 2, 1, 5 and Backspace back to ''
    v = '';
    for (const k of ['1', '2', '1', '5']) v = stepTimeInput(v, k);
    expect(v).toBe('12:15');
    v = stepTimeInput(v, 'back');
    expect(v).toBe('12:1');
    v = stepTimeInput(v, 'back');
    expect(v).toBe('12');
    v = stepTimeInput(v, 'back');
    expect(v).toBe('1');
    v = stepTimeInput(v, 'back');
    expect(v).toBe('');

    // Pip Hint 3 ("4:") backspaces cleanly to "4" then ""
    expect(stepTimeInput('4:', 'back')).toBe('4');
  });

  it('Arena 2 live keypad auto-formats 930 to 9:30 and accepts it directly as correct without spoiling answers', () => {
    let state: UniverseState = createDefaultState();
    const host = document.createElement('div');
    document.body.appendChild(host);
    let gemsAwarded = 0;
    const ctx: ArenaHostContext = {
      cartridge: CARTRIDGE_2026_12_14,
      getState: () => state,
      updateState: (fn) => {
        state = fn(state);
      },
      awardGems: (n) => {
        gemsAwarded += n;
      },
      awardBlocks: () => undefined,
      completeArena: () => ({ eligible: false, newlyAwarded: false, missingStages: [] }),
      completeReadyCheck: () => undefined,
      updateMosaic: () => undefined,
      openArena: () => undefined,
      toggleSfx: () => undefined,
      toast: () => undefined,
      closeArena: () => undefined,
    };

    const arena = mountArena2ClockMarket(host, ctx);
    // Zero redundant on-screen ':' button on Arena 2 TouchKeypad
    expect(host.querySelector('.touch-keypad [data-key=":"]')).toBeNull();
    expect(host.querySelector('.touch-keypad .kp-colon')).toBeNull();
    expect(host.querySelectorAll('.touch-keypad .kp-btn')).toHaveLength(12);
    expect(host.querySelector('.touch-keypad .kp-submit-btn')?.textContent).toContain('Check Time');
    const headText = host.querySelector('.studio-head')?.textContent ?? '';
    expect(headText).toContain(TIME_ENTRY_PLACEHOLDER);
    // Zero live readClocks answers spoiled in helper text
    for (const rc of CARTRIDGE_2026_12_14.arena2.readClocks) {
      const ans = `${rc.hour}:${String(rc.minute).padStart(2, '0')}`;
      expect(headText).not.toContain(ans);
    }

    const typeKeys = (keys: string[]) => {
      for (const k of keys) {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }));
      }
    };

    // rc1 = 4:15: type 415 without ':'
    typeKeys(['4', '1', '5']);
    expect(host.querySelector('[data-role="display"]')?.textContent?.trim()).toBe('4:15');
    typeKeys(['Enter']);
    expect(gemsAwarded).toBe(12);

    // Advance beat to rc2 = 9:30
    vi.advanceTimersByTime(1800);

    // rc2 = 9:30: type 930 directly without ':'
    typeKeys(['9', '3', '0']);
    expect(host.querySelector('[data-role="display"]')?.textContent?.trim()).toBe('9:30');
    typeKeys(['Enter']);
    expect(gemsAwarded).toBe(24);
    expect(host.textContent).toContain("Yes! It's 9:30.");

    arena.destroy?.();
  });
});

// ---------------------------------------------------------------------------
// 4. Persisted Render Distance (4x / 8x / 16x) in Storage, SyncCode & Settings UI
// ---------------------------------------------------------------------------
describe('v3.0 Pillar 1 — Render Distance Persistence & Settings UI', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('persists renderDistance (4 / 8 / 16) in storage sanitization and sync code round-trip', () => {
    expect(createDefaultState().renderDistance).toBe(8);
    expect(sanitizeState({ renderDistance: 4 }).renderDistance).toBe(4);
    expect(sanitizeState({ renderDistance: 16 }).renderDistance).toBe(16);
    expect(sanitizeState({ renderDistance: 99 as unknown as RenderDistanceSetting }).renderDistance).toBe(8);

    for (const rd of [4, 8, 16] as RenderDistanceSetting[]) {
      const s = sanitizeState({ ...createDefaultState(), renderDistance: rd });
      const code = encodeSyncCode(s);
      const decoded = decodeSyncCode(code);
      expect(decoded.ok).toBe(true);
      if (decoded.ok) expect(decoded.state.renderDistance).toBe(rd);
    }
  });

  it('renders Near · 4×, Mid · 8×, Far · 16× buttons in Settings -> System and fires onChangeRenderDistance', () => {
    const state = createDefaultState();
    const host = document.createElement('div');
    document.body.appendChild(host);
    const changes: RenderDistanceSetting[] = [];
    const hub = mountParentHub(host, {
      cartridge: CARTRIDGE_2026_12_14,
      initialTab: 'system',
      getState: () => state,
      getResolvedTier: () => 'ultra-4k',
      getGpuInfo: () => ({ renderer: 'WebGL GPU', integrated: false, software: false }),
      onToggleSignOff: () => undefined,
      onChangeQualityTier: () => undefined,
      onChangeRenderDistance: (rd) => changes.push(rd),
      onToggleSfx: () => undefined,
      onClearCoachRadar: () => undefined,
      onResetDaily: () => undefined,
      onFullWeeklyReset: () => undefined,
      onApplyImportedState: () => undefined,
      onPrintMats: () => undefined,
      onClose: () => undefined,
    });

    const btns = [...host.querySelectorAll<HTMLButtonElement>('[data-render-distance]')];
    expect(btns.map((b) => b.dataset.renderDistance)).toEqual(['4', '8', '16']);
    expect(btns.map((b) => b.textContent?.trim())).toEqual(['Near · 4×', 'Mid · 8×', 'Far · 16×']);

    btns[0].click();
    btns[2].click();
    expect(changes).toEqual([4, 16]);
    hub.destroy?.();
  });
});
