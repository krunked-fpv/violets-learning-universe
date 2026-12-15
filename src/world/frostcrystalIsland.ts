import * as THREE from 'three';
import {
  VOXEL_UNIT,
  VoxelBuilder,
  aoLevelFromOpenCount,
  buildPropGeometry,
  buildPropMesh,
  cellKey,
  createEaselCanvasTexture,
  shadeVoxelColor,
  type ClockHandsSpec,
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
import { createStarterMosaic } from '../state/storage';

/**
 * PURE-SCULPT MODULE #1 — FROSTCRYSTAL FLOATING POCKET ARCHIPELAGO (WAVE 2 FLAGSHIP)
 *
 * Everything here is authored on the 0.25u axis-aligned grid. Cell `g` spans
 * [g, g + 1] * 0.25u, so "ground level" (y = 0) is the top face of cell -1.
 *
 *  - `ultra` LOD: 0.25u terrain shell with strata masonry + baked per-voxel ambient occlusion.
 *  - `cozy`  LOD: same silhouette on a 0.5u terrain lattice with flat tones (Fire tablets).
 *
 * The `IslandSpec` contract (landmark ids, pet pads, decor ids, easel, clock hands,
 * two rim waterfalls) is identical to Wave 1.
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

/** Smooth union for inside-positive fields. */
function smax(a: number, b: number, k: number): number {
  const h = clamp(0.5 + (0.5 * (a - b)) / k, 0, 1);
  return b + (a - b) * h + k * h * (1 - h);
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
// ISLAND LAYOUT (world units) — one source of truth for terrain, props & graph
// ---------------------------------------------------------------------------
const T1 = 3;
const T2 = 6;
const T3 = 9.5;

const PLAZA = { x: 0, z: 5.5, r: 3.25 };
const QUARRY = { x: 12.5, z: -1 };
const FORGE = { x: -10.5, z: -0.5 };
const DOME = { x: 10.5, z: 8.5 };
const TOWER = { x: 7.75, z: -7.75 };
const SUMMIT = { x: -6.2, z: -12.2 };
const WATER_T0 = -0.5;
const KEEL_MAX_DEPTH = 26;
const SUMMIT_RISE = 6.5;

const PATHS: Poly[] = [
  // Tier 0 footpaths
  [[-2.3, 7.8], [-4.5, 12.1], [-9.75, 12.1]],
  [[-9.75, 12.1], [-9.75, 11.6]],
  [[-3.0, 4.4], [-7.0, 3.0], [-9.5, 2.6]],
  [[-1.4, 2.6], [-2.75, 0.6]],
  [[2.0, 8.1], [3.0, 10.4]],
  [[6.6, 10.4], [8.0, 9.6]],
  [[9.5, 5.6], [11.3, 4.0]],
  [[11.3, 2.1], [12.3, 1.2]],
  // Tier 1 terrace walk
  [[-2.75, -3.4], [0.5, -4.3], [2.4, -4.1]],
  [[4.6, -4.1], [7.0, -5.1], [10.0, -4.9]],
  [[10.0, -4.9], [13.25, -5.9]],
  [[-2.75, -3.4], [-5.75, -2.9]],
  // Tier 2 summit overlook walk
  [[-5.75, -5.9], [-2.0, -7.6], [1.4, -9.0]],
  [[-1.0, -8.2], [0.6, -11.6]],
];

const CH_A: Poly = [[3.2, -8.6], [3.3, -7.1]];
const CH_B: Poly = [[3.3, -4.85], [3.5, -2.5]];
const CH_C: Poly = [[3.5, -0.25], [4.4, 1.0], [5.6, 1.9]];
const CH_S: Poly = [[5.3, 8.0], [4.7, 11.0], [4.3, 15.5]];
const CH_E: Poly = [[9.2, 3.2], [12.5, 3.0], [17.5, 3.0]];

function outlineField(x: number, z: number): number {
  let f = ell(x, z, 0, 0.5, 15, 13.5);
  f = smax(f, ell(x, z, -9, 8.5, 7, 7), 1.4);
  f = smax(f, ell(x, z, 9.5, 7.5, 6, 5.5), 1.4);
  f = smax(f, ell(x, z, -2, -9, 12, 7.5), 1.4);
  f = smax(f, ell(x, z, 12.5, -1.5, 5, 5.5), 1.4);
  const n = (vnoise2(x * 0.45 + 11.3, z * 0.45 + 7.9) - 0.5) * 1.1;
  const chunk = (hash2(Math.floor(x / 0.75) + 90, Math.floor(z / 0.75) + 40) - 0.5) * 0.4;
  return f + n + chunk;
}

interface WaterHit {
  level: number;
  deep: number;
}

/** Water membership; `grow` widens every body (used to find banks). */
function waterAt(x: number, z: number, grow: number): WaterHit | null {
  // Upper crystal spring on tier 2
  const sr = Math.hypot(x - 3.2, z + 9.7);
  if (sr < 1.4 + grow) return { level: T2 - 0.5, deep: sr < 0.8 ? 1 : 0 };
  if (polyDist(x, z, CH_A) < 0.5 + grow) return { level: T2 - 0.5, deep: 0 };
  // Stepped cascade tier 2 -> tier 1
  if (x >= 2.8 - grow && x < 3.8 + grow && z >= -7.1 && z < -4.85) {
    return { level: T2 - 0.5 - (Math.floor((z + 7.1) / 0.75) + 1), deep: 0 };
  }
  if (polyDist(x, z, CH_B) < 0.5 + grow) return { level: T1 - 0.5, deep: 0 };
  // Stepped cascade tier 1 -> lagoon level
  if (x >= 3.0 - grow && x < 4.0 + grow && z >= -2.5 && z < -0.25) {
    return { level: T1 - 0.5 - (Math.floor((z + 2.5) / 0.75) + 1), deep: 0 };
  }
  if (polyDist(x, z, CH_C) < 0.5 + grow) return { level: WATER_T0, deep: 0 };
  // Organic recessed cove lagoon
  const lf =
    smax(ell(x, z, 6.5, 3.25, 2.9, 3.0), ell(x, z, 5.6, 6.4, 1.9, 1.9), 0.8) +
    (vnoise2(x * 0.9 + 70.2, z * 0.9 + 90.6) - 0.5) * 0.5;
  if (lf > -grow) return { level: WATER_T0, deep: Math.min(3, Math.max(0, Math.floor(lf / 0.55))) };
  if (polyDist(x, z, CH_S) < 0.625 + grow) return { level: WATER_T0, deep: 0 };
  if (polyDist(x, z, CH_E) < 0.625 + grow) return { level: WATER_T0, deep: 0 };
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

interface Surf {
  h: number;
  kind: number;
  water: number; // NaN when dry
  deep: number;
}

function stairRise(climbed: number, rise: number): number {
  return clamp(Math.ceil(climbed / U - 1e-6) * U, 0, rise);
}

/** Analytic top surface (world units) for any column of the main island. */
function surfaceAt(x: number, z: number): Surf {
  const nz = (vnoise2(x * 0.5 + 3.1, z * 0.5 + 9.7) - 0.5) * 0.9;
  const hb = hash2(Math.floor(x / 0.75), Math.floor(z / 0.75));
  const t1 =
    smax(
      smax(ell(x, z, 1, -8.5, 13.5, 6.5), ell(x, z, -10.5, -5, 5, 4), 1),
      ell(x, z, 11.5, -4, 4.5, 4.5),
      1,
    ) + nz;
  const t2 = smax(ell(x, z, -1.5, -10.5, 8, 4.5), ell(x, z, -7, -8.5, 4.5, 3.5), 1) + nz * 0.8;
  const t3 = ell(x, z, -5.5, -11.5, 4, 3) + nz * 0.6;

  let h = 0;
  let kind = K_SNOW;
  if (t1 > 0) h = T1;
  if (t2 > 0) h = T2;
  if (t3 > 0) h = T3;

  let pathD = Infinity;
  for (const p of PATHS) {
    const d = polyDist(x, z, p);
    if (d < pathD) pathD = d;
  }
  const qr = Math.hypot(x - QUARRY.x, z - QUARRY.z);
  const forgeNotch = ell(x, z, FORGE.x, FORGE.z, 3.0, 2.5);

  // Broken ledges & talus keep the tier cliffs sculpted instead of ruler-straight,
  // except around landmarks, stairs, water and footpaths which stay verified-flat.
  const calm =
    pathD < 1.1 ||
    qr < 5 ||
    forgeNotch > -1.4 ||
    Math.hypot(x - PLAZA.x, z - PLAZA.z) < 4.6 ||
    (x > 1.8 && x < 5.2 && z > -11.5 && z < 1.2) ||
    (x > 4.8 && x < 12.8 && z > -10.5 && z < -4.2) ||
    (x > -7.5 && x < -1.2 && z > -6.2 && z < 1.0) ||
    (x > -3.6 && x < 1.2 && z > -13 && z < -10.2);
  if (!calm) {
    if (h === T1 && t1 < 0.75 && hb > 0.6) h = T1 - 0.75;
    else if (h === 0 && t1 > -0.75 && hb > 0.68) h = 0.75;
    else if (h === T2 && t2 < 0.75 && hb > 0.6) h = T2 - 0.75;
    else if (h === T1 && t2 > -0.75 && hb > 0.68) h = T1 + 0.75;
    else if (h === T3 && t3 < 0.6 && hb > 0.58) h = T3 - 1;
    else if (h === T2 && t3 > -0.75 && hb > 0.64) h = T2 + 1;
  }
  if (h >= T3 - 1 && t3 > 0) {
    // Stepped summit crag climbing to a true mountain peak
    const c = Math.max(0, 1 - Math.hypot(x - SUMMIT.x, (z - SUMMIT.z) * 1.15) / 2.7);
    const ledge = c > 0.08 && c < 0.85 && hb > 0.62 ? 0.5 : 0;
    h += Math.floor((Math.pow(c, 1.25) * SUMMIT_RISE + ledge) / 0.5) * 0.5;
  }

  // Forge geode bay + smithy yard
  if (forgeNotch > 0) {
    h = 0;
    kind = K_YARD;
  } else if (h === 0 && Math.hypot(x + 10.25, z - 2.3) < 2.5) {
    kind = K_YARD;
  }

  // Number-Block Quarry: stepped excavation bowl carved into the east shelf
  if (qr < 3.75 && t2 <= 0) {
    if (h > 0) h = Math.min(h, 0.75 * clamp(Math.floor((qr - 0.75) / 0.75), 0, 3));
    kind = K_QUARRY;
  }
  if (x >= 12.75 && x < 13.75 && z >= -5.5 && z < -2.5) {
    h = stairRise(-2.5 - z, T1);
    kind = K_STAIR;
  }

  // Carved stairs: plaza -> tier 1, tier 1 -> tier 2, tier 2 -> summit
  if (z >= -2.75 && z < 0.25 && x >= -3.75 && x < -1.75) {
    const sh = stairRise(0.25 - z, T1);
    if (x >= -3.5 && x < -2.0) {
      h = sh;
      kind = K_STAIR;
    } else {
      h = sh + 0.25;
      kind = K_CURB;
    }
  }
  if (z >= -5.6 && z < -2.6 && x >= -6.75 && x < -4.75) {
    const sh = T1 + stairRise(-2.6 - z, T2 - T1);
    if (x >= -6.5 && x < -5.0) {
      h = sh;
      kind = K_STAIR;
    } else {
      h = sh + 0.25;
      kind = K_CURB;
    }
  }
  if (x >= -3.0 && x < 0.5 && z >= -12.5 && z < -10.75) {
    const sh = T2 + stairRise(0.5 - x, T3 - T2);
    if (z >= -12.25 && z < -11.0) {
      h = sh;
      kind = K_STAIR;
    } else {
      h = sh + 0.25;
      kind = K_CURB;
    }
  }

  // Stone-trimmed terrace parapets (market shelf + summit overlook)
  if (kind === K_SNOW && h === T1 && t1 > 0 && t1 < 0.34 && x > 4.6 && x < 11.5 && z > -5) {
    h = T1 + 0.5;
    kind = K_PARAPET;
  }
  if (kind === K_SNOW && h === T2 && t2 > 0 && t2 < 0.34 && x > -4.6 && x < 2.0 && z > -8.2) {
    h = T2 + 0.5;
    kind = K_PARAPET;
  }

  // Sculpted wind-drift mounds across the wild snow (built-up ground stays verified-flat)
  if (kind === K_SNOW && !calm && (h === 0 || h === T1 || h === T2 || h === T3) && treeAllowed(x, z)) {
    const dn = vnoise2(x * 0.55 + 31.7, z * 0.55 + 12.9);
    if (dn > 0.82) h += 0.75;
    else if (dn > 0.68) h += 0.5;
    else if (dn > 0.52) h += 0.25;
  }

  // Water system
  const w = waterAt(x, z, 0);
  if (w) {
    return { h: w.level, kind: K_BED, water: w.level, deep: w.deep };
  }
  const near = waterAt(x, z, 0.3);
  if (near) {
    if (kind === K_SNOW || kind === K_PATH || kind === K_PARAPET) {
      // Cascade cheek walls ride half a block above the falling water.
      const onCascade =
        (z >= -7.1 && z < -4.85 && x > 2.3 && x < 4.3) || (z >= -2.5 && z < -0.25 && x > 2.5 && x < 4.5);
      if (onCascade) h = near.level + 0.5;
      else if (kind === K_PARAPET) h -= 0.5;
      kind = K_BANK;
    }
    return { h, kind, water: NaN, deep: 0 };
  }

  if (kind === K_SNOW) {
    if (h === 0 && Math.hypot(x - PLAZA.x, z - PLAZA.z) < PLAZA.r) kind = K_PLAZA;
    else if (pathD < 0.5) kind = K_PATH;
  }
  return { h, kind, water: NaN, deep: 0 };
}

interface KeelFang {
  x: number;
  z: number;
  r: number;
  len: number;
}

const FANG_CELL = 2.0;

/** Deterministic stalactite fang (or none) seeded in one lattice cell beneath the keel. */
function keelFangAt(ix: number, iz: number): KeelFang | null {
  if (hash2(ix * 7 + 3, iz * 13 + 5) < 0.2) return null;
  return {
    x: (ix + 0.2 + 0.6 * hash2(ix + 91, iz + 47)) * FANG_CELL,
    z: (iz + 0.2 + 0.6 * hash2(ix + 17, iz + 63)) * FANG_CELL,
    r: 0.8 + 1.0 * hash2(ix + 11, iz + 71),
    len: 3 + 8 * Math.pow(hash2(ix + 29, iz + 3), 1.25),
  };
}

/** Extra plunge from the nearest dripping stone fang (tapered, never a thin rod). */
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
      best = Math.max(best, f.len * Math.pow(1 - dist / f.r, 0.7));
    }
  }
  return best;
}

