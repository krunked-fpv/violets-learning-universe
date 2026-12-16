import * as THREE from 'three';
import {
  CROWN_BLOCKS,
  BUILD_GRID_X,
  GRID_MARGIN,
  inBuildBounds,
  getYardStations,
  isPrismMaterial,
  BUILD_GRID_Z,
  MAX_PLACED_BLOCKS,
  type BuildBlockType,
  type PlacedBlock,
  type UniverseState,
} from '../state/storage';
import { VoxelBuilder, buildPropMesh, voxelSharedUniforms } from './voxelBuilder';
import { isSlotSupported } from './blueprints';

/** Max Ghost Blueprint hologram cubes shown at once (every blueprint has <= 22 slots). */
export const MAX_HOLOGRAM_SLOTS = 32;
/** Max automatic station toy blocks materialized inside Pip's Yard (5 stations -> 40 blocks). */
export const MAX_AUTO_TOY_BLOCKS = 48;

export interface StationYardToySpec {
  readonly arenaIndex: 1 | 2 | 3 | 4 | 5;
  readonly id: string;
  readonly label: string;
  readonly blocks: readonly PlacedBlock[];
}

/**
 * Automatic Station Toy Drops inside Pip's Yard.
 * Placed along the cozy outer garden corners (outside the central 0..11 x 0..11 blueprint zone
 * and clear of all four perimeter gates) so completing any homework station (1-5) gives
 * Violet & Pip an instant, interactive 3D reward with zero menu fussing.
 */
export const STATION_YARD_TOYS: readonly StationYardToySpec[] = [
  {
    arenaIndex: 1,
    id: 'crackling-hearth',
    label: 'Crackling Hearth',
    blocks: [{ x: -3, y: 0, z: -2, type: 'crackling_hearth', grid: 'meadow' }],
  },
  {
    arenaIndex: 2,
    id: 'cozy-pet-bed',
    label: 'Cozy Pet Bed',
    blocks: [{ x: -1, y: 0, z: -2, type: 'cozy_pet_bed', grid: 'meadow' }],
  },
  {
    arenaIndex: 3,
    id: 'star-bounce-trampoline',
    label: 'Star-Bounce Trampoline',
    blocks: [{ x: 13, y: 0, z: -1, type: 'star_bounce', grid: 'meadow' }],
  },
  {
    arenaIndex: 4,
    id: 'chime-garden-path',
    label: 'Musical Chime Garden',
    blocks: [
      { x: 13, y: 0, z: 2, type: 'chime_note', grid: 'meadow' },
      { x: 13, y: 0, z: 3, type: 'chime_note', grid: 'meadow' },
      { x: 13, y: 0, z: 4, type: 'chime_note', grid: 'meadow' },
      { x: 13, y: 0, z: 5, type: 'chime_note', grid: 'meadow' },
    ],
  },
  {
    arenaIndex: 5,
    id: 'pips-snow-fort-clubhouse',
    label: "Pip's Snow-Fort Clubhouse",
    blocks: [
      // Base walls in SE garden corner (open 2-cell west doorway at x = 13, z = 12..13 facing into Pip's Yard)
      { x: 13, y: 0, z: 11, type: 'snow_pine', grid: 'meadow' },
      { x: 14, y: 0, z: 11, type: 'crystal_glass', grid: 'meadow' },
      { x: 15, y: 0, z: 11, type: 'snow_pine', grid: 'meadow' },
      { x: 15, y: 0, z: 12, type: 'crystal_glass', grid: 'meadow' },
      { x: 15, y: 0, z: 13, type: 'crystal_glass', grid: 'meadow' },
      { x: 13, y: 0, z: 14, type: 'snow_pine', grid: 'meadow' },
      { x: 14, y: 0, z: 14, type: 'crystal_glass', grid: 'meadow' },
      { x: 15, y: 0, z: 14, type: 'snow_pine', grid: 'meadow' },
      // Tall corner pillars (y = 1..3) so the roof at y = 4 clears Violet's 1.91u body with 2.0u headroom
      { x: 13, y: 1, z: 11, type: 'amethyst', grid: 'meadow' },
      { x: 15, y: 1, z: 11, type: 'amethyst', grid: 'meadow' },
      { x: 13, y: 1, z: 14, type: 'amethyst', grid: 'meadow' },
      { x: 15, y: 1, z: 14, type: 'amethyst', grid: 'meadow' },
      { x: 13, y: 2, z: 11, type: 'snow_pine', grid: 'meadow' },
      { x: 15, y: 2, z: 11, type: 'snow_pine', grid: 'meadow' },
      { x: 13, y: 2, z: 14, type: 'snow_pine', grid: 'meadow' },
      { x: 15, y: 2, z: 14, type: 'snow_pine', grid: 'meadow' },
      { x: 13, y: 3, z: 11, type: 'amethyst', grid: 'meadow' },
      { x: 15, y: 3, z: 11, type: 'amethyst', grid: 'meadow' },
      { x: 13, y: 3, z: 14, type: 'amethyst', grid: 'meadow' },
      { x: 15, y: 3, z: 14, type: 'amethyst', grid: 'meadow' },
      // Cozy crystal & rose roof canopy at y = 4 (underside 2.25u above world y=0 -> 2.0u clear above 0.25u deck)
      { x: 13, y: 4, z: 11, type: 'snow_pine', grid: 'meadow' },
      { x: 14, y: 4, z: 11, type: 'rose_glow', grid: 'meadow' },
      { x: 15, y: 4, z: 11, type: 'snow_pine', grid: 'meadow' },
      { x: 13, y: 4, z: 12, type: 'pink_heart', grid: 'meadow' },
      { x: 14, y: 4, z: 12, type: 'crystal_glass', grid: 'meadow' },
      { x: 15, y: 4, z: 12, type: 'rose_glow', grid: 'meadow' },
      { x: 13, y: 4, z: 13, type: 'rose_glow', grid: 'meadow' },
      { x: 14, y: 4, z: 13, type: 'crystal_glass', grid: 'meadow' },
      { x: 15, y: 4, z: 13, type: 'pink_heart', grid: 'meadow' },
      { x: 13, y: 4, z: 14, type: 'snow_pine', grid: 'meadow' },
      { x: 14, y: 4, z: 14, type: 'rose_glow', grid: 'meadow' },
      { x: 15, y: 4, z: 14, type: 'snow_pine', grid: 'meadow' },
      { x: 14, y: 5, z: 12, type: 'fairy_lantern', grid: 'meadow' },
    ],
  },
] as const;

