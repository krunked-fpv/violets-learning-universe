import { describe, expect, it } from 'vitest';
import { PerspectiveCamera } from 'three';
import type { ShopCompanionId, ShopDecorId } from '../src/state/storage';
import { MONUMENT_IDS, type MonumentId } from '../src/weeks/types';
import {
  BIOME_TREASURE_ACCENTS,
  HEART_TREE_PALETTE,
  MONUMENT_BOX_BUDGET,
  MONUMENT_FOOTPRINT_RADIUS,
  MONUMENT_GLOW_BUDGET,
  SNOWMAN_PALETTE,
  TROPHY_MEMORY_LAYER_H,
  createRecordingPen,
  drawBiomeTreasure,
  drawRingLinkGlow,
  drawShopCompanion,
  drawShopDecor,
  drawShoreGate,
  drawTrophyPedestal,
  drawWeeklyMonument,
  monumentSignature,
  trophyWalkSeats,
  trophyWalkSlot,
  trophyWalkStacks,
  type RecordingPen,
} from '../src/world/weeklyMonuments';

const camera = new PerspectiveCamera(70, 16 / 9, 0.1, 200);
const SITE = { x: 12, y: 3, z: -7 };
const TIMES = [0, 0.37, 1.9, 4.25, 13.7, 61.2];

const lights = (pen: RecordingPen): number => pen.glows.length + pen.beams.length;

function monument(id: MonumentId, stage: number, t = 0, opts?: { claimable?: boolean; flash?: number }): RecordingPen {
  const pen = createRecordingPen();
  drawWeeklyMonument(pen, id, stage, SITE, t, camera, opts);
  return pen;
}

/** Max box / glow+beam counts of a draw call over several animation times. */
function peak(draw: (pen: RecordingPen, t: number) => void): { boxes: number; lights: number } {
  let boxes = 0, lit = 0;
  for (const t of TIMES) {
    const pen = createRecordingPen();
    draw(pen, t);
    boxes = Math.max(boxes, pen.boxes.length);
    lit = Math.max(lit, lights(pen));
    for (const b of pen.boxes) {
      expect([b.x, b.y, b.z, b.w, b.h, b.d, b.roll, b.yaw, b.light].every(Number.isFinite)).toBe(true);
    }
  }
  return { boxes, lights: lit };
}

