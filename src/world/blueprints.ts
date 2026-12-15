/**
 * Builder's Wing — Guided Ghost Blueprints (pure model, no Three.js).
 *
 * A blueprint is a small list of target cells on the 12×12×8 Build Terrace. In Build Mode the
 * unfilled cells glow as translucent hologram cubes; placing ANY block into a glowing slot snaps
 * it into the blueprint's colour. Filling every slot completes the blueprint once: a sparkle
 * fanfare, a permanent badge in Path A state and a one-time +15 Gem Builder Bonus.
 * "Free Build" keeps the original sandbox exactly as it was (no holograms, no snapping).
 */
import {
  BLUEPRINT_IDS,
  BUILD_GRID_X,
  BUILD_GRID_Y,
  BUILD_GRID_Z,
  isBlueprintId,
  type BlueprintId,
  type BuildBlockType,
  type BuildPlanId,
  type PlacedBlock,
} from '../state/storage';

export { BLUEPRINT_IDS, isBlueprintId, type BlueprintId, type BuildPlanId };
export const BUILD_PLAN_IDS: readonly BuildPlanId[] = ['free', ...BLUEPRINT_IDS];

/** One-time Gem Builder Bonus per completed blueprint. */
export const BLUEPRINT_GEM_BONUS = 15;

export interface BlueprintSpec {
  id: BlueprintId;
  label: string;
  /** Short label for the compact picker pill. */
  short: string;
  slots: readonly PlacedBlock[];
}

const cell = (x: number, y: number, z: number, type: BuildBlockType): PlacedBlock => ({ x, y, z, type });

/** Pip's Snow-Fort (18): frosted ice + lavender walls around a fairy-lantern doorway. */
function snowFort(): PlacedBlock[] {
  const out: PlacedBlock[] = [];
  // Ground ring: back wall, two side walls, two front corners (doorway left open at x = 5, 6)
  for (let x = 4; x <= 7; x++) out.push(cell(x, 0, 4, x % 2 === 0 ? 'crystal_glass' : 'amethyst'));
  for (const z of [5, 6]) {
    out.push(cell(4, 0, z, z === 5 ? 'amethyst' : 'crystal_glass'));
    out.push(cell(7, 0, z, z === 5 ? 'crystal_glass' : 'amethyst'));
  }
  out.push(cell(4, 0, 7, 'crystal_glass'), cell(7, 0, 7, 'crystal_glass'));
  // Battlement row: lavender back wall + corner towers
  for (let x = 4; x <= 7; x++) out.push(cell(x, 1, 4, 'amethyst'));
  out.push(cell(4, 1, 7, 'amethyst'), cell(7, 1, 7, 'amethyst'));
  // Fairy-lantern lintel glowing over the doorway
  out.push(cell(5, 1, 7, 'fairy_lantern'), cell(6, 1, 7, 'fairy_lantern'));
  return out;
}

/** Crystal Pet House (22): rose walls, amethyst upper course, crystal skylight + heart gables. */
function crystalPetHouse(): PlacedBlock[] {
  const out: PlacedBlock[] = [];
  const ring = (y: number, type: BuildBlockType): void => {
    for (let x = 4; x <= 7; x++) {
      out.push(cell(x, y, 4, type));
      if (x !== 5) out.push(cell(x, y, 6, type)); // pet door at x = 5 on the front wall
    }
    out.push(cell(4, y, 5, type), cell(7, y, 5, type));
  };
  ring(0, 'rose_glow');
  ring(1, 'amethyst');
  // Roof: two pink-heart gables holding a 2-block crystal skylight
  out.push(cell(4, 2, 5, 'pink_heart'), cell(7, 2, 5, 'pink_heart'));
  out.push(cell(5, 2, 5, 'crystal_glass'), cell(6, 2, 5, 'crystal_glass'));
  return out;
}

/** Rainbow Heart Arch (20): two rainbow pillars, a prism lintel and a heart on top. */
function rainbowHeartArch(): PlacedBlock[] {
  const out: PlacedBlock[] = [];
  const z = 6;
  const pillarL: BuildBlockType[] = ['pink_heart', 'rose_glow', 'starlight_gold'];
  const pillarR: BuildBlockType[] = ['crystal_glass', 'snow_pine', 'amethyst'];
  for (let y = 0; y < 3; y++) {
    out.push(cell(3, y, z, pillarL[y]));
    out.push(cell(8, y, z, pillarR[y]));
  }
  const prism: BuildBlockType[] = ['pink_heart', 'rose_glow', 'starlight_gold', 'snow_pine', 'crystal_glass', 'amethyst'];
  prism.forEach((type, i) => out.push(cell(3 + i, 3, z, type)));
  // Heart: tip, body, two lobes
  out.push(cell(5, 4, z, 'pink_heart'), cell(6, 4, z, 'pink_heart'));
  for (let x = 4; x <= 7; x++) out.push(cell(x, 5, z, x === 4 || x === 7 ? 'rose_glow' : 'pink_heart'));
  out.push(cell(4, 6, z, 'pink_heart'), cell(7, 6, z, 'pink_heart'));
  return out;
}