/** Materialize the automatic Pip's Yard toy blocks unlocked by completed homework stations (1-5). */
export function buildStationYardToys(completedArenas: readonly number[]): PlacedBlock[] {
  const done = new Set(completedArenas);
  const out: PlacedBlock[] = [];
  for (const toy of STATION_YARD_TOYS) {
    if (!done.has(toy.arenaIndex)) continue;
    for (const block of toy.blocks) out.push({ ...block });
  }
  return out;
}

/**
 * Combine user-placed blocks with automatic Pip's Yard station toys.
 * Earned station toys always take precedence on their cells so completing a station can never be
 * silently suppressed in rendering or collision by a previously placed user block.
 */
export function mergeYardBlocks(
  userBlocks: readonly PlacedBlock[],
  completedArenas: readonly number[],
): PlacedBlock[] {
  const auto = buildStationYardToys(completedArenas);
  if (auto.length === 0) return userBlocks.map((b) => ({ ...b }));
  const toyCells = new Set(auto.map((b) => `${b.x},${b.y},${b.z}`));
  const merged = userBlocks
    .filter((b) => !toyCells.has(`${b.x},${b.y},${b.z}`))
    .map((b) => ({ ...b }));
  for (const block of auto) merged.push(block);
  return merged;
}

/** Refund any user-placed blocks displaced by newly unlocked Pip's Yard station toys. */
export function reclaimToyOccupiedBlocks(state: UniverseState): UniverseState {
  const auto = buildStationYardToys(getYardStations(state));
  if (auto.length === 0 || state.placedBlocks.length === 0) return state;
  const toyCells = new Set(auto.map((b) => `${b.x},${b.y},${b.z}`));
  const kept = state.placedBlocks.filter((b) => !toyCells.has(`${b.x},${b.y},${b.z}`));
  const refunded = state.placedBlocks.filter(b => toyCells.has(`${b.x},${b.y},${b.z}`));
  if (refunded.length === 0) return state;
  return {
    ...state,
    placedBlocks: kept,
    blockInventory: state.blockInventory + refunded.length,
    prismBlocks: state.prismBlocks + refunded.filter(b => b.prism).length,
  };
}

/**
 * Ghost Blueprint holograms ride in the SAME InstancedMesh as the placed blocks (0 new draw batches):
 * instances [0, blocks) are solid, [blocks, blocks + holos) carry aHolo = 1 and render as a crisp
 * screen-door "hologram" shell — glowing edges, dithered faces and a slow rising scanline — with
 * no transparency sorting and no shadow (the shadow depth pass discards them too).
 */
const HOLO_VERTEX_DECL = `#include <common>
attribute float aHolo;
varying float vHolo;
varying vec3 vHoloLocal;`;
const HOLO_VERTEX_BODY = `#include <begin_vertex>
vHolo = aHolo;
vHoloLocal = position;`;

export interface BuildBlockSpec {
  id: BuildBlockType;
  key: string;
  label: string;
  hex: number;
  css: string;
  accent: string;
}

export const BUILD_BLOCK_CATALOG: readonly BuildBlockSpec[] = [
  { id: 'amethyst', key: '1', label: 'Amethyst', hex: 0xa855f7, css: '#a855f7', accent: '#d8b4fe' },
  { id: 'rose_glow', key: '2', label: 'Rose Glow', hex: 0xf472b6, css: '#f472b6', accent: '#fbcfe8' },
  { id: 'snow_pine', key: '3', label: 'Snow-Pine', hex: 0x34d399, css: '#34d399', accent: '#a7f3d0' },
  {
    id: 'starlight_gold',
    key: '4',
    label: 'Starlight Gold',
    hex: 0xfbbf24,
    css: '#fbbf24',
    accent: '#fef08a',
  },
  {
    id: 'crystal_glass',
    key: '5',
    label: 'Crystal Glass',
    hex: 0x7dd3fc,
    css: '#7dd3fc',
    accent: '#e0f2fe',
  },
  {
    id: 'fairy_lantern',
    key: '6',
    label: 'Fairy Lantern',
    hex: 0xfde68a,
    css: '#fde68a',
    accent: '#fffbeb',
  },
  { id: 'pink_heart', key: '7', label: 'Pink Heart', hex: 0xfb7185, css: '#fb7185', accent: '#fecdd3' },
] as const;

export const BUILD_PALETTE: readonly BuildBlockSpec[] = [
  ...BUILD_BLOCK_CATALOG,
  { id: 'rainbow_prism', key: '8', label: 'Rainbow Prism', hex: 0x82ffef, css: '#82ffef', accent: '#ff92da' },
  { id: 'star_bounce', key: '9', label: 'Star-Bounce Pad', hex: 0xff9d27, css: '#ff9d27', accent: '#fffad1' },
  { id: 'chime_note', key: '0', label: 'Chime Note Block', hex: 0x668aff, css: '#668aff', accent: '#c2faff' },
  { id: 'crackling_hearth', key: '-', label: 'Crackling Hearth', hex: 0x994554, css: '#ff8048', accent: '#ffed9f' },
  { id: 'cozy_pet_bed', key: '=', label: 'Cozy Pet Bed', hex: 0xa576d6, css: '#b989ff', accent: '#ffc7ed' },
];

export function crownLocked(index: number, claimed: boolean): boolean {
  return !claimed && CROWN_BLOCKS.some(id => BUILD_PALETTE[index]?.id === id);
}

export const BLOCK_HEX_MAP: Record<BuildBlockType, number> = {
  crackling_hearth: 0x994554,
  cozy_pet_bed: 0xa576d6,
  rainbow_prism: 0x82ffef,
  star_bounce: 0xff9d27,
  chime_note: 0x668aff,
  amethyst: 0xa855f7,
  rose_glow: 0xf472b6,
  snow_pine: 0x34d399,
  starlight_gold: 0xfbbf24,
  crystal_glass: 0x7dd3fc,
  fairy_lantern: 0xfde68a,
  pink_heart: 0xfb7185,
};

