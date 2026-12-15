import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { BLUEPRINTS, unfilledBlueprintSlots } from '../src/world/blueprints';

// Same harness as Pass 5A: the engine boots for real against a stub WebGLRenderer, so the scene
// graph, InstancedMesh counts, particle pool and batch accounting are genuine.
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
    public render(scene: import('three').Scene): void {
      let batches = 0;
      scene.traverse(o => {
        const drawable = o as import('three').Mesh;
        if (!drawable.material) return;
        for (const m of Array.isArray(drawable.material) ? drawable.material : [drawable.material]) {
          if (m.visible) batches += m.transparent && m.side === actual.DoubleSide && !m.forceSinglePass ? 2 : 1;
        }
      });
      sceneBatches = batches;
    }
    public dispose(): void {}
    public getContext(): { getExtension: () => null; getParameter: () => string } {
      return { getExtension: () => null, getParameter: () => 'Stub GL' };
    }
  }
  return { ...actual, WebGLRenderer: StubWebGLRenderer };
});

import { VoxelEngine } from '../src/world/voxelEngine';

let sceneBatches = 0;

describe('Pass 5B VoxelEngine: holograms + Dripping Pixels inside the 80-batch ceiling', () => {
  let host: HTMLDivElement;
  let engine: VoxelEngine;
  let clock = 1000;
  let rafQueue: ((now: number) => void)[] = [];
  const FORT6 = BLUEPRINTS.snow_fort.slots.filter((s) => s.y === 0).slice(0, 6);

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
      get: (_t, key) => (key === 'canvas' ? canvas : key === 'width' ? 10 : key === 'data' ? new Uint8ClampedArray(4) : proxy),
      set: () => true,
      apply: () => proxy,
    });
    return proxy;
  };
  const progressionState = (completedArenas: number[]) => ({
    completedArenas,
    unlockedPets: ['pip', 'mochi', 'luna', 'waddles', 'clover', 'sparkle'],
    unlockedDecor: ['lanterns', 'aurora_arch', 'wishing_fountain', 'snowman_trio'],
    readyCheckDone: true,
    mosaicPixels: '',
    placedBlocks: FORT6,
  });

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
      { onSelectLandmark: () => undefined, onTapPet: () => undefined },
      { qualityTier: 'ultra-4k', skyMode: 'aurora', ...progressionState([]) },
    );
    engine.setBuildBlueprint(BLUEPRINTS.snow_fort.slots);
    step(4);
  }, 120_000);

  afterAll(() => {
    engine.dispose();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('boots the full Ultra 4K scene (blueprint loaded) at <= 80 combined draw batches', () => {
    const t = engine.getTelemetry();
    expect(t.tier).toBe('ultra-4k');
    expect(t.batchCount).toBeLessThanOrEqual(80);
    expect(t.batchCount).toBeGreaterThan(40);
  });

  it('draws the Snow-Fort holograms as extra instances of the existing block batch (0 new batches)', () => {
    const before = engine.getTelemetry().batchCount;
    expect(engine.getQaSceneSnapshot().buildHolograms).toBe(0); // calm Hub: no holograms
    engine.setBuildMode(true);
    step(30);
    const snap = engine.getQaSceneSnapshot();
    expect(snap.buildHolograms).toBe(unfilledBlueprintSlots('snow_fort', FORT6).length);
    expect(snap.buildHolograms).toBe(12);
    expect(engine.getTelemetry().batchCount).toBe(before);
    expect(engine.getTelemetry().batchCount).toBeLessThanOrEqual(80);

    // Snap + completion celebrations reuse the particle pool: still no new batches
    engine.celebrateBuildSnap(BLUEPRINTS.snow_fort.slots[6], false);
    engine.celebrateBuildSnap(BLUEPRINTS.snow_fort.slots[17], true);
    step(10);
    expect(engine.getTelemetry().batchCount).toBe(before);

    engine.setBuildBlueprint([]); // Free Build
    step(2);
    expect(engine.getQaSceneSnapshot().buildHolograms).toBe(0);
    engine.setBuildBlueprint(BLUEPRINTS.snow_fort.slots);
    engine.setBuildMode(false);
    step(30);
    expect(engine.getQaSceneSnapshot().buildHolograms).toBe(0);
  });

  it('0/5: ghost spans drip icy pixels and the locked Vault sheds a soft shower — 0 new batches', () => {
    const before = engine.getTelemetry().batchCount;
    engine.syncProgression([], 1);
    step(240);
    const drip = engine.getQaSceneSnapshot().dripPixels;
    expect(drip.ghostDrips).toBeGreaterThan(0);
    expect(drip.spanSparkles).toBe(0);
    expect(drip.vaultShower).toBeGreaterThan(0);
    expect(engine.getTelemetry().batchCount).toBe(before);
  });

  it('5/5: built spans sparkle gold upward + cascade, ghost drips stop, and the open Vault showers brighter', () => {
    const locked = engine.getQaSceneSnapshot().dripPixels.vaultShower;
    const before = engine.getTelemetry().batchCount;
    engine.syncProgress(progressionState([1, 2, 3, 4, 5]));
    engine.syncProgression([1, 2, 3, 4, 5], null);
    step(520);
    const drip = engine.getQaSceneSnapshot().dripPixels;
    expect(drip.spanSparkles).toBeGreaterThan(0);
    expect(drip.ghostDrips).toBe(0);
    expect(drip.vaultShower).toBeGreaterThan(locked);
    expect(engine.getTelemetry().batchCount).toBe(before);
    expect(engine.getTelemetry().batchCount).toBeLessThanOrEqual(80);
  });

  it('lands the station before pausing, then returns to the overview', () => {
    const landed = vi.fn(() => engine.setOverlayPaused(true));
    engine.focusLandmark(2, landed);
    step(33);
    expect(engine.getTelemetry().gear).toBe('swoop-to-station');
    expect(engine.isRenderPaused()).toBe(false);
    expect(landed).not.toHaveBeenCalled();
    step(3);
    expect(landed).toHaveBeenCalledOnce();
    expect(engine.isRenderPaused()).toBe(true);
    expect(engine.isRenderLoopScheduled()).toBe(false);
    engine.setOverlayPaused(false);
    engine.resetCameraView();
    step(50);
    expect(engine.getTelemetry().gear).toBe('gods-eye');
    expect(engine.getQaSceneSnapshot().camera.z).toBeGreaterThan(50);
  });

  it('dives behind Violet, moves with keys, brings Pip and switches perspective', () => {
    const key = (key: string, type = 'keydown') => window.dispatchEvent(new KeyboardEvent(type,{key}));
    key('m');
    step(44);
    expect(engine.getTelemetry().gear).toBe('swoop-to-violet');
    step(5);
    expect(engine.getTelemetry().gear).toBe('explore-3p');
    const start = engine.getTelemetry().violet!;
    key('w');
    step(42);
    key('w','keyup');
    step(30);
    const v = engine.getTelemetry().violet!;
    expect(v.z).toBeLessThan(start.z-2);
    const pet = engine.getQaSceneSnapshot().pets.find(p => p.id === 'pip')!;
    expect(Math.hypot(pet.worldX-v.x,pet.worldZ-v.z)).toBeLessThan(2);
    expect(pet.worldZ).toBeGreaterThan(v.z);
    key('v');
    step(2);
    expect(engine.getTelemetry().gear).toBe('explore-1p');
    key('m');
    step(50);
    expect(engine.getTelemetry().gear).toBe('gods-eye');
  });

  it('sustains ignition for 1.6s before handing off', () => {
    const done = vi.fn();
    engine.igniteBeacon(done);
    step(98);
    expect(done).not.toHaveBeenCalled();
    step(3);
    expect(done).toHaveBeenCalledOnce();
  });

  it('keeps both tiers under budget with all pets, Crown blocks, Violet, grid and a finished home', () => {
    for (const tier of ['ultra-4k','tablet-cozy'] as const) {
      engine.setQualityTier(tier);
      engine.syncProgress({
        ...progressionState([1,2,3,4,5]), activePetId:'pip', crownEquipped:true, vaultClaimed:true, petHome:true,
        placedBlocks: [...BLUEPRINTS.snow_fort.slots, {x:0,y:0,z:0,type:'rainbow_prism'},
          {x:1,y:0,z:0,type:'star_bounce'}, {x:2,y:0,z:0,type:'chime_note'}],
      });
      engine.setBuildMode(true);
      step(240);
      const t = engine.getTelemetry();
      expect(t.tier).toBe(tier);
      expect(t.batchCount).toBe(sceneBatches);
      expect(t.violet?.crowned).toBe(true);
      expect(t.batchCount).toBeLessThanOrEqual(80);
      expect(t.batchCount).toBeGreaterThan(40);
      expect(t.pointLightCount).toBeLessThanOrEqual(10);
      const pet = engine.getQaSceneSnapshot().pets.find(p => p.id === 'pip')!;
      expect(pet.worldZ).toBeCloseTo(23.1,1);
      expect(engine.getQaSceneSnapshot().emotes.hearts).toBeGreaterThan(0);
      engine.setBuildMode(false);
      step(60);
      expect(engine.getTelemetry().batchCount).toBe(t.batchCount);
    }
  });
});
