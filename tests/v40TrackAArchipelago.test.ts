import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  STATION_YARD_TOYS,
  TERRACE_CENTER,
  buildStationYardToys,
  cellCenter,
} from '../src/world/buildTerrace';
import { ARCHIPELAGO_ANCHORS, buildFrostcrystalIsland } from '../src/world/frostcrystalIsland';
import { WORLD_CHUNK_SIZE } from '../src/world/voxelBuilder';
import { Walker } from '../src/world/violetWalk';

let sceneBatches = 0;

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
      scene.traverse((o) => {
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

import * as THREE from 'three';
import { VoxelEngine } from '../src/world/voxelEngine';

describe('Track A — ~10x Multi-Island Archipelago Scale, Solid Bridges & Clean Silhouettes', () => {
  it('spans >= 130u x 130u navigable ground with >= 32u pairwise station island separation and 5 solid walkable bridges', () => {
    const island = buildFrostcrystalIsland('', { lod: 'ultra' });
    const bounds0 = island.walkMap.getNavigableBounds(false);
    const boundsAll = island.walkMap.getNavigableBounds(true);

    expect(bounds0.spanX).toBeGreaterThanOrEqual(130);
    expect(bounds0.spanZ).toBeGreaterThanOrEqual(130);
    expect(boundsAll.spanX).toBeGreaterThanOrEqual(130);
    expect(boundsAll.spanZ).toBeGreaterThanOrEqual(145);

    const stationIslands = island.anchors.islands.filter((isl) => isl.arenaIndex !== null && isl.arenaIndex >= 1);
    expect(stationIslands).toHaveLength(5);
    let minPairwise = Infinity;
    for (let i = 0; i < stationIslands.length; i++) {
      for (let j = i + 1; j < stationIslands.length; j++) {
        const d = Math.hypot(
          stationIslands[i].center.x - stationIslands[j].center.x,
          stationIslands[i].center.z - stationIslands[j].center.z,
        );
        if (d < minPairwise) minPairwise = d;
      }
    }
    expect(minPairwise).toBeGreaterThanOrEqual(32);

    // Every destination island is reachable on foot from Central Sanctuary spawn across solid bridges
    expect(island.anchors.bridges).toHaveLength(5);
    for (const br of island.anchors.bridges) {
      const target = new THREE.Vector3(br.end.x, island.walkMap.height(br.end.x, br.end.z), br.end.z);
      expect(target.y, `bridge ${br.id} landing walkable`).toBeGreaterThan(-100);
      const route = island.walkMap.route(island.anchors.spawn, target);
      expect(route.length, `walkable route over ${br.id}`).toBeGreaterThan(0);
    }

    console.info(
      `[Track A Scale] Navigable span=${boundsAll.spanX.toFixed(1)}u x ${boundsAll.spanZ.toFixed(1)}u ` +
        `(0/5 connected=${bounds0.spanX.toFixed(1)}u x ${bounds0.spanZ.toFixed(1)}u) | minPairwiseStation=${minPairwise.toFixed(1)}u`,
    );
    island.dispose();
  });

  it('eliminates the giant stray translucent dome behind the Clocktower (all dormant station veils are compact gem-sheaths)', () => {
    const island = buildFrostcrystalIsland('', { lod: 'ultra' });
    const P = island.progression;
    const pos = P.fxMesh.geometry.getAttribute('position') as THREE.BufferAttribute;
    const aPart = P.fxMesh.geometry.getAttribute('aPart') as THREE.BufferAttribute;

    for (let idx = 0; idx < P.parts.veil.length; idx++) {
      const veilPart = P.parts.veil[idx];
      let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, minZ = Infinity, maxZ = -Infinity;
      let count = 0;
      for (let v = 0; v < pos.count; v++) {
        if (Math.round(aPart.getX(v)) !== veilPart) continue;
        count++;
        minX = Math.min(minX, pos.getX(v));
        maxX = Math.max(maxX, pos.getX(v));
        minY = Math.min(minY, pos.getY(v));
        maxY = Math.max(maxY, pos.getY(v));
        minZ = Math.min(minZ, pos.getZ(v));
        maxZ = Math.max(maxZ, pos.getZ(v));
      }
      expect(count).toBeGreaterThan(0);
      // Every station veil must be a sleek gem-sheath (<= 2.2u wide, <= 2.2u tall), NEVER a 17u Clocktower dome!
      expect(maxX - minX, `station ${idx + 1} veil width`).toBeLessThanOrEqual(2.2);
      expect(maxY - minY, `station ${idx + 1} veil height`).toBeLessThanOrEqual(2.2);
      expect(maxZ - minZ, `station ${idx + 1} veil depth`).toBeLessThanOrEqual(2.2);
    }
    island.dispose();
  });
});

describe('Track A — Grounded Boot, 16u Chunk Streaming, Pip\'s Yard Auto-Toys & <= 80 Batch Ceiling', () => {
  let host: HTMLDivElement;
  let engine: VoxelEngine;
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
    vi.stubGlobal('performance', { now: () => clockMs });
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
      rafQueue.push(cb);
      return rafQueue.length;
    });
    vi.stubGlobal('cancelAnimationFrame', () => {});
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);

    host = document.createElement('div');
    Object.defineProperty(host, 'clientWidth', { configurable: true, value: 1280 });
    Object.defineProperty(host, 'clientHeight', { configurable: true, value: 720 });
    document.body.appendChild(host);

    engine = new VoxelEngine(
      host,
      {
        onSelectLandmark: () => {},
        onTapPet: () => {},
      },
      {
        qualityTier: 'ultra-4k',
        renderDistance: 4,
        skyMode: 'day',
        completedArenas: [],
        unlockedPets: ['pip'],
        unlockedDecor: [],
        readyCheckDone: false,
        mosaicPixels: '0'.repeat(256),
        placedBlocks: [],
      },
    );
    step(4);
  }, 120_000);

  afterAll(() => {
    engine.dispose();
    host.remove();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('boots directly into grounded explore-3p right beside Pip and toggles Sky-Map cleanly via M', () => {
    const tel = engine.getTelemetry();
    const snap = engine.getQaSceneSnapshot();
    expect(tel.gear).toBe('explore-3p');
    expect(tel.violet).not.toBeNull();
    expect(Math.hypot(tel.violet!.x - ARCHIPELAGO_ANCHORS.spawn.x, tel.violet!.z - ARCHIPELAGO_ANCHORS.spawn.z)).toBeLessThan(0.5);

    const pip = snap.pets.find((p) => p.id === 'pip')!;
    expect(pip.visible).toBe(true);
    expect(Math.hypot(pip.worldX - tel.violet!.x, pip.worldZ - tel.violet!.z)).toBeLessThan(2.0);
    // Station Pins stay hidden while exploring on foot; Sky-Map (M) shows all 5 spread out cleanly
    expect(snap.progression.pinsHidden).toBe(true);

    // Press M -> Sky-Map bird's-eye overview
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'm' }));
    step(65);
    const skyMap = engine.getTelemetry();
    const skySnap = engine.getQaSceneSnapshot();
    expect(skyMap.gear).toBe('gods-eye');
    expect(skyMap.visibleChunks).toBe(skyMap.totalChunks);
    expect(skySnap.progression.pinsHidden).toBe(false);
    expect(skySnap.progression.pins.every((p) => p.visible)).toBe(true);

    // Press M again -> smoothly returns to grounded explore-3p
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'm' }));
    step(65);
    expect(engine.getTelemetry().gear).toBe('explore-3p');
  });

  it('streams real 16u x 16u chunks around Violet: Near 4x <= 35%, Mid 8x > Near 4x, Far 16x > Mid 8x', () => {
    expect(WORLD_CHUNK_SIZE).toBe(16);
    expect(engine.getTelemetry().gear).toBe('explore-3p');

    engine.setRenderDistance(4);
    step(4);
    const t4 = engine.getTelemetry();

    engine.setRenderDistance(8);
    step(4);
    const t8 = engine.getTelemetry();

    engine.setRenderDistance(16);
    step(4);
    const t16 = engine.getTelemetry();

    const nearRatio = t4.visibleChunks / t4.totalChunks;
    console.info(
      `[Track A Chunks 16u] total=${t16.totalChunks} | Near 4x=${t4.visibleChunks} (${(nearRatio * 100).toFixed(1)}%) | ` +
        `Mid 8x=${t8.visibleChunks} | Far 16x=${t16.visibleChunks}`,
    );

    expect(t4.totalChunks).toBeGreaterThanOrEqual(50);
    expect(nearRatio).toBeLessThanOrEqual(0.35);
    expect(t8.visibleChunks).toBeGreaterThan(t4.visibleChunks);
    expect(t16.visibleChunks).toBeGreaterThan(t8.visibleChunks);
    expect(t16.visibleChunks).toBe(t16.totalChunks);
  });

  it('automatically materializes interactive Station 1-5 toys in Pip\'s Yard and holds <= 80 combined draw batches at crowned 5/5 Ultra 4K', () => {
    expect(buildStationYardToys([])).toHaveLength(0);
    expect(buildStationYardToys([1, 2, 3, 4, 5]).length).toBeGreaterThanOrEqual(20);

    // Complete all 5 stations -> all 5 toys automatically materialize in Pip's Yard with zero menu fussing
    engine.syncProgress({
      completedArenas: [1, 2, 3, 4, 5],
      unlockedPets: ['pip', 'mochi', 'luna', 'waddles', 'clover', 'sparkle'],
      unlockedDecor: ['lanterns', 'aurora_arch', 'wishing_fountain', 'snowman_trio'],
      readyCheckDone: true,
      mosaicPixels: '0'.repeat(256),
      placedBlocks: [],
      vaultClaimed: true,
      crownEquipped: true,
      skyCrates: [1, 2, 3, 4, 5],
      wardrobe: ['cape', 'hat', 'wings'],
    });
    step(20);

    const snap = engine.getQaSceneSnapshot();
    expect(snap.yardToys).toEqual(STATION_YARD_TOYS.map((t) => t.id));

    // Verify Star-Bounce Trampoline toy (Station 3) actually launches Violet into Crystal-Wing Glide!
    const bounceBlock = STATION_YARD_TOYS.find((t) => t.arenaIndex === 3)!.blocks[0];
    const bouncePos = cellCenter(bounceBlock.x, bounceBlock.y, bounceBlock.z);
    const priv = engine as unknown as { walker: Walker; island: { walkMap: Walker['map'] } };
    const startApproach = cellCenter(bounceBlock.x - 1, bounceBlock.y, bounceBlock.z);
    priv.walker.relocate(new THREE.Vector3(startApproach.x, TERRACE_CENTER.y, startApproach.z));
    let launched = false;
    for (let i = 0; i < 30; i++) {
      const hit = priv.walker.step(0.016, 1, 0, false);
      if (hit?.type === 'star_bounce' && priv.walker.gliding && priv.walker.velocity > 8) {
        launched = true;
        break;
      }
    }
    expect(launched).toBe(true);
    expect(Math.hypot(bouncePos.x - TERRACE_CENTER.x, bouncePos.z - TERRACE_CENTER.z)).toBeLessThan(6.5);

    // Verify Cozy Pet Bed toy (Station 2) invites Pip to curl up and snooze when Violet visits Pip's Yard
    const bedBlock = STATION_YARD_TOYS.find((t) => t.arenaIndex === 2)!.blocks[0];
    const bedPos = cellCenter(bedBlock.x, bedBlock.y, bedBlock.z);
    priv.walker.relocate(new THREE.Vector3(bedPos.x + 1.5, TERRACE_CENTER.y, bedPos.z + 1.5));
    step(260);
    expect(engine.getQaSceneSnapshot().meadow?.sleeping).toBe(true);

    // HARD <= 80 COMBINED DRAW-BATCH CEILING in both 3P and 1P viewmodel at crowned 5/5 Ultra 4K
    engine.setRenderDistance(16);
    step(6);
    const t3p = engine.getTelemetry();
    expect(t3p.tier).toBe('ultra-4k');
    expect(t3p.batchCount).toBe(sceneBatches);
    expect(t3p.batchCount).toBeLessThanOrEqual(80);

    engine.togglePerspective();
    step(10);
    const t1p = engine.getTelemetry();
    expect(t1p.gear).toBe('explore-1p');
    expect(t1p.batchCount).toBe(sceneBatches);
    expect(t1p.batchCount).toBeLessThanOrEqual(80);

    console.info(
      `[Track A Batches] Crowned 5/5 Ultra 4K + Sky-Crates + Wardrobe + Pip's Yard toys + 1P = ${t1p.batchCount} batches (ceiling <= 80)`,
    );
  });
});