describe('weekly monuments', () => {
  for (const id of MONUMENT_IDS) {
    it(`${id}: grows strictly with each stage and stays within budgets`, () => {
      let prev = -1;
      for (let stage = 0; stage <= 4; stage++) {
        const count = monument(id, stage).boxes.length;
        expect(count).toBeGreaterThan(prev);
        prev = count;
        for (const t of TIMES) {
          for (const opts of [undefined, { claimable: true, flash: 1 }]) {
            const pen = monument(id, stage, t, opts);
            expect(pen.boxes.length).toBe(count); // counts never depend on t or flash
            expect(pen.boxes.length).toBeLessThanOrEqual(MONUMENT_BOX_BUDGET);
            expect(lights(pen)).toBeLessThanOrEqual(MONUMENT_GLOW_BUDGET);
          }
        }
      }
    });

    it(`${id}: stays on its plinth footprint and reaches 5–7u tall at the Finale`, () => {
      for (const t of TIMES) {
        const pen = monument(id, 4, t);
        for (const b of pen.boxes) {
          expect(Math.hypot(b.x - SITE.x, b.z - SITE.z)).toBeLessThanOrEqual(MONUMENT_FOOTPRINT_RADIUS + 0.15);
          expect(b.y).toBeGreaterThanOrEqual(SITE.y);
        }
        const top = Math.max(...pen.boxes.map(b => b.y + b.h / 2)) - SITE.y;
        expect(top).toBeGreaterThan(5);
        expect(top).toBeLessThan(7);
      }
    });
  }

  it('clamps stage to 0..4 and floors non-integers', () => {
    for (const id of MONUMENT_IDS) {
      expect(monument(id, -3).boxes.length).toBe(monument(id, 0).boxes.length);
      expect(monument(id, 9).boxes.length).toBe(monument(id, 4).boxes.length);
      expect(monument(id, 2.9).boxes.length).toBe(monument(id, 2).boxes.length);
      expect(monument(id, Number.NaN).boxes.length).toBe(monument(id, 0).boxes.length);
    }
  });

  it('claimable adds a golden beam + glow; flash brightens', () => {
    const plain = monument('glitter-snowman', 2, 1);
    const claim = monument('glitter-snowman', 2, 1, { claimable: true });
    expect(claim.beams.length).toBe(plain.beams.length + 1);
    expect(claim.glows.length).toBe(plain.glows.length + 1);
    const flashed = monument('glitter-snowman', 2, 1, { flash: 1 });
    const sum = (p: RecordingPen): number => p.boxes.reduce((s, b) => s + b.light, 0);
    expect(sum(flashed)).toBeGreaterThan(sum(plain) * 1.5);
  });

  it('monumentSignature is deterministic and distinct for all 10 (id, stage) pairs', () => {
    const sigs = new Set<string>();
    for (const id of MONUMENT_IDS) {
      for (let stage = 0; stage <= 4; stage++) {
        const sig = monumentSignature(id, stage);
        expect(monumentSignature(id, stage)).toBe(sig);
        sigs.add(sig);
      }
    }
    expect(sigs.size).toBe(10);
  });

  it('the two monuments share only the plinth: no common colours beyond stone and white', () => {
    const colours = (id: MonumentId): Set<number> => new Set(monument(id, 4).boxes.map(b => b.hex));
    const tree = colours('frostcrystal-heart-tree'), snow = colours('glitter-snowman');
    const shared = [...tree].filter(c => snow.has(c));
    expect(shared.every(c => c === 0x8b87a3 || c === 0xb9b5d0 || c === 0xffffff)).toBe(true);
  });

  it('Finale heart-tree carries its golden heart-crystal; snowman its top-hat + star band', () => {
    const has = (pen: RecordingPen, hex: number): boolean => pen.boxes.some(b => b.hex === hex);
    const tree3 = monument('frostcrystal-heart-tree', 3), tree4 = monument('frostcrystal-heart-tree', 4);
    expect(has(tree3, HEART_TREE_PALETTE.heartGold)).toBe(false);
    expect(has(tree4, HEART_TREE_PALETTE.heartGold)).toBe(true);
    expect(has(tree4, HEART_TREE_PALETTE.heartCore)).toBe(true);
    const snow3 = monument('glitter-snowman', 3), snow4 = monument('glitter-snowman', 4);
    for (const hex of [SNOWMAN_PALETTE.hat, SNOWMAN_PALETTE.starBand, SNOWMAN_PALETTE.lanternGlow]) {
      expect(has(snow3, hex)).toBe(false);
      expect(has(snow4, hex)).toBe(true);
    }
    // The heart hovers above the canopy
    const heartY = Math.min(...tree4.boxes.filter(b => b.hex === HEART_TREE_PALETTE.heartGold).map(b => b.y));
    const canopyTop = Math.max(...tree3.boxes.map(b => b.y));
    expect(heartY).toBeGreaterThan(canopyTop);
  });
});