function keelDepth(x: number, z: number, edge: number): number {
  const e = Math.max(0, edge);
  let d = 1.0 + 2.6 * Math.min(e, 4.2);
  // One great plunging heart plus four hanging lobes: an inverted mountain range, not a cone
  d += 12.5 * Math.exp(-((x + 1.5) ** 2 + (z + 2.5) ** 2) / 46);
  d += 7.5 * Math.exp(-((x - 8.5) ** 2 + (z - 3.5) ** 2) / 15);
  d += 7.0 * Math.exp(-((x + 9.5) ** 2 + (z - 6) ** 2) / 14);
  d += 6.5 * Math.exp(-((x - 3) ** 2 + (z + 10.5) ** 2) / 15);
  d += 5.5 * Math.exp(-((x + 8) ** 2 + (z + 9) ** 2) / 12);
  const hb = hash2(Math.floor(x / 0.75) + 300, Math.floor(z / 0.75) + 200);
  const hb2 = hash2(Math.floor(x / 1.5) + 31, Math.floor(z / 1.5) + 17);
  d += (hb - 0.45) * (0.5 + 0.1 * d) + (hb2 - 0.5) * 1.4 * Math.min(1, e / 1.5);
  d += keelFangDepth(x, z) * Math.min(1, Math.max(0, e - 0.7) / 2.2);
  return Math.min(KEEL_MAX_DEPTH, Math.max(0.75, d));
}

// ---------------------------------------------------------------------------
// HEIGHT-BANDED STRATA (strictly by elevation)
// ---------------------------------------------------------------------------
function strataColor(gx: number, gy: number, gz: number, ultra: boolean): number {
  const x = gx * U;
  const z = gz * U;
  const y = (gy + 0.5) * U + 0.55 * Math.sin(x * 0.42 + z * 0.31) + 0.3 * Math.sin(x * 0.9 - z * 0.7);
  // Running-bond "stones": 2 cells long, 1 course tall
  const off = gy & 1;
  const h = ultra ? hash3((gx + off) >> 1, gy, (gz + off) >> 1) : 0;
  if (y > 6.4) return tone3(PAL.frost, PAL.snowShade, PAL.frostDark, h);
  if (y > 6.15) return PAL.frostDark;
  if (y > -1.4) return tone3(PAL.cream, PAL.creamLight, PAL.creamDark, h);
  if (y > -1.65) return PAL.slateDark;
  if (y > -7.6) return tone3(PAL.slate, PAL.slateLight, PAL.slateDark, h);
  if (y > -7.85) return PAL.amethDark;
  if (y > -15.6) return tone3(PAL.ameth, PAL.amethLight, PAL.amethDark, h);
  if (y > -15.85) return PAL.indigoDark;
  return tone3(PAL.indigo, PAL.indigoLight, PAL.indigoDark, h);
}

/** Coherent diagonal geode seams inside the amethyst / indigo keel (never single-voxel confetti). */
function keelVein(gx: number, gy: number, gz: number): number {
  const x = gx * U;
  const y = gy * U;
  const z = gz * U;
  if (y > -6.5) return 0;
  if (vnoise2(x * 0.22 + 40.5, z * 0.22 + 20.5) < 0.5) return 0;
  const v = (x * 0.33 + y * 0.52 - z * 0.27) * 0.42;
  const band = Math.abs(v - Math.floor(v) - 0.5);
  if (band > 0.085) return 0;
  return vnoise2(x * 0.3 + 5.5, y * 0.3 + 8.5) > 0.5 ? PAL.crystal : PAL.rose;
}

// ---------------------------------------------------------------------------
// TERRAIN SHELL GENERATOR
// ---------------------------------------------------------------------------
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

function surfaceTopColor(kind: number, gx: number, gz: number, h: number, deep: number, ultra: boolean): number {
  const x = (gx + 0.5) * U;
  const z = (gz + 0.5) * U;
  switch (kind) {
    case K_PATH: {
      if (!ultra) return PAL.cobble;
      // Carved stepping-stone tiles: 3x3 stones with packed-snow joints
      const mx = ((gx % 4) + 4) % 4;
      const mz = ((gz % 4) + 4) % 4;
      if (mx === 3 || mz === 3) return PAL.snowShade;
      return tone3(PAL.cobble, PAL.cobbleLight, PAL.cobbleDark, hash2(gx >> 2, gz >> 2));
    }
    case K_PLAZA: {
      const r = Math.hypot(x - PLAZA.x, z - PLAZA.z);
      const ring = Math.floor(r / 0.5);
      if (ring === 5) return PAL.roseLight;
      if (!ultra) return PAL.cobble;
      const a = Math.floor(((Math.atan2(z - PLAZA.z, x - PLAZA.x) + Math.PI) / (Math.PI * 2)) * (6 + ring * 4));
      return (ring + a) % 2 === 0 ? PAL.cobble : PAL.cobbleLight;
    }
    case K_STAIR:
      return Math.round(h / U) % 2 === 0 ? PAL.creamLight : PAL.cream;
    case K_CURB:
      return PAL.creamDark;
    case K_PARAPET:
      return hash2(Math.floor(x / 0.75) + 5, Math.floor(z / 0.75) + 9) > 0.45 ? PAL.snow : PAL.creamLight;
    case K_QUARRY: {
      if (!ultra) return PAL.slateLight;
      return ((gx >> 1) + (gz >> 1)) % 2 === 0 ? PAL.slateLight : PAL.slate;
    }
    case K_YARD: {
      if (!ultra) return PAL.yard;
      const mx = ((gx % 3) + 3) % 3;
      const mz = ((gz % 3) + 3) % 3;
      return mx === 2 || mz === 2 ? PAL.yardDark : PAL.yard;
    }
    case K_BED:
      return deep >= 2 ? PAL.bedDeep : deep === 1 ? PAL.bed : PAL.ice;
    case K_BANK:
      return hash2(Math.floor(x / 0.5) + 77, Math.floor(z / 0.5) + 33) > 0.5 ? PAL.ice : PAL.snow;
    default: {
      // Wind-combed snow drifts: broad coherent streaks, never speckle
      const streak = Math.sin(x * 0.85 + z * 0.4 + vnoise2(x * 0.3, z * 0.3) * 4);
      return streak > 0.78 ? PAL.snowShade : PAL.snow;
    }
  }
}

