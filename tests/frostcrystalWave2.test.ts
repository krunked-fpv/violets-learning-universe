// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { buildFrostcrystalIsland } from '../src/world/frostcrystalIsland';

const PET_IDS = ['clover', 'luna', 'mochi', 'pip', 'sparkle', 'waddles'];
const DECOR_IDS = ['aurora_arch', 'lanterns', 'snowman_trio', 'wishing_fountain'];
const LANDMARK_IDS = ['beacon', 'anvil-forge', 'frost-clock', 'number-quarry', 'insect-dome', 'cozy-cabin'];

describe('Wave 2 Frostcrystal archipelago budgets', () => {
  it('Ultra 4K sculpt lands inside the flagship instance, batch and light budgets', () => {
    const island = buildFrostcrystalIsland(undefined, { lod: 'ultra' });
    const t = island.telemetry;
    expect(island.lod).toBe('ultra');
    // Track A hollow-shell 1.0u multi-island archipelago + crisp 0.25u hero voxels
    expect(t.instanceCount).toBeGreaterThanOrEqual(40_000);
    expect(t.instanceCount).toBeLessThanOrEqual(115_000);
    expect(t.heroCount).toBeGreaterThanOrEqual(3_500);
    expect(t.microCount).toBeGreaterThanOrEqual(35_000);
    expect(t.heroCount + t.microCount).toBe(t.instanceCount);
    expect(t.batchCount).toBeLessThanOrEqual(80);
    expect(t.pointLightCount).toBeLessThanOrEqual(10);
    island.dispose();
  });

  it('Tablet Cozy keeps the same world at a lean LOD pass', () => {
    const ultra = buildFrostcrystalIsland(undefined, { lod: 'ultra' });
    const island = buildFrostcrystalIsland(undefined, { lod: 'cozy' });
    const t = island.telemetry;
    expect(island.lod).toBe('cozy');
    expect(t.instanceCount).toBeGreaterThanOrEqual(12_000);
    expect(t.instanceCount).toBeLessThanOrEqual(32_000);
    expect(t.instanceCount).toBeLessThan(ultra.telemetry.instanceCount * 0.65);
    expect(t.batchCount).toBeLessThanOrEqual(80);
    expect(t.pointLightCount).toBeLessThanOrEqual(10);
    ultra.dispose();
    // Same landmarks, pets, decor, waterfalls, islets and easel as the flagship tier
    expect(island.landmarks.map((l) => l.id)).toEqual(LANDMARK_IDS);
    expect(island.petPads.map((p) => p.petId).sort()).toEqual(PET_IDS);
    expect(Object.keys(island.decorGroups).sort()).toEqual(DECOR_IDS);
    expect(island.waterfalls).toHaveLength(2);
    expect(island.satellites).toHaveLength(4);
    expect(island.easelCanvasRef.mesh).toBeDefined();
    island.dispose();
  });

  it('preserves Wave 1 landmark ids, arena indices and tappable hitboxes', () => {
    const island = buildFrostcrystalIsland();
    expect(island.landmarks.map((l) => l.id)).toEqual(LANDMARK_IDS);
    island.landmarks.forEach((lm, i) => {
      expect(lm.arenaIndex).toBe(i);
      expect(lm.hitCollider.userData.arenaIndex).toBe(i);
      expect(lm.spireEmissiveMeshRef.userData.arenaIndex).toBe(i);
    });
    expect(island.petPads.map((p) => p.petId).sort()).toEqual(PET_IDS);
    island.dispose();
  });

  it('verifies the pet patrol graph is flat, dry, connected and unobstructed in both tiers', () => {
    for (const lod of ['ultra', 'cozy'] as const) {
      const island = buildFrostcrystalIsland(undefined, { lod });
      const { nodes, edges, verified, issues } = island.patrolGraph;
      expect(issues).toEqual([]);
      expect(verified).toBe(true);
      // Every waypoint stands on real ground at the height the island reports for it
      for (const n of nodes) {
        expect(island.walkHeightAt(n.x, n.z)).toBeCloseTo(n.y, 5);
      }
      // Undirected graph is one connected component, so no pet can strand itself
      const seen = new Set<number>([0]);
      const queue = [0];
      while (queue.length > 0) {
        const cur = queue.pop() as number;
        for (const [a, b] of edges) {
          const next = a === cur ? b : b === cur ? a : -1;
          if (next >= 0 && !seen.has(next)) {
            seen.add(next);
            queue.push(next);
          }
        }
      }
      expect(seen.size).toBe(nodes.length);
      // Pets start on patrol waypoints
      for (const pad of island.petPads) {
        expect(nodes.some((n) => n.x === pad.position.x && n.z === pad.position.z)).toBe(true);
      }
      island.dispose();
    }
  });

  it('rebuilds deterministically and exposes the living-world hooks the engine drives', () => {
    const a = buildFrostcrystalIsland(undefined, { lod: 'ultra' });
    const b = buildFrostcrystalIsland(undefined, { lod: 'ultra' });
    expect(b.telemetry).toEqual(a.telemetry);
    expect(a.satellites.map((s) => s.id)).toEqual(['lantern-shrine', 'twin-spire', 'telescope', 'stepping-arch']);
    expect(a.toys.map((t) => t.id).sort()).toEqual(['cocoa_cart', 'snowman_trio', 'star_mailbox', 'wishing_fountain']);
    // v5.2: the dollhouse roof cutaway is gone; six real walk-in interiors and the choppable decor replace it
    expect('cabinCutaway' in a).toBe(false);
    expect(a.interiors.map((z) => z.id)).toEqual(['poke-center', 'sky-cottage', 'banana-lab', 'spirit-hollow', 'candy-bakery', 'throne-hall']);
    for (const room of a.interiors) {
      expect(room.door.width, room.id).toBeGreaterThanOrEqual(2.5);
      expect(room.door.height, room.id).toBeGreaterThanOrEqual(3.25);
      expect(room.ceilY - room.floorY, room.id).toBeGreaterThanOrEqual(4.5);
    }
    expect(a.choppables.map((c) => c.id)).toEqual(b.choppables.map((c) => c.id));
    expect(a.choppables.length).toBeGreaterThan(100);
    expect(a.cascades.length).toBeGreaterThanOrEqual(2);
    expect(a.fx.splashRings.length).toBeGreaterThan(0);
    expect(a.lights.length + 1).toBe(a.telemetry.pointLightCount);
    a.dispose();
    b.dispose();
  });
});