export type BuildUndoEntry =
  | { kind: 'place'; block: PlacedBlock }
  | { kind: 'mine'; block: PlacedBlock }
  | { kind: 'clear'; blocks: PlacedBlock[] };

export interface BuildMutationResult {
  ok: boolean;
  state: UniverseState;
  undoStack: BuildUndoEntry[];
  reason?: string;
}

export function isValidBuildCoord(x: number, y: number, z: number): boolean {
  return inBuildBounds(x, y, z, true);
}

export function placeBuildBlock(
  state: UniverseState,
  block: PlacedBlock,
  undoStack: readonly BuildUndoEntry[],
): BuildMutationResult {
  if (CROWN_BLOCKS.some(id => id === block.type) && !state.vaultClaimed) {
    return { ok: false, state, undoStack: [...undoStack], reason: 'Open the Crown Vault first' };
  }
  if (!inBuildBounds(block.x, block.y, block.z, block.grid === 'meadow')) {
    return { ok: false, state, undoStack: [...undoStack], reason: 'Out of terrace bounds' };
  }
  const fromPrismVault = isPrismMaterial(block.type) && state.prismBlocks > 0;
  if (!fromPrismVault && state.blockInventory <= state.prismBlocks) {
    return {
      ok: false,
      state,
      undoStack: [...undoStack],
      reason: state.prismBlocks > 0
        ? 'Rare Blocks can build with Starlight Gold or Crystal Glass.'
        : 'Mine a glowing crystal or a star-pine for more blocks!',
    };
  }
  if (state.placedBlocks.length >= MAX_PLACED_BLOCKS) {
    return {
      ok: false,
      state,
      undoStack: [...undoStack],
      reason: 'Terrace reached 256 blocks — mine a block first to make room!',
    };
  }
  const exists =
    state.placedBlocks.some((b) => b.x === block.x && b.y === block.y && b.z === block.z) ||
    buildStationYardToys(getYardStations(state)).some(
      (b) => b.x === block.x && b.y === block.y && b.z === block.z,
    );
  if (exists) {
    return { ok: false, state, undoStack: [...undoStack], reason: 'Cell already occupied' };
  }
  const { prism: incomingPrism, ...placement } = block;
  const placed: PlacedBlock = { ...placement, ...(fromPrismVault && { prism: true as const }) };
  const nextState: UniverseState = {
    ...state,
    blockInventory: state.blockInventory - 1,
    prismBlocks: state.prismBlocks - Number(fromPrismVault),
    placedBlocks: [...state.placedBlocks, placed],
  };
  return {
    ok: true,
    state: nextState,
    undoStack: [...undoStack.slice(-49), { kind: 'place', block: placed }],
  };
}

export function mineBuildBlock(
  state: UniverseState,
  pos: { x: number; y: number; z: number },
  undoStack: readonly BuildUndoEntry[],
): BuildMutationResult {
  const idx = state.placedBlocks.findIndex(
    (b) => b.x === pos.x && b.y === pos.y && b.z === pos.z,
  );
  if (idx < 0) {
    return { ok: false, state, undoStack: [...undoStack], reason: 'No block at target cell' };
  }
  const removed = state.placedBlocks[idx];
  const remaining = [
    ...state.placedBlocks.slice(0, idx),
    ...state.placedBlocks.slice(idx + 1),
  ];
  const nextState: UniverseState = {
    ...state,
    blockInventory: state.blockInventory + 1,
    prismBlocks: state.prismBlocks + Number(removed.prism === true),
    placedBlocks: remaining,
  };
  return {
    ok: true,
    state: nextState,
    undoStack: [...undoStack.slice(-49), { kind: 'mine', block: { ...removed } }],
  };
}

export function undoLastBuildAction(
  state: UniverseState,
  undoStack: readonly BuildUndoEntry[],
): BuildMutationResult {
  if (undoStack.length === 0) {
    return { ok: false, state, undoStack: [], reason: 'Nothing to undo' };
  }
  const nextStack = undoStack.slice(0, -1);
  const last = undoStack[undoStack.length - 1];

  if (last.kind === 'place') {
    const idx = state.placedBlocks.findIndex(
      (b) => b.x === last.block.x && b.y === last.block.y && b.z === last.block.z,
    );
    if (idx < 0) return { ok: false, state, undoStack: nextStack };
    const remaining = [
      ...state.placedBlocks.slice(0, idx),
      ...state.placedBlocks.slice(idx + 1),
    ];
    return {
      ok: true,
      state: {
        ...state,
        blockInventory: state.blockInventory + 1,
        prismBlocks: state.prismBlocks + Number(state.placedBlocks[idx].prism === true),
        placedBlocks: remaining,
      },
      undoStack: nextStack,
    };
  }

  if (last.kind === 'mine') {
    const occupied =
      state.placedBlocks.some(
        (b) => b.x === last.block.x && b.y === last.block.y && b.z === last.block.z,
      ) ||
      buildStationYardToys(getYardStations(state)).some(
        (b) => b.x === last.block.x && b.y === last.block.y && b.z === last.block.z,
      );
    const rare = Number(last.block.prism === true);
    if (occupied || state.prismBlocks < rare || state.blockInventory - state.prismBlocks < 1 - rare) {
      return { ok: false, state, undoStack: nextStack };
    }
    return {
      ok: true,
      state: {
        ...state,
        blockInventory: state.blockInventory - 1,
        prismBlocks: state.prismBlocks - rare,
        placedBlocks: [...state.placedBlocks, { ...last.block }],
      },
      undoStack: nextStack,
    };
  }

  // Undo 'clear'
  const needed = last.blocks.length;
  const rare = last.blocks.filter(block => block.prism).length;
  if (state.prismBlocks < rare || state.blockInventory - state.prismBlocks < needed - rare) {
    return { ok: false, state, undoStack: nextStack };
  }
  return {
    ok: true,
    state: {
      ...state,
      blockInventory: state.blockInventory - needed,
      prismBlocks: state.prismBlocks - rare,
      placedBlocks: last.blocks.map((b) => ({ ...b })),
    },
    undoStack: nextStack,
  };
}

