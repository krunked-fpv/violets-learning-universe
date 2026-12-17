import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { playgroundPitch } from '../src/audio/sfx';
import { STATION_YARD_TOYS, TERRACE_CENTER } from '../src/world/buildTerrace';
import {
  ARCHIPELAGO_ANCHORS,
  BIOME_ANCHORS,
  BIOME_RADIUS,
  SHORE_GATE_BAND,
  BRIDGE_GATE_NAMES,
  GLIDE_LEDGES,
  HEX_RING_RADIUS,
  RING_LINKS,
  SANCTUARY_RADIUS,
  buildFrostcrystalIsland,
  type BiomeAnchorSpec,
  type FrostcrystalIslandSpec,
} from '../src/world/frostcrystalIsland';
import { GATE_ALL, Walker, WalkMap, gateBit, type PlayZone } from '../src/world/violetWalk';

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
import {
  EXPLORE_3P_DEFAULT_DISTANCE,
  EXPLORE_3P_MAX_DISTANCE,
  EXPLORE_3P_MIN_DISTANCE,
  FIRST_PERSON_FOV,
  VoxelEngine,
  exploreWheelZoom,
} from '../src/world/voxelEngine';

vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);

/**
 * Track A (v4.x) baseline, measured on the parent commit with every bridge solid: walkable 0.5u
 * cells of the old lopsided 5-spoke archipelago (141u x 155.5u navigable span).
 */
const TRACK_A_WALKABLE_CELLS = { ultra: 15_936, cozy: 17_543 } as const;
/** v4.x Cozy Walk chase boom: boot distance and furthest wheel zoom-out. */
const V4_EXPLORE_DEFAULT = 5.8;
const V4_EXPLORE_MAX = 11;
const VOID_Y = -100;
const MOSAIC = '0'.repeat(256);

type Island = FrostcrystalIslandSpec;

/** Walk cells (0.5u) inside a biome's footprint: `open` = enterable right now, otherwise real ground. */
function biomeCells(island: Island, b: BiomeAnchorSpec, open: boolean, pad = 3): number {
  const reach = b.radius + pad;
  let n = 0;
  for (let x = Math.floor(b.x - reach) + 0.25; x <= b.x + reach; x += 0.5) {
    for (let z = Math.floor(b.z - reach) + 0.25; z <= b.z + reach; z += 0.5) {
      if (Math.hypot(x - b.x, z - b.z) > reach) continue;
      const h = open ? island.walkMap.height(x, z) : island.walkMap.baseHeight(x, z);
      if (h > VOID_Y) n++;
    }
  }
  return n;
}

const zoneById = (island: Island, id: string): PlayZone => {
  const zone = island.playground.zones.find((z) => z.id === id);
  if (!zone) throw new Error(`missing play zone ${id}`);
  return zone;
};

/** A point Violet can actually stand on inside a floor toy's trigger disc. */
function standable(island: Island, zone: PlayZone): THREE.Vector3 {
  for (let r = 0; r <= zone.r - 0.3; r += 0.25) {
    for (let a = 0; a < 16; a++) {
      const x = zone.x + Math.cos((a / 16) * Math.PI * 2) * r;
      const z = zone.z + Math.sin((a / 16) * Math.PI * 2) * r;
      const h = island.walkMap.height(x, z);
      if (h > VOID_Y && Math.abs(h - zone.y) <= 0.9) return new THREE.Vector3(x, h, z);
    }
  }
  throw new Error(`no standable cell inside ${zone.id}`);
}

/** Open ground beside a point (a pedestal, a bridge mouth) within a ring of radii. */
function standNear(island: Island, at: { x: number; z: number }, r0: number, r1: number): THREE.Vector3 {
  for (let r = r0; r <= r1; r += 0.2) {
    for (let a = 0; a < 24; a++) {
      const x = at.x + Math.cos((a / 24) * Math.PI * 2) * r;
      const z = at.z + Math.sin((a / 24) * Math.PI * 2) * r;
      const h = island.walkMap.height(x, z);
      if (h > VOID_Y) return new THREE.Vector3(x, h, z);
    }
  }
  throw new Error(`no open ground near (${at.x}, ${at.z})`);
}

/** Walks Violet along a real A* route into a floor toy and returns every toy event on the way. */
function visit(island: Island, walker: Walker, zone: PlayZone, frames = 4800): PlayZone[] {
  const target = standable(island, zone);
  expect(walker.walkTo(target), `walkable route to ${zone.id}`).toBe(true);
  const seen: PlayZone[] = [];
  for (let i = 0; i < frames; i++) {
    walker.step(1 / 60, 0, 0, false);
    for (const e of walker.events) seen.push(e);
    if (seen.some((e) => e.id === zone.id)) break;
  }
  return seen;
}

const onlyStation = (island: Island, station: number): void => {
  island.walkMap.solid.fill(false);
  island.walkMap.solid[station - 1] = true;
};

