import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  INTERIOR_ZONES,
  buildFrostcrystalIsland,
  type FrostcrystalIslandSpec,
} from '../src/world/frostcrystalIsland';
import { CHOP_REGROW_SECONDS, HarvestField, type ChopProp } from '../src/world/harvest';
import { clampCameraToInterior, insideInterior, interiorAt, type InteriorZone } from '../src/world/livingWorld';
import { Walker, WalkMap } from '../src/world/violetWalk';
import type { ChoppableSpec } from '../src/world/voxelBuilder';

const VOID_Y = -100;
type Island = FrostcrystalIslandSpec;

/** A point 3u outside the doorway, on the biome's own ground. */
const doorstep = (zone: InteriorZone, out = 3): { x: number; z: number } => ({
  x: zone.door.x + zone.door.nx * out,
  z: zone.door.z + zone.door.nz * out,
});

/** A choppable with open ground on all four sides (so walk tests are about the trunk, nothing else). */
function openProp(island: Island, kind: ChoppableSpec['kind']): ChoppableSpec {
  const map = island.walkMap;
  const found = island.choppables.find((c) =>
    c.kind === kind && c.cells.length > 0 && Math.hypot(c.x, c.z) < 28 &&
    [[0, 2], [0, -2], [2, 0], [-2, 0], [1.5, 1.5], [-1.5, -1.5], [0, 3], [0, -3]].every(([dx, dz]) => map.height(c.x + dx, c.z + dz) > VOID_Y));
  if (!found) throw new Error(`no open ${kind} in the Sanctuary`);
  return found;
}

// One Ultra and one Cozy island are shared by the whole file (each build is ~1s of sculpting)
const lods = ['ultra', 'cozy'] as const;
const worlds: Partial<Record<(typeof lods)[number], Island>> = {};

beforeAll(() => {
  for (const lod of lods) worlds[lod] = buildFrostcrystalIsland('', { lod });
}, 60_000);

afterAll(() => {
  for (const island of Object.values(worlds)) island.dispose();
});