export function clearAllBuildBlocks(
  state: UniverseState,
  undoStack: readonly BuildUndoEntry[],
): BuildMutationResult {
  if (state.placedBlocks.length === 0) {
    return { ok: false, state, undoStack: [...undoStack], reason: 'Terrace is already clear' };
  }
  const prev = state.placedBlocks.map((b) => ({ ...b }));
  return {
    ok: true,
    state: {
      ...state,
      blockInventory: state.blockInventory + prev.length,
      prismBlocks: state.prismBlocks + prev.filter(block => block.prism).length,
      placedBlocks: [],
    },
    undoStack: [...undoStack.slice(-49), { kind: 'clear', blocks: prev }],
  };
}

// =========================================================================
// 3D VOXEL BUILD TERRACE — PIP'S YARD (CENTRAL SANCTUARY)
// =========================================================================

export const TERRACE_CENTER = new THREE.Vector3(0, 0.25, 15.5);
export const BLOCK_SIZE = 0.5;
// Keep (5,5) and (6,6) straddling the original centre, including on old saved decks.
export const GRID_ORIGIN = BUILD_GRID_X / 2 - GRID_MARGIN;
export const BUILD_CAMERA_POS = new THREE.Vector3(0, 23.5, 29.0);
export const BUILD_CAMERA_TARGET = new THREE.Vector3(0, 0.5, 16.0);

export function cellCenter(gx: number, gy: number, gz: number, out = new THREE.Vector3()): THREE.Vector3 {
  return out.set(
    TERRACE_CENTER.x + (gx + 0.5 - GRID_ORIGIN) * BLOCK_SIZE,
    TERRACE_CENTER.y + (gy + 0.5) * BLOCK_SIZE,
    TERRACE_CENTER.z + (gz + 0.5 - GRID_ORIGIN) * BLOCK_SIZE,
  );
}

export interface BuildPickHit {
  kind: 'place' | 'mine';
  face?: THREE.Vector3;
  x: number;
  y: number;
  z: number;
}

export class BuildTerrace3D {
  public readonly group = new THREE.Group();
  /** Pad, blocks (including holograms), and one combined grid + hover outline. */
  public readonly drawCalls = 3;

  private readonly padMesh: THREE.Mesh;
  private readonly blocksMesh: THREE.InstancedMesh;
  private readonly padCollider: THREE.Mesh;
  private readonly gridLines: THREE.LineSegments;
  private readonly outline: THREE.BufferAttribute;
  private readonly gridCount: number;
  private readonly disposables: { dispose: () => void }[] = [];

  private blocks: PlacedBlock[] = [];
  /** User-placed blocks currently drawn (excluding any cells superseded by earned station toys). */
  private activeUserBlocks: PlacedBlock[] = [];
  /** Automatic station toy blocks unlocked in Pip's Yard (always take precedence over overlapping user blocks). */
  private autoToyBlocks: PlacedBlock[] = [];
  /** Automatic station toy blocks currently drawn right after active user blocks. */
  private activeAutoToys: PlacedBlock[] = [];
  /** Active Ghost Blueprint target slots (all of them; filled ones are skipped when drawing). */
  private blueprintSlots: PlacedBlock[] = [];
  /** Hologram slots currently drawn, in instance order after the solid blocks. */
  private holos: PlacedBlock[] = [];
  private readonly holoAttr: THREE.InstancedBufferAttribute;
  private readonly holoUniforms = { uHoloTime: { value: 0 }, uHoloPulse: { value: 0 } };
  private holoPulse = 0;
  private popTimers = new Map<string, number>();
  private buildMode = false;
  private hoveredHit: BuildPickHit | null = null;
  private tmpObj = new THREE.Object3D();
  private tmpColor = new THREE.Color();