describe('trophy walk', () => {
  it('seats: max 12, spaced >= 1.1, radius ~4, never on the plaza (-x) side', () => {
    expect(trophyWalkSeats(-2, SITE)).toHaveLength(0);
    expect(trophyWalkSeats(5, SITE)).toHaveLength(5);
    expect(trophyWalkSeats(40, SITE)).toHaveLength(12);
    const seats = trophyWalkSeats(12, SITE);
    for (const s of seats) {
      const dx = s.x - SITE.x, dz = s.z - SITE.z;
      expect(Math.hypot(dx, dz)).toBeCloseTo(4.0, 5);
      const fromWest = Math.abs(Math.atan2(dz, -dx)); // 0 when due west
      expect(fromWest).toBeGreaterThan(Math.PI / 3);
      // yaw turns local +z toward the monument
      expect(Math.sin(s.yaw) * -dx + Math.cos(s.yaw) * -dz).toBeCloseTo(4.0, 5);
    }
    for (let i = 0; i < seats.length; i++) {
      for (let j = i + 1; j < seats.length; j++) {
        expect(Math.hypot(seats[i].x - seats[j].x, seats[i].z - seats[j].z)).toBeGreaterThanOrEqual(1.1);
      }
    }
    // Seats are stable as the collection grows
    expect(trophyWalkSeats(3, SITE)).toEqual(seats.slice(0, 3));
    expect(trophyWalkSeats(12, SITE)).toEqual(seats);
  });

  it('trophy 13+ stacks onto the seats as memory layers: every trophy keeps a voxel in the world', () => {
    expect(trophyWalkSlot(0)).toEqual({ seat: 0, tier: 0 });
    expect(trophyWalkSlot(11)).toEqual({ seat: 11, tier: 0 });
    expect(trophyWalkSlot(12)).toEqual({ seat: 0, tier: 1 });
    expect(trophyWalkSlot(52)).toEqual({ seat: 4, tier: 4 });
    expect(trophyWalkStacks(0)).toEqual([]);
    expect(trophyWalkStacks(3)).toEqual([[0], [1], [2]]);
    const stacks = trophyWalkStacks(53);
    expect(stacks).toHaveLength(12);
    expect(stacks.flat().sort((a, b) => a - b)).toEqual(Array.from({ length: 53 }, (_, i) => i));
    expect(stacks[0]).toEqual([0, 12, 24, 36, 48]);

    // Each earlier trophy adds exactly one memory-layer box and lifts the miniature
    const single = createRecordingPen();
    drawTrophyPedestal(single, 'glitter-snowman', 0, 0, 0, 0, 0, camera);
    const stacked = createRecordingPen();
    drawTrophyPedestal(stacked, 'glitter-snowman', 0, 0, 0, 0, 0, camera, 0, ['frostcrystal-heart-tree', 'glitter-snowman']);
    expect(stacked.boxes.length).toBe(single.boxes.length + 2);
    expect(stacked.glows.length).toBe(single.glows.length);
    const hatY = (pen: RecordingPen): number => Math.max(...pen.boxes.filter(b => b.hex === SNOWMAN_PALETTE.hat).map(b => b.y));
    expect(hatY(stacked) - hatY(single)).toBeCloseTo(2 * TROPHY_MEMORY_LAYER_H, 5);
  });

  it('pedestal miniatures differ per monument and respect budgets', () => {
    const draw = (id: MonumentId) => (pen: RecordingPen, t: number) => drawTrophyPedestal(pen, id, 1, 2, 3, 0.4, t, camera, t % 1);
    for (const id of MONUMENT_IDS) {
      const p = peak(draw(id));
      expect(p.boxes).toBeLessThanOrEqual(28);
      expect(p.lights).toBeLessThanOrEqual(2);
    }
    const colours = (id: MonumentId): string => {
      const pen = createRecordingPen();
      drawTrophyPedestal(pen, id, 0, 0, 0, 0, 0, camera);
      return pen.boxes.map(b => b.hex).join(',');
    };
    expect(colours('frostcrystal-heart-tree')).not.toBe(colours('glitter-snowman'));
    const tree = createRecordingPen();
    drawTrophyPedestal(tree, 'frostcrystal-heart-tree', 0, 0, 0, 0, 0, camera);
    expect(tree.boxes.some(b => b.hex === HEART_TREE_PALETTE.heartGold)).toBe(true);
    const snow = createRecordingPen();
    drawTrophyPedestal(snow, 'glitter-snowman', 0, 0, 0, 0, 0, camera);
    expect(snow.boxes.some(b => b.hex === SNOWMAN_PALETTE.hat)).toBe(true);
  });
});