describe('v5.2 — six walk-in biome interiors', () => {

  it('defines INTERIOR_ZONES for all six outer biomes with open doorways and tall ceilings', () => {
    expect(INTERIOR_ZONES.map((z) => z.id)).toEqual([
      'poke-center', 'sky-cottage', 'banana-lab', 'spirit-hollow', 'candy-bakery', 'throne-hall',
    ]);
    expect(INTERIOR_ZONES.map((z) => z.biome)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(INTERIOR_ZONES.map((z) => z.prop.label)).toEqual([
      'Crystal Healing Station', 'Rainbow Prism Loom', 'Silly Lab Button',
      'Spirit Lantern Bell', 'Bakery Service Bell', 'Frostcrystal Crown Showcase',
    ]);
    for (const zone of INTERIOR_ZONES) {
      expect(zone.door.width, `${zone.id} doorway width`).toBeGreaterThanOrEqual(2.5);
      expect(zone.door.height, `${zone.id} doorway height`).toBeGreaterThanOrEqual(3.25);
      expect(zone.ceilY - zone.floorY, `${zone.id} ceiling`).toBeGreaterThanOrEqual(4.5);
      expect(zone.maxX - zone.minX, `${zone.id} width`).toBeGreaterThanOrEqual(6);
      expect(zone.maxZ - zone.minZ, `${zone.id} depth`).toBeGreaterThanOrEqual(6);
      expect(Math.hypot(zone.door.nx, zone.door.nz)).toBeCloseTo(1, 6);
      // The interactive prop stands inside its own room
      expect(insideInterior(zone, zone.prop), `${zone.id} prop inside`).toBe(true);
    }
    expect(worlds.ultra!.interiors).toBe(INTERIOR_ZONES);
  });

  for (const lod of lods) {
    it(`${lod}: every interior is sealed behind its Bridge Gate, then walkable through its open doorway`, () => {
      const island = worlds[lod]!;
      const map = island.walkMap;
      const report: string[] = [];
      for (const zone of INTERIOR_ZONES) {
        const cx = (zone.minX + zone.maxX) / 2;
        const cz = (zone.minZ + zone.maxZ) / 2;
        const out = doorstep(zone);

        // Fresh 0/5: the room is real ground behind the biome's wind barrier
        map.solid.fill(false);
        expect(map.baseHeight(out.x, out.z), `${zone.id} doorstep is real ground`).toBeGreaterThan(VOID_Y);
        expect(map.height(out.x, out.z), `${zone.id} sealed doorstep`).toBeLessThan(VOID_Y);
        expect(map.lockedGateAt(out.x, out.z), `${zone.id} gate`).toBeGreaterThan(0);

        // Unlocked: one continuous WalkMap floor from the doorstep, through the doorway, into the room
        map.solid.fill(true);
        const start = new THREE.Vector3(out.x, map.height(out.x, out.z), out.z);
        expect(start.y, `${zone.id} open doorstep`).toBeGreaterThan(VOID_Y);
        // Stand in front of the prop, a step towards the room centre
        const goalXZ = { x: zone.prop.x + Math.sign(cx - zone.prop.x) * 1.5, z: zone.prop.z + Math.sign(cz - zone.prop.z) * 1.5 };
        const goal = new THREE.Vector3(goalXZ.x, map.height(goalXZ.x, goalXZ.z), goalXZ.z);
        expect(goal.y, `${zone.id} floor in front of ${zone.prop.id}`).toBeCloseTo(zone.floorY, 6);

        const walker = new Walker(map, start);
        expect(walker.walkTo(goal), `${zone.id}: route doorstep -> room`).toBe(true);
        let entered = false;
        let maxStep = 0;
        let prevY = walker.position.y;
        for (let i = 0; i < 60 * 40; i++) {
          walker.step(1 / 60, 0, 0, false);
          maxStep = Math.max(maxStep, Math.abs(walker.position.y - prevY));
          prevY = walker.position.y;
          if (interiorAt(INTERIOR_ZONES, walker.position.x, walker.position.z) === zone) entered = true;
          if (!walker.moving && Math.hypot(walker.position.x - goal.x, walker.position.z - goal.z) < 0.05) break;
        }
        expect(entered, `${zone.id}: walked in through the doorway`).toBe(true);
        expect(Math.hypot(walker.position.x - goal.x, walker.position.z - goal.z), `${zone.id}: reached the prop`).toBeLessThan(0.1);
        expect(maxStep, `${zone.id}: continuous floor (no step above one course)`).toBeLessThanOrEqual(0.2501);
        expect(Math.hypot(walker.position.x - zone.prop.x, walker.position.z - zone.prop.z)).toBeLessThan(2.6);

        // The doorway itself is open floor at least 2 walk cells wide
        const tx = -zone.door.nz;
        const tz = zone.door.nx;
        for (const side of [-0.6, 0, 0.6]) {
          const h = map.height(zone.door.x + tx * side - zone.door.nx * 0.25, zone.door.z + tz * side - zone.door.nz * 0.25);
          expect(h, `${zone.id} doorway slot ${side}`).toBeCloseTo(zone.floorY, 6);
        }
        // Walls are solid everywhere else: a ring just outside the room box is never walkable off the door
        let leaks = 0;
        for (let t = 0; t <= 1; t += 0.02) {
          const ring: [number, number][] = [
            [zone.minX + (zone.maxX - zone.minX) * t, zone.minZ - 0.25],
            [zone.minX + (zone.maxX - zone.minX) * t, zone.maxZ + 0.25],
            [zone.minX - 0.25, zone.minZ + (zone.maxZ - zone.minZ) * t],
            [zone.maxX + 0.25, zone.minZ + (zone.maxZ - zone.minZ) * t],
          ];
          for (const [x, z] of ring) {
            const along = Math.abs((x - zone.door.x) * tx + (z - zone.door.z) * tz);
            const onDoorWall = Math.abs((x - zone.door.x) * zone.door.nx + (z - zone.door.z) * zone.door.nz) < 0.5;
            if (onDoorWall && along < zone.door.width / 2) continue;
            if (map.height(x, z) > VOID_Y) leaks++;
          }
        }
        expect(leaks, `${zone.id}: wall leaks`).toBe(0);

        let cells = 0;
        for (let x = zone.minX + 0.25; x < zone.maxX; x += 0.5) {
          for (let z = zone.minZ + 0.25; z < zone.maxZ; z += 0.5) if (map.height(x, z) > VOID_Y) cells++;
        }
        expect(cells, `${zone.id}: roomy walkable floor`).toBeGreaterThanOrEqual(60);
        report.push(`${zone.id} floor=${cells} cells (${(cells * 0.25).toFixed(1)}u²)`);
      }
      map.solid.fill(false);
      console.info(`[v5.2 Interiors ${lod}] ${report.join(' | ')} | instances=${island.telemetry.instanceCount} islandBatches=${island.telemetry.batchCount}`);
    }, 30_000);
  }

  it('3rd-person chase camera is pulled inside the room box (never behind a wall or above the roof)', () => {
    for (const zone of INTERIOR_ZONES) {
      const head = new THREE.Vector3((zone.minX + zone.maxX) / 2, zone.floorY + 1.6, (zone.minZ + zone.maxZ) / 2);
      for (let a = 0; a < 16; a++) {
        for (const pitch of [-0.2, 0.3, 0.7, 1.0]) {
          for (const dist of [2.5, 6.96, 13.2]) {
            const yaw = (a / 16) * Math.PI * 2;
            const free = new THREE.Vector3(
              head.x + Math.sin(yaw) * Math.cos(pitch) * dist,
              head.y + Math.sin(pitch) * dist,
              head.z + Math.cos(yaw) * Math.cos(pitch) * dist,
            );
            const cam = clampCameraToInterior(zone, head, free);
            expect(insideInterior(zone, cam), `${zone.id} yaw=${a} pitch=${pitch} dist=${dist}`).toBe(true);
            expect(cam.y).toBeLessThan(zone.ceilY);
            // Still on the original boom: the pull-in never swings the view sideways
            const boom = free.clone().sub(head).normalize();
            const pulled = cam.clone().sub(head);
            if (pulled.length() > 1e-3) expect(pulled.normalize().dot(boom)).toBeGreaterThan(0.999);
          }
        }
      }
      // A camera already inside the room is left exactly where it is (smooth, no jump)
      const near = head.clone().add(new THREE.Vector3(0.5, 0.4, 0.5));
      expect(clampCameraToInterior(zone, head, near).distanceTo(near)).toBeLessThan(1e-9);
    }
  });
});

describe('v5.2 — wall-slide and choppable decorative props', () => {
  let island: Island;
  let cozy: Island;

  beforeAll(() => {
    island = worlds.ultra!;
    cozy = worlds.cozy!;
  });

  it('registers every decorative pine, boulder cluster and snow-bush as a tagged choppable', () => {
    const kinds = (w: Island, kind: string): number => w.choppables.filter((c) => c.kind === kind).length;
    expect(kinds(island, 'tree')).toBeGreaterThan(30);
    expect(kinds(island, 'bush')).toBeGreaterThan(5);
    expect(kinds(island, 'rock')).toBeGreaterThan(2);
    expect(kinds(cozy, 'tree')).toBeGreaterThan(10);
    expect(kinds(cozy, 'bush')).toBeGreaterThan(5);
    const ids = new Set(island.choppables.map((c) => c.id));
    expect(ids.size).toBe(island.choppables.length);
    for (const c of island.choppables) {
      expect(c.boxes.length, `prop ${c.id} has voxels`).toBeGreaterThan(0);
      // Core landmarks, buildings and Pip's Yard are never choppable: no prop sits in an interior or the yard
      expect(interiorAt(INTERIOR_ZONES, c.x, c.z, 1)).toBeUndefined();
    }
    console.info(`[v5.2 Choppables] ultra trees=${kinds(island, 'tree')} rocks=${kinds(island, 'rock')} bushes=${kinds(island, 'bush')} | cozy trees=${kinds(cozy, 'tree')} bushes=${kinds(cozy, 'bush')}`);
  });

  it('keeps every pine canopy >= 2.25u above the ground (branches never snag in 1P or 3P)', () => {
    let lowest = Infinity;
    for (const world of [island, cozy]) {
      for (const tree of world.choppables.filter((c) => c.kind === 'tree')) {
        for (const box of tree.boxes) {
          const reach = Math.max(Math.abs(box.cx - tree.x) + box.sx / 2, Math.abs(box.cz - tree.z) + box.sz / 2);
          if (reach <= 0.55) continue; // the bole and its root flare
          lowest = Math.min(lowest, box.cy - box.sy / 2 - tree.y);
        }
      }
    }
    expect(lowest).toBeGreaterThanOrEqual(2.25 - 1e-6);
  });

  it('slides past a Frozen Pond lantern, unlocked Plaza post and the Sanctuary bush/pine notch', () => {
    const pass = (map: WalkMap, x: number, z: number, dx: number, frames: number) => {
      const w = new Walker(map, new THREE.Vector3(x, map.height(x, z), z));
      expect(w.position.y).toBeGreaterThan(VOID_Y);
      let slides = 0, stalled = 0;
      for (let i = 0; i < frames; i++) {
        w.step(1 / 60, dx, -1, false);
        if (w.sliding) slides++;
        if (!w.moving) stalled++;
      }
      expect(slides).toBeGreaterThan(0);
      expect(stalled).toBe(0);
      expect(w.position.z).toBeLessThan(z - 3.4);
    };
    for (const world of [island, cozy]) {
      const map = world.walkMap;
      const gates = map.solid.slice();
      try {
        map.solid.fill(true);
        expect(map.obstacleAt(-60.75, 57.25)).toBe(true);
        pass(map, -60.5, 60.25, 0.1, 64);
        world.setGarlandPosts(true);
        expect(map.obstacleAt(5.25, 2.25)).toBe(true);
        pass(map, 5.25, 4.25, 0.1, 64);
      } finally {
        world.setGarlandPosts(false);
        map.solid = gates;
      }
      expect(map.obstacleAt(5.25, 2.25)).toBe(false);
    }
    const map = island.walkMap;
    expect(map.height(24.75, -3.25)).toBeLessThan(VOID_Y);
    pass(map, 24.75, -1.75, 0.07, 88);
    const bush = island.choppables.find(p => p.kind === 'bush' && p.x === 23.875 && p.z === -4.125)!;
    map.setObstacle(bush.cells, false);
    try {
      expect(map.height(24.75, -3.25)).toBeGreaterThan(VOID_Y);
    } finally {
      map.setObstacle(bush.cells, true);
    }
  });

  it('refuses an airborne one-way drop into a small pocket below the step limit', () => {
    const map = new WalkMap((x, z) => x < 0 ? 1.25 : x < 3 && Math.abs(z) < 1.5 ? 0 : -999);
    const w = new Walker(map, new THREE.Vector3(-1, 1.25, 0));
    expect(map.height(0.25, 0)).toBe(0);
    w.jump();
    for (let i = 0; i < 80; i++) w.step(1 / 60, 1, 0, true);
    expect(w.position.x).toBeLessThan(0);
    expect(w.position.y).toBe(1.25);
  });

  it('counts only continuous held input, latches while idle and clears after 0.4u of progress', () => {
    const map = new WalkMap(x => x >= 0.5 ? -999 : 0);
    const w = new Walker(map, new THREE.Vector3(-0.03, 0, 0));
    const hold = (n: number, dx: number) => {
      for (let i = 0; i < n; i++) w.step(1 / 60, dx, 0, false);
    };
    hold(160, 1);
    hold(1, 0);
    hold(179, 1);
    expect(w.stuck).toBe(false);
    hold(1, 1);
    expect(w.stuck).toBe(true);
    hold(120, 0);
    hold(5, -1); // 0.383u
    expect(w.stuck).toBe(true);
    hold(1, -1);
    expect(w.stuck).toBe(false);
    hold(180, -1);
    expect(w.stuck).toBe(false);
  });

  it('slides Violet round a trunk instead of dead-stopping (head-on and diagonal)', () => {
    const tree = openProp(island, 'tree');
    const map = island.walkMap;
    expect(map.height(tree.x, tree.z), 'the trunk blocks its own cell').toBeLessThan(VOID_Y);
    expect(map.obstacleAt(tree.x, tree.z)).toBe(true);

    // Head-on: straight north into the bole
    const south = new THREE.Vector3(tree.x + 0.05, map.height(tree.x + 0.05, tree.z + 2.5), tree.z + 2.5);
    const walker = new Walker(map, south);
    let slid = false;
    for (let i = 0; i < 60 * 3; i++) {
      walker.step(1 / 60, 0, -1, false);
      slid = slid || walker.sliding;
    }
    expect(slid, 'head-on bump deflects').toBe(true);
    expect(walker.position.z, 'she is past the trunk').toBeLessThan(tree.z - 1.5);

    // Diagonal: X and Z resolve independently, so she keeps gliding along and round it
    const corner = new THREE.Vector3(tree.x - 1.6, map.height(tree.x - 1.6, tree.z + 2.2), tree.z + 2.2);
    const diag = new Walker(map, corner);
    let stalled = 0;
    for (let i = 0; i < 60 * 3; i++) {
      const before = diag.position.clone();
      diag.step(1 / 60, 0.7, -1, false);
      if (diag.position.distanceTo(before) < 1e-4) stalled++;
    }
    expect(stalled, 'never dead-stops against the trunk').toBeLessThan(6);
    expect(diag.position.z).toBeLessThan(tree.z - 1.5);
    expect(diag.position.x).toBeGreaterThan(tree.x);

    // A real wall is still a wall: Pip's Yard fence and room walls do not teleport her through
    const zone = INTERIOR_ZONES[4];
    map.solid.fill(true);
    const wallX = zone.minX + 2;
    const outside = new THREE.Vector3(wallX, map.height(wallX, zone.minZ - 3), zone.minZ - 3);
    const bumper = new Walker(map, outside);
    for (let i = 0; i < 60 * 4; i++) bumper.step(1 / 60, 0, 1, false);
    expect(bumper.position.z, 'the café back wall holds').toBeLessThan(zone.minZ - 0.5);
    map.solid.fill(false);
  });

  it('chops a tree in 2-3 hits, drops +2..+4 blocks (no Gems), clears its WalkMap cells and regrows after ~60s', () => {
    // The shared Cozy island: every cell this test opens is closed again when the tree regrows
    const world = cozy;
    {
      const map = world.walkMap;
      const field = new HarvestField();
      field.setProps(world.choppables);
      expect(field.props.length).toBe(world.choppables.length);
      for (const p of field.props) {
        expect(p.hitsToBreak).toBeGreaterThanOrEqual(2);
        expect(p.hitsToBreak).toBeLessThanOrEqual(3);
        expect(p.loot.blocks.length).toBeGreaterThanOrEqual(2);
        expect(p.loot.blocks.length).toBeLessThanOrEqual(4);
        expect(p.loot.gems, 'chopping never mints Gems').toBe(0);
      }
      const site = openProp(world, 'tree');
      const prop = field.props.find((p) => p.id === site.id) as ChopProp;

      // The reticle / tap ray finds the trunk
      const eye = new THREE.Vector3(prop.base.x, prop.base.y + 1.2, prop.base.z + 2.5);
      const ray = new THREE.Ray(eye, new THREE.Vector3(0, -0.05, -1).normalize());
      expect(field.pickProp(ray, 4.25)).toBe(prop);

      let hits = 0;
      let result = field.strikeProp(prop);
      hits++;
      expect(result.broke).toBe(false);
      expect(prop.flash).toBe(1);
      expect(prop.live, 'a struck prop wobbles in the shared pool').toBe(true);
      expect(field.shards.length, 'splinters reuse the shard pool').toBeGreaterThan(0);
      while (!result.broke && hits < 5) {
        result = field.strikeProp(prop);
        hits++;
      }
      expect(hits).toBe(prop.hitsToBreak);
      expect(result.blocks).toBe(prop.loot.blocks.length);
      expect(prop.cooldown).toBe(CHOP_REGROW_SECONDS);
      expect(field.pickProp(ray, 4.25), 'a stump cannot be chopped again').toBeUndefined();

      // The engine clears the cells the moment it breaks: she walks straight through the stump
      expect(map.height(prop.base.x, prop.base.z)).toBeLessThan(VOID_Y);
      map.setObstacle(prop.cells, false);
      expect(map.height(prop.base.x, prop.base.z)).toBeGreaterThan(VOID_Y);
      const walker = new Walker(map, new THREE.Vector3(prop.base.x, map.height(prop.base.x, prop.base.z + 2), prop.base.z + 2));
      let maxDrift = 0;
      for (let i = 0; i < 60; i++) {
        walker.step(1 / 60, 0, -1, false);
        maxDrift = Math.max(maxDrift, Math.abs(walker.position.x - prop.base.x));
      }
      expect(walker.position.z, 'walked through the chopped trunk cell').toBeLessThan(prop.base.z - 1.5);
      expect(maxDrift, 'dead straight: nothing left to slide round').toBeLessThan(1e-6);

      // Loot lands in her pack as building blocks only
      const collected: { blocks: number; gems: number }[] = [];
      const pack = new THREE.Vector3(prop.base.x, prop.base.y + 1, prop.base.z + 1);
      for (let i = 0; i < 120; i++) field.advance(1 / 60, pack, (loot) => collected.push({ blocks: loot.blocks.length, gems: loot.gems }));
      expect(collected).toEqual([{ blocks: prop.loot.blocks.length, gems: 0 }]);

      // ~60s later it would regrow, but never around Violet's ankles
      const onStump = { x: prop.base.x, z: prop.base.z };
      for (let t = 0; t < CHOP_REGROW_SECONDS + 2; t += 0.25) field.advance(0.25, pack, () => undefined, onStump);
      expect(prop.cooldown, 'waits while she stands on the trunk cell').toBeGreaterThan(0);
      expect(map.height(prop.base.x, prop.base.z)).toBeGreaterThan(VOID_Y);

      const away = { x: prop.base.x + 6, z: prop.base.z + 6 };
      let regrown = false;
      for (let t = 0; t < 2 && !regrown; t += 0.25) {
        field.advance(0.25, pack, () => undefined, away);
        if (field.regrown.includes(prop)) {
          regrown = true;
          map.setObstacle(prop.cells, true);
        }
      }
      expect(regrown).toBe(true);
      expect(prop.cooldown).toBe(0);
      expect(prop.hits).toBe(0);
      expect(map.height(prop.base.x, prop.base.z), 'collision restored on regrow').toBeLessThan(VOID_Y);
      for (let t = 0; t < 3; t += 0.1) field.advance(0.1, pack, () => undefined, away);
      expect(prop.growth).toBe(1);
      expect(prop.live, 'settles back into the static island batch').toBe(false);
      expect(field.pickProp(ray, 4.25)).toBe(prop);
    }
  }, 30_000);

  it('hides and restores a prop inside the shared instanced buckets (0 extra draw batches)', () => {
    const tree = openProp(island, 'tree');
    const batches = island.telemetry.batchCount;
    const meshes = [...island.heroMeshes, ...island.microMeshes];
    const countZero = (): number => {
      let zero = 0;
      for (const mesh of meshes) {
        const a = mesh.instanceMatrix.array as Float32Array;
        for (let i = 0; i < mesh.count; i++) if (a[i * 16] === 0 && a[i * 16 + 5] === 0 && a[i * 16 + 10] === 0) zero++;
      }
      return zero;
    };
    const before = countZero();
    expect(island.setChoppableHidden(tree.id, true)).toBe(true);
    expect(countZero() - before).toBe(tree.boxes.length);
    expect(island.setChoppableHidden(tree.id, true), 'idempotent').toBe(false);
    expect(island.setChoppableHidden(tree.id, false)).toBe(true);
    expect(countZero()).toBe(before);
    expect(meshes.length).toBeLessThanOrEqual(batches);
    expect(island.setChoppableHidden(999_999, true), 'unknown tags are ignored').toBe(false);
  });
});