  constructor(ultra: boolean) {
    this.group.name = 'minecraft-build-terrace';

    // Pip's Yard: cozy frost-clover meadow turf, warm flagstone garden path, snow-trimmed split-rail
    // timber fence with wide welcoming gates on all 4 sides, lantern gateposts, and a wooden signpost — all 1 mesh!
    const vb = new VoxelBuilder();
    const halfCells = BUILD_GRID_X;
    for (let z = -halfCells - 1; z <= halfCells; z++) {
      for (let x = -halfCells - 1; x <= halfCells; x++) {
        const rim = Math.max(Math.abs(x + 0.5), Math.abs(z + 0.5));
        const seed = Math.sin(x * 107 + z * 329) * 4921;
        const grain = seed - Math.floor(seed);
        const drift = Math.cos(x * 0.24 + z * 0.16) + Math.sin(z * 0.35 - x * 0.14) + grain * 0.55;
        const onEntryWalk = x >= -5 && x <= 4 && z <= -6;
        const onFlagstone = onEntryWalk && ((Math.abs(x + z) % 3 !== 0) || grain > 0.35);
        const turf = onFlagstone
          ? (grain > 0.55 ? 0xe3d3bc : 0xd0bda4)
          : drift > 1.05
            ? 0xe1eef9
            : drift > 0.25
              ? 0xb5e2d3
              : drift > -0.5
                ? 0x99d6c2
                : 0x82c6b0;
        const curb = grain > 0.72 ? 0xe9dfd0 : grain > 0.32 ? 0xcab9a3 : 0xb39e86;
        vb.setCell(x, -1, z, rim > halfCells ? curb : turf, { material: 'matte', detail: 'micro' });
      }
    }

    // Perimeter split-rail timber fence (outside every build cell: x = -25/+24, z = -25/+24)
    const TIMBER_POST = 0x764b30;
    const TIMBER_RAIL = 0x9e6c47;
    const TIMBER_DARK = 0x5c3722;
    const SNOW_CAP = 0xedf6ff;
    const LANTERN_GLOW = 0xffe28a;
    const isNorthGate = (x: number) => x >= -10 && x <= 9;
    const isSouthGate = (x: number) => x >= -8 && x <= 7;
    const isSideGate = (z: number) => z >= -8 && z <= 8;

    const placeFencePost = (fx: number, fz: number, tallLantern = false) => {
      const h = tallLantern ? 5 : 4;
      for (let fy = 0; fy < h; fy++) {
        vb.setCell(fx, fy, fz, fy === 0 ? TIMBER_DARK : TIMBER_POST, { material: 'matte', detail: 'micro' });
      }
      if (tallLantern) {
        vb.setCell(fx, h, fz, LANTERN_GLOW, { material: 'emissive', detail: 'micro' });
        vb.setCell(fx, h + 1, fz, TIMBER_DARK, { material: 'matte', detail: 'micro' });
        vb.setCell(fx, h + 2, fz, SNOW_CAP, { material: 'matte', detail: 'micro' });
      } else {
        vb.setCell(fx, h, fz, SNOW_CAP, { material: 'matte', detail: 'micro' });
      }
    };

    // North & South fence lines
    for (const fz of [-halfCells - 1, halfCells]) {
      const isNorth = fz < 0;
      for (let fx = -halfCells - 1; fx <= halfCells; fx++) {
        if (isNorth ? isNorthGate(fx) : isSouthGate(fx)) continue;
        const gatePost = isNorth ? (fx === -11 || fx === 10) : (fx === -9 || fx === 8);
        const cornerOrMid = fx === -halfCells - 1 || fx === halfCells || Math.abs(fx) % 8 === 0;
        if (gatePost || cornerOrMid) {
          placeFencePost(fx, fz, isNorth && gatePost);
        } else {
          vb.setCell(fx, 1, fz, TIMBER_RAIL, { material: 'matte', detail: 'micro' });
          vb.setCell(fx, 3, fz, TIMBER_RAIL, { material: 'matte', detail: 'micro' });
          if (((fx * 7 + fz * 3) & 3) === 0) {
            vb.setCell(fx, 4, fz, SNOW_CAP, { material: 'matte', detail: 'micro' });
          }
        }
      }
    }

    // East & West fence lines
    for (const fx of [-halfCells - 1, halfCells]) {
      for (let fz = -halfCells; fz <= halfCells - 1; fz++) {
        if (isSideGate(fz)) continue;
        const gatePost = fz === -9 || fz === 9;
        const midPost = Math.abs(fz) % 8 === 0;
        if (gatePost || midPost) {
          placeFencePost(fx, fz, false);
        } else {
          vb.setCell(fx, 1, fz, TIMBER_RAIL, { material: 'matte', detail: 'micro' });
          vb.setCell(fx, 3, fz, TIMBER_RAIL, { material: 'matte', detail: 'micro' });
          if (((fz * 5 + fx) & 3) === 0) {
            vb.setCell(fx, 4, fz, SNOW_CAP, { material: 'matte', detail: 'micro' });
          }
        }
      }
    }

    // Cute wooden "Pip's Yard" signpost right beside the North Entrance Gate (facing Sanctuary Plaza)
    const signZ = -halfCells - 2;
    for (let sy = 0; sy <= 6; sy++) {
      vb.setCell(16, sy, signZ, TIMBER_DARK, { material: 'matte', detail: 'micro' });
    }
    for (let sx = 13; sx <= 20; sx++) {
      for (let sy = 4; sy <= 6; sy++) {
        const border = sx === 13 || sx === 20 || sy === 4 || sy === 6;
        vb.setCell(sx, sy, signZ, border ? TIMBER_POST : 0xd6a672, { material: 'matte', detail: 'micro' });
      }
      vb.setCell(sx, 7, signZ, SNOW_CAP, { material: 'matte', detail: 'micro' });
    }
    // Crisp cream painted paw/lettering accents on the front face + hanging fairy lantern
    for (const lx of [14, 15, 17, 19]) {
      vb.setCell(lx, 5, signZ - 1, 0xfff7df, { material: 'matte', detail: 'micro' });
    }
    vb.setCell(12, 6, signZ, TIMBER_DARK, { material: 'matte', detail: 'micro' });
    vb.setCell(12, 5, signZ, LANTERN_GLOW, { material: 'emissive', detail: 'micro' });

    // Snow-dusted alpine shrubs & rose/gold blossoms tucked around the outer corners
    const corners: [number, number][] = [
      [-halfCells - 2, -halfCells - 2],
      [halfCells + 1, -halfCells - 2],
      [-halfCells - 2, halfCells + 1],
      [halfCells + 1, halfCells + 1],
    ];
    for (let ci = 0; ci < corners.length; ci++) {
      const [cx, cz] = corners[ci];
      vb.setCell(cx, 0, cz, 0x5c9b8e, { material: 'matte' });
      vb.setCell(cx, 1, cz, ci % 2 === 0 ? 0xffb0d8 : 0xfde4a0, { material: 'crystal' });
      vb.setCell(cx + (cx < 0 ? 1 : -1), 0, cz, 0x73bf9f, { material: 'matte' });
      vb.setCell(cx, 0, cz + (cz < 0 ? 1 : -1), SNOW_CAP, { material: 'matte' });
    }

    vb.finishDetail({ ao: ultra, cull: true });
    const padBoxes = vb.computeMergedBoxes();
    vb.reset();
    this.padMesh = buildPropMesh(padBoxes, {
      name: 'build-terrace-pad',
      castShadow: ultra,
      receiveShadow: true,
    });
    this.padMesh.position.set(TERRACE_CENTER.x, TERRACE_CENTER.y, TERRACE_CENTER.z);
    this.group.add(this.padMesh);
    this.disposables.push(this.padMesh.geometry);

    // 2) Single InstancedMesh for ALL up to 256 placed Minecraft blocks (1 batch, self-luminous per-instance crystal glow!)
    const blockGeo = new THREE.BoxGeometry(BLOCK_SIZE * 0.96, BLOCK_SIZE * 0.96, BLOCK_SIZE * 0.96);
    const blockMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.26,
      metalness: 0.08,
      emissive: 0xffffff,
      emissiveIntensity: 0.28,
    });
    // Multiply emissive by diffuseColor.rgb * uGlowScale AFTER #include <color_fragment> so every block glows in its true hue!
    const half = (BLOCK_SIZE * 0.96) / 2;
    blockMat.onBeforeCompile = (shader) => {
      shader.uniforms.uGlowScale = voxelSharedUniforms.uGlowScale;
      shader.uniforms.uHoloTime = this.holoUniforms.uHoloTime;
      shader.uniforms.uHoloPulse = this.holoUniforms.uHoloPulse;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', HOLO_VERTEX_DECL)
        .replace('#include <begin_vertex>', HOLO_VERTEX_BODY);
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
          uniform float uGlowScale;
          uniform float uHoloTime;
          uniform float uHoloPulse;
          varying float vHolo;
          varying vec3 vHoloLocal;`,
        )
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
          // Face coordinates keep toy symbols readable from the side as well as above.
          vec3 q = vHoloLocal / 0.24;
          vec2 p = abs(q.y) > 0.9999 ? q.xz :
            vec2(abs(q.z) > 0.9999 ? q.x * sign(q.z) : -q.z * sign(q.x), -q.y);
          float rim = max(abs(p.x),abs(p.y));
          if (vHolo < -3.5) {
            vec2 tile = floor((p + 1.0)*8.0);
            if (vHolo > -4.5) {
              // A stepped reflection across the ice panes.
              float shine = abs(tile.x + tile.y - 10.0);
              float glaze = 0.16*step(shine,1.0) + 0.12*step(abs(shine-4.0),0.3);
              diffuseColor.rgb = mix(diffuseColor.rgb,vec3(1.0),glaze + 0.43*step(0.88,rim));
            } else {
              float trim = step(0.78,rim) + step(1.65,abs(p.x)+abs(p.y));
              diffuseColor.rgb = mix(vec3(1.0,0.87,0.42),vec3(0.58,0.24,0.06),min(1.0,trim));
              if (rim < 0.78) diffuseColor.rgb *= 1.35 + 0.11*sin(uHoloTime*4.0);
            }
          } else if (vHolo < -1.5) {
            float ink;
            if (vHolo < -2.5) {
              float head = length(p - vec2(-0.2,0.32));
              float stem = max(abs(p.x)-0.1, abs(p.y+0.12)-0.49);
              float flag = max(abs(p.x-0.21)-0.28, abs(p.y+0.49)-0.11);
              ink = min(head-0.27,min(stem,flag));
            } else {
              ink = length(p) - 0.50 - 0.22*cos(5.0*atan(p.x,-p.y));
            }
            diffuseColor.rgb = mix(vec3(1.0),diffuseColor.rgb,smoothstep(-0.02,0.02,ink));
          } else if (vHolo < -0.5 && vHolo > -1.5) {
            diffuseColor.rgb = 0.56 + 0.44 * cos(uHoloTime * 2.2 + vHoloLocal.y * 5.0 + vec3(0.0, 2.1, 4.2));
          }
          if (vHolo > 0.5) {
            vec3 a = abs(vHoloLocal) / ${half.toFixed(4)};
            float edge = step(1.5, step(0.84, a.x) + step(0.84, a.y) + step(0.84, a.z));
            vec2 px = floor(gl_FragCoord.xy / 2.0);
            float checker = mod(px.x + px.y, 2.0);
            float scan = step(0.42, fract(vHoloLocal.y * 7.0 - uHoloTime * 0.7));
            if (edge < 0.5 && (checker < 0.5 || scan < 0.5)) discard;
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.0), 0.3 + 0.4 * edge);
          }`,
        )
        .replace(
          '#include <emissivemap_fragment>',
          `#include <emissivemap_fragment>
          totalEmissiveRadiance *= diffuseColor.rgb * uGlowScale;
          if (vHolo > 0.5) totalEmissiveRadiance *= 2.4 + 1.8 * uHoloPulse + 0.45 * sin(uHoloTime * 2.6);`,
        );
    };
    blockMat.customProgramCacheKey = () => 'build-terrace-crystal-glow-holo';
    const maxInstances = MAX_PLACED_BLOCKS + MAX_AUTO_TOY_BLOCKS + MAX_HOLOGRAM_SLOTS;
    this.blocksMesh = new THREE.InstancedMesh(blockGeo, blockMat, maxInstances);
    this.holoAttr = new THREE.InstancedBufferAttribute(new Float32Array(maxInstances), 1);
    blockGeo.setAttribute('aHolo', this.holoAttr);
    // Shadow pass: solid blocks cast, holograms never do
    const depthMat = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
    depthMat.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', HOLO_VERTEX_DECL)
        .replace('#include <begin_vertex>', HOLO_VERTEX_BODY);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying float vHolo;')
        .replace('#include <clipping_planes_fragment>', 'if (vHolo > 0.5) discard;\n#include <clipping_planes_fragment>');
    };
    depthMat.customProgramCacheKey = () => 'build-terrace-holo-depth';
    this.blocksMesh.customDepthMaterial = depthMat;
    this.disposables.push(depthMat);
    this.blocksMesh.name = 'build-terrace-blocks';
    this.blocksMesh.count = 0;
    this.blocksMesh.castShadow = ultra;
    this.blocksMesh.receiveShadow = true;
    this.blocksMesh.frustumCulled = false;
    this.blocksMesh.setColorAt(0, this.tmpColor.setHex(0xa855f7));
    this.group.add(this.blocksMesh);
    this.disposables.push(this.blocksMesh, blockGeo, blockMat);

    // 3) Invisible raycast ground plane for snapping onto y = 0
    const planeGeo = new THREE.PlaneGeometry(BUILD_GRID_X * BLOCK_SIZE, BUILD_GRID_Z * BLOCK_SIZE);
    planeGeo.rotateX(-Math.PI / 2);
    const planeMat = new THREE.MeshBasicMaterial({ visible: false });
    this.padCollider = new THREE.Mesh(planeGeo, planeMat);
    this.padCollider.position.set(TERRACE_CENTER.x, TERRACE_CENTER.y + 0.01, TERRACE_CENTER.z);
    this.padCollider.name = 'build-terrace-collider';
    this.group.add(this.padCollider);
    this.disposables.push(planeGeo, planeMat);

    // One quiet guide per pair of half-unit tiles. The cursor highlights individual cells.
    const gridVerts: number[] = [];
    const halfSpan = (BUILD_GRID_X * BLOCK_SIZE) / 2;
    const gridY = TERRACE_CENTER.y + 0.025;
    for (let i = 0; i <= BUILD_GRID_X; i += 2) {
      const offset = -halfSpan + i * BLOCK_SIZE;
      gridVerts.push(
        TERRACE_CENTER.x + offset,
        gridY,
        TERRACE_CENTER.z - halfSpan,
        TERRACE_CENTER.x + offset,
        gridY,
        TERRACE_CENTER.z + halfSpan,
      );
      gridVerts.push(
        TERRACE_CENTER.x - halfSpan,
        gridY,
        TERRACE_CENTER.z + offset,
        TERRACE_CENTER.x + halfSpan,
        gridY,
        TERRACE_CENTER.z + offset,
      );
    }
    this.gridCount = gridVerts.length / 3;
    const box = new THREE.BoxGeometry(BLOCK_SIZE * 1.02, BLOCK_SIZE * 1.02, BLOCK_SIZE * 1.02);
    const edges = new THREE.EdgesGeometry(box);
    this.outline = edges.getAttribute('position') as THREE.BufferAttribute;
    box.dispose();
    edges.dispose();
    const gridGeo = new THREE.BufferGeometry();
    const colors = new THREE.BufferAttribute(new Float32Array(gridVerts.length + this.outline.count * 3), 3);
    const tint = new THREE.Color(0x8696c9);
    for (let i = 0; i < this.gridCount; i++) colors.setXYZ(i, tint.r, tint.g, tint.b);
    gridGeo.setAttribute('color', colors);
    gridGeo.setDrawRange(0, this.gridCount);
    gridVerts.push(...new Array(this.outline.count * 3).fill(0));
    gridGeo.setAttribute('position', new THREE.Float32BufferAttribute(gridVerts, 3));
    const gridMat = new THREE.LineBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.54,
      depthWrite: false,
    });
    this.gridLines = new THREE.LineSegments(gridGeo, gridMat);
    this.gridLines.name = 'build-terrace-grid';
    this.gridLines.visible = false;
    this.gridLines.frustumCulled = false;
    this.group.add(this.gridLines);
    this.disposables.push(gridGeo, gridMat);
  }

  public cellToWorld(gx: number, gy: number, gz: number, out = new THREE.Vector3()): THREE.Vector3 {
    return cellCenter(gx, gy, gz, out);
  }

  public setBuildMode(active: boolean): void {
    this.buildMode = active;
    this.gridLines.visible = active;
    if (!active) {
      this.hoveredHit = null;
      this.gridLines.geometry.setDrawRange(0, this.gridCount);
    }
    // Holograms only glow while she is building (the Hub view stays clean)
    this.rebuildInstances();
  }

  /** Sets the Ghost Blueprint target slots (empty = Free Build). */
  public setBlueprintSlots(slots: readonly PlacedBlock[]): void {
    this.blueprintSlots = slots.slice(0, MAX_HOLOGRAM_SLOTS).map((b) => ({ ...b }));
    this.rebuildInstances();
  }

  /** Hologram cubes currently drawn (unfilled slots, Build Mode only). */
  public getHologramSlots(): readonly PlacedBlock[] {
    return this.holos;
  }

  /** Brief glow surge across the holograms when a block snaps into a slot (bigger on completion). */
  public pulseBlueprint(complete = false): void {
    this.holoPulse = complete ? 2 : 1;
  }

  public syncBlocks(nextBlocks: readonly PlacedBlock[]): void {
    const prevKeys = new Set(this.blocks.map((b) => `${b.x},${b.y},${b.z}`));
    for (const b of nextBlocks) {
      const key = `${b.x},${b.y},${b.z}`;
      if (!prevKeys.has(key)) {
        // Trigger crisp scale-pop bounce on newly placed block
        this.popTimers.set(key, 0.001);
      }
    }
    this.blocks = nextBlocks.slice(0, MAX_PLACED_BLOCKS).map((b) => ({ ...b }));
    this.rebuildInstances();
  }

  /** Sync automatic station reward toys materialized inside Pip's Yard. */
  public syncAutoToys(toys: readonly PlacedBlock[]): void {
    const prevKeys = new Set(this.autoToyBlocks.map((b) => `${b.x},${b.y},${b.z}`));
    for (const b of toys) {
      const key = `${b.x},${b.y},${b.z}`;
      if (!prevKeys.has(key)) {
        this.popTimers.set(key, 0.001);
      }
    }
    this.autoToyBlocks = toys.slice(0, MAX_AUTO_TOY_BLOCKS).map((b) => ({ ...b }));
    this.rebuildInstances();
  }

  private rebuildInstances(): void {
    const o = this.tmpObj;
    o.rotation.set(0, 0, 0);
    const toyKeys = new Set(this.autoToyBlocks.map((b) => `${b.x},${b.y},${b.z}`));
    this.activeUserBlocks = this.blocks.filter((b) => !toyKeys.has(`${b.x},${b.y},${b.z}`));
    this.activeAutoToys = this.autoToyBlocks.map((b) => ({ ...b }));
    const solids = [...this.activeUserBlocks, ...this.activeAutoToys];

    for (let i = 0; i < solids.length; i++) {
      const b = solids[i];
      const key = `${b.x},${b.y},${b.z}`;
      const t = this.popTimers.get(key);
      let s = 1;
      if (t !== undefined) {
        // Smooth spring pop: 0.25 -> 1.14 -> 1.0
        const p = Math.min(1, t / 0.24);
        s = p < 1 ? 0.25 + 0.75 * p + Math.sin(p * Math.PI) * 0.18 : 1;
      }
      this.cellToWorld(b.x, b.y, b.z, o.position);
      o.scale.setScalar(s);
      o.updateMatrix();
      this.blocksMesh.setMatrixAt(i, o.matrix);
      this.blocksMesh.setColorAt(i, this.tmpColor.setHex(BLOCK_HEX_MAP[b.type] ?? 0xa855f7));
      const style = b.type === 'crystal_glass' ? -4 : b.type === 'fairy_lantern' ? -5 :
        -1 - CROWN_BLOCKS.findIndex(id => id === b.type);
      this.holoAttr.setX(i, style);
    }

    // Ghost Blueprint holograms: the still-empty slots, appended after the solid blocks
    const occupied = new Set(solids.map((b) => `${b.x},${b.y},${b.z}`));
    this.holos = this.buildMode
      ? this.blueprintSlots.filter((b) => !occupied.has(`${b.x},${b.y},${b.z}`)).slice(0, MAX_HOLOGRAM_SLOTS)
      : [];
    o.scale.setScalar(0.94);
    for (let j = 0; j < this.holos.length; j++) {
      const h = this.holos[j];
      const idx = solids.length + j;
      this.cellToWorld(h.x, h.y, h.z, o.position);
      o.updateMatrix();
      this.blocksMesh.setMatrixAt(idx, o.matrix);
      this.blocksMesh.setColorAt(idx, this.tmpColor.setHex(BLOCK_HEX_MAP[h.type] ?? 0xa855f7));
      this.holoAttr.setX(idx, 1);
    }
    this.holoAttr.needsUpdate = true;

    this.blocksMesh.count = solids.length + this.holos.length;
    this.blocksMesh.instanceMatrix.needsUpdate = true;
    if (this.blocksMesh.instanceColor) this.blocksMesh.instanceColor.needsUpdate = true;
    this.blocksMesh.computeBoundingSphere();
  }

  public update(dt: number, elapsed: number): void {
    this.holoUniforms.uHoloTime.value = elapsed;
    if (this.holoPulse > 0) this.holoPulse = Math.max(0, this.holoPulse - dt * 2.2);
    this.holoUniforms.uHoloPulse.value = this.holoPulse;
    if (this.popTimers.size > 0) {
      for (const [key, t] of Array.from(this.popTimers.entries())) {
        const next = t + dt;
        if (next >= 0.24) this.popTimers.delete(key);
        else this.popTimers.set(key, next);
      }
      this.rebuildInstances();
    }
    if (this.buildMode && this.hoveredHit) {
      const { x, y, z, kind } = this.hoveredHit;
      const center = this.cellToWorld(x, y, z, this.tmpObj.position);
      const geo = this.gridLines.geometry;
      const pos = geo.getAttribute('position');
      const col = geo.getAttribute('color');
      const tint = this.tmpColor.setHex(kind === 'mine' ? 0xfb7185 : 0xfde68a);
      const pulse = 1 + Math.sin(elapsed * 5.2) * 0.025;
      for (let i = 0; i < this.outline.count; i++) {
        pos.setXYZ(this.gridCount + i, center.x + pulse * this.outline.getX(i),
          center.y + pulse * this.outline.getY(i), center.z + pulse * this.outline.getZ(i));
        col.setXYZ(this.gridCount + i, tint.r, tint.g, tint.b);
      }
      pos.needsUpdate = col.needsUpdate = true;
      geo.setDrawRange(0, this.gridCount + this.outline.count);
    }
  }

  public pickCell(raycaster: THREE.Raycaster, mode: 'place' | 'mine', maxDistance = Infinity): BuildPickHit | null {
    const solids = [...this.activeUserBlocks, ...this.activeAutoToys];
    const solidCount = solids.length;
    const occupied = new Set(solids.map((b) => `${b.x},${b.y},${b.z}`));
    const targets: THREE.Object3D[] = [];
    if (this.blocksMesh.count > 0) targets.push(this.blocksMesh);
    if (mode === 'place') targets.push(this.padCollider);

    const hits = raycaster.intersectObjects(targets, false);
    for (const hit of hits) {
      if (hit.distance > maxDistance) break;
      if (hit.object === this.blocksMesh && typeof hit.instanceId === 'number' && hit.instanceId >= solidCount) {
        // A glowing hologram slot: tap it to fill it directly (when it rests on the deck or a block)
        if (mode !== 'place') continue;
        const slot = this.holos[hit.instanceId - solidCount];
        if (slot && !occupied.has(`${slot.x},${slot.y},${slot.z}`) && isSlotSupported(slot, solids)) {
          return { kind: 'place', x: slot.x, y: slot.y, z: slot.z };
        }
        continue;
      }
      return this.resolveSolidHit(hit, mode, occupied, solids);
    }
    return null;
  }

  private resolveSolidHit(
    hit: THREE.Intersection,
    mode: 'place' | 'mine',
    occupied: ReadonlySet<string>,
    solids: readonly PlacedBlock[],
  ): BuildPickHit | null {
    if (hit.object === this.blocksMesh && typeof hit.instanceId === 'number') {
      const b = solids[hit.instanceId];
      if (!b) return null;
      if (mode === 'mine') {
        // Protect automatic Pip's Yard station reward toys from accidental mining
        if (hit.instanceId >= this.activeUserBlocks.length) return null;
        return { kind: 'mine', x: b.x, y: b.y, z: b.z, face: hit.face?.normal };
      }
      const n = hit.face?.normal;
      if (!n) return null;
      const nx = b.x + Math.round(n.x);
      const ny = b.y + Math.round(n.y);
      const nz = b.z + Math.round(n.z);
      if (!isValidBuildCoord(nx, ny, nz) || occupied.has(`${nx},${ny},${nz}`)) return null;
      return { kind: 'place', x: nx, y: ny, z: nz, face: n };
    }

    if (hit.object === this.padCollider && mode === 'place') {
      const halfSpan = (BUILD_GRID_X * BLOCK_SIZE) / 2;
      const gx = Math.floor((hit.point.x - (TERRACE_CENTER.x - halfSpan)) / BLOCK_SIZE) - GRID_MARGIN;
      const gz = Math.floor((hit.point.z - (TERRACE_CENTER.z - halfSpan)) / BLOCK_SIZE) - GRID_MARGIN;
      if (!isValidBuildCoord(gx, 0, gz) || occupied.has(`${gx},0,${gz}`)) return null;
      return { kind: 'place', x: gx, y: 0, z: gz };
    }

    return null;
  }

  public obstructionDistance(raycaster: THREE.Raycaster): number {
    const solidCount = this.activeUserBlocks.length + this.activeAutoToys.length;
    return raycaster.intersectObject(this.blocksMesh, false)
      .find(h => h.instanceId !== undefined && h.instanceId < solidCount)?.distance ?? Infinity;
  }

  public setHoveredHit(hit: BuildPickHit | null): void {
    this.hoveredHit = hit;
    if (!hit) this.gridLines.geometry.setDrawRange(0, this.gridCount);
  }

  public dispose(): void {
    for (const d of this.disposables) d.dispose();
  }
}