describe('v5.0 Phase 1 — 60° landmass and Bridge Gate progression', () => {
  const lods = ['ultra', 'cozy'] as const;
  const sharedWorlds: Partial<Record<(typeof lods)[number], Island>> = {};
  let mutableWorld: Island | undefined;

  // These fixtures keep their original 0/5 gate state. Each walker owns its movement state.
  beforeAll(() => {
    for (const lod of lods) sharedWorlds[lod] = buildFrostcrystalIsland('', { lod });
  }, 20_000);

  afterAll(() => {
    for (const island of Object.values(sharedWorlds)) island.dispose();
  });

  // A simulation that unlocks bridges needs its own map and disposes it even on assertion failure.
  function worldWithMutableGates(): Island {
    mutableWorld = buildFrostcrystalIsland('', { lod: 'ultra' });
    return mutableWorld;
  }

  afterEach(() => {
    mutableWorld?.dispose();
    mutableWorld = undefined;
  });

  it('anchors all six outer biomes at exact 60° intervals, X-mirrored, with the themed station order', () => {
    const byAngle = new Map(BIOME_ANCHORS.map((b) => [b.angle, b]));
    expect(BIOME_ANCHORS).toHaveLength(6);
    expect([...byAngle.keys()].sort((a, b) => a - b)).toEqual([-120, -60, 0, 60, 120, 180]);

    for (const b of BIOME_ANCHORS) {
      const rad = THREE.MathUtils.degToRad(b.angle);
      const ex = HEX_RING_RADIUS * Math.sin(rad);
      const ez = -HEX_RING_RADIUS * Math.cos(rad);
      // Radial tolerance <= 2.0u, on-ray tolerance <= 1.0u, true compass bearing within half a degree
      expect(Math.abs(Math.hypot(b.x, b.z) - HEX_RING_RADIUS), `${b.id} radial`).toBeLessThanOrEqual(2.0);
      expect(Math.hypot(b.x - ex, b.z - ez), `${b.id} on its 60° ray`).toBeLessThanOrEqual(1.0);
      const bearing = THREE.MathUtils.radToDeg(Math.atan2(b.x, -b.z));
      expect(Math.abs(((bearing - b.angle + 540) % 360) - 180), `${b.id} bearing`).toBeLessThanOrEqual(0.5);
      // Every outer biome is a 52u-64u landmass
      expect(b.radius).toBe(BIOME_RADIUS);
      expect(b.radius * 2).toBeGreaterThanOrEqual(52);
      expect(b.radius * 2).toBeLessThanOrEqual(64);
    }

    // Bilateral symmetry across the North-South axis (X-mirror tolerance <= 1.0u)
    for (const [west, east] of [[-60, 60], [-120, 120]] as const) {
      const w = byAngle.get(west)!;
      const e = byAngle.get(east)!;
      expect(Math.abs(w.x + e.x), `${west}/${east} X-mirror`).toBeLessThanOrEqual(1.0);
      expect(Math.abs(w.z - e.z), `${west}/${east} Z-match`).toBeLessThanOrEqual(1.0);
      expect(w.radius).toBe(e.radius);
    }
    expect(Math.abs(byAngle.get(0)!.x)).toBeLessThanOrEqual(1.0);
    expect(Math.abs(byAngle.get(180)!.x)).toBeLessThanOrEqual(1.0);
    // A regular hexagon: every neighbouring pair of anchors is one ring radius apart
    const ring = [0, 60, 120, 180, -120, -60].map((a) => byAngle.get(a)!);
    ring.forEach((a, i) => {
      const b = ring[(i + 1) % ring.length];
      expect(Math.abs(Math.hypot(a.x - b.x, a.z - b.z) - HEX_RING_RADIUS), `${a.id} -> ${b.id}`).toBeLessThanOrEqual(2.0);
    });

    // Themed biomes on their stations (ids stay the v4 station ids, so saves + arenas are untouched)
    expect(byAngle.get(0)).toMatchObject({ id: 'crown-vault', station: null });
    expect(byAngle.get(60)).toMatchObject({ id: 'anvil-forge', station: 1 });
    expect(byAngle.get(-60)).toMatchObject({ id: 'frost-clock', station: 2 });
    expect(byAngle.get(120)).toMatchObject({ id: 'number-quarry', station: 3 });
    expect(byAngle.get(-120)).toMatchObject({ id: 'insect-dome', station: 4 });
    expect(byAngle.get(180)).toMatchObject({ id: 'cozy-cabin', station: 5 });
    expect(byAngle.get(0)!.name).toMatch(/Crown Citadel/);
    expect(byAngle.get(60)!.name).toMatch(/Poké-Peak/);
    expect(byAngle.get(-60)!.name).toMatch(/Cloudsdale/);
    expect(byAngle.get(120)!.name).toMatch(/Banana Lab/);
    expect(byAngle.get(-120)!.name).toMatch(/Firefly Spirit Forest/);
    expect(byAngle.get(180)!.name).toMatch(/Candy-Cat Bakery/);

    // Grand Central Sanctuary: a ~64u meadow around (0, 0) holding the Plaza and Pip's Yard
    expect(SANCTUARY_RADIUS * 2).toBeGreaterThanOrEqual(60);
    expect(SANCTUARY_RADIUS * 2).toBeLessThanOrEqual(68);
    const sanctuary = ARCHIPELAGO_ANCHORS.islands.find((i) => i.id === 'sanctuary')!;
    expect(sanctuary.center.x).toBe(0);
    expect(sanctuary.center.z).toBe(0);
    expect(Math.hypot(ARCHIPELAGO_ANCHORS.plaza.x, ARCHIPELAGO_ANCHORS.plaza.z)).toBeLessThan(8);
    expect(Math.hypot(TERRACE_CENTER.x, TERRACE_CENTER.z)).toBeLessThan(SANCTUARY_RADIUS - 8);

    console.info(
      '[v5.0 60° Anchors] ring R=' + HEX_RING_RADIUS + 'u | ' +
        ring.map((b) => `${b.angle}° ${b.name} (${b.x.toFixed(2)}, ${b.z.toFixed(2)}) r=${Math.hypot(b.x, b.z).toFixed(2)} Ø${b.radius * 2}u y=${b.elevation} station=${b.station ?? '5/5'}`).join(' | '),
    );
  });

  for (const lod of lods) {
    it(`${lod}: total span >= 210u x 210u, walkable area >= 2.5x Track A, mirror-symmetric outline`, () => {
      const island = sharedWorlds[lod]!;
      const all = island.walkMap.getNavigableBounds(true);
      expect(all.spanX).toBeGreaterThanOrEqual(210);
      expect(all.spanZ).toBeGreaterThanOrEqual(210);
      expect(all.spanX).toBeLessThanOrEqual(262);
      expect(all.spanZ).toBeLessThanOrEqual(262);
      // The envelope itself is centred and mirrored
      expect(Math.abs(all.minX + all.maxX)).toBeLessThanOrEqual(1.0);
      expect(Math.abs(all.minZ + all.maxZ)).toBeLessThanOrEqual(2.0);

      const ratio = all.walkableCells / TRACK_A_WALKABLE_CELLS[lod];
      expect(ratio).toBeGreaterThanOrEqual(2.5);

      // The sculpted ground outline mirrors across the North-South axis (2.0u macro-block lattice)
      let land = 0;
      let mismatched = 0;
      for (let x = 1; x < 132; x += 2) {
        for (let z = -131; z < 132; z += 2) {
          const east = island.walkHeightAt(x, z) > VOID_Y;
          const west = island.walkHeightAt(-x, z) > VOID_Y;
          if (east || west) land++;
          if (east !== west) mismatched++;
        }
      }
      expect(land).toBeGreaterThan(1500);
      expect(mismatched / land).toBeLessThanOrEqual(0.01);

      // Budgets that keep the mega-world inside the shared InstancedMesh pools
      expect(island.telemetry.batchCount).toBeLessThanOrEqual(38);
      expect(island.telemetry.pointLightCount).toBeLessThanOrEqual(10);

      console.info(
        `[v5.0 Span ${lod}] ${all.spanX.toFixed(1)}u x ${all.spanZ.toFixed(1)}u | walkable cells=${all.walkableCells} ` +
          `(${(all.walkableCells * 0.25).toFixed(0)}u^2) vs Track A ${TRACK_A_WALKABLE_CELLS[lod]} = ${ratio.toFixed(2)}x | ` +
          `mirror mismatch=${mismatched}/${land} | instances=${island.telemetry.instanceCount} islandBatches=${island.telemetry.batchCount}`,
      );
    }, 20_000);
  }

  it('fresh 0/5: only the Central Sanctuary + Pip\'s Yard are enterable; every biome is real ground behind a gate', () => {
    for (const lod of lods) {
      const island = sharedWorlds[lod]!;
      const map = island.walkMap;
      expect(map.solid).toEqual([false, false, false, false, false]);

      const open = map.getNavigableBounds(false);
      expect(open.walkableCells).toBeGreaterThan(6000);
      expect(Math.max(-open.minX, open.maxX, -open.minZ, open.maxZ)).toBeLessThanOrEqual(SANCTUARY_RADIUS + 2);
      expect(map.height(island.anchors.spawn.x, island.anchors.spawn.z)).toBe(island.anchors.spawn.y);
      expect(map.height(TERRACE_CENTER.x, TERRACE_CENTER.z)).toBeGreaterThan(VOID_Y);
      expect(map.height(island.anchors.plaza.x, island.anchors.plaza.z + 6.5)).toBeGreaterThan(VOID_Y);

      // All six outer landmasses are sculpted and visible across the chasm, yet not one cell is enterable
      for (const b of BIOME_ANCHORS) {
        expect(biomeCells(island, b, false), `${lod} ${b.id} real ground`).toBeGreaterThan(2000);
        expect(biomeCells(island, b, true), `${lod} ${b.id} sealed`).toBe(0);
      }
      // Each radial bridge is a sealed outline: deck exists, Station N's gate answers, no route across
      island.anchors.bridges.forEach((br, i) => {
        const mx = (br.start.x + br.end.x) / 2;
        const mz = (br.start.z + br.end.z) / 2;
        expect(map.baseHeight(mx, mz), `${br.id} deck exists`).toBeGreaterThan(VOID_Y);
        expect(map.height(mx, mz), `${br.id} not walkable`).toBeLessThan(VOID_Y);
        expect(map.lockedGateAt(mx, mz)).toBe(i + 1);
        expect(map.gateMaskAt(mx, mz)).toBe(gateBit(i + 1));
        const landing = new THREE.Vector3(br.end.x, map.baseHeight(br.end.x, br.end.z), br.end.z);
        expect(map.route(island.anchors.spawn, landing)).toHaveLength(0);
      });
      // The Crown Citadel needs all five; an outer-ring link needs both of its biomes
      expect(map.gateMaskAt(island.anchors.vault.x, island.anchors.vault.z + 2.5)).toBe(GATE_ALL);
      expect(map.lockedGateAt(island.anchors.vault.x, island.anchors.vault.z + 2.5)).toBe(1);
      for (const link of RING_LINKS) {
        const mx = link.ax + link.ux * link.len * 0.5;
        const mz = link.az + link.uz * link.len * 0.5;
        expect(map.baseHeight(mx, mz), `${link.id} deck exists`).toBeGreaterThan(VOID_Y);
        expect(map.height(mx, mz), `${link.id} sealed`).toBeLessThan(VOID_Y);
      }
    }
  }, 20_000);

  it('intercepts the first seal on a straight path even when the destination has a different lock', () => {
    const map = new WalkMap(() => 0, x => x >= 8 ? gateBit(5) : x >= 4 ? gateBit(2) : 0);
    const w = new Walker(map, new THREE.Vector3(0.25, 0, 0.25));
    expect(w.hopTo(new THREE.Vector3(10, 0, 0.25))).toBe(true);
    for (let i = 0; i < 40; i++) w.stepSky(0.05);
    expect(w.skyState).toBe('waiting-at-gate');
    expect(w.blockedStationId).toBe(2);
    expect(w.position.x).toBe(3.75);
  });

  it('finds safe waits at all five radial pedestals in both terrain tiers', () => {
    for (const lod of lods) {
      const island = sharedWorlds[lod]!;
      const map = island.walkMap;
      for (const gate of island.playground.pedestals) {
        const w = new Walker(map, island.anchors.spawn);
        const deck = gate.bridgeStart.clone().lerp(gate.bridgeEnd, 0.5);
        deck.y = map.baseHeight(deck.x, deck.z);
        expect(w.hopTo(deck)).toBe(true);
        for (let i = 0; i < 300 && w.skyState === 'hopping'; i++) w.stepSky(0.05);
        expect(w.skyState).toBe('waiting-at-gate');
        expect(w.blockedStationId).toBe(gate.arenaIndex);
        expect(w.position.distanceTo(gate.position), lod + gate.label).toBeLessThan(2.6);
        expect(w.skyMarker).toEqual(gate.position);
        expect(map.height(w.position.x, w.position.z)).toBeGreaterThan(VOID_Y);
      }
    }
  });

  it('0/5: walking, jumping or gliding at any sealed bridge gently bounces Violet back (never onto Biomes 1-5)', () => {
    const island = sharedWorlds.ultra!;
    const map = island.walkMap;
    island.anchors.bridges.forEach((br, i) => {
      const station = i + 1;
      const len = Math.hypot(br.end.x - br.start.x, br.end.z - br.start.z);
      const ux = (br.end.x - br.start.x) / len;
      const uz = (br.end.z - br.start.z) / len;
      for (const mode of ['walk', 'jump', 'glide'] as const) {
        const sx = br.start.x - ux * 3;
        const sz = br.start.z - uz * 3;
        const walker = new Walker(map, island.anchors.spawn.clone());
        walker.relocate(new THREE.Vector3(sx, map.height(sx, sz), sz));
        expect(walker.position.y, `${br.id} gate mouth is open ground`).toBeGreaterThan(VOID_Y);
        let bumps = 0;
        let maxR = 0;
        let maxOut = -Infinity;
        for (let f = 0; f < 330; f++) {
          if (mode !== 'walk' && f % 40 === 12) walker.jump();
          walker.step(1 / 60, ux, uz, mode === 'glide');
          if (walker.gateBump) {
            expect(walker.gateBump, `${br.id} ${mode} barrier names its station`).toBe(station);
            bumps++;
          }
          const p = walker.position;
          maxR = Math.max(maxR, Math.hypot(p.x, p.z));
          maxOut = Math.max(maxOut, (p.x - br.start.x) * ux + (p.z - br.start.z) * uz);
          // She never stands on (or hovers over) sealed ground
          expect(map.lockedGateAt(p.x, p.z)).toBe(0);
          expect(map.height(p.x, p.z)).toBeGreaterThan(VOID_Y);
        }
        expect(bumps, `${br.id} ${mode}: wind barrier answered`).toBeGreaterThan(0);
        expect(maxR, `${br.id} ${mode}: stayed in the Sanctuary`).toBeLessThanOrEqual(SANCTUARY_RADIUS + 1.5);
        expect(maxOut, `${br.id} ${mode}: never past the gate`).toBeLessThanOrEqual(0.6);
        // Bounced back to the gate mouth, not dropped into the void and respawned
        expect(Math.hypot(walker.position.x - br.start.x, walker.position.z - br.start.z)).toBeLessThan(6.5);
      }
    });
  }, 20_000);

  it('0/5: a full run + jump + glide sweep of the Sanctuary rim cannot reach any outer biome', () => {
    const island = sharedWorlds.ultra!;
    const map = island.walkMap;
    let rays = 0;
    for (let deg = 0; deg < 360; deg += 5) {
      const rad = THREE.MathUtils.degToRad(deg);
      const ux = Math.sin(rad);
      const uz = -Math.cos(rad);
      // Start from the furthest open point on this ray (a running start right at the rim)
      let r = SANCTUARY_RADIUS;
      while (r > 4 && map.height(ux * r, uz * r) < VOID_Y) r -= 0.5;
      const start = new THREE.Vector3(ux * (r - 2), 0, uz * (r - 2));
      start.y = map.height(start.x, start.z);
      if (start.y < VOID_Y) continue;
      rays++;
      const walker = new Walker(map, island.anchors.spawn.clone());
      walker.relocate(start);
      let maxRadius = 0;
      let firstGatedFrame = -1;
      for (let f = 0; f < 240; f++) {
        if (f % 50 === 8) walker.jump();
        walker.step(1 / 60, ux, uz, true);
        const p = walker.position;
        maxRadius = Math.max(maxRadius, Math.hypot(p.x, p.z));
        if (firstGatedFrame === -1 && map.gateMaskAt(p.x, p.z) !== 0) firstGatedFrame = f;
      }
      expect(maxRadius, `ray ${deg}° stays in the Sanctuary`).toBeLessThanOrEqual(SANCTUARY_RADIUS + 2);
      expect(firstGatedFrame, `ray ${deg}° never on gated ground`).toBe(-1);
    }
    expect(rays).toBeGreaterThanOrEqual(60);
  }, 20_000);

  it('unlocking Station N builds Bridge N and lifts only Biome N\'s gate; the Crown needs all five', () => {
    const island = worldWithMutableGates();
    const map = island.walkMap;
    const stations = BIOME_ANCHORS.filter((b) => b.station !== null);
    for (let station = 1; station <= 5; station++) {
      onlyStation(island, station);
      const br = island.anchors.bridges[station - 1];
      const mx = (br.start.x + br.end.x) / 2;
      const mz = (br.start.z + br.end.z) / 2;
      expect(map.height(mx, mz), `Bridge ${station} walkable`).toBeGreaterThan(VOID_Y);
      expect(map.lockedGateAt(mx, mz)).toBe(0);
      for (const b of stations) {
        if (b.station === station) expect(biomeCells(island, b, true), `${b.id} open`).toBeGreaterThan(2000);
        else expect(biomeCells(island, b, true), `${b.id} still sealed`).toBe(0);
      }
      // (measured inside the Citadel rim: Rainbow span N itself, which lands on that rim, pops with Station N)
      expect(biomeCells(island, BIOME_ANCHORS.find((b) => b.station === null)!, true, -1), 'Crown sealed').toBe(0);

      // Violet really walks Bridge N from spawn to its far landing
      const landing = new THREE.Vector3(br.end.x, map.height(br.end.x, br.end.z), br.end.z);
      const walker = new Walker(map, island.anchors.spawn.clone());
      expect(walker.walkTo(landing), `route over Bridge ${station}`).toBe(true);
      let lowest = Infinity;
      for (let f = 0; f < 3000 && walker.position.distanceTo(landing) > 0.02; f++) {
        walker.step(1 / 60, 0, 0, false);
        lowest = Math.min(lowest, map.height(walker.position.x, walker.position.z));
      }
      expect(walker.position.distanceTo(landing)).toBeLessThan(0.05);
      expect(lowest).toBeGreaterThan(-1);
    }

    // The North Rainbow Bridge + Crown Citadel stay sealed until 5/5
    const crown = BIOME_ANCHORS.find((b) => b.station === null)!;
    for (let missing = 0; missing < 5; missing++) {
      map.solid.fill(true);
      map.solid[missing] = false;
      expect(biomeCells(island, crown, true, -1), `Crown sealed without Station ${missing + 1}`).toBe(0);
      expect(map.height(island.anchors.vault.x, island.anchors.vault.z + 2.5)).toBeLessThan(VOID_Y);
      expect(map.route(island.anchors.spawn, new THREE.Vector3(island.anchors.vault.x, island.anchors.vault.y, island.anchors.vault.z + 2.5))).toHaveLength(0);
    }
    map.solid.fill(true);
    expect(biomeCells(island, crown, true, -1)).toBeGreaterThan(2000);

    // v6 Weekly Ring: an outer-ring span lights up as soon as EITHER neighbour is unlocked today, while
    // a Shore Gate band at the still-locked neighbour's end keeps Violet off that island; Citadel (#6)
    // spans stay sealed end to end until 5/5. Both neighbours open = 100% walkable.
    for (const link of RING_LINKS) {
      const at = (d: number) => ({ x: link.ax + link.ux * d, z: link.az + link.uz * d });
      const mid = at(link.len * 0.5);
      const fromShore = at(1.0);
      const toShore = at(link.len - 1.0);
      expect(link.len, `${link.id} long enough for two Shore Gates and a lit middle`).toBeGreaterThan(2 * SHORE_GATE_BAND + 4);
      const needs = [1, 2, 3, 4, 5].filter((s) => link.gate & gateBit(s));
      expect(needs.length, `${link.id} gate`).toBeGreaterThanOrEqual(2);
      map.solid.fill(false);
      expect(map.height(mid.x, mid.z), `${link.id} sealed at 0/5`).toBeLessThan(VOID_Y);
      if (link.gate === GATE_ALL) {
        for (let missing = 0; missing < 5; missing++) {
          map.solid.fill(true);
          map.solid[missing] = false;
          expect(map.height(mid.x, mid.z), `${link.id} Citadel span sealed below 5/5`).toBeLessThan(VOID_Y);
        }
        map.solid.fill(true);
        expect(map.height(mid.x, mid.z), `${link.id} Citadel span open at 5/5`).toBeGreaterThan(VOID_Y);
        continue;
      }
      // Every non-Citadel span joins two homework islands
      const fromStation = BIOME_ANCHORS.find((b) => b.id === link.from)!.station!;
      const toStation = BIOME_ANCHORS.find((b) => b.id === link.to)!.station!;
      map.solid[fromStation - 1] = true;
      expect(map.height(mid.x, mid.z), `${link.id} lit with one neighbour`).toBeGreaterThan(VOID_Y);
      expect(map.height(fromShore.x, fromShore.z), `${link.id} open neighbour's shore`).toBeGreaterThan(VOID_Y);
      expect(map.height(toShore.x, toShore.z), `${link.id} Shore Gate guards the locked island`).toBeLessThan(VOID_Y);
      expect(map.lockedGateAt(toShore.x, toShore.z), `${link.id} Shore Gate names its station`).toBe(toStation);
      map.solid[toStation - 1] = true;
      expect(map.height(toShore.x, toShore.z), `${link.id} open with both neighbours`).toBeGreaterThan(VOID_Y);
    }
  }, 20_000);

  it('each unlocked biome has a real 3D toy: Spark Geyser, Sky-Rings, Banana-Piano, Frozen Pond skating, Parade Bell', () => {
    const island = worldWithMutableGates();
    const map = island.walkMap;
    const fresh = (): Walker => new Walker(map, island.anchors.spawn.clone());

    // --- Station 1 · Poké-Peak: the Spark Geyser launches her into a Crystal-Wing glide ---
    onlyStation(island, 1);
    let walker = fresh();
    const geyser = zoneById(island, 'spark-geyser');
    expect(geyser).toMatchObject({ kind: 'geyser', biome: 1 });
    expect(visit(island, walker, geyser).some((e) => e.id === 'spark-geyser')).toBe(true);
    expect(walker.velocity).toBeGreaterThanOrEqual(10);
    let apex = 0;
    for (let f = 0; f < 60; f++) {
      walker.step(1 / 60, 0, 0, false);
      apex = Math.max(apex, walker.lift);
    }
    expect(apex, 'Spark Geyser launch height').toBeGreaterThan(3);
    expect(walker.gliding).toBe(true);
    // ...and the Bounce-Pad Parkour Track + Evolution-Stone veins are there too
    expect(island.playground.zones.filter((z) => z.biome === 1 && z.kind === 'bounce').length).toBeGreaterThanOrEqual(4);
    const spark = BIOME_ANCHORS.find((b) => b.station === 1)!;
    expect(island.anchors.harvestSites.filter((h) => Math.hypot(h.x - spark.x, h.z - spark.z) < spark.radius).length).toBeGreaterThanOrEqual(3);

    // --- Station 2 · Pony Cloudsdale: five golden Sky-Rings, rising harp chimes + glide boost ---
    onlyStation(island, 2);
    const overlook = GLIDE_LEDGES[0];
    const rings = island.playground.zones.filter((z) => z.kind === 'ring' && z.biome === 2);
    expect(rings.map((r) => r.id)).toEqual(['sky-ring-0', 'sky-ring-1', 'sky-ring-2', 'sky-ring-3', 'sky-ring-4']);
    // The hoops arc across the sky: all well above the cloud deck, strung out along one flight line
    for (const r of rings) expect(r.y - map.baseHeight(r.x, r.z)).toBeGreaterThan(1.5);
    expect(Math.hypot(rings[4].x - rings[0].x, rings[4].z - rings[0].z)).toBeGreaterThan(14);
    walker = fresh();
    walker.relocate(new THREE.Vector3(overlook.x, map.height(overlook.x, overlook.z), overlook.z));
    expect(walker.position.y).toBeCloseTo(overlook.y, 2);
    walker.jump();
    const threaded: PlayZone[] = [];
    let boostedStride = 0;
    let stalled = false;
    for (let f = 0; f < 700; f++) {
      const before = walker.position.clone();
      walker.step(1 / 60, overlook.dx, overlook.dz, true);
      for (const e of walker.events) {
        threaded.push(e);
        expect(walker.boostTime).toBeGreaterThan(1);
        expect(walker.speedScale).toBeCloseTo(e.power, 5);
        expect(walker.gliding).toBe(true);
      }
      if (walker.boostTime > 0) boostedStride = Math.max(boostedStride, Math.hypot(walker.position.x - before.x, walker.position.z - before.z));
      if (walker.lift > 0.05 && !walker.moving) stalled = true;
      if (walker.justLanded) break;
    }
    expect(threaded.map((e) => e.id)).toEqual(rings.map((r) => r.id));
    expect(threaded.map((e) => e.note)).toEqual([0, 1, 2, 3, 4]);
    const pitches = threaded.map((e) => playgroundPitch(e.note));
    for (let i = 1; i < pitches.length; i++) expect(pitches[i], 'rising harp chime').toBeGreaterThan(pitches[i - 1]);
    expect(rings[0].power).toBeGreaterThanOrEqual(1.2);
    expect(boostedStride, 'glide boost speed').toBeGreaterThan((5.8 * 1.2) / 60);
    expect(stalled).toBe(false);
    expect(walker.landedFromGlide).toBe(true);

    // --- Station 3 · Minion Banana Lab: the eight-key Banana-Piano Speedway chimes up the scale ---
    onlyStation(island, 3);
    walker = fresh();
    const notes: number[] = [];
    for (let k = 0; k < 8; k++) {
      const key = zoneById(island, `banana-key-${k}`);
      expect(key).toMatchObject({ kind: 'piano', biome: 3, note: k });
      for (const e of visit(island, walker, key)) if (e.kind === 'piano' && !notes.includes(e.note)) notes.push(e.note);
    }
    expect(notes).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    for (let k = 1; k < 8; k++) expect(playgroundPitch(k)).toBeGreaterThan(playgroundPitch(k - 1));
    expect(island.playground.zones.filter((z) => z.biome === 3 && z.kind === 'bounce').length).toBeGreaterThanOrEqual(3);
    expect(island.playground.buddies.length).toBeGreaterThanOrEqual(4);

    // --- Station 4 · Ghibli Firefly Spirit Forest: the Frozen Pond is a skating rink (speed boost) ---
    onlyStation(island, 4);
    walker = fresh();
    const pond = zoneById(island, 'frozen-pond');
    expect(pond).toMatchObject({ kind: 'ice', biome: 4 });
    expect(pond.r).toBeGreaterThan(5);
    expect(walker.skating).toBe(false);
    expect(visit(island, walker, pond).some((e) => e.id === 'frozen-pond')).toBe(true);
    expect(walker.skating).toBe(true);
    expect(walker.speedScale).toBeCloseTo(pond.power, 5);
    expect(pond.power).toBeGreaterThanOrEqual(1.5);
    walker.stop();
    const toCentre = new THREE.Vector3(pond.x - walker.position.x, 0, pond.z - walker.position.z).normalize();
    const iceStart = walker.position.clone();
    for (let f = 0; f < 30; f++) walker.step(1 / 60, toCentre.x, toCentre.z, false);
    const iceSpeed = Math.hypot(walker.position.x - iceStart.x, walker.position.z - iceStart.z) / 0.5;
    expect(walker.skating).toBe(true);
    expect(iceSpeed, 'skating speed').toBeGreaterThan(4.6 * 1.5);
    expect(island.playground.swarms.length).toBeGreaterThanOrEqual(3);

    // --- Station 5 · Sparkle Candy-Cat Bakery: the Parade Bell rings + the Cupcake Trampoline bounces ---
    onlyStation(island, 5);
    walker = fresh();
    const bell = zoneById(island, 'parade-bell');
    expect(bell).toMatchObject({ kind: 'bell', biome: 5 });
    expect(visit(island, walker, bell).filter((e) => e.kind === 'bell')).toHaveLength(1);
    expect(Math.hypot(island.playground.bell.x - bell.x, island.playground.bell.z - bell.z)).toBeLessThan(0.5);
    const cupcake = zoneById(island, 'cupcake-trampoline');
    expect(visit(island, walker, cupcake).some((e) => e.id === 'cupcake-trampoline')).toBe(true);
    expect(walker.velocity).toBeGreaterThanOrEqual(11);
    // v5.2: the dollhouse cafe is a real walk-in room now (the Peek Inside cutaway is gone)
    expect('cabinCutaway' in island).toBe(false);
    const cafe = island.interiors.find((z) => z.id === 'candy-bakery')!;
    expect(cafe).toMatchObject({ name: 'Candy-Cat Frosted Café', biome: 5 });
    expect(cafe.prop.label).toBe('Bakery Service Bell');
    const candy = BIOME_ANCHORS.find((b) => b.station === 5)!;
    expect(Math.hypot((cafe.minX + cafe.maxX) / 2 - candy.x, (cafe.minZ + cafe.maxZ) / 2 - candy.z)).toBeLessThan(12);
    // Station 5 is open, so Violet can walk from the Sanctuary all the way in to the Service Bell
    expect(fresh().walkTo(new THREE.Vector3(cafe.prop.x, cafe.floorY, cafe.prop.z + 1.5)), 'route into the café').toBe(true);

  }, 20_000);

  it('outer ring: six links join neighbouring biomes with updraft geysers, boost rings, bounce chains and ice slides', () => {
    const island = worldWithMutableGates();
    const map = island.walkMap;
    map.solid.fill(true);
    expect(RING_LINKS).toHaveLength(6);
    expect(RING_LINKS.map((l) => l.kind).sort()).toEqual(['bounce', 'bounce', 'slide', 'slide', 'updraft', 'updraft']);
    const zones = island.playground.zones;
    for (const link of RING_LINKS) {
      const mine = zones.filter((z) => z.id.startsWith(`${link.id}-`));
      const from = new THREE.Vector3(link.ax + link.ux * 2, 0, link.az + link.uz * 2);
      const to = new THREE.Vector3(link.bx - link.ux * 2, 0, link.bz - link.uz * 2);
      from.y = map.height(from.x, from.z);
      to.y = map.height(to.x, to.z);
      expect(from.y, `${link.id} start`).toBeGreaterThan(VOID_Y);
      expect(to.y, `${link.id} end`).toBeGreaterThan(VOID_Y);
      expect(map.route(from, to).length, `${link.id} walkable end to end`).toBeGreaterThan(0);

      const walker = new Walker(map, from.clone());
      const fired: PlayZone[] = [];
      let skated = false;
      let topSpeedScale = 1;
      for (let f = 0; f < 900; f++) {
        walker.step(1 / 60, link.ux, link.uz, link.kind === 'updraft');
        for (const e of walker.events) fired.push(e);
        if (walker.skating) skated = true;
        topSpeedScale = Math.max(topSpeedScale, walker.speedScale);
        if ((walker.position.x - from.x) * link.ux + (walker.position.z - from.z) * link.uz > link.len - 6) break;
      }
      const mineFired = fired.filter((e) => e.id.startsWith(`${link.id}-`));
      if (link.kind === 'updraft') {
        expect(mine.filter((z) => z.kind === 'geyser')).toHaveLength(2);
        expect(mine.filter((z) => z.kind === 'ring').length).toBeGreaterThanOrEqual(2);
        expect(mineFired.some((e) => e.kind === 'geyser'), `${link.id} updraft launched her`).toBe(true);
        expect(mineFired.filter((e) => e.kind === 'ring').length, `${link.id} boost rings threaded`).toBeGreaterThanOrEqual(2);
        expect(topSpeedScale).toBeGreaterThan(1.2);
      } else if (link.kind === 'slide') {
        expect(mine.filter((z) => z.kind === 'ice').length).toBeGreaterThanOrEqual(6);
        expect(skated, `${link.id} ice slide`).toBe(true);
        expect(topSpeedScale).toBeGreaterThan(1.5);
      } else {
        expect(mine.filter((z) => z.kind === 'bounce')).toHaveLength(4);
        expect(mineFired.filter((e) => e.kind === 'bounce').length, `${link.id} launch chain`).toBeGreaterThanOrEqual(2);
      }
    }
  }, 20_000);
});

