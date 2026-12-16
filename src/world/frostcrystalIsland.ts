import { WalkMap } from './violetWalk';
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
 * PURE-SCULPT MODULE #1 — FROSTCRYSTAL MULTI-ISLAND SKY-ARCHIPELAGO (TRACK A)
 *
 * Sweeping ~144u × 156u multi-island archipelago built from hollow-shell 1.0u terrain blocks
 * (surface + exposed cliff/keel faces only, zero hidden interior fill) paired with crisp 0.25u
 * hero voxels on landmarks, bridges, pines, geodes, furniture, and Violet + Pip.
 *
 *  - Central Sanctuary Island (0, 0): Arena 0 Aurora Pillar, Plaza Sky-Crate ring, Pip's Yard.
 *  - 5 Destination Islands (60u–66u out, connected by solid walkable lantern bridges & glide ledges):
 *      1. Anvil Forge Island (NE, y=4)
 *      2. Clocktower Market Island (NW, y=6 — highest overlook for long Crystal-Wing Glides)
 *      3. Number-Block Quarry Island (E, y=0 canyon floor / y=3..4 crystalline canyon rim)
 *      4. Firefly Snow-Dome Glade Island (SE, y=0 — sheltered pines, frozen pond & waterfall)
 *      5. Lakeside Cozy Cabin Island (SW, y=0 — warm cabin, easel, lakeside pond & waterfall)
 *  - Far North Crown Vault Island (0, -80, y=4): reached via the sweeping 5-Span Rainbow Bridge.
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
// MULTI-ISLAND SKY-ARCHIPELAGO ANCHORS (SINGLE SOURCE OF TRUTH)
// ---------------------------------------------------------------------------
const T_FORGE = 4;
const T_TOWER = 6;
const T_BRIDGEHEAD = 4;
const WATER_T0 = -0.25;
const KEEL_MAX_DEPTH = 22;

interface IslandBodySpec {
  readonly id: string;
  readonly arenaIndex: number | null;
  readonly name: string;
  readonly cx: number;
  readonly cz: number;
  readonly rx: number;
  readonly rz: number;
  readonly y: number;
  readonly keel: number;
}

const ISLAND_BODIES: readonly IslandBodySpec[] = [
  { id: 'sanctuary',     arenaIndex: 0,    name: 'Central Sanctuary',        cx: 0,   cz: 0,   rx: 19, rz: 25, y: 0,            keel: 14 },
  { id: 'anvil-forge',   arenaIndex: 1,    name: 'Anvil Forge Island',       cx: 44,  cz: -48, rx: 16, rz: 15, y: T_FORGE,      keel: 12 },
  { id: 'frost-clock',   arenaIndex: 2,    name: 'Clocktower Market Island', cx: -44, cz: -49, rx: 16, rz: 16, y: T_TOWER,      keel: 13 },
  { id: 'number-quarry', arenaIndex: 3,    name: 'Number-Block Quarry',      cx: 62,  cz: 2,   rx: 16, rz: 15, y: 0,            keel: 12 },
  { id: 'insect-dome',   arenaIndex: 4,    name: 'Firefly Snow-Dome Glade',  cx: 43,  cz: 50,  rx: 16, rz: 16, y: 0,            keel: 11 },
  { id: 'cozy-cabin',    arenaIndex: 5,    name: 'Lakeside Cozy Cabin',      cx: -48, cz: 45,  rx: 17, rz: 16, y: 0,            keel: 12 },
  { id: 'crown-vault',   arenaIndex: null, name: 'Far North Crown Vault',    cx: 0,   cz: -80, rx: 11, rz: 11, y: T_BRIDGEHEAD, keel: 11 },
] as const;

interface ArchBridgeSpec {
  readonly id: string;
  readonly toIsland: string;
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

const ARCH_BRIDGES: readonly ArchBridgeSpec[] = [
  { id: 'bridge-forge',      toIsland: 'anvil-forge',   ax: 13,  az: -13, ay: 0, bx: 35,  bz: -39, by: T_FORGE, arch: 0.75, width: 4.0, lanternColor: PAL.emberHot },
  { id: 'bridge-clocktower', toIsland: 'frost-clock',   ax: -13, az: -13, ay: 0, bx: -35, bz: -39, by: T_TOWER, arch: 0.75, width: 4.0, lanternColor: PAL.warmGlow },
  { id: 'bridge-quarry',     toIsland: 'number-quarry', ax: 16,  az: 1,   ay: 0, bx: 50,  bz: 2,   by: 0,       arch: 1.25, width: 4.0, lanternColor: PAL.crystalPale },
  { id: 'bridge-dome',       toIsland: 'insect-dome',   ax: 12,  az: 16,  ay: 0, bx: 35,  bz: 41,  by: 0,       arch: 1.25, width: 4.0, lanternColor: PAL.mint },
  { id: 'bridge-cabin',      toIsland: 'cozy-cabin',    ax: -12, az: 15,  ay: 0, bx: -38, bz: 36,  by: 0,       arch: 1.25, width: 4.0, lanternColor: PAL.roseLight },
] as const;

const PLAZA = { x: 0, z: -3, r: 5.0 };
const SPAWN = { x: 3.0, y: 0, z: 4.4 };
const FORGE = { x: 44, z: -50 };
const TOWER = { x: -47, z: -52 };
const QUARRY = { x: 62, z: 2 };
const DOME = { x: 46.5, z: 48.5 };
const EASEL_POS = { x: -42.5, z: 42.5 };
const FOUNTAIN_POS = { x: -11.0, z: 2.0 };
const PIPS_YARD_DECK = (BUILD_GRID_X * BLOCK_SIZE) / 2; // 6.0u half-width around TERRACE_CENTER

// Pond & waterfall anchors on SE Snow-Dome Glade and SW Lakeside Cozy Cabin islands
const POND_SE = { x: 38.0, z: 53.5, rx: 4.1, rz: 3.3 };
const POND_SW = { x: -41.0, z: 51.5, rx: 4.1, rz: 3.2 };
const STREAM_SE: Poly = [[39.0, 56.2], [41.5, 59.5], [43.0, 66.0]];
const STREAM_SW: Poly = [[-42.0, 54.0], [-43.5, 57.5], [-44.5, 63.0]];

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
    y: br.by,
    z: br.bz - uz * backOffset,
    dx: ux,
    dz: uz,
    color,
  };
}

// Elevated Crystal-Wing Glide Overlook ledges aligned directly with the descending Clocktower (y=6) & Forge (y=4) bridges
export const GLIDE_LEDGES: readonly GlideLedgeSpec[] = [
  makeBridgeGlideLedge('glide-clocktower', 'bridge-clocktower', 2.0, PAL.gold),
  makeBridgeGlideLedge('glide-forge', 'bridge-forge', 2.0, PAL.crystalPale),
] as const;

/** Exported single source of truth for every island, bridge, hub, and harvest anchor. */
export const ARCHIPELAGO_ANCHORS: ArchipelagoAnchors = {
  spawn: new THREE.Vector3(SPAWN.x, SPAWN.y, SPAWN.z),
  plaza: new THREE.Vector3(PLAZA.x, 0, PLAZA.z),
  pipsYard: TERRACE_CENTER.clone(),
  vault: new THREE.Vector3(0, T_BRIDGEHEAD + U, -80),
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
    // Three glowing canyon geodes & veins lining Number-Block Quarry Island!
    { x: QUARRY.x - 6.0, z: QUARRY.z - 5.5, kind: 'geode' },
    { x: QUARRY.x + 6.5, z: QUARRY.z - 4.5, kind: 'vein' },
    { x: QUARRY.x + 5.5, z: QUARRY.z + 5.5, kind: 'geode' },
  ],
};

