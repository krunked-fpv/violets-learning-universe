import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  BuildTerrace3D,
  STATION_YARD_TOYS,
  TERRACE_CENTER,
  buildStationYardToys,
  cellCenter,
  mergeYardBlocks,
  placeBuildBlock,
  reclaimToyOccupiedBlocks,
} from '../src/world/buildTerrace';
import { createDefaultState, type PlacedBlock } from '../src/state/storage';
import { ARCHIPELAGO_ANCHORS, GLIDE_LEDGES, buildFrostcrystalIsland } from '../src/world/frostcrystalIsland';
import { WORLD_CHUNK_SIZE } from '../src/world/voxelBuilder';
import { WalkMap, Walker } from '../src/world/violetWalk';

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
  it('spans >= 210u x 210u navigable ground with >= 32u pairwise station island separation and 5 solid walkable bridges', () => {
    const island = buildFrostcrystalIsland('', { lod: 'ultra' });
    const bounds0 = island.walkMap.getNavigableBounds(false);
    const boundsAll = island.walkMap.getNavigableBounds(true);

    // v5.0 Bridge-Gate Progression: a fresh 0/5 world is the Central Sanctuary + Pip's Yard only...
    expect(bounds0.spanX).toBeGreaterThanOrEqual(56);
    expect(bounds0.spanX).toBeLessThanOrEqual(70);
    expect(bounds0.spanZ).toBeGreaterThanOrEqual(56);
    expect(bounds0.spanZ).toBeLessThanOrEqual(70);
    // ...and the whole 60° hex-star (was 130u x 145u in Track A) opens up as the five bridges are earned
    expect(boundsAll.spanX).toBeGreaterThanOrEqual(210);
    expect(boundsAll.spanZ).toBeGreaterThanOrEqual(210);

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

    // Every destination island is reachable on foot from Central Sanctuary spawn across its solid
    // bridge — once that bridge's homework station is done (sealed bridges are covered in v50MegaWorld)
    expect(island.anchors.bridges).toHaveLength(5);
    island.anchors.bridges.forEach((br, i) => {
      const landing = new THREE.Vector3(br.end.x, island.walkMap.baseHeight(br.end.x, br.end.z), br.end.z);
      expect(landing.y, `bridge ${br.id} landing is real ground`).toBeGreaterThan(-100);
      expect(island.walkMap.route(island.anchors.spawn, landing).length, `${br.id} sealed at 0/5`).toBe(0);
      island.walkMap.solid[i] = true;
      const target = landing.clone().setY(island.walkMap.height(br.end.x, br.end.z));
      expect(target.y, `bridge ${br.id} landing walkable`).toBeGreaterThan(-100);
      const route = island.walkMap.route(island.anchors.spawn, target);
      expect(route.length, `walkable route over ${br.id}`).toBeGreaterThan(0);
    });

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

  it('launches cleanly from both Crystal-Wing glide ledges along descending bridge routes on Ultra and Cozy', () => {
    for (const lod of ['ultra', 'cozy'] as const) {
      const island = buildFrostcrystalIsland('', { lod });
      // Both ledges stand on earned homework bridges (Stations 2 + 1): open the gates first
      island.walkMap.solid.fill(true);
      for (const ledge of GLIDE_LEDGES) {
        const start = new THREE.Vector3(ledge.x, island.walkMap.height(ledge.x, ledge.z), ledge.z);
        expect(start.y, `${lod} ${ledge.id} ledge walkable`).toBeCloseTo(ledge.y, 2);
        expect(island.walkMap.route(island.anchors.spawn, start).length, `${lod} route to ${ledge.id}`).toBeGreaterThan(0);

        const walker = new Walker(island.walkMap, start);
        walker.jump();
        let sawGlide = false;
        let landedFromGlide = false;
        let stalledInAir = false;
        for (let i = 0; i < 600; i++) {
          walker.step(1 / 60, ledge.dx, ledge.dz, true);
          if (walker.lift > 0.05 && !walker.moving) stalledInAir = true;
          if (walker.gliding) sawGlide = true;
          if (walker.justLanded) {
            landedFromGlide = walker.landedFromGlide;
            break;
          }
        }
        const horizontalTravel = Math.hypot(walker.position.x - start.x, walker.position.z - start.z);
        const minTravel = ledge.y >= 6 ? 28 : 16;
        const minDrop = ledge.y >= 6 ? 4.0 : 1.0;
        expect(stalledInAir, `${lod} ${ledge.id} never hits midair void clamp`).toBe(false);
        expect(sawGlide, `${lod} ${ledge.id} unfolded wings`).toBe(true);
        expect(landedFromGlide, `${lod} ${ledge.id} landed gently from glide`).toBe(true);
        expect(horizontalTravel, `${lod} ${ledge.id} glide distance`).toBeGreaterThanOrEqual(minTravel);
        expect(walker.position.y, `${lod} ${ledge.id} descended`).toBeLessThanOrEqual(ledge.y - minDrop);
      }
      island.dispose();
    }
  });

  it('gives Station 5 clubhouse full headroom through both west doorway cells and prevents user blocks from suppressing auto toys', () => {
    // 1) Station 5 clubhouse west doorway (13, 12..13) and interior (14, 12..13) must clear Violet's 1.91u body
    const map = new WalkMap(() => TERRACE_CENTER.y);
    const clubhouseBlocks = buildStationYardToys([5]);
    map.setBlocks(clubhouseBlocks);

    for (const [gx, gz] of [[13, 12], [13, 13], [14, 12], [14, 13]] as const) {
      const p = cellCenter(gx, 0, gz);
      expect(map.cross(p.x, p.z, TERRACE_CENTER.y), `clubhouse cell (${gx},${gz}) walkable`).toBeCloseTo(TERRACE_CENTER.y, 4);
    }

    const yardCenter = new THREE.Vector3(TERRACE_CENTER.x, TERRACE_CENTER.y, TERRACE_CENTER.z);
    for (const [gx, gz] of [[14, 12], [14, 13]] as const) {
      const goal = cellCenter(gx, 0, gz).setY(TERRACE_CENTER.y);
      const walker = new Walker(map, yardCenter);
      expect(walker.walkTo(goal), `walkTo clubhouse interior (${gx},${gz})`).toBe(true);
      for (let i = 0; i < 400; i++) walker.step(1 / 60, 0, 0, false);
      expect(walker.position.distanceTo(goal)).toBeLessThan(0.05);
    }

    // Forward movement from outside west doorway (12, 12) walks smoothly inside to (14, 12)
    const outsideDoor = cellCenter(12, 0, 12).setY(TERRACE_CENTER.y);
    const walkerFwd = new Walker(map, outsideDoor);
    for (let i = 0; i < 90; i++) walkerFwd.step(1 / 60, 1, 0, false);
    expect(walkerFwd.position.x).toBeGreaterThan(cellCenter(13, 0, 12).x + 0.15);

    // 2) Placing a snow_pine block at (13, 0, -1) before earning Station 3 must NEVER suppress the trampoline
    const snowPine: PlacedBlock = { x: 13, y: 0, z: -1, type: 'snow_pine', grid: 'meadow' };
    const initial = createDefaultState();
    const placed = placeBuildBlock(initial, snowPine, []);
    expect(placed.ok).toBe(true);

    const merged = mergeYardBlocks(placed.state.placedBlocks, [3]);
    const atTrampoline = merged.filter((b) => b.x === 13 && b.y === 0 && b.z === -1);
    expect(atTrampoline).toHaveLength(1);
    expect(atTrampoline[0].type).toBe('star_bounce');

    // Reclaiming displaced blocks refunds inventory cleanly when the station star is awarded
    const reclaimed = reclaimToyOccupiedBlocks({ ...placed.state, completedArenas: [3] });
    expect(reclaimed.placedBlocks).toHaveLength(0);
    expect(reclaimed.blockInventory).toBe(initial.blockInventory);

    // Once Station 3 is earned, user placement onto the trampoline cell is rejected
    expect(placeBuildBlock({ ...initial, completedArenas: [3] }, snowPine, []).ok).toBe(false);

    // BuildTerrace3D also renders the trampoline (star_bounce orange) over an overlapping saved user block
    const terrace = new BuildTerrace3D(true);
    terrace.syncBlocks([snowPine]);
    terrace.syncAutoToys(buildStationYardToys([3]));
    const blocksMesh = terrace.group.children.find((o) => o.name === 'build-terrace-blocks') as THREE.InstancedMesh;
    expect(blocksMesh.count).toBe(1);
    const col = new THREE.Color();
    blocksMesh.getColorAt(0, col);
    expect(col.getHex()).toBe(0xff9d27);
    terrace.dispose();
  });
});