describe('v5.0 Phase 1 — live engine: Bridge Gate pedestals, wind barrier, toys, camera pullback, <= 80 batches', () => {
  let host: HTMLDivElement;
  let engine: VoxelEngine;
  let clockMs = 1000;
  let rafQueue: FrameRequestCallback[] = [];
  const selected: number[] = [];
  const played: { kind: string; id: string; note: number }[] = [];
  const bumps: { station: number; biome: string }[] = [];
  const waitChime = vi.fn();

  interface Priv {
    walker: Walker;
    island: Island;
    zoom: number;
    yaw: number;
    pitch: number;
    camera: THREE.PerspectiveCamera;
    scene: THREE.Scene;
    controls: { target: THREE.Vector3 };
    renderer: { domElement: HTMLCanvasElement };
    particleMesh: THREE.InstancedMesh;
    particles: { color: number }[];
    pets: { id: string; root: THREE.Group; bodyPivot: THREE.Group }[];
  }
  const priv = (): Priv => engine as unknown as Priv;

  const step = (frames: number, dtMs = 16): void => {
    for (let f = 0; f < frames; f++) {
      clockMs += dtMs;
      const batch = rafQueue;
      rafQueue = [];
      for (const cb of batch) cb(clockMs);
    }
  };
  const key = (type: 'keydown' | 'keyup', k: string): void => {
    window.dispatchEvent(new KeyboardEvent(type, { key: k }));
  };
  const sync = (done: number[], crowned = false): void => {
    engine.syncProgress({
      completedArenas: done,
      unlockedPets: crowned ? ['pip', 'mochi', 'luna', 'waddles', 'clover', 'sparkle'] : ['pip'],
      unlockedDecor: crowned ? ['lanterns', 'aurora_arch', 'wishing_fountain', 'snowman_trio'] : [],
      readyCheckDone: true,
      mosaicPixels: MOSAIC,
      placedBlocks: [],
      vaultClaimed: crowned,
      crownEquipped: crowned,
      skyCrates: done,
      wardrobe: crowned ? ['cape', 'hat', 'wings'] : [],
    });
  };

  beforeAll(() => {
    vi.stubGlobal('performance', { now: () => clockMs });
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
      rafQueue.push(cb);
      return rafQueue.length;
    });
    vi.stubGlobal('cancelAnimationFrame', () => {});

    host = document.createElement('div');
    Object.defineProperty(host, 'clientWidth', { configurable: true, value: 1280 });
    Object.defineProperty(host, 'clientHeight', { configurable: true, value: 720 });
    document.body.appendChild(host);

    engine = new VoxelEngine(
      host,
      {
        onSelectLandmark: (arenaIndex) => {
          selected.push(arenaIndex);
        },
        onTapPet: () => {},
        onGateWait: waitChime,
        onPlayground: (kind, id, note) => {
          played.push({ kind, id, note });
        },
        onGateBump: (station, biome) => {
          bumps.push({ station, biome });
        },
      },
      {
        qualityTier: 'ultra-4k',
        renderDistance: 16,
        skyMode: 'day',
        completedArenas: [],
        unlockedPets: ['pip'],
        unlockedDecor: [],
        readyCheckDone: false,
        mosaicPixels: MOSAIC,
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

  it('boots at 0/5 with five sealed Bridge Gates and a Cozy Walk camera pulled back ~20% (default + max)', () => {
    expect(engine.getTelemetry().gear).toBe('explore-3p');
    const qa = engine.getMegaWorldQa();
    expect(qa.gates.map((g) => g.label)).toEqual([
      'Unlock Bridge #1 · Poké-Peak',
      'Unlock Bridge #2 · Pony Cloudsdale',
      'Unlock Bridge #3 · Banana Lab',
      'Unlock Bridge #4 · Firefly Forest',
      'Unlock Bridge #5 · Candy-Cat Bakery',
    ]);
    expect(qa.gates.map((g) => g.label)).toEqual(BRIDGE_GATE_NAMES.map((n, i) => `Unlock Bridge #${i + 1} · ${n}`));
    expect(qa.gates.every((g) => !g.built)).toBe(true);
    expect(qa.biomes).toHaveLength(6);
    expect(qa.biomes.every((b) => !b.open)).toBe(true);
    // Every pedestal stands on the Sanctuary rim, beside its own bridge mouth
    qa.gates.forEach((g, i) => {
      const br = ARCHIPELAGO_ANCHORS.bridges[i];
      expect(Math.hypot(g.x, g.z)).toBeLessThan(SANCTUARY_RADIUS);
      expect(Math.hypot(g.x, g.z)).toBeGreaterThan(SANCTUARY_RADIUS - 8);
      expect(Math.hypot(g.x - br.start.x, g.z - br.start.z)).toBeLessThan(6);
    });

    // Constants: +20% boot distance, +20% furthest wheel zoom-out, unchanged close end
    expect(EXPLORE_3P_DEFAULT_DISTANCE / V4_EXPLORE_DEFAULT).toBeCloseTo(1.2, 2);
    expect(EXPLORE_3P_MAX_DISTANCE / V4_EXPLORE_MAX).toBeCloseTo(1.2, 2);
    expect(EXPLORE_3P_MIN_DISTANCE).toBe(2.5);
    expect(exploreWheelZoom(EXPLORE_3P_DEFAULT_DISTANCE, 1e6)).toBe(EXPLORE_3P_MAX_DISTANCE);
    expect(exploreWheelZoom(EXPLORE_3P_DEFAULT_DISTANCE, -1e6)).toBe(EXPLORE_3P_MIN_DISTANCE);
    expect(qa.camera).toMatchObject({
      distance: EXPLORE_3P_DEFAULT_DISTANCE,
      defaultDistance: 6.96,
      maxDistance: 13.2,
      minDistance: 2.5,
      firstPersonFov: 88,
    });

    // The real chase boom, measured camera -> look target on the live engine
    const p = priv();
    const boom = (): number => p.camera.position.distanceTo(p.controls.target);
    const slope = Math.hypot(1, 0.32 + p.pitch);
    step(120);
    const bootBoom = boom();
    expect(bootBoom).toBeCloseTo(EXPLORE_3P_DEFAULT_DISTANCE * slope, 1);
    expect(bootBoom / (V4_EXPLORE_DEFAULT * slope)).toBeGreaterThanOrEqual(1.18);
    expect(bootBoom / (V4_EXPLORE_DEFAULT * slope)).toBeLessThanOrEqual(1.22);

    const canvas = p.renderer.domElement;
    const wheel = (deltaY: number, times: number): void => {
      for (let i = 0; i < times; i++) canvas.dispatchEvent(new WheelEvent('wheel', { deltaY, cancelable: true }));
    };
    wheel(120, 40);
    expect(p.zoom).toBe(EXPLORE_3P_MAX_DISTANCE);
    step(120);
    const maxBoom = boom();
    expect(maxBoom).toBeCloseTo(EXPLORE_3P_MAX_DISTANCE * slope, 1);
    expect(maxBoom / (V4_EXPLORE_MAX * slope)).toBeGreaterThanOrEqual(1.18);
    expect(maxBoom / (V4_EXPLORE_MAX * slope)).toBeLessThanOrEqual(1.22);

    // Smooth zoom-in still reaches the close chase view, and V swaps to the 88° first-person view
    wheel(-120, 120);
    expect(p.zoom).toBe(EXPLORE_3P_MIN_DISTANCE);
    step(120);
    expect(boom()).toBeCloseTo(EXPLORE_3P_MIN_DISTANCE * slope, 1);
    key('keydown', 'v');
    step(80);
    expect(engine.getTelemetry().gear).toBe('explore-1p');
    expect(engine.getTelemetry().cameraFov).toBeCloseTo(FIRST_PERSON_FOV, 0);
    key('keydown', 'v');
    step(80);
    expect(engine.getTelemetry().gear).toBe('explore-3p');
    p.zoom = EXPLORE_3P_DEFAULT_DISTANCE;
    step(60);

    console.info(
      `[v5.0 Camera explore-3p] default ${V4_EXPLORE_DEFAULT} -> ${EXPLORE_3P_DEFAULT_DISTANCE} (boom ${bootBoom.toFixed(2)}u) | ` +
        `max ${V4_EXPLORE_MAX} -> ${EXPLORE_3P_MAX_DISTANCE} (boom ${maxBoom.toFixed(2)}u) | min ${EXPLORE_3P_MIN_DISTANCE} | 1P FoV ${FIRST_PERSON_FOV}°`,
    );
  }, 20_000);

  it('0/5: each Bridge Gate Pedestal prompts, opens its station on E and on tap; the sealed bridge bounces her back', () => {
    const p = priv();
    const canvas = p.renderer.domElement;
    vi.spyOn(canvas, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 1280, 720));
    const prompt = host.querySelector<HTMLButtonElement>('.walk-prompt')!;
    expect(p.island.playground.pedestals).toHaveLength(5);

    p.island.playground.pedestals.forEach((gate, i) => {
      const station = i + 1;
      expect(gate.arenaIndex).toBe(station);
      expect(gate.hitCollider.userData).toMatchObject({ bridgePedestal: station, arenaIndex: station });

      // Walk up to the pedestal: the E prompt names the bridge and its biome
      const spot = standNear(p.island, gate.position, 1.6, 2.4);
      p.walker.relocate(spot);
      const dir = new THREE.Vector3(gate.position.x - spot.x, 0, gate.position.z - spot.z).normalize();
      p.yaw = Math.atan2(-dir.x, -dir.z); // chase camera behind Violet, looking at the pedestal
      step(70);
      expect(prompt.hidden).toBe(false);
      expect(prompt.textContent).toBe(`E  ·  Unlock Bridge #${station} · ${BRIDGE_GATE_NAMES[i]}`);
      selected.length = 0;
      key('keydown', 'e');
      expect(selected, `E on pedestal ${station}`).toEqual([station]);

      // Tapping the glowing pedestal itself opens the same station
      selected.length = 0;
      p.scene.updateMatrixWorld(true); // what a real WebGLRenderer.render() does every frame
      p.camera.updateMatrixWorld(true);
      const v = new THREE.Vector3(gate.position.x, 2.9, gate.position.z).project(p.camera);
      const px = ((v.x + 1) / 2) * 1280;
      const py = ((1 - v.y) / 2) * 720;
      canvas.dispatchEvent(new MouseEvent('pointerdown', { clientX: px, clientY: py, button: 0 }));
      canvas.dispatchEvent(new MouseEvent('pointerup', { clientX: px, clientY: py, button: 0 }));
      expect(selected, `tap on pedestal ${station}`).toEqual([station]);
      p.walker.stop();
    });

    // Hold W (then Space to jump + glide) straight at sealed Bridge #1: the wind barrier answers
    const br = ARCHIPELAGO_ANCHORS.bridges[0];
    const len = Math.hypot(br.end.x - br.start.x, br.end.z - br.start.z);
    const ux = (br.end.x - br.start.x) / len;
    const uz = (br.end.z - br.start.z) / len;
    const mouth = new THREE.Vector3(br.start.x - ux * 3, 0, br.start.z - uz * 3);
    mouth.y = p.island.walkMap.height(mouth.x, mouth.z);
    p.walker.relocate(mouth);
    p.yaw = Math.atan2(-ux, -uz);
    bumps.length = 0;
    key('keydown', 'w');
    step(140);
    expect(bumps.length).toBeGreaterThan(0);
    expect(bumps[0]).toEqual({ station: 1, biome: 'Poké-Peak Stadium' });
    key('keydown', ' ');
    let maxR = 0;
    for (let f = 0; f < 200; f++) {
      step(1);
      maxR = Math.max(maxR, Math.hypot(p.walker.position.x, p.walker.position.z));
      expect(p.island.walkMap.gateMaskAt(p.walker.position.x, p.walker.position.z)).toBe(0);
    }
    key('keyup', ' ');
    key('keyup', 'w');
    expect(maxR).toBeLessThanOrEqual(SANCTUARY_RADIUS + 1.5);
    expect(bumps.every((b) => b.station === 1)).toBe(true);
    expect(engine.getMegaWorldQa().gates[0].built).toBe(false);
  }, 20_000);

  const tapSky = (goal: THREE.Vector3, travel = 0, back = false) => {
    const { renderer, camera, scene } = priv();
    scene.updateMatrixWorld(true);
    camera.updateMatrixWorld(true);
    const canvas = renderer.domElement;
    // jsdom has no pointer capture. Keep OrbitControls' actual drag listeners enabled.
    canvas.setPointerCapture = vi.fn();
    canvas.releasePointerCapture = vi.fn();
    Object.defineProperty(canvas, 'clientHeight', { configurable: true, value: 720 });
    vi.spyOn(canvas, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 1280, 720));
    const v = goal.clone().project(camera);
    const x = (1 + v.x) * 640, y = (1 - v.y) * 360;
    const send = (type: string, offset: number) => canvas.dispatchEvent(Object.assign(
      new MouseEvent(type, { clientX: x + offset, clientY: y, button: 0 }), { pointerId: 1, pointerType: 'mouse' }));
    send('pointerdown', back ? 0 : -travel);
    if (back) send('pointermove', travel);
    send('pointerup', 0);
  };
  const banana = () => {
    const { island } = priv();
    const { x, z } = zoneById(island, 'banana-pad-0');
    return new THREE.Vector3(x, island.walkMap.baseHeight(x, z), z);
  };

  it('clips a sealed Banana Lab tap to Gate #3, waits on dry ground and opens Math once tapped', () => {
    const { walker: w, island, pets } = priv();
    const pip = pets.find(p => p.id === 'pip')!;
    sync([]);
    engine.warpHome();
    engine.resetCameraView();
    step(75);
    const goal = banana();
    expect(w.map.lockedGateAt(goal.x, goal.z)).toBe(3);
    expect(w.map.route(w.position, goal)).toHaveLength(0);
    tapSky(goal);
    expect(w.skyState).toBe('hopping');
    expect(w.blockedStationId).toBe(3);
    const gate = island.playground.pedestals[2];
    expect(w.skyMarker).toEqual(gate.position);
    for (let i = 0; i < 400 && w.skyState === 'hopping'; i++) {
      step(1, 40);
      expect(w.map.terrainHeight(w.position.x, w.position.z)).toBeGreaterThan(VOID_Y);
      expect(w.map.lockedGateAt(w.position.x, w.position.z)).toBe(0);
    }
    expect(w.skyState).toBe('waiting-at-gate');
    const stop = w.position.clone();
    step(30, 40);
    expect(w.position).toEqual(stop);
    expect(stop.distanceTo(gate.position)).toBeLessThan(2.6);
    expect(w.heading).toBeCloseTo(Math.atan2(gate.position.x - stop.x, gate.position.z - stop.z));
    expect(pip.root.position.distanceTo(stop)).toBeLessThan(2.1);
    expect(pip.bodyPivot.position.y).toBe(0);
    expect(waitChime).toHaveBeenCalledOnce();
    const prompt = host.querySelector<HTMLButtonElement>('.walk-prompt')!;
    expect(prompt.hidden).toBe(false);
    expect(prompt.textContent).toBe('Gate #3 · Tap to open Math');
    selected.length = 0;
    prompt.click();
    expect(selected).toEqual([3]);
    engine.warpHome();
    expect(prompt.hidden).toBe(true);
    engine.toggleExplore();
    step(75);
  });

  it('intercepts the first unfinished Crown span without sending Violet to a radial pedestal', () => {
    const { walker: w } = priv();
    sync([1, 2]);
    step(120);
    engine.resetCameraView();
    step(75);
    const goal = new THREE.Vector3(0, w.map.baseHeight(0, -68), -68);
    expect(w.map.gateMaskAt(goal.x, goal.z)).toBe(GATE_ALL);
    expect(w.hopTo(goal)).toBe(true);
    step(300, 50);
    expect(w.skyState).toBe('waiting-at-gate');
    expect(w.blockedStationId).toBe(3);
    expect(w.position.z).toBeGreaterThan(-44);
    expect(w.position.z).toBeLessThan(-43);
    expect(host.querySelector('.walk-prompt')?.textContent).toBe('Crown Bridge · Finish remaining stations!');
    engine.warpHome();
    engine.toggleExplore();
    sync([]);
    step(75);
  });

  it('completing Station N materialises Bridge N, lifts Biome N, drops its Sky-Crate + Yard toy and wakes its 3D toy', () => {
    const p = priv();
    const map = p.island.walkMap;
    const prompt = host.querySelector<HTMLButtonElement>('.walk-prompt')!;
    const toyOf = (kind: string, id: string): { kind: string; id: string; note: number } | undefined =>
      played.find((e) => e.kind === kind && e.id === id);

    for (let station = 1; station <= 5; station++) {
      const done = Array.from({ length: station }, (_, k) => k + 1);
      sync(done);
      step(70); // the 0.5s span snap

      const qa = engine.getMegaWorldQa();
      qa.gates.forEach((g, i) => {
        expect(g.built, `gate ${i + 1} at ${station}/5`).toBe(i < station);
        expect(g.label).toBe(`${i < station ? 'Replay' : 'Unlock'} Bridge #${i + 1} · ${BRIDGE_GATE_NAMES[i]}`);
      });
      expect(map.solid).toEqual([1, 2, 3, 4, 5].map((s) => s <= station));
      // Bridge N popped out of its astral outline on the shared span mesh (same slot as Rainbow span N)
      const pop = p.island.progression.uniforms.spanPop.value;
      for (let i = 0; i < 5; i++) expect(pop[i]).toBeCloseTo(i < station ? 1 : 0, 3);
      expect(qa.biomes.find((b) => b.station === station)!.open).toBe(true);
      expect(qa.biomes.find((b) => b.station === null)!.open).toBe(station === 5);

      // Rewards: this station's Sky-Crate is on the plaza and its toy stands in Pip's Yard
      expect(engine.getSkyCrates().map((c) => c.arena).sort()).toEqual(done);
      expect(engine.getQaSceneSnapshot().yardToys).toEqual(STATION_YARD_TOYS.filter((t) => done.includes(t.arenaIndex)).map((t) => t.id));

      // Violet can now cross Bridge N on foot...
      const br = ARCHIPELAGO_ANCHORS.bridges[station - 1];
      const landing = new THREE.Vector3(br.end.x, map.height(br.end.x, br.end.z), br.end.z);
      expect(landing.y).toBeGreaterThan(VOID_Y);
      expect(map.route(ARCHIPELAGO_ANCHORS.spawn, landing).length).toBeGreaterThan(0);

      // ...and the pedestal stays usable to replay the homework
      const gate = p.island.playground.pedestals[station - 1];
      p.walker.relocate(standNear(p.island, gate.position, 1.6, 2.4));
      step(6);
      expect(prompt.textContent).toBe(`E  ·  Replay Bridge #${station} · ${BRIDGE_GATE_NAMES[station - 1]}`);
      selected.length = 0;
      key('keydown', 'e');
      expect(selected).toEqual([station]);

      played.length = 0;
      if (station === 1) {
        // Poké-Peak Spark Geyser
        p.walker.relocate(standable(p.island, zoneById(p.island, 'spark-geyser')));
        let apex = 0;
        for (let f = 0; f < 50; f++) {
          step(1);
          apex = Math.max(apex, p.walker.lift);
        }
        expect(toyOf('geyser', 'spark-geyser')).toBeDefined();
        expect(apex).toBeGreaterThan(3);
      } else if (station === 2) {
        // Pony Cloudsdale Sky-Ring Glide Challenge: W + Space off the overlook
        const overlook = GLIDE_LEDGES[0];
        p.walker.relocate(new THREE.Vector3(overlook.x, map.height(overlook.x, overlook.z), overlook.z));
        p.yaw = Math.atan2(-overlook.dx, -overlook.dz);
        key('keydown', 'w');
        key('keydown', ' ');
        let boosted = 0;
        for (let f = 0; f < 420; f++) {
          step(1);
          const v = engine.getMegaWorldQa().violet;
          if (v.boost > 0) boosted = Math.max(boosted, v.speedScale);
        }
        key('keyup', ' ');
        key('keyup', 'w');
        const ringNotes = played.filter((e) => e.kind === 'ring').map((e) => e.note);
        expect(played.filter((e) => e.kind === 'ring').map((e) => e.id)).toEqual(['sky-ring-0', 'sky-ring-1', 'sky-ring-2', 'sky-ring-3', 'sky-ring-4']);
        expect(ringNotes).toEqual([0, 1, 2, 3, 4]);
        for (let i = 1; i < ringNotes.length; i++) expect(playgroundPitch(ringNotes[i])).toBeGreaterThan(playgroundPitch(ringNotes[i - 1]));
        expect(boosted, 'Sky-Ring glide boost').toBeGreaterThanOrEqual(1.2);
      } else if (station === 3) {
        // Minion Banana-Piano chime tiles
        for (const k of [0, 3, 7]) {
          p.walker.relocate(standable(p.island, zoneById(p.island, `banana-key-${k}`)));
          step(3);
          expect(toyOf('piano', `banana-key-${k}`), `Banana-Piano key ${k}`).toMatchObject({ note: k });
        }
      } else if (station === 4) {
        // Ghibli Frozen Pond ice-skating boost
        const pond = zoneById(p.island, 'frozen-pond');
        p.walker.relocate(new THREE.Vector3(pond.x, map.height(pond.x, pond.z), pond.z));
        key('keydown', 'w');
        step(12);
        key('keyup', 'w');
        expect(toyOf('ice', 'frozen-pond')).toBeDefined();
        expect(engine.getMegaWorldQa().violet).toMatchObject({ skating: true, speedScale: pond.power });
      } else {
        // Candy-Cat Parade Bell: Pip gets the zoomies
        expect(engine.getQaSceneSnapshot().living?.pipZoomies).toBe(false);
        p.walker.relocate(standable(p.island, zoneById(p.island, 'parade-bell')));
        step(3);
        expect(toyOf('bell', 'parade-bell')).toBeDefined();
        expect(engine.getQaSceneSnapshot().living?.pipZoomies).toBe(true);
      }
      p.walker.relocate(ARCHIPELAGO_ANCHORS.spawn.clone());
      step(4);
    }
    expect(engine.getProgressionSnapshot().vaultUnlocked).toBe(true);
  }, 20_000);

  it('holds <= 80 combined draw batches at crowned 5/5 Ultra 4K with every playground, the outer ring, Sky-Crates, Wardrobe, Pip\'s Yard and the 1P viewmodel', () => {
    const p = priv();
    sync([1, 2, 3, 4, 5], true);
    p.walker.relocate(ARCHIPELAGO_ANCHORS.spawn.clone());
    step(220); // let any zoomies / crate drops settle

    // Character-centred chunk streaming is intact on the bigger world
    engine.setRenderDistance(4);
    step(4);
    const t4 = engine.getTelemetry();
    engine.setRenderDistance(8);
    step(4);
    const t8 = engine.getTelemetry();
    engine.setRenderDistance(16);
    step(6);
    const t3p = engine.getTelemetry();
    expect(t4.visibleChunks / t4.totalChunks).toBeLessThanOrEqual(0.35);
    expect(t8.visibleChunks).toBeGreaterThan(t4.visibleChunks);
    expect(t3p.visibleChunks).toBeGreaterThan(t8.visibleChunks);
    expect(t3p.visibleChunks).toBe(t3p.totalChunks);

    expect(t3p.tier).toBe('ultra-4k');
    expect(t3p.gear).toBe('explore-3p');
    expect(engine.getSkyCrates()).toHaveLength(5);
    expect(engine.getQaSceneSnapshot().yardToys).toEqual(STATION_YARD_TOYS.map((t) => t.id));
    expect(engine.getMegaWorldQa().biomes.every((b) => b.open)).toBe(true);
    expect(t3p.batchCount).toBe(sceneBatches);
    expect(t3p.batchCount).toBeLessThanOrEqual(80);

    engine.togglePerspective();
    step(10);
    const t1p = engine.getTelemetry();
    expect(t1p.gear).toBe('explore-1p');
    expect(t1p.batchCount).toBe(sceneBatches);
    expect(t1p.batchCount).toBeLessThanOrEqual(80);
    engine.togglePerspective();
    step(10);

    key('keydown', 'm');
    step(70);
    const sky = engine.getTelemetry();
    expect(sky.gear).toBe('gods-eye');
    expect(sky.visibleChunks).toBe(sky.totalChunks);
    expect(sky.batchCount).toBe(sceneBatches);
    expect(sky.batchCount).toBeLessThanOrEqual(80);
    const goal = banana();
    tapSky(goal, 5);
    step(12, 42);
    expect(p.walker.skyState).toBe('hopping');
    expect(p.particles.some(particle => particle.color === 0xffdf80)).toBe(true);
    const matrix = new THREE.Matrix4();
    const ring = new THREE.Vector3();
    let pixels = 0;
    for (let i = 0; i < p.particleMesh.count; i++) {
      p.particleMesh.getMatrixAt(i, matrix);
      ring.setFromMatrixPosition(matrix);
      if (Math.abs(ring.y - goal.y - 0.4) < 0.01 && ring.distanceTo(goal) < 3) pixels++;
    }
    expect(pixels).toBeGreaterThanOrEqual(20);
    expect(engine.getTelemetry().batchCount).toBe(sky.batchCount);
    expect(sceneBatches).toBe(sky.batchCount);
    console.info(`[Sky hop] crowned Ultra 4K 5/5 with ring and landing sparkles = ${sceneBatches} batches`);
    const before = p.walker.position.clone();
    key('keydown', 'm');
    step(70);
    expect(p.walker.skyState).toBe('idle');
    expect(p.walker.position.distanceTo(before)).toBeLessThan(0.1);
    expect(engine.getTelemetry().gear).toBe('explore-3p');

    console.info(
      `[v5.0 Chunks 16u] total=${t3p.totalChunks} | Near 4x=${t4.visibleChunks} (${((t4.visibleChunks / t4.totalChunks) * 100).toFixed(1)}%) | ` +
        `Mid 8x=${t8.visibleChunks} | Far 16x=${t3p.visibleChunks}`,
    );
    console.info(
      `[v5.0 Batches] Crowned 5/5 Ultra 4K: explore-3p=${t3p.batchCount} | explore-1p=${t1p.batchCount} | Sky-Map=${sky.batchCount} (ceiling <= 80) | ` +
        `instances=${t3p.instanceCount}`,
    );
  }, 20_000);

  it('requires travel below 6px, reroutes in stride and lands on the unlocked tile', () => {
    const { walker: w, pets } = priv();
    sync([1, 2, 3, 4, 5], true);
    engine.resetCameraView();
    engine.warpHome();
    step(100);
    const goal = banana();
    tapSky(goal, 6);
    tapSky(goal, 15, true);
    expect(w.skyState).toBe('idle');
    tapSky(goal, 5);
    step(5, 40);
    expect(w.skyState).toBe('hopping');
    expect(engine.getTelemetry().violet!.y).toBeGreaterThan(w.position.y + 1);
    const mid = w.position.clone();
    const bridge = priv().island.playground.pedestals[2];
    const deck = bridge.bridgeStart.clone().lerp(bridge.bridgeEnd, 0.5);
    deck.y = w.map.height(deck.x, deck.z);
    tapSky(deck);
    expect(w.position).toEqual(mid);
    expect(w.skyMarker!.distanceTo(deck)).toBeLessThan(0.3);
    key('keydown', 'ArrowUp');
    expect(w.skyState).toBe('idle');
    expect(w.lift).toBe(0);
    tapSky(goal);
    step(80, 50);
    const pet = pets.find(p => p.id === 'pip')!;
    expect(pet.root.position.distanceTo(w.position)).toBeLessThan(3.5);
    expect(pet.root.position.distanceTo(w.spawn)).toBeGreaterThan(10);
    step(430, 50);
    expect(w.skyState).toBe('idle');
    expect(w.position.distanceTo(goal)).toBeLessThan(0.3);
    expect(w.lift).toBe(0);
  }, 20_000);
});
