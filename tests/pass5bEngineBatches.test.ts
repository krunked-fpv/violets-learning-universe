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
    public render(): void {}
    public dispose(): void {}
    public getContext(): { getExtension: () => null; getParameter: () => string } {
      return { getExtension: () => null, getParameter: () => 'Stub GL' };
    }
  }
  return { ...actual, WebGLRenderer: StubWebGLRenderer };
});

import { VoxelEngine } from '../src/world/voxelEngine';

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
});