function generateTerrain(lod: IslandLod, propSolid: (gx: number, gy: number, gz: number) => boolean): Terrain {
  const ultra = lod === 'ultra';
  const s = ultra ? 1 : 2;
  const cu = s * U;
  const minI = Math.floor(-20 / cu);
  const maxI = Math.ceil(20 / cu);
  const minJ = Math.floor(-19.5 / cu);
  const maxJ = Math.ceil(18 / cu);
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
      const edge = outlineField(x, z);
      if (edge <= 0) continue;
      const idx = terrainIndex(t, ci, cj);
      const sf = surfaceAt(x, z);
      let topC = Math.round(sf.h / cu);
      if (!Number.isNaN(sf.water)) {
        const wc = Math.round(sf.water / cu);
        t.waterTop[idx] = wc;
        topC = wc - 1 - sf.deep;
      }
      const botC = Math.min(topC - 2, Math.floor(-keelDepth(x, z, edge) / cu));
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
    return ultra ? propSolid(ci, k, cj) : false;
  };
  const NB4: [number, number][] = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ];

  // --- Overhanging snowdrift lips (computed first so AO + trimming can see them)
  const lipCells: [number, number, number][] = [];
  for (let cj = minJ - 1; cj <= maxJ + 1; cj++) {
    for (let ci = minI - 1; ci <= maxI + 1; ci++) {
      const idx = terrainIndex(t, ci, cj);
      const own = idx >= 0 && t.exists[idx] === 1;
      if (own && (t.kind[idx] !== K_SNOW || t.waterTop[idx] !== NO_WATER)) continue;
      const x = (ci + 0.5) * cu;
      const z = (cj + 0.5) * cu;
      const ln = vnoise2(x * 0.6 + 50.5, z * 0.6 + 80.5);
      if (ln < 0.4) continue;
      for (const [dx, dz] of NB4) {
        const nIdx = terrainIndex(t, ci + dx, cj + dz);
        if (nIdx < 0 || !t.exists[nIdx] || t.kind[nIdx] !== K_SNOW) continue;
        const nt = t.top[nIdx];
        if (own && nt - t.top[idx] < Math.ceil(3 / s)) continue;
        if (propSolid((ci * s) | 0, (nt - 1) * s, (cj * s) | 0)) continue;
        lipCells.push([ci, nt - 1, cj]);
        if (ln > 0.63 && ultra) lipCells.push([ci, nt - 2, cj]);
      }
    }
  }
  for (const [ci, k, cj] of lipCells) t.lip.add(cellKey(ci, k, cj));

  const emit = (ci: number, k: number, cj: number, color: number, opts: VoxelAddOptions, shade: boolean): void => {
    let col = color;
    if (ultra && shade) {
      let open = 0;
      // 18-neighbourhood openness (faces + edges)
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

  const rockOpts: VoxelAddOptions = ultra ? MS : MI;
  const snowDepth = Math.max(1, Math.ceil(2 / s));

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
          const hero =
            kind === K_PATH || kind === K_PLAZA || kind === K_STAIR || kind === K_CURB ||
            kind === K_PARAPET || kind === K_QUARRY || kind === K_YARD;
          emit(ci, k, cj, col, hero ? MH : MI, true);
          return;
        }
        if (kind === K_SNOW && depth < snowDepth) {
          emit(ci, k, cj, PAL.snow, MI, true);
          return;
        }
        if (kind === K_STAIR || kind === K_CURB || kind === K_PARAPET) {
          const h = ultra ? hash3((gxF + (gyF & 1)) >> 1, gyF, (gzF + (gyF & 1)) >> 1) : 0;
          emit(ci, k, cj, tone3(PAL.cream, PAL.creamLight, PAL.creamDark, h), rockOpts, true);
          return;
        }
        if (kind === K_QUARRY && gyF >= 0) {
          // Cut quarry faces: alternating slate courses + one deliberate crystal seam
          if (gyF === 4 || gyF === 5) {
            emit(ci, k, cj, ((gxF + gzF) >> 2) % 2 === 0 ? PAL.crystal : PAL.crystalPale, CRM, false);
          } else {
            emit(ci, k, cj, Math.floor(gyF / 3) % 2 === 0 ? PAL.slate : PAL.slateDark, rockOpts, true);
          }
          return;
        }
        if (kind === K_BED && depth <= 2) {
          emit(ci, k, cj, PAL.bed, MI, true);
          return;
        }
        if (ultra) {
          const vein = keelVein(gxF, gyF, gzF);
          if (vein !== 0) {
            emit(ci, k, cj, vein, CR, false);
            return;
          }
        }
        emit(ci, k, cj, strataColor(gxF, gyF, gzF, ultra), rockOpts, true);
      };

      for (let k = T - 1; k >= upperLow; k--) emitCell(k);
      for (let k = lowerHigh; k >= B; k--) emitCell(k);

      // Water surface slab + cascade curtains
      const wt = t.waterTop[idx];
      if (wt !== NO_WATER) {
        tvb.setCell(ci, wt - 1, cj, PAL.water, WT);
        for (const [dx, dz] of NB4) {
          const nIdx = terrainIndex(t, ci + dx, cj + dz);
          if (nIdx < 0 || !t.exists[nIdx]) continue;
          const nw = t.waterTop[nIdx];
          if (nw === NO_WATER || nw >= wt) continue;
          for (let k = nw; k < wt; k++) {
            if (!tvb.hasCell(ci + dx, k, cj + dz)) tvb.setCell(ci + dx, k, cj + dz, PAL.foam, WT);
          }
        }
      }
    }
  }

  for (const [ci, k, cj] of lipCells) {
    if (!tvb.hasCell(ci, k, cj)) emit(ci, k, cj, PAL.snow, MI, true);
  }

  // Greedy-merge on the LOD lattice, then express the boxes on the 0.25u grid
  const merged = tvb.computeMergedBoxes();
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

/** Snow-laden storybook pine: tiered boughs with drooping tips and windward snow shelves. */
function pine(ctx: SculptCtx, x: number, y: number, z: number, size: number): void {
  const { vb } = ctx;
  const tw = size >= 3 ? 2 : 1;
  const th = 2 + size;
  const tiers = 3 + size;
  const rBase = 2.2 + size * 1.45;
  const cx = x + tw / 2;
  const cz = z + tw / 2;
  const topY = y + th + tiers * 3;
  vb.fillGrid(x, y, z, x + tw, topY, z + tw, PAL.timberDark, MI);
  for (let i = 0; i < tiers; i++) {
    const r = rBase * (1 - i / (tiers + 0.6)) + 0.6;
    const yb = y + th + i * 3;
    octDisc(vb, cx, cz, yb, r, PAL.pineDeep);
    if (size >= 2 && ctx.ultra) {
      // Drooping cardinal bough tips
      octDisc(vb, cx, cz, yb - 1, r, (dx, dz) =>
        Math.max(Math.abs(dx), Math.abs(dz)) > r - 1 && (Math.abs(dx) < 1 || Math.abs(dz) < 1)
          ? PAL.pineDeep
          : null,
      );
    }
    octDisc(vb, cx, cz, yb + 1, r - 0.75, PAL.pine);
    const core = Math.max(0.9, r - 2.3);
    octDisc(vb, cx, cz, yb + 2, r - 0.75, (dx, dz) => {
      const dist = Math.max(Math.abs(dx), Math.abs(dz));
      if (dist <= core) return PAL.pineLight;
      // Snow settles on the windward (north-west) shelves of each bough
      return dx * -0.55 + dz * -0.83 > -r * 0.3 ? PAL.snow : null;
    });
  }
  vb.fillGrid(x, topY, z, x + tw, topY + 1, z + tw, PAL.pine, MI);
  vb.fillGrid(x, topY + 1, z, x + 1, topY + 3, z + 1, PAL.snow, MI);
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

function lampPost(ctx: SculptCtx, x: number, y: number, z: number, height: number): void {
  const { vb } = ctx;
  vb.fillGrid(x, y, z, x + 1, y + height, z + 1, PAL.timberDark, MI);
  vb.fillGrid(x - 1, y + height, z - 1, x + 2, y + height + 1, z + 2, PAL.timber, MI);
  vb.setCell(x, y + height + 1, z, PAL.snow, MI);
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
function sculptForge(ctx: SculptCtx): void {
  const { vb, ultra } = ctx;
  const cx = G(FORGE.x);
  const cz = G(FORGE.z);
  const ro = [13, 16, 11];
  const ri = [10, 13, 9];
  const cut = cz + 6; // open geode slice faces the plaza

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
          vb.setCell(gx, gy, gz, lite ? PAL.crystalPale : PAL.crystal, CRM);
        } else if (dI <= 1.2) {
          vb.setCell(gx, gy, gz, PAL.creamLight, MI); // quartz band
        } else {
          const skyward = Math.hypot(dx / ro[0], (dy + 1) / ro[1], dz / ro[2]) > 1 && dy > ro[1] * 0.45;
          const h = ultra ? hash3((gx + (gy & 1)) >> 1, gy, (gz + (gy & 1)) >> 1) : 0;
          vb.setCell(gx, gy, gz, skyward ? PAL.snow : tone3(PAL.slate, PAL.slateLight, PAL.slateDark, h), skyward ? MI : MS);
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
      vb.setCell(cx + dx - Math.sign(dx) * (k > 1 ? 1 : 0), dy - k, cz + dz, k === len - 1 ? PAL.roseLight : PAL.crystalPale, CR);
    }
  }

  // Ember hearth + rising chimney at the back of the cave
  vb.fillGrid(cx - 4, 0, cz - 8, cx + 4, 6, cz - 4, PAL.slateDark, MS);
  vb.fillGrid(cx - 4, 6, cz - 8, cx + 4, 7, cz - 4, PAL.cream, MS);
  vb.fillGrid(cx - 3, 1, cz - 5, cx + 3, 4, cz - 4, PAL.indigoDark, MI);
  for (let gx = cx - 3; gx < cx + 3; gx++) {
    const hot = (gx - cx + 3) % 3;
    vb.setCell(gx, 1, cz - 5, hot === 0 ? PAL.emberHot : PAL.ember, EM);
    vb.setCell(gx, 1, cz - 4, hot === 1 ? PAL.emberHot : PAL.emberDeep, EM);
    if (hot !== 2) vb.setCell(gx, 2, cz - 5, PAL.ember, EM);
  }
  vb.fillGrid(cx - 2, 7, cz - 8, cx + 2, 10, cz - 5, PAL.slateDark, MS);
  vb.fillGrid(cx - 2, 10, cz - 8, cx + 1, 27, cz - 5, PAL.slate, MS);
  for (let gy = 12; gy < 27; gy += 5) vb.fillGrid(cx - 2, gy, cz - 8, cx + 1, gy + 1, cz - 5, PAL.slateDark, MS);
  vb.fillGrid(cx - 3, 27, cz - 9, cx + 2, 28, cz - 4, PAL.creamDark, MS);
  vb.fillGrid(cx - 2, 28, cz - 8, cx + 1, 29, cz - 5, PAL.emberDeep, EM);
  vb.fillGrid(cx - 3, 28, cz - 9, cx + 2, 29, cz - 8, PAL.snow, MI);

  // Chunky anvil on an oak stump in front of the cave mouth
  const ax = cx + 1;
  const az = cz + 10;
  vb.fillGrid(ax, 0, az, ax + 4, 3, az + 4, PAL.timber, MI);
  vb.fillGrid(ax, 2, az, ax + 4, 3, az + 4, PAL.plank, MI);
  vb.fillGrid(ax + 1, 2, az + 1, ax + 3, 3, az + 3, PAL.timberLight, MI);
  vb.fillGrid(ax, 3, az + 1, ax + 4, 4, az + 3, PAL.iron, MH);
  vb.fillGrid(ax + 1, 4, az + 1, ax + 3, 5, az + 3, PAL.ironLight, MH);
  vb.fillGrid(ax - 1, 5, az + 1, ax + 6, 6, az + 3, PAL.iron, MH);
  vb.fillGrid(ax - 1, 6, az + 1, ax + 5, 7, az + 3, PAL.crystal, CR);
  vb.setCell(ax + 6, 5, az + 2, PAL.ironLight, MH);

  // Quench barrel
  vb.fillGrid(cx + 7, 0, cz + 8, cx + 10, 3, cz + 11, PAL.timberLight, MI);
  vb.fillGrid(cx + 7, 1, cz + 8, cx + 10, 2, cz + 11, PAL.iron, MI);
  vb.setCell(cx + 8, 3, cz + 9, PAL.water, WT);

  // AU / AW / AUGH crystal ore clusters (gold, ice-blue, rose) on rock plinths
  const ores: [number, number, number[]][] = [
    [cx - 9, cz + 9, [PAL.gold, PAL.goldPale, PAL.goldWarm]],
    [cx - 8, cz + 15, [PAL.iceCrystal, PAL.iceCrystalDeep, PAL.ice]],
    [cx - 2, cz + 18, [PAL.rose, PAL.roseLight, PAL.roseDeep]],
  ];
  ores.forEach(([ox, oz, cols], i) => {
    vb.fillGrid(ox - 2, 0, oz - 2, ox + 3, 1, oz + 3, PAL.slateDark, MS);
    vb.fillGrid(ox - 1, 1, oz - 1, ox + 2, 2, oz + 2, PAL.slate, MS);
    crystalCluster(ctx, ox, 2, oz, 1, 1, cols, 500 + i);
  });

  // Miniature wooden minecart on stubby rails
  const rx0 = cx + 13;
  const rz = cz + 6;
  for (let gx = rx0; gx < rx0 + 12; gx++) {
    if ((gx - rx0) % 3 === 1) vb.fillGrid(gx, 0, rz - 1, gx + 1, 1, rz + 5, PAL.timberDark, MI);
  }
  vb.fillGrid(rx0, 0, rz, rx0 + 12, 1, rz + 1, PAL.ironLight, MI);
  vb.fillGrid(rx0, 0, rz + 3, rx0 + 12, 1, rz + 4, PAL.ironLight, MI);
  vb.fillGrid(rx0, 0, rz - 1, rx0 + 1, 2, rz + 5, PAL.timberDark, MI); // buffer stop
  const mx = rx0 + 4;
  vb.fillGrid(mx, 1, rz, mx + 2, 3, rz + 1, PAL.iron, MI); // wheels
  vb.fillGrid(mx + 4, 1, rz, mx + 6, 3, rz + 1, PAL.iron, MI);
  vb.fillGrid(mx, 1, rz + 3, mx + 2, 3, rz + 4, PAL.iron, MI);
  vb.fillGrid(mx + 4, 1, rz + 3, mx + 6, 3, rz + 4, PAL.iron, MI);
  vb.fillGrid(mx - 1, 2, rz - 1, mx + 7, 6, rz + 5, PAL.timberLight, MI);
  vb.fillGrid(mx - 1, 5, rz - 1, mx + 7, 6, rz + 5, PAL.iron, MI);
  vb.fillGrid(mx, 5, rz, mx + 6, 6, rz + 4, PAL.crystalDeep, CR);
  vb.fillGrid(mx + 1, 6, rz + 1, mx + 5, 7, rz + 3, PAL.crystal, CR);
  vb.fillGrid(mx + 2, 7, rz + 1, mx + 4, 8, rz + 3, PAL.crystalPale, CR);
}