export const BLUEPRINTS: Readonly<Record<BlueprintId, BlueprintSpec>> = {
  snow_fort: { id: 'snow_fort', label: "Pip's Snow-Fort", short: 'Snow-Fort', slots: snowFort() },
  crystal_pet_house: { id: 'crystal_pet_house', label: 'Crystal Pet House', short: 'Pet House', slots: crystalPetHouse() },
  rainbow_heart_arch: { id: 'rainbow_heart_arch', label: 'Rainbow Heart Arch', short: 'Heart Arch', slots: rainbowHeartArch() },
};


export function getBlueprint(plan: BuildPlanId): BlueprintSpec | null {
  return plan === 'free' ? null : BLUEPRINTS[plan];
}

const key = (b: { x: number; y: number; z: number }): string => `${b.x},${b.y},${b.z}`;

/** The blueprint slot at a cell (null in Free Build or off-blueprint). */
export function blueprintSlotAt(plan: BuildPlanId, pos: { x: number; y: number; z: number }): PlacedBlock | null {
  const bp = getBlueprint(plan);
  if (!bp) return null;
  return bp.slots.find((s) => s.x === pos.x && s.y === pos.y && s.z === pos.z) ?? null;
}

export interface BlueprintProgress {
  filled: number;
  total: number;
  complete: boolean;
}

/** A slot counts as filled once any block occupies its cell (placements snap to the slot colour). */
export function blueprintProgress(plan: BuildPlanId, placed: readonly PlacedBlock[]): BlueprintProgress | null {
  const bp = getBlueprint(plan);
  if (!bp) return null;
  const occupied = new Set(placed.map(key));
  const filled = bp.slots.reduce((n, s) => n + (occupied.has(key(s)) ? 1 : 0), 0);
  return { filled, total: bp.slots.length, complete: filled === bp.slots.length };
}

/** Hologram target cubes still waiting to be filled. */
export function unfilledBlueprintSlots(plan: BuildPlanId, placed: readonly PlacedBlock[]): PlacedBlock[] {
  const bp = getBlueprint(plan);
  if (!bp) return [];
  const occupied = new Set(placed.map(key));
  return bp.slots.filter((s) => !occupied.has(key(s))).map((s) => ({ ...s }));
}

/** ASMR snap: placing into a glowing slot adopts the blueprint's colour; elsewhere keeps her pick. */
export function resolvePlacementType(
  plan: BuildPlanId,
  pos: { x: number; y: number; z: number },
  selected: BuildBlockType,
): { type: BuildBlockType; snapped: boolean } {
  const slot = blueprintSlotAt(plan, pos);
  return slot ? { type: slot.type, snapped: true } : { type: selected, snapped: false };
}

/** A hologram can be tapped directly when it rests on the deck or touches a placed block. */
export function isSlotSupported(slot: { x: number; y: number; z: number }, placed: readonly PlacedBlock[]): boolean {
  if (slot.y === 0) return true;
  const occupied = new Set(placed.map(key));
  const n = [
    [0, -1, 0], [1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1], [0, 1, 0],
  ];
  return n.some(([dx, dy, dz]) => occupied.has(`${slot.x + dx},${slot.y + dy},${slot.z + dz}`));
}

export interface BlueprintPlaceOutcome {
  snapped: boolean;
  /** True exactly when this placement filled the final slot. */
  justCompleted: boolean;
  /** True when the one-time +15 Gem Builder Bonus should be awarded now. */
  awardBonus: boolean;
  progress: BlueprintProgress | null;
}

/** Evaluates a successful placement against the active blueprint. */
export function evaluateBlueprintPlacement(
  plan: BuildPlanId,
  before: readonly PlacedBlock[],
  after: readonly PlacedBlock[],
  pos: { x: number; y: number; z: number },
  completedIds: readonly string[],
): BlueprintPlaceOutcome {
  const prev = blueprintProgress(plan, before);
  const next = blueprintProgress(plan, after);
  const snapped = blueprintSlotAt(plan, pos) !== null;
  const justCompleted = Boolean(prev && next && !prev.complete && next.complete);
  return {
    snapped,
    justCompleted,
    awardBonus: justCompleted && plan !== 'free' && !completedIds.includes(plan),
    progress: next,
  };
}

/** Sanity guard used by tests: every slot is inside the terrace and unique. */
export function validateBlueprint(bp: BlueprintSpec): boolean {
  const seen = new Set<string>();
  return bp.slots.every((s) => {
    const k = key(s);
    const ok =
      !seen.has(k) && s.x >= 0 && s.x < BUILD_GRID_X && s.y >= 0 && s.y < BUILD_GRID_Y && s.z >= 0 && s.z < BUILD_GRID_Z;
    seen.add(k);
    return ok;
  });
}