const PATHS: Poly[] = [
  // Central Sanctuary spokes: Plaza -> Pip's Yard gate, Plaza -> Grand North Stairs, Plaza -> all 5 bridgeheads
  [[0, -11.0], [0, 9.25]],
  [[PLAZA.x, PLAZA.z], [13.0, -13.0]],
  [[PLAZA.x, PLAZA.z], [-13.0, -13.0]],
  [[PLAZA.x, PLAZA.z], [16.0, 1.0]],
  [[0, 7.5], [12.0, 16.0]],
  [[0, 7.5], [-12.0, 15.0]],
  [[-4.5, -1.0], [-10.0, 2.0]],
  // Anvil Forge Island walk (passes directly across the Forge Crystal-Wing Glide Ledge)
  [[35.0, -39.0], [GLIDE_LEDGES[1].x, GLIDE_LEDGES[1].z], [43.5, -45.5], [44.0, -49.0]],
  // Clocktower Market Island walk (passes directly across the Clocktower Crystal-Wing Glide Ledge)
  [[-35.0, -39.0], [GLIDE_LEDGES[0].x, GLIDE_LEDGES[0].z], [-44.5, -47.0], [-47.0, -49.5]],
  // Number-Block Quarry canyon entry walk
  [[50.0, 2.0], [58.5, 2.0]],
  // Firefly Snow-Dome Glade walk (dry path north-east of pond)
  [[35.0, 41.0], [41.0, 46.5], [43.5, 48.5]],
  // Lakeside Cozy Cabin walk
  [[-38.0, 36.0], [-43.5, 42.5], [-51.0, 44.5]],
];