// ---------------------------------------------------------------------------
// LANDMARK 2 — FROST-CLOCKTOWER & SNOW-VILLAGE MARKET
// ---------------------------------------------------------------------------
const TOWER_BASE_Y = G(T1);
const TOWER_DIAL_Y = TOWER_BASE_Y + 29; // dial centre (cells)

function sculptClockTower(ctx: SculptCtx): void {
  const { vb, ultra } = ctx;
  const cx = G(TOWER.x);
  const cz = G(TOWER.z);
  const y0 = TOWER_BASE_Y;

  // Masonry plinth
  for (let gx = cx - 7; gx < cx + 7; gx++) {
    for (let gz = cz - 7; gz < cz + 7; gz++) {
      const shell = gx === cx - 7 || gx === cx + 6 || gz === cz - 7 || gz === cz + 6;
      for (let gy = y0; gy < y0 + 6; gy++) {
        const h = ultra ? hash3((gx + (gy & 1)) >> 1, gy, (gz + (gy & 1)) >> 1) : 0;
        vb.setCell(gx, gy, gz, shell ? tone3(PAL.cream, PAL.creamLight, PAL.creamDark, h) : PAL.creamDark, shell ? MS : MI);
      }
    }
  }
  vb.fillGrid(cx - 8, y0, cz - 8, cx + 8, y0 + 1, cz + 8, PAL.creamDark, MS);
  // Arched door facing the market terrace
  vb.fillGrid(cx - 2, y0 + 1, cz + 6, cx + 2, y0 + 5, cz + 7, PAL.timberDark, MI);
  vb.fillGrid(cx - 1, y0 + 1, cz + 6, cx + 1, y0 + 5, cz + 7, PAL.timber, MI);
  vb.setCell(cx, y0 + 3, cz + 7, PAL.gold, GDM);

  // Timber-and-frost shaft
  timberFrameBox(vb, cx - 6, y0 + 6, cz - 6, cx + 6, y0 + 21, cz + 6, [y0 + 6, y0 + 13, y0 + 20]);
  for (const wy of [y0 + 9, y0 + 16]) {
    vb.fillGrid(cx - 4, wy, cz + 5, cx - 2, wy + 3, cz + 6, PAL.warmGlow, EM);
    vb.fillGrid(cx + 2, wy, cz + 5, cx + 4, wy + 3, cz + 6, PAL.warmGlow, EM);
    vb.fillGrid(cx + 5, wy, cz - 1, cx + 6, wy + 3, cz + 1, PAL.warmGlow, EM);
  }

  // Stepped snow-eave #1
  const eave = (yy: number, r: number): void => {
    vb.fillGrid(cx - r, yy, cz - r, cx + r, yy + 1, cz + r, PAL.shingleDark, MI);
    vb.fillGrid(cx - r + 1, yy + 1, cz - r + 1, cx + r - 1, yy + 2, cz + r - 1, PAL.shingle, MI);
    for (let gx = cx - r; gx < cx + r; gx++) {
      for (let gz = cz - r; gz < cz + r; gz++) {
        const ring = gx === cx - r || gx === cx + r - 1 || gz === cz - r || gz === cz + r - 1;
        if (ring && vnoise2(gx * 0.35 + yy, gz * 0.35) > 0.4) vb.setCell(gx, yy + 1, gz, PAL.snow, MI);
      }
    }
  };
  eave(y0 + 21, 9);

  // Belfry clock stage
  timberFrameBox(vb, cx - 7, y0 + 23, cz - 7, cx + 7, y0 + 36, cz + 7, [y0 + 23, y0 + 35]);
  // Recessed warm dial surround on all four faces (live hands sit on the south face)
  for (let a = -5; a <= 5; a++) {
    for (let b = -5; b <= 5; b++) {
      const r = Math.hypot(a + 0.0, b + 0.0);
      if (r > 5.6) continue;
      const col = r > 4.6 ? PAL.gold : PAL.creamLight;
      const o = r > 4.6 ? GDM : MI;
      const gy = TOWER_DIAL_Y + b;
      vb.setCell(cx + a, gy, cz + 6, col, o);
      vb.setCell(cx + 6, gy, cz + a, col, o);
      vb.setCell(cx - 7, gy, cz + a, col, o);
    }
  }
  eave(y0 + 36, 10);

  // Steep stepped spire roof with snow shoulders
  let r = 8;
  let gy = y0 + 38;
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
  const mx0 = cx + 8;
  const mz0 = cz + 2;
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
  tenPillar(cx - 8, 3, cz - 4, PAL.rose, PAL.roseLight);
  tenPillar(cx + 6, 3, cz - 7, PAL.crystalDeep, PAL.crystal);
  tenPillar(cx - 2, 6, cz - 11, PAL.gold, PAL.goldPale);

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
const DOME_R = 11;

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
        const rib = ax < 1 || az < 1 || Math.abs(ax - az) < 0.75 || gy === 2 || gy === 8;
        // Door arch faces the lagoon footbridge (west)
        const door = dx < -DOME_R + 4 && az < 2.5 && gy < 8;
        if (door) continue;
        if (rib) vb.setCell(gx, gy, gz, PAL.frostIron, MI);
        else vb.setCell(gx, gy, gz, PAL.glass, GL);
      }
    }
  }
  // Door frame
  for (let gy = 1; gy < 9; gy++) {
    vb.setCell(cx - DOME_R, gy, cz - 3, PAL.frostIron, MI);
    vb.setCell(cx - DOME_R, gy, cz + 2, PAL.frostIron, MI);
  }
  vb.fillGrid(cx - DOME_R, 8, cz - 3, cx - DOME_R + 1, 9, cz + 3, PAL.frostIron, MI);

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
const CABIN = { x0: -50, x1: -28, z0: 24, z1: 42, wallTop: 10 };

function cabinWindow(vb: VoxelBuilder, axis: 'x' | 'z', fixed: number, a0: number, y0: number): void {
  for (let a = 0; a < 5; a++) {
    for (let b = 0; b < 5; b++) {
      const muntin = a === 2 || b === 2;
      const col = muntin ? PAL.timberDark : b >= 3 ? PAL.warmGlow : PAL.emberHot;
      const o = muntin ? MI : EM;
      if (axis === 'z') vb.setCell(a0 + a, y0 + b, fixed, col, o);
      else vb.setCell(fixed, y0 + b, a0 + a, col, o);
    }
  }
}