describe('Track A — Grounded Boot, 16u Chunk Streaming, Pip\'s Yard Auto-Toys & <= 80 Batch Ceiling', () => {
  let host: HTMLDivElement;
  let engine: VoxelEngine;
  let selectedLandmarks: number[] = [];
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
        onSelectLandmark: (arenaIndex) => {
          selectedLandmarks.push(arenaIndex);
        },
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

  it('recovers from Build -> Settings -> close Settings, fits portrait Sky-Map from 88° 1P, skips culled explore picks, and launches overridden trampoline', () => {
    const setHostSize = (w: number, h: number): void => {
      Object.defineProperty(host, 'clientWidth', { configurable: true, value: w });
      Object.defineProperty(host, 'clientHeight', { configurable: true, value: h });
      window.dispatchEvent(new Event('resize'));
      step(4);
    };
    const priv = engine as unknown as {
      renderer: { domElement: HTMLCanvasElement };
      camera: THREE.PerspectiveCamera;
      island: { landmarks: Array<{ arenaIndex: number; hitCollider: THREE.Object3D; spireEmissiveMeshRef: THREE.Object3D }> };
      walker: Walker;
    };

    // Reset to fresh grounded explore-3p at spawn (1280x720)
    if (engine.getTelemetry().gear === 'explore-1p') {
      engine.togglePerspective();
      step(10);
    }
    priv.walker.relocate(ARCHIPELAGO_ANCHORS.spawn.clone());
    step(10);
    expect(engine.getTelemetry().gear).toBe('explore-3p');

    // Regression 1: Fresh boot -> Build -> Settings -> close Settings must return to explore-3p (never stuck at swoop-to-violet)
    engine.setBuildMode(true);
    step(12);
    expect(engine.getTelemetry().gear).toBe('build');
    engine.setBuildMode(false);
    engine.setOverlayPaused(true);
    expect(engine.getTelemetry().gear).toBe('explore-3p');
    engine.setOverlayPaused(false);
    step(12);
    expect(engine.getTelemetry().gear).toBe('explore-3p');

    // Regression 3: Explore picking must NOT open distant culled Forge through empty fog at Near 4x or Mid 8x
    const canvas = priv.renderer.domElement;
    vi.spyOn(canvas, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 1280, 720));
    const tap = (clientX: number, clientY: number): void => {
      canvas.dispatchEvent(new MouseEvent('pointerdown', { clientX, clientY, button: 0 }));
      canvas.dispatchEvent(new MouseEvent('pointerup', { clientX, clientY, button: 0 }));
    };
    const forgeLm = priv.island.landmarks.find((l) => l.arenaIndex === 1)!;
    for (const rd of [4, 8] as const) {
      engine.setRenderDistance(rd);
      step(6);
      expect(forgeLm.spireEmissiveMeshRef.parent?.visible).toBe(false);
      selectedLandmarks = [];
      // Tap both the reported pixel (682, 197) and the exact projected center of Forge's collider
      const projected = forgeLm.hitCollider.position.clone().project(priv.camera);
      const px = ((projected.x + 1) / 2) * 1280;
      const py = ((1 - projected.y) / 2) * 720;
      tap(682, 197);
      tap(px, py);
      expect(selectedLandmarks, `no culled Forge pick at renderDistance=${rd}`).toEqual([]);
    }

    // Regression 2: At 600x1024, enter 1P (V, 88° FOV), then press M -> Sky-Map fits for settled 55° FOV with all 5 pins visible
    setHostSize(600, 1024);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'v' }));
    step(80);
    expect(engine.getTelemetry().gear).toBe('explore-1p');
    expect(engine.getTelemetry().cameraFov).toBeCloseTo(88, 0);

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'm' }));
    step(100);
    const portraitSky = engine.getTelemetry();
    const portraitPins = engine.getQaSceneSnapshot().progression.pins;
    expect(portraitSky.gear).toBe('gods-eye');
    expect(portraitSky.cameraFov).toBe(55);
    expect(portraitPins).toHaveLength(5);
    expect(portraitPins.every((p) => p.visible)).toBe(true);

    // Return to 1280x720 explore-3p
    setHostSize(1280, 720);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'm' }));
    step(70);
    expect(engine.getTelemetry().gear).toBe('explore-3p');

    // Regression 4 (live engine): Saved user snow_pine at (13, 0, -1) does NOT suppress Station 3 trampoline launch
    engine.syncProgress({
      completedArenas: [3],
      unlockedPets: ['pip'],
      unlockedDecor: [],
      readyCheckDone: true,
      mosaicPixels: '0'.repeat(256),
      placedBlocks: [{ x: 13, y: 0, z: -1, type: 'snow_pine', grid: 'meadow' }],
      vaultClaimed: false,
      crownEquipped: false,
      skyCrates: [],
      wardrobe: [],
    });
    step(6);
    const approach = cellCenter(12, 0, -1).setY(TERRACE_CENTER.y);
    priv.walker.relocate(approach);
    let launched = false;
    for (let i = 0; i < 30; i++) {
      const hit = priv.walker.step(0.016, 1, 0, false);
      if (hit?.type === 'star_bounce' && priv.walker.gliding && priv.walker.velocity > 8) {
        launched = true;
        break;
      }
    }
    expect(launched).toBe(true);
  });
});
