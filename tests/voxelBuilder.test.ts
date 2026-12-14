// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { MAX_MASONRY_VOXELS, VOXEL_UNIT, VoxelBuilder } from '../src/world/voxelBuilder';
import { buildFrostcrystalIsland } from '../src/world/frostcrystalIsland';

describe('VoxelBuilder & Frostcrystal Island Spec', () => {
  it('greedy-merges identical boxes while capping masonry stone runs <= 0.75u', () => {
    const vb = new VoxelBuilder();
    // 8 voxels long non-masonry snow bar (2.0u) -> merges into 1 box!
    vb.addBox(0, 0, 0, 2.0, 0.25, 0.25, 0xf4f1ff, { material: 'matte', masonry: false });
    // 8 voxels long masonry stone bar (2.0u) -> capped at <= 0.75u (3 voxels max per merged span)
    vb.addBox(0, 1.0, 0, 2.0, 0.25, 0.25, 0x523b7a, { material: 'matte', masonry: true });

    const merged = vb.computeMergedBoxes();
    const snowBoxes = merged.filter((b) => !b.masonry);
    const masonryBoxes = merged.filter((b) => b.masonry);

    expect(snowBoxes).toHaveLength(1);
    expect(snowBoxes[0].sx).toBeCloseTo(2.0);

    expect(masonryBoxes.length).toBeGreaterThanOrEqual(3);
    for (const mb of masonryBoxes) {
      expect(mb.sx).toBeLessThanOrEqual(MAX_MASONRY_VOXELS * VOXEL_UNIT + 1e-6);
      expect(mb.sy).toBeLessThanOrEqual(MAX_MASONRY_VOXELS * VOXEL_UNIT + 1e-6);
      expect(mb.sz).toBeLessThanOrEqual(MAX_MASONRY_VOXELS * VOXEL_UNIT + 1e-6);
    }
  });

  it('mandates deterministic palette & buffer reset on every build() call', () => {
    const vb = new VoxelBuilder();
    const populate = () => {
      vb.addCylinderStep(0, 0, 0, 1.5, 0.5, 0xc4b5fd, { material: 'matte', detail: 'hero' });
      vb.addVoxel(0, 0.75, 0, 0xfbbf24, { material: 'gold', detail: 'micro' });
    };

    populate();
    expect(vb.getRawVoxelCount()).toBeGreaterThan(0);
    expect(vb.getPaletteSize()).toBe(2);
    const run1 = vb.build('run-1');

    // Immediately after build(), internal cell & palette buffers MUST be empty
    expect(vb.getRawVoxelCount()).toBe(0);
    expect(vb.getPaletteSize()).toBe(0);

    populate();
    const run2 = vb.build('run-2');

    expect(run1.instanceCount).toBe(run2.instanceCount);
    expect(run1.heroCount).toBe(run2.heroCount);
    expect(run1.microCount).toBe(run2.microCount);
    expect(run1.batchCount).toBe(run2.batchCount);
  });

  it('builds Frostcrystal Island cleanly under the <= 80 batch ceiling with complete IslandSpec contract', () => {
    const island = buildFrostcrystalIsland();
    expect(island.landmarks).toHaveLength(6); // Beacon (0) + Arenas 1..5
    expect(island.petPads).toHaveLength(6);
    expect(island.waterfalls).toHaveLength(2);
    expect(island.clockHands.hourPivot).toBeDefined();
    expect(island.clockHands.minutePivot).toBeDefined();
    expect(island.easelCanvasRef.mesh).toBeDefined();
    expect(island.crownGroup).toBeDefined();
    expect(Object.keys(island.decorGroups).sort()).toEqual([
      'aurora_arch',
      'lanterns',
      'snowman_trio',
      'wishing_fountain',
    ]);

    expect(island.telemetry.instanceCount).toBeGreaterThan(50);
    expect(island.telemetry.heroCount).toBeGreaterThan(0);
    expect(island.telemetry.batchCount).toBeLessThanOrEqual(80);
    expect(island.telemetry.pointLightCount).toBeLessThanOrEqual(10);

    island.dispose();
  });
});