function sculptCabin(ctx: SculptCtx): void {
  const { vb } = ctx;
  const { x0, x1, z0, z1, wallTop } = CABIN;

  // Stone footing + plank floor
  vb.fillGrid(x0 - 1, 0, z0 - 1, x1 + 1, 1, z1 + 1, PAL.cobbleDark, MS);
  for (let gz = z0 + 1; gz < z1 - 1; gz++) {
    vb.fillGrid(x0 + 1, 0, gz, x1 - 1, 1, gz + 1, (gz >> 1) % 2 === 0 ? PAL.plank : PAL.timberLight, MI);
  }
  // Log walls
  for (let gx = x0; gx < x1; gx++) {
    for (let gz = z0; gz < z1; gz++) {
      const ex = gx === x0 || gx === x1 - 1;
      const ez = gz === z0 || gz === z1 - 1;
      if (!ex && !ez) continue;
      for (let gy = 1; gy < wallTop; gy++) {
        const corner = ex && ez;
        const col = corner || gy === wallTop - 1 ? PAL.timberDark : gy % 2 === 0 ? PAL.timber : PAL.timberLight;
        vb.setCell(gx, gy, gz, col, MI);
      }
    }
  }
  // Front door + warm golden paned windows
  vb.fillGrid(-42, 1, z1 - 1, -37, 9, z1, PAL.timberDark, MI);
  vb.fillGrid(-41, 1, z1 - 1, -38, 8, z1, 0x8f5a3a, MI);
  vb.fillGrid(-40, 5, z1 - 1, -39, 7, z1, PAL.warmGlow, EM);
  vb.setCell(-39, 4, z1, PAL.gold, GDM);
  cabinWindow(vb, 'z', z1 - 1, -48, 3);
  cabinWindow(vb, 'z', z1 - 1, -35, 3);
  cabinWindow(vb, 'x', x1 - 1, 30, 3);
  cabinWindow(vb, 'x', x0, 30, 3);
  for (const wx of [-48, -35]) {
    vb.fillGrid(wx - 1, 2, z1, wx + 6, 3, z1 + 1, PAL.plank, MI); // sills
  }
  // Door lantern
  vb.setCell(-36, 7, z1, PAL.timberDark, MI);
  vb.setCell(-36, 6, z1, PAL.warmGlow, EM);

  // --- Dollhouse interior (revealed by the roof cutaway) ---
  // Stone fireplace with crackling amber coals
  vb.fillGrid(-43, 1, z0 + 1, -35, 7, z0 + 3, PAL.creamDark, MS);
  vb.fillGrid(-43, 6, z0 + 1, -35, 7, z0 + 3, PAL.cream, MS);
  vb.fillGrid(-41, 1, z0 + 1, -37, 4, z0 + 3, PAL.indigoDark, MI);
  for (let gx = -41; gx < -37; gx++) {
    vb.setCell(gx, 1, z0 + 1, (gx & 1) === 0 ? PAL.emberHot : PAL.ember, EM);
    vb.setCell(gx, 1, z0 + 2, (gx & 1) === 0 ? PAL.ember : PAL.emberDeep, EM);
  }
  vb.setCell(-40, 2, z0 + 1, PAL.emberHot, EM);
  vb.setCell(-39, 2, z0 + 1, PAL.ember, EM);
  vb.fillGrid(-44, 7, z0 + 1, -34, 8, z0 + 4, PAL.timberDark, MI); // mantle
  vb.setCell(-43, 6, z0 + 3, PAL.rose, MI); // tiny stockings
  vb.setCell(-36, 6, z0 + 3, PAL.crystalPale, MI);
  vb.fillGrid(-40, 8, z0 + 1, -38, 9, z0 + 2, PAL.gold, GDM); // mantle clock
  // Purple-and-pink woven rug
  for (let gx = -45; gx < -33; gx++) {
    for (let gz = z0 + 5; gz < z0 + 12; gz++) {
      const border = gx === -45 || gx === -34 || gz === z0 + 5 || gz === z0 + 11;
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
  // Tiny cocoa table with two mugs
  vb.fillGrid(-32, 1, z0 + 8, -31, 3, z0 + 9, PAL.timberDark, MI);
  vb.fillGrid(-33, 3, z0 + 7, -30, 4, z0 + 10, PAL.plank, MI);
  vb.setCell(-33, 4, z0 + 7, 0xf9a8d4, MI);
  vb.setCell(-31, 4, z0 + 9, 0xf9a8d4, MI);
  // Plush pet bed
  vb.fillGrid(-35, 1, z0 + 1, -30, 2, z0 + 5, PAL.rose, MI);
  vb.fillGrid(-34, 1, z0 + 2, -31, 2, z0 + 4, PAL.crystalPale, MI);
  vb.fillGrid(-35, 2, z0 + 1, -30, 3, z0 + 2, PAL.roseLight, MI);

  // --- Curling stone chimney up the back gable ---
  for (let gy = 0; gy < 27; gy++) {
    const jog = gy >= 17 ? 1 : 0;
    for (let gx = -41 + jog; gx < -37 + jog; gx++) {
      for (let gz = z0 - 3; gz < z0; gz++) {
        const h = ctx.ultra ? hash3((gx + (gy & 1)) >> 1, gy, gz) : 0;
        vb.setCell(gx, gy, gz, tone3(PAL.cobble, PAL.cream, PAL.cobbleDark, h), MS);
      }
    }
  }
  vb.fillGrid(-41, 27, z0 - 4, -35, 28, z0 + 1, PAL.creamDark, MS);
  vb.fillGrid(-40, 28, z0 - 4, -38, 29, z0 - 2, PAL.snow, MI);
  vb.fillGrid(-39, 28, z0 - 2, -37, 29, z0 - 1, PAL.indigoDark, MI);

  // --- Front porch: deck, posts, firewood under the eaves ---
  for (let gx = x0; gx < x1; gx++) {
    vb.fillGrid(gx, 0, z1, gx + 1, 1, z1 + 4, ((gx - x0) >> 1) % 2 === 0 ? PAL.plank : PAL.timberLight, MI);
  }
  for (const px of [x0, x1 - 1]) {
    vb.fillGrid(px, 1, z1 + 3, px + 1, 11, z1 + 4, PAL.timberDark, MI);
    vb.fillGrid(px, 3, z1, px + 1, 4, z1 + 3, PAL.timber, MI); // side rail
    vb.fillGrid(px, 1, z1 + 1, px + 1, 3, z1 + 2, PAL.timber, MI);
  }
  for (let gx = x0 + 1; gx < x0 + 5; gx++) {
    for (let gy = 1; gy < 4; gy++) {
      const end = (gx + gy) % 2 === 0;
      vb.fillGrid(gx, gy, z1 + 1, gx + 1, gy + 1, z1 + 3, end ? PAL.timberLight : PAL.timber, MI);
      vb.setCell(gx, gy, z1 + 2, end ? PAL.plank : PAL.timberLight, MI);
    }
  }
  planter(ctx, x0 + 1, 0, z1 + 5, 6, true, [PAL.rose, PAL.roseLight, PAL.crystalPale]);

  // --- Firewood nook: lean-to on the west wall ---
  const nx = x0 - 5;
  for (let gz = 30; gz < 35; gz++) {
    for (let gy = 0; gy < 4; gy++) {
      vb.fillGrid(nx + 1, gy, gz, nx + 5, gy + 1, gz + 1, (gy + gz) % 2 === 0 ? PAL.timberLight : PAL.timber, MI);
      vb.setCell(nx + 1, gy, gz, (gy + gz) % 2 === 0 ? PAL.plank : PAL.timberLight, MI);
    }
  }
  vb.fillGrid(nx, 0, 29, nx + 1, 5, 30, PAL.timberDark, MI);
  vb.fillGrid(nx, 0, 35, nx + 1, 5, 36, PAL.timberDark, MI);
  vb.fillGrid(nx - 1, 5, 28, nx + 2, 6, 37, PAL.shingleDark, MI);
  vb.fillGrid(nx + 2, 6, 28, nx + 5, 7, 37, PAL.shingle, MI);
  vb.fillGrid(nx - 1, 6, 28, nx + 2, 7, 37, PAL.snow, MI);
  vb.fillGrid(nx + 2, 7, 28, nx + 4, 8, 37, PAL.snow, MI);
}

/** Steep lavender-shingle gable roof, built in its own builder so it can slide as one mesh. */
function sculptCabinRoof(vb: VoxelBuilder, ultra: boolean): void {
  const { x0, x1, z0, z1, wallTop } = CABIN;
  const rx0 = x0 - 2;
  const rx1 = x1 + 2;
  const rz0 = z0;
  const rz1 = z1 + 5;
  const dOf = (gx: number): number => Math.min(gx - rx0, rx1 - 1 - gx);
  const maxD = Math.floor((rx1 - rx0 - 1) / 2);
  for (let gx = rx0; gx < rx1; gx++) {
    const d = dOf(gx);
    const ry = wallTop - 1 + d;
    for (let gz = rz0; gz < rz1; gz++) {
      const course = d % 2 === 0 ? PAL.shingle : PAL.shingleDark;
      const light = ultra && hash2(gx, gz >> 1) > 0.8;
      const fascia = gz === rz1 - 1;
      vb.setCell(gx, ry, gz, fascia ? PAL.timberDark : course, MI);
      vb.setCell(gx, ry + 1, gz, fascia ? PAL.timber : light ? PAL.shingleLight : course, MI);
      // Snow dusting: thick on the upper courses, slid-off patches lower down
      const patch = vnoise2(gz * 0.33 + 9.5, d * 0.7 + (gx < (rx0 + rx1) / 2 ? 0 : 20)) > 0.56;
      if (d >= 8 || (d >= 2 && patch)) vb.setCell(gx, ry + 2, gz, PAL.snow, MI);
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
  // Plaster gables with timber framing (front gable sits back under the porch eave)
  for (const gz of [z1 - 1, z0]) {
    for (let gx = x0; gx < x1; gx++) {
      const top = wallTop - 1 + dOf(gx);
      for (let gy = wallTop; gy < top; gy++) {
        const frame = gy === wallTop || gx === x0 + 10 || gx === x0 + 11 || gy === top - 1;
        vb.setCell(gx, gy, gz, frame ? PAL.timberDark : PAL.plaster, MI);
      }
    }
  }
  // Round attic window glowing in the front gable
  vb.fillGrid(x0 + 9, wallTop + 3, z1 - 1, x0 + 13, wallTop + 7, z1, PAL.timberDark, MI);
  vb.fillGrid(x0 + 10, wallTop + 4, z1 - 1, x0 + 12, wallTop + 6, z1, PAL.warmGlow, EM);
}

// ---------------------------------------------------------------------------
// FOOTBRIDGES, TOYS & SMALL STREET FURNITURE
// ---------------------------------------------------------------------------
interface WalkPatch {
  x0: number;
  x1: number;
  z0: number;
  z1: number;
  height: (x: number, z: number) => number;
}

const MAIN_BRIDGE = { x0: 14, len: 12, z0: 38, z1: 45, profile: [0, 1, 1, 2, 2, 2, 2, 2, 2, 1, 1, 0] };
const T1_BRIDGE = { x0: 9, len: 10, z0: -20, z1: -15, profile: [0, 1, 1, 1, 1, 1, 1, 1, 1, 0] };

function sculptArchBridge(
  ctx: SculptCtx,
  spec: { x0: number; len: number; z0: number; z1: number; profile: number[] },
  baseY: number,
  openFrom: number,
  openTo: number,
): void {
  const { vb } = ctx;
  const { x0, len, z0, z1, profile } = spec;
  for (let i = 0; i < len; i++) {
    const gx = x0 + i;
    const h = baseY + profile[i];
    const lo = i >= openFrom && i <= openTo ? h : baseY;
    vb.fillGrid(gx, lo, z0, gx + 1, h + 1, z1, i % 2 === 0 ? PAL.plank : PAL.timberLight, MI);
    vb.fillGrid(gx, lo, z0, gx + 1, h + 1, z0 + 1, PAL.timber, MI);
    vb.fillGrid(gx, lo, z1 - 1, gx + 1, h + 1, z1, PAL.timber, MI);
    const post = i === 0 || i === len - 1 || i === Math.floor(len / 3) || i === len - 1 - Math.floor(len / 3);
    for (const gz of [z0, z1 - 1]) {
      vb.setCell(gx, h + 2, gz, PAL.timberDark, MI);
      if (post) {
        vb.fillGrid(gx, h + 1, gz, gx + 1, h + 4, gz + 1, PAL.timber, MI);
        vb.setCell(gx, h + 4, gz, PAL.snow, MI);
      } else if (i > 2 && i < len - 3) {
        vb.setCell(gx, h + 3, gz, PAL.snow, MI); // snow-dusted hand rail
      }
    }
  }
}

function bridgeWalkPatch(spec: { x0: number; len: number; z0: number; z1: number; profile: number[] }, baseY: number): WalkPatch {
  return {
    x0: spec.x0 * U,
    x1: (spec.x0 + spec.len) * U,
    z0: (spec.z0 + 1) * U,
    z1: (spec.z1 - 1) * U,
    height: (x) => {
      const i = clamp(Math.floor(x / U) - spec.x0, 0, spec.len - 1);
      return (baseY + spec.profile[i] + 1) * U;
    },
  };
}

const COCOA = { x: 4, z: 44 }; // grid centre of the Hot Cocoa Cart
const MAILBOX = { x: -34, z: 52 };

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

  // Frozen stepping stones across the east channel
  vb.fillGrid(44, -3, 9, 47, -1, 12, PAL.cream, MS);
  vb.fillGrid(45, -3, 12, 48, -1, 15, PAL.creamLight, MS);
  vb.fillGrid(44, -1, 10, 46, 0, 11, PAL.snow, MI);

  // Plaza lamp posts + framed planters on the diagonals (clear of the pet patrol ring)
  const pcx = G(PLAZA.x);
  const pcz = G(PLAZA.z);
  planter(ctx, pcx - 14, 0, pcz - 12, 6, false, [PAL.rose, PAL.crystalPale, PAL.roseLight]);
  planter(ctx, pcx + 11, 0, pcz - 14, 6, false, [PAL.crystalPale, PAL.rose, PAL.goldPale]);
  lampPost(ctx, -25, 0, 16, 7);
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

/** Static rock fragments tucked beneath the rim, clear of both waterfalls and all four orbital islets. */
const SHARDS: ShardSpec[] = [
  { x: -16.5, y: -9, z: 10.5, r: 3.0, depth: 8, topper: 'pine' },
  { x: 15.5, y: -12.5, z: 12, r: 3.3, depth: 9, topper: 'crystal' },
  { x: -19.5, y: -6, z: -3.5, r: 1.7, depth: 4.5, topper: 'crystal' },
  { x: 18.5, y: -7.5, z: -10, r: 2.2, depth: 6, topper: 'pine' },
  { x: -9.5, y: -17.5, z: 14, r: 2.0, depth: 5.5, topper: 'bare' },
  { x: 10, y: -20.5, z: 15, r: 1.6, depth: 4.5, topper: 'crystal' },
  { x: -14, y: -15.5, z: -12, r: 3.0, depth: 8, topper: 'pine' },
  { x: 8.5, y: -16, z: -16, r: 2.3, depth: 6.5, topper: 'crystal' },
  { x: -3.5, y: -22.5, z: 16, r: 1.4, depth: 4, topper: 'bare' },
  { x: -20, y: -13.5, z: 3.5, r: 1.5, depth: 4.5, topper: 'crystal' },
  { x: 2, y: -23.5, z: -17, r: 1.8, depth: 5, topper: 'bare' },
  { x: -12.5, y: -4.5, z: 15.5, r: 1.4, depth: 3.5, topper: 'bare' },
  { x: 12.5, y: -5, z: 15.8, r: 1.5, depth: 4, topper: 'pine' },
  { x: -21.5, y: -19, z: -7, r: 2.1, depth: 6, topper: 'crystal' },
  { x: 20, y: -21, z: 9, r: 2.4, depth: 6.5, topper: 'pine' },
  { x: 16, y: -24, z: -13, r: 1.9, depth: 5, topper: 'crystal' },
  { x: -17.5, y: -24, z: 12, r: 2.2, depth: 6, topper: 'bare' },
  { x: 1.5, y: -27, z: 19.5, r: 1.7, depth: 3.5, topper: 'crystal' },
  // Great low shards rising out of the cloud sea
  { x: -24, y: -17, z: 13, r: 3.8, depth: 10, topper: 'pine' },
  { x: 25, y: -18.5, z: -3, r: 3.6, depth: 9.5, topper: 'pine' },
  { x: -8, y: -21, z: -22, r: 3.4, depth: 9, topper: 'crystal' },
  { x: 11, y: -22, z: 21, r: 3.2, depth: 8, topper: 'crystal' },
  { x: 24, y: -9, z: 14, r: 2.6, depth: 7, topper: 'pine' },
  { x: -25, y: -8.5, z: -8, r: 2.6, depth: 7, topper: 'crystal' },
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
  if (outlineField(x, z) < 0.9) return false;
  for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as [number, number][]) {
    const n = surfaceAt(x + dx * radius, z + dz * radius);
    if (Math.abs(n.h - c.h) > 0.25 || n.kind !== K_SNOW || !Number.isNaN(n.water)) return false;
  }
  return waterAt(x, z, 1.1) === null;
}

function treeAllowed(x: number, z: number): boolean {
  if (Math.hypot(x - PLAZA.x, z - PLAZA.z) < 5) return false;
  if (x > -13.4 && x < -0.5 && z > 4.6 && z < 15.5) return false; // cabin, easel & sanctuary lawn
  if (Math.hypot(x + 10.4, z - 1.2) < 4.7) return false; // forge
  if (x > -0.5 && x < 9.2 && z > -0.5 && z < 15) return false; // lagoon, bridge, cocoa cart
  if (Math.hypot(x - DOME.x, z - DOME.z) < 4.0) return false;
  if (Math.hypot(x - QUARRY.x, z - QUARRY.z) < 5.2) return false;
  if (x > 4.2 && x < 13.9 && z > -11 && z < -3.2) return false; // tower + market
  if (x > -5.4 && x < 2.4 && z > -9.4 && z < -5.6) return false; // aurora arch overlook
  if (Math.hypot(x - 3.2, z + 9.7) < 2.6) return false; // spring
  if (x > -7.6 && x < -1 && z > -6.4 && z < 1.2) return false; // stairs S1 / S2
  if (x > -7.4 && x < -3.4 && z > -1.9 && z < 3.3) return false; // snowman trio glade
  if (x > -3.8 && x < 1.4 && z > -13.2 && z < -10) return false; // summit stairs
  if (Math.hypot(x - SUMMIT.x, z - SUMMIT.z) < 3.1) return false; // crag + crown
  for (const p of PATHS) if (polyDist(x, z, p) < 1.0) return false;
  return true;
}

function dressTerrain(ctx: SculptCtx, t: Terrain): WaterfallSpec[] {
  const { vb, ultra } = ctx;

  // --- Snow-laden pines grouped on ledges, shelves and the outer lobes ---
  const cell = 2.3;
  const planted: [number, number][] = [];
  for (let ix = -8; ix <= 8; ix++) {
    for (let iz = -8; iz <= 7; iz++) {
      const jx = hash3(ix, 11, iz);
      const jz = hash3(ix, 13, iz);
      const x = ix * cell + (jx - 0.5) * 1.5;
      const z = iz * cell + (jz - 0.5) * 1.5;
      if (!treeAllowed(x, z) || !isCalmSnow(x, z, 0.6)) continue;
      const sf = surfaceAt(x, z);
      const pick = hash3(ix, 17, iz);
      const density = sf.h >= T3 - 1 ? 0.7 : sf.h >= T1 - 1 ? 0.92 : 0.72;
      if (pick > density) continue;
      if (!ultra && pick > density * 0.62) continue; // Tablet Cozy keeps roughly 60% of the grove
      let size = 1 + Math.floor(hash3(ix, 19, iz) * 3);
      if (z > 9 || sf.h >= T3 - 1) size = Math.min(size, 2);
      const top = terrainTopAt(t, x, z);
      if (top < -100) continue;
      pine(ctx, G(x), G(top), G(z), size);
      planted.push([x, z]);
    }
  }
  // Second pass thickens the groves: pines only join where they stand clear of an existing trunk
  for (let ix = -9; ix <= 9; ix++) {
    for (let iz = -9; iz <= 8; iz++) {
      const x = (ix + 0.5) * cell + (hash3(ix, 23, iz) - 0.5) * 1.4;
      const z = (iz + 0.5) * cell + (hash3(ix, 29, iz) - 0.5) * 1.4;
      if (!treeAllowed(x, z) || !isCalmSnow(x, z, 0.5)) continue;
      if (planted.some(([px, pz]) => Math.hypot(px - x, pz - z) < 1.6)) continue;
      if (hash3(ix, 31, iz) > (ultra ? 0.96 : 0.45)) continue;
      const sf = surfaceAt(x, z);
      let size = 1 + Math.floor(hash3(ix, 37, iz) * 2.6);
      if (z > 9 || sf.h >= T3 - 1) size = Math.min(size, 2);
      const top = terrainTopAt(t, x, z);
      if (top < -100) continue;
      pine(ctx, G(x), G(top), G(z), size);
      planted.push([x, z]);
    }
  }

  // --- Upward crystal outcrops at deliberate focal spots ---
  const outcrops: [number, number, number, number[]][] = [
    [SUMMIT.x + 0.2, SUMMIT.z + 0.1, 2, [PAL.crystal, PAL.crystalPale, PAL.rose]],
    [5.4, -10.4, 1, [PAL.iceCrystal, PAL.ice, PAL.iceCrystalDeep]],
    [-13.6, 3.4, 1, [PAL.crystal, PAL.crystalPale, PAL.rose]],
    [14.6, 7.6, 1, [PAL.rose, PAL.roseLight, PAL.crystalPale]],
    [-9.2, -8.6, 1, [PAL.crystal, PAL.rose, PAL.crystalPale]],
  ];
  outcrops.forEach(([x, z, size, cols], i) => {
    const top = terrainTopAt(t, x, z);
    if (top > -100) crystalCluster(ctx, G(x), G(top), G(z), size, 1, cols, 700 + i);
  });

  // --- Glowing geode clusters hanging from the keel fangs ---
  const hangers: [number, number, number][] = [
    [-1.5, -2.5, 3],
    [8.5, 3.5, 2],
    [-9.5, 6, 2],
    [3, -10.5, 2],
    [-6, 3, 2],
    [5, -4, 2],
    [2, 3, 2],
    [0, 8.5, 2],
    [-8, -6, 1],
    [11.5, -3, 1],
    [-12.5, 1, 1],
    [12, 7.5, 1],
    [-4, -11.5, 1],
    [6.5, 10, 1],
    [-11, 10.5, 1],
    [-3.5, 11, 1],
  ];
  hangers.forEach(([x, z, size], i) => {
    const bottom = terrainBottomAt(t, x, z);
    const cols = i % 3 === 0 ? [PAL.crystal, PAL.crystalPale, PAL.rose] : i % 3 === 1 ? [PAL.rose, PAL.roseLight, PAL.crystalPale] : [PAL.crystalDeep, PAL.crystal, PAL.iceCrystal];
    crystalCluster(ctx, G(x), G(bottom) - 1, G(z), size, -1, cols, 900 + i);
  });

  // --- Geode crystals budding from the tips of the longest keel fangs ---
  let fangSeed = 0;
  for (let ix = -8; ix <= 8; ix++) {
    for (let iz = -8; iz <= 8; iz++) {
      const f = keelFangAt(ix, iz);
      if (!f || f.len < 5 || outlineField(f.x, f.z) < 2.6) continue;
      fangSeed++;
      if (!ultra && fangSeed % 2 === 0) continue;
      const bottom = terrainBottomAt(t, f.x, f.z);
      const cols =
        fangSeed % 3 === 0
          ? [PAL.crystal, PAL.crystalPale, PAL.rose]
          : fangSeed % 3 === 1
            ? [PAL.rose, PAL.roseLight, PAL.crystalPale]
            : [PAL.iceCrystal, PAL.crystalPale, PAL.crystalDeep];
      crystalCluster(ctx, G(f.x), G(bottom) - 1, G(f.z), f.len > 8 ? 2 : 1, -1, cols, 1300 + fangSeed);
    }
  }

  // --- Drifting keel shards: snow-capped rock fragments that make the island an archipelago ---
  SHARDS.forEach((sh, i) => {
    // Tablet Cozy keeps every great shard and half of the small ones
    if (!ultra && sh.r < 2.5 && i % 2 === 1) return;
    floatingShard(ctx, sh, 1500 + i * 7);
    if (!ultra || sh.r < 2.2) return;
    // A trail of pebble-shards drifting beside each larger fragment
    const pebbles = sh.r > 3 ? 4 : 3;
    for (let p = 0; p < pebbles; p++) {
      const ang = hash3(i, 41, p) * Math.PI * 2;
      const dist = sh.r + 1.3 + hash3(i, 43, p) * 1.5;
      const px = sh.x + Math.cos(ang) * dist;
      const pz = sh.z + Math.sin(ang) * dist;
      if (Math.hypot(px - 4.4, pz - 16.8) < 2.6 || Math.hypot(px - 17.9, pz - 3) < 2.6) continue;
      floatingShard(
        ctx,
        {
          x: px,
          y: sh.y - 1.5 + hash3(i, 47, p) * 4,
          z: pz,
          r: 0.6 + hash3(i, 53, p) * 0.4,
          depth: 1.5 + hash3(i, 59, p) * 1.2,
          topper: 'bare',
        },
        1900 + i * 11 + p,
      );
    }
  });

  // --- Snow-capped boulder groups resting on the wild drifts (never on paths or lawns) ---
  if (ultra) {
    for (let ix = -8; ix <= 8; ix++) {
      for (let iz = -8; iz <= 7; iz++) {
        if (hash3(ix, 61, iz) > 0.3) continue;
        const bx = (ix + 0.5) * 2.1 + (hash3(ix, 67, iz) - 0.5) * 1.2;
        const bz = (iz + 0.5) * 2.1 + (hash3(ix, 71, iz) - 0.5) * 1.2;
        if (!treeAllowed(bx, bz) || !isCalmSnow(bx, bz, 0.5)) continue;
        if (planted.some(([px, pz]) => Math.hypot(px - bx, pz - bz) < 1.1)) continue;
        const top = terrainTopAt(t, bx, bz);
        if (top < -100) continue;
        const high = surfaceAt(bx, bz).h >= T1 - 1;
        const base = high ? PAL.cream : PAL.slateLight;
        const dark = high ? PAL.creamDark : PAL.slate;
        boulder(ctx, G(bx), G(top), G(bz), 3, base, dark);
        boulder(ctx, G(bx) + 3, G(top), G(bz) + 2, 2, base, dark);
        if (hash3(ix, 73, iz) > 0.5) boulder(ctx, G(bx) - 2, G(top), G(bz) + 3, 2, base, dark);
      }
    }
  }

  // --- Translucent icicle curtains dripping from the rim snow lips ---
  const s = t.s;
  for (let cj = t.minJ - 1; cj <= t.minJ + t.d; cj++) {
    for (let ci = t.minI - 1; ci <= t.minI + t.w; ci++) {
      const idx = terrainIndex(t, ci, cj);
      const overLand = idx >= 0 && t.exists[idx] === 1;
      for (let k = Math.round(-1 / s); k <= Math.round(G(T3 + 3) / s); k++) {
        if (!t.lip.has(cellKey(ci, k, cj))) continue;
        // Over a lower terrace the icicles need clear air beneath the drift to hang in
        const room = overLand ? (k - t.top[idx]) * s - 2 : 99;
        if (room < 2 || (overLand && t.waterTop[idx] !== NO_WATER)) break;
        for (let fx = 0; fx < s; fx++) {
          for (let fz = 0; fz < s; fz++) {
            const gx = ci * s + fx;
            const gz = cj * s + fz;
            const n = vnoise2(gx * U * 1.1 + 5.5, gz * U * 1.1 + 9.5);
            if (n < (ultra ? 0.43 : 0.6)) continue;
            const len = Math.min(room, 1 + Math.round((n - 0.5) * 18 + hash2(gx, gz) * 1.6));
            for (let q = 1; q <= len; q++) {
              vb.setCell(gx, k * s - q, gz, q > len - 2 ? PAL.glass : PAL.ice, GL);
            }
          }
        }
        break;
      }
    }
  }

  // --- Overhanging stone spouts + two bold plunging rim waterfalls ---
  const falls: WaterfallSpec[] = [];
  const makeFall = (id: string, sx: number, sz: number, dx: number, dz: number): void => {
    // March the channel centreline until the drawn terrain ends
    let px = sx;
    let pz = sz;
    for (let i = 0; i < 200; i++) {
      const idx = terrainIndex(t, Math.floor(px / t.cu), Math.floor(pz / t.cu));
      if (idx < 0 || !t.exists[idx]) break;
      px += dx * 0.1;
      pz += dz * 0.1;
    }
    const gx = G(px);
    const gz = G(pz);
    const along = Math.abs(dz) > Math.abs(dx) ? 'z' : 'x';
    const sign = along === 'z' ? Math.sign(dz) : Math.sign(dx);
    const wy = G(WATER_T0) - 1; // water surface cell
    const reach = 5;
    const fill = (a0: number, a1: number, c0: number, c1: number, y0: number, y1: number, col: number, o: VoxelAddOptions): void => {
      // a = along-axis offset from the rim, c = cross-axis offset from the channel centre
      for (let a = a0; a < a1; a++) {
        for (let c = c0; c < c1; c++) {
          const cellX = along === 'z' ? gx + c : gx + sign * a;
          const cellZ = along === 'z' ? gz + sign * a : gz + c;
          for (let y = y0; y < y1; y++) vb.setCell(cellX, y, cellZ, col, o);
        }
      }
    };
    fill(-4, reach, -4, 4, wy - 2, wy, PAL.cream, MS); // trough floor
    fill(-4, reach, -4, -3, wy, wy + 3, PAL.creamLight, MS); // cheek walls
    fill(-4, reach, 3, 4, wy, wy + 3, PAL.creamLight, MS);
    fill(-2, reach, -4, -3, wy + 3, wy + 4, PAL.snow, MI);
    fill(-2, reach, 3, 4, wy + 3, wy + 4, PAL.snow, MI);
    fill(-3, 3, -3, 3, wy - 4, wy - 2, PAL.creamDark, MS); // stepped corbels
    fill(-3, 1, -2, 2, wy - 6, wy - 4, PAL.slate, MS);
    fill(0, reach, -3, 3, wy, wy + 1, PAL.water, WT);
    // The plunge: a 6-wide, 2-deep voxel curtain with foam lanes, fraying into the mist
    const bottom = G(-19);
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
      bottomPos: new THREE.Vector3(lipX + dx * 0.4, -19.5, lipZ + dz * 0.4),
      width: 1.5,
      color: PAL.foam,
    });
  };
  makeFall('wf-south', 4.7, 11.0, -0.089, 0.996);
  makeFall('wf-east', 12.5, 3.0, 1, 0);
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
const FOUNTAIN = { x: -8, z: 46 };
const SNOWMEN: { x: number; z: number; kind: 0 | 1 | 2 }[] = [
  { x: -26, z: 0, kind: 0 },
  { x: -19, z: 1, kind: 1 },
  { x: -23, z: 6, kind: 2 },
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
  // Plaza ring
  const pcx = G(PLAZA.x);
  const pcz = G(PLAZA.z);
  const c: [number, number][] = [[pcx - 10, pcz - 10], [pcx + 10, pcz - 10], [pcx + 10, pcz + 10], [pcx - 10, pcz + 10]];
  for (const [gx, gz] of c) post(gx, gz, 0, 13);
  for (let i = 0; i < 4; i++) {
    const a = c[i];
    const b = c[(i + 1) % 4];
    garland(a[0], a[1], b[0], b[1], 12, 3);
  }
  // Lagoon footbridge rails
  const { x0, len, z0, z1 } = MAIN_BRIDGE;
  for (const gz of [z0 - 1, z1]) {
    post(x0 - 1, gz, 0, 10);
    post(x0 + len, gz, 0, 10);
    garland(x0 - 1, gz, x0 + len, gz, 9, 2);
  }
}

function sculptAuroraArch(vb: VoxelBuilder): void {
  const cx = G(-1.5);
  const cz = G(-7.5);
  const y0 = G(T2);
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
// ASSEMBLY
// ---------------------------------------------------------------------------
const PATROL_NODES: [number, number][] = [
  [-2.6, 5.5], // 0 plaza W
  [-1.9, 7.4], // 1 plaza SW
  [0, 8.1], // 2 plaza S
  [1.9, 7.4], // 3 plaza SE
  [2.6, 5.5], // 4 plaza E
  [1.9, 3.6], // 5 plaza NE
  [0, 2.9], // 6 plaza N
  [-1.9, 3.6], // 7 plaza NW
  [-3.4, 9.95], // 8 cabin path
  [-4.5, 12.1], // 9 path corner
  [-7.0, 12.1], // 10 lawn path
  [-9.75, 12.1], // 11 porch approach
  [-9.75, 11.0], // 12 porch centre
  [-7.8, 11.0], // 13 porch east
  [-10.6, 11.0], // 14 porch west
  [2.6, 10.375], // 15 bridge approach W
  [4.25, 10.375], // 16 bridge west span
  [5.75, 10.375], // 17 bridge east span
  [7.1, 10.375], // 18 bridge approach E
  [7.1, 9.2], // 19 dome garden path
];
const PATROL_EDGES: [number, number][] = [
  [0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 6], [6, 7], [7, 0],
  [2, 8], [8, 9], [9, 10], [10, 11], [11, 12], [12, 13], [12, 14],
  [3, 15], [15, 16], [16, 17], [17, 18], [18, 19],
];
const PET_PAD_NODES: Record<string, number> = {
  pip: 2,
  mochi: 4,
  luna: 0,
  waddles: 15,
  clover: 9,
  sparkle: 12,
};

function invisibleBox(w: number, h: number, d: number): THREE.Mesh {
  return new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshBasicMaterial({ visible: false }));
}

export function buildFrostcrystalIsland(
  initialMosaic = createStarterMosaic(),
  options: IslandBuildOptions = {},
): IslandSpec {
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

  // ===== 1) Fixed landmark & street sculpts (authored before terrain so AO can see them) =====
  sculptBeacon(ctx);
  sculptForge(ctx);
  sculptClockTower(ctx);
  sculptQuarry(ctx);
  sculptDome(ctx);
  sculptCabin(ctx);
  sculptArchBridge(ctx, MAIN_BRIDGE, 0, 3, 8);
  sculptArchBridge(ctx, T1_BRIDGE, G(T1), 2, 7);
  sculptToys(ctx);

  // ===== 2) Terrain shell (strata, tiers, lagoon, cascade, keel) =====
  const terrain = generateTerrain(lod, (gx, gy, gz) => vb.isOpaqueAt(gx, gy, gz));
  const solidExt = (gx: number, gy: number, gz: number): boolean => terrainSolid(terrain, gx, gy, gz);

  // ===== 3) Terrain-aware dressing =====
  const waterfalls = dressTerrain(ctx, terrain);
  vb.removeCellsWhere(solidExt);

  // ===== 4) Walkable surfaces + verified pet patrol graph =====
  const { x0: cx0, x1: cx1, z1: cz1 } = CABIN;
  const walkPatches: WalkPatch[] = [
    bridgeWalkPatch(MAIN_BRIDGE, 0),
    { x0: cx0 * U, x1: cx1 * U, z0: cz1 * U, z1: (cz1 + 4) * U, height: () => U },
  ];
  const walkHeightAt = (x: number, z: number): number => {
    for (const p of walkPatches) {
      if (x >= p.x0 && x < p.x1 && z >= p.z0 && z < p.z1) return p.height(x, z);
    }
    return terrainTopAt(terrain, x, z);
  };
  const decorKeepOut: [number, number, number][] = [
    [FOUNTAIN.x * U, FOUNTAIN.z * U, 1.3],
    ...SNOWMEN.map((sm): [number, number, number] => [(sm.x + 2.5) * U, (sm.z + 2.5) * U, 0.8]),
  ];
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

  // ===== 5) Craft pass + InstancedMesh build =====
  if (ultra) vb.finishDetail({ ao: true, cull: true, isSolidExternal: solidExt });
  else vb.finishDetail({ cull: true, isSolidExternal: solidExt });
  vb.addPremergedBoxes(terrain.boxes);
  const built = vb.build('frostcrystal-island');
  built.group.position.setScalar(U / 2); // cell g spans [g, g + 1] * U
  rootGroup.add(built.group);

  // ===== 6) Sliding dollhouse roof =====
  const pb = new VoxelBuilder();
  sculptCabinRoof(pb, ultra);
  const roofGroup = new THREE.Group();
  roofGroup.name = 'cabin-roof';
  roofGroup.add(propFrom(pb, { name: 'cabin-roof-mesh' }));
  const roofCollider = invisibleBox(6.6, 3.6, 5.9);
  roofCollider.position.set(-9.75, 4.3, 8.9);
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
  const hourPivot = new THREE.Group();
  hourPivot.position.z = 0.1;
  const hourMat = new THREE.MeshStandardMaterial({ color: PAL.crystalDeep, roughness: 0.35 });
  const hourGeo = new THREE.BoxGeometry(0.2, 0.62, 0.07);
  const hourHand = new THREE.Mesh(hourGeo, hourMat);
  hourHand.position.y = 0.25;
  hourPivot.add(hourHand);
  clockGroup.add(hourPivot);
  const minutePivot = new THREE.Group();
  minutePivot.position.z = 0.17;
  const minuteMat = new THREE.MeshStandardMaterial({ color: PAL.roseDeep, roughness: 0.3 });
  const minuteGeo = new THREE.BoxGeometry(0.13, 0.94, 0.06);
  const minuteHand = new THREE.Mesh(minuteGeo, minuteMat);
  minuteHand.position.y = 0.4;
  minutePivot.add(minuteHand);
  clockGroup.add(minutePivot);
  disposables.push(hourMat, hourGeo, minuteMat, minuteGeo);
  rootGroup.add(clockGroup);
  const clockHands: ClockHandsSpec = { hourPivot, minutePivot, faceCenter: dialCenter.clone() };

  // ===== 8) Violet's live 3D Art Easel on the cabin's front terrace =====
  const easelGroup = new THREE.Group();
  easelGroup.name = 'voxel-mosaic-easel';
  easelGroup.position.set(-5.45, walkHeightAt(-5.45, 9.4) > -100 ? walkHeightAt(-5.45, 9.4) : 0, 9.4);
  easelGroup.rotation.set(-0.1, 0.22, 0, 'YXZ');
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

  // ===== 9) Beacon beam + 5/5 crown =====
  const beamGeo = new THREE.CylinderGeometry(0.22, 0.5, 13, 8, 1, true);
  const beamMat = new THREE.MeshBasicMaterial({
    color: PAL.rose,
    transparent: true,
    opacity: 0.2,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const beaconBeamRef = new THREE.Mesh(beamGeo, beamMat);
  beaconBeamRef.name = 'beacon-beam';
  beaconBeamRef.position.set(PLAZA.x, 11.2, PLAZA.z);
  disposables.push(beamGeo, beamMat);
  rootGroup.add(beaconBeamRef);

  const crownBaseY = T3 + SUMMIT_RISE + 3.9;
  const crownGroup = new THREE.Group();
  crownGroup.name = 'frostcrystal-crown';
  crownGroup.position.set(SUMMIT.x, crownBaseY, SUMMIT.z);
  crownGroup.userData.baseY = crownBaseY;
  sculptCrown(pb);
  crownGroup.add(propFrom(pb, { name: 'crown-mesh' }));
  crownGroup.visible = false; // ignites when all 5/5 Arena Stars are earned
  rootGroup.add(crownGroup);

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
    anchor: new THREE.Vector3(FOUNTAIN.x * U, 3.0, FOUNTAIN.z * U),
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
  const snowCollider = invisibleBox(3.6, 3.2, 3.4);
  snowCollider.position.set(-5.1, 1.6, 1.3);
  snowCollider.userData = { toyId: 'snowman_trio' };
  snowmen.add(snowCollider);
  toys.push({
    id: 'snowman_trio',
    kind: 'snowmen',
    decorId: 'snowman_trio',
    hitCollider: snowCollider,
    anchor: new THREE.Vector3(-5.1, 2.6, 1.3),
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
  const shrine = makeIslet('lantern-shrine', [-21, 2.5, 5.5], sculptIsletLanternShrine, 0.34, 0.62, 0);
  const twinSpire = makeIslet('twin-spire', [21, 7.5, -5.5], sculptIsletTwinSpire, 0.42, 0.5, 1.7);
  makeIslet('telescope', [-20, 10, -9.5], sculptIsletTelescope, 0.3, 0.56, 3.1);
  makeIslet('stepping-arch', [20.5, -1, 7], sculptIsletSteppingArch, 0.38, 0.68, 4.6);

  // ===== 12) Purposeful point lights (9 here + the engine's beacon light = 10) =====
  addLight(rootGroup, -9.75, 2.8, 12.1, 0xffb060, 6, 32, 14, 0.2, true); // cabin hearth & windows
  addLight(rootGroup, FORGE.x + 0.3, 2.2, 1.6, 0xff6a2a, 10, 70, 14, 0.35, true); // forge ember coals
  addLight(rootGroup, dialCenter.x, dialCenter.y, dialCenter.z + 1.4, 0xffe2a8, 0, 26, 10, 0, false); // backlit clockface
  addLight(rootGroup, 10.8, T1 + 2.0, -4.6, 0xffb48f, 4, 45, 11, 0.12, true); // market lantern
  addLight(rootGroup, DOME.x, 2.8, DOME.z, 0xfff0b8, 6, 42, 11, 0, true); // conservatory glow
  addLight(rootGroup, -5.2, 2.6, 10.9, 0xffe9c4, 0, 18, 7, 0, false); // backlit art easel
  addLight(rootGroup, QUARRY.x - 0.4, 2.6, QUARRY.z - 0.4, 0xc084fc, 3, 40, 11, 0, false); // ten-pillars
  addLight(shrine, 0, 1.5, 1.1, 0xffb48f, 4, 40, 10, 0.15, false); // shrine lantern
  addLight(twinSpire, -0.2, 2.0, 0.4, 0xb47bff, 4, 40, 10, 0, false); // crystal spire core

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
      pos: [FORGE.x, 6.0, 1.4],
      box: [FORGE.x + 0.4, 2.4, 1.2, 8, 5, 6.4],
      look: [FORGE.x + 0.5, 1.6, 0.8],
      az: -0.22,
      dist: 19,
    },
    {
      id: 'frost-clock',
      arenaIndex: 2,
      label: 'Frost-Clock & Market',
      shortLabel: '2. Time & Coins',
      icon: '🕰️',
      color: '#fbbf24',
      hex: PAL.gold,
      pos: [10.8, T1 + 4.6, -4.6],
      box: [8.9, T1 + 7.2, -6.6, 7, 14.6, 5.6],
      look: [8.6, T1 + 5.2, -7],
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
      pos: [-9.75, 7.7, 8.6],
      box: [-9.75, 1.2, 9.6, 6, 2.4, 5.6],
      look: [-8.4, 1.8, 9],
      az: -0.3,
      dist: 19,
    },
  ];

  const closeupCameraPos = new THREE.Vector3(8.5, 8.2, 25.5);
  const closeupCameraTarget = new THREE.Vector3(3.8, 0.4, 8.6);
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

  // ===== 15) Cascade + splash anchors for engine FX =====
  const cascades: WaterfallSpec[] = [
    {
      id: 'cascade-upper',
      topPos: new THREE.Vector3(3.3, T2 - 0.5, -7.1),
      bottomPos: new THREE.Vector3(3.3, T1 - 0.5, -4.85),
      width: 0.9,
      color: PAL.foam,
    },
    {
      id: 'cascade-lower',
      topPos: new THREE.Vector3(3.5, T1 - 0.5, -2.5),
      bottomPos: new THREE.Vector3(3.5, WATER_T0, -0.25),
      width: 0.9,
      color: PAL.foam,
    },
  ];
  const splashRings: THREE.Vector3[] = [
    new THREE.Vector3(3.3, T2 - 1.45, -6.6),
    new THREE.Vector3(3.3, T2 - 2.45, -5.85),
    new THREE.Vector3(3.3, T1 - 0.45, -4.6),
    new THREE.Vector3(3.5, T1 - 1.45, -2.0),
    new THREE.Vector3(3.5, T1 - 2.45, -1.25),
    new THREE.Vector3(3.6, WATER_T0 + 0.05, 0.1),
  ];

  // Honest batch count: instanced buckets + every drawable prop mesh in the island group
  let propBatches = 0;
  rootGroup.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || (m as unknown as THREE.InstancedMesh).isInstancedMesh) return;
    const mat = m.material as THREE.Material;
    if (mat && mat.visible !== false) propBatches++;
  });

  const roofOpen = new THREE.Vector3(-5.25, 2.0, -0.75);
  const cutTarget = new THREE.Vector3(-4.6, 0.6, 7.4);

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
      pillAnchor: new THREE.Vector3(-9.75, 6.9, 10.6),
      cameraPos: new THREE.Vector3(cutTarget.x + 5, cutTarget.y + 29, cutTarget.z + 29),
      cameraTarget: cutTarget,
    },
    toys,
    patrolGraph,
    walkHeightAt,
    cascades,
    fx: {
      chimneySmoke: new THREE.Vector3(-9.45, 7.4, 5.5),
      forgeSparks: new THREE.Vector3(FORGE.x - 0.1, 7.4, FORGE.z - 1.6),
      cocoaSteam,
      fireflyCenter: new THREE.Vector3(DOME.x, 1.5, DOME.z),
      fireflyRadius: 1.9,
      splashRings,
      crownBaseY,
    },
    lights,
    voxelMaterials: built.materialsByKind,
    heroCameraPos: new THREE.Vector3(13.4, 28.4, 66.1),
    heroCameraTarget: new THREE.Vector3(0, -4.5, 0),
    closeupCameraPos,
    closeupCameraTarget,
  };
}