describe('archipelago + shop sculpts', () => {
  it('biome treasure: 5 distinct accents, <= 26 boxes, <= 3 glow/beam', () => {
    expect(new Set(BIOME_TREASURE_ACCENTS).size).toBe(5);
    for (let island = 1; island <= 5; island++) {
      const p = peak((pen, t) => drawBiomeTreasure(pen, island, 0, 1, 0, t, camera));
      expect(p.boxes).toBeLessThanOrEqual(26);
      expect(p.lights).toBeLessThanOrEqual(3);
      const pen = createRecordingPen();
      drawBiomeTreasure(pen, island, 0, 1, 0, 0, camera);
      expect(pen.beams[0].color).toBe(BIOME_TREASURE_ACCENTS[island - 1]);
    }
  });

  it('shore gate: <= 20 boxes, <= 4 glows, posts span the width across the heading', () => {
    for (const [ux, uz] of [[1, 0], [0, -1], [0.6, 0.8], [0, 0]]) {
      const p = peak((pen, t) => drawShoreGate(pen, 5, 0, 5, ux, uz, 2.4, t, camera));
      expect(p.boxes).toBeLessThanOrEqual(20);
      expect(p.lights).toBeLessThanOrEqual(4);
    }
    const pen = createRecordingPen();
    drawShoreGate(pen, 0, 0, 0, 1, 0, 2.4, 0, camera);
    const posts = pen.boxes.filter(b => b.h > 2.2);
    expect(posts).toHaveLength(2);
    expect(Math.abs(posts[0].z - posts[1].z)).toBeCloseTo(2.4, 5); // heading +x → posts spread along z
    expect(Math.abs(posts[0].x - posts[1].x)).toBeLessThan(1e-6);
  });

  it('ring-link glow: <= 8 motes, all between a and b', () => {
    for (const t of TIMES) {
      const pen = createRecordingPen();
      drawRingLinkGlow(pen, 0, 1, 0, 10, 1, 4, t, camera, 0xc084fc);
      expect(pen.glows.length).toBeLessThanOrEqual(8);
      expect(pen.boxes.length).toBe(0);
      for (const g of pen.glows) {
        expect(g.x).toBeGreaterThanOrEqual(0);
        expect(g.x).toBeLessThanOrEqual(10);
      }
    }
  });

  it('shop decor: each <= 60 boxes, <= 4 glows, and all three differ', () => {
    const ids: ShopDecorId[] = ['glow_mushroom_ring', 'crystal_harp', 'snowflake_windmill'];
    const counts = ids.map(id => {
      const p = peak((pen, t) => drawShopDecor(pen, id, 2, 0, 2, t, camera));
      expect(p.boxes).toBeLessThanOrEqual(60);
      expect(p.lights).toBeLessThanOrEqual(4);
      return p.boxes;
    });
    expect(new Set(counts).size).toBe(3);
  });

  it('snowflake windmill sails turn with t', () => {
    const at = (t: number): string => {
      const pen = createRecordingPen();
      drawShopDecor(pen, 'snowflake_windmill', 0, 0, 0, t, camera);
      return pen.boxes.map(b => b.roll.toFixed(3)).join(',');
    };
    expect(at(0)).not.toBe(at(1));
  });

  it('shop companions: each <= 45 boxes, <= 2 glows, cheer makes them hop', () => {
    const ids: ShopCompanionId[] = ['mittens', 'nova'];
    for (const id of ids) {
      for (const cheer of [0, 0.5, 1]) {
        const p = peak((pen, t) => drawShopCompanion(pen, id, 0, 0, 0, 1.2, t, cheer, camera));
        expect(p.boxes).toBeLessThanOrEqual(45);
        expect(p.lights).toBeLessThanOrEqual(2);
      }
      const low = (cheer: number): number => {
        const pen = createRecordingPen();
        drawShopCompanion(pen, id, 0, 0, 0, 0, 0.2, cheer, camera);
        return Math.min(...pen.boxes.map(b => b.y - b.h / 2));
      };
      expect(low(0)).toBeGreaterThanOrEqual(-0.02); // stands on the ground
      expect(low(1)).toBeGreaterThan(low(0) + 0.1); // happy hop
    }
    const colours = (id: ShopCompanionId): string => {
      const pen = createRecordingPen();
      drawShopCompanion(pen, id, 0, 0, 0, 0, 0, 0, camera);
      return [...new Set(pen.boxes.map(b => b.hex))].sort().join(',');
    };
    expect(colours('mittens')).not.toBe(colours('nova'));
  });
});
