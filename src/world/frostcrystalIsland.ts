import { GATE_ALL, GATE_ANY, WalkMap, Walker, gateBit, walkCellCenter, walkCellIndex, type PlayZone } from './violetWalk';
import type { InteriorZone } from './livingWorld';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {
  VOXEL_UNIT,
  WORLD_CHUNK_SIZE,
  VoxelBuilder,
  aoLevelFromOpenCount,
  buildPropGeometry,
  buildPropMesh,
  cellKey,
  createEaselCanvasTexture,
  createPropMaterial,
  shadeVoxelColor,
  voxelSharedUniforms,
  type ArchipelagoAnchors,
  type ArchipelagoBridgeAnchor,
  type ArchipelagoIslandAnchor,
  type ChoppableSpec,
  type ChunkedMeshController,
  type ClockHandsSpec,
  type DistanceCullProp,
  type IslandLandmark,
  type IslandLightSpec,
  type IslandSpec,
  type IslandToySpec,
  type MergedVoxelBox,
  type PatrolGraphSpec,
  type PetPadSpec,
  type PropMeshOptions,
  type SatelliteIsletSpec,
  type VoxelAddOptions,
  type WaterfallSpec,
} from './voxelBuilder';
import { BUILD_GRID_X, createStarterMosaic } from '../state/storage';
import { BLOCK_SIZE, TERRACE_CENTER } from './buildTerrace';

/**
 * PURE-SCULPT MODULE #1 — FROSTCRYSTAL 60° HEX-STAR MEGA-LANDMASS (v5.0 PHASE 1)
 *
 * A ~220u × 244u perfectly radial world sculpted from hollow-shell 2.0u macro terrain blocks
 * (exposed top + cliff skirts only, zero hidden interior fill) paired with crisp 0.25u hero voxels
 * on landmarks, statues, furniture, geodes, and Violet + Pip. North is -Z; every outer biome sits
 * on the same 92u ring at an exact 60° step around the Central Sanctuary:
 *
 *      0°  N   Frostcrystal Crown Citadel     (5/5 finale, y=4)  — 5-Span Rainbow Bridge
 *    +60°  NE  Spark-Peak Stadium             (Bridge 1, y=4)    — spark geyser + bounce parkour
 *    -60°  NW  Rainbow Cloudsdale             (Bridge 2, y=6)    — sky-ring glide challenge
 *   +120°  SE  Banana Lab                     (Bridge 3, y=0)    — banana bounce pads + piano speedway
 *   -120°  SW  Firefly Spirit Forest          (Bridge 4, y=0)    — frozen-pond skating rink
 *    180°  S   Sparkle Candy-Cat Bakery       (Bridge 5, y=0)    — cupcake trampoline + parade bell
 *
 * True Bridge-Gate progression: on a fresh 0/5 save only the Sanctuary + Pip's Yard are walkable.
 * Homework Station N materialises radial Bridge N, lifts Biome N's wind barrier and opens its toys;
 * the outer-ring traversal links join two neighbouring biomes once both are open.
 *
 * Clean-room: every shape here is original procedural voxel geometry in the shared colour/material
 * buckets — no external images, logos or characters.
 */

export type IslandLod = 'ultra' | 'cozy';

export interface IslandBuildOptions {
  lod?: IslandLod;
}

const U = VOXEL_UNIT;
const G = (u: number): number => Math.round(u / U);

const PAL = {
  snow: 0xf7f5ff,
  snowShade: 0xe6e2fa,
  ice: 0xd3eef8,
  iceDeep: 0xa9dcef,
  frost: 0xf0ebf4,
  frostDark: 0xdcd4e6,
  cream: 0xeadfd0,
  creamLight: 0xf4ecdf,
  creamDark: 0xd6c8b8,
  slate: 0xa69bd0,
  slateLight: 0xb7addc,
  slateDark: 0x9084be,
  ameth: 0x7652b0,
  amethLight: 0x8a66c4,
  amethDark: 0x633f9c,
  indigo: 0x3c2c78,
  indigoLight: 0x4a388a,
  indigoDark: 0x2d2060,
  crystal: 0xa855f7,
  crystalDeep: 0x7e22ce,
  crystalPale: 0xd8b4fe,
  rose: 0xf472b6,
  roseLight: 0xfbcfe8,
  roseDeep: 0xdb2777,
  iceCrystal: 0x7dd3fc,
  iceCrystalDeep: 0x38bdf8,
  mint: 0x6ee7b7,
  gold: 0xfbbf24,
  goldWarm: 0xf59e0b,
  goldPale: 0xfde68a,
  roseGold: 0xffb48f,
  warmGlow: 0xffd98a,
  ember: 0xff7a2f,
  emberHot: 0xffc04d,
  emberDeep: 0xe2431e,
  water: 0x56d3e3,
  waterDeep: 0x34b8d4,
  foam: 0xdaf6fb,
  bed: 0x86c9d8,
  bedDeep: 0x5aa7c2,
  timber: 0x7c4a32,
  timberDark: 0x5a3323,
  timberLight: 0xa46848,
  plank: 0xbd8a5e,
  plaster: 0xf5ebdd,
  shingle: 0x8f80d8,
  shingleDark: 0x7767c6,
  shingleLight: 0xa598e6,
  cobble: 0xbbb0d8,
  cobbleDark: 0xa398c6,
  cobbleLight: 0xcec6e4,
  yard: 0x8b82ac,
  yardDark: 0x79709c,
  iron: 0x4b4666,
  ironLight: 0x625c80,
  frostIron: 0xbac8e8,
  pine: 0x2f8f74,
  pineDeep: 0x1f6f5e,
  pineLight: 0x46a886,
  moss: 0x6fbf73,
  mossDark: 0x55a462,
  berry: 0xe04b8a,
  awningCream: 0xfdf3e3,
  rope: 0xcdb48b,
  glass: 0xd8f3ff,
} as const;

// Shorthand voxel option presets
const MI: VoxelAddOptions = { material: 'matte', detail: 'micro' };
const MH: VoxelAddOptions = { material: 'matte', detail: 'hero' };
const MS: VoxelAddOptions = { material: 'matte', detail: 'micro', masonry: true };
const CR: VoxelAddOptions = { material: 'crystal', detail: 'hero' };
const CRM: VoxelAddOptions = { material: 'crystal', detail: 'micro' };
const GD: VoxelAddOptions = { material: 'gold', detail: 'hero' };
const GDM: VoxelAddOptions = { material: 'gold', detail: 'micro' };
const EM: VoxelAddOptions = { material: 'emissive', detail: 'micro' };
const EMH: VoxelAddOptions = { material: 'emissive', detail: 'hero' };
const GL: VoxelAddOptions = { material: 'glass', detail: 'micro' };
const WT: VoxelAddOptions = { material: 'water', detail: 'micro' };

// ---------------------------------------------------------------------------
// Deterministic hash / noise / field helpers
// ---------------------------------------------------------------------------
function hash3(x: number, y: number, z: number): number {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(z | 0, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1103515245);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

function hash2(x: number, z: number): number {
  return hash3(x, 7, z);
}

function vnoise2(x: number, z: number): number {
  const xi = Math.floor(x);
  const zi = Math.floor(z);
  const fx = x - xi;
  const fz = z - zi;
  const sx = fx * fx * (3 - 2 * fx);
  const sz = fz * fz * (3 - 2 * fz);
  const a = hash2(xi, zi);
  const b = hash2(xi + 1, zi);
  const c = hash2(xi, zi + 1);
  const d = hash2(xi + 1, zi + 1);
  return a + (b - a) * sx + (c - a) * sz + (a - b - c + d) * sx * sz;
}

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));

/** Inside-positive ellipse field, roughly in world units from the edge. */
function ell(x: number, z: number, cx: number, cz: number, rx: number, rz: number): number {
  return (1 - Math.hypot((x - cx) / rx, (z - cz) / rz)) * Math.min(rx, rz);
}

function segDist(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
  const dx = bx - ax;
  const dz = bz - az;
  const len2 = dx * dx + dz * dz;
  const t = len2 > 0 ? clamp(((px - ax) * dx + (pz - az) * dz) / len2, 0, 1) : 0;
  return Math.hypot(px - (ax + dx * t), pz - (az + dz * t));
}

type Poly = [number, number][];

function polyDist(px: number, pz: number, pts: Poly): number {
  let best = Infinity;
  for (let i = 0; i < pts.length - 1; i++) {
    const d = segDist(px, pz, pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1]);
    if (d < best) best = d;
  }
  return best;
}

/** Picks base / light / dark by a hash value so tone variation stays inside one stratum. */
const toneMixCache = new Map<number, number>();

/** Four-tone masonry pick: base, a half-step highlight, full highlight, and shadow stone. */
function tone3(base: number, light: number, dark: number, h: number): number {
  if (h < 0.4) return base;
  if (h < 0.62) {
    const key = base * 16777216 + light;
    let mid = toneMixCache.get(key);
    if (mid === undefined) {
      mid = new THREE.Color(base).lerp(new THREE.Color(light), 0.5).getHex();
      toneMixCache.set(key, mid);
    }
    return mid;
  }
  return h < 0.82 ? light : dark;
}

// ---------------------------------------------------------------------------
// 60° HEX-STAR MEGA-LANDMASS ANCHORS (SINGLE SOURCE OF TRUTH)
// ---------------------------------------------------------------------------
const T_FORGE = 4;
const T_TOWER = 6;
const T_BRIDGEHEAD = 4;
const WATER_T0 = -0.25;
const KEEL_MAX_DEPTH = 22;

/** Every outer biome anchor sits on this ring, exactly 60° apart (North = -Z, clockwise positive). */
export const HEX_RING_RADIUS = 92;
/** Outer biome radius (60u-wide landmasses) and the 64u-wide Central Sanctuary meadow. */
export const BIOME_RADIUS = 30;
export const SANCTUARY_RADIUS = 32;

/** Hex-ring anchor snapped onto the 0.25u voxel grid (<= 0.125u off the exact 60° ray). */
function hexAnchor(deg: number): { x: number; z: number } {
  const a = (deg * Math.PI) / 180;
  return {
    x: Math.round((Math.sin(a) * HEX_RING_RADIUS) / U) * U + 0,
    z: Math.round((-Math.cos(a) * HEX_RING_RADIUS) / U) * U + 0,
  };
}

type BiomeKey = 'sanctuary' | 'spark' | 'cloud' | 'banana' | 'forest' | 'candy' | 'crown';

interface IslandBodySpec {
  readonly id: string;
  readonly arenaIndex: number | null;
  readonly name: string;
  readonly biome: BiomeKey;
  /** Compass bearing in degrees clockwise from North (null = the Sanctuary at the hub). */
  readonly angle: number | null;
  readonly cx: number;
  readonly cz: number;
  readonly rx: number;
  readonly rz: number;
  readonly y: number;
  readonly keel: number;
  /** Bridge-Gate mask: 0 = always open, one bit per homework station that must be finished. */
  readonly gate: number;
}

function makeBody(
  id: string,
  arenaIndex: number | null,
  name: string,
  biome: BiomeKey,
  angle: number | null,
  y: number,
  keel: number,
): IslandBodySpec {
  const c = angle === null ? { x: 0, z: 0 } : hexAnchor(angle);
  const r = angle === null ? SANCTUARY_RADIUS : BIOME_RADIUS;
  const gate = arenaIndex === null ? GATE_ALL : arenaIndex === 0 ? 0 : gateBit(arenaIndex);
  return { id, arenaIndex, name, biome, angle, cx: c.x, cz: c.z, rx: r, rz: r, y, keel, gate };
}

const ISLAND_BODIES: readonly IslandBodySpec[] = [
  makeBody('sanctuary',     0,    'Central Sanctuary',             'sanctuary', null, 0,            16),
  makeBody('anvil-forge',   1,    'Poké-Peak Stadium',             'spark',     60,   T_FORGE,      13),
  makeBody('frost-clock',   2,    'Rainbow Pony Cloudsdale',       'cloud',     -60,  T_TOWER,      14),
  makeBody('number-quarry', 3,    'Minion Banana Lab',             'banana',    120,  0,            13),
  makeBody('insect-dome',   4,    'Ghibli Firefly Spirit Forest',  'forest',    -120, 0,            12),
  makeBody('cozy-cabin',    5,    'Sparkle Candy-Cat Bakery',      'candy',     180,  0,            13),
  makeBody('crown-vault',   null, 'Frostcrystal Crown Citadel',    'crown',     0,    T_BRIDGEHEAD, 12),
];

const bodyById = (id: string): IslandBodySpec => ISLAND_BODIES.find((b) => b.id === id)!;

interface ArchBridgeSpec {
  readonly id: string;
  readonly toIsland: string;
  /** Homework station (1..5) that materialises this bridge. */
  readonly station: number;
  readonly ax: number;
  readonly az: number;
  readonly ay: number;
  readonly bx: number;
  readonly bz: number;
  readonly by: number;
  readonly arch: number;
  readonly width: number;
  readonly lanternColor: number;
}

/** How far each radial bridge / ring link reaches onto the land at both ends. */
const BRIDGE_INSET = 2.5;

/** One radial homework bridge: Sanctuary rim -> biome rim, straight down the biome's 60° ray. */
function makeBridge(id: string, toIsland: string, arch: number, lanternColor: number): ArchBridgeSpec {
  const b = bodyById(toIsland);
  const d = Math.hypot(b.cx, b.cz);
  const ux = b.cx / d;
  const uz = b.cz / d;
  const r0 = SANCTUARY_RADIUS - BRIDGE_INSET;
  const r1 = d - (BIOME_RADIUS - BRIDGE_INSET);
  return {
    id,
    toIsland,
    station: b.arenaIndex as number,
    ax: ux * r0,
    az: uz * r0,
    ay: U,
    bx: ux * r1,
    bz: uz * r1,
    by: b.y + U,
    arch,
    width: 4.0,
    lanternColor,
  };
}

/** Bridge `i` is earned by homework Station `i + 1`. */
const ARCH_BRIDGES: readonly ArchBridgeSpec[] = [
  makeBridge('bridge-forge',      'anvil-forge',   0.75, PAL.emberHot),
  makeBridge('bridge-clocktower', 'frost-clock',   0.75, PAL.warmGlow),
  makeBridge('bridge-quarry',     'number-quarry', 1.25, PAL.goldPale),
  makeBridge('bridge-dome',       'insect-dome',   1.25, PAL.mint),
  makeBridge('bridge-cabin',      'cozy-cabin',    1.25, PAL.roseLight),
];

export type RingLinkKind = 'updraft' | 'slide' | 'bounce';

export interface RingLinkSpec {
  readonly id: string;
  readonly kind: RingLinkKind;
  readonly from: string;
  readonly to: string;
  readonly ax: number;
  readonly az: number;
  readonly ay: number;
  readonly bx: number;
  readonly bz: number;
  readonly by: number;
  readonly ux: number;
  readonly uz: number;
  readonly len: number;
  readonly width: number;
  /** Both neighbouring biomes must be open before the link is walkable. */
  readonly gate: number;
}

/** Outer-ring traversal order (clockwise from North) and the toy that rides each link. */
const RING_ORDER = ['crown-vault', 'anvil-forge', 'number-quarry', 'cozy-cabin', 'insect-dome', 'frost-clock'] as const;
const RING_KINDS: readonly RingLinkKind[] = ['updraft', 'slide', 'bounce', 'bounce', 'slide', 'updraft'];

export const RING_LINKS: readonly RingLinkSpec[] = RING_ORDER.map((fromId, i): RingLinkSpec => {
  const a = bodyById(fromId);
  const b = bodyById(RING_ORDER[(i + 1) % RING_ORDER.length]);
  const d = Math.hypot(b.cx - a.cx, b.cz - a.cz);
  const ux = (b.cx - a.cx) / d;
  const uz = (b.cz - a.cz) / d;
  const inset = BIOME_RADIUS - BRIDGE_INSET;
  return {
    id: `link-${a.biome}-${b.biome}`,
    kind: RING_KINDS[i],
    from: a.id,
    to: b.id,
    ax: a.cx + ux * inset,
    az: a.cz + uz * inset,
    ay: a.y + U,
    bx: b.cx - ux * inset,
    bz: b.cz - uz * inset,
    by: b.y + U,
    ux,
    uz,
    len: d - 2 * inset,
    width: 3.5,
    gate: a.gate | b.gate,
  };
});

const B_SPARK = bodyById('anvil-forge');
const B_CLOUD = bodyById('frost-clock');
const B_BANANA = bodyById('number-quarry');
const B_FOREST = bodyById('insect-dome');
const B_CANDY = bodyById('cozy-cabin');
const B_CROWN = bodyById('crown-vault');

const PLAZA = { x: 0, z: -3, r: 5.0 };
const SPAWN = { x: 3.0, y: 0, z: 4.4 };
/** Spark-Forge geode sheltered inside the striped Stadium dome (Station 1). */
const FORGE = { x: B_SPARK.cx + 2.25, z: B_SPARK.cz - 4.0 };
const STADIUM_R = 7.5;
/** Height of the Station 1 gem above the Spark-Peak meadow (clear of the 6.5u shell + gold finial). */
const STADIUM_GEM_LIFT = 10.2;
/** Rainbow Clocktower (Station 2). */
const TOWER = { x: B_CLOUD.cx - 4.0, z: B_CLOUD.cz - 6.0 };
/** Banana Lab terraced quarry pit (Station 3). */
const QUARRY = { x: B_BANANA.cx, z: B_BANANA.cz };
/** Insect Snow-Dome in the Firefly Spirit Forest (Station 4). */
const DOME = { x: B_FOREST.cx + 4.0, z: B_FOREST.cz - 9.0 };
/** Giant Camphor Spirit Tree + the turquoise Frozen Pond skating rink. */
const SPIRIT_TREE = { x: B_FOREST.cx - 7.75, z: B_FOREST.cz + 6.0 };
const RINK = { x: B_FOREST.cx + 10.0, z: B_FOREST.cz + 9.0, rx: 8.0, rz: 7.0 };
const EASEL_POS = { x: B_CANDY.cx + 8.5, z: B_CANDY.cz - 1.5 };
const FOUNTAIN_POS = { x: -11.0, z: 2.0 };
/**
 * v6 Weekly Monument plinth on Central Sanctuary's east lawn (mirrors the Wishing Fountain across the
 * North-South axis, between the NE and SE bridge walks). The Sanctuary Trophy Walk curves round its
 * far (east) side; nothing else may stand on this lawn.
 */
export const MONUMENT_SITE = { x: 12.5, z: 0.5 } as const;
export const MONUMENT_LAWN_RADIUS = 6.5;
const PIPS_YARD_DECK = (BUILD_GRID_X * BLOCK_SIZE) / 2; // 6.0u half-width around TERRACE_CENTER
/** Strawberry-wafer forecourt centre (south of the dollhouse cafe porch). */
const FORECOURT = { x: B_CANDY.cx + 0.5, z: B_CANDY.cz + 0.5 };
/** Two bold plunging rim waterfalls, mirrored across the North-South axis (Banana Lab + Firefly Forest). */
const WATERFALLS = [
  { x: B_BANANA.cx + 8.0, z: B_BANANA.cz + 16.0, dx: 0.5, dz: 0.866 },
  { x: B_FOREST.cx - 8.0, z: B_FOREST.cz + 16.0, dx: -0.5, dz: 0.866 },
] as const;

// ---------------------------------------------------------------------------
// v5.2 WALK-IN BIOME INTERIORS — six real rooms (single source of truth for the sculpt, the
// WalkMap blockers and the engine's interior camera zones)
// ---------------------------------------------------------------------------
type DoorSide = 'n' | 's' | 'e' | 'w';
/** 0.5u macro courses: 5.5u walls and a 4.0u-tall x 3.0u-wide always-open doorway. */
const ROOM_WALL_COURSES = 11;
const ROOM_DOOR_COURSES = 8;
const ROOM_DOOR_HALF = 1.5;

interface RoomDef {
  readonly id: string;
  readonly name: string;
  /** 1..5 = homework biome, 6 = Crown Citadel (5/5). */
  readonly biome: number;
  readonly body: IslandBodySpec;
  /** Inside faces of the walls (world units on the 0.5u lattice). */
  readonly x0: number;
  readonly x1: number;
  readonly z0: number;
  readonly z1: number;
  /** Wall the doorway is cut into (n = -z, s = +z, w = -x, e = +x) and its centre along that wall. */
  readonly door: DoorSide;
  readonly doorAt: number;
  readonly prop: { readonly id: string; readonly label: string; readonly x: number; readonly z: number; readonly colors: readonly number[] };
}

const ROOMS: readonly RoomDef[] = [
  {
    id: 'poke-center', name: 'Poké-Peak Center', biome: 1, body: B_SPARK,
    x0: 60, x1: 69, z0: -52, z1: -45, door: 's', doorAt: 64.5,
    prop: { id: 'healing-station', label: 'Crystal Healing Station', x: 64.5, z: -51.0, colors: [0x63e6be, 0xffffff, 0xff8787, 0xffd43b] },
  },
  {
    id: 'sky-cottage', name: 'Cloudsdale Sky Cottage', biome: 2, body: B_CLOUD,
    x0: -80, x1: -71, z0: -36, z1: -29, door: 'n', doorAt: -75.5,
    prop: { id: 'prism-loom', label: 'Rainbow Prism Loom', x: -75.5, z: -29.75, colors: [0xb197fc, 0x74c0fc, 0x7be495, 0xffe066, 0xffa94d, 0xff6b81] },
  },
  {
    id: 'banana-lab', name: 'Minion Banana Lab', biome: 3, body: B_BANANA,
    x0: 74, x1: 83, z0: 22, z1: 29, door: 'n', doorAt: 78.5,
    prop: { id: 'silly-button', label: 'Silly Lab Button', x: 78.5, z: 28.0, colors: [0xffe066, 0xff6b9d, 0x69db7c, 0xb197fc] },
  },
  {
    id: 'spirit-hollow', name: 'Spirit Tree Hollow', biome: 4, body: B_FOREST,
    x0: SPIRIT_TREE.x - 3.5, x1: SPIRIT_TREE.x + 3.5, z0: SPIRIT_TREE.z - 3.5, z1: SPIRIT_TREE.z + 3.5, door: 'e', doorAt: SPIRIT_TREE.z,
    prop: { id: 'lantern-bell', label: 'Spirit Lantern Bell', x: SPIRIT_TREE.x - 2.5, z: SPIRIT_TREE.z, colors: [0xffd966, 0x5eead4, 0xfff3bf, 0x9ef01a] },
  },
  {
    id: 'candy-bakery', name: 'Candy-Cat Frosted Café', biome: 5, body: B_CANDY,
    x0: -4.5, x1: 4.5, z0: B_CANDY.cz - 11, z1: B_CANDY.cz - 4, door: 's', doorAt: 0,
    prop: { id: 'service-bell', label: 'Bakery Service Bell', x: 0, z: B_CANDY.cz - 10.0, colors: [0xffd43b, 0xff8fb1, 0xffffff, 0x96f2d7] },
  },
  {
    id: 'throne-hall', name: 'Aurora Throne Hall', biome: 6, body: B_CROWN,
    x0: 5, x1: 14, z0: B_CROWN.cz + 12.5, z1: B_CROWN.cz + 19.5, door: 'w', doorAt: B_CROWN.cz + 16,
    prop: { id: 'crown-showcase', label: 'Frostcrystal Crown Showcase', x: 13.0, z: B_CROWN.cz + 16, colors: [0xc084fc, 0xfbbf24, 0x63e6be, 0xf472b6] },
  },
];
const roomById = (id: string): RoomDef => ROOMS.find((r) => r.id === id)!;
/** Banana Lab bay: a flat y = 0 notch cut into the north quarry terraces for the lab to stand in. */
const LAB_BAY = { x0: 72, x1: 85.5, z0: 20, z1: 31.5 };

function roomZone(r: RoomDef): InteriorZone {
  const alongX = r.door === 'n' || r.door === 's';
  const floorY = r.body.y + U;
  return {
    id: r.id,
    name: r.name,
    biome: r.biome,
    minX: r.x0,
    maxX: r.x1,
    minZ: r.z0,
    maxZ: r.z1,
    floorY,
    ceilY: r.body.y + ROOM_WALL_COURSES * 0.5,
    door: {
      x: alongX ? r.doorAt : r.door === 'w' ? r.x0 : r.x1,
      z: alongX ? (r.door === 'n' ? r.z0 : r.z1) : r.doorAt,
      nx: r.door === 'w' ? -1 : r.door === 'e' ? 1 : 0,
      nz: r.door === 'n' ? -1 : r.door === 's' ? 1 : 0,
      width: ROOM_DOOR_HALF * 2,
      height: ROOM_DOOR_COURSES * 0.5 - U,
    },
    prop: { id: r.prop.id, label: r.prop.label, x: r.prop.x, y: floorY + 1.1, z: r.prop.z, colors: r.prop.colors },
  };
}

/**
 * v5.2: the six walk-in biome interiors (NE Poké-Peak Center, NW Sky Cottage, SE Banana Lab,
 * SW Spirit Tree Hollow, S Candy-Cat Café, N Aurora Throne Hall). Each sits behind its biome's
 * Bridge Gate; the engine pulls the 3rd-person chase camera inside these boxes.
 */
export const INTERIOR_ZONES: readonly InteriorZone[] = ROOMS.map(roomZone);

/** True inside a room's wall band (the doorway slot stays open). Feeds the WalkMap sampler. */
function roomBlocks(r: RoomDef, x: number, z: number): boolean {
  if (x <= r.x0 - 0.5 || x >= r.x1 + 0.5 || z <= r.z0 - 0.5 || z >= r.z1 + 0.5) return false;
  if (x > r.x0 && x < r.x1 && z > r.z0 && z < r.z1) return false;
  const along = r.door === 'n' || r.door === 's' ? x : z;
  if (Math.abs(along - r.doorAt) < ROOM_DOOR_HALF) {
    if (r.door === 'n' ? z <= r.z0 : r.door === 's' ? z >= r.z1 : r.door === 'w' ? x <= r.x0 : x >= r.x1) return false;
  }
  return true;
}

/** Keep-out for pines, boulders, bushes and ground scatter: a room, its eaves and its doorstep apron. */
function nearRoom(x: number, z: number, margin: number): boolean {
  for (const r of ROOMS) {
    if (x > r.x0 - 0.5 - margin && x < r.x1 + 0.5 + margin && z > r.z0 - 0.5 - margin && z < r.z1 + 0.5 + margin) return true;
    const zone = roomZone(r).door;
    const ax = zone.x + zone.nx * 3.0;
    const az = zone.z + zone.nz * 3.0;
    if (Math.abs(x - ax) < 2.6 + margin * 0.5 && Math.abs(z - az) < 2.6 + margin * 0.5) return true;
  }
  return false;
}

export interface GlideLedgeSpec {
  readonly id: string;
  readonly bridgeId: string;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly dx: number;
  readonly dz: number;
  readonly color: number;
}

function makeBridgeGlideLedge(id: string, bridgeId: string, backOffset: number, color: number): GlideLedgeSpec {
  const br = ARCH_BRIDGES.find((b) => b.id === bridgeId)!;
  const dx = br.ax - br.bx;
  const dz = br.az - br.bz;
  const len = Math.hypot(dx, dz);
  const ux = dx / len;
  const uz = dz / len;
  return {
    id,
    bridgeId,
    x: br.bx - ux * backOffset,
    y: br.by, // Violet's standing height on the takeoff apron: one 0.25u course above the biome's snow
    z: br.bz - uz * backOffset,
    dx: ux,
    dz: uz,
    color,
  };
}

// Elevated Crystal-Wing Glide Overlook ledges aligned with the descending Cloudsdale (y=6) & Stadium (y=4) bridges
export const GLIDE_LEDGES: readonly GlideLedgeSpec[] = [
  makeBridgeGlideLedge('glide-clocktower', 'bridge-clocktower', 2.0, PAL.gold),
  makeBridgeGlideLedge('glide-forge', 'bridge-forge', 2.0, PAL.crystalPale),
] as const;

/** One row of the exact 60° biome anchor table (tests + closeout packet read this). */
export interface BiomeAnchorSpec {
  readonly id: string;
  readonly biome: string;
  readonly name: string;
  /** Homework station that unlocks the biome (1..5), or null for the 5/5 Crown Citadel. */
  readonly station: number | null;
  /** Compass bearing in degrees clockwise from North (-Z). */
  readonly angle: number;
  readonly x: number;
  readonly z: number;
  readonly radius: number;
  readonly elevation: number;
}

export const BIOME_ANCHORS: readonly BiomeAnchorSpec[] = ISLAND_BODIES.filter((b) => b.angle !== null).map((b) => ({
  id: b.id,
  biome: b.biome,
  name: b.name,
  station: b.arenaIndex,
  angle: b.angle as number,
  x: b.cx,
  z: b.cz,
  radius: b.rx,
  elevation: b.y,
}));

/** Short biome name shown on each Bridge Gate Pedestal: `Unlock Bridge #N · <name>`. */
export const BRIDGE_GATE_NAMES: readonly string[] = [
  'Poké-Peak',
  'Pony Cloudsdale',
  'Banana Lab',
  'Firefly Forest',
  'Candy-Cat Bakery',
];

/** Exported single source of truth for every island, bridge, hub, and harvest anchor. */
export const ARCHIPELAGO_ANCHORS: ArchipelagoAnchors = {
  spawn: new THREE.Vector3(SPAWN.x, SPAWN.y, SPAWN.z),
  plaza: new THREE.Vector3(PLAZA.x, 0, PLAZA.z),
  pipsYard: TERRACE_CENTER.clone(),
  vault: new THREE.Vector3(B_CROWN.cx, T_BRIDGEHEAD + U, B_CROWN.cz),
  islands: ISLAND_BODIES.map((b): ArchipelagoIslandAnchor => ({
    id: b.id,
    arenaIndex: b.arenaIndex,
    name: b.name,
    center: new THREE.Vector3(b.cx, b.y, b.cz),
    rx: b.rx,
    rz: b.rz,
    elevation: b.y,
  })),
  bridges: ARCH_BRIDGES.map((br): ArchipelagoBridgeAnchor => ({
    id: br.id,
    toIsland: br.toIsland,
    start: new THREE.Vector3(br.ax, br.ay, br.az),
    end: new THREE.Vector3(br.bx, br.by, br.bz),
    arch: br.arch,
    width: br.width,
  })),
  harvestSites: [
    // Five rich nodes ringing Pip's Yard & Sanctuary outer lawn (node 0 = amethyst geode right outside Pip's Yard West Gate!)
    { x: TERRACE_CENTER.x - 6.8, z: TERRACE_CENTER.z + 1.55, kind: 'geode' },
    { x: TERRACE_CENTER.x + 8.2, z: TERRACE_CENTER.z - 4.0, kind: 'vein' },
    { x: TERRACE_CENTER.x - 8.5, z: TERRACE_CENTER.z + 4.5, kind: 'log' },
    { x: TERRACE_CENTER.x + 8.2, z: TERRACE_CENTER.z + 3.5, kind: 'geode' },
    { x: TERRACE_CENTER.x + 9.5, z: -7.0, kind: 'log' },
    // Three glowing jelly geodes & veins inside the Banana Lab quarry pit
    { x: QUARRY.x - 6.0, z: QUARRY.z - 5.5, kind: 'geode' },
    { x: QUARRY.x + 6.5, z: QUARRY.z - 4.5, kind: 'vein' },
    { x: QUARRY.x + 5.5, z: QUARRY.z + 5.5, kind: 'geode' },
    // Mineable Evolution-Stone crystal veins on the Spark-Peak meadow
    { x: B_SPARK.cx - 9.0, z: B_SPARK.cz - 14.0, kind: 'vein' },
    { x: B_SPARK.cx + 15.0, z: B_SPARK.cz + 6.0, kind: 'vein' },
    { x: B_SPARK.cx - 2.0, z: B_SPARK.cz + 16.0, kind: 'geode' },
  ],
};

const BR = ARCH_BRIDGES;
const PATHS: Poly[] = [
  // Central Sanctuary: Grand North Stairs foot -> Plaza -> Pip's Yard North Gate
  [[0, -16.0], [0, 9.25]],
  // Radial spokes from the Plaza to the four diagonal Bridge Gate Pedestals
  [[PLAZA.x, PLAZA.z], [BR[0].ax, BR[0].az]],
  [[PLAZA.x, PLAZA.z], [BR[1].ax, BR[1].az]],
  [[0, 5.0], [BR[2].ax, BR[2].az]],
  [[0, 5.0], [BR[3].ax, BR[3].az]],
  // Pip's Yard South Gate -> the Bakery Bridge Gate
  [[0, 22.5], [BR[4].ax, BR[4].az]],
  [[-4.5, -1.0], [-10.0, 2.0]],
  // Spark-Peak meadow walk: bridge -> glide ledge -> Stadium south arch
  [[BR[0].bx, BR[0].bz], [GLIDE_LEDGES[1].x, GLIDE_LEDGES[1].z], [FORGE.x - 9.0, FORGE.z + 12.0], [FORGE.x, FORGE.z + 10.0]],
  // Cloudsdale walk: bridge -> glide ledge -> Rainbow Clocktower market
  [[BR[1].bx, BR[1].bz], [GLIDE_LEDGES[0].x, GLIDE_LEDGES[0].z], [TOWER.x + 9.0, TOWER.z + 8.0], [TOWER.x + 3.0, TOWER.z + 5.0]],
  // Banana Lab walk: bridge -> west quarry mouth -> pit floor
  [[BR[2].bx, BR[2].bz], [QUARRY.x - 21.5, QUARRY.z - 6.0], [QUARRY.x - 19.0, QUARRY.z], [QUARRY.x - 8.0, QUARRY.z]],
  // Firefly Spirit Forest walk: bridge -> Insect Snow-Dome -> Spirit Tree -> skating rink
  [[BR[3].bx, BR[3].bz], [DOME.x + 9.0, DOME.z - 2.0], [DOME.x + 4.5, DOME.z + 1.0]],
  [[DOME.x + 4.5, DOME.z + 1.0], [B_FOREST.cx + 2.0, B_FOREST.cz + 2.0], [RINK.x - 6.0, RINK.z - 5.0]],
  // Candy-Cat Bakery walk: bridge -> round the dollhouse cafe -> strawberry forecourt
  [[BR[4].bx, BR[4].bz], [B_CANDY.cx - 7.5, B_CANDY.cz - 14.0], [B_CANDY.cx - 8.0, B_CANDY.cz - 2.0], [FORECOURT.x - 3.0, FORECOURT.z + 1.0]],
  // Crown Citadel royal walk: Rainbow Bridge landing -> Vault dais
  [[B_CROWN.cx, B_CROWN.cz + BIOME_RADIUS], [B_CROWN.cx, B_CROWN.cz + 4.0]],
  // v5.2 doorstep spurs: a paved walk from each biome's main path to its walk-in interior
  [[FORGE.x - 9.0, FORGE.z + 12.0], [64.5, -41.0], [64.5, -44.0]],
  [[TOWER.x + 9.0, TOWER.z + 8.0], [-75.5, -39.5], [-75.5, -37.0]],
  [[RING_LINKS[1].bx, RING_LINKS[1].bz + 1.0], [78.5, 21.0]],
  [[B_FOREST.cx + 2.0, B_FOREST.cz + 2.0], [SPIRIT_TREE.x + 5.0, SPIRIT_TREE.z]],
  [[0, B_CANDY.cz - 3.0], [FORECOURT.x, FORECOURT.z - 1.5]],
  [[B_CROWN.cx, B_CROWN.cz + 16.0], [4.0, B_CROWN.cz + 16.0]],
];

/**
 * Inside-positive outline field of island `b` (organic sculpted cliff edge). The rim noise is a
 * function of |x|, so the whole landmass outline mirrors exactly across the North-South axis.
 */
function islandField(x: number, z: number, b: IslandBodySpec): number {
  const dx = x - b.cx;
  const dz = z - b.cz;
  if (Math.abs(dx) > b.rx + 3 || Math.abs(dz) > b.rz + 3) return -99;
  const f = ell(x, z, b.cx, b.cz, b.rx, b.rz);
  const n = (vnoise2(Math.abs(x) * 0.19 + Math.abs(b.cx) * 0.13 + 11.3, z * 0.19 + b.cz * 0.17 + 7.9) - 0.5) * 1.45;
  return f + n;
}

/** Returns the dominant island body containing (x, z) and its inside-positive edge distance. */
function nearestIsland(x: number, z: number): { body: IslandBodySpec | null; edge: number } {
  let bestBody: IslandBodySpec | null = null;
  let bestEdge = -99;
  for (let i = 0; i < ISLAND_BODIES.length; i++) {
    const b = ISLAND_BODIES[i];
    const e = islandField(x, z, b);
    if (e > bestEdge) {
      bestEdge = e;
      bestBody = b;
    }
  }
  return { body: bestEdge > 0 ? bestBody : null, edge: bestEdge };
}

function outlineField(x: number, z: number): number {
  return nearestIsland(x, z).edge;
}

/** Inside-positive field of the walkable turquoise Frozen Pond skating rink (Firefly Spirit Forest). */
function rinkField(x: number, z: number): number {
  return ell(x, z, RINK.x, RINK.z, RINK.rx, RINK.rz);
}

const K_SNOW = 0;
const K_PATH = 1;
const K_PLAZA = 2;
const K_STAIR = 3;
const K_CURB = 4;
const K_QUARRY = 5;
const K_YARD = 6;
// (7 and 8 were the carved pond bed / bank: the Frozen Pond is now walkable K_ICE)
const K_PARAPET = 9;
const K_PAD = 10;
// v5.0 themed biome ground covers (one per outer landmass) + walkable frozen-pond ice
const K_GRASS = 11;
const K_CLOUD = 12;
const K_BANANA = 13;
const K_MOSS = 14;
const K_CANDY = 15;
const K_ROYAL = 16;
const K_ICE = 17;

const GROUND_KIND: Record<BiomeKey, number> = {
  sanctuary: K_SNOW,
  spark: K_GRASS,
  cloud: K_CLOUD,
  banana: K_BANANA,
  forest: K_MOSS,
  candy: K_CANDY,
  crown: K_ROYAL,
};

/** Open, plantable ground (snow or a biome's own cover) as opposed to paving, pads, ice or stone. */
const isGroundKind = (kind: number): boolean => kind === K_SNOW || (kind >= K_GRASS && kind <= K_ROYAL);

function inRect(x: number, z: number, x0: number, x1: number, z0: number, z1: number): boolean {
  return x >= x0 && x < x1 && z >= z0 && z < z1;
}

/** Semicircular strawberry-wafer forecourt in front of the Candy-Cat Bakery porch. */
function inForecourt(x: number, z: number): boolean {
  return z >= FORECOURT.z - 2.5 && ell(x, z, FORECOURT.x, FORECOURT.z, 7.5, 4.2) > 0;
}

interface Surf {
  h: number;
  kind: number;
  water: number; // NaN when dry
  deep: number;
}

/** Analytic top surface (world units, even 2.0u macro-terrain elevations) for any hex-star column. */
function surfaceAt(x: number, z: number): Surf {
  const { body } = nearestIsland(x, z);
  if (!body) return { h: 0, kind: K_SNOW, water: NaN, deep: 0 };

  let h = body.y;
  const ground = GROUND_KIND[body.biome];
  let kind = ground;

  switch (body.biome) {
    case 'sanctuary': {
      // North Bridgehead plateau (y = 4) launching the 5-Span Rainbow Bridge due North off the rim
      if (Math.abs(x) < 6.0 && z < -24.0) {
        h = T_BRIDGEHEAD;
        kind = Math.abs(x) < 4.0 ? K_PATH : K_SNOW;
      } else if (Math.max(Math.abs(x - TERRACE_CENTER.x), Math.abs(z - TERRACE_CENTER.z)) <= PIPS_YARD_DECK + 0.75) {
        kind = K_PAD;
      } else if (Math.hypot(x - PLAZA.x, z - PLAZA.z) < PLAZA.r) {
        kind = K_PLAZA;
      }
      break;
    }
    case 'spark': {
      // Stadium floor under the striped dome + a grassy lookout knoll (y = 6) on the far north-east rim
      if (Math.hypot(x - FORGE.x, z - FORGE.z) < STADIUM_R + 1.0) kind = K_YARD;
      else if (ell(x, z, body.cx + 15.0, body.cz - 15.0, 8.0, 7.0) > 0) h = T_FORGE + 2;
      break;
    }
    case 'cloud': {
      // Rainbow Clocktower market square + two cotton-candy cloud hills (y = 8)
      if (inRect(x, z, TOWER.x - 3.5, TOWER.x + 8.5, TOWER.z - 2.5, TOWER.z + 6.0)) kind = K_PATH;
      else if (ell(x, z, body.cx - 13.0, body.cz + 15.0, 8.0, 6.5) > 0 || ell(x, z, body.cx + 14.0, body.cz - 16.0, 7.0, 6.0) > 0) {
        h = T_TOWER + 2;
      }
      break;
    }
    case 'banana': {
      // Banana-yellow terraced quarry: y = 0 pit floor + open west mouth, stepping 2 -> 4 -> 2 back to the meadow
      const qr = Math.hypot(x - QUARRY.x, z - QUARRY.z);
      const inMouth = x < QUARRY.x - 4.0 && z > QUARRY.z - 4.5 && z < QUARRY.z + 4.5;
      // v5.2: the Banana Lab bay, a flat notch cut into the north terraces for the walk-in lab
      if (inRect(x, z, LAB_BAY.x0, LAB_BAY.x1, LAB_BAY.z0, LAB_BAY.z1)) break;
      if (qr < 9.5 || inMouth) kind = qr < 7.5 ? K_QUARRY : ground;
      else if (qr < 13.5) h = 2;
      else if (qr < 17.5) h = 4;
      else if (qr < 20.0) h = 2;
      break;
    }
    case 'forest': {
      // Walkable turquoise Frozen Pond rink + a sheltered pine ridge (y = 2) behind the Spirit Tree
      if (rinkField(x, z) > 0) kind = K_ICE;
      else if (ell(x, z, body.cx - 16.0, body.cz - 12.0, 8.0, 7.0) > 0) h = 2;
      break;
    }
    case 'candy': {
      // Strawberry-wafer forecourt + a mint-frosting sprinkle hill (y = 2) east of the cookie garden
      if (inForecourt(x, z)) kind = K_PATH;
      else if (ell(x, z, body.cx + 17.0, body.cz - 10.0, 7.0, 6.0) > 0) h = 2;
      break;
    }
    default:
      break;
  }

  if (isGroundKind(kind) && h === body.y) {
    for (let i = 0; i < PATHS.length; i++) {
      if (polyDist(x, z, PATHS[i]) < 1.45) {
        kind = K_PATH;
        break;
      }
    }
  }

  return { h, kind, water: NaN, deep: 0 };
}

interface KeelFang {
  x: number;
  z: number;
  r: number;
  len: number;
}

const FANG_CELL = 4.0;

/** Deterministic stalactite fang seeded beneath island keels. */
function keelFangAt(ix: number, iz: number): KeelFang | null {
  if (hash2(ix * 7 + 3, iz * 13 + 5) < 0.56) return null;
  return {
    x: (ix + 0.25 + 0.5 * hash2(ix + 91, iz + 47)) * FANG_CELL,
    z: (iz + 0.25 + 0.5 * hash2(ix + 17, iz + 63)) * FANG_CELL,
    r: 1.8 + 1.4 * hash2(ix + 11, iz + 71),
    len: 3.0 + 6.5 * Math.pow(hash2(ix + 29, iz + 3), 1.2),
  };
}

function keelFangDepth(x: number, z: number): number {
  const ix = Math.floor(x / FANG_CELL);
  const iz = Math.floor(z / FANG_CELL);
  let best = 0;
  for (let dx = -1; dx <= 1; dx++) {
    for (let dz = -1; dz <= 1; dz++) {
      const f = keelFangAt(ix + dx, iz + dz);
      if (!f) continue;
      const dist = Math.hypot(x - f.x, z - f.z);
      if (dist >= f.r) continue;
      best = Math.max(best, f.len * Math.pow(1 - dist / f.r, 0.75));
    }
  }
  return best;
}

function keelDepth(x: number, z: number, edge: number, body: IslandBodySpec, rough = true): number {
  const e = Math.max(0, edge);
  const rx = Math.max(1, body.rx * 0.65);
  const rz = Math.max(1, body.rz * 0.65);
  const r2 = ((x - body.cx) / rx) ** 2 + ((z - body.cz) / rz) ** 2;
  let d = 1.5 + 1.8 * Math.min(e, 4.5) + body.keel * Math.exp(-r2 * 1.15);
  if (rough) {
    const hb = hash2(Math.floor(x / 2) + 300, Math.floor(z / 2) + 200);
    d += (hb - 0.45) * (1.0 + 0.08 * d);
    d += keelFangDepth(x, z) * Math.min(1, Math.max(0, e - 1.2) / 3.0);
  }
  return Math.min(KEEL_MAX_DEPTH, Math.max(2.0, d));
}

// ---------------------------------------------------------------------------
// HEIGHT-BANDED STRATA (strictly by elevation)
// ---------------------------------------------------------------------------
function stoneTone(base: number, light: number, dark: number, h: number): number {
  return h < 0.6 ? base : h < 0.82 ? light : dark;
}

function strataColor(gx: number, gy: number, gz: number, ultra: boolean): number {
  const x = gx * U;
  const z = gz * U;
  if (!ultra) {
    const yc = (gy + 0.5) * U;
    return yc > 4.5 ? PAL.frost : yc > -1.8 ? PAL.cream : yc > -7.2 ? PAL.slate : yc > -14.0 ? PAL.ameth : PAL.indigo;
  }
  const y = (gy + 0.5) * U + 0.55 * Math.sin(x * 0.25 + z * 0.22) + 0.28 * Math.sin(x * 0.6 - z * 0.5);
  const course = gy >> 2;
  const h = hash3((gx >> 2) + (course & 1), course, (gz >> 2) + (course & 1));
  if (y > 4.6) return stoneTone(PAL.frost, PAL.snowShade, PAL.frostDark, h);
  if (y > -1.5) return stoneTone(PAL.cream, PAL.creamLight, PAL.creamDark, h);
  if (y > -7.2) return stoneTone(PAL.slate, PAL.slateLight, PAL.slateDark, h);
  if (y > -14.0) return stoneTone(PAL.ameth, PAL.amethLight, PAL.amethDark, h);
  return stoneTone(PAL.indigo, PAL.indigoLight, PAL.indigoDark, h);
}

/** Coherent diagonal geode seams inside the amethyst / indigo keel. */
function keelVein(gx: number, gy: number, gz: number): number {
  const x = gx * U;
  const y = gy * U;
  const z = gz * U;
  if (y > -4.5) return 0;
  if (vnoise2(x * 0.16 + 40.5, z * 0.16 + 20.5) < 0.52) return 0;
  const v = (x * 0.24 + y * 0.44 - z * 0.22) * 0.36;
  const band = Math.abs(v - Math.floor(v) - 0.5);
  if (band > 0.08) return 0;
  if (band < 0.024) return PAL.iceCrystal;
  return vnoise2(x * 0.22 + 5.5, y * 0.22 + 8.5) > 0.5 ? PAL.crystal : PAL.rose;
}

// ---------------------------------------------------------------------------
// HOLLOW-SHELL 1.0u TERRAIN GENERATOR (surface + exposed cliff/keel faces only)
// ---------------------------------------------------------------------------
const NB4: [number, number][] = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const NO_WATER = -30000;

interface Terrain {
  s: number;
  cu: number;
  minI: number;
  minJ: number;
  w: number;
  d: number;
  exists: Uint8Array;
  top: Int16Array;
  bot: Int16Array;
  kind: Uint8Array;
  /** Index into ISLAND_BODIES of the landmass that owns each column. */
  bio: Uint8Array;
  waterTop: Int16Array;
  lip: Set<number>;
  boxes: MergedVoxelBox[];
}

function terrainIndex(t: Terrain, ci: number, cj: number): number {
  const i = ci - t.minI;
  const j = cj - t.minJ;
  if (i < 0 || j < 0 || i >= t.w || j >= t.d) return -1;
  return i + j * t.w;
}

/** Fine-grid solidity of the drawn terrain (used to trim props + bake AO). */
function terrainSolid(t: Terrain, gx: number, gy: number, gz: number): boolean {
  const ci = Math.floor(gx / t.s);
  const cj = Math.floor(gz / t.s);
  const k = Math.floor(gy / t.s);
  const idx = terrainIndex(t, ci, cj);
  if (idx < 0) return false;
  if (t.exists[idx] && k >= t.bot[idx] && k < t.top[idx]) return true;
  return t.lip.has(cellKey(ci, k, cj));
}

/** Themed biome colours shared by the macro terrain tops, cliff skirts and prop re-skins. */
const BIO = {
  grass: 0x3fbf72,
  grassLight: 0x58d68a,
  grassDeep: 0x2fa862,
  stadiumRed: 0xe2574c,
  stadiumRedDeep: 0xc23f3a,
  stadiumWhite: 0xf6f5fb,
  clay: 0xb9643e,
  spark: 0xffd93b,
  sparkDeep: 0xf2b824,
  cloud: 0xfdf7ff,
  cloudPink: 0xffd9ec,
  cloudBlue: 0xd6ecff,
  cloudLilac: 0xe6dcff,
  banana: 0xffd84a,
  bananaLight: 0xffe680,
  bananaDeep: 0xf2b824,
  bananaPeel: 0xe0a21a,
  labFloor: 0xfff3c4,
  labFloorAlt: 0xffe9a0,
  overall: 0x3f7fd9,
  goggle: 0xc9d3e6,
  jellyPink: 0xff7eb6,
  jellyGreen: 0x7dea9a,
  jellyPurple: 0xb98cff,
  moss: 0x62b274,
  mossLight: 0x86cf8f,
  mossDeep: 0x4b9a63,
  bark: 0x6b4a34,
  barkDeep: 0x543726,
  canopy: 0x3d9960,
  canopyLight: 0x57b877,
  canopyDeep: 0x2c7d50,
  rink: 0x9eeaf2,
  rinkDeep: 0x7fdcea,
  strawberry: 0xff9fc2,
  strawberryDeep: 0xf0749f,
  strawberryCream: 0xffd3e2,
  mintFrost: 0xc9f4e2,
  mintDeep: 0x8fe3c5,
  vanilla: 0xfff3e2,
  wafer: 0xf2cf9a,
  cookie: 0xd9a066,
  choc: 0x7a4630,
  sponge: 0x8a5236,
  royal: 0xb9a2ee,
  royalDeep: 0xa48be4,
  royalGold: 0xf4d27a,
} as const;

/** Top colour of one 2.0u macro terrain block (`gx`, `gz` = its fine-cell origin). */
function surfaceTopColor(kind: number, gx: number, gz: number, h: number, _deep: number, ultra: boolean): number {
  const x = (gx + 4) * U;
  const z = (gz + 4) * U;
  const bi = gx >> 3;
  const bj = gz >> 3;
  const check = ((bi + bj) & 1) === 0;
  switch (kind) {
    case K_PATH: {
      if (!ultra) return PAL.cobble;
      return tone3(PAL.cobble, PAL.cobbleLight, PAL.cobbleDark, hash2(bi, bj));
    }
    case K_PAD:
      return PAL.cream;
    case K_PLAZA: {
      const r = Math.hypot(x - PLAZA.x, z - PLAZA.z);
      if (r > PLAZA.r - 1.6) return PAL.roseLight;
      if (!ultra) return PAL.cobble;
      return check ? PAL.cobble : PAL.cobbleLight;
    }
    case K_STAIR:
      return PAL.creamLight;
    case K_CURB:
      return PAL.creamDark;
    case K_PARAPET:
      return PAL.creamLight;
    case K_QUARRY:
      return check ? BIO.labFloor : BIO.labFloorAlt;
    case K_YARD:
      return check ? BIO.stadiumWhite : BIO.stadiumRed;
    case K_GRASS: {
      if (!ultra) return BIO.grass;
      const n = vnoise2(x * 0.11 + 3.1, z * 0.11 + 9.7);
      const streak = Math.sin(x * 0.35 + z * 0.22 + n * 3.2);
      return streak > 0.55 ? BIO.grassLight : n > 0.62 ? BIO.grassDeep : BIO.grass;
    }
    case K_CLOUD: {
      const n = vnoise2(x * 0.09 + 41.3, z * 0.09 + 17.9);
      return n > 0.62 ? BIO.cloudPink : n < 0.38 ? BIO.cloudBlue : BIO.cloud;
    }
    case K_BANANA:
      return h >= 4 ? BIO.bananaLight : h >= 2 ? BIO.banana : check ? BIO.banana : BIO.bananaDeep;
    case K_MOSS: {
      if (!ultra) return BIO.moss;
      const n = vnoise2(x * 0.13 + 7.7, z * 0.13 + 23.4);
      return n > 0.64 ? BIO.mossLight : n < 0.36 ? BIO.mossDeep : BIO.moss;
    }
    case K_CANDY:
      return check ? BIO.strawberryCream : BIO.mintFrost;
    case K_ROYAL:
      return (bi & 3) === 0 || (bj & 3) === 0 ? BIO.royalGold : check ? BIO.royal : BIO.royalDeep;
    case K_ICE:
      return check ? BIO.rink : BIO.rinkDeep;
    default: {
      if (!ultra) return PAL.snow;
      const streak = Math.sin(x * 0.35 + z * 0.22 + vnoise2(x * 0.16, z * 0.16) * 3.2);
      return streak > 0.72 ? PAL.snowShade : PAL.snow;
    }
  }
}

/**
 * Themed cliff courses directly under each biome's top block (cake layers, cloud billows, banana
 * strata, mossy loam...). Returns 0 to fall back to the shared height-banded keel strata.
 */
function biomeSkirtColor(biome: BiomeKey, depth: number, ci: number, cj: number): number {
  switch (biome) {
    case 'spark':
      return depth === 1 ? BIO.clay : depth === 2 ? BIO.stadiumWhite : depth === 3 ? BIO.stadiumRedDeep : 0;
    case 'cloud':
      if (depth > 3) return 0;
      return ((ci + cj + depth) & 1) === 0 ? BIO.cloud : depth === 2 ? BIO.cloudPink : BIO.cloudBlue;
    case 'banana':
      return depth === 1 ? BIO.bananaDeep : depth === 2 ? BIO.bananaLight : depth === 3 ? BIO.bananaPeel : 0;
    case 'forest':
      return depth === 1 ? BIO.mossDeep : depth === 2 ? BIO.bark : depth === 3 ? BIO.barkDeep : 0;
    case 'candy':
      return depth === 1 ? BIO.vanilla : depth === 2 ? BIO.sponge : depth === 3 ? BIO.strawberry : depth === 4 ? BIO.choc : 0;
    case 'crown':
      return depth === 1 ? BIO.royalGold : depth === 2 ? PAL.amethLight : depth === 3 ? PAL.ameth : 0;
    default:
      return 0;
  }
}

function generateTerrain(lod: IslandLod, propSolid: (gx: number, gy: number, gz: number) => boolean): Terrain {
  const ultra = lod === 'ultra';
  // True 2.0u hollow-shell macro terrain blocks (8x the fine 0.25u voxel pitch) across the ~220u x 244u hex-star.
  // The lattice is centred on x = 0, so the sculpted landmass mirrors exactly across the North-South axis.
  const s = 8;
  const cu = s * U; // 2.0 world units per macro terrain block
  const reachX = Math.ceil((Math.max(...ISLAND_BODIES.map((b) => Math.abs(b.cx) + b.rx)) + 4) / cu);
  const reachZ = Math.ceil((Math.max(...ISLAND_BODIES.map((b) => Math.abs(b.cz) + b.rz)) + 4) / cu);
  const minI = -reachX;
  const maxI = reachX - 1;
  const minJ = -reachZ;
  const maxJ = reachZ - 1;
  const w = maxI - minI + 1;
  const d = maxJ - minJ + 1;
  const t: Terrain = {
    s,
    cu,
    minI,
    minJ,
    w,
    d,
    exists: new Uint8Array(w * d),
    top: new Int16Array(w * d),
    bot: new Int16Array(w * d),
    kind: new Uint8Array(w * d),
    bio: new Uint8Array(w * d),
    waterTop: new Int16Array(w * d).fill(NO_WATER),
    lip: new Set<number>(),
    boxes: [],
  };
  const deepArr = new Uint8Array(w * d);
  const surfH = new Float32Array(w * d);

  for (let cj = minJ; cj <= maxJ; cj++) {
    for (let ci = minI; ci <= maxI; ci++) {
      const x = (ci + 0.5) * cu;
      const z = (cj + 0.5) * cu;
      const hit = nearestIsland(x, z);
      if (!hit.body || hit.edge <= 0) continue;
      const idx = terrainIndex(t, ci, cj);
      const sf = surfaceAt(x, z);
      const topC = Math.round(sf.h / cu);
      const botC = Math.min(topC - 2, Math.floor((hit.body.y - keelDepth(x, z, hit.edge, hit.body, ultra)) / cu));
      t.exists[idx] = 1;
      t.top[idx] = topC;
      t.bot[idx] = botC;
      t.kind[idx] = sf.kind;
      t.bio[idx] = ISLAND_BODIES.indexOf(hit.body);
      deepArr[idx] = sf.deep;
      surfH[idx] = sf.h;
    }
  }

  const tvb = new VoxelBuilder();
  const solidT = (ci: number, k: number, cj: number): boolean => {
    const idx = terrainIndex(t, ci, cj);
    if (idx >= 0 && t.exists[idx] && k >= t.bot[idx] && k < t.top[idx]) return true;
    if (t.lip.has(cellKey(ci, k, cj))) return true;
    return ultra ? propSolid(ci * s + 1, k * s + 1, cj * s + 1) : false;
  };

  // Subtle snowdrift overhang lips along outer snow cliffs in Ultra mode
  const lipCells: [number, number, number][] = [];
  if (ultra) {
    for (let cj = minJ - 1; cj <= maxJ + 1; cj++) {
      for (let ci = minI - 1; ci <= maxI + 1; ci++) {
        const idx = terrainIndex(t, ci, cj);
        const own = idx >= 0 && t.exists[idx] === 1;
        if (own) continue;
        const x = (ci + 0.5) * cu;
        const z = (cj + 0.5) * cu;
        if (vnoise2(x * 0.42 + 50.5, z * 0.42 + 80.5) < 0.62) continue;
        for (const [dx, dz] of NB4) {
          const nIdx = terrainIndex(t, ci + dx, cj + dz);
          if (nIdx < 0 || !t.exists[nIdx] || t.kind[nIdx] !== K_SNOW || t.waterTop[nIdx] !== NO_WATER) continue;
          const nt = t.top[nIdx];
          if (propSolid(ci * s + 1, (nt - 1) * s + 1, cj * s + 1)) continue;
          lipCells.push([ci, nt - 1, cj]);
          break;
        }
      }
    }
    for (const [ci, k, cj] of lipCells) t.lip.add(cellKey(ci, k, cj));
  }

  const emit = (ci: number, k: number, cj: number, color: number, opts: VoxelAddOptions, shade: boolean): void => {
    let col = color;
    if (ultra && shade) {
      let open = 0;
      if (!solidT(ci + 1, k, cj)) open++;
      if (!solidT(ci - 1, k, cj)) open++;
      if (!solidT(ci, k + 1, cj)) open++;
      if (!solidT(ci, k - 1, cj)) open++;
      if (!solidT(ci, k, cj + 1)) open++;
      if (!solidT(ci, k, cj - 1)) open++;
      if (!solidT(ci + 1, k + 1, cj)) open++;
      if (!solidT(ci + 1, k - 1, cj)) open++;
      if (!solidT(ci - 1, k + 1, cj)) open++;
      if (!solidT(ci - 1, k - 1, cj)) open++;
      if (!solidT(ci + 1, k, cj + 1)) open++;
      if (!solidT(ci + 1, k, cj - 1)) open++;
      if (!solidT(ci - 1, k, cj + 1)) open++;
      if (!solidT(ci - 1, k, cj - 1)) open++;
      if (!solidT(ci, k + 1, cj + 1)) open++;
      if (!solidT(ci, k + 1, cj - 1)) open++;
      if (!solidT(ci, k - 1, cj + 1)) open++;
      if (!solidT(ci, k - 1, cj - 1)) open++;
      col = shadeVoxelColor(color, aoLevelFromOpenCount(open));
    }
    tvb.setCell(ci, k, cj, col, opts);
  };

  // Hollow-shell pass: emit ONLY top surface + exposed cliff/keel faces (zero hidden interior fill)
  for (let cj = minJ; cj <= maxJ; cj++) {
    for (let ci = minI; ci <= maxI; ci++) {
      const idx = terrainIndex(t, ci, cj);
      if (!t.exists[idx]) continue;
      const T = t.top[idx];
      const B = t.bot[idx];
      const kind = t.kind[idx];
      let minNT = 30000;
      let maxNB = -30000;
      for (const [dx, dz] of NB4) {
        const nIdx = terrainIndex(t, ci + dx, cj + dz);
        if (nIdx < 0 || !t.exists[nIdx]) {
          minNT = -30000;
          maxNB = 30000;
        } else {
          if (t.top[nIdx] < minNT) minNT = t.top[nIdx];
          if (t.bot[nIdx] > maxNB) maxNB = t.bot[nIdx];
        }
      }
      const gxF = ci * s;
      const gzF = cj * s;
      const upperLow = Math.max(B, Math.min(T - 1, minNT));
      const lowerHigh = Math.min(upperLow - 1, Math.max(B, maxNB - 1));

      const biome = ISLAND_BODIES[t.bio[idx]].biome;
      const emitCell = (k: number): void => {
        const depth = T - 1 - k;
        const gyF = k * s;
        if (depth === 0) {
          const col = surfaceTopColor(kind, gxF, gzF, surfH[idx], deepArr[idx], ultra);
          if (kind === K_ICE) {
            emit(ci, k, cj, col, CRM, false); // glossy turquoise frozen-pond ice
            return;
          }
          const hero = kind === K_PATH || kind === K_PLAZA || kind === K_STAIR || kind === K_CURB || kind === K_YARD;
          emit(ci, k, cj, col, hero ? MH : MI, true);
          return;
        }
        // Glowing jelly geodes studding the Banana Lab terraces / Evolution-Stone seams in the Spark-Peak cliffs
        if (depth === 1 && biome === 'banana' && ((ci * 3 + cj * 5) & 3) === 0) {
          const pick = (ci + cj * 2) % 3;
          emit(ci, k, cj, pick === 0 ? BIO.jellyPink : pick === 1 ? BIO.jellyGreen : BIO.jellyPurple, CRM, false);
          return;
        }
        if (depth === 2 && biome === 'spark' && ((ci * 5 + cj * 3) % 7) === 0) {
          emit(ci, k, cj, (ci + cj) % 2 === 0 ? PAL.mint : PAL.iceCrystal, CRM, false);
          return;
        }
        const skirt = biomeSkirtColor(biome, depth, ci, cj);
        if (skirt !== 0) {
          emit(ci, k, cj, skirt, MI, true);
          return;
        }
        if (ultra) {
          const vein = keelVein(gxF, gyF, gzF);
          if (vein !== 0) {
            emit(ci, k, cj, vein, vein === PAL.iceCrystal ? CRM : CR, false);
            return;
          }
        }
        emit(ci, k, cj, strataColor(gxF, gyF, gzF, ultra), MI, true);
      };

      for (let k = T - 1; k >= upperLow; k--) emitCell(k);
      for (let k = lowerHigh; k >= B; k--) emitCell(k);
    }
  }

  for (const [ci, k, cj] of lipCells) {
    if (!tvb.hasCell(ci, k, cj)) emit(ci, k, cj, PAL.snow, MI, true);
  }

  // Greedy-merge on the 1.0u lattice clamped strictly to WORLD_CHUNK_SIZE (16u x 16u) boundaries
  const merged = tvb.computeMergedBoxes(Math.max(1, Math.round(WORLD_CHUNK_SIZE / cu)));
  const shift = ((s - 1) * U) / 2;
  for (const b of merged) {
    b.cx = b.cx * s + shift;
    b.cy = b.cy * s + shift;
    b.cz = b.cz * s + shift;
    b.sx *= s;
    b.sy *= s;
    b.sz *= s;
  }
  t.boxes = merged;
  return t;
}

function terrainTopAt(t: Terrain, x: number, z: number): number {
  const idx = terrainIndex(t, Math.floor(x / t.cu), Math.floor(z / t.cu));
  if (idx < 0 || !t.exists[idx]) return -999;
  if (t.waterTop[idx] !== NO_WATER) return -999;
  return t.top[idx] * t.cu;
}

function terrainBottomAt(t: Terrain, x: number, z: number): number {
  const idx = terrainIndex(t, Math.floor(x / t.cu), Math.floor(z / t.cu));
  if (idx < 0 || !t.exists[idx]) return 0;
  return t.bot[idx] * t.cu;
}

// ---------------------------------------------------------------------------
// SCULPT HELPERS (grid coordinates, 1 cell = 0.25u)
// ---------------------------------------------------------------------------
interface SculptCtx {
  vb: VoxelBuilder;
  ultra: boolean;
  /** Walk-over floor decals (pads, piano keys, capture-orb tiles): cells Violet stands ON, never bumps into. */
  inlay: Set<number>;
  /** Extra walk blockers for macro-lattice shapes that are not fine cells in `vb` (domes, trunks, arch feet). */
  blockers: ((x: number, z: number) => boolean)[];
  /** Macro boxes appended straight into the instanced buckets (0.5u-2.0u lattices, yawed ring-link slabs). */
  macro: MergedVoxelBox[];
  /** v5.2 choppable decor: each tree / boulder cluster / snow-bush is sculpted into its own builder. */
  chops: ChopDraft[];
  posts: Set<number>;
}

interface ChopDraft {
  kind: 'tree' | 'rock' | 'bush';
  /** World-space foot of the prop (trunk centre). */
  x: number;
  y: number;
  z: number;
  radius: number;
  height: number;
  colors: number[];
  pb: VoxelBuilder;
}

function makeCtx(vb: VoxelBuilder, ultra: boolean): SculptCtx {
  return { vb, ultra, inlay: new Set<number>(), blockers: [], macro: [], chops: [], posts: new Set() };
}

/**
 * Sculpts one choppable prop into a private builder. Its voxels are later tagged and appended to the
 * shared instanced buckets, and its trunk cells become a live WalkMap obstacle instead of baked walls.
 */
function chopProp(
  ctx: SculptCtx,
  kind: ChopDraft['kind'],
  x: number,
  y: number,
  z: number,
  radius: number,
  height: number,
  colors: number[],
  sculpt: (sub: SculptCtx) => void,
): void {
  const pb = new VoxelBuilder();
  sculpt({ ...ctx, vb: pb });
  ctx.chops.push({ kind, x, y, z, radius, height, colors, pb });
}

/** Low snow-capped holly bush (1u tall): a small choppable tuft between the pines. */
function snowBush(ctx: SculptCtx, x: number, y: number, z: number): void {
  const { vb } = ctx;
  vb.fillGrid(x - 1, y, z - 1, x + 2, y + 2, z + 2, PAL.pineDeep, MI);
  vb.fillGrid(x - 2, y, z, x + 3, y + 1, z + 1, PAL.pineDeep, MI);
  vb.fillGrid(x, y, z - 2, x + 1, y + 1, z + 3, PAL.pineDeep, MI);
  vb.fillGrid(x - 1, y + 2, z - 1, x + 2, y + 3, z + 2, PAL.pine, MI);
  vb.fillGrid(x, y + 3, z, x + 1, y + 4, z + 1, PAL.snow, MI);
  vb.setCell(x - 1, y + 3, z, PAL.snow, MI);
  vb.setCell(x + 1, y + 3, z + 1, PAL.snow, MI);
  vb.setCell(x + 1, y + 1, z - 2, PAL.rose, MI); // winter berries
  vb.setCell(x - 2, y + 1, z + 1, PAL.rose, MI);
}

/** One flat walk-over decal cell resting on the terrain top (`gy` = first cell above the ground). */
function inlayCell(ctx: SculptCtx, gx: number, gy: number, gz: number, color: number, opts: VoxelAddOptions = MH): void {
  ctx.vb.setCell(gx, gy, gz, color, opts);
  ctx.inlay.add(cellKey(gx, gy, gz));
}

/** Round walk-over decal disc centred on a cell-corner coordinate. */
function inlayDisc(
  ctx: SculptCtx,
  cx: number,
  cz: number,
  gy: number,
  rMax: number,
  color: (dx: number, dz: number, r: number) => number | null,
  opts: VoxelAddOptions = MH,
): void {
  for (let gx = Math.floor(cx - rMax); gx <= Math.ceil(cx + rMax); gx++) {
    for (let gz = Math.floor(cz - rMax); gz <= Math.ceil(cz + rMax); gz++) {
      const dx = gx + 0.5 - cx;
      const dz = gz + 0.5 - cz;
      const r = Math.hypot(dx, dz);
      if (r >= rMax) continue;
      const c = color(dx, dz, r);
      if (c !== null) inlayCell(ctx, gx, gy, gz, c, opts);
    }
  }
}

/** Runs `fn` with every colour written to `vb` re-skinned through `map` (themed re-dress of a legacy sculpt). */
function withPalette(vb: VoxelBuilder, map: ReadonlyMap<number, number>, fn: () => void): void {
  const base = VoxelBuilder.prototype.setCell;
  vb.setCell = function (this: VoxelBuilder, gx, gy, gz, color, opts) {
    base.call(this, gx, gy, gz, map.get(color) ?? color, opts);
  };
  try {
    fn();
  } finally {
    delete (vb as { setCell?: unknown }).setCell;
  }
}

/**
 * Coarse macro-lattice sculptor: authors big shapes (domes, canopies, castle walls, the giant rainbow)
 * on an `s`-cell lattice (s = 2 -> 0.5u blocks, s = 4 -> 1.0u blocks) so they cost a handful of
 * instances inside the shared material pools. `flush` greedy-merges and appends them to `ctx.macro`.
 */
class MacroSculpt {
  readonly mb = new VoxelBuilder();
  constructor(
    readonly s: number,
    /** Fine-cell origin of macro cell (0, 0, 0). */
    readonly ox: number,
    readonly oy: number,
    readonly oz: number,
  ) {}

  set(mx: number, my: number, mz: number, color: number, opts: VoxelAddOptions = MI): void {
    this.mb.setCell(mx, my, mz, color, opts);
  }

  flush(ctx: SculptCtx): void {
    this.mb.finishDetail({ ao: ctx.ultra, cull: true });
    const boxes = this.mb.computeMergedBoxes();
    this.mb.reset();
    const s = this.s;
    const shift = ((s - 1) * U) / 2;
    for (const b of boxes) {
      b.cx = b.cx * s + shift + this.ox * U;
      b.cy = b.cy * s + shift + this.oy * U;
      b.cz = b.cz * s + shift + this.oz * U;
      b.sx *= s;
      b.sy *= s;
      b.sz *= s;
      ctx.macro.push(b);
    }
  }
}

/** Appends one free macro box in world units (centre + size), optionally yawed about +Y. */
function macroBox(
  ctx: SculptCtx,
  x: number,
  y: number,
  z: number,
  sx: number,
  sy: number,
  sz: number,
  color: number,
  opts: VoxelAddOptions = MI,
  yaw = 0,
): void {
  ctx.macro.push({
    cx: x - U / 2,
    cy: y - U / 2,
    cz: z - U / 2,
    sx,
    sy,
    sz,
    color,
    material: opts.material ?? 'matte',
    detail: opts.detail ?? 'micro',
    masonry: false,
    ...(yaw !== 0 ? { yaw } : {}),
  });
}

/** Octagonal disc of cells centred on a cell-corner coordinate. */
function octDisc(
  vb: VoxelBuilder,
  cx: number,
  cz: number,
  gy: number,
  r: number,
  color: number | ((dx: number, dz: number) => number | null),
  opts: VoxelAddOptions = MI,
): void {
  if (r <= 0) return;
  for (let gx = Math.floor(cx - r); gx <= Math.ceil(cx + r); gx++) {
    for (let gz = Math.floor(cz - r); gz <= Math.ceil(cz + r); gz++) {
      const dx = gx + 0.5 - cx;
      const dz = gz + 0.5 - cz;
      const ax = Math.abs(dx);
      const az = Math.abs(dz);
      if (ax > r || az > r || ax + az > r * 1.42) continue;
      const c = typeof color === 'number' ? color : color(dx, dz);
      if (c !== null) vb.setCell(gx, gy, gz, c, opts);
    }
  }
}

/** Round disc (euclidean) of cells centred on a cell-corner coordinate. */
function roundDisc(
  vb: VoxelBuilder,
  cx: number,
  cz: number,
  gy: number,
  rMin: number,
  rMax: number,
  color: number | ((dx: number, dz: number, r: number) => number | null),
  opts: VoxelAddOptions = MI,
): void {
  for (let gx = Math.floor(cx - rMax); gx <= Math.ceil(cx + rMax); gx++) {
    for (let gz = Math.floor(cz - rMax); gz <= Math.ceil(cz + rMax); gz++) {
      const dx = gx + 0.5 - cx;
      const dz = gz + 0.5 - cz;
      const r = Math.hypot(dx, dz);
      if (r < rMin || r >= rMax) continue;
      const c = typeof color === 'number' ? color : color(dx, dz, r);
      if (c !== null) vb.setCell(gx, gy, gz, c, opts);
    }
  }
}

/**
 * Snow-laden storybook conifer. Two species share one sculpt: a tall narrow spruce and a broad
 * layered cedar. Each tier is a dark skirt, a mid-green body and a heavy snow shelf; in Ultra the
 * boughs lean off-axis, swell and thin per tier, droop at the tips and carry overhanging snow.
 */
function pine(ctx: SculptCtx, x: number, y: number, z: number, size: number): void {
  const { vb, ultra } = ctx;
  const cedar = hash3(x, 101, z) > 0.62;
  const tw = size >= 3 ? 2 : 1;
  // v5.2: a tall bare bole. The lowest bough (and its drooping spray one cell below) starts >= 2.25u
  // above the ground, so pine branches never snag Violet's head or the camera in 1P or 3P.
  const th = Math.max(10, (cedar ? 9 : 10) + size);
  const tiers = (cedar ? 3 : 4) + size;
  const rBase = (cedar ? 3.2 : 2.3) + size * (cedar ? 1.55 : 1.4);
  const cx = x + tw / 2;
  const cz = z + tw / 2;
  const topY = y + th + tiers * 3;

  // Warm dark-bark trunk: knot rings up the bare bole and a root flare toward the camera
  vb.fillGrid(x, y, z, x + tw, topY, z + tw, PAL.timberDark, MI);
  if (ultra) {
    for (let gy = y + 1; gy < y + th; gy += 3) vb.fillGrid(x, gy, z, x + tw, gy + 1, z + tw, PAL.timber, MI);
    vb.setCell(x + tw - 1, y, z + tw, PAL.timberDark, MI);
    vb.setCell(x - 1, y, z, PAL.timberDark, MI);
  }

  for (let i = 0; i < tiers; i++) {
    const crown = i === tiers - 1;
    let r = rBase * (1 - i / (tiers + 0.6)) + 0.6;
    let ox = 0;
    let oz = 0;
    if (ultra && !crown) {
      ox = Math.round((hash3(x + i * 7, 103, z) - 0.5) * 1.7);
      oz = Math.round((hash3(x, 107, z + i * 5) - 0.5) * 1.7);
      r += (hash3(x, 109 + i, z) - 0.5) * 0.9;
    }
    const tcx = cx + ox;
    const tcz = cz + oz;
    const yb = y + th + i * 3;
    const rin = r - 0.75;
    const inBody = (dx: number, dz: number): boolean => {
      const ax = Math.abs(dx);
      const az = Math.abs(dz);
      return ax <= rin && az <= rin && ax + az <= rin * 1.42;
    };

    octDisc(vb, tcx, tcz, yb, r, PAL.pineDeep);
    if (ultra && (size >= 2 || i === 0)) {
      // Drooping bough sprays hang a cell below the skirt on the cardinals and diagonals
      octDisc(vb, tcx, tcz, yb - 1, r, (dx, dz) => {
        const ax = Math.abs(dx);
        const az = Math.abs(dz);
        if (Math.max(ax, az) <= r - 1) return null;
        const spray = ax < 1 || az < 1 || Math.abs(ax - az) < 0.75;
        return spray && hash3(x + Math.round(dx), 113 + i, z + Math.round(dz)) > 0.3 ? PAL.pineDeep : null;
      });
    }
    octDisc(vb, tcx, tcz, yb + 1, rin, PAL.pine);
    if (ultra) {
      // Overhanging snow load resting on the outer bough ring (heaviest on the windward north-west)
      octDisc(vb, tcx, tcz, yb + 1, r, (dx, dz) => {
        if (inBody(dx, dz)) return null;
        const windward = dx * -0.55 + dz * -0.83 > -r * 0.1;
        const patch = vnoise2((x + dx) * 0.9 + i * 3.1, (z + dz) * 0.9) > (windward ? 0.3 : 0.62);
        return patch ? PAL.snow : null;
      });
    }
    const core = Math.max(0.9, rin - (cedar ? 2.1 : 1.6));
    octDisc(vb, tcx, tcz, yb + 2, rin, (dx, dz) => {
      const dist = Math.max(Math.abs(dx), Math.abs(dz));
      if (dist <= core) return crown ? PAL.snow : PAL.pineLight;
      // A deep snow shelf everywhere except one lee-side gap where the green shows toward the lagoon
      return dx * 0.5 + dz * 0.85 > rin * 0.6 ? null : PAL.snow;
    });
  }
  // Leader: a slim green spire wearing a snow tip
  vb.fillGrid(x, topY, z, x + tw, topY + 1, z + tw, PAL.pine, MI);
  vb.fillGrid(x, topY + 1, z, x + 1, topY + 2, z + 1, PAL.pineLight, MI);
  vb.fillGrid(x, topY + 2, z, x + 1, topY + 3, z + 1, PAL.snow, MI);
}

function boulder(ctx: SculptCtx, x: number, y: number, z: number, r: number, base: number, dark: number): void {
  const { vb } = ctx;
  for (let gx = -r; gx <= r; gx++) {
    for (let gz = -r; gz <= r; gz++) {
      for (let gy = 0; gy <= r; gy++) {
        const d = Math.hypot(gx / r, gy / (r * 0.85), gz / r);
        if (d > 1) continue;
        const top = Math.hypot(gx / r, (gy + 1) / (r * 0.85), gz / r) > 1;
        vb.setCell(x + gx, y + gy, z + gz, top && gy > 0 ? PAL.snow : gy === 0 ? dark : base, MI);
      }
    }
  }
}

/** Cluster of hexagonal-feel crystal prisms growing along +y (dir = 1) or hanging (dir = -1). */
function crystalCluster(
  ctx: SculptCtx,
  x: number,
  y: number,
  z: number,
  size: number,
  dir: 1 | -1,
  colors: number[],
  seed: number,
): void {
  const { vb } = ctx;
  const count = ctx.ultra ? 4 + size * 2 : 3 + size;
  for (let i = 0; i < count; i++) {
    const ang = hash3(seed, i, 1) * Math.PI * 2;
    const rad = i === 0 ? 0 : (0.6 + hash3(seed, i, 2) * 1.2) * size;
    const px = x + Math.round(Math.cos(ang) * rad);
    const pz = z + Math.round(Math.sin(ang) * rad);
    const w = i === 0 ? Math.min(3, size + 1) : hash3(seed, i, 3) > 0.55 && size > 1 ? 2 : 1;
    const len = Math.round((i === 0 ? 5 + size * 3.2 : 2 + hash3(seed, i, 4) * size * 3.4) * (dir === -1 ? 1.25 : 1));
    const col = colors[i % colors.length];
    for (let k = 0; k < len; k++) {
      const taper = w > 1 && k >= len - w + (w > 2 ? 0 : 1) ? 1 : 0;
      const ww = Math.max(1, w - taper - (w > 2 && k === len - 1 ? 1 : 0));
      const o = Math.floor((w - ww) / 2);
      vb.fillGrid(px + o, y + dir * k, pz + o, px + o + ww, y + dir * k + 1, pz + o + ww, col, CR);
    }
  }
}

/** Framed flower planter: stone frame, dark soil, one deliberate row of blossoms. */
function planter(ctx: SculptCtx, x: number, y: number, z: number, len: number, alongX: boolean, blossoms: number[]): void {
  const { vb } = ctx;
  const w = alongX ? len : 3;
  const d = alongX ? 3 : len;
  vb.fillGrid(x, y, z, x + w, y + 2, z + d, PAL.creamDark, MS);
  vb.fillGrid(x, y + 1, z, x + w, y + 2, z + d, PAL.creamLight, MS);
  for (let i = 1; i < len - 1; i++) {
    const gx = alongX ? x + i : x + 1;
    const gz = alongX ? z + 1 : z + i;
    vb.setCell(gx, y + 1, gz, 0x6b4a3a, MI);
    if (i % 2 === 1) {
      vb.setCell(gx, y + 2, gz, PAL.mossDark, MI);
      vb.setCell(gx, y + 3, gz, blossoms[((i - 1) >> 1) % blossoms.length], MI);
    } else {
      vb.setCell(gx, y + 2, gz, PAL.snow, MI);
    }
  }
}

const AMBER = 0xe8891c;

/**
 * Recessed, cased window. Glowing panes sit in the wall plane behind a proud dark-timber casing,
 * crossed by warm amber muntins, with a plank sill below and a snow-capped lintel above.
 * `axis` 'z': the wall runs along x at grid plane `plane` and faces `out` (+1 / -1) along z.
 */
function casedWindow(
  vb: VoxelBuilder,
  axis: 'x' | 'z',
  plane: number,
  out: 1 | -1,
  a0: number,
  y0: number,
  w: number,
  h: number,
): void {
  const put = (a: number, y: number, depth: number, color: number, o: VoxelAddOptions): void => {
    if (axis === 'z') vb.setCell(a, y, plane + depth * out, color, o);
    else vb.setCell(plane + depth * out, y, a, color, o);
  };
  for (let a = -1; a <= w; a++) {
    for (let b = -1; b <= h; b++) {
      if (a >= 0 && a < w && b >= 0 && b < h) {
        const muntin = (w >= 3 && a === w >> 1) || (h >= 3 && b === h >> 1);
        put(a0 + a, y0 + b, 0, muntin ? AMBER : b > h >> 1 ? PAL.warmGlow : PAL.emberHot, EM);
      } else {
        put(a0 + a, y0 + b, 1, PAL.timberDark, MI); // proud casing ring = real window depth
      }
    }
    put(a0 + a, y0 - 1, 2, PAL.plank, MI); // sill
    put(a0 + a, y0 + h + 1, 1, PAL.snow, MI); // snow resting on the lintel
  }
}

/** Half-timbered wall panel helper: cream plaster with dark timber frame lines. */
function timberFrameBox(
  vb: VoxelBuilder,
  x0: number,
  y0: number,
  z0: number,
  x1: number,
  y1: number,
  z1: number,
  beamYs: number[],
): void {
  for (let gx = x0; gx < x1; gx++) {
    for (let gz = z0; gz < z1; gz++) {
      const edgeX = gx === x0 || gx === x1 - 1;
      const edgeZ = gz === z0 || gz === z1 - 1;
      if (!edgeX && !edgeZ) continue;
      const mid = (edgeZ && gx === Math.floor((x0 + x1) / 2)) || (edgeX && gz === Math.floor((z0 + z1) / 2));
      for (let gy = y0; gy < y1; gy++) {
        const frame = (edgeX && edgeZ) || beamYs.includes(gy) || mid;
        vb.setCell(gx, gy, gz, frame ? PAL.timberDark : PAL.plaster, MI);
      }
    }
  }
  // Solid core so interiors cull cleanly
  vb.fillGrid(x0 + 1, y0, z0 + 1, x1 - 1, y1, z1 - 1, PAL.timberDark, MI);
}

// ---------------------------------------------------------------------------
// LANDMARK 0 — CO-OP BEACON LAUNCHPAD (centre plaza)
// ---------------------------------------------------------------------------
function sculptBeacon(ctx: SculptCtx): void {
  const { vb } = ctx;
  const cx = G(PLAZA.x);
  const cz = G(PLAZA.z);
  roundDisc(vb, cx, cz, 0, 0, 6.2, (_dx, _dz, r) => (r > 5 ? PAL.gold : PAL.creamLight), GD);
  roundDisc(vb, cx, cz, 1, 0, 4.6, (_dx, _dz, r) => (r > 3.5 ? PAL.crystalPale : PAL.crystal), CR);
  vb.fillGrid(cx - 3, 2, cz - 3, cx + 3, 4, cz + 3, PAL.gold, GD);
  vb.fillGrid(cx - 2, 4, cz - 2, cx + 2, 13, cz + 2, PAL.rose, CR);
  vb.fillGrid(cx - 2, 8, cz - 2, cx + 2, 9, cz + 2, PAL.roseLight, CR);
  vb.fillGrid(cx - 3, 13, cz - 3, cx + 3, 14, cz + 3, PAL.gold, GD);
  vb.fillGrid(cx - 1, 14, cz - 1, cx + 1, 18, cz + 1, PAL.roseLight, CR);
  vb.fillGrid(cx - 1, 18, cz - 1, cx + 1, 19, cz + 1, PAL.gold, GD);
  // Four attendant crystals on the dais corners
  for (const [dx, dz] of [[-4, -4], [3, -4], [-4, 3], [3, 3]] as [number, number][]) {
    vb.fillGrid(cx + dx, 1, cz + dz, cx + dx + 1, 4, cz + dz + 1, PAL.crystalPale, CR);
  }
}

// ---------------------------------------------------------------------------
// LANDMARK 1 — CRYSTAL ANVIL FORGE (geode cave-archway, hearth, anvil, ore, minecart)
// ---------------------------------------------------------------------------
const FORGE_Y = G(T_FORGE);

function sculptForge(ctx: SculptCtx): void {
  const { vb, ultra } = ctx;
  const cx = G(FORGE.x);
  const cz = G(FORGE.z);
  const y0 = FORGE_Y;
  const ro = [14, 19, 12];
  const ri = [11, 16, 10];
  const cut = cz + 6; // open geode slice faces the lagoon

  for (let gx = cx - ro[0]; gx < cx + ro[0]; gx++) {
    for (let gy = 0; gy < ro[1] + 1; gy++) {
      for (let gz = cz - ro[2]; gz < cut; gz++) {
        const dx = gx + 0.5 - cx;
        const dy = gy + 0.5;
        const dz = gz + 0.5 - cz;
        const dO = Math.hypot(dx / ro[0], dy / ro[1], dz / ro[2]);
        if (dO > 1) continue;
        const dI = Math.hypot(dx / ri[0], dy / ri[1], dz / ri[2]);
        if (dI <= 1) continue;
        if (dI <= 1.1) {
          // Amethyst lining
          const lite = ultra && hash3(gx >> 1, gy >> 1, gz >> 1) > 0.6;
          vb.setCell(gx, y0 + gy, gz, lite ? PAL.crystalPale : PAL.crystal, CRM);
        } else if (dI <= 1.2) {
          vb.setCell(gx, y0 + gy, gz, PAL.creamLight, MI); // quartz band
        } else {
          const skyward = Math.hypot(dx / ro[0], (dy + 1) / ro[1], dz / ro[2]) > 1 && dy > ro[1] * 0.45;
          const h = ultra ? hash3(Math.floor((gx + (gy & 1) * 2) / 3), gy, Math.floor((gz + (gy & 1) * 2) / 3)) : 0;
          vb.setCell(gx, y0 + gy, gz, skyward ? PAL.snow : stoneTone(PAL.slate, PAL.slateLight, PAL.slateDark, h), skyward ? MI : MS);
        }
      }
    }
  }
  // Crystal teeth growing inward from the lining (grouped fans, not scatter)
  const teeth: [number, number, number, number][] = [
    [-7, 8, -3, 3],
    [-4, 11, -5, 4],
    [0, 12, -4, 3],
    [4, 11, -5, 4],
    [7, 8, -3, 3],
    [-8, 3, -4, 2],
    [8, 3, -4, 2],
  ];
  for (const [dx, dy, dz, len] of teeth) {
    for (let k = 0; k < len; k++) {
      vb.setCell(cx + dx - Math.sign(dx) * (k > 1 ? 1 : 0), y0 + dy - k, cz + dz, k === len - 1 ? PAL.roseLight : PAL.crystalPale, CR);
    }
  }

  // Ember hearth + rising chimney at the back of the cave
  vb.fillGrid(cx - 4, y0, cz - 8, cx + 4, y0 + 6, cz - 4, PAL.slateDark, MS);
  vb.fillGrid(cx - 4, y0 + 6, cz - 8, cx + 4, y0 + 7, cz - 4, PAL.cream, MS);
  vb.fillGrid(cx - 3, y0 + 1, cz - 5, cx + 3, y0 + 4, cz - 4, PAL.indigoDark, MI);
  for (let gx = cx - 3; gx < cx + 3; gx++) {
    const hot = (gx - cx + 3) % 3;
    vb.setCell(gx, y0 + 1, cz - 5, hot === 0 ? PAL.emberHot : PAL.ember, EM);
    vb.setCell(gx, y0 + 1, cz - 4, hot === 1 ? PAL.emberHot : PAL.emberDeep, EM);
    if (hot !== 2) vb.setCell(gx, y0 + 2, cz - 5, PAL.ember, EM);
  }
  vb.fillGrid(cx - 2, y0 + 7, cz - 8, cx + 2, y0 + 10, cz - 5, PAL.slateDark, MS);
  vb.fillGrid(cx - 2, y0 + 10, cz - 8, cx + 1, y0 + 30, cz - 5, PAL.slate, MS);
  for (let gy = 12; gy < 30; gy += 5) vb.fillGrid(cx - 2, y0 + gy, cz - 8, cx + 1, y0 + gy + 1, cz - 5, PAL.slateDark, MS);
  vb.fillGrid(cx - 3, y0 + 30, cz - 9, cx + 2, y0 + 31, cz - 4, PAL.creamDark, MS);
  vb.fillGrid(cx - 2, y0 + 31, cz - 8, cx + 1, y0 + 32, cz - 5, PAL.emberDeep, EM);
  vb.fillGrid(cx - 3, y0 + 31, cz - 9, cx + 2, y0 + 32, cz - 8, PAL.snow, MI);

  // Chunky anvil on an oak stump in front of the cave mouth
  const ax = cx + 1;
  const az = cz + 10;
  vb.fillGrid(ax, y0, az, ax + 4, y0 + 3, az + 4, PAL.timber, MI);
  vb.fillGrid(ax, y0 + 2, az, ax + 4, y0 + 3, az + 4, PAL.plank, MI);
  vb.fillGrid(ax + 1, y0 + 2, az + 1, ax + 3, y0 + 3, az + 3, PAL.timberLight, MI);
  vb.fillGrid(ax, y0 + 3, az + 1, ax + 4, y0 + 4, az + 3, PAL.iron, MH);
  vb.fillGrid(ax + 1, y0 + 4, az + 1, ax + 3, y0 + 5, az + 3, PAL.ironLight, MH);
  vb.fillGrid(ax - 1, y0 + 5, az + 1, ax + 6, y0 + 6, az + 3, PAL.iron, MH);
  vb.fillGrid(ax - 1, y0 + 6, az + 1, ax + 5, y0 + 7, az + 3, PAL.crystal, CR);
  vb.setCell(ax + 6, y0 + 5, az + 2, PAL.ironLight, MH);

  // Quench barrel
  vb.fillGrid(cx + 7, y0, cz + 8, cx + 10, y0 + 3, cz + 11, PAL.timberLight, MI);
  vb.fillGrid(cx + 7, y0 + 1, cz + 8, cx + 10, y0 + 2, cz + 11, PAL.iron, MI);
  vb.setCell(cx + 8, y0 + 3, cz + 9, PAL.water, WT);

  // AU / AW / AUGH crystal ore clusters (gold, ice-blue, rose) on rock plinths
  const ores: [number, number, number[]][] = [
    [cx - 9, cz + 9, [PAL.gold, PAL.goldPale, PAL.goldWarm]],
    [cx - 8, cz + 15, [PAL.iceCrystal, PAL.iceCrystalDeep, PAL.ice]],
    [cx - 2, cz + 18, [PAL.rose, PAL.roseLight, PAL.roseDeep]],
  ];
  ores.forEach(([ox, oz, cols], i) => {
    vb.fillGrid(ox - 2, y0, oz - 2, ox + 3, y0 + 1, oz + 3, PAL.slateDark, MS);
    vb.fillGrid(ox - 1, y0 + 1, oz - 1, ox + 2, y0 + 2, oz + 2, PAL.slate, MS);
    crystalCluster(ctx, ox, y0 + 2, oz, 1, 1, cols, 500 + i);
  });

  // Miniature wooden minecart on stubby rails across the front of the yard
  const rx0 = cx + 5;
  const rz = cz + 13;
  for (let gx = rx0; gx < rx0 + 12; gx++) {
    if ((gx - rx0) % 3 === 1) vb.fillGrid(gx, y0, rz - 1, gx + 1, y0 + 1, rz + 5, PAL.timberDark, MI);
  }
  vb.fillGrid(rx0, y0, rz, rx0 + 12, y0 + 1, rz + 1, PAL.ironLight, MI);
  vb.fillGrid(rx0, y0, rz + 3, rx0 + 12, y0 + 1, rz + 4, PAL.ironLight, MI);
  vb.fillGrid(rx0 + 11, y0, rz - 1, rx0 + 12, y0 + 2, rz + 5, PAL.timberDark, MI); // buffer stop
  const mx = rx0 + 3;
  vb.fillGrid(mx, y0 + 1, rz, mx + 2, y0 + 3, rz + 1, PAL.iron, MI); // wheels
  vb.fillGrid(mx + 4, y0 + 1, rz, mx + 6, y0 + 3, rz + 1, PAL.iron, MI);
  vb.fillGrid(mx, y0 + 1, rz + 3, mx + 2, y0 + 3, rz + 4, PAL.iron, MI);
  vb.fillGrid(mx + 4, y0 + 1, rz + 3, mx + 6, y0 + 3, rz + 4, PAL.iron, MI);
  vb.fillGrid(mx - 1, y0 + 2, rz - 1, mx + 7, y0 + 6, rz + 5, PAL.timberLight, MI);
  vb.fillGrid(mx - 1, y0 + 5, rz - 1, mx + 7, y0 + 6, rz + 5, PAL.iron, MI);
  vb.fillGrid(mx, y0 + 5, rz, mx + 6, y0 + 6, rz + 4, PAL.crystalDeep, CR);
  vb.fillGrid(mx + 1, y0 + 6, rz + 1, mx + 5, y0 + 7, rz + 3, PAL.crystal, CR);
  vb.fillGrid(mx + 2, y0 + 7, rz + 1, mx + 4, y0 + 8, rz + 3, PAL.crystalPale, CR);
}

// ---------------------------------------------------------------------------
// LANDMARK 2 — FROST-CLOCKTOWER & SNOW-VILLAGE MARKET
// ---------------------------------------------------------------------------
const TOWER_BASE_Y = G(T_TOWER);
const TOWER_DIAL_Y = TOWER_BASE_Y + 33; // dial centre (cells)

function sculptClockTower(ctx: SculptCtx): void {
  const { vb, ultra } = ctx;
  const cx = G(TOWER.x);
  const cz = G(TOWER.z);
  const y0 = TOWER_BASE_Y;

  // Masonry plinth (generously scaled relative to Chibi Violet)
  for (let gx = cx - 7; gx < cx + 7; gx++) {
    for (let gz = cz - 7; gz < cz + 7; gz++) {
      const shell = gx === cx - 7 || gx === cx + 6 || gz === cz - 7 || gz === cz + 6;
      for (let gy = y0; gy < y0 + 9; gy++) {
        const h = ultra ? hash3((gx + (gy & 1)) >> 1, gy, (gz + (gy & 1)) >> 1) : 0;
        vb.setCell(gx, gy, gz, shell ? tone3(PAL.cream, PAL.creamLight, PAL.creamDark, h) : PAL.creamDark, shell ? MS : MI);
      }
    }
  }
  vb.fillGrid(cx - 8, y0, cz - 8, cx + 8, y0 + 1, cz + 8, PAL.creamDark, MS);
  // Tall arched door facing the market terrace (taller than Violet!)
  vb.fillGrid(cx - 2, y0 + 1, cz + 6, cx + 2, y0 + 9, cz + 7, PAL.timberDark, MI);
  vb.fillGrid(cx - 1, y0 + 1, cz + 6, cx + 1, y0 + 8, cz + 7, PAL.timber, MI);
  vb.setCell(cx, y0 + 4, cz + 7, PAL.gold, GDM);
  vb.fillGrid(cx - 1, y0 + 8, cz + 7, cx + 1, y0 + 9, cz + 8, PAL.gold, GDM);

  // Timber-and-frost shaft
  timberFrameBox(vb, cx - 6, y0 + 9, cz - 6, cx + 6, y0 + 25, cz + 6, [y0 + 9, y0 + 17, y0 + 24]);
  for (const wy of [y0 + 11, y0 + 19]) {
    casedWindow(vb, 'z', cz + 5, 1, cx - 5, wy, 3, 4);
    casedWindow(vb, 'z', cz + 5, 1, cx + 2, wy, 3, 4);
    casedWindow(vb, 'x', cx + 5, 1, cz - 1, wy, 3, 4);
  }

  // Stepped snow-eave: shingle skirt, sculpted corner drifts and an icicle fringe
  const eave = (yy: number, r: number): void => {
    vb.fillGrid(cx - r, yy, cz - r, cx + r, yy + 1, cz + r, PAL.shingleDark, MI);
    vb.fillGrid(cx - r + 1, yy + 1, cz - r + 1, cx + r - 1, yy + 2, cz + r - 1, PAL.shingle, MI);
    for (let gx = cx - r; gx < cx + r; gx++) {
      for (let gz = cz - r; gz < cz + r; gz++) {
        const ex = gx === cx - r || gx === cx + r - 1;
        const ez = gz === cz - r || gz === cz + r - 1;
        if (!ex && !ez) continue;
        const drift = vnoise2(gx * 0.35 + yy, gz * 0.35);
        if (drift > 0.4 || (ex && ez)) vb.setCell(gx, yy + 1, gz, PAL.snow, MI);
        if (ultra && (drift > 0.66 || (ex && ez))) vb.setCell(gx, yy + 2, gz, PAL.snow, MI);
        // Icicles drip from the sunlit south + east edges
        if (ultra && (gz === cz + r - 1 || gx === cx + r - 1) && !(ex && ez) && (gx + gz) % 3 === 0) {
          vb.setCell(gx, yy - 1, gz, PAL.ice, GL);
          if ((gx + gz) % 6 === 0) vb.setCell(gx, yy - 2, gz, PAL.glass, GL);
        }
      }
    }
  };
  eave(y0 + 25, 9);

  // Belfry clock stage
  timberFrameBox(vb, cx - 7, y0 + 27, cz - 7, cx + 7, y0 + 40, cz + 7, [y0 + 27, y0 + 39]);
  // Recessed warm dial surround on all four faces (live hands sit on the south face)
  // Richer bezel: dark timber surround, a warm-gold inner ring in the wall plane and a proud
  // polished-gold outer ring set with rose gems at 12 / 3 / 6 / 9.
  for (let a = -6; a <= 6; a++) {
    for (let b = -6; b <= 6; b++) {
      const r = Math.hypot(a, b);
      if (r > 6.5) continue;
      const rim = r > 4.6 && r <= 5.6;
      const surround = r > 5.6;
      const col = surround ? PAL.timberDark : rim ? PAL.goldWarm : PAL.creamLight;
      const o = rim ? GDM : MI;
      const gy = TOWER_DIAL_Y + b;
      vb.setCell(cx + a, gy, cz + 6, col, o);
      vb.setCell(cx + 6, gy, cz + a, col, o);
      vb.setCell(cx - 7, gy, cz + a, col, o);
      if (rim) {
        const gem = (a === 0 && Math.abs(b) === 5) || (b === 0 && Math.abs(a) === 5);
        const pc = gem ? PAL.rose : Math.abs(a) === Math.abs(b) ? PAL.goldPale : PAL.gold;
        const po = gem ? EM : GDM;
        vb.setCell(cx + a, gy, cz + 7, pc, po);
        vb.setCell(cx + 7, gy, cz + a, pc, po);
      }
    }
  }
  eave(y0 + 40, 10);

  // Steep stepped spire roof with snow shoulders
  let r = 8;
  let gy = y0 + 42;
  while (r >= 1) {
    for (let k = 0; k < 2; k++) {
      const col = (r + k) % 2 === 0 ? PAL.shingle : PAL.shingleDark;
      vb.fillGrid(cx - r, gy, cz - r, cx + r, gy + 1, cz + r, col, MI);
      if (k === 1 && r < 7) {
        for (let gx = cx - r; gx < cx + r; gx++) {
          for (let gz = cz - r; gz < cz + r; gz++) {
            const ring = gx === cx - r || gx === cx + r - 1 || gz === cz - r || gz === cz + r - 1;
            // Snow rests on the north + west shoulders and the upper courses
            if (ring && (r <= 3 || gz < cz - r + 2 || gx < cx - r + 2)) vb.setCell(gx, gy, gz, PAL.snow, MI);
          }
        }
      }
      gy++;
    }
    r--;
  }
  vb.fillGrid(cx - 1, gy, cz - 1, cx + 1, gy + 2, cz + 1, PAL.snow, MI);
  vb.fillGrid(cx - 1, gy + 2, cz - 1, cx + 1, gy + 6, cz + 1, PAL.gold, GD);
  vb.fillGrid(cx - 2, gy + 6, cz - 2, cx + 2, gy + 8, cz + 2, PAL.gold, GD);
  vb.fillGrid(cx - 1, gy + 8, cz - 1, cx + 1, gy + 10, cz + 1, PAL.goldPale, GD);

  // ---- Snow-Village Market stall tucked at the tower's foot ----
  const mx0 = cx + 13;
  const mz0 = cz + 4;
  const mw = 11;
  // Counter + goods
  vb.fillGrid(mx0, y0, mz0 + 6, mx0 + mw, y0 + 3, mz0 + 8, PAL.timberLight, MI);
  vb.fillGrid(mx0, y0 + 3, mz0 + 6, mx0 + mw, y0 + 4, mz0 + 8, PAL.plank, MI);
  vb.fillGrid(mx0, y0, mz0 + 6, mx0 + 1, y0 + 3, mz0 + 8, PAL.timberDark, MI);
  vb.fillGrid(mx0 + mw - 1, y0, mz0 + 6, mx0 + mw, y0 + 3, mz0 + 8, PAL.timberDark, MI);
  const coins: [number, number][] = [[1, 3], [2, 2], [4, 1], [5, 3], [7, 2], [8, 1]];
  for (const [dx, hgt] of coins) {
    vb.fillGrid(mx0 + dx, y0 + 4, mz0 + 7, mx0 + dx + 1, y0 + 4 + hgt, mz0 + 8, PAL.gold, GD);
  }
  // Back shelf crates of winter berries
  vb.fillGrid(mx0 + 1, y0, mz0 + 1, mx0 + 4, y0 + 3, mz0 + 4, PAL.timber, MI);
  vb.fillGrid(mx0 + 1, y0 + 3, mz0 + 1, mx0 + 4, y0 + 4, mz0 + 4, PAL.berry, MI);
  vb.fillGrid(mx0 + 6, y0, mz0 + 1, mx0 + 9, y0 + 2, mz0 + 4, PAL.timber, MI);
  vb.fillGrid(mx0 + 6, y0 + 2, mz0 + 1, mx0 + 9, y0 + 3, mz0 + 4, PAL.mint, MI);
  // Posts
  for (const [px, pz] of [[mx0, mz0], [mx0 + mw - 1, mz0], [mx0, mz0 + 8], [mx0 + mw - 1, mz0 + 8]] as [number, number][]) {
    vb.fillGrid(px, y0, pz, px + 1, y0 + (pz === mz0 ? 11 : 9), pz + 1, PAL.timberDark, MI);
  }
  // Berry-pink & cream striped awning, stepped down toward the customer side
  for (let gx = mx0 - 1; gx < mx0 + mw + 1; gx++) {
    const stripe = Math.floor((gx - mx0 + 1) / 2) % 2 === 0 ? PAL.berry : PAL.awningCream;
    vb.fillGrid(gx, y0 + 11, mz0 - 1, gx + 1, y0 + 12, mz0 + 3, stripe, MI);
    vb.fillGrid(gx, y0 + 10, mz0 + 3, gx + 1, y0 + 11, mz0 + 7, stripe, MI);
    vb.fillGrid(gx, y0 + 9, mz0 + 7, gx + 1, y0 + 10, mz0 + 10, stripe, MI);
    if (Math.floor((gx - mx0 + 1) / 2) % 2 === 0) vb.setCell(gx, y0 + 8, mz0 + 9, stripe, MI); // scalloped valance
  }
  vb.fillGrid(mx0 - 1, y0 + 12, mz0 - 1, mx0 + mw + 1, y0 + 13, mz0 + 1, PAL.snow, MI);
  // Warm hanging lantern
  const lx = mx0 + Math.floor(mw / 2);
  vb.setCell(lx, y0 + 8, mz0 + 9, PAL.timberDark, MI);
  vb.fillGrid(lx - 1, y0 + 7, mz0 + 8, lx + 1, y0 + 8, mz0 + 10, PAL.gold, GDM);
  vb.fillGrid(lx - 1, y0 + 5, mz0 + 8, lx + 1, y0 + 7, mz0 + 10, PAL.roseGold, EM);
  vb.fillGrid(lx - 1, y0 + 4, mz0 + 8, lx + 1, y0 + 5, mz0 + 10, PAL.gold, GDM);
}

// ---------------------------------------------------------------------------
// LANDMARK 3 — NUMBER-BLOCK QUARRY (Ten-Pillars, Ones-Gem crates, hoist)
// ---------------------------------------------------------------------------
function sculptQuarry(ctx: SculptCtx): void {
  const { vb } = ctx;
  const cx = G(QUARRY.x);
  const cz = G(QUARRY.z);

  const tenPillar = (x: number, y: number, z: number, a: number, b: number): void => {
    for (let i = 0; i < 10; i++) {
      vb.fillGrid(x, y + i, z, x + 2, y + i + 1, z + 2, i % 2 === 0 ? a : b, CR);
    }
    vb.fillGrid(x, y + 10, z, x + 2, y + 11, z + 2, PAL.gold, GD);
  };
  tenPillar(cx - 3, 0, cz - 3, PAL.crystal, PAL.crystalPale);
  tenPillar(cx + 1, 0, cz - 4, PAL.iceCrystalDeep, PAL.iceCrystal);
  // Outer canyon pillars rest on cut stone plinths right on the y = 0 quarry floor
  vb.fillGrid(cx - 9, 0, cz - 5, cx - 5, 3, cz - 1, PAL.slateDark, MS);
  tenPillar(cx - 8, 3, cz - 4, PAL.rose, PAL.roseLight);
  vb.fillGrid(cx + 5, 0, cz - 8, cx + 9, 3, cz - 4, PAL.slateDark, MS);
  tenPillar(cx + 6, 3, cz - 7, PAL.crystalDeep, PAL.crystal);
  vb.fillGrid(cx - 3, 0, cz - 12, cx + 1, 4, cz - 8, PAL.slateDark, MS);
  tenPillar(cx - 2, 4, cz - 11, PAL.gold, PAL.goldPale);

  // Jewel-toned Ones-Gem crates (one hue per crate, framed by timber)
  const crate = (x: number, y: number, z: number, gem: number): void => {
    vb.fillGrid(x, y, z, x + 4, y + 3, z + 4, PAL.timberLight, MI);
    for (const [dx, dz] of [[0, 0], [3, 0], [0, 3], [3, 3]] as [number, number][]) {
      vb.fillGrid(x + dx, y, z + dz, x + dx + 1, y + 3, z + dz + 1, PAL.timberDark, MI);
    }
    vb.fillGrid(x + 1, y + 2, z + 1, x + 3, y + 3, z + 3, gem, EMH);
    vb.setCell(x + 1, y + 3, z + 2, gem, EMH);
  };
  crate(cx + 3, 0, cz + 2, PAL.rose);
  crate(cx - 5, 0, cz + 4, PAL.iceCrystal);
  crate(cx + 8, 0, cz + 6, PAL.goldPale);
  crate(cx - 1, 0, cz + 7, PAL.mint);

  // Miniature hoist / pulley tower lifting a ten-block
  const hx = cx - 7;
  const hz = cz + 1;
  vb.fillGrid(hx - 1, 0, hz - 1, hx + 3, 1, hz + 3, PAL.slateDark, MS);
  vb.fillGrid(hx, 1, hz, hx + 2, 19, hz + 2, PAL.timber, MI);
  for (let k = 0; k < 4; k++) {
    // stepped knee brace
    vb.fillGrid(hx + 2 + k, 15 - k + 2, hz, hx + 3 + k, 16 - k + 2, hz + 2, PAL.timberDark, MI);
  }
  vb.fillGrid(hx - 2, 17, hz, hx + 9, 19, hz + 2, PAL.timberDark, MI);
  vb.fillGrid(hx, 19, hz, hx + 2, 20, hz + 2, PAL.snow, MI);
  vb.fillGrid(hx + 6, 15, hz, hx + 8, 17, hz + 2, PAL.iron, MH);
  vb.fillGrid(hx + 7, 9, hz + 1, hx + 8, 15, hz + 2, PAL.rope, MI);
  vb.fillGrid(hx + 6, 8, hz, hx + 9, 9, hz + 2, PAL.gold, GD);
  vb.fillGrid(hx + 6, 6, hz, hx + 8, 8, hz + 2, PAL.crystal, CR);
  // Winch drum
  vb.fillGrid(hx - 2, 2, hz, hx, 5, hz + 2, PAL.timberDark, MI);
  vb.fillGrid(hx - 3, 3, hz, hx - 2, 4, hz + 1, PAL.iron, MI);
  // Pickaxe-cut loose blocks
  vb.fillGrid(cx + 5, 0, cz - 2, cx + 7, 2, cz, PAL.slate, MS);
  vb.fillGrid(cx + 7, 0, cz - 1, cx + 8, 1, cz + 1, PAL.slateLight, MS);
}

// ---------------------------------------------------------------------------
// LANDMARK 4 — GLASS INSECT SNOW-DOME
// ---------------------------------------------------------------------------
const DOME_R = 12;

function sculptDome(ctx: SculptCtx): void {
  const { vb, ultra } = ctx;
  const cx = G(DOME.x);
  const cz = G(DOME.z);

  // Stone plinth ring + mossy garden floor
  roundDisc(vb, cx, cz, 0, 0, DOME_R + 1, (dx, dz, r) => {
    if (r >= DOME_R - 1) return PAL.cream;
    return vnoise2(dx * 0.4 + 3, dz * 0.4 + 9) > 0.5 ? PAL.moss : PAL.mossDark;
  });
  roundDisc(vb, cx, cz, 1, DOME_R - 1, DOME_R + 1, PAL.creamLight, MS);
  roundDisc(vb, cx, cz, 2, DOME_R - 0.6, DOME_R + 0.6, PAL.gold, GDM);

  // Vaulted glass shell with frost-iron ribs
  for (let gx = cx - DOME_R - 1; gx <= cx + DOME_R; gx++) {
    for (let gz = cz - DOME_R - 1; gz <= cz + DOME_R; gz++) {
      for (let gy = 2; gy <= DOME_R + 2; gy++) {
        const dx = gx + 0.5 - cx;
        const dz = gz + 0.5 - cz;
        const dy = gy + 0.5 - 2;
        const r = Math.hypot(dx, dy, dz);
        if (r < DOME_R - 0.75 || r >= DOME_R + 0.25) continue;
        const ax = Math.abs(dx);
        const az = Math.abs(dz);
        // Clean rib-work: four paired cardinal meridians, four single-voxel diagonals, three hoops
        const rib = ax < 1 || az < 1 || Math.abs(ax - az) < 0.5 || gy === 2 || gy === 7 || gy === 11;
        // Grand conservatory door arch faces the lagoon footbridge (west, taller than Violet!)
        const door = dx < -DOME_R + 4 && az < 2.8 && gy < 11;
        if (door) continue;
        if (rib) vb.setCell(gx, gy, gz, PAL.frostIron, MI);
        else vb.setCell(gx, gy, gz, PAL.glass, GL);
      }
    }
  }
  // Door frame
  for (let gy = 1; gy < 12; gy++) {
    vb.setCell(cx - DOME_R, gy, cz - 3, PAL.frostIron, MI);
    vb.setCell(cx - DOME_R, gy, cz + 2, PAL.frostIron, MI);
  }
  vb.fillGrid(cx - DOME_R, 11, cz - 3, cx - DOME_R + 1, 12, cz + 3, PAL.frostIron, MI);

  // Sunlit botanical interior: blossom tree, ferns, mossy stones, framed blossom bed
  vb.fillGrid(cx + 1, 1, cz - 1, cx + 2, 6, cz, PAL.timber, MI);
  for (let gx = -3; gx <= 3; gx++) {
    for (let gz = -3; gz <= 3; gz++) {
      for (let gy = -2; gy <= 2; gy++) {
        if (Math.hypot(gx / 3.4, gy / 2.3, gz / 3.4) > 1) continue;
        const h = ultra ? vnoise2((gx + gy) * 0.6 + 1.5, gz * 0.6 + 4.5) : 0.4;
        vb.setCell(cx + 1 + gx, 7 + gy, cz - 1 + gz, h > 0.62 ? PAL.roseLight : h > 0.36 ? 0xf9a8d4 : PAL.rose, MI);
      }
    }
  }
  const fern = (x: number, z: number): void => {
    vb.fillGrid(x, 1, z, x + 1, 3, z + 1, PAL.pine, MI);
    vb.setCell(x, 3, z, PAL.pineLight, MI);
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as [number, number][]) {
      vb.setCell(x + dx, 2, z + dz, PAL.pineLight, MI);
      vb.setCell(x + dx * 2, 1, z + dz * 2, PAL.pine, MI);
    }
  };
  fern(cx - 5, cz + 4);
  fern(cx + 5, cz + 5);
  fern(cx - 4, cz - 6);
  fern(cx + 6, cz - 4);
  boulder(ctx, cx - 6, 1, cz - 1, 2, PAL.mossDark, 0x6b7f72);
  boulder(ctx, cx + 3, 1, cz + 6, 1, PAL.mossDark, 0x6b7f72);
  // Framed blossom bed along the north inner wall
  for (let a = -5; a <= 5; a++) {
    const gz = cz - 8 + Math.round(Math.abs(a) * 0.3);
    vb.setCell(cx + a, 1, gz, PAL.creamDark, MI);
    vb.setCell(cx + a, 1, gz + 1, PAL.mossDark, MI);
    if (a % 2 === 0) vb.setCell(cx + a, 2, gz + 1, a % 4 === 0 ? PAL.rose : PAL.roseLight, MI);
  }

  // Golden butterfly finial on the crown
  const fy = DOME_R + 3;
  vb.fillGrid(cx - 1, fy - 1, cz - 1, cx + 1, fy, cz + 1, PAL.gold, GD);
  vb.fillGrid(cx, fy, cz, cx + 1, fy + 2, cz + 1, PAL.gold, GD);
  vb.fillGrid(cx, fy + 2, cz, cx + 1, fy + 6, cz + 1, PAL.goldWarm, GD);
  for (const sgn of [-1, 1]) {
    const w = (a: number, b: number, y0: number, y1: number, col: number): void => {
      const x0 = sgn === 1 ? cx + a : cx - b + 1;
      const x1 = sgn === 1 ? cx + b : cx - a + 1;
      vb.fillGrid(x0, fy + y0, cz, x1, fy + y1, cz + 1, col, GD);
    };
    w(1, 4, 4, 7, PAL.gold);
    w(2, 5, 5, 8, PAL.goldPale);
    w(1, 3, 2, 4, PAL.goldWarm);
    w(2, 4, 1, 3, PAL.gold);
    vb.setCell(sgn === 1 ? cx + 2 : cx - 2, fy + 5, cz, PAL.rose, EMH);
  }
}

// ---------------------------------------------------------------------------
// v5.2 WALK-IN BIOME INTERIORS — shells on the 0.5u macro lattice (shared instanced pools, zero
// extra draw batches), a walk-over floor inlay, and fine-voxel furniture Violet walks around.
// ---------------------------------------------------------------------------
interface RoomTheme {
  wall: (course: number, along: number, side: number) => number;
  /** Corner posts, wall plate and the doorway arch. */
  trim: (course: number, along: number) => number;
  trimOpts?: VoxelAddOptions;
  /** Glowing window panes (course 4..6, every other bay). */
  window: (along: number) => number;
  /** Ceiling slab first (one course of eave), then one colour per stepped roof tier. */
  roof: readonly number[];
  /** Two-tone striped awning over the doorway + the doormat. */
  awning: readonly [number, number];
  mat: number;
  chimney?: boolean;
}

function sculptRoomShell(ctx: SculptCtx, r: RoomDef, th: RoomTheme): void {
  const W = Math.round((r.x1 - r.x0) * 2);
  const D = Math.round((r.z1 - r.z0) * 2);
  const alongX = r.door === 'n' || r.door === 's';
  // Macro cell (0, 0, 0) is the outer north-west corner post standing on the biome ground
  const ms = new MacroSculpt(2, G(r.x0) - 2, G(r.body.y), G(r.z0) - 2);
  const d0 = Math.round((r.doorAt - ROOM_DOOR_HALF - (alongX ? r.x0 : r.z0)) * 2) + 1;
  const d1 = d0 + ROOM_DOOR_HALF * 4;
  for (let mx = 0; mx <= W + 1; mx++) {
    for (let mz = 0; mz <= D + 1; mz++) {
      const n = mz === 0;
      const s = mz === D + 1;
      const w = mx === 0;
      const e = mx === W + 1;
      if (!n && !s && !w && !e) continue;
      const corner = (n || s) && (w || e);
      const side: DoorSide = n ? 'n' : s ? 's' : w ? 'w' : 'e';
      const along = side === 'n' || side === 's' ? mx : mz;
      const span = side === 'n' || side === 's' ? W : D;
      const doorWall = !corner && side === r.door;
      for (let my = 0; my < ROOM_WALL_COURSES; my++) {
        if (doorWall && along >= d0 && along < d1 && my < ROOM_DOOR_COURSES) continue; // the open doorway
        const frame = doorWall && along >= d0 - 1 && along <= d1 && my <= ROOM_DOOR_COURSES;
        const pane = !corner && !frame && my >= 4 && my <= 6 && along > 1 && along < span && along % 4 === 2;
        if (pane) ms.set(mx, my, mz, th.window(along), EM);
        else if (corner || frame || my === ROOM_WALL_COURSES - 1) ms.set(mx, my, mz, th.trim(my, along), th.trimOpts ?? MI);
        else ms.set(mx, my, mz, th.wall(my, along, 'nsew'.indexOf(side)), MI);
      }
    }
  }
  th.roof.forEach((color, k) => {
    const inset = k === 0 ? -1 : k - 1;
    for (let mx = inset; mx <= W + 1 - inset; mx++) {
      for (let mz = inset; mz <= D + 1 - inset; mz++) ms.set(mx, ROOM_WALL_COURSES + k, mz, color, MI);
    }
  });
  // Striped awning arching out over the doorway (4.0u up: clear of a full jump)
  for (let a = d0 - 1; a <= d1; a++) {
    for (let out = 1; out <= 2; out++) {
      const mx = alongX ? a : r.door === 'w' ? -out : W + 1 + out;
      const mz = alongX ? (r.door === 'n' ? -out : D + 1 + out) : a;
      ms.set(mx, ROOM_DOOR_COURSES, mz, th.awning[(a - d0 + 64) & 1], MI);
    }
  }
  if (th.chimney) {
    for (let my = ROOM_WALL_COURSES + 1; my < ROOM_WALL_COURSES + 7; my++) {
      for (const mx of [2, 3]) for (const mz of [1, 2]) ms.set(mx, my, mz, my === ROOM_WALL_COURSES + 6 ? BIO.choc : BIO.vanilla, MI);
    }
  }
  ms.flush(ctx);
  ctx.blockers.push((x, z) => roomBlocks(r, x, z));

  // Doorstep: the floor runs out through the 0.5u wall and a striped mat lies just outside
  const base = G(r.body.y);
  for (let a = G(r.doorAt - ROOM_DOOR_HALF); a < G(r.doorAt + ROOM_DOOR_HALF); a++) {
    for (let o = 0; o < 5; o++) {
      const gx = alongX ? a : r.door === 'w' ? G(r.x0) - 1 - o : G(r.x1) + o;
      const gz = alongX ? (r.door === 'n' ? G(r.z0) - 1 - o : G(r.z1) + o) : a;
      inlayCell(ctx, gx, base, gz, o < 2 ? th.mat : th.awning[((a >> 1) + 64) & 1], MH);
    }
  }
}

/**
 * Room-local pen. `u` runs along the back wall (the wall facing the doorway), `v` is the distance
 * from the back wall towards the door, `y` = 1 is the first 0.25u cell above the floor inlay.
 */
function roomPen(ctx: SculptCtx, r: RoomDef) {
  const X0 = G(r.x0);
  const X1 = G(r.x1);
  const Z0 = G(r.z0);
  const Z1 = G(r.z1);
  const base = G(r.body.y);
  const alongX = r.door === 'n' || r.door === 's';
  const Wu = alongX ? X1 - X0 : Z1 - Z0;
  const Dv = alongX ? Z1 - Z0 : X1 - X0;
  const cell = (u: number, v: number): [number, number] =>
    r.door === 's' ? [X0 + u, Z0 + v] : r.door === 'n' ? [X0 + u, Z1 - 1 - v] : r.door === 'e' ? [X0 + v, Z0 + u] : [X1 - 1 - v, Z0 + u];
  const set = (u: number, y: number, v: number, color: number, opts: VoxelAddOptions = MI): void => {
    const [gx, gz] = cell(u, v);
    ctx.vb.setCell(gx, base + y, gz, color, opts);
  };
  const fill = (u0: number, y0: number, v0: number, u1: number, y1: number, v1: number, color: number, opts: VoxelAddOptions = MI): void => {
    for (let u = u0; u < u1; u++) for (let y = y0; y < y1; y++) for (let v = v0; v < v1; v++) set(u, y, v, color, opts);
  };
  const floor = (color: (u: number, v: number) => number, opts: VoxelAddOptions = MH): void => {
    for (let u = 0; u < Wu; u++) {
      for (let v = 0; v < Dv; v++) {
        const [gx, gz] = cell(u, v);
        inlayCell(ctx, gx, base, gz, color(u, v), opts);
      }
    }
  };
  const tile = (u: number, v: number, color: number, opts: VoxelAddOptions = MH): void => {
    const [gx, gz] = cell(u, v);
    inlayCell(ctx, gx, base, gz, color, opts);
  };
  return { Wu, Dv, set, fill, floor, tile };
}

/** NE · Poké-Peak Center: red/white lobby, capture-orb floor inlay, Evolution-Stone pedestals, Crystal Healing Station. */
function sculptPokeCenter(ctx: SculptCtx): void {
  const r = roomById('poke-center');
  sculptRoomShell(ctx, r, {
    wall: (my) => (my < 4 ? BIO.stadiumRed : my === 4 ? PAL.indigoDark : BIO.stadiumWhite),
    trim: (my) => (my === ROOM_WALL_COURSES - 1 ? BIO.stadiumRedDeep : BIO.stadiumWhite),
    window: () => 0x9ff3ff,
    roof: [BIO.stadiumWhite, BIO.stadiumRed, BIO.stadiumRed, BIO.stadiumWhite],
    awning: [BIO.stadiumRed, BIO.stadiumWhite],
    mat: BIO.stadiumRed,
  });
  const p = roomPen(ctx, r);
  const { Wu, Dv } = p;
  p.floor((u, v) => (u < 2 || v < 2 || u >= Wu - 2 || v >= Dv - 2 ? BIO.stadiumRed : (((u - 2) >> 2) + ((v - 2) >> 2)) & 1 ? 0xe9ecef : BIO.stadiumWhite));
  // Capture-orb floor inlay in the middle of the lobby (an original roundel: two halves, a band, a glowing core)
  for (let du = -6; du < 6; du++) {
    for (let dv = -6; dv < 6; dv++) {
      const rr = Math.hypot(du + 0.5, dv + 0.5);
      if (rr >= 6) continue;
      const core = rr < 1.5;
      const band = rr < 2.5 || Math.abs(dv + 0.5) < 1;
      p.tile(Wu / 2 + du, 15 + dv, core ? 0xffffff : band ? PAL.indigoDark : dv < 0 ? BIO.stadiumRed : BIO.stadiumWhite, core ? EMH : MH);
    }
  }
  // Crystal Healing Station against the back wall: counter, glowing mint tray, three orbs, a soft mint cross
  p.fill(11, 1, 0, 25, 4, 3, BIO.stadiumRed);
  p.fill(11, 4, 0, 25, 5, 3, BIO.stadiumWhite);
  p.fill(15, 5, 0, 21, 6, 2, PAL.mint, EM);
  [0x74c0fc, 0xff8787, 0xffd43b].forEach((orb, i) => {
    p.fill(15 + i * 2, 6, 0, 17 + i * 2, 8, 2, orb, CR);
    p.set(15 + i * 2, 8, 0, 0xffffff, EM);
  });
  p.fill(17, 11, 0, 19, 18, 1, PAL.mint, EM);
  p.fill(15, 13, 0, 21, 16, 1, PAL.mint, EM);
  // Evolution-Stone pedestals along both side walls
  const stones = [0x7ee787, 0xffd43b, 0x74c0fc, 0xff8787];
  ([[2, 8], [2, 19], [Wu - 4, 8], [Wu - 4, 19]] as [number, number][]).forEach(([u, v], i) => {
    p.fill(u, 1, v, u + 2, 4, v + 2, PAL.cream);
    p.fill(u, 4, v, u + 2, 6, v + 2, stones[i], CR);
    p.set(u, 6, v, 0xffffff, EM);
  });
  p.fill(Wu / 2 - 1, 20, 13, Wu / 2 + 1, 22, 15, 0xfff3b0, EM); // ceiling lamp
}

/** NW · Cloudsdale Sky Cottage: pastel cloud parlor, rainbow-glass windows, cushions, Rainbow Prism Loom. */
function sculptSkyCottage(ctx: SculptCtx): void {
  const r = roomById('sky-cottage');
  sculptRoomShell(ctx, r, {
    wall: (my) => (my < 3 ? BIO.cloudPink : my < 8 ? BIO.cloud : BIO.cloudLilac),
    trim: () => 0xffffff,
    window: (along) => RAINBOW_HUES[(along >> 2) % RAINBOW_HUES.length],
    roof: [0xffffff, 0xff9fcf, 0xffb8dc, 0xffffff],
    awning: [BIO.cloudPink, 0xffffff],
    mat: BIO.cloudLilac,
  });
  const p = roomPen(ctx, r);
  const { Wu, Dv } = p;
  p.floor((u, v) => (u < 1 || v < 1 || u >= Wu - 1 || v >= Dv - 1 ? BIO.cloudLilac : ((u >> 2) + (v >> 2)) & 1 ? BIO.cloudPink : 0xffffff));
  // Rainbow Prism Loom: pastel frame, glowing rainbow warp threads, a crystal prism on the top beam
  p.fill(12, 1, 0, 13, 13, 2, 0xbcd7ff);
  p.fill(23, 1, 0, 24, 13, 2, 0xbcd7ff);
  p.fill(12, 1, 0, 24, 2, 2, 0x8fb2ee);
  p.fill(12, 12, 0, 24, 13, 2, 0x8fb2ee);
  for (let u = 13; u < 23; u++) p.fill(u, 2, 1, u + 1, 12, 2, RAINBOW_HUES[(u - 13) % RAINBOW_HUES.length], EM);
  p.fill(17, 13, 0, 19, 15, 2, PAL.iceCrystal, CR);
  p.set(17, 15, 0, 0xffffff, EM);
  // Cozy cushions + a low cloud tea table
  const cushions: [number, number, number][] = [[3, 4, 0xff9fcf], [3, 11, 0xb197fc], [8, 3, 0xfff3bf], [Wu - 6, 4, 0x99e9f2], [Wu - 6, 11, 0xff9fcf]];
  for (const [u, v, col] of cushions) {
    p.fill(u, 1, v, u + 3, 2, v + 3, col);
    p.fill(u + 1, 2, v + 1, u + 2, 3, v + 2, 0xffffff);
  }
  p.fill(Wu - 12, 1, 6, Wu - 8, 3, 9, 0xffffff);
  p.set(Wu - 11, 3, 7, 0xff9fcf);
  p.set(Wu - 10, 3, 8, PAL.goldPale, GDM);
  p.fill(Wu / 2 - 2, 20, 12, Wu / 2 + 2, 22, 15, 0xffffff, EM); // glowing cloud lamp
}

/** SE · Minion Banana Lab: hazard-striped bay, glowing jelly vats, blueprint desk, the big Silly Lab Button. */
function sculptBananaLabBay(ctx: SculptCtx): void {
  const r = roomById('banana-lab');
  const dark = 0x343a40;
  sculptRoomShell(ctx, r, {
    wall: (my, along) => (my < 2 ? ((along + my) & 1 ? dark : BIO.banana) : my === 7 ? BIO.bananaPeel : BIO.banana),
    trim: (my, along) => ((my + along) & 1 ? dark : BIO.bananaLight),
    window: () => BIO.jellyGreen,
    roof: [BIO.bananaDeep, 0x868e96, 0xadb5bd],
    awning: [BIO.banana, dark],
    mat: dark,
  });
  const p = roomPen(ctx, r);
  const { Wu, Dv } = p;
  p.floor((u, v) => {
    if (u < 2 || v < 2 || u >= Wu - 2 || v >= Dv - 2) return ((u + v) >> 1) & 1 ? dark : BIO.banana;
    return ((u >> 2) + (v >> 2)) & 1 ? 0xced4da : 0xdee2e6;
  });
  // Glowing jelly / potion vats bubbling along the left wall
  [BIO.jellyPink, BIO.jellyGreen, BIO.jellyPurple].forEach((jelly, i) => {
    const v = 4 + i * 7;
    p.fill(1, 1, v, 5, 2, v + 4, PAL.iron);
    p.fill(1, 2, v, 5, 6, v + 4, jelly, EM);
    p.fill(1, 6, v, 5, 7, v + 4, PAL.iron);
    p.set(2, 7, v + 1, jelly, EM);
    p.set(3, 8, v + 2, 0xffffff, EM);
  });
  // Blueprint desk along the right wall
  p.fill(Wu - 5, 1, 6, Wu - 1, 4, 18, BIO.bananaDeep);
  p.fill(Wu - 5, 4, 6, Wu - 1, 5, 18, 0x4dabf7);
  for (const v of [8, 11, 14]) p.fill(Wu - 4, 4, v, Wu - 2, 5, v + 1, 0xffffff);
  p.fill(Wu - 3, 5, 15, Wu - 2, 7, 16, BIO.banana); // a banana left on the desk
  // The Silly Lab Button: hazard pedestal with one enormous glowing red button
  p.fill(16, 1, 2, 20, 4, 6, BIO.banana);
  p.fill(16, 2, 2, 20, 3, 6, dark);
  p.fill(17, 4, 3, 19, 6, 5, 0xff4d4f, EM);
  // Pipework + gauges on the back wall, lamp overhead
  p.fill(4, 12, 0, Wu - 4, 13, 1, PAL.iron);
  for (const u of [8, 18, 28]) p.set(u, 13, 0, BIO.jellyGreen, EM);
  p.fill(Wu / 2 - 1, 20, 13, Wu / 2 + 1, 22, 15, 0xfff3b0, EM);
}

/** SW · Spirit Tree Hollow: the carved room inside the Camphor Spirit Tree (paper lanterns, mushroom stools, tea kettle, Spirit Lantern Bell). */
function sculptSpiritHollow(ctx: SculptCtx): void {
  const r = roomById('spirit-hollow');
  const warmHeart = 0x8f5e3a;
  const warmCedar = 0xa67349;
  const warmMoss = 0x3b7a4b;
  sculptRoomShell(ctx, r, {
    wall: (my, along, side) => (hash3(along + side * 31, my, 7) > (my < 3 ? 0.52 : 0.82) ? warmMoss : (my & 1) === 0 ? warmCedar : warmHeart),
    trim: (my, along) => ((my + along) % 3 === 0 ? warmMoss : warmHeart),
    window: () => PAL.warmGlow,
    roof: [BIO.mossDeep],
    awning: [BIO.mossDeep, warmHeart],
    mat: warmMoss,
  });
  const p = roomPen(ctx, r);
  const { Wu, Dv } = p;
  // Tree-ring floor with warm honey heartwood and glowing firefly-moss inlay at the back shrine
  p.floor((u, v) => {
    const rr = Math.hypot(u + 0.5 - Wu / 2, v + 0.5 - Dv / 2);
    return rr > 17 ? warmMoss : rr < 2 ? 0xa87a4a : Math.floor(rr / 3) & 1 ? 0xd9b07a : 0xc69862;
  });
  for (const [u, v] of [[11, 2], [16, 2], [9, 6], [18, 6]] as [number, number][]) {
    p.tile(u, v, PAL.warmGlow, EMH);
  }
  // Spirit Lantern Bell hanging in a warm cedar shrine arch at the back of the hollow
  p.fill(10, 1, 0, 12, 13, 2, warmHeart);
  p.fill(16, 1, 0, 18, 13, 2, warmHeart);
  p.fill(10, 13, 0, 18, 14, 2, warmCedar);
  // Warm flanking spirit sconces on the shrine posts so the bell arch reads clearly in Aurora & Day
  p.fill(10, 8, 1, 12, 10, 2, PAL.warmGlow, EM);
  p.fill(16, 8, 1, 18, 10, 2, PAL.warmGlow, EM);
  // Glowing golden Spirit Lantern Bell with warm amber lantern body and teal firefly clapper
  p.fill(13, 11, 0, 15, 13, 2, 0xfff3bf, EM);
  p.fill(13, 8, 0, 15, 11, 2, 0xffd966, EM);
  p.fill(12, 7, 0, 16, 8, 2, 0xffc83d, EM);
  p.set(12, 8, 1, PAL.goldPale, GDM);
  p.set(15, 8, 1, PAL.goldPale, GDM);
  p.fill(13, 6, 0, 15, 7, 2, 0x5eead4, EM);
  // Stump tea table with a kettle, glowing firefly jar, and two cups, ringed by mushroom stools
  p.fill(3, 1, 6, 7, 3, 10, 0xc69862);
  p.fill(3, 3, 6, 7, 4, 10, 0xf0d5a8);
  p.fill(4, 4, 7, 6, 6, 9, PAL.iron);
  p.set(6, 5, 8, PAL.iron);
  p.set(4, 6, 7, PAL.goldPale, GDM);
  p.set(3, 4, 6, 0xffffff);
  p.set(6, 4, 9, 0xffffff);
  p.set(3, 4, 9, 0xffd966, EM); // glowing firefly tea-table jar
  for (const [u, v] of [[4, 13], [4, 2], [9, 7]] as [number, number][]) {
    p.fill(u, 1, v, u + 1, 3, v + 1, BIO.vanilla);
    p.fill(u - 1, 3, v - 1, u + 2, 4, v + 2, 0xe03131);
    p.set(u, 4, v, 0xffffff);
  }
  // Moss bed with bright glow-cap mushrooms in the far corner
  p.fill(Wu - 6, 1, 3, Wu - 2, 2, 9, warmMoss);
  p.fill(Wu - 5, 2, 4, Wu - 4, 4, 5, PAL.mint, EM);
  p.fill(Wu - 3, 2, 7, Wu - 2, 4, 8, PAL.roseLight, EM);
  p.set(Wu - 4, 2, 6, 0xffd966, EM);
  // Red-capped warm paper lanterns strung low enough to frame the hollow in 1P and 3P
  for (const [u, v] of [[6, 6], [Wu - 8, 6], [6, Dv - 8], [Wu - 8, Dv - 8]] as [number, number][]) {
    p.fill(u, 16, v, u + 1, 22, v + 1, warmHeart);
    p.fill(u, 12, v, u + 2, 16, v + 2, 0xfff1c9, EM);
    p.fill(u, 15, v, u + 2, 16, v + 2, 0xe03131);
  }
}

/** S · Candy-Cat Frosted Café: the walk-in bakery (cupcake counter, crackling hearth, Weekly Trophy Shelf, Bakery Service Bell). */
function sculptCandyCafe(ctx: SculptCtx): void {
  const r = roomById('candy-bakery');
  sculptRoomShell(ctx, r, {
    wall: (my) => (my < 3 ? 0xffc4dc : BIO.vanilla),
    trim: () => BIO.strawberry,
    window: () => PAL.warmGlow,
    roof: [BIO.vanilla, BIO.mintDeep, BIO.mintFrost, BIO.mintDeep, 0xffffff],
    awning: [BIO.strawberry, 0xffffff],
    mat: BIO.strawberry,
    chimney: true,
  });
  const p = roomPen(ctx, r);
  const { Wu, Dv } = p;
  p.floor((u, v) => (u < 1 || v < 1 || u >= Wu - 1 || v >= Dv - 1 ? BIO.wafer : ((u >> 2) + (v >> 2)) & 1 ? 0xffc4dc : BIO.vanilla));
  // Cupcake counter along the back wall with the gold Bakery Service Bell in the middle
  p.fill(8, 1, 2, 28, 4, 5, BIO.wafer);
  p.fill(8, 4, 2, 28, 5, 5, 0xffc4dc);
  const frosting = [BIO.strawberry, 0xffffff, 0xb197fc, 0xffe066];
  [10, 13, 22, 25].forEach((u, i) => {
    p.fill(u, 5, 3, u + 2, 6, 5, i % 2 === 0 ? BIO.mintDeep : BIO.cookie);
    p.fill(u, 6, 3, u + 2, 7, 5, frosting[i]);
    p.set(u, 7, 3, 0xe03131);
  });
  p.fill(17, 5, 3, 19, 7, 5, PAL.gold, GD);
  p.set(17, 7, 3, PAL.goldPale, GD);
  // Jar shelf on the back wall
  p.fill(6, 9, 0, 30, 10, 2, BIO.wafer);
  for (let u = 7; u < 29; u += 3) p.fill(u, 10, 0, u + 2, 12, 1, [BIO.jellyPink, BIO.mintDeep, 0xffe066, 0xb197fc][(u / 3) & 3], CRM);
  // Crackling hearth on the left wall
  p.fill(0, 1, 10, 3, 8, 20, PAL.creamDark, MS);
  p.fill(1, 1, 12, 3, 5, 18, PAL.indigoDark);
  for (let v = 12; v < 18; v++) {
    p.set(2, 1, v, (v & 1) === 0 ? PAL.emberHot : PAL.ember, EM);
    p.set(1, 1, v, PAL.emberDeep, EM);
  }
  p.set(2, 2, 14, PAL.emberHot, EM);
  p.set(2, 2, 15, PAL.ember, EM);
  p.set(2, 3, 14, 0xffd43b, EM);
  p.fill(0, 8, 9, 4, 9, 21, BIO.choc);
  // Weekly Trophy Shelf on the right wall: one keepsake per finished chapter, empty stands for the rest
  p.fill(Wu - 1, 1, 8, Wu, 12, 20, BIO.wafer);
  p.fill(Wu - 3, 1, 8, Wu - 1, 4, 20, BIO.strawberryDeep);
  p.fill(Wu - 3, 4, 8, Wu - 1, 5, 20, 0xffc4dc);
  p.fill(Wu - 2, 8, 8, Wu - 1, 9, 20, BIO.choc);
  p.fill(Wu - 3, 5, 10, Wu - 2, 7, 11, PAL.gold, GDM);
  p.set(Wu - 3, 7, 10, 0xfff1b8, EM);
  p.set(Wu - 3, 5, 13, PAL.creamDark);
  p.set(Wu - 3, 6, 13, PAL.crystal, CRM);
  p.set(Wu - 3, 7, 13, PAL.crystalPale, EM);
  p.set(Wu - 3, 5, 16, PAL.rose);
  p.set(Wu - 3, 6, 16, PAL.goldPale, EM);
  p.set(Wu - 2, 9, 11, PAL.iceCrystal, CRM);
  p.set(Wu - 2, 10, 11, 0xcfefff, EM);
  p.set(Wu - 2, 9, 14, PAL.creamDark);
  p.set(Wu - 2, 9, 17, PAL.creamDark);
  // A little café table by the window + the warm lamp overhead
  p.fill(Wu - 9, 1, Dv - 7, Wu - 8, 3, Dv - 6, 0xffffff);
  p.fill(Wu - 10, 3, Dv - 8, Wu - 7, 4, Dv - 5, 0xffc4dc);
  p.fill(Wu / 2 - 1, 19, 13, Wu / 2 + 1, 21, 15, PAL.warmGlow, EM);
}

/** N · Aurora Throne Hall (5/5): vaulted amethyst-and-gold hall, crystal pillars, throne and the Frostcrystal Crown showcase alcove. */
function sculptThroneHall(ctx: SculptCtx): void {
  const r = roomById('throne-hall');
  sculptRoomShell(ctx, r, {
    wall: (my, along) => (my >= 8 ? PAL.amethLight : (along + my) % 2 === 0 ? PAL.ameth : PAL.amethDark),
    trim: () => PAL.gold,
    trimOpts: GDM,
    window: () => PAL.crystalPale,
    roof: [PAL.amethLight, PAL.ameth, PAL.crystalDeep, PAL.ameth, PAL.gold],
    awning: [PAL.gold, PAL.ameth],
    mat: PAL.gold,
  });
  const p = roomPen(ctx, r);
  const { Wu } = p;
  // Amethyst tiles with a rose-and-gold carpet runner from the doorway to the showcase
  p.floor((u, v) => {
    if (v >= 4 && (u === Wu / 2 - 3 || u === Wu / 2 + 2)) return PAL.gold;
    if (v >= 4 && u > Wu / 2 - 3 && u < Wu / 2 + 2) return PAL.rose;
    return ((u >> 2) + (v >> 2)) & 1 ? 0x7048e8 : 0x5f3dc4;
  });
  // Four floor-to-vault crystal pillars flanking the aisle
  for (const u of [4, Wu - 6]) {
    for (const v of [10, 24]) {
      p.fill(u, 1, v, u + 2, 2, v + 2, PAL.gold, GDM);
      for (let y = 2; y < 21; y++) p.fill(u, y, v, u + 2, y + 1, v + 2, (y >> 1) & 1 ? PAL.crystal : PAL.crystalPale, CR);
      p.fill(u, 21, v, u + 2, 22, v + 2, PAL.gold, GDM);
    }
  }
  // Frostcrystal Crown showcase alcove: gold dais, plinth, a small crown replica between aurora crystals
  p.fill(Wu / 2 - 5, 1, 0, Wu / 2 + 5, 2, 5, PAL.gold, GDM);
  p.fill(Wu / 2 - 4, 2, 0, Wu / 2 + 4, 3, 4, PAL.amethLight);
  p.fill(Wu / 2 - 1, 3, 1, Wu / 2 + 1, 5, 3, PAL.cream);
  p.fill(Wu / 2 - 1, 5, 1, Wu / 2 + 1, 6, 3, PAL.gold, GD);
  p.set(Wu / 2 - 1, 6, 1, PAL.gold, GD);
  p.set(Wu / 2, 6, 2, PAL.gold, GD);
  p.set(Wu / 2 - 1, 7, 1, PAL.iceCrystal, EM);
  p.set(Wu / 2, 7, 2, PAL.rose, EM);
  p.fill(Wu / 2 - 4, 3, 1, Wu / 2 - 3, 8, 2, PAL.mint, CR);
  p.set(Wu / 2 - 4, 8, 1, 0xffffff, EM);
  p.fill(Wu / 2 + 3, 3, 1, Wu / 2 + 4, 8, 2, PAL.crystalPale, CR);
  p.set(Wu / 2 + 3, 8, 1, 0xffffff, EM);
  // The Aurora Throne beside the alcove
  p.fill(2, 1, 0, 7, 3, 4, PAL.ameth);
  p.fill(2, 3, 0, 7, 10, 1, PAL.crystalDeep);
  p.fill(2, 3, 1, 3, 5, 4, PAL.amethLight);
  p.fill(6, 3, 1, 7, 5, 4, PAL.amethLight);
  p.fill(2, 10, 0, 7, 11, 1, PAL.gold, GDM);
  p.set(4, 11, 0, PAL.mint, EM);
  p.fill(Wu / 2 - 1, 18, 17, Wu / 2 + 1, 20, 19, PAL.goldPale, EM); // chandelier
}

/** All six walk-in interiors (authored before the terrain so scatter and AO respect their floors). */
function sculptInteriors(ctx: SculptCtx): void {
  sculptPokeCenter(ctx);
  sculptSkyCottage(ctx);
  sculptBananaLabBay(ctx);
  sculptSpiritHollow(ctx);
  sculptCandyCafe(ctx);
  sculptThroneHall(ctx);
}

// ---------------------------------------------------------------------------
// ARCHIPELAGO BRIDGES, GRAND STAIRS, GLIDE LEDGES, FROZEN PONDS & STREET FURNITURE
// ---------------------------------------------------------------------------
interface WalkPatch {
  x0: number;
  x1: number;
  z0: number;
  z1: number;
  height: (x: number, z: number) => number;
}

const GRAND_STAIRS = { x0: -2.5, x1: 2.5, walkX0: -2.0, walkX1: 2.0, z0: -24.0, z1: -16.0 };

/** Analytic walkable height along the smooth 0.25u Grand North Stairs (Sanctuary Plaza -> North Bridgehead). */
function grandStairsHeightAt(x: number, z: number): number {
  if (x < GRAND_STAIRS.walkX0 || x >= GRAND_STAIRS.walkX1 || z < GRAND_STAIRS.z0 || z >= GRAND_STAIRS.z1) return -999;
  const f = clamp((GRAND_STAIRS.z1 - z) / (GRAND_STAIRS.z1 - GRAND_STAIRS.z0), 0, 1);
  return Math.round((f * T_BRIDGEHEAD) / U) * U;
}

function sculptGrandStairs(ctx: SculptCtx): void {
  const { vb } = ctx;
  const gx0 = G(GRAND_STAIRS.x0);
  const gx1 = G(GRAND_STAIRS.x1);
  const gz0 = G(GRAND_STAIRS.z0);
  const gz1 = G(GRAND_STAIRS.z1);
  for (let gz = gz0; gz < gz1; gz++) {
    const z = (gz + 0.5) * U;
    const f = clamp((GRAND_STAIRS.z1 - z) / (GRAND_STAIRS.z1 - GRAND_STAIRS.z0), 0, 1);
    const topCell = Math.max(0, Math.round((f * T_BRIDGEHEAD) / U)) - 1;
    for (let gx = gx0; gx < gx1; gx++) {
      const curb = gx < gx0 + 2 || gx >= gx1 - 2;
      const top = curb ? topCell + 1 : topCell;
      for (let gy = -1; gy <= top; gy++) {
        const col = curb
          ? PAL.creamDark
          : gy === top
            ? (gz & 2) === 0 ? PAL.creamLight : PAL.cream
            : PAL.slateLight;
        vb.setCell(gx, gy, gz, col, gy === top && !curb ? MH : MS);
      }
    }
  }
  // Four warm frost-stone crystal lanterns guarding the foot and crest of the Grand Stairs
  crystalLantern(ctx, gx0, 0, gz1 - 1, 4, PAL.warmGlow);
  crystalLantern(ctx, gx1 - 1, 0, gz1 - 1, 4, PAL.warmGlow);
  crystalLantern(ctx, gx0, G(T_BRIDGEHEAD), gz0 + 1, 4, PAL.roseLight);
  crystalLantern(ctx, gx1 - 1, G(T_BRIDGEHEAD), gz0 + 1, 4, PAL.roseLight);
}

/** Deck-top height of radial bridge `b` at fine row `k` (0 = Sanctuary end), shared by sculpt + walk map. */
function archBridgeRowY(b: ArchBridgeSpec, len: number, k: number): number {
  const t = clamp(((k + 0.5) * U) / len, 0, 1);
  return Math.round((b.ay + (b.by - b.ay) * t + b.arch * Math.sin(t * Math.PI)) / U) * U;
}

/** Index of the radial homework bridge whose 3.5u walkable deck covers (x, z), or -1. */
function archBridgeIndexAt(x: number, z: number): number {
  for (let i = 0; i < ARCH_BRIDGES.length; i++) {
    const b = ARCH_BRIDGES[i];
    const dx = b.bx - b.ax;
    const dz = b.bz - b.az;
    const len = Math.hypot(dx, dz);
    const rx = x - b.ax;
    const rz = z - b.az;
    const proj = (rx * dx + rz * dz) / len;
    if (proj < 0 || proj >= len) continue;
    const perp = Math.abs((-rx * dz + rz * dx) / len);
    if (perp > b.width * 0.5 - U) continue; // 1.75u walkable half-width (3.5u clear interior!)
    return i;
  }
  return -1;
}

/** Exact analytic deck height of radial bridge `i` (matches the sculpted deck rows to 0.00u). */
function archBridgeHeightAt(i: number, x: number, z: number): number {
  const b = ARCH_BRIDGES[i];
  const dx = b.bx - b.ax;
  const dz = b.bz - b.az;
  const len = Math.hypot(dx, dz);
  const proj = ((x - b.ax) * dx + (z - b.az) * dz) / len;
  return archBridgeRowY(b, len, Math.floor(proj / U));
}

/** Deck-top height of outer-ring link slab `k` (1.0u slabs, 0 = the `from` biome end). */
function ringLinkSlabY(link: RingLinkSpec, k: number): number {
  const t = clamp((k + 0.5) / link.len, 0, 1);
  return Math.round((link.ay + (link.by - link.ay) * t) / U) * U;
}

/** Index of the outer-ring link whose walkable deck covers (x, z), or -1. */
function ringLinkIndexAt(x: number, z: number): number {
  for (let i = 0; i < RING_LINKS.length; i++) {
    const l = RING_LINKS[i];
    const rx = x - l.ax;
    const rz = z - l.az;
    const proj = rx * l.ux + rz * l.uz;
    if (proj < 0 || proj >= Math.ceil(l.len)) continue;
    if (Math.abs(-rx * l.uz + rz * l.ux) > l.width * 0.5 - U) continue;
    return i;
  }
  return -1;
}

/**
 * v6 Weekly Ring: length of the shimmer Shore Gate band at each end of an outer-ring span. The deck
 * reaches BRIDGE_INSET (2.5u) onto each island, so a 6u band puts the gate ~3.5u off a locked
 * island's shore and keeps its whole cliff apron sealed.
 */
export const SHORE_GATE_BAND = 6.0;

/**
 * Bridge-Gate mask of outer-ring span `link` at distance `proj` along its deck (v6 Weekly Ring):
 * the span lights up as soon as EITHER neighbour is unlocked today (an any-of middle), while a
 * Shore Gate band at each end keeps Violet off a still-locked island. Citadel (#6) spans stay
 * sealed end to end until 5/5.
 */
export function ringLinkCellGate(link: RingLinkSpec, proj: number): number {
  const a = bodyById(link.from).gate;
  const b = bodyById(link.to).gate;
  if (a === GATE_ALL || b === GATE_ALL) return GATE_ALL;
  if (proj < SHORE_GATE_BAND) return a;
  if (proj > link.len - SHORE_GATE_BAND) return b;
  return GATE_ANY | a | b;
}

function ringLinkHeightAt(i: number, x: number, z: number): number {
  const l = RING_LINKS[i];
  return ringLinkSlabY(l, Math.floor((x - l.ax) * l.ux + (z - l.az) * l.uz));
}

/** World yaw that turns a box's local +X onto the (ux, uz) heading. */
const headingYaw = (ux: number, uz: number): number => Math.atan2(-uz, ux);

/**
 * Sculpts one lantern-lined stone-and-timber homework bridge on a clean local frame (+X runs down
 * the span from the Sanctuary, Z across the 4.0u deck). The progression builder turns the merged
 * boxes onto the bridge's exact 60° ray, so every plank stays square to the deck and the whole
 * bridge can pop into existence the moment its Station is finished.
 */
function sculptLocalBridge(pb: VoxelBuilder, b: ArchBridgeSpec): void {
  const len = Math.hypot(b.bx - b.ax, b.bz - b.az);
  const rows = Math.floor(len / U);
  const half = Math.round((b.width * 0.5) / U);
  for (let k = 0; k < rows; k++) {
    const t = clamp(((k + 0.5) * U) / len, 0, 1);
    const topCell = Math.round(archBridgeRowY(b, len, k) / U) - 1;
    const plankBand = (k >> 1) & 1;
    const endT = Math.min(t, 1 - t);
    const soffit = endT < 0.14 ? 3 : endT < 0.28 ? 2 : 1;
    for (let j = -half; j < half; j++) {
      const edge = j === -half || j === half - 1;
      // Deck course (top face at (topCell + 1) * U == archBridgeHeightAt)
      if (edge) {
        pb.setCell(k, topCell, j, PAL.creamDark, MI);
        pb.setCell(k, topCell + 1, j, plankBand === 0 ? PAL.creamLight : PAL.cream, MI);
      } else {
        const centerGuide = j === -1 || j === 0;
        pb.setCell(k, topCell, j, centerGuide ? PAL.crystalPale : plankBand === 0 ? PAL.plank : PAL.timberLight, centerGuide ? CRM : MH);
      }
      // Stone soffit arch underneath (deeper near bridgeheads, light mid-span)
      for (let d = 1; d <= soffit; d++) {
        if (d > 1 && !edge && j > -half + 2 && j < half - 3) continue;
        pb.setCell(k, topCell - d, j, d === 1 ? PAL.slateLight : PAL.slateDark, MI);
      }
    }
  }
  // Warm frost-stone lantern posts spaced evenly along both outer kerbs (clear of the walkable interior)
  const postCount = Math.max(3, Math.round(len / 7.5));
  for (let p = 1; p < postCount; p++) {
    const k = Math.round((p / postCount) * rows);
    const baseY = Math.round(archBridgeRowY(b, len, k) / U);
    for (const j of [-half - 1, half]) drawLantern(pb, k, baseY, j, 3, b.lanternColor);
  }
}

/** Themed deck palettes of the outer-ring traversal links. */
const LINK_STYLE: Record<RingLinkKind, { a: number; b: number; rail: number; opts: VoxelAddOptions }> = {
  slide: { a: BIO.rink, b: 0xdff7fb, rail: PAL.iceCrystal, opts: CRM },
  bounce: { a: 0x4a388a, b: 0x5a46a6, rail: PAL.gold, opts: MI },
  updraft: { a: BIO.cloud, b: BIO.cloudBlue, rail: BIO.cloudPink, opts: MI },
};

/** Where each outer-ring link's traversal toys sit (distance `d` along the deck from its `from` end). */
function ringLinkToySpots(l: RingLinkSpec): { kind: 'ice' | 'bounce' | 'geyser'; d: number }[] {
  const out: { kind: 'ice' | 'bounce' | 'geyser'; d: number }[] = [];
  if (l.kind === 'slide') {
    // Frosted Ice-Slide Path: overlapping skate discs down the whole deck
    for (let d = 2.5; d < l.len - 1.5; d += 2.5) out.push({ kind: 'ice', d });
  } else if (l.kind === 'bounce') {
    // Star-Bounce Launch Chain: four star pads that pass Violet down the link
    for (const f of [0.2, 0.4, 0.6, 0.8]) out.push({ kind: 'bounce', d: l.len * f });
  } else {
    // Updraft Wind Geysers at both ends (the Glide Boost Rings hang between them)
    out.push({ kind: 'geyser', d: 5 }, { kind: 'geyser', d: l.len - 5 });
  }
  return out;
}

/** Seconds into the scripted overlook glide at which each of the five Cloudsdale Sky-Rings hangs. */
const SKY_RING_TIMES: readonly number[] = [0.55, 1.2, 1.85, 2.5, 3.15];

/**
 * One outer-ring traversal link between two neighbouring biomes: 1.0u deck slabs + kerb rails laid
 * as yawed macro boxes (3 instances per metre), stepping gently down any elevation change.
 */
function sculptRingLink(ctx: SculptCtx, link: RingLinkSpec): void {
  const yaw = headingYaw(link.ux, link.uz);
  const style = LINK_STYLE[link.kind];
  const px = -link.uz;
  const pz = link.ux;
  const n = Math.ceil(link.len);
  const edge = link.width * 0.5 - U / 2;
  // Traversal toy markers flush on the deck: gold star pads / glowing mint updraft vents
  for (const spot of ringLinkToySpots(link)) {
    if (spot.kind === 'ice') continue;
    const x = link.ax + link.ux * spot.d;
    const z = link.az + link.uz * spot.d;
    const h = ringLinkSlabY(link, Math.floor(spot.d));
    if (spot.kind === 'bounce') {
      macroBox(ctx, x, h + 0.03, z, 1.7, 0.06, 1.7, PAL.gold, GDM, yaw + Math.PI / 4);
      macroBox(ctx, x, h + 0.05, z, 1.7, 0.06, 1.7, PAL.goldPale, EMH, yaw);
    } else {
      macroBox(ctx, x, h + 0.03, z, 2.2, 0.06, 2.2, 0xffffff, MI, yaw);
      macroBox(ctx, x, h + 0.05, z, 1.4, 0.06, 1.4, PAL.mint, EMH, yaw + Math.PI / 4);
    }
  }
  for (let k = 0; k < n; k++) {
    const h = ringLinkSlabY(link, k);
    const x = link.ax + link.ux * (k + 0.5);
    const z = link.az + link.uz * (k + 0.5);
    macroBox(ctx, x, h - 0.25, z, 1.0, 0.5, link.width - 2 * U, (k & 1) === 0 ? style.a : style.b, style.opts, yaw);
    if (!ctx.ultra && (k & 1) === 1) continue; // Cozy keeps every other kerb stone
    for (const side of [-1, 1]) {
      macroBox(ctx, x + px * edge * side, h, z + pz * edge * side, 1.0, 0.5, U, style.rail, link.kind === 'bounce' ? GDM : style.opts, yaw);
    }
  }
  // Glowing gateway posts at both ends
  for (const [ex, ez, ey] of [[link.ax, link.az, link.ay], [link.bx, link.bz, link.by]] as [number, number, number][]) {
    for (const side of [-1, 1]) {
      const x = ex + px * (link.width * 0.5 + 0.4) * side;
      const z = ez + pz * (link.width * 0.5 + 0.4) * side;
      macroBox(ctx, x, ey + 0.75, z, 0.5, 2.0, 0.5, PAL.creamLight, MI, yaw);
      macroBox(ctx, x, ey + 2.05, z, 0.6, 0.6, 0.6, style.rail, EMH, yaw + Math.PI / 4);
    }
  }
}

/** Elevated Crystal-Wing Glide Overlook platforms on the Cloudsdale (y=6) & Stadium (y=4) rims. */
function sculptGlideLedges(ctx: SculptCtx): void {
  const { vb } = ctx;
  for (const ledge of GLIDE_LEDGES) {
    const cx = G(ledge.x);
    const cy = G(ledge.y) - 1; // the apron's own course, resting on the biome's snow
    const cz = G(ledge.z);
    // Frosted stone takeoff apron (a walk-over decal resting on the macro terrain)
    inlayDisc(ctx, cx, cz, cy, 7, (dx, dz, r) => {
      if (r > 5.5) return PAL.creamDark;
      return (Math.floor(dx + dz) & 1) === 0 ? PAL.creamLight : PAL.cobbleLight;
    });
    // Glowing takeoff chevron line pointing out across the sky bridge
    for (let k = -2; k <= 3; k++) {
      const gx = cx + Math.round(ledge.dx * k * 1.4);
      const gz = cz + Math.round(ledge.dz * k * 1.4);
      inlayCell(ctx, gx, cy, gz, ledge.color, EMH);
    }
    // Twin wind-pennant poles flanking the takeoff edge (set outside the 4.0u bridge kerb for unobstructed glides)
    const px = -ledge.dz;
    const pz = ledge.dx;
    for (const side of [-1, 1]) {
      const bx = cx + Math.round(px * 8.6 * side);
      const bz = cz + Math.round(pz * 8.6 * side);
      vb.fillGrid(bx, cy, bz, bx + 1, cy + 7, bz + 1, PAL.timberDark, MI);
      vb.setCell(bx, cy + 7, bz, PAL.gold, GD);
      vb.setCell(bx + Math.round(ledge.dx), cy + 6, bz + Math.round(ledge.dz), ledge.color, CR);
      vb.setCell(bx + Math.round(ledge.dx * 2), cy + 5, bz + Math.round(ledge.dz * 2), PAL.roseLight, CR);
    }
  }
}

// ---------------------------------------------------------------------------
// v5.0 THEMED BIOME SCULPTS (100% original procedural voxel geometry, shared colour/material buckets)
// ---------------------------------------------------------------------------
const CLOUD_SKIN: ReadonlyMap<number, number> = new Map([
  [PAL.timberDark, 0x8fb2ee],
  [PAL.timber, 0xbcd7ff],
  [PAL.timberLight, 0xe2efff],
  [PAL.shingle, 0xff9fcf],
  [PAL.shingleDark, 0xf47fb9],
  [PAL.shingleLight, 0xffc4e3],
  [PAL.cream, BIO.cloud],
  [PAL.creamLight, 0xffffff],
  [PAL.creamDark, BIO.cloudLilac],
  [PAL.plaster, 0xffffff],
]);
const BANANA_SKIN: ReadonlyMap<number, number> = new Map([
  [PAL.slateDark, BIO.bananaPeel],
  [PAL.slate, BIO.bananaDeep],
  [PAL.slateLight, BIO.banana],
]);
/** Station hue of each Bridge Gate (pedestal gem, glow ring, sealed-bridge ghost). */
const GATE_HUES: readonly number[] = [BIO.stadiumRed, 0xffa8dc, BIO.banana, PAL.mint, BIO.strawberry];

const snap = (v: number): number => Math.round(v / U) * U;
const polar = (b: IslandBodySpec, r: number, deg: number): { x: number; z: number } => ({
  x: snap(b.cx + r * Math.cos((deg * Math.PI) / 180)),
  z: snap(b.cz + r * Math.sin((deg * Math.PI) / 180)),
});

// ----- Playground toy anchors (world units) -----
const SPARK_GEYSER = { x: B_SPARK.cx - 6.0, z: B_SPARK.cz + 17.0 };
const SPARK_PADS = [78, 56, 34, 12].map((deg) => polar(B_SPARK, 19.0, deg));
const BANANA_KEYS = [115, 107, 99, 91, 83, 75, 67, 59].map((deg) => polar(B_BANANA, 24.5, deg));
const BANANA_PADS = [290, 320, 350].map((deg) => polar(B_BANANA, 24.5, deg));
const CUPCAKE = { x: B_CANDY.cx - 13.0, z: B_CANDY.cz + 9.0 };
const PARADE_BELL = { x: B_CANDY.cx + 12.5, z: B_CANDY.cz + 8.0 };
const AURORA_SPIRE = { x: B_CROWN.cx, z: B_CROWN.cz - 14.0 };
const AURORA_GEYSER = { x: B_CROWN.cx, z: B_CROWN.cz - 9.5 };
const RAINBOW = { x: B_CLOUD.cx, z: B_CLOUD.cz + 4.0, r0: 19.0, band: 1.0, thick: 1.5 };
const RAINBOW_HUES = [0xb197fc, 0x74c0fc, 0x7be495, 0xffe066, 0xffa94d, 0xff6b81];
const FIREFLY_SWARMS: readonly [number, number][] = [
  [DOME.x - 5.0, DOME.z + 5.5],
  [SPIRIT_TREE.x + 7.5, SPIRIT_TREE.z - 5.0],
  [SPIRIT_TREE.x + 2.0, SPIRIT_TREE.z + 9.5],
  [RINK.x - 2.0, RINK.z - 9.5],
];
const BANANA_BUDDIES: readonly [number, number][] = [
  [BANANA_PADS[0].x - 2.6, BANANA_PADS[0].z + 1.6],
  [BANANA_PADS[1].x - 2.4, BANANA_PADS[1].z + 2.2],
  [BANANA_PADS[2].x - 2.8, BANANA_PADS[2].z + 0.6],
  [BANANA_KEYS[0].x + 0.4, BANANA_KEYS[0].z - 2.8],
  [BANANA_KEYS[7].x - 1.2, BANANA_KEYS[7].z - 2.8],
];

/** Glowing launch-pad decal: `rim` ring, `fill` body, emissive star core. */
function padDecal(ctx: SculptCtx, x: number, y: number, z: number, r: number, rim: number, fill: number, core: number): void {
  inlayDisc(ctx, G(x), G(z), G(y), r, (dx, dz, rr) => {
    if (rr > r - 1.2) return rim;
    if (rr < 1.6 || (Math.abs(dx) < 0.8 && rr < r - 2.4) || (Math.abs(dz) < 0.8 && rr < r - 2.4)) return null;
    return fill;
  });
  inlayDisc(ctx, G(x), G(z), G(y), r - 1.2, (dx, dz, rr) =>
    rr < 1.6 || (Math.abs(dx) < 0.8 && rr < r - 2.4) || (Math.abs(dz) < 0.8 && rr < r - 2.4) ? core : null,
  EMH);
}

/** Original "Sparkbun" buddy statue: a round yellow critter with glowing teal cheeks and a zigzag lightning tail. */
function sculptSparkBuddy(vb: VoxelBuilder, x: number, y: number, z: number): void {
  vb.fillGrid(x - 1, y, z - 1, x + 6, y + 1, z + 5, PAL.creamDark, MS);
  vb.fillGrid(x, y + 1, z, x + 5, y + 5, z + 4, BIO.spark, MI);
  vb.fillGrid(x, y + 1, z, x + 5, y + 2, z + 4, BIO.sparkDeep, MI);
  vb.fillGrid(x + 1, y + 2, z + 4, x + 4, y + 4, z + 5, 0xfff3b0, MI);
  vb.fillGrid(x, y + 5, z, x + 5, y + 9, z + 4, BIO.spark, MI);
  vb.setCell(x + 1, y + 7, z + 4, PAL.indigoDark, MI);
  vb.setCell(x + 3, y + 7, z + 4, PAL.indigoDark, MI);
  vb.setCell(x, y + 6, z + 4, PAL.iceCrystal, EM);
  vb.setCell(x + 4, y + 6, z + 4, PAL.iceCrystal, EM);
  vb.setCell(x + 2, y + 6, z + 4, BIO.sparkDeep, MI);
  for (const ex of [x, x + 4]) {
    vb.fillGrid(ex, y + 9, z + 1, ex + 1, y + 12, z + 2, BIO.spark, MI);
    vb.setCell(ex, y + 12, z + 1, PAL.iceCrystalDeep, MI);
  }
  const tail: [number, number, number][] = [[2, 2, -1], [2, 3, -2], [3, 4, -2], [3, 5, -3], [2, 6, -3], [2, 7, -4], [3, 8, -4]];
  for (const [tx, ty, tz] of tail) {
    vb.setCell(x + tx, y + ty, z + tz, ty >= 6 ? 0xfff3b0 : BIO.sparkDeep, ty >= 6 ? EM : MI);
  }
}

/** NE biome: striped band-shell Stadium over the Spark-Forge, capture-orb plaza tiles, buddy statues, geyser + bounce parkour. */
function sculptSparkPeak(ctx: SculptCtx): void {
  const { vb, ultra } = ctx;
  const y0 = G(T_FORGE);

  // Red-and-white striped band shell (0.5u macro lattice): open to the South so Violet is never hidden inside
  const R = Math.round(STADIUM_R * 2);
  const H = Math.round(R * 0.86);
  const ms = new MacroSculpt(2, G(FORGE.x), y0, G(FORGE.z));
  for (let mx = -R; mx < R; mx++) {
    for (let mz = -R; mz < 3; mz++) {
      for (let my = 0; my < H; my++) {
        const dx = mx + 0.5;
        const dy = my + 0.5;
        const dz = mz + 0.5;
        const d = Math.hypot(dx / R, dy / H, dz / R);
        if (d > 1 || d < 1 - 1.3 / R) continue;
        if (Math.abs(dz + 4) < 3 && dy < 7 - 0.5 * (dz + 4) * (dz + 4)) continue; // east + west player arches
        const gore = Math.floor(((Math.atan2(dz, dx) + Math.PI) / (Math.PI * 2)) * 16);
        const trim = mz >= 1 || my === 0 || dy > H - 1.5;
        ms.set(mx, my, mz, trim ? PAL.gold : (gore & 1) === 0 ? BIO.stadiumRed : BIO.stadiumWhite, trim ? GDM : MI);
      }
    }
  }
  for (let my = H; my < H + 4; my++) {
    for (const mx of [-1, 0]) for (const mz of [-1, 0]) ms.set(mx, my, mz, my >= H + 2 ? BIO.spark : PAL.gold, my >= H + 2 ? EM : GDM);
  }
  ms.flush(ctx);
  ctx.blockers.push((x, z) => {
    const dx = x - FORGE.x;
    const dz = z - FORGE.z;
    if (dz > 1.4) return false;
    const r = Math.hypot(dx, dz);
    if (r < STADIUM_R - 1.3 || r > STADIUM_R + 0.3) return false;
    return Math.abs(dz + 2.0) > 1.0;
  });

  // Glowing capture-orb plaza tiles on the south apron (ring + band + glowing core; an original roundel)
  for (const [ox, oz] of [[-5.5, 9.25], [0, 11.0], [5.5, 9.25]] as [number, number][]) {
    const cx = G(FORGE.x + ox);
    const cz = G(FORGE.z + oz);
    inlayDisc(ctx, cx, cz, y0, 5.6, (_dx, _dz, r) => (r > 4.4 ? BIO.stadiumRed : r > 2.6 ? BIO.stadiumWhite : null));
    inlayDisc(ctx, cx, cz, y0, 2.6, (_dx, _dz, r) => (r > 1.5 ? PAL.gold : PAL.iceCrystal), EMH);
  }

  // Two lightning-tail buddy statues guarding the stadium apron
  sculptSparkBuddy(vb, G(FORGE.x - 8.0), y0, G(FORGE.z + 6.0));
  sculptSparkBuddy(vb, G(FORGE.x + 7.0), y0, G(FORGE.z + 6.0));

  // Spark Geyser + four Bounce-Pad parkour discs arcing round the meadow
  padDecal(ctx, SPARK_GEYSER.x, T_FORGE, SPARK_GEYSER.z, 6.5, PAL.gold, BIO.stadiumWhite, PAL.iceCrystal);
  SPARK_PADS.forEach((p, i) => padDecal(ctx, p.x, T_FORGE, p.z, 5.5, i % 2 === 0 ? BIO.stadiumRed : PAL.gold, BIO.stadiumWhite, BIO.spark));

  // Evolution-Stone crystal outcrops beside the mineable veins
  if (ultra) {
    crystalCluster(ctx, G(B_SPARK.cx - 11.5), y0, G(B_SPARK.cz - 15.5), 2, 1, [PAL.mint, PAL.iceCrystal, PAL.goldPale], 2101);
    crystalCluster(ctx, G(B_SPARK.cx + 17.5), y0, G(B_SPARK.cz + 7.5), 2, 1, [PAL.iceCrystal, PAL.goldPale, PAL.mint], 2102);
  }
}

/** Pastel storybook cottage (2.5u x 2u), door facing South. */
function sculptCottage(vb: VoxelBuilder, x: number, y: number, z: number, wall: number, roof: number): void {
  vb.fillGrid(x, y, z, x + 10, y + 6, z + 8, wall, MI);
  vb.fillGrid(x + 4, y, z + 7, x + 6, y + 4, z + 8, BIO.cloudLilac, MI);
  vb.fillGrid(x + 1, y + 2, z + 7, x + 3, y + 4, z + 8, PAL.warmGlow, EM);
  vb.fillGrid(x + 7, y + 2, z + 7, x + 9, y + 4, z + 8, PAL.warmGlow, EM);
  for (let i = 0; i < 5; i++) {
    vb.fillGrid(x - 1 + i, y + 6 + i, z - 1, x + 11 - i, y + 7 + i, z + 9, i === 4 ? BIO.cloud : roof, MI);
  }
}

/** Winged crystal-pony statue on a cloud plinth, facing +x (an original pastel pegasus silhouette). */
function sculptCrystalPony(vb: VoxelBuilder, x: number, y: number, z: number, body: number, mane: number): void {
  vb.fillGrid(x - 1, y, z - 1, x + 11, y + 1, z + 5, BIO.cloud, MS);
  for (const lx of [x + 1, x + 6]) for (const lz of [z, z + 3]) vb.fillGrid(lx, y + 1, lz, lx + 1, y + 4, lz + 1, body, CR);
  vb.fillGrid(x + 1, y + 4, z, x + 7, y + 7, z + 4, body, CR);
  vb.fillGrid(x + 6, y + 6, z + 1, x + 8, y + 10, z + 3, body, CR);
  vb.fillGrid(x + 7, y + 9, z + 1, x + 10, y + 11, z + 3, body, CR);
  vb.fillGrid(x + 5, y + 7, z + 1, x + 6, y + 11, z + 3, mane, CR);
  vb.fillGrid(x + 6, y + 10, z + 1, x + 7, y + 12, z + 3, mane, CR);
  vb.fillGrid(x, y + 3, z + 1, x + 1, y + 7, z + 3, mane, CR);
  for (let i = 0; i < 4; i++) {
    const col = i === 3 ? PAL.goldPale : 0xfff6cf;
    vb.fillGrid(x + 4 - i, y + 6 + i, z - 1 - i, x + 6 - i, y + 8 + i, z - i, col, CR);
    vb.fillGrid(x + 4 - i, y + 6 + i, z + 4 + i, x + 6 - i, y + 8 + i, z + 5 + i, col, CR);
  }
}

/** NW biome: the giant arching voxel rainbow, pastel cottages and winged crystal-pony statues. */
function sculptCloudsdale(ctx: SculptCtx): void {
  const { vb } = ctx;
  const y0 = G(T_TOWER);

  // Giant rainbow spanning the whole island: 1.0u courses with exact circular run-lengths (two boxes per band per course)
  const bands = RAINBOW_HUES.length;
  const rows = Math.ceil(RAINBOW.r0 + bands * RAINBOW.band);
  for (let row = 0; row < rows; row++) {
    const y = row + 0.5;
    for (let k = 0; k < bands; k++) {
      const ri = RAINBOW.r0 + k * RAINBOW.band;
      const ro = ri + RAINBOW.band;
      if (y >= ro) continue;
      const xo = Math.sqrt(ro * ro - y * y);
      const xi = y < ri ? Math.sqrt(ri * ri - y * y) : 0;
      if (xi > 0) {
        for (const side of [-1, 1]) {
          macroBox(ctx, RAINBOW.x + (side * (xi + xo)) / 2, T_TOWER + y, RAINBOW.z, xo - xi, 1.0, RAINBOW.thick, RAINBOW_HUES[k], MI);
        }
      } else {
        macroBox(ctx, RAINBOW.x, T_TOWER + y, RAINBOW.z, xo * 2, 1.0, RAINBOW.thick, RAINBOW_HUES[k], MI);
      }
    }
  }
  // Cloud cushions hugging both rainbow feet
  const footR = RAINBOW.r0 + (bands * RAINBOW.band) / 2;
  for (const side of [-1, 1]) {
    const fx = RAINBOW.x + side * footR;
    macroBox(ctx, fx, T_TOWER + 0.75, RAINBOW.z, 8.0, 1.5, 4.0, BIO.cloud, MI);
    macroBox(ctx, fx - side * 1.5, T_TOWER + 1.75, RAINBOW.z + 0.5, 4.0, 1.5, 3.0, 0xffffff, MI);
    macroBox(ctx, fx + side * 2.0, T_TOWER + 1.5, RAINBOW.z - 0.5, 3.0, 1.0, 2.5, BIO.cloudPink, MI);
  }
  ctx.blockers.push((x, z) => Math.abs(z - RAINBOW.z) < 2.4 && Math.abs(Math.abs(x - RAINBOW.x) - footR) < 4.4);

  // Pastel cottages + winged crystal-pony statues flanking the Rainbow Clocktower market
  sculptCottage(vb, G(B_CLOUD.cx - 15.25), y0, G(B_CLOUD.cz - 4.0), 0xffe1f0, 0xff9fcf);
  sculptCottage(vb, G(B_CLOUD.cx + 10.75), y0, G(B_CLOUD.cz - 6.0), 0xe1f0ff, 0x8fc4ff);
  sculptCottage(vb, G(B_CLOUD.cx + 17.75), y0, G(B_CLOUD.cz + 1.5), 0xfff3cf, 0xb197fc);
  sculptCrystalPony(vb, G(B_CLOUD.cx + 3.0), y0, G(B_CLOUD.cz + 2.5), 0xbfe3ff, 0xff9fcf);
  sculptCrystalPony(vb, G(B_CLOUD.cx - 13.0), y0, G(B_CLOUD.cz + 3.0), 0xffd0ea, 0xb197fc);
}

/** Giant curved banana sculpture (3.5u long, curling up at both tips). */
function sculptGiantBanana(vb: VoxelBuilder, x: number, y: number, z: number, alongX: boolean): void {
  for (let i = 0; i < 14; i++) {
    const lift = Math.round(((i - 6.5) / 6.5) ** 2 * 4);
    const tip = i === 0 || i === 13;
    const col = tip ? BIO.choc : i % 5 === 2 ? BIO.bananaLight : BIO.banana;
    const w = tip ? 1 : 2;
    if (alongX) vb.fillGrid(x + i, y + lift, z, x + i + 1, y + lift + w + 1, z + w, col, MI);
    else vb.fillGrid(x, y + lift, z + i, x + w, y + lift + w + 1, z + i + 1, col, MI);
  }
}

/** SE biome: giant banana bounce pads, the musical Banana-Piano Speedway and jelly geodes round the terraced quarry. */
function sculptBananaLab(ctx: SculptCtx): void {
  const { vb, ultra } = ctx;
  // Banana-Piano Speedway: eight rainbow xylophone keys laid along the south meadow arc
  const keyHues = [0xff6b81, 0xffa94d, 0xffe066, 0x7be495, 0x63d6c8, 0x74c0fc, 0xb197fc, 0xff9fcf];
  BANANA_KEYS.forEach((p, i) => {
    const cx = G(p.x);
    const cz = G(p.z);
    for (let gx = cx - 4; gx < cx + 4; gx++) {
      for (let gz = cz - 4; gz < cz + 4; gz++) {
        const rim = gx === cx - 4 || gx === cx + 3 || gz === cz - 4 || gz === cz + 3;
        inlayCell(ctx, gx, 0, gz, rim ? 0xffffff : keyHues[i], rim ? MH : EMH);
      }
    }
  });
  // Giant Banana Bounce Pads with a curved banana sculpture arching beside each one
  BANANA_PADS.forEach((p, i) => {
    padDecal(ctx, p.x, 0, p.z, 6.0, BIO.bananaPeel, BIO.bananaLight, 0xffffff);
    const out = polar(B_BANANA, 27.6, [290, 320, 350][i]);
    sculptGiantBanana(vb, G(out.x) - (i === 0 ? 7 : 0), 0, G(out.z) - (i === 0 ? 0 : 7), i === 0);
  });
  // Glowing jelly geodes
  const jelly: [number, number, number[]][] = [
    [165, 23.5, [BIO.jellyPink, 0xffb3d4, BIO.jellyPurple]],
    [238, 24.0, [BIO.jellyGreen, 0xc4f7d0, PAL.mint]],
    [25, 23.0, [BIO.jellyPurple, 0xdcc8ff, BIO.jellyPink]],
    [140, 26.0, [BIO.jellyGreen, BIO.jellyPink, 0xffffff]],
  ];
  jelly.forEach(([deg, r, cols], i) => {
    if (!ultra && i > 1) return;
    const p = polar(B_BANANA, r, deg);
    crystalCluster(ctx, G(p.x), 0, G(p.z), 2, 1, cols, 2300 + i);
  });
}

/** SW biome: the giant ancient mossy Camphor Spirit Tree with glowing lantern roots + frozen-pond rink lanterns. */
function sculptFireflyForest(ctx: SculptCtx): void {
  const { ultra } = ctx;
  const ms = new MacroSculpt(4, G(SPIRIT_TREE.x), 0, G(SPIRIT_TREE.z));
  // Mossy trunk (1.0u macro lattice). v5.2: its lowest 6u are the walk-in Spirit Tree Hollow
  // (`sculptSpiritHollow`), so the bole starts on the hollow's roof and tapers up into the canopy.
  for (let my = 6; my < 15; my++) {
    const flare = my < 9 ? 4.7 - (my - 6) * 0.7 : 2.5 - Math.min(0.5, (my - 9) * 0.04);
    for (let mx = -6; mx < 6; mx++) {
      for (let mz = -6; mz < 6; mz++) {
        const r = Math.hypot(mx + 0.5, mz + 0.5) + (hash3(mx, my >> 1, mz) - 0.5) * 0.5;
        if (r > flare) continue;
        const mossy = hash3(mx + 31, my, mz + 17) > (my < 8 ? 0.45 : 0.74);
        ms.set(mx, my, mz, mossy ? BIO.mossDeep : (my & 1) === 0 ? BIO.bark : BIO.barkDeep, MI);
      }
    }
  }
  // Six great roots snaking out from the hollow's walls (two of them frame the east root-arch doorway)
  const roots: [number, number][] = [];
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * Math.PI * 2 + Math.PI / 6;
    roots.push([Math.cos(a), Math.sin(a)]);
    for (let i = 4; i < 9; i++) {
      const mx = Math.round(Math.cos(a) * i - 0.5);
      const mz = Math.round(Math.sin(a) * i - 0.5);
      if (Math.abs(mx + 0.5) < 4 && Math.abs(mz + 0.5) < 4) continue; // inside the hollow's walls
      ms.set(mx, 0, mz, i === 8 ? BIO.mossDeep : BIO.bark, MI);
      if (i < 7) ms.set(mx, 1, mz, BIO.barkDeep, MI);
      if (i < 6) ms.set(mx, 2, mz, BIO.bark, MI);
    }
  }
  // Four overlapping leaf clouds make the broad camphor canopy
  const blobs: [number, number, number, number, number, number][] = [
    [0, 16, 0, 9, 5, 9],
    [-6, 14, 3, 6, 4, 6],
    [6, 14, -2, 6, 4, 6],
    [1, 19, -1, 6, 3.5, 6],
  ];
  for (const [bx, by, bz, rx, ry, rz] of blobs) {
    for (let mx = Math.floor(bx - rx); mx <= Math.ceil(bx + rx); mx++) {
      for (let my = Math.floor(by - ry); my <= Math.ceil(by + ry); my++) {
        for (let mz = Math.floor(bz - rz); mz <= Math.ceil(bz + rz); mz++) {
          const d = Math.hypot((mx + 0.5 - bx) / rx, (my + 0.5 - by) / ry, (mz + 0.5 - bz) / rz);
          if (d + (hash3(mx, my, mz) - 0.5) * 0.14 > 1) continue;
          const n = ultra ? vnoise2(mx * 0.45 + my * 0.3, mz * 0.45 - my * 0.2) : 0.5;
          ms.set(mx, my, mz, my + 0.5 < by - ry * 0.35 ? BIO.canopyDeep : n > 0.6 ? BIO.canopyLight : BIO.canopy, MI);
        }
      }
    }
  }
  ms.flush(ctx);
  ctx.blockers.push((x, z) => {
    const dx = x - SPIRIT_TREE.x;
    const dz = z - SPIRIT_TREE.z;
    const r = Math.hypot(dx, dz);
    // (the hollow's own walls + open doorway are blocked by its room shell)
    if (r < 4.4 || r > 9.6) return false;
    return roots.some(([rx, rz]) => segDist(dx, dz, rx * 5.0, rz * 5.0, rx * 9.0, rz * 9.0) < 0.85);
  });
  // Glowing lantern roots: a warm lantern at every root tip
  for (const [rx, rz] of roots) {
    crystalLantern(ctx, G(SPIRIT_TREE.x + rx * 10.0), 0, G(SPIRIT_TREE.z + rz * 10.0), 3, PAL.warmGlow);
  }
  // Turquoise lanterns ringing the Frozen Pond skating rink
  for (let k = 0; k < (ultra ? 8 : 4); k++) {
    const a = (k / (ultra ? 8 : 4)) * Math.PI * 2 + 0.3;
    crystalLantern(ctx, G(RINK.x + Math.cos(a) * (RINK.rx + 1.6)), 0, G(RINK.z + Math.sin(a) * (RINK.rz + 1.6)), 3, PAL.iceCrystal);
  }
}

/** Lollipop tree: white stick + a two-tone swirl disc facing South. */
function sculptLollipop(ctx: SculptCtx, x: number, y: number, z: number, a: number, b: number): void {
  markPost(ctx, x, z);
  const { vb } = ctx;
  vb.fillGrid(x, y, z, x + 1, y + 8, z + 1, 0xffffff, MI);
  for (let dx = -3; dx <= 3; dx++) {
    for (let dy = -3; dy <= 3; dy++) {
      const r = Math.hypot(dx, dy);
      if (r > 3.4) continue;
      const swirl = Math.floor((Math.atan2(dy, dx) / Math.PI + 1) * 3 + r * 0.9) & 1;
      vb.setCell(x + dx, y + 11 + dy, z, swirl === 0 ? a : b, MI);
    }
  }
}

/** S biome: frosted cookie garden, lollipop trees, the giant Cupcake Trampoline and the Pet Zoomie Parade Bell. */
function sculptCandyBakery(ctx: SculptCtx): void {
  const { vb, ultra } = ctx;
  // Frosted cookie garden: giant walk-over cookies stepping west of the dollhouse cafe
  const cookies: [number, number, number, boolean][] = [
    [-11.5, -7.0, 6.5, false],
    [-15.0, -2.5, 5.5, true],
    [-11.0, 1.5, 6.0, false],
    [-16.5, 3.5, 5.0, true],
    [-19.0, -6.5, 5.5, false],
    [10.5, 2.5, 5.5, true],
  ];
  cookies.forEach(([ox, oz, r, frosted], i) => {
    if (!ultra && i > 3) return;
    const sprinkles = [BIO.mintDeep, 0xffe066, 0x74c0fc, 0xffffff];
    inlayDisc(ctx, G(B_CANDY.cx + ox), G(B_CANDY.cz + oz), 0, r, (dx, dz, rr) => {
      const h = hash3(Math.floor(dx) + i * 17, 41, Math.floor(dz));
      if (rr > r - 1.1) return 0xc48a52;
      if (frosted) return h > 0.84 ? sprinkles[Math.floor(h * 97) % 4] : i % 2 === 1 ? BIO.strawberry : BIO.mintFrost;
      return h > 0.83 ? BIO.choc : BIO.cookie;
    });
  });
  // Lollipop trees + candy-cane gate posts
  const pops: [number, number, number, number][] = [
    [-8.0, 5.5, BIO.strawberry, 0xffffff],
    [-20.0, 0.5, BIO.mintDeep, 0xffffff],
    [15.5, -1.5, 0xffe066, BIO.strawberry],
    [6.5, 7.5, 0xb197fc, 0xffffff],
  ];
  for (const [ox, oz, a, b] of pops) sculptLollipop(ctx, G(B_CANDY.cx + ox), 0, G(B_CANDY.cz + oz), a, b);

  // Giant Cupcake Trampoline: pleated wrapper ring, frosting swirl, cherry on top
  const cx = G(CUPCAKE.x);
  const cz = G(CUPCAKE.z);
  inlayDisc(ctx, cx, cz, 0, 10.5, (dx, dz, r) => {
    if (r > 9.0) return (Math.floor((Math.atan2(dz, dx) / Math.PI + 1) * 12) & 1) === 0 ? BIO.mintDeep : 0xffffff;
    const swirl = Math.floor((Math.atan2(dz, dx) / Math.PI + 1) * 2.5 + r * 0.55) & 1;
    return swirl === 0 ? BIO.strawberry : 0xfff0f6;
  });
  vb.fillGrid(cx, 1, cz, cx + 2, 3, cz + 2, 0xe03131, MI);
  vb.setCell(cx, 3, cz, BIO.canopy, MI);

  // Pet Zoomie Parade Bell: candy-cane arch carrying a golden bell high above the path
  const bx = G(PARADE_BELL.x);
  const bz = G(PARADE_BELL.z);
  for (const px of [bx - 5, bx + 4]) {
    for (let gy = 0; gy < 12; gy++) vb.setCell(px, gy, bz, (gy & 1) === 0 ? 0xe03131 : 0xffffff, MI);
  }
  vb.fillGrid(bx - 5, 12, bz, bx + 5, 13, bz + 1, 0xe03131, MI);
  vb.fillGrid(bx - 1, 9, bz - 1, bx + 2, 12, bz + 2, PAL.gold, GD);
  vb.fillGrid(bx - 2, 8, bz - 2, bx + 3, 9, bz + 3, PAL.goldWarm, GD);
  vb.setCell(bx, 12, bz, PAL.goldPale, GD);
  inlayDisc(ctx, bx + 0.5, bz + 0.5, 0, 7.0, (_dx, _dz, r) => (r > 5.6 ? PAL.gold : r > 4.6 ? BIO.strawberry : null));
}

/** N biome: the royal amethyst-and-gold Crown Citadel curtain wall, towers and the Aurora Glide Spire. */
function sculptCrownCitadel(ctx: SculptCtx): void {
  const ms = new MacroSculpt(4, G(B_CROWN.cx), G(T_BRIDGEHEAD), G(B_CROWN.cz));
  // Crenellated curtain wall: a 14u ring left open to the South where the Rainbow Bridge lands
  for (let mx = -16; mx < 16; mx++) {
    for (let mz = -16; mz < 8; mz++) {
      const r = Math.hypot(mx + 0.5, mz + 0.5);
      if (r < 13.5 || r >= 14.5) continue;
      for (let my = 0; my < 3; my++) ms.set(mx, my, mz, my === 2 ? PAL.amethLight : (mx + mz + my) % 2 === 0 ? PAL.ameth : PAL.amethDark, MI);
      if (((mx + mz) & 1) === 0) ms.set(mx, 3, mz, PAL.gold, GDM);
    }
  }
  const tower = (tx: number, tz: number, h: number, roof: number): void => {
    for (let mx = tx - 2; mx <= tx + 2; mx++) {
      for (let mz = tz - 2; mz <= tz + 2; mz++) {
        const r = Math.hypot(mx - tx, mz - tz);
        if (r > 2.3) continue;
        for (let my = 0; my < h; my++) {
          const glow = r > 1.9 && my === h - 2 && (mx === tx || mz === tz);
          ms.set(mx, my, mz, glow ? PAL.warmGlow : my === h - 1 ? PAL.gold : (my & 1) === 0 ? PAL.ameth : PAL.amethLight, glow ? EM : my === h - 1 ? GDM : MI);
        }
        for (let c = 0; c < 3; c++) if (r <= 2.3 - c * 0.9) ms.set(mx, h + c, mz, roof, MI);
      }
    }
  };
  const towers: [number, number][] = [[-12, 7], [11, 7], [-14, -2], [13, -2], [-9, -11], [8, -11]];
  for (const [tx, tz] of towers) tower(tx, tz, 7, PAL.crystalDeep);
  // Aurora Glide Spire: a tall slender keep crowned with glowing aurora crystal
  const sx = Math.round((AURORA_SPIRE.x - B_CROWN.cx));
  const sz = Math.round((AURORA_SPIRE.z - B_CROWN.cz));
  tower(sx, sz, 14, PAL.gold);
  const aurora = [PAL.mint, PAL.iceCrystal, PAL.crystalPale, PAL.rose, PAL.goldPale];
  for (let my = 17; my < 22; my++) ms.set(sx, my, sz, aurora[my - 17], EM);
  ms.flush(ctx);
  ctx.blockers.push((x, z) => {
    const dx = x - B_CROWN.cx;
    const dz = z - B_CROWN.cz;
    const r = Math.hypot(dx, dz);
    if (r >= 13.0 && r < 15.0 && dz < 8.4) return true;
    if (Math.hypot(dx - sx - 0.5, dz - sz - 0.5) < 3.0) return true;
    return towers.some(([tx, tz]) => Math.hypot(dx - tx - 0.5, dz - tz - 0.5) < 3.0);
  });
  // Aurora updraft launch pad at the foot of the Spire
  padDecal(ctx, AURORA_GEYSER.x, T_BRIDGEHEAD, AURORA_GEYSER.z, 6.5, PAL.gold, PAL.crystalPale, PAL.mint);
}

/**
 * Bridge Gate at the Sanctuary rim: twin broken stone piers flanking the sealed bridge mouth and a
 * glowing Pedestal (stepped plinth, gold cap, hovering station gem) just beside it.
 */
function sculptBridgeGate(ctx: SculptCtx, b: ArchBridgeSpec, index: number): { x: number; z: number } {
  const { vb } = ctx;
  const len = Math.hypot(b.bx - b.ax, b.bz - b.az);
  const ux = (b.bx - b.ax) / len;
  const uz = (b.bz - b.az) / len;
  const px = -uz;
  const pz = ux;
  const yaw = headingYaw(ux, uz);
  const hue = GATE_HUES[index];
  for (const side of [-1, 1]) {
    const x = b.ax + ux * 0.4 + px * (b.width * 0.5 + 0.7) * side;
    const z = b.az + uz * 0.4 + pz * (b.width * 0.5 + 0.7) * side;
    macroBox(ctx, x, 1.0, z, 1.0, 2.5, 1.0, PAL.cream, MI, yaw);
    macroBox(ctx, x + ux * 0.9, 0.5, z + uz * 0.9, 0.8, 1.4, 0.8, PAL.creamDark, MI, yaw + 0.3 * side);
    macroBox(ctx, x, 2.55, z, 0.55, 0.6, 0.55, hue, EMH, yaw + Math.PI / 4);
    ctx.blockers.push((wx, wz) => Math.hypot(wx - x - ux * 0.4, wz - z - uz * 0.4) < 1.05);
  }
  // Pedestal: 3.4u to the side of the bridge mouth, 2u back from the rim
  const cx = G(b.ax - ux * 2.0 + px * 3.4);
  const cz = G(b.az - uz * 2.0 + pz * 3.4);
  inlayDisc(ctx, cx + 0.5, cz + 0.5, 0, 7.5, (_dx, _dz, r) => (r > 6.2 ? hue : r > 5.2 ? PAL.goldPale : null), EMH);
  octDisc(vb, cx + 0.5, cz + 0.5, 0, 3.6, PAL.creamDark, MS);
  octDisc(vb, cx + 0.5, cz + 0.5, 1, 2.6, PAL.cream, MS);
  vb.fillGrid(cx - 1, 2, cz - 1, cx + 2, 6, cz + 2, PAL.creamLight, MI);
  vb.fillGrid(cx - 2, 6, cz - 2, cx + 3, 7, cz + 3, PAL.gold, GD);
  vb.fillGrid(cx - 1, 8, cz - 1, cx + 2, 11, cz + 2, hue, EMH);
  vb.setCell(cx, 11, cz, PAL.goldPale, CR);
  vb.setCell(cx, 7, cz, PAL.crystalPale, CR);
  return { x: (cx + 0.5) * U, z: (cz + 0.5) * U };
}

/** Warm frosted-stone garden promenade connecting Central Sanctuary Plaza straight to Pip's Yard North Gate. */
function sculptSanctuaryPaths(ctx: SculptCtx): void {
  const { vb } = ctx;
  const gx0 = G(-2.0);
  const gx1 = G(2.0);
  const gz0 = G(2.5);
  const gz1 = G(9.25);
  for (let gz = gz0; gz < gz1; gz++) {
    for (let gx = gx0; gx < gx1; gx++) {
      const edge = gx === gx0 || gx === gx1 - 1;
      const col = edge ? PAL.creamLight : ((gx >> 1) + (gz >> 1)) % 2 === 0 ? PAL.cream : PAL.cobbleLight;
      vb.setCell(gx, -1, gz, col, MH);
    }
  }
}

const COCOA = { x: G(B_CANDY.cx - 5.25), z: G(B_CANDY.cz + 1.25) }; // grid centre of the Hot Cocoa Cart on the bakery forecourt
const MAILBOX = { x: G(B_CANDY.cx + 2.0), z: G(B_CANDY.cz + 3.0) }; // Star Mailbox on the bakery forecourt
const FOUNTAIN = { x: G(FOUNTAIN_POS.x), z: G(FOUNTAIN_POS.z), y: 2 };

/** Tag the foot and shoulder samples of fixed posts. Only existing solid
 * samples get the slide response, so adjacent stair and bridge lanes stay open. */
function markPost(ctx: SculptCtx, x: number, z: number): void {
  for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
    ctx.posts.add(walkCellIndex((x + dx) * U, (z + dz) * U));
  }
}

/** Slim frost-stone lantern: a slender post carrying a tall glowing crystal under an amethyst-and-snow cap. */
function crystalLantern(ctx: SculptCtx, x: number, y: number, z: number, height: number, glow: number): void {
  markPost(ctx, x, z);
  drawLantern(ctx.vb, x, y, z, height, glow);
}

function drawLantern(vb: VoxelBuilder, x: number, y: number, z: number, height: number, glow: number): void {
  vb.fillGrid(x - 1, y, z - 1, x + 2, y + 1, z + 2, PAL.cream, MS);
  vb.fillGrid(x, y + 1, z, x + 1, y + height, z + 1, PAL.creamLight, MI);
  vb.setCell(x, y + height, z, PAL.crystal, CRM);
  vb.fillGrid(x, y + height + 1, z, x + 1, y + height + 3, z + 1, glow, EMH);
  vb.setCell(x, y + height + 3, z, PAL.crystalPale, CRM);
  vb.setCell(x, y + height + 4, z, PAL.snow, MI);
}

function sculptToys(ctx: SculptCtx): void {
  const { vb } = ctx;
  // --- Hot Cocoa Cart (steam wisps are engine particles) ---
  const cx = COCOA.x;
  const cz = COCOA.z;
  vb.fillGrid(cx - 3, 0, cz - 2, cx - 1, 2, cz - 1, PAL.iron, MI); // wheels
  vb.fillGrid(cx + 1, 0, cz - 2, cx + 3, 2, cz - 1, PAL.iron, MI);
  vb.fillGrid(cx - 3, 0, cz + 1, cx - 1, 2, cz + 2, PAL.iron, MI);
  vb.fillGrid(cx + 1, 0, cz + 1, cx + 3, 2, cz + 2, PAL.iron, MI);
  vb.fillGrid(cx - 3, 1, cz - 1, cx + 3, 4, cz + 1, PAL.timberLight, MI);
  vb.fillGrid(cx - 3, 2, cz - 1, cx + 3, 3, cz + 1, PAL.berry, MI);
  vb.fillGrid(cx - 4, 4, cz - 2, cx + 4, 5, cz + 2, PAL.plank, MI);
  vb.fillGrid(cx + 4, 3, cz - 1, cx + 6, 4, cz, PAL.timberDark, MI); // push handle
  vb.fillGrid(cx - 1, 5, cz - 1, cx + 1, 7, cz + 1, PAL.iron, MH); // cocoa pot
  vb.fillGrid(cx - 1, 7, cz - 1, cx + 1, 8, cz + 1, PAL.gold, GD);
  vb.setCell(cx - 3, 5, cz + 1, 0xf9a8d4, MI); // two tiny pink mugs
  vb.setCell(cx + 2, 5, cz + 1, 0xf9a8d4, MI);
  for (const px of [cx - 4, cx + 3]) vb.fillGrid(px, 5, cz - 2, px + 1, 11, cz - 1, PAL.timberDark, MI);
  for (let gx = cx - 5; gx < cx + 5; gx++) {
    const stripe = Math.floor((gx - cx + 5) / 2) % 2 === 0 ? PAL.berry : PAL.awningCream;
    vb.fillGrid(gx, 11, cz - 3, gx + 1, 12, cz, stripe, MI);
    vb.fillGrid(gx, 10, cz, gx + 1, 11, cz + 3, stripe, MI);
  }
  vb.fillGrid(cx - 5, 12, cz - 3, cx + 5, 13, cz - 1, PAL.snow, MI);

  // --- Star Mailbox ---
  const mx = MAILBOX.x;
  const mz = MAILBOX.z;
  vb.fillGrid(mx, 0, mz, mx + 1, 4, mz + 1, PAL.timberDark, MI);
  vb.fillGrid(mx - 1, 4, mz - 1, mx + 2, 7, mz + 2, PAL.shingle, MI);
  vb.fillGrid(mx - 1, 7, mz - 1, mx + 2, 8, mz + 2, PAL.snow, MI);
  vb.setCell(mx, 5, mz + 2, PAL.gold, GD); // gold star: plus shape
  vb.setCell(mx - 1, 5, mz + 2, PAL.goldPale, GD);
  vb.setCell(mx + 1, 5, mz + 2, PAL.goldPale, GD);
  vb.setCell(mx, 6, mz + 2, PAL.goldPale, GD);
  vb.setCell(mx, 4, mz + 2, PAL.goldPale, GD);
  vb.fillGrid(mx + 2, 6, mz, mx + 3, 9, mz + 1, PAL.rose, MI); // raised flag
  vb.setCell(mx + 3, 8, mz, PAL.rose, MI);

  // --- Art Easel dais: a frosted-stone stage with amethyst-inlaid steps and two warm lanterns ---
  const ex = G(EASEL_POS.x);
  const ez = G(EASEL_POS.z);
  vb.fillGrid(ex - 11, 0, ez - 7, ex + 11, 1, ez + 5, PAL.creamLight, MS);
  for (let gx = ex - 11; gx < ex + 11; gx++) {
    vb.setCell(gx, 0, ez + 4, (gx & 1) === 0 ? PAL.crystalPale : PAL.cobbleLight, MH); // inlaid front step
    vb.setCell(gx, 0, ez - 7, PAL.cobbleLight, MH);
  }
  for (let gz = ez - 7; gz < ez + 5; gz++) {
    vb.setCell(ex - 11, 0, gz, PAL.cobbleLight, MH);
    vb.setCell(ex + 10, 0, gz, PAL.cobbleLight, MH);
  }
  crystalLantern(ctx, ex - 10, 0, ez + 2, 4, PAL.warmGlow);
  crystalLantern(ctx, ex + 9, 0, ez + 2, 4, PAL.warmGlow);

  // --- Wishing Fountain plinth: always present on Central Sanctuary west lawn ---
  octDisc(vb, FOUNTAIN.x, FOUNTAIN.z, 0, 7, PAL.creamDark, MS);
  octDisc(vb, FOUNTAIN.x, FOUNTAIN.z, 1, 6, (dx, dz) =>
    Math.max(Math.abs(dx), Math.abs(dz)) > 5 ? PAL.crystalPale : PAL.creamLight,
  MH);

  // Plaza planters framing the northern Central Sanctuary plaza
  const pcx = G(PLAZA.x);
  const pcz = G(PLAZA.z);
  planter(ctx, pcx - 28, 0, pcz - 18, 6, false, [PAL.rose, PAL.crystalPale, PAL.roseLight]);
  planter(ctx, pcx + 25, 0, pcz - 18, 6, false, [PAL.crystalPale, PAL.rose, PAL.goldPale]);
}

// ---------------------------------------------------------------------------
// TERRAIN-AWARE DRESSING: pines, crystals, icicles, spouts & plunging falls
// ---------------------------------------------------------------------------
interface ShardSpec {
  x: number;
  y: number;
  z: number;
  r: number;
  depth: number;
  topper: 'pine' | 'crystal' | 'bare';
}

/** Static rock fragments drifting in the cloud-sea around the multi-island archipelago. */
const SHARDS: ShardSpec[] = [
  // One drifting shard low in each 60° chasm between the radial bridges
  { x: -46, y: -12, z: 14,  r: 3.6, depth: 9.0, topper: 'pine' },
  { x: 46,  y: -14, z: -14, r: 3.4, depth: 8.5, topper: 'pine' },
  { x: 27,  y: -16, z: 52,  r: 3.0, depth: 7.5, topper: 'crystal' },
  { x: -27, y: -10, z: -52, r: 2.8, depth: 7.0, topper: 'crystal' },
  { x: 30,  y: -15, z: -54, r: 3.0, depth: 7.5, topper: 'pine' },
  { x: -30, y: -14, z: 54,  r: 2.8, depth: 7.0, topper: 'crystal' },
];

function floatingShard(ctx: SculptCtx, sh: ShardSpec, seed: number): void {
  const { vb, ultra } = ctx;
  const gx0 = G(sh.x);
  const gy0 = G(sh.y);
  const gz0 = G(sh.z);
  const R = Math.round(sh.r / U);
  const D = Math.round(sh.depth / U);
  const rock: VoxelAddOptions = ultra ? MS : MI;
  let lowest = gy0;
  for (let dx = -R - 3; dx <= R + 3; dx++) {
    for (let dz = -R - 3; dz <= R + 3; dz++) {
      const ang = Math.atan2(dz, dx);
      const lobes = 1 + 0.17 * Math.sin(ang * 3 + seed) + 0.1 * Math.sin(ang * 5 + seed * 2.3);
      const gx = gx0 + dx;
      const gz = gz0 + dz;
      const chunk = (hash3(gx >> 1, seed, gz >> 1) - 0.5) * 0.16;
      const f = 1 - Math.hypot(dx, dz) / (R * lobes) + chunk;
      if (f <= 0) continue;
      // Gently domed snow cap over a chunky, stepped under-keel
      const top = gy0 + (f > 0.6 ? 2 : f > 0.28 ? 1 : 0);
      const fang = (hash3(gx >> 2, seed + 5, gz >> 2) - 0.35) * 0.55;
      const bottom = gy0 - 2 - Math.round(D * Math.pow(Math.min(1, f * 1.2), 0.8) * (0.72 + fang));
      if (bottom < lowest && Math.abs(dx) < 2 && Math.abs(dz) < 2) lowest = bottom;
      for (let gy = bottom; gy < top; gy++) {
        if (gy >= top - 2) vb.setCell(gx, gy, gz, PAL.snow, MI);
        else vb.setCell(gx, gy, gz, strataColor(gx, gy, gz, ultra), rock);
      }
      // Icicle fringe dripping from the snow-cap rim
      if (ultra && sh.r >= 1.4 && f < 0.1 && vnoise2(gx * 0.31 + seed, gz * 0.31) > 0.5) {
        const len = 2 + Math.floor(hash3(gx, seed + 9, gz) * 5);
        for (let q = 1; q <= len; q++) {
          if (!vb.hasCell(gx, bottom - q, gz)) vb.setCell(gx, bottom - q, gz, q > len - 2 ? PAL.glass : PAL.ice, GL);
        }
      }
    }
  }
  if (sh.topper === 'pine') pine(ctx, gx0, gy0 + 2, gz0, sh.r > 2.5 ? 2 : 1);
  else if (sh.topper === 'crystal') {
    crystalCluster(ctx, gx0, gy0 + 2, gz0, sh.r > 2.5 ? 2 : 1, 1, [PAL.crystal, PAL.crystalPale, PAL.rose], seed);
  }
  crystalCluster(ctx, gx0, lowest - 1, gz0, 1, -1, [PAL.rose, PAL.roseLight, PAL.crystalPale], seed + 3);
}

/** Flat, open biome ground (snow, grass, moss...) with matching neighbours: safe footing for a tree or boulder. */
function isCalmSnow(x: number, z: number, radius: number): boolean {
  const c = surfaceAt(x, z);
  if (!isGroundKind(c.kind)) return false;
  if (outlineField(x, z) < 1.8) return false;
  for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as [number, number][]) {
    const n = surfaceAt(x + dx * radius, z + dz * radius);
    if (Math.abs(n.h - c.h) > 0.25 || n.kind !== c.kind) return false;
  }
  return rinkField(x, z) < -1.6;
}

/** Snow-pine density per biome (0 = no pines: clouds, banana terraces, the bakery and the Citadel stay open). */
const PINE_DENSITY: Record<BiomeKey, number> = {
  sanctuary: 0.5,
  spark: 0.2,
  cloud: 0,
  banana: 0,
  forest: 0.8,
  candy: 0,
  crown: 0,
};

function treeAllowed(x: number, z: number): boolean {
  // Keep Pip's Yard, Plaza, Spawn, Grand North Stairs, Bridge Gates, toys & every landmark clear of trees
  if (Math.max(Math.abs(x - TERRACE_CENTER.x), Math.abs(z - TERRACE_CENTER.z)) < PIPS_YARD_DECK + 3.2) return false;
  if (Math.hypot(x - PLAZA.x, z - PLAZA.z) < PLAZA.r + 3.0) return false;
  if (Math.hypot(x - SPAWN.x, z - SPAWN.z) < 4.5) return false;
  if (inRect(x, z, -8.0, 8.0, -34.0, -14.0)) return false; // Grand North Stairs + North Bridgehead + Aurora Arch
  if (Math.hypot(x - FOUNTAIN_POS.x, z - FOUNTAIN_POS.z) < 3.4) return false;
  if (Math.hypot(x + 11.0, z + 7.0) < 3.6) return false; // Snowman Trio glade
  if (Math.hypot(x - MONUMENT_SITE.x, z - MONUMENT_SITE.z) < MONUMENT_LAWN_RADIUS) return false; // v6 Monument + Trophy Walk lawn
  if (Math.hypot(x - FORGE.x, z - FORGE.z) < STADIUM_R + 3.2) return false;
  if (Math.hypot(x - DOME.x, z - DOME.z) < 5.5) return false;
  if (Math.hypot(x - SPIRIT_TREE.x, z - SPIRIT_TREE.z) < 12.5) return false;
  if (nearRoom(x, z, 3.0)) return false; // v5.2 walk-in interiors + their doorstep aprons
  if (Math.hypot(x - SPARK_GEYSER.x, z - SPARK_GEYSER.z) < 3.2) return false;
  for (const pad of SPARK_PADS) if (Math.hypot(x - pad.x, z - pad.z) < 3.0) return false;
  for (const [fx, fz] of FIREFLY_SWARMS) if (Math.hypot(x - fx, z - fz) < 2.6) return false;
  for (const ledge of GLIDE_LEDGES) {
    if (Math.hypot(x - ledge.x, z - ledge.z) < 4.2) return false;
    // Open landing lawn inside the Sanctuary gate of each glide bridge (the touchdown of a ledge glide)
    const br = ARCH_BRIDGES.find((b) => b.id === ledge.bridgeId);
    if (br && segDist(x, z, br.ax, br.az, br.ax + ledge.dx * 13.0, br.az + ledge.dz * 13.0) < 3.4) return false;
  }
  for (const b of ARCH_BRIDGES) {
    if (Math.hypot(x - b.ax, z - b.az) < 7.5 || Math.hypot(x - b.bx, z - b.bz) < 4.5) return false;
  }
  for (const l of RING_LINKS) {
    if (Math.hypot(x - l.ax, z - l.az) < 4.5 || Math.hypot(x - l.bx, z - l.bz) < 4.5) return false;
  }
  for (const hs of ARCHIPELAGO_ANCHORS.harvestSites) {
    if (Math.hypot(x - hs.x, z - hs.z) < 2.6) return false;
  }
  // The pets' patrol loop and its lawn spurs stay clear
  for (const [a, b] of PATROL_EDGES) {
    if (segDist(x, z, PATROL_NODES[a][0], PATROL_NODES[a][1], PATROL_NODES[b][0], PATROL_NODES[b][1]) < 2.4) return false;
  }
  for (const p of PATHS) if (polyDist(x, z, p) < 2.2) return false;
  return true;
}

function dressTerrain(ctx: SculptCtx, t: Terrain): WaterfallSpec[] {
  const { vb, ultra } = ctx;

  // --- Snow-laden pine groves: Sanctuary meadow, the dense Firefly Spirit Forest, a few on Spark-Peak ---
  const cell = 3.8;
  const planted: [number, number][] = [];
  for (const body of ISLAND_BODIES) {
    const density = PINE_DENSITY[body.biome];
    if (density <= 0) continue;
    const minIx = Math.floor((body.cx - body.rx) / cell);
    const maxIx = Math.ceil((body.cx + body.rx) / cell);
    const minIz = Math.floor((body.cz - body.rz) / cell);
    const maxIz = Math.ceil((body.cz + body.rz) / cell);
    for (let ix = minIx; ix <= maxIx; ix++) {
      for (let iz = minIz; iz <= maxIz; iz++) {
        const jx = hash3(ix, 11, iz);
        const jz = hash3(ix, 13, iz);
        const x = ix * cell + (jx - 0.5) * 2.2;
        const z = iz * cell + (jz - 0.5) * 2.2;
        if (!treeAllowed(x, z) || !isCalmSnow(x, z, 0.9)) continue;
        const pick = hash3(ix, 17, iz);
        if (pick > density) {
          // v5.2: a few choppable snow-bushes fill the gaps between the pines
          if (hash3(ix, 23, iz) > 0.2 || planted.some(([px, pz]) => Math.hypot(px - x, pz - z) < 2.4)) continue;
          const bushTop = terrainTopAt(t, x, z);
          if (bushTop < -100) continue;
          const bx = G(x) | 1;
          const bz = G(z) | 1;
          chopProp(ctx, 'bush', (bx + 0.5) * U, bushTop, (bz + 0.5) * U, 0.6, 1.0, [PAL.pineDeep, PAL.pine, PAL.snow, PAL.rose], (sub) =>
            snowBush(sub, bx, G(bushTop), bz));
          planted.push([x, z]);
          continue;
        }
        if (!ultra && pick > density * 0.48) continue;
        if (planted.some(([px, pz]) => Math.hypot(px - x, pz - z) < 2.6)) continue;
        const size = 1 + Math.floor(hash3(ix, 19, iz) * (body.id === 'sanctuary' ? 2.2 : 2.8));
        const top = terrainTopAt(t, x, z);
        if (top < -100) continue;
        const px = G(x);
        const pz = G(z);
        const half = (size >= 3 ? 2 : 1) / 2;
        chopProp(ctx, 'tree', (px + half) * U, top, (pz + half) * U, 0.55, 3.4, [PAL.timberDark, PAL.timber, PAL.pine, PAL.pineDeep, PAL.snow], (sub) =>
          pine(sub, px, G(top), pz, size));
        planted.push([x, z]);
      }
    }
  }

  // --- Upward crystal outcrops at deliberate focal spots across the archipelago ---
  const outcrops: [number, number, number, number[]][] = [
    [QUARRY.x - 11.5, QUARRY.z - 5.5, 2, [BIO.jellyPink, 0xffb3d4, BIO.jellyPurple]],
    [QUARRY.x + 11.5, QUARRY.z + 2.0, 2, [BIO.jellyGreen, 0xc4f7d0, PAL.mint]],
    [QUARRY.x + 2.0, QUARRY.z - 11.5, 2, [BIO.jellyPurple, 0xdcc8ff, BIO.jellyPink]],
    [FORGE.x + 11.0, FORGE.z - 6.0, 2, [PAL.mint, PAL.iceCrystal, PAL.goldPale]],
    [TOWER.x - 8.0, TOWER.z + 6.0, 1, [PAL.iceCrystal, PAL.crystalPale, PAL.ice]],
    [DOME.x + 7.0, DOME.z + 6.0, 1, [PAL.rose, PAL.roseLight, PAL.crystalPale]],
    [B_CANDY.cx + 19.0, B_CANDY.cz + 6.0, 1, [BIO.strawberry, 0xffffff, BIO.mintDeep]],
    [B_CROWN.cx - 19.5, B_CROWN.cz + 9.0, 2, [PAL.crystal, PAL.crystalPale, PAL.goldPale]],
    [B_CROWN.cx + 19.5, B_CROWN.cz + 9.0, 2, [PAL.crystal, PAL.crystalPale, PAL.goldPale]],
    [-18.5, -15.5, 1, [PAL.crystal, PAL.crystalPale, PAL.rose]],
    [18.5, -15.5, 1, [PAL.iceCrystal, PAL.crystalPale, PAL.rose]],
  ];
  outcrops.forEach(([x, z, size, cols], i) => {
    const top = terrainTopAt(t, x, z);
    if (top > -100) crystalCluster(ctx, G(x), G(top), G(z), size, 1, cols, 700 + i);
  });

  // --- Glowing geode clusters hanging from the deep keels of all 7 islands ---
  const hangers: [number, number, number][] = [
    [0, 0, 3],
    [-10, 14, 2],
    [10, -12, 2],
    ...ISLAND_BODIES.filter((b) => b.angle !== null).flatMap((b): [number, number, number][] => [
      [b.cx, b.cz, 3],
      [b.cx - 9, b.cz + 7, 1],
      [b.cx + 8, b.cz - 9, 1],
    ]),
  ];
  hangers.forEach(([x, z, size], i) => {
    const bottom = terrainBottomAt(t, x, z);
    const cols = i % 3 === 0 ? [PAL.crystal, PAL.crystalPale, PAL.rose] : i % 3 === 1 ? [PAL.rose, PAL.roseLight, PAL.crystalPale] : [PAL.crystalDeep, PAL.crystal, PAL.iceCrystal];
    crystalCluster(ctx, G(x), G(bottom) - 1, G(z), size, -1, cols, 900 + i);
  });

  // --- Drifting keel shards rising out of the cloud sea around the archipelago ---
  SHARDS.forEach((sh, i) => {
    floatingShard(ctx, sh, 1500 + i * 7);
  });

  // --- Snow-capped boulder clusters resting on wild snow drifts (Ultra LOD) ---
  if (ultra) {
    for (const body of ISLAND_BODIES) {
      if (PINE_DENSITY[body.biome] <= 0) continue;
      for (let b = 0; b < 5; b++) {
        const ang = (b / 5) * Math.PI * 2 + body.cx * 0.13;
        const rad = Math.min(body.rx, body.rz) * (0.62 + 0.16 * hash3(b, 61, Math.round(body.cx)));
        const bx = body.cx + Math.cos(ang) * rad;
        const bz = body.cz + Math.sin(ang) * rad;
        if (!treeAllowed(bx, bz) || !isCalmSnow(bx, bz, 0.8)) continue;
        if (planted.some(([px, pz]) => Math.hypot(px - bx, pz - bz) < 1.8)) continue;
        const top = terrainTopAt(t, bx, bz);
        if (top < -100) continue;
        const base = body.y >= 4 ? PAL.cream : PAL.slateLight;
        const dark = body.y >= 4 ? PAL.creamDark : PAL.slate;
        chopProp(ctx, 'rock', bx + 0.4, top, bz + 0.3, 1.15, 0.95, [base, dark, PAL.snow], (sub) => {
          boulder(sub, G(bx), G(top), G(bz), 3, base, dark);
          boulder(sub, G(bx) + 3, G(top), G(bz) + 2, 2, base, dark);
        });
      }
    }
  }

  // --- Subtle icicle drapes beneath Ultra rim snow lips ---
  if (ultra) {
    const s = t.s;
    for (const [ci, k, cj] of Array.from(t.lip).map((key) => {
      const zOff = key % 4096;
      const rem = (key - zOff) / 4096;
      const yOff = rem % 4096;
      const xOff = (rem - yOff) / 4096;
      return [xOff - 2048, yOff - 2048, zOff - 2048] as [number, number, number];
    })) {
      if (((ci * 7 + cj * 13) & 3) !== 0) continue;
      const gx = ci * s + 1;
      const gz = cj * s + 1;
      const len = 2 + Math.floor(hash2(ci, cj) * 4);
      for (let q = 1; q <= len; q++) {
        vb.setCell(gx, k * s - q, gz, q > len - 2 ? PAL.glass : PAL.ice, GL);
      }
    }
  }

  // --- Overhanging stone spouts + two bold plunging rim waterfalls (SE Glade & SW Cabin) ---
  const falls: WaterfallSpec[] = [];
  const makeFall = (id: string, sx: number, sz: number, dx: number, dz: number): void => {
    let px = sx;
    let pz = sz;
    for (let i = 0; i < 200; i++) {
      const idx = terrainIndex(t, Math.floor(px / t.cu), Math.floor(pz / t.cu));
      if (idx < 0 || !t.exists[idx]) break;
      px += dx * 0.15;
      pz += dz * 0.15;
    }
    const gx = G(px);
    const gz = G(pz);
    const along = Math.abs(dz) > Math.abs(dx) ? 'z' : 'x';
    const sign = along === 'z' ? Math.sign(dz) : Math.sign(dx);
    const wy = G(WATER_T0) - 1;
    const reach = 5;
    const fill = (a0: number, a1: number, c0: number, c1: number, y0: number, y1: number, col: number, o: VoxelAddOptions): void => {
      for (let a = a0; a < a1; a++) {
        for (let c = c0; c < c1; c++) {
          const cellX = along === 'z' ? gx + c : gx + sign * a;
          const cellZ = along === 'z' ? gz + sign * a : gz + c;
          for (let y = y0; y < y1; y++) vb.setCell(cellX, y, cellZ, col, o);
        }
      }
    };
    fill(-4, reach, -4, 4, wy - 2, wy, PAL.cream, MS);
    fill(-4, reach, -4, -3, wy, wy + 3, PAL.creamLight, MS);
    fill(-4, reach, 3, 4, wy, wy + 3, PAL.creamLight, MS);
    fill(-2, reach, -4, -3, wy + 3, wy + 4, PAL.snow, MI);
    fill(-2, reach, 3, 4, wy + 3, wy + 4, PAL.snow, MI);
    fill(-3, 3, -3, 3, wy - 4, wy - 2, PAL.creamDark, MS);
    fill(0, reach, -3, 3, wy, wy + 1, PAL.water, WT);
    const bottom = G(-18);
    for (let c = -3; c < 3; c++) {
      const lane = hash3(c, 5, gx + gz) > 0.45 ? PAL.foam : PAL.water;
      for (let y = wy; y > bottom; y--) {
        if (y < bottom + 14 && (c + y) % 2 === 0) continue;
        if (y < bottom + 26 && (c + Math.floor(y / 3)) % 3 === 0) continue;
        const cellX = along === 'z' ? gx + c : gx + sign * reach;
        const cellZ = along === 'z' ? gz + sign * reach : gz + c;
        vb.setCell(cellX, y, cellZ, lane, WT);
        const cellX2 = along === 'z' ? gx + c : gx + sign * (reach + 1);
        const cellZ2 = along === 'z' ? gz + sign * (reach + 1) : gz + c;
        if (y < wy - 1) vb.setCell(cellX2, y, cellZ2, lane === PAL.foam ? PAL.water : PAL.foam, WT);
      }
    }
    const lipX = (along === 'z' ? gx : gx + sign * (reach + 0.5)) * U;
    const lipZ = (along === 'z' ? gz + sign * (reach + 0.5) : gz) * U;
    falls.push({
      id,
      topPos: new THREE.Vector3(lipX, WATER_T0, lipZ),
      bottomPos: new THREE.Vector3(lipX + dx * 0.4, -18.5, lipZ + dz * 0.4),
      width: 1.5,
      color: PAL.foam,
    });
  };
  makeFall('wf-se', WATERFALLS[0].x, WATERFALLS[0].z, WATERFALLS[0].dx, WATERFALLS[0].dz);
  makeFall('wf-sw', WATERFALLS[1].x, WATERFALLS[1].z, WATERFALLS[1].dx, WATERFALLS[1].dz);

  // --- Themed ground scatter on the biome covers. Every piece is a single column on EVEN fine cells,
  //     which the 0.5u walk map never samples, so Violet wades straight through tall grass & cloud wisps ---
  const scatterLimit = ultra ? 0.5 : 0.84;
  for (let cj = t.minJ; cj < t.minJ + t.d; cj++) {
    for (let ci = t.minI; ci < t.minI + t.w; ci++) {
      const idx = terrainIndex(t, ci, cj);
      if (idx < 0 || !t.exists[idx]) continue;
      // v5.2: nothing sprouts through a walk-in interior's walls or doorstep
      if (nearRoom((ci + 0.5) * t.s * U, (cj + 0.5) * t.s * U, 1.4)) continue;
      const kind = t.kind[idx];
      // Ultra hero jewels: crisp bevelled 0.25u gem sprouts that give each biome its own treasure
      // (Evolution-Stone shards, star crystals, jelly geode nubs, lantern buds, wrapped sweets, royal gems)
      if (ultra && kind >= K_GRASS && kind <= K_ROYAL && hash2(ci * 7 + 3, cj * 11 + 5) > 0.74) {
        const jx = ci * t.s + 2 * Math.floor(hash2(ci + 201, cj + 5) * 4);
        const jz = cj * t.s + 2 * Math.floor(hash2(ci + 17, cj + 143) * 4);
        const jy = t.top[idx] * t.s;
        if (!vb.hasCell(jx, jy, jz) && !vb.hasCell(jx + 1, jy, jz + 1) && !vb.hasCell(jx - 1, jy, jz - 1)) {
          const p = hash2(ci + 71, cj + 37);
          const n = Math.floor(p * 4) % 4;
          if (kind === K_GRASS) {
            const stone = [0x7ee787, 0xffd43b, 0x74c0fc, 0xff8787][n];
            vb.setCell(jx, jy, jz, PAL.creamDark, MI);
            vb.setCell(jx, jy + 1, jz, stone, CR);
            if (p > 0.5) vb.setCell(jx, jy + 2, jz, 0xffffff, CR);
          } else if (kind === K_CLOUD) {
            vb.setCell(jx, jy + 1, jz, [BIO.cloudPink, 0xb197fc, 0xfff3bf, 0x99e9f2][n], CR);
            vb.setCell(jx, jy + 2, jz, 0xffffff, CR);
          } else if (kind === K_BANANA) {
            vb.setCell(jx, jy, jz, n % 2 === 0 ? BIO.jellyPink : BIO.jellyGreen, CR);
            if (p > 0.45) vb.setCell(jx, jy + 1, jz, 0xfff3bf, EMH);
          } else if (kind === K_MOSS) {
            vb.setCell(jx, jy, jz, BIO.grassDeep, MI);
            vb.setCell(jx, jy + 1, jz, n % 2 === 0 ? PAL.warmGlow : PAL.mint, EMH);
          } else if (kind === K_CANDY) {
            vb.setCell(jx, jy, jz, 0xffffff, MI);
            vb.setCell(jx, jy + 1, jz, [BIO.strawberry, BIO.mintDeep, 0xffe066, 0xb197fc][n], CR);
            if (p > 0.6) vb.setCell(jx, jy + 2, jz, PAL.gold, GD);
          } else {
            vb.setCell(jx, jy, jz, PAL.gold, GD);
            vb.setCell(jx, jy + 1, jz, n % 2 === 0 ? PAL.ameth : PAL.amethLight, CR);
          }
        }
      }
      if (kind < K_GRASS || kind > K_CANDY || kind === K_BANANA) continue;
      const h = hash2(ci * 3 + 7, cj * 5 + 11);
      if (h < scatterLimit) continue;
      const gx = ci * t.s + 2 * Math.floor(hash2(ci + 91, cj) * 4);
      const gz = cj * t.s + 2 * Math.floor(hash2(ci, cj + 57) * 4);
      const gy = t.top[idx] * t.s;
      if (vb.hasCell(gx, gy, gz) || vb.hasCell(gx + 1, gy, gz + 1) || vb.hasCell(gx - 1, gy, gz - 1)) continue;
      const pick = hash2(ci + 13, cj + 29);
      if (kind === K_GRASS) {
        const tall = 2 + Math.floor(pick * 2.2);
        for (let q = 0; q < tall; q++) vb.setCell(gx, gy + q, gz, q === tall - 1 ? BIO.grassLight : BIO.grassDeep, MI);
        if (pick > 0.86) vb.setCell(gx, gy + tall, gz, pick > 0.93 ? 0xffe066 : 0xff8fb1, MI); // meadow flower
      } else if (kind === K_CLOUD) {
        const x = (gx + 0.5) * U;
        const z = (gz + 0.5) * U;
        macroBox(ctx, x, gy * U + 0.3, z, 1.2 + pick, 0.6, 0.9 + pick * 0.6, pick > 0.6 ? BIO.cloudPink : 0xffffff, MI);
      } else if (kind === K_MOSS) {
        vb.setCell(gx, gy, gz, BIO.vanilla, MI); // glow-cap mushroom
        vb.setCell(gx, gy + 1, gz, pick > 0.5 ? PAL.mint : PAL.roseLight, EM);
      } else {
        vb.setCell(gx, gy, gz, pick > 0.66 ? BIO.jellyPink : pick > 0.33 ? BIO.jellyGreen : 0xffe066, CRM); // gumdrop
      }
    }
  }
  return falls;
}

// ---------------------------------------------------------------------------
// ORBITAL SATELLITE ISLETS (each one merged mesh, bobbing on its own sine wave)
// ---------------------------------------------------------------------------
function isletBase(ctx: SculptCtx, r: number, depth: number, seed: number): void {
  const { vb, ultra } = ctx;
  for (let y = -1; y >= -depth; y--) {
    const f = (-y - 1) / depth;
    const rad = r * (1 - Math.pow(f, 1.2)) + 0.7;
    roundDisc(vb, 0, 0, y, 0, rad + 1, (dx, dz, rr) => {
      const gx = Math.floor(dx);
      const gz = Math.floor(dz);
      const wob = (hash3(gx >> 1, seed + (y >> 1), gz >> 1) - 0.5) * (y === -1 ? 0.8 : 1.9);
      if (rr > rad + wob) return null;
      if (y === -1) return PAL.snow;
      if (y === -2 && rr > rad - 1.6) return PAL.snow;
      const h = ultra ? hash3((gx + (y & 1)) >> 1, y + seed, (gz + (y & 1)) >> 1) : 0;
      if (f < 0.26) return tone3(PAL.cream, PAL.creamLight, PAL.creamDark, h);
      if (f < 0.56) return tone3(PAL.slate, PAL.slateLight, PAL.slateDark, h);
      if (f < 0.84) return tone3(PAL.ameth, PAL.amethLight, PAL.amethDark, h);
      return tone3(PAL.indigo, PAL.indigoLight, PAL.indigoDark, h);
    });
  }
  crystalCluster(ctx, 0, -depth - 1, 0, 1, -1, [PAL.crystal, PAL.crystalPale, PAL.rose], seed);
}

function sculptIsletLanternShrine(ctx: SculptCtx): void {
  const { vb } = ctx;
  isletBase(ctx, 9, 14, 11);
  pine(ctx, -6, 0, -4, 2);
  pine(ctx, 4, 0, -6, 1);
  // Timber gate with the hanging warm rose-gold lantern
  vb.fillGrid(-4, 0, 2, -3, 10, 3, PAL.timberDark, MI);
  vb.fillGrid(3, 0, 2, 4, 10, 3, PAL.timberDark, MI);
  vb.fillGrid(-5, 7, 2, 5, 8, 3, PAL.timber, MI);
  vb.fillGrid(-6, 10, 1, 6, 11, 4, PAL.berry, MI);
  vb.fillGrid(-6, 11, 1, 6, 12, 4, PAL.snow, MI);
  vb.fillGrid(-1, 6, 2, 1, 7, 3, PAL.gold, GDM);
  vb.fillGrid(-1, 4, 1, 1, 6, 4, PAL.roseGold, EM);
  vb.fillGrid(-1, 3, 2, 1, 4, 3, PAL.gold, GDM);
  // Little stone lantern beside the path
  vb.fillGrid(5, 0, 4, 7, 1, 6, PAL.creamDark, MI);
  vb.fillGrid(5, 1, 4, 7, 3, 6, PAL.warmGlow, EM);
  vb.fillGrid(4, 3, 3, 8, 4, 7, PAL.slate, MI);
  vb.fillGrid(5, 4, 4, 7, 5, 6, PAL.snow, MI);
  // Stepping pads
  vb.fillGrid(-1, 0, 5, 1, 1, 7, PAL.cobble, MI);
}

function sculptIsletTwinSpire(ctx: SculptCtx): void {
  const { vb } = ctx;
  isletBase(ctx, 8, 13, 23);
  const spire = (x: number, z: number, w: number, heights: number[], col: number, pale: number): void => {
    let y = 0;
    let ww = w;
    let o = 0;
    for (const h of heights) {
      vb.fillGrid(x + o, y, z + o, x + o + ww, y + h, z + o + ww, y === 0 ? col : pale, CR);
      y += h;
      if (ww > 1) {
        ww -= 1;
        o += ww % 2 === 0 ? 0 : 1;
      }
    }
    // Glowing violet core visible through a slot on every face
    const slot = Math.max(3, heights[0] - 2);
    for (let gy = 1; gy < slot; gy++) {
      const m = x + Math.floor(w / 2) - (w % 2 === 0 ? 1 : 0);
      const mz = z + Math.floor(w / 2) - (w % 2 === 0 ? 1 : 0);
      const span = w % 2 === 0 ? 2 : 1;
      for (let k = 0; k < span; k++) {
        vb.setCell(m + k, gy, z, 0xb47bff, EM);
        vb.setCell(m + k, gy, z + w - 1, 0xb47bff, EM);
        vb.setCell(x, gy, mz + k, 0xb47bff, EM);
        vb.setCell(x + w - 1, gy, mz + k, 0xb47bff, EM);
      }
    }
  };
  spire(-3, -2, 4, [10, 6, 4, 2], PAL.rose, PAL.roseLight);
  spire(3, 1, 3, [8, 5, 2], PAL.roseLight, 0xfde4f1);
  crystalCluster(ctx, -5, 0, 3, 1, 1, [PAL.crystalPale, PAL.rose, PAL.crystal], 61);
  boulder(ctx, 5, 0, -4, 1, PAL.slate, PAL.slateDark);
}

function sculptIsletTelescope(ctx: SculptCtx): void {
  const { vb } = ctx;
  isletBase(ctx, 8, 12, 37);
  roundDisc(vb, 0, 0, 0, 0, 6.6, (dx, dz) => ((Math.floor(dx) + Math.floor(dz)) & 1 ? PAL.cream : PAL.creamLight));
  roundDisc(vb, 0, 0, 1, 5.5, 6.6, (dx, dz) => (Math.abs(dx) < 1.5 && dz > 0 ? null : PAL.creamDark));
  for (const [mx, mz] of [[-6, -1], [5, -1], [-1, -6]] as [number, number][]) {
    vb.fillGrid(mx, 2, mz, mx + 2, 3, mz + 2, PAL.snow, MI);
  }
  // Pedestal + stepped brass telescope aimed at the stars
  vb.fillGrid(-2, 1, -1, 0, 4, 1, PAL.timberDark, MI);
  for (let i = 0; i < 5; i++) {
    const col = i === 0 ? PAL.iron : i === 4 ? PAL.goldPale : PAL.gold;
    vb.fillGrid(-4 + i * 2, 3 + i, -1, -1 + i * 2, 5 + i, 1, col, i === 0 ? MI : GD);
  }
  vb.fillGrid(6, 8, -1, 7, 10, 1, PAL.iceCrystal, CR); // lens
  // Star weathervane
  vb.fillGrid(-4, 1, -4, -3, 8, -3, PAL.timberDark, MI);
  vb.setCell(-4, 9, -4, PAL.gold, GD);
  vb.setCell(-5, 9, -4, PAL.goldPale, GD);
  vb.setCell(-3, 9, -4, PAL.goldPale, GD);
  vb.setCell(-4, 10, -4, PAL.goldPale, GD);
  vb.setCell(-4, 8, -4, PAL.goldPale, GD);
  // Star-gazing stool
  vb.fillGrid(-4, 1, 2, -2, 2, 4, PAL.timberLight, MI);
}

function sculptIsletSteppingArch(ctx: SculptCtx): void {
  const { vb } = ctx;
  isletBase(ctx, 7, 11, 53);
  // Frozen crystalline arch
  for (let gx = -7; gx < 7; gx++) {
    for (let gy = 0; gy < 8; gy++) {
      const r = Math.hypot(gx + 0.5, gy + 0.5);
      if (r < 4.4 || r >= 6.9) continue;
      const inner = r < 5.2;
      for (let gz = -1; gz < 1; gz++) {
        vb.setCell(gx, gy, gz, inner ? PAL.iceCrystal : gy > 4 ? PAL.ice : PAL.iceDeep, inner ? CR : MI);
      }
      if (Math.hypot(gx + 0.5, gy + 1.5) >= 6.9 && gy > 3) {
        vb.setCell(gx, gy + 1, -1, PAL.snow, MI);
        vb.setCell(gx, gy + 1, 0, PAL.snow, MI);
      }
    }
  }
  for (const ix of [-2, 1]) vb.fillGrid(ix, 2, 0, ix + 1, 4, 1, PAL.ice, MI); // short icicles under the keystone
  // Frozen stepping stones trailing back toward the main island
  const stone = (x: number, y: number, z: number): void => {
    vb.fillGrid(x, y, z, x + 3, y + 1, z + 3, PAL.cream, MI);
    vb.fillGrid(x, y + 1, z, x + 2, y + 2, z + 2, PAL.snow, MI);
    vb.setCell(x + 1, y - 1, z + 1, PAL.slate, MI);
    vb.setCell(x + 1, y - 2, z + 1, PAL.ameth, MI);
  };
  stone(-12, -1, -1);
  stone(-17, 0, 0);
}

// ---------------------------------------------------------------------------
// UNLOCKABLE SANCTUARY DECOR (ids unchanged from Wave 1)
// ---------------------------------------------------------------------------
const SNOWMEN: { x: number; z: number; kind: 0 | 1 | 2 }[] = [
  { x: -49, z: -32, kind: 0 },
  { x: -42, z: -31, kind: 1 },
  { x: -46, z: -24, kind: 2 },
];

function sculptLanternGarlands(vb: VoxelBuilder, posts: number[]): void {
  const bulbs = [PAL.rose, PAL.roseGold, PAL.roseLight];
  const garland = (x0: number, z0: number, x1: number, z1: number, topY: number, sag: number): void => {
    const n = Math.max(Math.abs(x1 - x0), Math.abs(z1 - z0));
    for (let i = 1; i < n; i++) {
      const f = i / n;
      const gx = Math.round(x0 + (x1 - x0) * f);
      const gz = Math.round(z0 + (z1 - z0) * f);
      const y = topY - Math.round(sag * (1 - (2 * f - 1) ** 2));
      vb.setCell(gx, y, gz, PAL.timberDark, MI);
      if (i % 3 === 2) vb.setCell(gx, y - 1, gz, bulbs[Math.floor(i / 3) % 3], EM);
    }
  };
  const post = (gx: number, gz: number, base: number, h: number): void => {
    posts.push(walkCellIndex(gx * U, gz * U));
    vb.fillGrid(gx, base, gz, gx + 1, base + h, gz + 1, PAL.timberDark, MI);
    vb.setCell(gx, base + h, gz, PAL.gold, GDM);
    vb.fillGrid(gx, base + h - 2, gz, gx + 1, base + h, gz + 1, PAL.roseGold, EM);
  };
  // Central Plaza festival ring (tall airy lanterns framing Sanctuary Plaza well above Violet & chase camera)
  const pcx = G(PLAZA.x);
  const pcz = G(PLAZA.z);
  const c: [number, number][] = [[pcx - 21, pcz - 21], [pcx + 20, pcz - 21], [pcx + 20, pcz + 20], [pcx - 21, pcz + 20]];
  for (const [gx, gz] of c) post(gx, gz, 0, 17);
  for (let i = 0; i < 4; i++) {
    const a = c[i];
    const b = c[(i + 1) % 4];
    garland(a[0], a[1], b[0], b[1], 16, 2);
  }
  // Frame the yard edges, leaving the Plaza spawn and its chase boom clear.
  for (const gx of [-24, 23]) {
    post(gx, 22, 0, 14);
    post(gx, 34, 0, 14);
    garland(gx, 22, gx, 34, 13, 2);
  }
}

/** The Aurora Arch decor frames the crest of the Grand North Stairs on the Bridgehead plateau. */
const AURORA_ARCH_Z = -24.5;

function sculptAuroraArch(vb: VoxelBuilder): void {
  const cx = G(0);
  const cz = G(AURORA_ARCH_Z);
  const y0 = G(T_BRIDGEHEAD);
  const prism = [PAL.rose, 0xf9a8d4, PAL.crystalPale, PAL.crystal, PAL.iceCrystal, 0xa5f3fc, PAL.mint, 0xbbf7d0, PAL.goldPale];
  for (let gx = -13; gx < 13; gx++) {
    for (let gy = 0; gy < 13; gy++) {
      const r = Math.hypot(gx + 0.5, gy + 0.5);
      if (r < 9.4 || r >= 12.4) continue;
      const ang = Math.atan2(gy + 0.5, gx + 0.5) / Math.PI; // 0..1 across the arch
      const seg = clamp(Math.floor(ang * prism.length), 0, prism.length - 1);
      const core = r > 10.4 && r < 11.4;
      for (let gz = -1; gz < 1; gz++) {
        vb.setCell(cx + gx, y0 + gy, cz + gz, prism[seg], core ? EMH : CR);
      }
    }
  }
  for (const px of [cx - 14, cx + 9]) {
    vb.fillGrid(px, y0, cz - 2, px + 5, y0 + 2, cz + 2, PAL.creamLight, MI);
    vb.fillGrid(px, y0 + 2, cz - 2, px + 5, y0 + 3, cz + 2, PAL.snow, MI);
  }
  // Gold keystone star
  vb.fillGrid(cx - 1, y0 + 12, cz - 1, cx + 1, y0 + 15, cz + 1, PAL.gold, GD);
  vb.fillGrid(cx - 2, y0 + 13, cz - 1, cx + 2, y0 + 14, cz + 1, PAL.goldPale, GD);
}

function sculptFountain(vb: VoxelBuilder): void {
  const cx = FOUNTAIN.x;
  const cz = FOUNTAIN.z;
  const stone = 0x9076cc;
  const stoneLight = 0xab93de;
  octDisc(vb, cx, cz, 0, 5, stone);
  octDisc(vb, cx, cz, 1, 5, (dx, dz) => (Math.max(Math.abs(dx), Math.abs(dz)) > 3.6 || Math.abs(dx) + Math.abs(dz) > 5.4 ? stoneLight : null));
  octDisc(vb, cx, cz, 1, 3.6, PAL.water, WT);
  vb.fillGrid(cx - 1, 1, cz - 1, cx + 1, 5, cz + 1, stone, MI);
  octDisc(vb, cx, cz, 5, 3, stoneLight);
  octDisc(vb, cx, cz, 6, 3, (dx, dz) => (Math.max(Math.abs(dx), Math.abs(dz)) > 1.9 ? stone : null));
  octDisc(vb, cx, cz, 6, 1.9, PAL.water, WT);
  vb.fillGrid(cx - 1, 6, cz - 1, cx + 1, 9, cz + 1, PAL.crystal, CR);
  vb.fillGrid(cx - 1, 9, cz - 1, cx + 1, 10, cz + 1, PAL.crystalPale, CR);
  // Four spilling ribbons between the tiers
  for (const [dx, dz] of [[3, 0], [-4, 0], [0, 3], [0, -4]] as [number, number][]) {
    vb.fillGrid(cx + dx, 2, cz + dz, cx + dx + 1, 6, cz + dz + 1, PAL.foam, WT);
  }
}

function sculptDroplet(vb: VoxelBuilder): void {
  // Hovering starlight droplet: a faceted teardrop gem (authored around the origin)
  vb.fillGrid(-1, -3, -1, 1, -2, 1, PAL.iceCrystal, EM);
  vb.fillGrid(-2, -2, -1, 2, 0, 1, PAL.ice, EM);
  vb.fillGrid(-1, -2, -2, 1, 0, 2, PAL.ice, EM);
  vb.fillGrid(-1, 0, -1, 1, 2, 1, PAL.goldPale, EM);
  vb.fillGrid(-1, 2, -1, 0, 3, 0, 0xfffbe6, EM);
}

function sculptSnowman(vb: VoxelBuilder, bx: number, bz: number, kind: 0 | 1 | 2): { hatY: number } {
  const dark = 0x2a1f3d;
  const scarf = kind === 1 ? PAL.crystal : PAL.rose;
  const bodyH = kind === 0 ? 5 : kind === 1 ? 4 : 3;
  const bw = kind === 2 ? 3 : 5;
  const o = kind === 2 ? 1 : 0;
  // Rounded body
  for (let gx = 0; gx < bw; gx++) {
    for (let gz = 0; gz < bw; gz++) {
      const corner = bw === 5 && (gx === 0 || gx === 4) && (gz === 0 || gz === 4);
      for (let gy = 0; gy < bodyH; gy++) {
        if (corner && (gy === 0 || gy === bodyH - 1)) continue;
        vb.setCell(bx + o + gx, gy, bz + o + gz, gy === 0 ? PAL.snowShade : PAL.snow, MI);
      }
    }
  }
  if (kind === 2) vb.fillGrid(bx, 0, bz, bx + 5, 1, bz + 5, PAL.snowShade, MI);
  // Head
  const hy = bodyH;
  vb.fillGrid(bx + 1, hy, bz + 1, bx + 4, hy + 3, bz + 4, PAL.snow, MI);
  // Scarf with a trailing end
  vb.fillGrid(bx + 1, hy, bz + 1, bx + 4, hy + 1, bz + 4, scarf, MI);
  vb.setCell(bx + 1, hy, bz + 4, scarf, MI);
  vb.setCell(bx + 3, hy - 1, bz + 4 + (kind === 2 ? -1 : 0), kind === 1 ? PAL.crystalPale : PAL.roseLight, MI);
  // Expressive faces on the +z side
  vb.setCell(bx + 1, hy + 2, bz + 4, dark, MI);
  vb.setCell(bx + 3, hy + 2, bz + 4, kind === 2 ? PAL.snow : dark, MI);
  if (kind === 2) vb.setCell(bx + 3, hy + 2, bz + 3, dark, MI); // wink
  vb.setCell(bx + 2, hy + 1, bz + 4, 0xff8a3c, MI);
  vb.setCell(bx + 2, hy + 1, bz + 5, 0xff8a3c, MI);
  // Coal buttons + mitten nubs
  if (kind !== 2) {
    vb.setCell(bx + 2, hy - 2, bz + 5 - 1 + (bw === 5 ? 0 : -1), dark, MI);
    vb.setCell(bx + 2, hy - 4 + (kind === 1 ? 1 : 0), bz + 4, dark, MI);
    vb.setCell(bx - 1, hy - 2, bz + 2, PAL.timberDark, MI);
    vb.setCell(bx + 5, hy - 1, bz + 2, PAL.timberDark, MI);
  }
  return { hatY: hy + 3 };
}

function sculptSnowmanHat(vb: VoxelBuilder, kind: 0 | 1 | 2): void {
  // Authored around the hat-base pivot (origin at centre of the head top)
  if (kind === 0) {
    vb.fillGrid(-3, 0, -3, 2, 1, 2, PAL.crystalDeep, MI);
    vb.fillGrid(-2, 1, -2, 1, 2, 1, PAL.rose, MI);
    vb.fillGrid(-2, 2, -2, 1, 5, 1, PAL.crystalDeep, MI);
  } else if (kind === 1) {
    vb.fillGrid(-2, 0, -2, 1, 1, 1, PAL.roseLight, MI);
    vb.fillGrid(-2, 1, -2, 1, 3, 1, PAL.rose, MI);
    vb.setCell(-1, 3, -1, PAL.snow, MI);
  } else {
    vb.fillGrid(-2, 0, -2, 1, 1, 1, PAL.crystalPale, MI);
    vb.fillGrid(-2, 1, -2, 1, 2, 1, PAL.crystal, MI);
    vb.fillGrid(-1, 2, -1, 0, 3, 0, PAL.goldPale, GDM);
  }
}

function sculptCrown(vb: VoxelBuilder): void {
  // Rose-gold & amethyst Frostcrystal Crown, authored around the origin
  roundDisc(vb, 0, 0, 0, 4.2, 5.8, PAL.roseGold, GD);
  roundDisc(vb, 0, 0, 1, 4.2, 5.8, PAL.gold, GD);
  roundDisc(vb, 0, 0, 2, 4.2, 5.8, PAL.goldPale, GD);
  const pts: [number, number][] = [[5, 0], [3, 3], [0, 5], [-4, 3], [-6, 0], [-4, -4], [0, -6], [3, -4]];
  pts.forEach(([gx, gz], i) => {
    const tall = i % 2 === 0;
    const h = tall ? 5 : 3;
    vb.fillGrid(gx, 3, gz, gx + 1, 3 + h, gz + 1, PAL.gold, GD);
    vb.setCell(gx, 3 + h, gz, tall ? PAL.crystal : PAL.rose, EMH);
    if (tall) vb.setCell(gx, 4 + h, gz, PAL.crystalPale, EMH);
    vb.setCell(gx, 1, gz, tall ? PAL.rose : PAL.crystal, EMH);
  });
}

function sculptSpireGem(vb: VoxelBuilder): void {
  const layers: [number, number][] = [[-4, 0], [-3, 1], [-2, 1], [-1, 2], [0, 2], [1, 1], [2, 1], [3, 0]];
  for (const [y, half] of layers) {
    vb.fillGrid(-half, y, -half, half + 1, y + 1, half + 1, 0xffffff, MI);
  }
}

function sculptEasel(vb: VoxelBuilder): void {
  // Authored around the easel foot (x centred, y = ground, canvas faces +z)
  vb.fillGrid(-6, 0, 0, -5, 15, 1, PAL.timber, MI);
  vb.fillGrid(5, 0, 0, 6, 15, 1, PAL.timber, MI);
  for (let gy = 0; gy < 13; gy++) {
    const gz = -1 - Math.floor((12 - gy) / 3);
    vb.fillGrid(-1, gy, gz, 1, gy + 1, gz + 1, PAL.timberDark, MI); // chunky back leg
  }
  vb.fillGrid(-6, 2, 0, 6, 14, 1, PAL.timberLight, MI);
  vb.fillGrid(-6, 2, 0, 6, 3, 1, PAL.gold, GD);
  vb.fillGrid(-6, 13, 0, 6, 14, 1, PAL.gold, GD);
  vb.fillGrid(-6, 2, 0, -5, 14, 1, PAL.gold, GD);
  vb.fillGrid(5, 2, 0, 6, 14, 1, PAL.gold, GD);
  vb.fillGrid(-6, 1, 1, 6, 2, 2, PAL.timberDark, MI); // paint tray
  vb.setCell(-4, 2, 1, PAL.rose, MI);
  vb.setCell(-2, 2, 1, PAL.crystal, MI);
  vb.setCell(0, 2, 1, PAL.iceCrystal, MI);
  vb.setCell(2, 2, 1, PAL.gold, GDM);
  vb.fillGrid(-1, 14, 0, 1, 16, 1, PAL.goldPale, GD);
  vb.fillGrid(-2, 15, 0, 2, 16, 1, PAL.gold, GD);
}

// ---------------------------------------------------------------------------
// PASS 5A — SWEEPING NORTHWARD 5-SPAN RAINBOW BRIDGE, FAR NORTH CROWN VAULT & PROGRESSION FX
// ---------------------------------------------------------------------------
/**
 * The 5-Span Rainbow Bridge leaves Central Sanctuary's North Bridgehead due NORTH (-Z),
 * arching 30u over the sky-sea to the Frostcrystal Crown Citadel at (0, 4, -92).
 * Everything is authored on the 0.25u voxel grid; span `i` is earned by Arena Star `i + 1`,
 * so the Citadel only opens once all five homework Bridge Gates are done.
 */
const CV = {
  spanCount: 5,
  /** South face of span 0 (cells): the Sanctuary's North Bridgehead rim at z = -32.0u. */
  z0: -G(SANCTUARY_RADIUS),
  /** 24 fine cells = 6.0u per span -> 30.0u total bridge length (-32.0u to the Citadel rim at -62.0u). */
  spanLen: G((HEX_RING_RADIUS - BIOME_RADIUS - SANCTUARY_RADIUS) / 5),
  /** Centre cell column of the 11-voxel deck (x = 0.0u). */
  xc: 0,
  halfW: 5,
  /** Top cell of the North Bridgehead (top face at y = 4.0u). */
  topY: G(T_BRIDGEHEAD) - 1,
  /** Symmetric rainbow arch cresting at span 2 (y = 6.0u) and landing flush at y = 4.0u on Vault Island. */
  rise: [5, 3, 0, -3, -5],
  /** Fine-cell distance from the north end of span 4 (the Citadel rim) to the Vault centre (0, -92.0u). */
  isletR: G(BIOME_RADIUS),
} as const;
const CV_TOTAL_RISE = CV.rise.reduce((a: number, b: number) => a + b, 0);
/** Ghost-outline dash pattern along a span. */
const cvGhostDash = (k: number): boolean => k % 6 < 4;
/** Top cell of the Vault Island snow cap (flush with the last bridge step, y = 4.0u). */
const CV_VAULT_TOP = CV.topY + CV_TOTAL_RISE;
/** Vault dais centre in fine cells: (0, -80.0u). */
const CV_VAULT_X = CV.xc;
const CV_VAULT_Z = CV.z0 - CV.spanCount * CV.spanLen - CV.isletR;

/** One prism hue per span: rose -> honey -> mint -> ice -> amethyst (deck tile, pale tile). */
const CV_SPAN_HUES: readonly [number, number][] = [
  [PAL.rose, PAL.roseLight],
  [0xffb454, PAL.goldPale],
  [PAL.mint, 0xbbf7d0],
  [PAL.iceCrystal, 0xbfeaff],
  [PAL.crystal, PAL.crystalPale],
];

/** Top deck cell of span `i` at local row `k` (0 = south end, toward Sanctuary). */
function cvDeckTop(i: number, k: number): number {
  let base = CV.topY;
  for (let s = 0; s < i; s++) base += CV.rise[s];
  return base + Math.round((CV.rise[i] * (k + 0.5)) / CV.spanLen);
}

/** Solid stepped crystal-and-gold arch segment running due North (-Z). */
function sculptBridgeSpan(vb: VoxelBuilder, i: number): void {
  const [hue, pale] = CV_SPAN_HUES[i];
  const zs = CV.z0 - i * CV.spanLen;
  const last = CV.spanLen - 1;
  for (let k = 0; k < CV.spanLen; k++) {
    const gz = zs - 1 - k;
    const top = cvDeckTop(i, k);
    const pier = k === 0 || k === last;
    const soffit = pier ? 3 : k <= 2 || k >= last - 2 ? 2 : 1;
    for (let dx = -CV.halfW; dx <= CV.halfW; dx++) {
      const gx = CV.xc + dx;
      const edge = Math.abs(dx) === CV.halfW;
      if (edge) {
        vb.setCell(gx, top, gz, hue, CRM);
        vb.setCell(gx, top + 1, gz, (k & 1) === 0 ? hue : pale, CRM);
        vb.setCell(gx, top + 2, gz, (k & 1) === 0 ? PAL.gold : PAL.goldPale, GDM);
        if (pier) {
          vb.fillGrid(gx, top + 3, gz, gx + 1, top + 5, gz + 1, PAL.gold, GDM);
          vb.setCell(gx, top + 5, gz, hue, EM);
          vb.setCell(gx, top + 6, gz, pale, EM);
        }
      } else if (dx === 0) {
        vb.setCell(gx, top, gz, pale, EM);
      } else {
        vb.setCell(gx, top, gz, ((k + dx) & 1) === 0 ? hue : pale, CRM);
      }
      for (let d = 1; d <= soffit; d++) {
        const col = d === 1 ? PAL.amethLight : d === 2 ? PAL.ameth : PAL.amethDark;
        if (d > 1 && !edge && Math.abs(dx) < CV.halfW - 1 && !pier) continue;
        if (edge && d === 1) vb.setCell(gx, top - d, gz, pale, CRM);
        else vb.setCell(gx, top - d, gz, col, MI);
      }
    }
  }
}

/** Static North Bridgehead + Far North Crown Vault receiving landing, dais, Mystery Chest & prism pylons. */
function sculptCrownVault(ctx: SculptCtx): void {
  const { vb } = ctx;

  // --- Sanctuary North Bridgehead landing (z = -23.5u..-21.5u, y = 4.0u) ---
  const lx0 = CV.xc - CV.halfW - 2;
  const lx1 = CV.xc + CV.halfW + 3;
  const lz0 = CV.z0;
  const lz1 = CV.z0 + 8;
  for (let gx = lx0; gx < lx1; gx++) {
    for (let gz = lz0; gz < lz1; gz++) {
      const ring = Math.min(gx - lx0, lx1 - 1 - gx, gz - lz0, lz1 - 1 - gz);
      if (ring === 1) vb.setCell(gx, CV.topY, gz, ((gx + gz) & 3) === 0 ? PAL.crystalPale : PAL.crystal, CRM);
      else vb.setCell(gx, CV.topY, gz, ring === 0 ? PAL.cobbleLight : ((gx + gz) & 1) === 0 ? PAL.creamLight : PAL.cream, MI);
    }
  }
  for (const gx of [lx0, lx1 - 1]) crystalLantern(ctx, gx, CV.topY + 1, lz0 + 1, 3, PAL.warmGlow);

  // --- Receiving causeway on Far North Crown Vault Island (connects span 4 north tip cleanly onto terrain) ---
  const northEnd = CV.z0 - CV.spanCount * CV.spanLen;
  for (let gz = northEnd - 12; gz < northEnd; gz++) {
    for (let dx = -CV.halfW; dx <= CV.halfW; dx++) {
      const gx = CV.xc + dx;
      const edge = Math.abs(dx) === CV.halfW;
      vb.setCell(gx, CV_VAULT_TOP, gz, edge ? PAL.cobbleLight : ((gx + gz) & 1) === 0 ? PAL.creamLight : PAL.cream, MH);
      vb.setCell(gx, CV_VAULT_TOP - 1, gz, PAL.creamDark, MS);
    }
  }
  for (const gx of [CV.xc - CV.halfW, CV.xc + CV.halfW]) crystalLantern(ctx, gx, CV_VAULT_TOP + 1, northEnd - 2, 3, PAL.crystalPale);

  // --- Frost-stone Royal Dais ringed with glowing amethyst inlay atop the Vault Island ---
  const cx = CV_VAULT_X;
  const cz = CV_VAULT_Z;
  const top = CV_VAULT_TOP;
  roundDisc(vb, cx, cz, top + 1, 0, 12.0, (dx, dz, rr) => {
    if (rr >= 10.4) return null;
    return ((Math.floor(dx) + Math.floor(dz)) & 1) === 0 ? PAL.creamLight : PAL.cream;
  });
  roundDisc(vb, cx, cz, top + 1, 10.4, 12.0, (dx, dz) => (((Math.floor(dx) + Math.floor(dz)) & 3) === 0 ? PAL.crystalPale : PAL.crystal), CRM);

  // Mystery Chest: amethyst body, gold bands, glowing keyhole facing South (+z toward Sanctuary)
  const bx = Math.round(cx) - 3;
  const bz = Math.round(cz) - 2;
  const by = top + 2;
  vb.fillGrid(bx, by, bz, bx + 6, by + 3, bz + 4, PAL.crystalDeep, MI);
  vb.fillGrid(bx, by + 3, bz, bx + 6, by + 4, bz + 4, PAL.roseDeep, MI);
  for (const gx of [bx, bx + 5]) vb.fillGrid(gx, by, bz, gx + 1, by + 4, bz + 4, PAL.gold, GDM);
  vb.fillGrid(bx, by + 2, bz, bx + 6, by + 3, bz + 4, PAL.goldWarm, GDM);
  vb.fillGrid(bx + 2, by + 1, bz + 3, bx + 4, by + 3, bz + 4, PAL.goldPale, GDM);
  vb.fillGrid(bx + 2, by + 1, bz + 4, bx + 4, by + 2, bz + 5, PAL.warmGlow, EM);

  // Four prism pylons standing guard around the Crown Vault crystal dome
  const pylons: [number, number, number][] = [
    [-11, -11, PAL.rose],
    [10, -11, PAL.iceCrystal],
    [-11, 10, PAL.mint],
    [10, 10, PAL.crystal],
  ];
  for (const [ox, oz, hue] of pylons) {
    const px = Math.round(cx) + ox;
    const pz = Math.round(cz) + oz;
    vb.fillGrid(px - 1, top + 1, pz - 1, px + 2, top + 2, pz + 2, PAL.creamDark, MS);
    vb.fillGrid(px, top + 2, pz, px + 1, top + 7, pz + 1, hue, CRM);
    vb.setCell(px, top + 7, pz, PAL.goldPale, EM);
  }
}

/** Golden Sky-Beacon column height (world units). */
const BEACON_HEIGHT = 12.5;

/** Number of colour/alpha slots in the progression FX mesh. */
export const PROGRESSION_FX_PARTS = 23;

export interface ProgressionStationSpec {
  arenaIndex: number;
  /** Ground centre of the station footprint. */
  base: THREE.Vector3;
  /** Hovering landmark gem: the Station Pin + Golden Sky-Beacon anchor. */
  gem: THREE.Vector3;
  /** Frost-veil half extents (x, height, z). */
  extent: THREE.Vector3;
}

/**
 * Everything the engine drives to show progress on the island. Two draw batches in total:
 *  - `spanMesh`: the five solid crystal-and-gold spans (one merged mesh, per-span pop via `spanPop`)
 *  - `fxMesh`:   every translucent piece (ghost spans, station frost veils + awakened halos,
 *                Golden Sky-Beacons, Vault dome + lock), coloured per part through `parts`
 */
export interface ProgressionWorldSpec {
  spanCount: number;
  spanMesh: THREE.Mesh;
  fxMesh: THREE.Mesh;
  uniforms: {
    /** Per-span scale about its own centre: 0 = unbuilt (collapsed), 1 = solid. */
    spanPop: { value: number[] };
    /** 0..1 gold-and-prism surge that runs end to end once all five spans are built. */
    bridgeGlow: { value: number };
    /** rgb + alpha for each FX part (alpha 0 collapses the part entirely). */
    parts: { value: THREE.Vector4[] };
    open: { value: number };
  };
  parts: {
    veil: number[];
    halo: number[];
    beacon: number[];
    ghost: number[];
    vaultDome: number;
    vaultLock: number;
    vaultKeyhole: number;
  };
  /** Deck-top centre of each span (Star Shard target + sparkle origin). */
  spanAnchors: THREE.Vector3[];
  /** Deck-top centre of each radial homework bridge (bridge `i` pops in with Station `i + 1`). */
  bridgeAnchors: THREE.Vector3[];
  spanColors: number[];
  stations: ProgressionStationSpec[];
  /** Height of each Golden Sky-Beacon column above its landmark gem. */
  beaconHeight: number;
  landing: THREE.Vector3;
  vault: {
    /** Centre of the dais at snow level. */
    center: THREE.Vector3;
    crownLockedY: number;
    crownOpenY: number;
    crownLockedScale: number;
    domeRadius: number;
    domeHeight: number;
    hitCollider: THREE.Object3D;
  };
  /** Side-on celebration view of the whole bridge + Vault (fitted to the aspect by the engine). */
  cameraPos: THREE.Vector3;
  cameraTarget: THREE.Vector3;
}

/** One glowing Bridge Gate Pedestal at the Sanctuary rim: interacting with it opens Station N's arena. */
export interface BridgePedestalSpec {
  /** Homework station (1..5) this gate opens. */
  arenaIndex: number;
  /** `Unlock Bridge #N · <biome>` while sealed. */
  label: string;
  /** Shown once the bridge is built: the pedestal stays usable to replay the homework. */
  replayLabel: string;
  biomeName: string;
  position: THREE.Vector3;
  gem: THREE.Vector3;
  color: number;
  hitCollider: THREE.Object3D;
  bridgeStart: THREE.Vector3;
  bridgeEnd: THREE.Vector3;
}

/** v5.0 Phase 1 playground layer: Bridge Gates, walk-through toy zones and animated-prop anchors. */
export interface PlaygroundSpec {
  pedestals: BridgePedestalSpec[];
  zones: readonly PlayZone[];
  /** Hopping goggle-buddy spots on the Banana Lab (drawn from the engine's zero-batch voxel pool). */
  buddies: THREE.Vector3[];
  /** Homes of the chaseable firefly / soot-sprite swarms in the Spirit Forest. */
  swarms: THREE.Vector3[];
  /** The Pet Zoomie Parade Bell on the Candy-Cat Bakery lawn. */
  bell: THREE.Vector3;
  biomes: readonly BiomeAnchorSpec[];
}

export interface FrostcrystalIslandSpec extends IslandSpec {
  progression: ProgressionWorldSpec;
  walkMap: WalkMap;
  setGarlandPosts: (visible: boolean) => void;
  chunkController: ChunkedMeshController;
  playground: PlaygroundSpec;
}

const PROGRESSION_FX_VERTEX = /* glsl */ `
  attribute float aPart;
  attribute vec4 aFx;
  attribute float aAdd;
  uniform vec4 uPart[FX_PARTS];
  uniform float uVaultOpen;
  varying vec4 vPartColor;
  varying vec4 vFx;
  varying float vAdd;
  varying float vShade;
  varying vec3 vN;
  varying vec3 vView;
  varying vec2 vWorldXZ;
  void main() {
    vPartColor = uPart[int(aPart + 0.5)];
    vFx = aFx;
    vAdd = aAdd;
    vShade = 0.84 + 0.16 * normal.y;
    vec3 lifted = position;
    if (int(aPart + 0.5) == DOME_PART) lifted.y += 5.0 * smoothstep(0.0, 0.9, uVaultOpen);
    vec4 wp = modelMatrix * vec4(lifted, 1.0);
    vWorldXZ = wp.xz;
    vec4 mv = viewMatrix * wp;
    vN = normalMatrix * normal;
    vView = -mv.xyz;
    // Hidden parts collapse outside the clip volume: zero fill cost for unbuilt/awakened pieces
    gl_Position = vPartColor.a <= 0.002 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * mv;
  }
`;

const PROGRESSION_FX_FRAGMENT = /* glsl */ `
  uniform float uTime;
  uniform vec2 uFxOrigin;
  uniform vec2 uFxFadeRange;
  varying vec4 vPartColor;
  varying vec4 vFx;
  varying float vAdd;
  varying float vShade;
  varying vec3 vN;
  varying vec3 vView;
  varying vec2 vWorldXZ;
  void main() {
    float a = vPartColor.a * vFx.x;
    float ndv = abs(dot(normalize(vN), normalize(vView)));
    // aFx.w > 0: frosted rim (edges catch the light); aFx.w < 0: soft glowing core
    if (vFx.w > 0.0) a *= mix(1.0, 0.14 + 0.86 * pow(1.0 - ndv, 1.5), vFx.w);
    else if (vFx.w < 0.0) a *= mix(1.0, pow(ndv, 2.2), -vFx.w);
    // aFx.z >= 0: vertical beacon fade with a slow rising shimmer
    if (vFx.z >= 0.0) a *= pow(1.0 - vFx.z, 1.3) * (0.84 + 0.16 * sin(vFx.z * 18.0 - uTime * 2.6));
    // aFx.y > 0: twinkling glint (ghost shimmer dots, frost facets)
    if (vFx.y > 0.0) a *= 0.3 + 1.5 * pow(0.5 + 0.5 * sin(uTime * 2.3 + vFx.y * 6.2832), 4.0);
    // Respect Explore Mode horizon mist so distant island beacons & ghost spans dissolve cleanly in Near 4x fog
    float distXZ = length(vWorldXZ - uFxOrigin);
    a *= 1.0 - smoothstep(uFxFadeRange.x, uFxFadeRange.y, distXZ);
    a = clamp(a, 0.0, 1.0);
    if (a < 0.004) discard;
    gl_FragColor = vec4(vPartColor.rgb * vShade, a);
    #include <colorspace_fragment>
    // Premultiplied output: aAdd blends each piece between normal glass (0) and pure light (1)
    gl_FragColor.rgb *= gl_FragColor.a;
    gl_FragColor.a *= 1.0 - vAdd;
  }
`;

interface FxStyle {
  alpha: number;
  twinkle?: number;
  /** World-y range mapped to 0..1 for the beacon's vertical fade. */
  yRange?: [number, number];
  /** > 0 frosted rim, < 0 glowing core, 0 flat. */
  fresnel?: number;
  /** 0 = glass, 1 = pure additive light. */
  add?: number;
}

/** Upper half of a faceted crystal ellipsoid (flat-shaded icosphere, open underneath). */
function crystalDomeGeometry(detail: number, rx: number, ry: number, rz: number): THREE.BufferGeometry {
  const src = new THREE.IcosahedronGeometry(1, detail);
  const pos = src.getAttribute('position');
  const out: number[] = [];
  for (let i = 0; i < pos.count; i += 3) {
    const cy = (pos.getY(i) + pos.getY(i + 1) + pos.getY(i + 2)) / 3;
    if (cy < -0.12) continue;
    for (let v = 0; v < 3; v++) out.push(pos.getX(i + v) * rx, Math.max(-0.12, pos.getY(i + v)) * ry, pos.getZ(i + v) * rz);
  }
  src.dispose();
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(out), 3));
  geo.computeVertexNormals(); // non-indexed => one flat normal per facet
  return geo;
}

function buildProgressionWorld(args: {
  ultra: boolean;
  pb: VoxelBuilder;
  rootGroup: THREE.Group;
  landmarks: IslandLandmark[];
  stationVeils: { arenaIndex: number; base: [number, number, number]; extent: [number, number, number] }[];
  disposables: { dispose: () => void }[];
}): ProgressionWorldSpec {
  const { ultra, pb, rootGroup, landmarks, stationVeils, disposables } = args;
  const vaultCenter = new THREE.Vector3(CV_VAULT_X * U, (CV_VAULT_TOP + 1) * U, CV_VAULT_Z * U);
  const bridgeSouth = CV.z0 * U;
  const bridgeLen = CV.spanCount * CV.spanLen * U;

  const partColors: THREE.Vector4[] = [];
  const addPart = (hex: number, alpha: number): number => {
    const c = new THREE.Color(hex);
    partColors.push(new THREE.Vector4(c.r, c.g, c.b, alpha));
    return partColors.length - 1;
  };
  const fxGeos: THREE.BufferGeometry[] = [];
  const pushFx = (geo: THREE.BufferGeometry, part: number, style: FxStyle): void => {
    const g = geo.index ? geo.toNonIndexed() : geo;
    if (g !== geo) geo.dispose();
    g.deleteAttribute('uv');
    const pos = g.getAttribute('position');
    const n = pos.count;
    const aPart = new Float32Array(n).fill(part);
    const aAdd = new Float32Array(n).fill(style.add ?? 0);
    const aFx = new Float32Array(n * 4);
    for (let v = 0; v < n; v++) {
      aFx[v * 4] = style.alpha;
      aFx[v * 4 + 1] = style.twinkle ?? 0;
      aFx[v * 4 + 2] = style.yRange ? clamp((pos.getY(v) - style.yRange[0]) / (style.yRange[1] - style.yRange[0]), 0, 1) : -1;
      aFx[v * 4 + 3] = style.fresnel ?? 0;
    }
    g.setAttribute('aPart', new THREE.BufferAttribute(aPart, 1));
    g.setAttribute('aFx', new THREE.BufferAttribute(aFx, 4));
    g.setAttribute('aAdd', new THREE.BufferAttribute(aAdd, 1));
    fxGeos.push(g);
  };
  const fxBox = (cx: number, cy: number, cz: number, sx: number, sy: number, sz: number, part: number, style: FxStyle, rotY = 0): void => {
    const g = new THREE.BoxGeometry(sx, sy, sz);
    if (rotY !== 0) g.rotateY(rotY);
    g.translate(cx, cy, cz);
    pushFx(g, part, style);
  };

  /** Per-vertex pop centre: every piece of the merged mesh scales about its own middle. */
  const popCentre = (count: number, c: THREE.Vector3): THREE.BufferAttribute => {
    const arr = new Float32Array(count * 3);
    for (let v = 0; v < count; v++) {
      arr[v * 3] = c.x;
      arr[v * 3 + 1] = c.y;
      arr[v * 3 + 2] = c.z;
    }
    return new THREE.BufferAttribute(arr, 3);
  };

  // ----- Solid spans (one merged mesh) + their frosted ghost twins -----
  const spanGeos: THREE.BufferGeometry[] = [];
  const spanCenters: THREE.Vector3[] = [];
  const spanAnchors: THREE.Vector3[] = [];
  const ghostParts: number[] = [];
  for (let i = 0; i < CV.spanCount; i++) {
    sculptBridgeSpan(pb, i);
    pb.finishDetail({ ao: ultra, cull: true });
    const boxes = pb.computeMergedBoxes();
    pb.reset();

    const geo = buildPropGeometry(boxes);
    const pos = geo.getAttribute('position');
    const aSpan = new Float32Array(pos.count).fill(i);
    const aAlong = new Float32Array(pos.count);
    for (let v = 0; v < pos.count; v++) aAlong[v] = clamp((bridgeSouth - pos.getZ(v)) / bridgeLen, 0, 1);
    geo.setAttribute('aSpan', new THREE.BufferAttribute(aSpan, 1));
    geo.setAttribute('aAlong', new THREE.BufferAttribute(aAlong, 1));
    spanGeos.push(geo);
    const bb = geo.boundingBox as THREE.Box3;
    spanCenters.push(bb.getCenter(new THREE.Vector3()));
    geo.setAttribute('aCenter', popCentre(pos.count, spanCenters[i]));
    const midTop = (cvDeckTop(i, CV.spanLen >> 1) + 1) * U;
    spanAnchors.push(new THREE.Vector3((CV.xc + 0.5) * U, midTop + 0.1, (CV.z0 - (i + 0.5) * CV.spanLen) * U));

    // Ghost twin: a dashed frosted outline of the missing piece along -Z
    const ghost = addPart(0xdff1ff, 0.62);
    ghostParts.push(ghost);
    const zSouth = CV.z0 - i * CV.spanLen;
    for (let k = 0; k < CV.spanLen; k += 2) {
      const top = cvDeckTop(i, k);
      const czk = (zSouth - k - 1) * U;
      const post = k === 0 || k >= CV.spanLen - 2;
      for (const dx of [-CV.halfW, CV.halfW]) {
        const cxk = (CV.xc + dx + 0.5) * U;
        if (cvGhostDash(k)) fxBox(cxk, (top + 1.5) * U, czk, U, 3 * U, U * 2, ghost, { alpha: 0.9, add: 0.12 });
        if (post) fxBox(cxk, (top + 4.5) * U, czk, U, 3 * U, U, ghost, { alpha: 0.9, add: 0.12 });
      }
      fxBox((CV.xc + 0.5) * U, (top + 0.5) * U, czk, (2 * CV.halfW - 1) * U, U, U * 2, ghost, { alpha: 0.2, add: 0.1 });
    }
    // Gentle shimmer dots drifting where the missing piece belongs
    for (let d = 0; d < 7; d++) {
      const fx = hash3(i * 13 + d, 5, 71);
      const fz = hash3(i * 13 + d, 9, 71);
      const fy = hash3(i * 13 + d, 3, 71);
      const s = 0.14 + 0.08 * hash3(i * 13 + d, 1, 71);
      fxBox(
        (CV.xc + 0.5 + (fx - 0.5) * 9.0) * U,
        midTop + 0.35 + fy * 1.1,
        (CV.z0 - (i + 0.08 + 0.84 * fz) * CV.spanLen) * U,
        s, s, s,
        ghost,
        { alpha: 1.5, twinkle: 0.07 + 0.9 * hash3(i * 13 + d, 7, 71), add: 0.85 },
      );
    }
  }
  // ----- v5.0: the five radial homework bridges ride the SAME merged mesh (0 extra batches). Bridge N
  //       shares Station N's pop slot with Rainbow span N - 1, so finishing the homework materialises
  //       both at once; until then it is only a dashed astral outline behind a shimmering gate veil -----
  const bridgeAnchors: THREE.Vector3[] = [];
  ARCH_BRIDGES.forEach((br, i) => {
    sculptLocalBridge(pb, br);
    pb.finishDetail({ ao: ultra, cull: true });
    const boxes = pb.computeMergedBoxes();
    pb.reset();
    const len = Math.hypot(br.bx - br.ax, br.bz - br.az);
    const ux = (br.bx - br.ax) / len;
    const uz = (br.bz - br.az) / len;
    const yaw = headingYaw(ux, uz);
    const geo = buildPropGeometry(boxes);
    const local = geo.getAttribute('position');
    const aAlong = new Float32Array(local.count);
    for (let v = 0; v < local.count; v++) aAlong[v] = clamp(local.getX(v) / len, 0, 1);
    geo.rotateY(yaw);
    geo.translate(br.ax, 0, br.az);
    const mid = new THREE.Vector3(
      (br.ax + br.bx) / 2,
      archBridgeRowY(br, len, Math.floor(len / U / 2)),
      (br.az + br.bz) / 2,
    );
    geo.setAttribute('aSpan', new THREE.BufferAttribute(new Float32Array(local.count).fill(i), 1));
    geo.setAttribute('aAlong', new THREE.BufferAttribute(aAlong, 1));
    geo.setAttribute('aCenter', popCentre(local.count, mid));
    spanGeos.push(geo);
    bridgeAnchors.push(new THREE.Vector3(mid.x, mid.y + 0.1, mid.z));

    const ghost = ghostParts[i];
    for (let k = 0; k < Math.floor(len); k++) {
      const y = archBridgeRowY(br, len, Math.floor((k + 0.5) / U));
      const cxk = br.ax + ux * (k + 0.5);
      const czk = br.az + uz * (k + 0.5);
      if (k % 2 === 0) {
        for (const side of [-1, 1]) {
          fxBox(cxk - uz * 1.9 * side, y + 0.35, czk + ux * 1.9 * side, 0.6, 0.7, U, ghost, { alpha: 0.9, add: 0.12 }, yaw);
        }
      }
      if (k % 3 === 0) fxBox(cxk, y - 0.1, czk, 1.0, U, 3.5, ghost, { alpha: 0.2, add: 0.1 }, yaw);
    }
    // Shimmering astral seal across the bridge mouth
    fxBox(br.ax + ux * 0.3, br.ay + 1.6, br.az + uz * 0.3, 0.12, 3.2, 3.9, ghost, { alpha: 0.38, add: 0.5 }, yaw);
  });

  const spanGeo = mergeGeometries(spanGeos, false) as THREE.BufferGeometry;
  for (const g of spanGeos) g.dispose();
  spanGeo.computeBoundingSphere();
  const spanUniforms = {
    spanPop: { value: new Array<number>(CV.spanCount).fill(0) },
    bridgeGlow: { value: 0 },
  };
  const spanMat = createPropMaterial({ roughness: 0.34, metalness: 0.16 });
  const baseCompile = spanMat.onBeforeCompile;
  spanMat.onBeforeCompile = (shader, renderer) => {
    baseCompile.call(spanMat, shader, renderer);
    shader.uniforms.uSpanPop = spanUniforms.spanPop;
    shader.uniforms.uBridgeGlow = spanUniforms.bridgeGlow;
    shader.uniforms.uTime = voxelSharedUniforms.uTime;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        attribute float aSpan;
        attribute float aAlong;
        attribute vec3 aCenter;
        uniform float uSpanPop[${CV.spanCount}];
        varying float vAlong;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        {
          int si = int(aSpan + 0.5);
          transformed = aCenter + (transformed - aCenter) * uSpanPop[si];
        }
        vAlong = aAlong;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uBridgeGlow;\nuniform float uTime;\nvarying float vAlong;')
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        {
          // 5/5: a gold-and-prism wave travels the walkway end to end
          vec3 prism = 0.5 + 0.5 * cos(6.28318 * (vAlong * 1.5 - uTime * 0.24 + vec3(0.0, 0.33, 0.67)));
          float wave = 0.55 + 0.45 * sin(vAlong * 9.0 - uTime * 2.2);
          totalEmissiveRadiance += (prism * 0.42 + vec3(1.0, 0.74, 0.28) * 0.3) * wave * uBridgeGlow;
        }`,
      );
  };
  spanMat.customProgramCacheKey = () => 'voxel-bridge-span';
  const spanMesh = new THREE.Mesh(spanGeo, spanMat);
  spanMesh.name = 'completion-bridge-spans';
  spanMesh.castShadow = false; // unbuilt spans collapse in the shader, so they must never cast a shadow
  spanMesh.receiveShadow = true;
  spanMesh.frustumCulled = false;
  rootGroup.add(spanMesh);
  disposables.push(spanGeo, spanMat);

  // ----- Station frost veils, awakened halos and Golden Sky-Beacons -----
  const stations: ProgressionStationSpec[] = [];
  const veilParts: number[] = [];
  const haloParts: number[] = [];
  const beaconParts: number[] = [];
  for (const sv of stationVeils) {
    const lm = landmarks.find((l) => l.arenaIndex === sv.arenaIndex);
    if (!lm) continue;
    const base = new THREE.Vector3(sv.base[0], sv.base[1], sv.base[2]);
    const extent = new THREE.Vector3(sv.extent[0], sv.extent[1], sv.extent[2]);
    stations.push({ arenaIndex: sv.arenaIndex, base, gem: lm.worldPos.clone(), extent });

    // Dormant: compact faceted crystal frost-sheath tightly enclosing ONLY the floating spire gem
    // (eliminates the oversized gray translucent dome that used to loom behind the Clocktower!)
    const veil = addPart(0xdcefff, 0.5);
    veilParts.push(veil);
    const sheath = crystalDomeGeometry(ultra ? 1 : 0, Math.min(0.9, extent.x), Math.min(1.3, extent.y), Math.min(0.9, extent.z));
    sheath.translate(lm.worldPos.x, lm.worldPos.y - 0.42, lm.worldPos.z);
    const facets = sheath.getAttribute('position').count / 3;
    const tw = new Float32Array(facets * 3);
    for (let f = 0; f < facets; f++) {
      const glint = hash3(sv.arenaIndex * 31 + f, 17, 5) > 0.78 ? 0.05 + 0.95 * hash3(sv.arenaIndex * 31 + f, 19, 5) : 0;
      tw[f * 3] = tw[f * 3 + 1] = tw[f * 3 + 2] = glint;
    }
    pushFx(sheath, veil, { alpha: 0.85, fresnel: 0.9 });
    const veilFx = fxGeos[fxGeos.length - 1].getAttribute('aFx') as THREE.BufferAttribute;
    for (let v = 0; v < veilFx.count; v++) veilFx.setY(v, tw[v]);

    // Awakened: a warm golden-amber glow orb around the landmark gem
    const halo = addPart(0xffc56b, 0);
    haloParts.push(halo);
    const orb = new THREE.IcosahedronGeometry(1.35, 2);
    orb.translate(lm.worldPos.x, lm.worldPos.y, lm.worldPos.z);
    pushFx(orb, halo, { alpha: 1, fresnel: -1, add: 1 });

    // Next quest: a soft golden column of light rising from the landmark gem
    const beacon = addPart(0xffd66b, 0);
    beaconParts.push(beacon);
    const h = BEACON_HEIGHT;
    const y0 = lm.worldPos.y - 0.5;
    const core = new THREE.CylinderGeometry(0.3, 0.56, h, 10, 1, true);
    core.translate(lm.worldPos.x, y0 + h / 2, lm.worldPos.z);
    pushFx(core, beacon, { alpha: 1, yRange: [y0, y0 + h], fresnel: -0.85, add: 0.5 });
    const glow = new THREE.CylinderGeometry(0.7, 1.25, h * 0.82, 10, 1, true);
    glow.translate(lm.worldPos.x, y0 + (h * 0.82) / 2, lm.worldPos.z);
    pushFx(glow, beacon, { alpha: 0.55, yRange: [y0, y0 + h * 0.82], fresnel: -1, add: 0.85 });
  }

  // ----- Crown Vault: translucent crystal dome + gold lock ring & padlock -----
  const domeRadius = 2.85;
  const domeHeight = 4.3;
  const vaultDome = addPart(0xd9ccff, 0.62);
  const vDome = crystalDomeGeometry(2, domeRadius, domeHeight, domeRadius);
  vDome.translate(vaultCenter.x, vaultCenter.y - 0.05, vaultCenter.z);
  {
    const facets = vDome.getAttribute('position').count / 3;
    const tw = new Float32Array(facets * 3);
    for (let f = 0; f < facets; f++) {
      const glint = hash3(f, 23, 977) > 0.78 ? 0.05 + 0.95 * hash3(f, 29, 977) : 0;
      tw[f * 3] = tw[f * 3 + 1] = tw[f * 3 + 2] = glint;
    }
    pushFx(vDome, vaultDome, { alpha: 1, fresnel: 0.72 });
    const fxAttr = fxGeos[fxGeos.length - 1].getAttribute('aFx') as THREE.BufferAttribute;
    for (let v = 0; v < fxAttr.count; v++) fxAttr.setY(v, tw[v]);
  }
  const vaultLock = addPart(0xffcf5c, 0.97);
  const lockY = vaultCenter.y + 1.45;
  const ringR = domeRadius * Math.sqrt(1 - (1.45 / domeHeight) ** 2) + 0.06;
  const segs = 14;
  for (let s = 0; s < segs; s++) {
    const a = (s / segs) * Math.PI * 2;
    fxBox(
      vaultCenter.x + Math.cos(a) * ringR, lockY, vaultCenter.z + Math.sin(a) * ringR,
      0.36, 0.42, (2 * Math.PI * ringR) / segs + 0.06,
      vaultLock,
      { alpha: 1 },
      -a,
    );
  }
  // Padlock facing the Hero Overlook (+z): body, keyhole and a chunky shackle
  const lz = vaultCenter.z + ringR + 0.2;
  fxBox(vaultCenter.x, lockY - 0.1, lz, 1.3, 1.24, 0.4, vaultLock, { alpha: 1 });
  fxBox(vaultCenter.x - 0.42, lockY + 0.88, lz, 0.24, 0.8, 0.28, vaultLock, { alpha: 1 });
  fxBox(vaultCenter.x + 0.42, lockY + 0.88, lz, 0.24, 0.8, 0.28, vaultLock, { alpha: 1 });
  fxBox(vaultCenter.x, lockY + 1.34, lz, 1.08, 0.24, 0.28, vaultLock, { alpha: 1 });
  const keyhole = addPart(0x4a2a12, 0.97);
  fxBox(vaultCenter.x, lockY - 0.06, lz + 0.21, 0.32, 0.52, 0.06, keyhole, { alpha: 1 });

  if (partColors.length !== PROGRESSION_FX_PARTS) {
    throw new Error(`Progression FX expects ${PROGRESSION_FX_PARTS} parts, sculpted ${partColors.length}`);
  }
  const fxGeo = mergeGeometries(fxGeos, false) as THREE.BufferGeometry;
  for (const g of fxGeos) g.dispose();
  const fxUniforms = {
    uPart: { value: partColors },
    uVaultOpen: { value: 0 },
    uTime: voxelSharedUniforms.uTime,
    uFxOrigin: voxelSharedUniforms.uFxOrigin,
    uFxFadeRange: voxelSharedUniforms.uFxFadeRange,
  };
  const fxMat = new THREE.ShaderMaterial({
    uniforms: fxUniforms,
    defines: { FX_PARTS: PROGRESSION_FX_PARTS, DOME_PART: vaultDome },
    vertexShader: PROGRESSION_FX_VERTEX,
    fragmentShader: PROGRESSION_FX_FRAGMENT,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.CustomBlending,
    blendEquation: THREE.AddEquation,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    blendSrcAlpha: THREE.OneFactor,
    blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
    toneMapped: false,
  });
  const fxMesh = new THREE.Mesh(fxGeo, fxMat);
  fxMesh.name = 'progression-fx';
  fxMesh.frustumCulled = false;
  fxMesh.renderOrder = 4;
  rootGroup.add(fxMesh);
  disposables.push(fxGeo, fxMat);

  // Generous invisible tap target over the whole Vault
  const hitCollider = invisibleBox(7.0, 7.4, 7.0);
  hitCollider.position.set(vaultCenter.x, vaultCenter.y + 2.7, vaultCenter.z);
  hitCollider.userData = { crownVault: true };
  rootGroup.add(hitCollider);

  const bridgeMid = new THREE.Vector3(CV.xc * U, vaultCenter.y + 0.6, bridgeSouth - bridgeLen * 0.56);
  return {
    spanCount: CV.spanCount,
    spanMesh,
    fxMesh,
    uniforms: { spanPop: spanUniforms.spanPop, bridgeGlow: spanUniforms.bridgeGlow, parts: fxUniforms.uPart, open: fxUniforms.uVaultOpen },
    parts: {
      veil: veilParts,
      halo: haloParts,
      beacon: beaconParts,
      ghost: ghostParts,
      vaultDome,
      vaultLock,
      vaultKeyhole: keyhole,
    },
    spanAnchors,
    bridgeAnchors,
    spanColors: CV_SPAN_HUES.map(([hue]) => hue),
    stations,
    beaconHeight: BEACON_HEIGHT,
    landing: new THREE.Vector3((CV.xc + 0.5) * U, (CV.topY + 1) * U, (CV.z0 + 4) * U),
    vault: {
      center: vaultCenter,
      crownLockedY: vaultCenter.y + 1.75,
      crownOpenY: vaultCenter.y + 3.5,
      crownLockedScale: 0.72,
      domeRadius,
      domeHeight,
      hitCollider,
    },
    cameraPos: new THREE.Vector3(bridgeMid.x + 42, bridgeMid.y + 16, bridgeMid.z + 24),
    cameraTarget: bridgeMid,
  };
}

// ---------------------------------------------------------------------------
// ASSEMBLY
// ---------------------------------------------------------------------------
const PATROL_NODES: [number, number][] = [
  [-4.4, -3.0], // 0 plaza W
  [-3.2, 0.2],  // 1 plaza SW
  [0.0, 2.0],   // 2 plaza S
  [3.2, 0.2],   // 3 plaza SE
  [4.4, -3.0],  // 4 plaza E
  [3.2, -6.2],  // 5 plaza NE
  [0.0, -7.8],  // 6 plaza N
  [-3.2, -6.2], // 7 plaza NW
  [0.0, 4.2],   // 8 spawn promenade (Pip beside Violet!)
  [0.0, 6.8],   // 9 Pip's Yard North walk
  [0.0, 8.2],   // 10 Pip's Yard North Gate threshold
  [5.2, 3.5],   // 11 east lawn
  [9.2, 1.5],   // 12 East Bridge approach
  [-5.2, 3.5],  // 13 west lawn
  [-7.5, 2.2],  // 14 Wishing Fountain view
];
const PATROL_EDGES: [number, number][] = [
  [0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 6], [6, 7], [7, 0],
  [2, 8], [8, 9], [9, 10],
  [3, 11], [11, 12],
  [1, 13], [13, 14],
];
const PET_PAD_NODES: Record<string, number> = {
  pip: 8,
  mochi: 3,
  luna: 1,
  waddles: 11,
  clover: 13,
  sparkle: 9,
};

function invisibleBox(w: number, h: number, d: number): THREE.Mesh {
  return new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshBasicMaterial({ visible: false }));
}

export function buildFrostcrystalIsland(
  initialMosaic = createStarterMosaic(),
  options: IslandBuildOptions = {},
): FrostcrystalIslandSpec {
  const lod: IslandLod = options.lod ?? 'ultra';
  const ultra = lod === 'ultra';
  const vb = new VoxelBuilder();
  vb.reset(); // mandatory palette/buffer reset at the top of every build
  const ctx = makeCtx(vb, ultra);
  const disposables: { dispose: () => void }[] = [];

  const rootGroup = new THREE.Group();
  rootGroup.name = 'frostcrystal-island-root';

  /** Finishes a side builder into one merged, vertex-coloured mesh (a single draw call). */
  const propFrom = (pb: VoxelBuilder, opts: PropMeshOptions = {}): THREE.Mesh => {
    pb.finishDetail({ ao: ultra, cull: true });
    const boxes = pb.computeMergedBoxes();
    pb.reset();
    const mesh = buildPropMesh(boxes, opts);
    disposables.push(mesh.geometry);
    return mesh;
  };

  // ===== 1) Fixed landmark, biome & street sculpts (authored before terrain so AO can see them) =====
  sculptBeacon(ctx);
  // NE · Spark-Peak: Spark-Forge geode under the striped Stadium band shell
  sculptForge(ctx);
  sculptSparkPeak(ctx);
  // NW · Cloudsdale: pastel Rainbow Clocktower under the giant arching rainbow
  withPalette(vb, CLOUD_SKIN, () => sculptClockTower(ctx));
  sculptCloudsdale(ctx);
  // SE · Banana Lab: banana-yellow terraced quarry, bounce pads & piano speedway
  withPalette(vb, BANANA_SKIN, () => sculptQuarry(ctx));
  sculptBananaLab(ctx);
  // SW · Firefly Spirit Forest: Insect Snow-Dome, Camphor Spirit Tree & skating rink
  sculptDome(ctx);
  sculptFireflyForest(ctx);
  // S · Candy-Cat Bakery: cookie garden, lollipops & toys (the walk-in Frosted Café is one of the interiors below)
  sculptCandyBakery(ctx);
  sculptGrandStairs(ctx);
  // Five Bridge Gates at the Sanctuary rim + the six outer-ring traversal links
  const pedestalSites = ARCH_BRIDGES.map((bridge, i) => sculptBridgeGate(ctx, bridge, i));
  for (const link of RING_LINKS) sculptRingLink(ctx, link);
  sculptGlideLedges(ctx);
  sculptSanctuaryPaths(ctx);
  sculptToys(ctx);
  // N · Crown Citadel: Vault dais inside the amethyst-and-gold curtain wall + Aurora Glide Spire
  sculptCrownVault(ctx);
  sculptCrownCitadel(ctx);
  // v5.2 · six real walk-in interiors, one per outer biome (open doorways, no roof cutaway)
  sculptInteriors(ctx);

  // ===== 2) Hollow-shell 2.0u macro terrain across the whole hex-star =====
  const terrain = generateTerrain(lod, (gx, gy, gz) => vb.isOpaqueAt(gx, gy, gz));
  const solidExt = (gx: number, gy: number, gz: number): boolean => terrainSolid(terrain, gx, gy, gz);

  // ===== 3) Terrain-aware dressing =====
  const waterfalls = dressTerrain(ctx, terrain);
  vb.removeCellsWhere(solidExt);

  // ===== 4) Walkable surfaces, Bridge Gates + verified pet patrol graph =====
  const walkPatches: WalkPatch[] = [];
  const walkHeightAt = (x: number, z: number): number => {
    const stairH = grandStairsHeightAt(x, z);
    if (stairH > -100) return stairH;
    const bridge = archBridgeIndexAt(x, z);
    if (bridge >= 0) return archBridgeHeightAt(bridge, x, z);
    const link = ringLinkIndexAt(x, z);
    if (link >= 0) return ringLinkHeightAt(link, x, z);
    for (const p of walkPatches) {
      if (x >= p.x0 && x < p.x1 && z >= p.z0 && z < p.z1) return p.height(x, z);
    }
    return terrainTopAt(terrain, x, z);
  };
  const decorKeepOut: [number, number, number][] = [
    [FOUNTAIN.x * U, FOUNTAIN.z * U, 1.5],
    ...SNOWMEN.map((sm): [number, number, number] => [(sm.x + 2.5) * U, (sm.z + 2.5) * U, 0.8]),
  ];
  const spanAt = (x: number, z: number) => {
    const k = CV.z0 - 1 - Math.floor(z / U);
    return k >= 0 && k < CV.spanLen * CV.spanCount && Math.abs(x / U - (CV.xc + 0.5)) < CV.halfW - 0.5
      ? 1 + Math.floor(k / CV.spanLen) : 0;
  };
  /**
   * Bridge-Gate mask of every walk cell. Sanctuary + Pip's Yard = 0 (always open); Rainbow span /
   * radial Bridge / Biome N = Station N's bit; the Crown Citadel = all five; an outer-ring link =
   * both neighbouring biomes. The WalkMap refuses walking AND gliding onto any cell whose stations
   * are unfinished, which is the invisible wind barrier around each sealed biome.
   */
  const gateAt = (x: number, z: number): number => {
    const span = spanAt(x, z);
    if (span) return 1 << (span - 1);
    const bridge = archBridgeIndexAt(x, z);
    if (bridge >= 0) return gateBit(ARCH_BRIDGES[bridge].station);
    const link = ringLinkIndexAt(x, z);
    if (link >= 0) {
      const l = RING_LINKS[link];
      return ringLinkCellGate(l, (x - l.ax) * l.ux + (z - l.az) * l.uz);
    }
    // 2.0u macro blocks overhang the organic outline by up to a block, so a rim cell belongs to
    // whichever landmass it is nearest to (never "nobody": that would leave an unsealed fringe).
    let gate = 0;
    let best = Infinity;
    for (const b of ISLAND_BODIES) {
      const d = Math.hypot(x - b.cx, z - b.cz) - b.rx;
      if (d < best) {
        best = d;
        gate = b.gate;
      }
    }
    return gate;
  };
  const postCells: number[] = [];
  const walkMap = new WalkMap((x, z) => {
    const gx = Math.floor(x / U);
    const gz = Math.floor(z / U);
    const span = spanAt(x, z);
    if (span) return (cvDeckTop(span - 1, (CV.z0 - 1 - gz) % CV.spanLen) + 1) * U;

    // Homework bridges, ring links & Grand North Stairs stay cleanly unobstructed by adjacent kerb lanterns
    const bridge = archBridgeIndexAt(x, z);
    if (bridge >= 0) return archBridgeHeightAt(bridge, x, z);
    const link = ringLinkIndexAt(x, z);
    if (link >= 0) return ringLinkHeightAt(link, x, z);
    const stairH = grandStairsHeightAt(x, z);
    if (stairH > -100) return stairH;

    let y = walkHeightAt(x, z);
    // North Bridgehead & Far North Crown Vault receiving deck + royal dais
    if (Math.abs(gx - CV.xc) <= CV.halfW + 1 && gz >= CV.z0 && gz < CV.z0 + 8) y = (CV.topY + 1) * U;
    const northEnd = CV.z0 - CV.spanCount * CV.spanLen;
    if (Math.abs(gx - CV.xc) <= CV.halfW && gz >= northEnd - 12 && gz < northEnd) y = (CV_VAULT_TOP + 1) * U;
    const vr = Math.hypot(x / U - CV_VAULT_X, z / U - CV_VAULT_Z);
    if (vr < 11.8) y = (CV_VAULT_TOP + 2) * U;

    // Pip's Yard deck (y = 0.25) + perimeter split-rail timber fence with 4 wide open gates (N, S, E, W)
    const ydx = Math.abs(x - TERRACE_CENTER.x);
    const ydz = Math.abs(z - TERRACE_CENTER.z);
    const maxYard = Math.max(ydx, ydz);
    if (maxYard <= PIPS_YARD_DECK) {
      y = TERRACE_CENTER.y;
    } else if (maxYard <= PIPS_YARD_DECK + 0.55) {
      const inNorthGate = z < TERRACE_CENTER.z && ydx < 2.35;
      const inSouthGate = z > TERRACE_CENTER.z && ydx < 1.85;
      const inSideGate = ydx > PIPS_YARD_DECK && ydz < 1.6;
      if (!inNorthGate && !inSouthGate && !inSideGate) return -999;
    }

    if (y < -100 || decorKeepOut.some(([a, b, r]) => Math.hypot(x - a, z - b) < r)) return -999;
    // Macro-lattice shapes (stadium shell, rainbow feet, Spirit Tree, Citadel walls, gate piers)
    for (let i = 0; i < ctx.blockers.length; i++) if (ctx.blockers[i](x, z)) return -999;
    // Keep shoulders clear of tall landmark walls without narrowing bridges or Pip's Yard.
    // Floor decals (launch pads, piano keys, cookies...) are stood ON, one 0.25u course up.
    const base = G(y);
    const lift = ctx.inlay.has(cellKey(gx, base, gz)) ? 1 : 0;
    let solid = false;
    for (let dy = lift; dy < 8 && !solid; dy++) solid = vb.hasCell(gx, base + dy, gz);
    for (const [dx, dz] of NB4) solid ||= vb.hasCell(gx + dx, base + 5, gz + dz);
    if (solid) {
      const cell = walkCellIndex(x, z);
      if (!ctx.posts.has(cell)) return -999;
      postCells.push(cell);
    }
    return y + lift * U;
  }, gateAt);
  walkMap.setObstacle(postCells, true);

  // ===== 4a) v5.2 choppable decor: every pine, boulder cluster and snow-bush becomes a tagged prop.
  //       The sampler above never saw their voxels, so the baked floor is the "chopped" ground; each
  //       prop's trunk cells are stood on top as a live obstacle the engine clears and restores. =====
  const choppables: ChoppableSpec[] = [];
  for (const draft of ctx.chops) {
    const { pb } = draft;
    pb.removeCellsWhere(solidExt);
    if (!pb.getRawVoxelCount()) continue;
    const cells: number[] = [];
    const col = Math.floor(draft.x / 0.5);
    const row = Math.floor(draft.z / 0.5);
    for (let dc = -5; dc <= 5; dc++) {
      for (let dr = -5; dr <= 5; dr++) {
        const wx = (col + dc + 0.5) * 0.5;
        const wz = (row + dr + 0.5) * 0.5;
        const index = walkCellIndex(wx, wz);
        const h = walkHeightAt(wx, wz);
        if (index < 0 || h < -100) continue;
        const gx = Math.floor(wx / U);
        const gz = Math.floor(wz / U);
        const base = G(h);
        // Same shoulder rule the sampler applies to fixed props
        let solid = false;
        for (let dy = 0; dy < 8 && !solid; dy++) solid = pb.hasCell(gx, base + dy, gz);
        for (const [dx, dz] of NB4) solid = solid || pb.hasCell(gx + dx, base + 5, gz + dz);
        if (solid) cells.push(index);
      }
    }
    if (ultra) pb.finishDetail({ ao: true, cull: true, isSolidExternal: solidExt });
    else pb.finishDetail({ cull: true, isSolidExternal: solidExt });
    const boxes = pb.computeMergedBoxes();
    pb.reset();
    if (!boxes.length) continue;
    const id = choppables.length + 1;
    for (const box of boxes) box.tag = id;
    ctx.macro.push(...boxes);
    walkMap.setObstacle(cells, true);
    choppables.push({
      id,
      kind: draft.kind,
      x: draft.x,
      y: draft.y,
      z: draft.z,
      radius: draft.radius,
      height: draft.height,
      cells,
      footprint: cells.map((cell) => walkCellCenter(cell)),
      colors: draft.colors,
      // World-space copies (the instanced group sits half a cell off the lattice)
      boxes: boxes.map((box) => ({ ...box, cx: box.cx + U / 2, cy: box.cy + U / 2, cz: box.cz + U / 2 })),
    });
  }

  // ===== 4b) v5.0 playground toys (walk-through zones; every visual is a decal, statue or pooled voxel) =====
  const zones: PlayZone[] = [];
  const addZone = (
    id: string,
    kind: PlayZone['kind'],
    biome: number,
    x: number,
    y: number,
    z: number,
    r: number,
    power: number,
    note = 0,
  ): void => {
    zones.push({ id, kind, biome, x, y, z, r, power, note });
  };
  addZone('spark-geyser', 'geyser', 1, SPARK_GEYSER.x, T_FORGE + U, SPARK_GEYSER.z, 1.35, 12.5);
  SPARK_PADS.forEach((p, i) => addZone(`spark-pad-${i}`, 'bounce', 1, p.x, T_FORGE + U, p.z, 1.2, 9.0, i));
  BANANA_KEYS.forEach((p, i) => addZone(`banana-key-${i}`, 'piano', 3, p.x, U, p.z, 1.0, 1, i));
  BANANA_PADS.forEach((p, i) => addZone(`banana-pad-${i}`, 'bounce', 3, p.x, U, p.z, 1.3, 9.5, i));
  addZone('frozen-pond', 'ice', 4, RINK.x, 0, RINK.z, Math.min(RINK.rx, RINK.rz) - 0.4, 1.6);
  addZone('cupcake-trampoline', 'bounce', 5, CUPCAKE.x, U, CUPCAKE.z, 2.0, 11.5);
  addZone('parade-bell', 'bell', 5, PARADE_BELL.x, U, PARADE_BELL.z, 1.6, 1);
  addZone('aurora-geyser', 'geyser', 6, AURORA_GEYSER.x, T_BRIDGEHEAD + U, AURORA_GEYSER.z, 1.35, 13.5);
  for (const link of RING_LINKS) {
    ringLinkToySpots(link).forEach((spot, n) => {
      const x = link.ax + link.ux * spot.d;
      const z = link.az + link.uz * spot.d;
      const y = ringLinkSlabY(link, Math.floor(spot.d));
      if (spot.kind === 'ice') addZone(`${link.id}-ice-${n}`, 'ice', 7, x, y, z, 2.0, 1.85, n);
      else if (spot.kind === 'bounce') addZone(`${link.id}-star-${n}`, 'bounce', 7, x, y, z, 1.15, 9.5, n);
      else addZone(`${link.id}-updraft-${n}`, 'geyser', 7, x, y, z, 1.25, 12.0, n);
    });
  }

  /**
   * Flies one scripted Crystal-Wing glide through the real WalkMap and hangs a hoop on Violet's chest
   * line at each sample time, re-flying after every hoop so its lift + boost shape the next one.
   * The rings therefore always trace a line she can actually fly.
   */
  const hangRings = (
    prefix: string,
    biome: number,
    x: number,
    z: number,
    dx: number,
    dz: number,
    times: readonly number[],
    jump: boolean,
    power: number,
  ): void => {
    for (let n = 0; n < times.length; n++) {
      walkMap.setZones(zones);
      const sim = new Walker(walkMap, new THREE.Vector3(x, walkMap.height(x, z), z));
      if (jump) sim.jump();
      for (let t = 0; t < times[n]; t += 1 / 60) sim.step(1 / 60, dx, dz, true);
      if (sim.lift < 0.3) break; // already back on the ground: no more hoops on this line
      const p = sim.position;
      zones.push({ id: `${prefix}-${n}`, kind: 'ring', biome, x: p.x, y: p.y + sim.lift + 0.95, z: p.z, r: 1.55, power, note: n });
    }
  };
  const sealed = walkMap.solid.slice();
  walkMap.solid.fill(true);
  // Cloudsdale Sky-Ring Glide Challenge: five golden hoops arcing down the sky off the y = 6 overlook
  const overlook = GLIDE_LEDGES[0];
  // (a 1.25x boost keeps her skimming just above the descending bridge, so she touches down on the
  //  open landing lawn inside the Sanctuary gate instead of sailing on into the plaza)
  hangRings('sky-ring', 2, overlook.x, overlook.z, overlook.dx, overlook.dz, SKY_RING_TIMES, true, 1.25);
  // Spark-Peak glide: three Glide Boost Rings carry the Stadium overlook flight well down its bridge
  const sparkLedge = GLIDE_LEDGES[1];
  hangRings('spark-ring', 1, sparkLedge.x, sparkLedge.z, sparkLedge.dx, sparkLedge.dz, [0.6, 1.35, 2.1], true, 1.3);
  // Glide Boost Rings over the two Crown-side updraft links (launched by the link's own wind geyser)
  for (const link of RING_LINKS) {
    if (link.kind !== 'updraft') continue;
    hangRings(`${link.id}-boost`, 7, link.ax + link.ux * 5, link.az + link.uz * 5, link.ux, link.uz, [0.9, 1.7, 2.5], false, 1.4);
  }
  sealed.forEach((open, i) => {
    walkMap.solid[i] = open;
  });
  walkMap.setZones(zones);
  const issues: string[] = [];
  const checkPoint = (x: number, z: number, label: string): number => {
    const h = walkHeightAt(x, z);
    if (h < -100) {
      issues.push(`${label}: off terrain or over water at (${x.toFixed(2)}, ${z.toFixed(2)})`);
      return h;
    }
    const gy = G(h);
    for (let dy = 0; dy < 5; dy++) {
      if (vb.hasCell(Math.floor(x / U), gy + dy, Math.floor(z / U))) {
        issues.push(`${label}: blocked by a prop at (${x.toFixed(2)}, ${z.toFixed(2)})`);
        break;
      }
    }
    for (const [kx, kz, kr] of decorKeepOut) {
      if (Math.hypot(x - kx, z - kz) < kr + 0.3) issues.push(`${label}: inside decor keep-out`);
    }
    return h;
  };
  const nodes = PATROL_NODES.map(([x, z], i) => new THREE.Vector3(x, checkPoint(x, z, `node ${i}`), z));
  for (const [a, b] of PATROL_EDGES) {
    const na = nodes[a];
    const nb = nodes[b];
    const steps = Math.ceil(Math.hypot(nb.x - na.x, nb.z - na.z) / 0.125);
    let prev = na.y;
    for (let i = 1; i <= steps; i++) {
      const f = i / steps;
      const h = checkPoint(na.x + (nb.x - na.x) * f, na.z + (nb.z - na.z) * f, `edge ${a}-${b}`);
      if (Math.abs(h - prev) > U + 1e-6) issues.push(`edge ${a}-${b}: step of ${(h - prev).toFixed(2)}u`);
      prev = h;
    }
  }
  const patrolGraph: PatrolGraphSpec = { nodes, edges: PATROL_EDGES, verified: issues.length === 0, issues };

  // ===== 5) Craft pass + spatially chunked InstancedMesh build =====
  if (ultra) vb.finishDetail({ ao: true, cull: true, isSolidExternal: solidExt });
  else vb.finishDetail({ cull: true, isSolidExternal: solidExt });
  vb.addPremergedBoxes(terrain.boxes);
  vb.addPremergedBoxes(ctx.macro); // stadium shell, rainbow, Spirit Tree, Citadel, ring links, gate piers
  const built = vb.build('frostcrystal-island', { chunkSize: WORLD_CHUNK_SIZE });
  built.group.position.setScalar(U / 2); // cell g spans [g, g + 1] * U
  rootGroup.add(built.group);

  // ===== 6) Station 5 landmark anchor: the walk-in Candy-Cat Frosted Café (its roof is static now) =====
  const pb = new VoxelBuilder();
  const cafe = roomById('candy-bakery');
  const cabinX = (cafe.x0 + cafe.x1) / 2;
  const cabinZ = (cafe.z0 + cafe.z1) / 2;
  const cafeRoofY = ROOM_WALL_COURSES * 0.5;

  // ===== 7) Live clock hands on the glowing south dial =====
  const tcx = G(TOWER.x);
  const tcz = G(TOWER.z);
  const dialCenter = new THREE.Vector3((tcx + 0.5) * U, (TOWER_DIAL_Y + 0.5) * U, (tcz + 7) * U + 0.02);
  const clockGroup = new THREE.Group();
  clockGroup.name = 'frost-clock-dial';
  clockGroup.position.copy(dialCenter);
  const pipBoxes: MergedVoxelBox[] = [];
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const big = i % 3 === 0;
    pipBoxes.push({
      cx: Math.sin(a) * 0.92,
      cy: Math.cos(a) * 0.92,
      cz: 0.04,
      sx: big ? 0.16 : 0.09,
      sy: big ? 0.16 : 0.09,
      sz: 0.08,
      color: big ? PAL.crystalDeep : PAL.shingleDark,
      material: 'matte',
      detail: 'micro',
      masonry: false,
    });
  }
  pipBoxes.push({ cx: 0, cy: 0, cz: 0.12, sx: 0.2, sy: 0.2, sz: 0.24, color: PAL.gold, material: 'gold', detail: 'micro', masonry: false });
  const pipMesh = buildPropMesh(pipBoxes, { name: 'clock-pips', origin: [U / 2, U / 2, U / 2], castShadow: false });
  disposables.push(pipMesh.geometry);
  clockGroup.add(pipMesh);
  // v3.0 Pillar 3 batch reclaim: the two hands used to be two meshes with a material each (2 draw
  // batches). The pivots stay as the rotating transforms; the engine now draws the golden hands,
  // the exterior gear train and the pendulum into the shared Meadow voxel pool (0 batches).
  const hourPivot = new THREE.Group();
  hourPivot.name = 'clock-hour-pivot';
  hourPivot.position.z = 0.1;
  clockGroup.add(hourPivot);
  const minutePivot = new THREE.Group();
  minutePivot.name = 'clock-minute-pivot';
  minutePivot.position.z = 0.17;
  clockGroup.add(minutePivot);
  rootGroup.add(clockGroup);
  // South face of the timber shaft, one cell behind the dial plane: the centre bay between the windows
  const shaftFaceZ = dialCenter.z - 0.02 - U;
  const clockHands: ClockHandsSpec = {
    hourPivot,
    minutePivot,
    faceCenter: dialCenter.clone(),
    gearCenter: new THREE.Vector3(dialCenter.x, dialCenter.y - 20 * U, shaftFaceZ + 0.07),
    pendulumPivot: new THREE.Vector3(dialCenter.x, dialCenter.y - 9.6 * U, shaftFaceZ + 0.09),
  };

  // ===== 8) Violet's live 3D Art Easel, framed on its own lantern-lit dais =====
  const easelGroup = new THREE.Group();
  easelGroup.name = 'voxel-mosaic-easel';
  easelGroup.position.set(EASEL_POS.x, U, EASEL_POS.z);
  easelGroup.rotation.set(-0.1, 0.3, 0, 'YXZ');
  easelGroup.scale.setScalar(1.15);
  sculptEasel(pb);
  easelGroup.add(propFrom(pb, { name: 'easel-frame' }));
  const easelCanvas = createEaselCanvasTexture(initialMosaic);
  const easelPlaneGeo = new THREE.PlaneGeometry(2.5, 2.5);
  const easelPlaneMat = new THREE.MeshBasicMaterial({ map: easelCanvas.texture, toneMapped: false });
  const easelMesh = new THREE.Mesh(easelPlaneGeo, easelPlaneMat);
  easelMesh.name = 'easel-canvas';
  easelMesh.position.set(0, 2.0, 0.262);
  easelGroup.add(easelMesh);
  disposables.push(easelPlaneGeo, easelPlaneMat);
  rootGroup.add(easelGroup);

  // ===== 9) Beacon beam + the Frostcrystal Crown (hovers inside the Crown Vault until 5/5) =====
  const beamGeo = new THREE.CylinderGeometry(0.22, 0.5, 13, 8, 1, true);
  const beamMat = new THREE.MeshBasicMaterial({
    color: PAL.rose,
    transparent: true,
    opacity: 0.2,
    side: THREE.DoubleSide,
    depthWrite: false,
    // v3.0 Pillar 3 batch reclaim: a soft, depth-write-free light column does not need the
    // back-then-front double submission — both walls composite in one draw (1 batch, was 2).
    forceSinglePass: true,
  });
  // The existing column carries the ignition prism, with no extra transparent layers.
  beamMat.onBeforeCompile = shader => {
    shader.uniforms.uTime = voxelSharedUniforms.uTime;
    shader.vertexShader = 'varying vec2 vBeam;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>', '#include <begin_vertex>\n vBeam = uv;');
    shader.fragmentShader = 'varying vec2 vBeam; uniform float uTime;\n' + shader.fragmentShader.replace(
      '#include <color_fragment>', `#include <color_fragment>
        float wave = 6.28318 * (vBeam.x * 3.0 + vBeam.y - uTime * 0.65);
        vec3 prism = 0.56 + 0.44*cos(wave + vec3(0.0, 2.1, 4.2));
        diffuseColor.rgb = mix(diffuseColor.rgb, prism, smoothstep(0.40,0.66,opacity));`);
  };
  const beaconBeamRef = new THREE.Mesh(beamGeo, beamMat);
  beaconBeamRef.name = 'beacon-beam';
  beaconBeamRef.position.set(PLAZA.x, 11.2, PLAZA.z);
  disposables.push(beamGeo, beamMat);
  rootGroup.add(beaconBeamRef);

  const crownVaultY = (CV_VAULT_TOP + 1) * U;
  const crownBaseY = crownVaultY + 3.5; // unlocked hover height above the Vault dais
  const crownGroup = new THREE.Group();
  crownGroup.name = 'frostcrystal-crown';
  crownGroup.position.set(CV_VAULT_X * U, crownVaultY + 1.75, CV_VAULT_Z * U);
  crownGroup.scale.setScalar(0.72);
  crownGroup.userData.baseY = crownBaseY;
  sculptCrown(pb);
  crownGroup.add(propFrom(pb, { name: 'crown-mesh' }));
  rootGroup.add(crownGroup); // always visible: sealed under the crystal dome, it rises and spins at 5/5

  // ===== 10) Unlockable decor + interactive toys =====
  const decorGroups: Record<string, THREE.Group> = {};
  const toys: IslandToySpec[] = [];
  const makeDecor = (id: string): THREE.Group => {
    const g = new THREE.Group();
    g.name = `decor-${id}`;
    g.visible = false;
    decorGroups[id] = g;
    rootGroup.add(g);
    return g;
  };

  const lanterns = makeDecor('lanterns');
  const garlandPosts: number[] = [];
  let garlandsUp = false;
  sculptLanternGarlands(pb, garlandPosts);
  lanterns.add(propFrom(pb, { name: 'decor-lanterns-mesh' }));

  const auroraArch = makeDecor('aurora_arch');
  sculptAuroraArch(pb);
  auroraArch.add(propFrom(pb, { name: 'decor-aurora-arch-mesh' }));

  const fountain = makeDecor('wishing_fountain');
  fountain.position.y = FOUNTAIN.y * U; // seated on the always-present plinth
  sculptFountain(pb);
  fountain.add(propFrom(pb, { name: 'decor-fountain-mesh' }));
  const droplet = new THREE.Group();
  droplet.position.set(FOUNTAIN.x * U, 3.2, FOUNTAIN.z * U);
  droplet.userData.baseY = 3.2;
  sculptDroplet(pb);
  droplet.add(propFrom(pb, { name: 'decor-fountain-droplet' }));
  fountain.add(droplet);
  const fountainCollider = invisibleBox(2.8, 3.6, 2.8);
  fountainCollider.position.set(FOUNTAIN.x * U, 1.8, FOUNTAIN.z * U);
  fountainCollider.userData = { toyId: 'wishing_fountain' };
  fountain.add(fountainCollider);
  toys.push({
    id: 'wishing_fountain',
    kind: 'fountain',
    decorId: 'wishing_fountain',
    hitCollider: fountainCollider,
    anchor: new THREE.Vector3(FOUNTAIN.x * U, 3.0 + FOUNTAIN.y * U, FOUNTAIN.z * U),
    animParts: [droplet],
  });

  const snowmen = makeDecor('snowman_trio');
  const hats: THREE.Object3D[] = [];
  const hatSpecs: { x: number; y: number; z: number; kind: 0 | 1 | 2 }[] = [];
  for (const sm of SNOWMEN) {
    const { hatY } = sculptSnowman(pb, sm.x, sm.z, sm.kind);
    hatSpecs.push({ x: (sm.x + 2.5) * U, y: hatY * U, z: (sm.z + 2.5) * U, kind: sm.kind });
  }
  snowmen.add(propFrom(pb, { name: 'decor-snowmen-mesh' }));
  for (const hs of hatSpecs) {
    const hat = new THREE.Group();
    hat.position.set(hs.x, hs.y, hs.z);
    hat.userData.baseY = hs.y;
    sculptSnowmanHat(pb, hs.kind);
    hat.add(propFrom(pb, { name: `decor-snowman-hat-${hs.kind}`, origin: [U / 2, 0, U / 2] }));
    snowmen.add(hat);
    hats.push(hat);
  }
  const snowCollider = invisibleBox(3.8, 3.2, 3.8);
  snowCollider.position.set(-10.8, 1.6, -6.6);
  snowCollider.userData = { toyId: 'snowman_trio' };
  snowmen.add(snowCollider);
  toys.push({
    id: 'snowman_trio',
    kind: 'snowmen',
    decorId: 'snowman_trio',
    hitCollider: snowCollider,
    anchor: new THREE.Vector3(-10.8, 2.6, -6.6),
    animParts: hats,
  });

  const cocoaCollider = invisibleBox(2.6, 3.2, 1.8);
  cocoaCollider.position.set(COCOA.x * U, 1.6, COCOA.z * U);
  cocoaCollider.userData = { toyId: 'cocoa_cart' };
  rootGroup.add(cocoaCollider);
  const cocoaSteam = new THREE.Vector3(COCOA.x * U, 2.15, COCOA.z * U);
  toys.push({ id: 'cocoa_cart', kind: 'cocoa', decorId: null, hitCollider: cocoaCollider, anchor: cocoaSteam.clone(), animParts: [] });

  const mailCollider = invisibleBox(1.1, 2.4, 1.1);
  mailCollider.position.set((MAILBOX.x + 0.5) * U, 1.2, (MAILBOX.z + 0.5) * U);
  mailCollider.userData = { toyId: 'star_mailbox' };
  rootGroup.add(mailCollider);
  toys.push({
    id: 'star_mailbox',
    kind: 'mailbox',
    decorId: null,
    hitCollider: mailCollider,
    anchor: new THREE.Vector3((MAILBOX.x + 0.5) * U, 2.3, (MAILBOX.z + 0.5) * U),
    animParts: [],
  });

  // ===== 11) Four orbital satellite islets =====
  const lights: IslandLightSpec[] = [];
  const addLight = (
    parent: THREE.Object3D,
    x: number,
    y: number,
    z: number,
    color: number,
    day: number,
    night: number,
    distance: number,
    flicker: number,
    cozyKeep: boolean,
  ): void => {
    if (!ultra && !cozyKeep) return;
    const light = new THREE.PointLight(color, night, distance, 2);
    light.position.set(x, y, z);
    parent.add(light);
    lights.push({ light, day, night, flicker });
  };

  const satellites: SatelliteIsletSpec[] = [];
  const makeIslet = (
    id: string,
    pos: [number, number, number],
    sculpt: (c: SculptCtx) => void,
    bobAmp: number,
    bobSpeed: number,
    phase: number,
  ): THREE.Group => {
    const g = new THREE.Group();
    g.name = `islet-${id}`;
    g.position.set(pos[0], pos[1], pos[2]);
    const ib = new VoxelBuilder();
    sculpt(makeCtx(ib, ultra));
    g.add(propFrom(ib, { name: `islet-${id}-mesh` }));
    rootGroup.add(g);
    satellites.push({ id, group: g, basePos: g.position.clone(), bobAmp, bobSpeed, phase });
    return g;
  };
  // One islet floats in each of the four diagonal chasms, clear of every radial bridge and ring link
  const shrine = makeIslet('lantern-shrine', [-50, 6.0, -2.0], sculptIsletLanternShrine, 0.34, 0.62, 0);
  makeIslet('twin-spire', [50, 12.0, 2.0], sculptIsletTwinSpire, 0.42, 0.5, 1.7);
  makeIslet('telescope', [27, 14.0, -50.0], sculptIsletTelescope, 0.3, 0.56, 3.1);
  makeIslet('stepping-arch', [-27, 4.0, 50.0], sculptIsletSteppingArch, 0.38, 0.68, 4.6);

  // ===== 12) Purposeful point lights (9 here + the engine's beacon light = 10) =====
  addLight(rootGroup, cabinX, 3.0, cabinZ + 0.5, 0xffb060, 6, 32, 16, 0.2, true); // café hearth & lamp (lights the walk-in room)
  addLight(rootGroup, FORGE.x + 0.3, T_FORGE + 2.2, FORGE.z + 0.4, 0xff6a2a, 10, 70, 16, 0.35, true); // forge ember coals
  addLight(rootGroup, dialCenter.x, dialCenter.y, dialCenter.z + 1.4, 0xffe2a8, 0, 26, 12, 0, false); // backlit clockface
  addLight(rootGroup, TOWER.x + 4.6, T_TOWER + 2.0, TOWER.z + 3.4, 0xffb48f, 4, 45, 13, 0.12, true); // market lantern
  addLight(rootGroup, DOME.x, 2.8, DOME.z, 0xfff0b8, 6, 42, 13, 0, true); // conservatory glow
  addLight(rootGroup, EASEL_POS.x + 0.4, 2.9, EASEL_POS.z + 1.9, 0xffe9c4, 0, 18, 8, 0, false); // lantern-lit art easel
  addLight(rootGroup, QUARRY.x - 0.4, 2.6, QUARRY.z - 0.4, 0xc084fc, 3, 40, 13, 0, false); // ten-pillars
  addLight(shrine, 0, 1.5, 1.1, 0xffb48f, 4, 40, 11, 0.15, false); // shrine lantern
  addLight(rootGroup, TERRACE_CENTER.x, 2.6, TERRACE_CENTER.z - 6.2, 0xffd28a, 4, 34, 15, 0.08, false); // Pip's Yard North Gate & signpost lanterns

  // ===== 13) Landmark registry (ids + arena indices identical to Wave 1) =====
  pb.reset();
  sculptSpireGem(pb);
  const gemBoxes = pb.computeMergedBoxes();
  pb.reset();
  const gemGeo = buildPropGeometry(gemBoxes, { scale: 0.62, plainWhite: true });
  disposables.push(gemGeo);

  const landmarkDefs: {
    id: string;
    arenaIndex: number;
    label: string;
    shortLabel: string;
    icon: string;
    color: string;
    hex: number;
    pos: [number, number, number];
    box: [number, number, number, number, number, number];
    look: [number, number, number];
    az: number;
    dist: number;
  }[] = [
    {
      id: 'beacon',
      arenaIndex: 0,
      label: 'Co-Op Beacon Launchpad',
      shortLabel: 'Beacon',
      icon: '✨',
      color: '#f472b6',
      hex: PAL.rose,
      pos: [PLAZA.x, 6.6, PLAZA.z],
      box: [PLAZA.x, 2.6, PLAZA.z, 3.4, 5.4, 3.4],
      look: [PLAZA.x, 1.6, PLAZA.z],
      az: 0,
      dist: 21,
    },
    {
      id: 'anvil-forge',
      arenaIndex: 1,
      label: 'Crystal Anvil Forge',
      shortLabel: '1. Spelling',
      icon: '⚒️',
      color: '#c084fc',
      hex: PAL.crystal,
      // The station gem hovers over the crown of the Stadium band shell that shelters the Spark-Forge
      pos: [FORGE.x, T_FORGE + STADIUM_GEM_LIFT, FORGE.z + 0.2],
      box: [FORGE.x + 0.4, T_FORGE + 2.4, FORGE.z, 8, 5, 6.4],
      look: [FORGE.x + 0.5, T_FORGE + 2.6, FORGE.z - 0.4],
      az: 0.3,
      dist: 26,
    },
    {
      id: 'frost-clock',
      arenaIndex: 2,
      label: 'Frost-Clock & Market',
      shortLabel: '2. Time & Coins',
      icon: '🕰️',
      color: '#fbbf24',
      hex: PAL.gold,
      pos: [TOWER.x + 4.6, T_TOWER + 5.6, TOWER.z + 2.8],
      box: [TOWER.x + 2.1, T_TOWER + 7.8, TOWER.z + 1.2, 8.6, 15.8, 5.8],
      look: [TOWER.x + 1.4, T_TOWER + 5.8, TOWER.z + 1.0],
      az: 0.24,
      dist: 27,
    },
    {
      id: 'number-quarry',
      arenaIndex: 3,
      label: 'Number-Block Quarry',
      shortLabel: '3. Math Boss',
      icon: '⛏️',
      color: '#38bdf8',
      hex: PAL.iceCrystalDeep,
      pos: [QUARRY.x, 5.7, QUARRY.z - 0.6],
      box: [QUARRY.x, 2.2, QUARRY.z - 0.6, 7.4, 4.6, 6.6],
      look: [QUARRY.x, 1.4, QUARRY.z - 0.8],
      az: 0.42,
      dist: 19,
    },
    {
      id: 'insect-dome',
      arenaIndex: 4,
      label: 'Insect Snow-Dome',
      shortLabel: '4. Insects & Move',
      icon: '🦋',
      color: '#34d399',
      hex: 0x34d399,
      pos: [DOME.x, 6.9, DOME.z],
      box: [DOME.x, 2.3, DOME.z, 6, 4.8, 6],
      look: [DOME.x, 1.7, DOME.z],
      az: 0.38,
      dist: 18,
    },
    {
      id: 'cozy-cabin',
      arenaIndex: 5,
      label: 'Cozy Cabin Studio',
      shortLabel: '5. Read & Art',
      icon: '🎨',
      color: '#f472b6',
      hex: PAL.rose,
      // The station gem hovers over the café roof. The tap box wraps the roof only, so a click
      // inside the walk-in room never lands on the station by accident.
      pos: [cabinX, cafeRoofY + 5.0, cabinZ - 0.3],
      box: [cabinX, cafeRoofY + 1.5, cabinZ, 10.5, 3.0, 8.5],
      look: [cabinX + 1.6, 2.6, cabinZ + 0.6],
      az: 0.12,
      dist: 22,
    },
  ];

  const closeupCameraPos = new THREE.Vector3(10.5, 9.5, 19.5);
  const closeupCameraTarget = new THREE.Vector3(0.0, 0.8, 2.0);
  const spireGroups: { group: THREE.Group; x: number; z: number }[] = [];
  const landmarks: IslandLandmark[] = landmarkDefs.map((def) => {
    const spireMat = new THREE.MeshStandardMaterial({
      color: def.hex,
      emissive: def.hex,
      emissiveIntensity: 0.75,
      roughness: 0.2,
      metalness: 0.1,
    });
    disposables.push(spireMat);
    const spireGroup = new THREE.Group();
    spireGroup.position.set(def.pos[0], def.pos[1], def.pos[2]);
    const spireMesh = new THREE.Mesh(gemGeo, spireMat);
    spireMesh.name = `spire-${def.id}`;
    spireMesh.userData = { landmarkId: def.id, arenaIndex: def.arenaIndex };
    spireGroup.add(spireMesh);
    rootGroup.add(spireGroup);
    spireGroups.push({ group: spireGroup, x: def.pos[0], z: def.pos[2] });

    // Generous invisible landmark hitbox for forgiving taps on Fire tablets
    const hitCollider = invisibleBox(def.box[3], def.box[4], def.box[5]);
    hitCollider.position.set(def.box[0], def.box[1], def.box[2]);
    hitCollider.userData = { landmarkId: def.id, arenaIndex: def.arenaIndex };
    rootGroup.add(hitCollider);

    const target = new THREE.Vector3(def.look[0], def.look[1], def.look[2]);
    const el = 0.5;
    const camPos = new THREE.Vector3(
      target.x + Math.sin(def.az) * Math.cos(el) * def.dist,
      target.y + Math.sin(el) * def.dist,
      target.z + Math.cos(def.az) * Math.cos(el) * def.dist,
    );
    // The Launchpad beacon doubles as the plaza close-up: lagoon, footbridge, falls & strolling pets
    const closeUp = def.arenaIndex === 0;
    return {
      id: def.id,
      arenaIndex: def.arenaIndex,
      label: def.label,
      shortLabel: def.shortLabel,
      icon: def.icon,
      color: def.color,
      worldPos: new THREE.Vector3(def.pos[0], def.pos[1], def.pos[2]),
      cameraPos: closeUp ? closeupCameraPos.clone() : camPos,
      cameraTarget: closeUp ? closeupCameraTarget.clone() : target,
      spireEmissiveMeshRef: spireMesh,
      hitCollider,
    };
  });

  // ===== 14) Pet pads on verified flat footing =====
  const petPads: PetPadSpec[] = Object.entries(PET_PAD_NODES).map(([petId, nodeIdx], i) => ({
    id: `pad-${petId}`,
    petId,
    position: nodes[nodeIdx].clone().setY(Math.max(0, nodes[nodeIdx].y)),
    facingY: [0.28, -0.45, 0.5, -0.3, 0.2, 0.0][i] ?? 0,
  }));

  // ===== 15) Cascade + splash anchors for engine FX (the two mirrored rim spouts: Banana Lab & Firefly Forest) =====
  const cascades: WaterfallSpec[] = waterfalls.map((wf, i): WaterfallSpec => ({
    id: i === 0 ? 'cascade-se-lab' : 'cascade-sw-forest',
    topPos: new THREE.Vector3(wf.topPos.x - WATERFALLS[i].dx * 1.4, WATER_T0 + 0.1, wf.topPos.z - WATERFALLS[i].dz * 1.4),
    bottomPos: wf.topPos.clone(),
    width: 0.9,
    color: PAL.foam,
  }));
  const splashRings: THREE.Vector3[] = waterfalls.flatMap((wf, i) => [
    new THREE.Vector3(wf.topPos.x - WATERFALLS[i].dx * 1.2, WATER_T0 + 0.06, wf.topPos.z - WATERFALLS[i].dz * 1.2),
    new THREE.Vector3(wf.topPos.x - WATERFALLS[i].dx * 0.5, WATER_T0 + 0.06, wf.topPos.z - WATERFALLS[i].dz * 0.5),
    new THREE.Vector3(wf.topPos.x, WATER_T0 + 0.06, wf.topPos.z),
  ]);

  // ===== 15b) Bridge Gate Pedestals: one glowing homework gate per radial bridge at the Sanctuary rim =====
  const pedestals: BridgePedestalSpec[] = ARCH_BRIDGES.map((br, i): BridgePedestalSpec => {
    const site = pedestalSites[i];
    const collider = invisibleBox(2.4, 3.4, 2.4);
    collider.position.set(site.x, 1.7, site.z);
    collider.userData = { bridgePedestal: br.station, arenaIndex: br.station };
    rootGroup.add(collider);
    return {
      arenaIndex: br.station,
      label: `Unlock Bridge #${br.station} · ${BRIDGE_GATE_NAMES[i]}`,
      replayLabel: `Replay Bridge #${br.station} · ${BRIDGE_GATE_NAMES[i]}`,
      biomeName: bodyById(br.toIsland).name,
      position: new THREE.Vector3(site.x, 0, site.z),
      gem: new THREE.Vector3(site.x, 2.4, site.z),
      color: GATE_HUES[i],
      hitCollider: collider,
      bridgeStart: new THREE.Vector3(br.ax, br.ay, br.az),
      bridgeEnd: new THREE.Vector3(br.bx, br.by, br.bz),
    };
  });
  // Place Violet on the plaza side of the gem, a little toward the bridge.
  // Sample after erosion so a pier, tree or rim can never become the waiting spot.
  walkMap.isCrownBridge = (x, z) => spanAt(x, z) !== 0;
  for (const gate of pedestals) {
    const out = gate.bridgeEnd.clone().sub(gate.bridgeStart).setY(0).normalize();
    const side = new THREE.Vector3(out.z, 0, -out.x);
    for (const offset of [1.25, 0.75, 0, -0.75]) {
      const stand = gate.position.clone().addScaledVector(out, -1.5).addScaledVector(side, offset);
      stand.y = walkMap.height(stand.x, stand.z);
      if (stand.y <= -999 || walkMap.gateMaskAt(stand.x, stand.z)) continue;
      walkMap.gateSites.set(gate.arenaIndex, { pedestal: gate.position, stand });
      break;
    }
  }
  const playground: PlaygroundSpec = {
    pedestals,
    zones,
    buddies: BANANA_BUDDIES.map(([x, z]) => new THREE.Vector3(x, 0, z)),
    swarms: FIREFLY_SWARMS.map(([x, z]) => new THREE.Vector3(x, 1.3, z)),
    bell: new THREE.Vector3(PARADE_BELL.x, 2.4, PARADE_BELL.z),
    biomes: BIOME_ANCHORS,
  };

  // ===== 16) PASS 5A — Northward 5-Span Rainbow Bridge, Crown Vault lock, compact gem frost-sheaths & sky-beacons =====
  const progression = buildProgressionWorld({
    ultra,
    pb,
    rootGroup,
    landmarks,
    stationVeils: [
      { arenaIndex: 1, base: [FORGE.x, T_FORGE + STADIUM_GEM_LIFT, FORGE.z + 0.2], extent: [0.85, 1.25, 0.85] },
      { arenaIndex: 2, base: [TOWER.x + 4.6, T_TOWER + 5.6, TOWER.z + 2.8], extent: [0.85, 1.25, 0.85] },
      { arenaIndex: 3, base: [QUARRY.x, 5.7, QUARRY.z - 0.6], extent: [0.85, 1.25, 0.85] },
      { arenaIndex: 4, base: [DOME.x, 6.9, DOME.z], extent: [0.85, 1.25, 0.85] },
      { arenaIndex: 5, base: [cabinX, cafeRoofY + 5.0, cabinZ - 0.3], extent: [0.85, 1.25, 0.85] },
    ],
    disposables,
  });

  // Non-chunked distant prop meshes culled cleanly alongside spatial chunks during Explore Mode
  const distanceCullProps: DistanceCullProp[] = [
    { object: clockGroup, x: dialCenter.x, z: dialCenter.z, radius: 4.0 },
    { object: easelGroup, x: EASEL_POS.x, z: EASEL_POS.z, radius: 4.0 },
    { object: crownGroup, x: CV_VAULT_X * U, z: CV_VAULT_Z * U, radius: 6.0 },
    { object: beaconBeamRef, x: PLAZA.x, z: PLAZA.z, radius: 4.0 },
    ...spireGroups.map((s): DistanceCullProp => ({ object: s.group, x: s.x, z: s.z, radius: 3.0 })),
    ...satellites.map((sat): DistanceCullProp => ({
      object: sat.group,
      x: sat.basePos.x,
      z: sat.basePos.z,
      radius: 5.0,
    })),
    { object: lanterns, x: PLAZA.x, z: PLAZA.z + 4, radius: 14.0, respectUnlock: 'lanterns' },
    { object: auroraArch, x: 0, z: AURORA_ARCH_Z, radius: 7.0, respectUnlock: 'aurora_arch' },
    { object: fountain, x: FOUNTAIN.x * U, z: FOUNTAIN.z * U, radius: 4.0, respectUnlock: 'wishing_fountain' },
    { object: snowmen, x: -10.8, z: -6.6, radius: 5.0, respectUnlock: 'snowman_trio' },
  ];

  // Honest batch count: instanced buckets + every drawable prop mesh in the island group
  let propBatches = 0;
  rootGroup.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || (m as unknown as THREE.InstancedMesh).isInstancedMesh) return;
    const mat = m.material as THREE.Material;
    if (mat && mat.visible !== false) propBatches++;
  });

  return {
    group: rootGroup,
    heroMeshes: built.heroMeshes,
    microMeshes: built.microMeshes,
    landmarks,
    petPads,
    waterfalls,
    clockHands,
    easelCanvasRef: {
      canvas: easelCanvas.canvas,
      texture: easelCanvas.texture,
      mesh: easelMesh,
      updateFromGrid: easelCanvas.updateFromGrid,
    },
    crownGroup,
    beaconBeamRef,
    decorGroups,
    telemetry: {
      instanceCount: built.instanceCount,
      heroCount: built.heroCount,
      microCount: built.microCount,
      batchCount: built.batchCount + propBatches,
      pointLightCount: lights.length + 1, // + the engine-owned beacon light
    },
    dispose: () => {
      easelCanvas.texture.dispose();
      for (const m of built.materials) m.dispose();
      for (const d of disposables) d.dispose();
    },
    lod,
    satellites,
    interiors: INTERIOR_ZONES,
    choppables,
    setChoppableHidden: (id: number, hidden: boolean) => built.chunkController!.setTagHidden(id, hidden),
    toys,
    patrolGraph,
    walkMap,
    setGarlandPosts(visible) {
      if (visible === garlandsUp) return;
      garlandsUp = visible;
      walkMap.setObstacle(garlandPosts, visible);
    },
    chunkController: built.chunkController!,
    walkHeightAt,
    cascades,
    fx: {
      chimneySmoke: new THREE.Vector3(cafe.x0 + 1.0, cafeRoofY + 3.7, cafe.z0 + 0.5),
      forgeSparks: new THREE.Vector3(FORGE.x - 0.1, T_FORGE + 8.15, FORGE.z - 1.6),
      forgeHearth: new THREE.Vector3(FORGE.x + 0.3, T_FORGE + 1.9, FORGE.z + 0.4),
      cocoaSteam,
      fireflyCenter: new THREE.Vector3(DOME.x, 1.5, DOME.z),
      fireflyRadius: 1.9,
      splashRings,
      crownBaseY,
    },
    lights,
    voxelMaterials: built.materialsByKind,
    // Sky-Map (M) bird's-eye overview cleanly framing the whole 60° hex-star with zero overlapping pins
    heroCameraPos: new THREE.Vector3(12, 214, 206),
    heroCameraTarget: new THREE.Vector3(0, 0, 2),
    closeupCameraPos,
    closeupCameraTarget,
    anchors: ARCHIPELAGO_ANCHORS,
    distanceCullProps,
    progression,
    playground,
  };
}