/** Inside-positive outline field of island `b` (organic sculpted snow cliff edge). */
function islandField(x: number, z: number, b: IslandBodySpec): number {
  const dx = x - b.cx;
  const dz = z - b.cz;
  if (Math.abs(dx) > b.rx + 3 || Math.abs(dz) > b.rz + 3) return -99;
  const f = ell(x, z, b.cx, b.cz, b.rx, b.rz);
  const n = (vnoise2(x * 0.19 + b.cx * 0.13 + 11.3, z * 0.19 + b.cz * 0.17 + 7.9) - 0.5) * 1.45;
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

interface WaterHit {
  level: number;
  deep: number;
}

/** Water membership on SE Snow-Dome Glade & SW Cozy Cabin frozen ponds + rim outlets. */
function waterAt(x: number, z: number, grow: number): WaterHit | null {
  // SE Firefly Snow-Dome Glade frozen pond & rim outlet
  if (x > 26 && z > 36) {
    const lf =
      ell(x, z, POND_SE.x, POND_SE.z, POND_SE.rx, POND_SE.rz) +
      (vnoise2(x * 0.65 + 70.2, z * 0.65 + 90.6) - 0.5) * 0.45;
    if (lf > -grow) return { level: WATER_T0, deep: Math.min(2, Math.max(0, Math.floor(lf / 0.9))) };
    if (polyDist(x, z, STREAM_SE) < 0.75 + grow) return { level: WATER_T0, deep: 0 };
  }
  // SW Lakeside Cozy Cabin frozen pond & rim outlet
  if (x < -28 && z > 36) {
    const lf =
      ell(x, z, POND_SW.x, POND_SW.z, POND_SW.rx, POND_SW.rz) +
      (vnoise2(x * 0.65 + 19.4, z * 0.65 + 43.1) - 0.5) * 0.45;
    if (lf > -grow) return { level: WATER_T0, deep: Math.min(2, Math.max(0, Math.floor(lf / 0.9))) };
    if (polyDist(x, z, STREAM_SW) < 0.75 + grow) return { level: WATER_T0, deep: 0 };
  }
  return null;
}

const K_SNOW = 0;
const K_PATH = 1;
const K_PLAZA = 2;
const K_STAIR = 3;
const K_CURB = 4;
const K_QUARRY = 5;
const K_YARD = 6;
const K_BED = 7;
const K_BANK = 8;
const K_PARAPET = 9;
const K_PAD = 10;

function inRect(x: number, z: number, x0: number, x1: number, z0: number, z1: number): boolean {
  return x >= x0 && x < x1 && z >= z0 && z < z1;
}

/** Semicircular cobbled forecourt in front of the Cozy Cabin porch. */
function inForecourt(x: number, z: number): boolean {
  return z >= 42.0 && ell(x, z, -50.5, 44.5, 7.5, 4.2) > 0;
}

interface Surf {
  h: number;
  kind: number;
  water: number; // NaN when dry
  deep: number;
}

/** Analytic top surface (world units, integer 1.0u terrain elevations) for any archipelago column. */
function surfaceAt(x: number, z: number): Surf {
  const { body } = nearestIsland(x, z);
  if (!body) return { h: 0, kind: K_SNOW, water: NaN, deep: 0 };

  let h = body.y;
  let kind = K_SNOW;

  if (body.id === 'sanctuary') {
    // North Bridgehead plateau (y = 4) launching the 5-Span Rainbow Bridge due North
    if (inRect(x, z, -6.5, 6.5, -25.5, -18.5)) {
      h = T_BRIDGEHEAD;
      kind = Math.abs(x) < 3.5 ? K_PATH : K_SNOW;
    } else if (Math.max(Math.abs(x - TERRACE_CENTER.x), Math.abs(z - TERRACE_CENTER.z)) <= PIPS_YARD_DECK + 0.75) {
      h = 0;
      kind = K_PAD;
    } else if (Math.hypot(x - PLAZA.x, z - PLAZA.z) < PLAZA.r) {
      h = 0;
      kind = K_PLAZA;
    }
  } else if (body.id === 'anvil-forge') {
    if (ell(x, z, FORGE.x + 0.8, FORGE.z + 2.5, 6.0, 4.5) > 0) {
      kind = K_YARD;
    }
  } else if (body.id === 'frost-clock') {
    if (inRect(x, z, TOWER.x - 3.5, TOWER.x + 8.5, TOWER.z - 2.5, TOWER.z + 6.0)) {
      kind = K_PATH;
    }
  } else if (body.id === 'number-quarry') {
    // Crystalline quarry canyon: flat y = 0 excavation floor + open west mouth; y = 3..4 canyon rim walls on N/E/S
    const qr = Math.hypot(x - QUARRY.x, z - QUARRY.z);
    const inMouth = x < QUARRY.x - 4.0 && z > QUARRY.z - 4.5 && z < QUARRY.z + 4.5;
    if (qr < 9.5 || inMouth) {
      h = 0;
      kind = qr < 7.5 ? K_QUARRY : K_SNOW;
    } else {
      const rimDepth = qr - 9.5;
      h = rimDepth > 2.8 ? 4 : 3;
      kind = K_QUARRY;
    }
  } else if (body.id === 'insect-dome') {
    // Sheltered NE pine bluff (y = 2) overlooking the Snow-Dome & frozen pond
    if (ell(x, z, 50.5, 42.5, 5.5, 4.5) > 0 && Math.hypot(x - DOME.x, z - DOME.z) > 4.6) {
      h = 2;
    }
  } else if (body.id === 'cozy-cabin') {
    // Sheltered west snow-pine ridge behind the Cozy Cabin
    if (ell(x, z, -59.5, 41.0, 5.0, 6.5) > 0 && x < -55.5) {
      h = 2;
    } else if (inForecourt(x, z)) {
      kind = K_PATH;
    }
  } else if (body.id === 'crown-vault') {
    h = T_BRIDGEHEAD;
    kind = Math.hypot(x, z + 80) < 4.5 ? K_PLAZA : K_SNOW;
  }

  // Water bodies on SE Snow-Dome Glade & SW Cozy Cabin islands
  const w = waterAt(x, z, 0);
  if (w) {
    return { h: w.level, kind: K_BED, water: w.level, deep: w.deep };
  }
  const near = waterAt(x, z, 0.8);
  if (near && kind === K_SNOW && h === 0) {
    return { h: 0, kind: K_BANK, water: NaN, deep: 0 };
  }

  if (kind === K_SNOW) {
    for (let i = 0; i < PATHS.length; i++) {
      if (polyDist(x, z, PATHS[i]) < 1.15) {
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

function surfaceTopColor(kind: number, gx: number, gz: number, _h: number, deep: number, ultra: boolean): number {
  const x = (gx + 0.5) * U;
  const z = (gz + 0.5) * U;
  switch (kind) {
    case K_PATH: {
      if (!ultra) return PAL.cobble;
      return tone3(PAL.cobble, PAL.cobbleLight, PAL.cobbleDark, hash2(gx >> 2, gz >> 2));
    }
    case K_PAD:
      return PAL.cream;
    case K_PLAZA: {
      const r = Math.hypot(x - PLAZA.x, z - PLAZA.z);
      if (r > PLAZA.r - 1.1) return PAL.roseLight;
      if (!ultra) return PAL.cobble;
      return ((gx >> 2) + (gz >> 2)) % 2 === 0 ? PAL.cobble : PAL.cobbleLight;
    }
    case K_STAIR:
      return PAL.creamLight;
    case K_CURB:
      return PAL.creamDark;
    case K_PARAPET:
      return PAL.creamLight;
    case K_QUARRY: {
      if (!ultra) return PAL.slateLight;
      return ((gx >> 2) + (gz >> 2)) % 2 === 0 ? PAL.slateLight : PAL.slate;
    }
    case K_YARD: {
      if (!ultra) return PAL.yard;
      return ((gx >> 2) + (gz >> 2)) % 2 === 0 ? PAL.yard : PAL.yardDark;
    }
    case K_BED:
      return deep >= 2 ? PAL.bedDeep : deep === 1 ? PAL.bed : PAL.ice;
    case K_BANK:
      return hash2(Math.floor(x) + 77, Math.floor(z) + 33) > 0.5 ? PAL.ice : PAL.snow;
    default: {
      if (!ultra) return PAL.snow;
      const streak = Math.sin(x * 0.35 + z * 0.22 + vnoise2(x * 0.16, z * 0.16) * 3.2);
      return streak > 0.72 ? PAL.snowShade : PAL.snow;
    }
  }
}

function generateTerrain(lod: IslandLod, propSolid: (gx: number, gy: number, gz: number) => boolean): Terrain {
  const ultra = lod === 'ultra';
  // True 1.0u hollow-shell terrain blocks (4x fine 0.25u voxel pitch) across the ~148u archipelago
  const s = 4;
  const cu = s * U; // 1.0 world unit per terrain block
  const minI = -69;
  const maxI = 82;
  const minJ = -94;
  const maxJ = 70;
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
      let topC = Math.round(sf.h / cu);
      if (!Number.isNaN(sf.water)) {
        // Carve 1.0u pond basin; crisp 0.25u turquoise water slabs are sculpted directly in vb
        t.waterTop[idx] = 0;
        topC = -1;
      }
      const botC = Math.min(topC - 2, Math.floor((hit.body.y - keelDepth(x, z, hit.edge, hit.body, ultra)) / cu));
      t.exists[idx] = 1;
      t.top[idx] = topC;
      t.bot[idx] = botC;
      t.kind[idx] = sf.kind;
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

      const emitCell = (k: number): void => {
        const depth = T - 1 - k;
        const gyF = k * s;
        if (depth === 0) {
          const col = surfaceTopColor(kind, gxF, gzF, surfH[idx], deepArr[idx], ultra);
          const hero = kind === K_PATH || kind === K_PLAZA || kind === K_STAIR || kind === K_CURB || kind === K_YARD;
          emit(ci, k, cj, col, hero ? MH : MI, true);
          return;
        }
        if (kind === K_QUARRY && k >= 0) {
          if (k === 1) {
            emit(ci, k, cj, (ci + cj) % 2 === 0 ? PAL.crystal : PAL.crystalPale, CRM, false);
          } else {
            emit(ci, k, cj, k % 2 === 0 ? PAL.slate : PAL.slateDark, MI, true);
          }
          return;
        }
        if (kind === K_BED && depth <= 1) {
          emit(ci, k, cj, PAL.bed, MI, true);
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
  const th = (cedar ? 4 : 5) + size;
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
// LANDMARK 5 — COZY CABIN (static shell + dollhouse interior) & SLIDING ROOF
// ---------------------------------------------------------------------------
const CABIN = { x0: -215, x1: -193, z0: 151, z1: 169, wallTop: 13 };

function sculptCabin(ctx: SculptCtx): void {
  const { vb } = ctx;
  const { x0, x1, z0, z1, wallTop } = CABIN;
  const X = (n: number): number => x0 + n;

  // Stone footing + plank floor
  vb.fillGrid(x0 - 1, 0, z0 - 1, x1 + 1, 1, z1 + 1, PAL.cobbleDark, MS);
  for (let gz = z0 + 1; gz < z1 - 1; gz++) {
    vb.fillGrid(x0 + 1, 0, gz, x1 - 1, 1, gz + 1, (gz >> 1) % 2 === 0 ? PAL.plank : PAL.timberLight, MI);
  }
  // Log walls: alternating courses, dark corner posts, a dark sill log and wall plate
  for (let gx = x0; gx < x1; gx++) {
    for (let gz = z0; gz < z1; gz++) {
      const ex = gx === x0 || gx === x1 - 1;
      const ez = gz === z0 || gz === z1 - 1;
      if (!ex && !ez) continue;
      for (let gy = 1; gy < wallTop; gy++) {
        const corner = ex && ez;
        const col = corner || gy === wallTop - 1 || gy === 1 ? PAL.timberDark : gy % 2 === 0 ? PAL.timber : PAL.timberLight;
        vb.setCell(gx, gy, gz, col, MI);
      }
    }
  }
  // Protruding log ends at the four corners (crisp notched-timber silhouette)
  for (const [px, pz, dx, dz] of [[x0, z1 - 1, -1, 0], [x1 - 1, z1 - 1, 1, 0], [x0, z0, -1, 0], [x1 - 1, z0, 1, 0]] as [number, number, number, number][]) {
    for (let gy = 2; gy < wallTop; gy += 2) vb.setCell(px + dx, gy, pz + dz, PAL.timberLight, MI);
  }
  // Front door (tall generous storybook doorway relative to Chibi Violet!) + cased windows
  vb.fillGrid(X(8), 1, z1 - 1, X(13), 11, z1, PAL.timberDark, MI);
  vb.fillGrid(X(9), 1, z1 - 1, X(12), 10, z1, 0x8f5a3a, MI);
  vb.fillGrid(X(10), 6, z1 - 1, X(11), 8, z1, PAL.warmGlow, EM);
  vb.fillGrid(X(7), 1, z1, X(8), 11, z1 + 1, PAL.timberDark, MI); // proud door jambs + lintel
  vb.fillGrid(X(13), 1, z1, X(14), 11, z1 + 1, PAL.timberDark, MI);
  vb.fillGrid(X(7), 11, z1, X(14), 12, z1 + 1, PAL.timberDark, MI);
  vb.setCell(X(11), 5, z1, PAL.gold, GDM);
  casedWindow(vb, 'z', z1 - 1, 1, X(1), 4, 5, 5);
  casedWindow(vb, 'z', z1 - 1, 1, X(15), 4, 5, 5);
  casedWindow(vb, 'x', x1 - 1, 1, z0 + 6, 4, 5, 5);
  casedWindow(vb, 'x', x0, -1, z0 + 6, 4, 5, 5);

  // --- Dollhouse interior (revealed by the roof cutaway) ---
  // Stone fireplace with crackling amber coals
  vb.fillGrid(X(7), 1, z0 + 1, X(15), 7, z0 + 3, PAL.creamDark, MS);
  vb.fillGrid(X(7), 6, z0 + 1, X(15), 7, z0 + 3, PAL.cream, MS);
  vb.fillGrid(X(9), 1, z0 + 1, X(13), 4, z0 + 3, PAL.indigoDark, MI);
  for (let gx = X(9); gx < X(13); gx++) {
    vb.setCell(gx, 1, z0 + 1, (gx & 1) === 0 ? PAL.emberHot : PAL.ember, EM);
    vb.setCell(gx, 1, z0 + 2, (gx & 1) === 0 ? PAL.ember : PAL.emberDeep, EM);
  }
  vb.setCell(X(10), 2, z0 + 1, PAL.emberHot, EM);
  vb.setCell(X(11), 2, z0 + 1, PAL.ember, EM);
  vb.fillGrid(X(6), 7, z0 + 1, X(16), 8, z0 + 4, PAL.timberDark, MI); // mantle
  vb.setCell(X(7), 6, z0 + 3, PAL.rose, MI); // tiny stockings
  vb.setCell(X(14), 6, z0 + 3, PAL.crystalPale, MI);
  vb.fillGrid(X(10), 8, z0 + 1, X(12), 9, z0 + 2, PAL.gold, GDM); // mantle clock
  // Purple-and-pink woven rug
  for (let gx = X(5); gx < X(17); gx++) {
    for (let gz = z0 + 5; gz < z0 + 12; gz++) {
      const border = gx === X(5) || gx === X(16) || gz === z0 + 5 || gz === z0 + 11;
      const stripe = [PAL.crystalPale, PAL.roseLight, PAL.crystal, PAL.roseLight][(gz - z0) % 4];
      vb.setCell(gx, 1, gz, border ? PAL.rose : stripe, MI);
    }
  }
  // Miniature bookshelf with colourful books
  const books = [PAL.rose, PAL.crystal, PAL.iceCrystal, PAL.gold, PAL.mint, PAL.berry];
  vb.fillGrid(x0 + 1, 1, z0 + 2, x0 + 3, 9, z0 + 9, PAL.timberDark, MI);
  for (let gz = z0 + 3; gz < z0 + 8; gz++) {
    vb.fillGrid(x0 + 2, 2, gz, x0 + 3, 4, gz + 1, books[(gz - z0) % 6], MI);
    vb.fillGrid(x0 + 2, 5, gz, x0 + 3, 7, gz + 1, books[(gz - z0 + 3) % 6], MI);
  }
  vb.fillGrid(x0 + 2, 4, z0 + 3, x0 + 3, 5, z0 + 8, PAL.timber, MI);
  vb.fillGrid(x0 + 2, 7, z0 + 3, x0 + 3, 8, z0 + 8, PAL.timber, MI);
  // Tiny cocoa table with two mugs (by the front-west window)
  vb.fillGrid(X(3), 1, z0 + 13, X(4), 3, z0 + 14, PAL.timberDark, MI);
  vb.fillGrid(X(2), 3, z0 + 12, X(5), 4, z0 + 15, PAL.plank, MI);
  vb.setCell(X(2), 4, z0 + 12, 0xf9a8d4, MI);
  vb.setCell(X(4), 4, z0 + 14, 0xf9a8d4, MI);
  // Plush pet bed under the east window
  vb.fillGrid(X(16), 1, z0 + 7, X(21), 2, z0 + 11, PAL.rose, MI);
  vb.fillGrid(X(17), 1, z0 + 8, X(20), 2, z0 + 10, PAL.crystalPale, MI);
  vb.fillGrid(X(16), 2, z0 + 7, X(21), 3, z0 + 8, PAL.roseLight, MI);

  // --- Chapter Trophy Shelf beside the hearth: a stepped display (open to the dollhouse cutaway)
  //     with one keepsake per finished chapter and empty stands waiting for the rest of the year ---
  const sx = X(16);
  vb.fillGrid(sx, 1, z0 + 1, sx + 5, 10, z0 + 2, PAL.plank, MI); // pale backboard
  vb.fillGrid(sx, 1, z0 + 2, sx + 5, 4, z0 + 5, PAL.timberDark, MI); // lower cabinet
  vb.fillGrid(sx, 4, z0 + 2, sx + 5, 5, z0 + 5, PAL.timberLight, MI);
  vb.fillGrid(sx, 3, z0 + 4, sx + 5, 4, z0 + 5, PAL.gold, GDM); // brass trim line
  vb.fillGrid(sx, 7, z0 + 2, sx + 5, 8, z0 + 3, PAL.timber, MI); // upper shelf
  vb.setCell(sx, 6, z0 + 2, PAL.timberDark, MI); // shelf brackets
  vb.setCell(sx + 4, 6, z0 + 2, PAL.timberDark, MI);
  // Lower display: Chapter 1 golden star cup, an amethyst gem trophy and a rose ribbon medal
  vb.fillGrid(sx, 5, z0 + 3, sx + 1, 7, z0 + 4, PAL.gold, GDM);
  vb.setCell(sx, 7, z0 + 3, 0xfff1b8, EM);
  vb.setCell(sx + 2, 5, z0 + 3, PAL.creamDark, MI);
  vb.setCell(sx + 2, 6, z0 + 3, PAL.crystal, CRM);
  vb.setCell(sx + 2, 7, z0 + 3, PAL.crystalPale, EM);
  vb.setCell(sx + 4, 5, z0 + 3, PAL.rose, MI);
  vb.setCell(sx + 4, 6, z0 + 3, PAL.goldPale, EM);
  // Upper shelf: a frost-blue crystal cup, plus two empty stands for future chapters
  vb.setCell(sx + 1, 8, z0 + 2, PAL.iceCrystal, CRM);
  vb.setCell(sx + 1, 9, z0 + 2, 0xcfefff, EM);
  vb.setCell(sx + 3, 8, z0 + 2, PAL.creamDark, MI);
  vb.setCell(sx + 4, 5, z0 + 4, PAL.creamDark, MI);

  // --- Curling stone chimney up the back gable ---
  for (let gy = 0; gy < 30; gy++) {
    const jog = gy >= 20 ? 1 : 0;
    for (let gx = X(9) + jog; gx < X(13) + jog; gx++) {
      for (let gz = z0 - 3; gz < z0; gz++) {
        const h = ctx.ultra ? hash3((gx + (gy & 1)) >> 1, gy, gz) : 0;
        vb.setCell(gx, gy, gz, tone3(PAL.cobble, PAL.cream, PAL.cobbleDark, h), MS);
      }
    }
  }
  vb.fillGrid(X(9), 30, z0 - 4, X(15), 31, z0 + 1, PAL.creamDark, MS);
  vb.fillGrid(X(10), 31, z0 - 4, X(12), 32, z0 - 2, PAL.snow, MI);
  vb.fillGrid(X(11), 31, z0 - 2, X(13), 32, z0 - 1, PAL.indigoDark, MI);

  // --- Front porch: deck, posts, rails, firewood under the eaves, a warm bracket lantern ---
  for (let gx = x0; gx < x1; gx++) {
    vb.fillGrid(gx, 0, z1, gx + 1, 1, z1 + 4, ((gx - x0) >> 1) % 2 === 0 ? PAL.plank : PAL.timberLight, MI);
  }
  for (const px of [x0, x1 - 1]) {
    vb.fillGrid(px, 1, z1 + 3, px + 1, 14, z1 + 4, PAL.timberDark, MI);
    vb.fillGrid(px, 3, z1, px + 1, 4, z1 + 3, PAL.timber, MI); // side rail
    vb.fillGrid(px, 1, z1 + 1, px + 1, 3, z1 + 2, PAL.timber, MI);
  }
  for (let gx = x0 + 1; gx < x0 + 5; gx++) {
    for (let gy = 1; gy < 3; gy++) {
      const end = (gx + gy) % 2 === 0;
      vb.fillGrid(gx, gy, z1 + 2, gx + 1, gy + 1, z1 + 4, end ? PAL.timberLight : PAL.timber, MI);
      vb.setCell(gx, gy, z1 + 3, end ? PAL.plank : PAL.timberLight, MI);
    }
  }
  vb.setCell(X(14), 10, z1 + 1, PAL.timberDark, MI); // bracket lantern beside the door
  vb.setCell(X(14), 9, z1 + 1, PAL.warmGlow, EM);
  planter(ctx, x0 + 1, 0, z1 + 5, 6, true, [PAL.rose, PAL.roseLight, PAL.crystalPale]);
  planter(ctx, x1 - 7, 0, z1 + 5, 6, true, [PAL.crystalPale, PAL.rose, PAL.goldPale]);

  // --- Firewood nook: lean-to on the west wall ---
  const nx = x0 - 5;
  for (let gz = z0 + 6; gz < z0 + 11; gz++) {
    for (let gy = 0; gy < 4; gy++) {
      vb.fillGrid(nx + 1, gy, gz, nx + 5, gy + 1, gz + 1, (gy + gz) % 2 === 0 ? PAL.timberLight : PAL.timber, MI);
      vb.setCell(nx + 1, gy, gz, (gy + gz) % 2 === 0 ? PAL.plank : PAL.timberLight, MI);
    }
  }
  vb.fillGrid(nx, 0, z0 + 5, nx + 1, 5, z0 + 6, PAL.timberDark, MI);
  vb.fillGrid(nx, 0, z0 + 11, nx + 1, 5, z0 + 12, PAL.timberDark, MI);
  vb.fillGrid(nx - 1, 5, z0 + 4, nx + 2, 6, z0 + 13, PAL.shingleDark, MI);
  vb.fillGrid(nx + 2, 6, z0 + 4, nx + 5, 7, z0 + 13, PAL.shingle, MI);
  vb.fillGrid(nx - 1, 6, z0 + 4, nx + 2, 7, z0 + 13, PAL.snow, MI);
  vb.fillGrid(nx + 2, 7, z0 + 4, nx + 4, 8, z0 + 13, PAL.snow, MI);
}

/** Steep lavender-shingle gable roof, built in its own builder so it can slide as one mesh. */
function sculptCabinRoof(vb: VoxelBuilder, ultra: boolean): void {
  const { x0, x1, z0, z1, wallTop } = CABIN;
  const rx0 = x0 - 2;
  const rx1 = x1 + 2;
  const rz0 = z0 - 1;
  const rz1 = z1 + 5;
  const dOf = (gx: number): number => Math.min(gx - rx0, rx1 - 1 - gx);
  const maxD = Math.floor((rx1 - rx0 - 1) / 2);
  for (let gx = rx0; gx < rx1; gx++) {
    const d = dOf(gx);
    const ry = wallTop - 1 + d;
    const west = gx < (rx0 + rx1) / 2;
    for (let gz = rz0; gz < rz1; gz++) {
      // Layered shingles: alternating courses with a staggered run of pale tiles in each one
      const course = d % 2 === 0 ? PAL.shingle : PAL.shingleDark;
      const pale = ultra && ((gz + (d & 1) * 2) >> 1) % 3 === 0 && d % 2 === 0;
      const fascia = gz === rz1 - 1 || gz === rz0;
      vb.setCell(gx, ry, gz, fascia ? PAL.timberDark : d % 2 === 0 ? PAL.shingleDark : 0x6a5ab4, MI);
      vb.setCell(gx, ry + 1, gz, fascia ? PAL.timber : pale ? PAL.shingleLight : course, MI);
      // Sculpted snow: a deep ridge blanket, long drifts banked along the eaves, bare shingle between
      const drift = vnoise2(gz * 0.21 + (west ? 3.5 : 23.5), 4.5);
      const patch = vnoise2(gz * 0.33 + 9.5, d * 0.7 + (west ? 0 : 20)) > 0.6;
      if (d >= 8 || (d <= 2 && drift > 0.36 + d * 0.1) || (d > 2 && d < 8 && patch && d >= 6)) {
        vb.setCell(gx, ry + 2, gz, PAL.snow, MI);
      }
      if (d <= 1 && drift > 0.6) vb.setCell(gx, ry + 3, gz, PAL.snow, MI);
      if (d === maxD) vb.setCell(gx, ry + 3, gz, PAL.snow, MI);
    }
    // Icicle fringe along the eaves
    if (d === 0) {
      for (let gz = rz0 + 1; gz < rz1; gz += 3) {
        vb.setCell(gx, ry - 1, gz, PAL.ice, MI);
        if ((gz / 3) % 2 < 1) vb.setCell(gx, ry - 2, gz, PAL.iceDeep, MI);
      }
    }
  }
  // Plaster gables with crisp timber framing (front gable sits back under the porch eave)
  for (const gz of [z1 - 1, z0]) {
    for (let gx = x0; gx < x1; gx++) {
      const top = wallTop - 1 + dOf(gx);
      for (let gy = wallTop; gy < top; gy++) {
        const king = gx === x0 + 10 || gx === x0 + 11;
        const brace = gy - wallTop === Math.abs(gx - x0 - 10.5) - 6.5 + 4; // rising struts either side of the king post
        const frame = gy === wallTop || king || gy === top - 1 || brace;
        vb.setCell(gx, gy, gz, frame ? PAL.timberDark : PAL.plaster, MI);
      }
    }
  }
  // Round attic window glowing in the front gable
  vb.fillGrid(x0 + 9, wallTop + 3, z1 - 1, x0 + 13, wallTop + 7, z1, PAL.timberDark, MI);
  vb.fillGrid(x0 + 10, wallTop + 4, z1 - 1, x0 + 12, wallTop + 6, z1, PAL.warmGlow, EM);
  vb.fillGrid(x0 + 9, wallTop + 3, z1, x0 + 13, wallTop + 4, z1 + 1, PAL.plank, MI); // attic sill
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

const GRAND_STAIRS = { x0: -2.5, x1: 2.5, walkX0: -2.0, walkX1: 2.0, z0: -19.0, z1: -11.0 };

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
  crystalLantern(vb, gx0, 0, gz1 - 1, 4, PAL.warmGlow);
  crystalLantern(vb, gx1 - 1, 0, gz1 - 1, 4, PAL.warmGlow);
  crystalLantern(vb, gx0, G(T_BRIDGEHEAD), gz0 + 1, 4, PAL.roseLight);
  crystalLantern(vb, gx1 - 1, G(T_BRIDGEHEAD), gz0 + 1, 4, PAL.roseLight);
}

/** Exact analytic deck height of any of the 5 permanent archipelago bridges (matches sculpted voxels to 0.00u). */
function archBridgeHeightAt(x: number, z: number): number {
  let best = -999;
  for (let i = 0; i < ARCH_BRIDGES.length; i++) {
    const b = ARCH_BRIDGES[i];
    const dx = b.bx - b.ax;
    const dz = b.bz - b.az;
    const len = Math.hypot(dx, dz);
    const ux = dx / len;
    const uz = dz / len;
    const rx = x - b.ax;
    const rz = z - b.az;
    const proj = rx * ux + rz * uz;
    if (proj < -0.5 || proj > len + 0.5) continue;
    const perp = Math.abs(-rx * uz + rz * ux);
    const halfDeck = b.width * 0.5 - U; // 1.75u walkable half-width (3.5u clear interior!)
    if (perp > halfDeck) continue;
    const t = clamp(proj / len, 0, 1);
    const rawY = b.ay + (b.by - b.ay) * t + b.arch * Math.sin(t * Math.PI);
    const h = Math.round(rawY / U) * U;
    if (h > best) best = h;
  }
  return best;
}

/**
 * Sculpts one solid, walkable lantern-lined stone-and-timber sky bridge between two islands.
 * Iterates every 0.25u fine cell in the bridge's AABB so diagonal spans have zero holes.
 */
function sculptArchipelagoBridge(ctx: SculptCtx, b: ArchBridgeSpec): void {
  const { vb } = ctx;
  const dx = b.bx - b.ax;
  const dz = b.bz - b.az;
  const len = Math.hypot(dx, dz);
  const ux = dx / len;
  const uz = dz / len;
  const pad = b.width * 0.5 + 1.0;
  const minGx = Math.floor((Math.min(b.ax, b.bx) - pad) / U);
  const maxGx = Math.ceil((Math.max(b.ax, b.bx) + pad) / U);
  const minGz = Math.floor((Math.min(b.az, b.bz) - pad) / U);
  const maxGz = Math.ceil((Math.max(b.az, b.bz) + pad) / U);
  const halfTotal = b.width * 0.5;
  const halfDeck = halfTotal - U;

  for (let gz = minGz; gz <= maxGz; gz++) {
    const wz = (gz + 0.5) * U;
    for (let gx = minGx; gx <= maxGx; gx++) {
      const wx = (gx + 0.5) * U;
      const rx = wx - b.ax;
      const rz = wz - b.az;
      const proj = rx * ux + rz * uz;
      if (proj < -0.5 || proj > len + 0.5) continue;
      const perp = Math.abs(-rx * uz + rz * ux);
      if (perp > halfTotal) continue;
      const t = clamp(proj / len, 0, 1);
      const rawY = b.ay + (b.by - b.ay) * t + b.arch * Math.sin(t * Math.PI);
      const topCell = Math.round(rawY / U) - 1;
      const edge = perp > halfDeck;
      const plankBand = Math.floor(proj / 0.5) & 1;

      // Deck course (top face at (topCell + 1) * U == archBridgeHeightAt)
      if (edge) {
        vb.setCell(gx, topCell, gz, PAL.creamDark, MS);
        vb.setCell(gx, topCell + 1, gz, plankBand === 0 ? PAL.creamLight : PAL.cream, MS);
      } else {
        const centerGuide = perp < 0.28;
        const deckCol = centerGuide
          ? PAL.crystalPale
          : plankBand === 0
            ? PAL.plank
            : PAL.timberLight;
        vb.setCell(gx, topCell, gz, deckCol, centerGuide ? CRM : MH);
      }

      // Stone soffit arch underneath (deeper near bridgeheads, light mid-span)
      const endT = Math.min(t, 1 - t);
      const soffit = endT < 0.14 ? 3 : endT < 0.28 ? 2 : 1;
      for (let d = 1; d <= soffit; d++) {
        if (d > 1 && !edge && perp < halfDeck - 0.5) continue;
        vb.setCell(gx, topCell - d, gz, d === 1 ? PAL.slateLight : PAL.slateDark, MS);
      }
    }
  }

  // Warm frost-stone lantern posts spaced evenly along both outer kerbs (clear of walkable interior)
  const postCount = Math.max(3, Math.round(len / 7.5));
  for (let p = 1; p < postCount; p++) {
    const t = p / postCount;
    const rawY = b.ay + (b.by - b.ay) * t + b.arch * Math.sin(t * Math.PI);
    const baseY = Math.round(rawY / U);
    const cx = b.ax + dx * t;
    const cz = b.az + dz * t;
    for (const side of [-1, 1]) {
      const lx = cx - uz * (halfTotal + 0.1) * side;
      const lz = cz + ux * (halfTotal + 0.1) * side;
      crystalLantern(vb, G(lx), baseY, G(lz), 3, b.lanternColor);
    }
  }
}

/** Elevated Crystal-Wing Glide Overlook platforms on Clocktower (y=6) & Forge (y=4) rims. */
function sculptGlideLedges(ctx: SculptCtx): void {
  const { vb } = ctx;
  for (const ledge of GLIDE_LEDGES) {
    const cx = G(ledge.x);
    const cy = G(ledge.y);
    const cz = G(ledge.z);
    // Frosted stone takeoff apron with glowing crystal runway chevrons
    octDisc(vb, cx, cz, cy - 1, 7, (dx, dz) => {
      const r = Math.hypot(dx, dz);
      if (r > 5.5) return PAL.creamDark;
      return (Math.floor(dx + dz) & 1) === 0 ? PAL.creamLight : PAL.cobbleLight;
    }, MH);
    // Glowing takeoff chevron line pointing out across the sky bridge
    for (let k = -2; k <= 3; k++) {
      const gx = cx + Math.round(ledge.dx * k * 1.4);
      const gz = cz + Math.round(ledge.dz * k * 1.4);
      vb.setCell(gx, cy - 1, gz, ledge.color, EMH);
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

/** Crisp 0.25u turquoise frozen pond surfaces & short crystalline cascades on SE & SW islands. */
function sculptPonds(ctx: SculptCtx): void {
  const { vb } = ctx;
  const wy = G(WATER_T0) - 1; // top face at -0.25u
  const fillPondZone = (minX: number, maxX: number, minZ: number, maxZ: number) => {
    for (let gz = G(minZ); gz <= G(maxZ); gz++) {
      const z = (gz + 0.5) * U;
      for (let gx = G(minX); gx <= G(maxX); gx++) {
        const x = (gx + 0.5) * U;
        if (outlineField(x, z) <= 0) continue;
        const w = waterAt(x, z, 0);
        if (!w) continue;
        const col = w.deep >= 2 ? PAL.waterDeep : w.deep === 1 ? PAL.water : PAL.water;
        vb.setCell(gx, wy, gz, col, WT);
      }
    }
  };
  fillPondZone(32, 46, 48, 66);
  fillPondZone(-47, -35, 47, 63);

  // Short stepped crystal cascades tumbling from the sheltered NE glade bluff into the SE pond
  for (let step = 0; step < 8; step++) {
    const sx = G(44.5 - step * 0.45);
    const sz = G(46.0 + step * 0.55);
    const sy = Math.max(wy, G(2.0 - step * 0.28));
    vb.fillGrid(sx - 1, sy, sz - 1, sx + 2, sy + 1, sz + 2, step % 2 === 0 ? PAL.foam : PAL.water, WT);
  }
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

const COCOA = { x: G(-56.25), z: G(45.25) }; // grid centre of Hot Cocoa Cart on Cozy Cabin Island
const MAILBOX = { x: G(-49.0), z: G(47.0) }; // Star Mailbox on Cozy Cabin forecourt
const FOUNTAIN = { x: G(FOUNTAIN_POS.x), z: G(FOUNTAIN_POS.z), y: 2 };

/** Slim frost-stone lantern: a slender post carrying a tall glowing crystal under an amethyst-and-snow cap. */
function crystalLantern(vb: VoxelBuilder, x: number, y: number, z: number, height: number, glow: number): void {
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
  crystalLantern(vb, ex - 10, 0, ez + 2, 4, PAL.warmGlow);
  crystalLantern(vb, ex + 9, 0, ez + 2, 4, PAL.warmGlow);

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
  { x: -30, y: -12, z: 18,  r: 3.6, depth: 9.0, topper: 'pine' },
  { x: 32,  y: -14, z: -18, r: 3.4, depth: 8.5, topper: 'pine' },
  { x: 24,  y: -16, z: 28,  r: 3.0, depth: 7.5, topper: 'crystal' },
  { x: -28, y: -10, z: -32, r: 2.8, depth: 7.0, topper: 'crystal' },
  { x: 46,  y: -15, z: -18, r: 3.0, depth: 7.5, topper: 'pine' },
  { x: -24, y: -14, z: -64, r: 2.8, depth: 7.0, topper: 'crystal' },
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

function isCalmSnow(x: number, z: number, radius: number): boolean {
  const c = surfaceAt(x, z);
  if (c.kind !== K_SNOW || !Number.isNaN(c.water)) return false;
  if (outlineField(x, z) < 1.8) return false;
  for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as [number, number][]) {
    const n = surfaceAt(x + dx * radius, z + dz * radius);
    if (Math.abs(n.h - c.h) > 0.25 || n.kind !== K_SNOW || !Number.isNaN(n.water)) return false;
  }
  return waterAt(x, z, 1.4) === null;
}

function treeAllowed(x: number, z: number): boolean {
  // Keep Pip's Yard, Plaza, Spawn, Grand North Stairs, Vault Island & every landmark clear of trees
  if (z < -68) return false; // Far North Crown Vault Island stays open to the sky
  if (Math.max(Math.abs(x - TERRACE_CENTER.x), Math.abs(z - TERRACE_CENTER.z)) < PIPS_YARD_DECK + 3.2) return false;
  if (Math.hypot(x - PLAZA.x, z - PLAZA.z) < PLAZA.r + 3.0) return false;
  if (Math.hypot(x - SPAWN.x, z - SPAWN.z) < 4.5) return false;
  if (inRect(x, z, -7.5, 7.5, -25.5, -9.5)) return false; // Grand North Stairs + North Bridgehead + Aurora Arch
  if (Math.hypot(x - FOUNTAIN_POS.x, z - FOUNTAIN_POS.z) < 3.4) return false;
  if (Math.hypot(x + 11.0, z + 7.0) < 3.6) return false; // Snowman Trio glade
  if (Math.hypot(x - FORGE.x, z - FORGE.z) < 7.2) return false;
  if (inRect(x, z, TOWER.x - 4.0, TOWER.x + 10.0, TOWER.z - 4.0, TOWER.z + 6.5)) return false;
  if (Math.hypot(x - QUARRY.x, z - QUARRY.z) < 9.5) return false;
  if (Math.hypot(x - DOME.x, z - DOME.z) < 5.5) return false;
  if (inRect(x, z, -58.5, -39.0, 35.0, 49.0)) return false; // Cozy Cabin, forecourt, Easel, Cocoa, Mailbox
  for (const ledge of GLIDE_LEDGES) if (Math.hypot(x - ledge.x, z - ledge.z) < 4.2) return false;
  for (const b of ARCH_BRIDGES) {
    if (Math.hypot(x - b.ax, z - b.az) < 4.2 || Math.hypot(x - b.bx, z - b.bz) < 4.2) return false;
  }
  for (const hs of ARCHIPELAGO_ANCHORS.harvestSites) {
    if (Math.hypot(x - hs.x, z - hs.z) < 2.6) return false;
  }
  for (const p of PATHS) if (polyDist(x, z, p) < 2.2) return false;
  return true;
}

function dressTerrain(ctx: SculptCtx, t: Terrain): WaterfallSpec[] {
  const { vb, ultra } = ctx;

  // --- Snow-laden pine groves across all 6 main islands ---
  const cell = 3.8;
  const planted: [number, number][] = [];
  for (const body of ISLAND_BODIES) {
    if (body.id === 'crown-vault') continue;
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
        const density = body.id === 'sanctuary' ? 0.52 : body.id === 'insect-dome' || body.id === 'cozy-cabin' ? 0.72 : 0.58;
        if (pick > density) continue;
        if (!ultra && pick > density * 0.48) continue;
        if (planted.some(([px, pz]) => Math.hypot(px - x, pz - z) < 2.6)) continue;
        const size = 1 + Math.floor(hash3(ix, 19, iz) * (body.id === 'sanctuary' ? 2.2 : 2.8));
        const top = terrainTopAt(t, x, z);
        if (top < -100) continue;
        pine(ctx, G(x), G(top), G(z), size);
        planted.push([x, z]);
      }
    }
  }

  // --- Upward crystal outcrops at deliberate focal spots across the archipelago ---
  const outcrops: [number, number, number, number[]][] = [
    [QUARRY.x - 10.5, QUARRY.z - 5.5, 2, [PAL.crystal, PAL.crystalPale, PAL.rose]],
    [QUARRY.x + 11.0, QUARRY.z + 2.0, 2, [PAL.iceCrystal, PAL.ice, PAL.crystalPale]],
    [QUARRY.x + 2.0, QUARRY.z - 11.5, 2, [PAL.rose, PAL.roseLight, PAL.crystal]],
    [FORGE.x + 9.0, FORGE.z - 4.0, 2, [PAL.crystal, PAL.rose, PAL.goldPale]],
    [TOWER.x - 8.0, TOWER.z + 6.0, 1, [PAL.iceCrystal, PAL.crystalPale, PAL.ice]],
    [DOME.x + 7.0, DOME.z + 6.0, 1, [PAL.rose, PAL.roseLight, PAL.crystalPale]],
    [-58.0, 50.0, 1, [PAL.crystalPale, PAL.iceCrystal, PAL.roseLight]],
    [-16.5, -11.5, 1, [PAL.crystal, PAL.crystalPale, PAL.rose]],
    [16.5, -11.5, 1, [PAL.iceCrystal, PAL.crystalPale, PAL.rose]],
  ];
  outcrops.forEach(([x, z, size, cols], i) => {
    const top = terrainTopAt(t, x, z);
    if (top > -100) crystalCluster(ctx, G(x), G(top), G(z), size, 1, cols, 700 + i);
  });

  // --- Glowing geode clusters hanging from the deep keels of all 7 islands ---
  const hangers: [number, number, number][] = [
    [0, 0, 3],
    [-8, 12, 2],
    [8, -10, 2],
    [44, -48, 3],
    [-44, -49, 3],
    [62, 2, 3],
    [43, 50, 2],
    [-48, 45, 2],
    [0, -80, 2],
    [38, -42, 1],
    [-38, -44, 1],
    [56, 8, 1],
    [48, 54, 1],
    [-54, 42, 1],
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
      if (body.id === 'crown-vault') continue;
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
        boulder(ctx, G(bx), G(top), G(bz), 3, base, dark);
        boulder(ctx, G(bx) + 3, G(top), G(bz) + 2, 2, base, dark);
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
  makeFall('wf-se', 41.5, 59.5, 0.22, 0.975);
  makeFall('wf-sw', -43.5, 57.5, -0.18, 0.984);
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

function sculptLanternGarlands(vb: VoxelBuilder): void {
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
  // Welcoming overhead lantern swag framing the garden walk into Pip's Yard
  for (const gx of [-12, 11]) {
    post(gx, 22, 0, 14);
    post(gx, 34, 0, 14);
    garland(gx, 22, gx, 34, 13, 2);
  }
}

function sculptAuroraArch(vb: VoxelBuilder): void {
  const cx = G(0);
  const cz = G(-19.5);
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
 * arching 45u over the sky-sea to the Far North Crown Vault Island at (0, 4, -80).
 * Everything is authored on the 0.25u voxel grid; span `i` is earned by Arena Star `i + 1`.
 */
const CV = {
  spanCount: 5,
  /** South face of span 0 (cells): lip of the Central Sanctuary North Bridgehead at z = -23.5u. */
  z0: -94,
  /** 36 fine cells = 9.0u per span -> 45.0u total bridge length (-23.5u to -68.5u). */
  spanLen: 36,
  /** Centre cell column of the 11-voxel deck (x = 0.0u). */
  xc: 0,
  halfW: 5,
  /** Top cell of the North Bridgehead (top face at y = 4.0u). */
  topY: G(T_BRIDGEHEAD) - 1,
  /** Symmetric rainbow arch cresting at span 2 (y = 6.0u) and landing flush at y = 4.0u on Vault Island. */
  rise: [5, 3, 0, -3, -5],
  /** Fine-cell distance from north end of span 4 (-274) to Vault center (-320 = -80.0u). */
  isletR: 46,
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
  for (const gx of [lx0, lx1 - 1]) crystalLantern(vb, gx, CV.topY + 1, lz0 + 1, 3, PAL.warmGlow);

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
  for (const gx of [CV.xc - CV.halfW, CV.xc + CV.halfW]) crystalLantern(vb, gx, CV_VAULT_TOP + 1, northEnd - 2, 3, PAL.crystalPale);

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

export interface FrostcrystalIslandSpec extends IslandSpec {
  progression: ProgressionWorldSpec;
  walkMap: WalkMap;
  chunkController: ChunkedMeshController;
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
  const spanGeo = mergeGeometries(spanGeos, false) as THREE.BufferGeometry;
  for (const g of spanGeos) g.dispose();
  spanGeo.computeBoundingSphere();
  const spanUniforms = {
    spanPop: { value: new Array<number>(CV.spanCount).fill(0) },
    spanCenter: { value: spanCenters },
    bridgeGlow: { value: 0 },
  };
  const spanMat = createPropMaterial({ roughness: 0.34, metalness: 0.16 });
  const baseCompile = spanMat.onBeforeCompile;
  spanMat.onBeforeCompile = (shader, renderer) => {
    baseCompile.call(spanMat, shader, renderer);
    shader.uniforms.uSpanPop = spanUniforms.spanPop;
    shader.uniforms.uSpanCenter = spanUniforms.spanCenter;
    shader.uniforms.uBridgeGlow = spanUniforms.bridgeGlow;
    shader.uniforms.uTime = voxelSharedUniforms.uTime;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        attribute float aSpan;
        attribute float aAlong;
        uniform float uSpanPop[${CV.spanCount}];
        uniform vec3 uSpanCenter[${CV.spanCount}];
        varying float vAlong;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        {
          int si = int(aSpan + 0.5);
          transformed = uSpanCenter[si] + (transformed - uSpanCenter[si]) * uSpanPop[si];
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
  const ctx: SculptCtx = { vb, ultra };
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

  // ===== 1) Fixed landmark, bridge & street sculpts (authored before terrain so AO can see them) =====
  sculptBeacon(ctx);
  sculptForge(ctx);
  sculptClockTower(ctx);
  sculptQuarry(ctx);
  sculptDome(ctx);
  sculptCabin(ctx);
  sculptGrandStairs(ctx);
  for (const bridge of ARCH_BRIDGES) sculptArchipelagoBridge(ctx, bridge);
  sculptGlideLedges(ctx);
  sculptSanctuaryPaths(ctx);
  sculptToys(ctx);
  sculptCrownVault(ctx);

  // ===== 2) Hollow-shell 1.0u multi-island terrain =====
  const terrain = generateTerrain(lod, (gx, gy, gz) => vb.isOpaqueAt(gx, gy, gz));
  const solidExt = (gx: number, gy: number, gz: number): boolean => terrainSolid(terrain, gx, gy, gz);

  // ===== 3) Frozen ponds + terrain-aware dressing =====
  sculptPonds(ctx);
  const waterfalls = dressTerrain(ctx, terrain);
  vb.removeCellsWhere(solidExt);

  // ===== 4) Walkable surfaces + verified pet patrol graph =====
  const { x0: cx0, x1: cx1, z1: cz1 } = CABIN;
  const walkPatches: WalkPatch[] = [
    { x0: cx0 * U, x1: cx1 * U, z0: cz1 * U, z1: (cz1 + 4) * U, height: () => U },
  ];
  const walkHeightAt = (x: number, z: number): number => {
    const stairH = grandStairsHeightAt(x, z);
    if (stairH > -100) return stairH;
    const bridgeH = archBridgeHeightAt(x, z);
    if (bridgeH > -100) return bridgeH;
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
  const walkMap = new WalkMap((x, z) => {
    const gx = Math.floor(x / U);
    const gz = Math.floor(z / U);
    const span = spanAt(x, z);
    if (span) return (cvDeckTop(span - 1, (CV.z0 - 1 - gz) % CV.spanLen) + 1) * U;

    // Permanent walkable bridges & Grand North Stairs stay cleanly unobstructed by adjacent kerb lanterns
    const bridgeH = archBridgeHeightAt(x, z);
    if (bridgeH > -100) return bridgeH;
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
    // Keep shoulders clear of tall landmark walls without narrowing bridges or Pip's Yard
    const base = G(y);
    for (let dy = 0; dy < 8; dy++) if (vb.hasCell(gx, base + dy, gz)) return -999;
    for (const [dx, dz] of NB4) if (vb.hasCell(gx + dx, base + 5, gz + dz)) return -999;
    return y;
  }, spanAt);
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
  const built = vb.build('frostcrystal-island', { chunkSize: WORLD_CHUNK_SIZE });
  built.group.position.setScalar(U / 2); // cell g spans [g, g + 1] * U
  rootGroup.add(built.group);

  // ===== 6) Sliding dollhouse roof =====
  const pb = new VoxelBuilder();
  sculptCabinRoof(pb, ultra);
  const roofGroup = new THREE.Group();
  roofGroup.name = 'cabin-roof';
  roofGroup.add(propFrom(pb, { name: 'cabin-roof-mesh' }));
  const cabinX = ((CABIN.x0 + CABIN.x1) / 2) * U;
  const cabinZ = ((CABIN.z0 + CABIN.z1) / 2) * U;
  const roofCollider = invisibleBox(6.6, 3.8, 6.1);
  roofCollider.position.set(cabinX, 5.0, cabinZ + 0.5);
  roofCollider.userData = { cabinRoof: true };
  roofGroup.add(roofCollider);
  rootGroup.add(roofGroup);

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
  sculptLanternGarlands(pb);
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
    sculpt({ vb: ib, ultra });
    g.add(propFrom(ib, { name: `islet-${id}-mesh` }));
    rootGroup.add(g);
    satellites.push({ id, group: g, basePos: g.position.clone(), bobAmp, bobSpeed, phase });
    return g;
  };
  const shrine = makeIslet('lantern-shrine', [-34, 6.0, 4.0], sculptIsletLanternShrine, 0.34, 0.62, 0);
  makeIslet('twin-spire', [36, 12.0, -20.0], sculptIsletTwinSpire, 0.42, 0.5, 1.7);
  makeIslet('telescope', [30, 14.0, -64.0], sculptIsletTelescope, 0.3, 0.56, 3.1);
  makeIslet('stepping-arch', [16, 4.0, 34.0], sculptIsletSteppingArch, 0.38, 0.68, 4.6);

  // ===== 12) Purposeful point lights (9 here + the engine's beacon light = 10) =====
  addLight(rootGroup, cabinX, 2.8, CABIN.z1 * U + 1.4, 0xffb060, 6, 32, 16, 0.2, true); // cabin hearth & windows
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
      pos: [FORGE.x, T_FORGE + 6.0, FORGE.z + 0.2],
      box: [FORGE.x + 0.4, T_FORGE + 2.4, FORGE.z, 8, 5, 6.4],
      look: [FORGE.x + 0.5, T_FORGE + 1.6, FORGE.z - 0.4],
      az: 0.3,
      dist: 20,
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
      pos: [cabinX, 8.5, cabinZ - 0.3],
      box: [cabinX, 1.5, cabinZ + 0.7, 6, 3.0, 5.6],
      look: [cabinX + 1.6, 1.8, cabinZ + 0.6],
      az: 0.12,
      dist: 19,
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

  // ===== 15) Cascade + splash anchors for engine FX (SE Snow-Dome Glade & SW Cozy Cabin ponds) =====
  const cascades: WaterfallSpec[] = [
    {
      id: 'cascade-se-glade',
      topPos: new THREE.Vector3(44.5, 2.0, 46.0),
      bottomPos: new THREE.Vector3(41.2, WATER_T0, 50.0),
      width: 0.9,
      color: PAL.foam,
    },
    {
      id: 'cascade-sw-lakeside',
      topPos: new THREE.Vector3(-42.0, WATER_T0 + 0.1, 54.0),
      bottomPos: new THREE.Vector3(-43.8, WATER_T0, 58.5),
      width: 0.9,
      color: PAL.foam,
    },
  ];
  const splashRings: THREE.Vector3[] = [
    new THREE.Vector3(43.0, 1.0, 47.6),
    new THREE.Vector3(41.2, WATER_T0 + 0.06, 50.2),
    new THREE.Vector3(38.0, WATER_T0 + 0.06, 53.5),
    new THREE.Vector3(41.5, WATER_T0 + 0.06, 59.5),
    new THREE.Vector3(-41.0, WATER_T0 + 0.06, 51.5),
    new THREE.Vector3(-43.5, WATER_T0 + 0.06, 57.5),
  ];

  // ===== 16) PASS 5A — Northward 5-Span Rainbow Bridge, Crown Vault lock, compact gem frost-sheaths & sky-beacons =====
  const progression = buildProgressionWorld({
    ultra,
    pb,
    rootGroup,
    landmarks,
    stationVeils: [
      { arenaIndex: 1, base: [FORGE.x, T_FORGE + 6.0, FORGE.z + 0.2], extent: [0.85, 1.25, 0.85] },
      { arenaIndex: 2, base: [TOWER.x + 4.6, T_TOWER + 5.6, TOWER.z + 2.8], extent: [0.85, 1.25, 0.85] },
      { arenaIndex: 3, base: [QUARRY.x, 5.7, QUARRY.z - 0.6], extent: [0.85, 1.25, 0.85] },
      { arenaIndex: 4, base: [DOME.x, 6.9, DOME.z], extent: [0.85, 1.25, 0.85] },
      { arenaIndex: 5, base: [cabinX, 8.5, cabinZ - 0.3], extent: [0.85, 1.25, 0.85] },
    ],
    disposables,
  });

  // Non-chunked distant prop meshes culled cleanly alongside spatial chunks during Explore Mode
  const distanceCullProps: DistanceCullProp[] = [
    { object: roofGroup, x: cabinX, z: cabinZ, radius: 7.0 },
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
    { object: auroraArch, x: 0, z: -19.5, radius: 7.0, respectUnlock: 'aurora_arch' },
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

  const roofOpen = new THREE.Vector3(-6.0, 2.2, -1.5);
  const cutTarget = new THREE.Vector3(cabinX + 0.3, 1.0, cabinZ + 0.1);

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
    cabinCutaway: {
      roofGroup,
      closedPos: new THREE.Vector3(0, 0, 0),
      openPos: roofOpen,
      hitCollider: roofCollider,
      pillAnchor: new THREE.Vector3(cabinX, 7.7, CABIN.z1 * U + 0.1),
      cameraPos: new THREE.Vector3(cutTarget.x + 2.4, cutTarget.y + 14.5, cutTarget.z + 9.5),
      cameraTarget: cutTarget,
    },
    toys,
    patrolGraph,
    walkMap,
    chunkController: built.chunkController!,
    walkHeightAt,
    cascades,
    fx: {
      chimneySmoke: new THREE.Vector3((CABIN.x0 + 12) * U, 8.2, (CABIN.z0 - 1.5) * U),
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
    // Sky-Map (M) bird's-eye overview cleanly framing all 6 islands + Far North Crown Vault with zero overlapping pins
    heroCameraPos: new THREE.Vector3(10, 126, 136),
    heroCameraTarget: new THREE.Vector3(2, 0, -2),
    closeupCameraPos,
    closeupCameraTarget,
    anchors: ARCHIPELAGO_ANCHORS,
    distanceCullProps,
    progression,
  };
}
