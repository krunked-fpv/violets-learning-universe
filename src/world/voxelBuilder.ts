import * as THREE from 'three';
import { MOSAIC_PALETTE } from '../state/storage';
import type { InteriorZone } from './livingWorld';

export const VOXEL_UNIT = 0.25;
export const WORLD_CHUNK_SIZE = 16; // 16.0 world units = 64 fine voxels (16 terrain blocks) per X/Z spatial chunk
export const MAX_MASONRY_VOXELS = 3; // <= 0.75u cap for stone/cliff masonry feel
export const MAX_MERGE_VOXELS = 16;
/** Cells are authored min-corner style: cell g spans [g, g+1] * VOXEL_UNIT once this shift is applied. */
export const CELL_ORIGIN_SHIFT = VOXEL_UNIT / 2;

export interface SpatialChunkMeta {
  readonly id: number;
  readonly cx: number;
  readonly cz: number;
  readonly centerX: number;
  readonly centerZ: number;
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number;
  readonly maxZ: number;
  readonly boxCount: number;
}

export interface ChunkVisibilityResult {
  readonly totalChunks: number;
  readonly visibleChunks: number;
  readonly visibleInstances: number;
  readonly changed: boolean;
}

export interface ChunkedMeshController {
  readonly chunkSize: number;
  readonly totalChunks: number;
  readonly totalInstances: number;
  readonly chunks: readonly SpatialChunkMeta[];
  applyVisibility(isVisible: (chunk: SpatialChunkMeta) => boolean): ChunkVisibilityResult;
  showAll(): ChunkVisibilityResult;
  getVisibleChunks(): number;
  isPointVisible(x: number, z: number): boolean;
  /**
   * v5.2: hides / restores every static instance carrying `tag` (a choppable tree, rock or bush)
   * by collapsing its matrices in place. Same InstancedMesh buckets, zero extra draw batches.
   */
  setTagHidden(tag: number, hidden: boolean): boolean;
}

/**
 * Uniforms shared by every voxel material so the engine can drive time-based water shimmer,
 * sky-tinted reflections, and Day/Aurora glow balance from one place.
 */
export const voxelSharedUniforms = {
  uTime: { value: 0 },
  uSkyTint: { value: new THREE.Color(0xbfe3ff) },
  uGlowScale: { value: 1 },
  /** v3.0 Pillar 3 — strength of the crawling water caustics (set per Sky Mood). */
  uCaustics: { value: 0.5 },
  /** Character-centered XZ origin for horizon-mist fade on custom progression FX shaders. */
  uFxOrigin: { value: new THREE.Vector2(0, 0) },
  /** [near, far] fade range (world units) for custom progression FX shaders. */
  uFxFadeRange: { value: new THREE.Vector2(900, 1000) },
};

export type VoxelMaterialKind = 'matte' | 'crystal' | 'gold' | 'emissive' | 'glass' | 'water';
export type VoxelDetailKind = 'hero' | 'micro';

export interface VoxelAddOptions {
  material?: VoxelMaterialKind;
  detail?: VoxelDetailKind;
  /** Cap merged span <= 0.75u (3 voxels) for stone/cliff masonry articulation */
  masonry?: boolean;
}

interface VoxelCell {
  gx: number;
  gy: number;
  gz: number;
  color: number;
  material: VoxelMaterialKind;
  detail: VoxelDetailKind;
  masonry: boolean;
}

export interface MergedVoxelBox {
  cx: number;
  cy: number;
  cz: number;
  sx: number;
  sy: number;
  sz: number;
  color: number;
  material: VoxelMaterialKind;
  detail: VoxelDetailKind;
  masonry: boolean;
  /** Optional rotation about +Y (radians) for premerged macro boxes: diagonal ring links, bridge stubs. */
  yaw?: number;
  /** v5.2: id of the choppable prop this box belongs to (see `ChunkedMeshController.setTagHidden`). */
  tag?: number;
}

export interface IslandLandmark {
  id: string;
  arenaIndex: number; // 0 = Beacon Launchpad, 1..5 = Arenas
  label: string;
  shortLabel: string;
  icon: string;
  color: string;
  worldPos: THREE.Vector3;
  cameraPos: THREE.Vector3;
  cameraTarget: THREE.Vector3;
  spireEmissiveMeshRef: THREE.Mesh;
  hitCollider: THREE.Object3D;
}

export interface PetPadSpec {
  id: string;
  petId: string;
  position: THREE.Vector3;
  facingY: number;
}

export interface WaterfallSpec {
  id: string;
  topPos: THREE.Vector3;
  bottomPos: THREE.Vector3;
  width: number;
  color: number;
}

export interface ClockHandsSpec {
  hourPivot: THREE.Group;
  minutePivot: THREE.Group;
  faceCenter: THREE.Vector3;
  /** v3.0 Pillar 3 living landmark: hub of the exterior gear train on the tower's south face. */
  gearCenter: THREE.Vector3;
  /** v3.0 Pillar 3 living landmark: the pendulum hangs (and swings) from here. */
  pendulumPivot: THREE.Vector3;
}

export interface EaselCanvasRef {
  canvas: HTMLCanvasElement;
  texture: THREE.CanvasTexture;
  mesh: THREE.Mesh;
  updateFromGrid: (pixels: string) => void;
}

export interface SatelliteIsletSpec {
  id: string;
  group: THREE.Group;
  basePos: THREE.Vector3;
  bobAmp: number;
  bobSpeed: number;
  phase: number;
}

/** v5.2: a decorative tree, boulder cluster or snow-bush Violet can chop with her Crystal Pickaxe. */
export interface ChoppableSpec {
  /** Instance tag on the static island voxels (see `ChunkedMeshController.setTagHidden`). */
  readonly id: number;
  readonly kind: 'tree' | 'rock' | 'bush';
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly radius: number;
  readonly height: number;
  /** WalkMap raw cells the prop blocks while it stands. */
  readonly cells: readonly number[];
  readonly footprint: readonly { x: number; z: number }[];
  readonly colors: readonly number[];
  /** The prop's own merged boxes, replayed through the shared Meadow pool while it wobbles or regrows. */
  readonly boxes: readonly MergedVoxelBox[];
}


export type IslandToyKind = 'fountain' | 'snowmen' | 'mailbox' | 'cocoa';

export interface IslandToySpec {
  id: string;
  kind: IslandToyKind;
  /** Decor id that must be unlocked for this toy to be tappable (null = always available). */
  decorId: string | null;
  hitCollider: THREE.Object3D;
  anchor: THREE.Vector3;
  /** Parts the engine animates on tap (snowman hats, fountain droplet, mailbox flag...). */
  animParts: THREE.Object3D[];
}

export interface PatrolGraphSpec {
  nodes: THREE.Vector3[];
  edges: [number, number][];
  /** True when every node & edge sample was checked flat, dry, and unobstructed at build time. */
  verified: boolean;
  issues: string[];
}

export interface IslandFxAnchors {
  chimneySmoke: THREE.Vector3;
  forgeSparks: THREE.Vector3;
  /** v3.0 Pillar 3 living landmark: the Anvil Forge's ember bed (breathing hearth glow). */
  forgeHearth: THREE.Vector3;
  cocoaSteam: THREE.Vector3;
  fireflyCenter: THREE.Vector3;
  fireflyRadius: number;
  splashRings: THREE.Vector3[];
  crownBaseY: number;
}

export interface IslandLightSpec {
  light: THREE.PointLight;
  day: number;
  night: number;
  flicker: number;
}

export interface IslandTelemetry {
  instanceCount: number;
  heroCount: number;
  microCount: number;
  batchCount: number;
  pointLightCount: number;
}

export interface ArchipelagoIslandAnchor {
  readonly id: string;
  readonly arenaIndex: number | null; // 0 = Sanctuary, 1..5 = station islands, null = Crown Vault
  readonly name: string;
  readonly center: THREE.Vector3;
  readonly rx: number;
  readonly rz: number;
  readonly elevation: number;
}

export interface ArchipelagoBridgeAnchor {
  readonly id: string;
  readonly toIsland: string;
  readonly start: THREE.Vector3;
  readonly end: THREE.Vector3;
  readonly arch: number;
  readonly width: number;
}

export interface ArchipelagoAnchors {
  readonly spawn: THREE.Vector3;
  readonly plaza: THREE.Vector3;
  readonly pipsYard: THREE.Vector3;
  readonly vault: THREE.Vector3;
  readonly islands: readonly ArchipelagoIslandAnchor[];
  readonly bridges: readonly ArchipelagoBridgeAnchor[];
  readonly harvestSites: readonly { x: number; z: number; kind: 'geode' | 'vein' | 'log' }[];
}

export interface DistanceCullProp {
  readonly object: THREE.Object3D;
  readonly x: number;
  readonly z: number;
  readonly radius: number;
  readonly respectUnlock?: string;
}

export interface IslandSpec {
  group: THREE.Group;
  heroMeshes: THREE.InstancedMesh[];
  microMeshes: THREE.InstancedMesh[];
  landmarks: IslandLandmark[];
  petPads: PetPadSpec[];
  waterfalls: WaterfallSpec[];
  clockHands: ClockHandsSpec;
  easelCanvasRef: EaselCanvasRef;
  crownGroup: THREE.Group;
  beaconBeamRef: THREE.Mesh;
  decorGroups: Record<string, THREE.Group>;
  telemetry: IslandTelemetry;
  dispose: () => void;
  // ---- Wave 2 living-world extensions ----
  lod: 'ultra' | 'cozy';
  satellites: SatelliteIsletSpec[];
  toys: IslandToySpec[];
  patrolGraph: PatrolGraphSpec;
  walkHeightAt: (x: number, z: number) => number;
  cascades: WaterfallSpec[];
  fx: IslandFxAnchors;
  lights: IslandLightSpec[];
  voxelMaterials: Partial<Record<VoxelMaterialKind, THREE.Material[]>>;
  heroCameraPos: THREE.Vector3;
  heroCameraTarget: THREE.Vector3;
  closeupCameraPos: THREE.Vector3;
  closeupCameraTarget: THREE.Vector3;
  // ---- Track A multi-island archipelago anchors & distance-cullable props ----
  anchors: ArchipelagoAnchors;
  distanceCullProps: readonly DistanceCullProp[];
  // ---- v5.2 choppable decor & walk-in biome interiors ----
  interiors: readonly InteriorZone[];
  choppables: readonly ChoppableSpec[];
  /** Hide / restore a choppable prop's static voxels (shared batches, no extra draw calls). */
  setChoppableHidden: (id: number, hidden: boolean) => boolean;
}

const MATERIAL_KINDS: VoxelMaterialKind[] = [
  'matte',
  'crystal',
  'gold',
  'emissive',
  'glass',
  'water',
];

let sharedHeroGeom: THREE.BufferGeometry | null = null;
let sharedMicroGeom: THREE.BufferGeometry | null = null;

/**
 * Chamfered unit box normalized to exact [-0.5, 0.5]^3 bounds for crisp Ghibli-voxel highlights.
 */
export function getHeroVoxelGeometry(): THREE.BufferGeometry {
  if (sharedHeroGeom) return sharedHeroGeom;
  const bevel = 0.06;
  const inner = 0.5 - bevel;
  const shape = new THREE.Shape();
  shape.moveTo(-inner, -0.5);
  shape.lineTo(inner, -0.5);
  shape.lineTo(0.5, -inner);
  shape.lineTo(0.5, inner);
  shape.lineTo(inner, 0.5);
  shape.lineTo(-inner, 0.5);
  shape.lineTo(-0.5, inner);
  shape.lineTo(-0.5, -inner);
  shape.closePath();

  const geom = new THREE.ExtrudeGeometry(shape, {
    depth: 1 - bevel * 2,
    bevelEnabled: true,
    bevelSegments: 1,
    steps: 1,
    bevelSize: bevel,
    bevelThickness: bevel,
  });
  geom.center();
  geom.computeBoundingBox();
  if (geom.boundingBox) {
    const size = new THREE.Vector3();
    geom.boundingBox.getSize(size);
    if (size.x > 0 && size.y > 0 && size.z > 0) {
      geom.scale(1 / size.x, 1 / size.y, 1 / size.z);
    }
  }
  geom.computeVertexNormals();
  sharedHeroGeom = geom;
  return geom;
}

/** Standard 12-triangle cube geometry for micro detail pass. */
export function getMicroVoxelGeometry(): THREE.BufferGeometry {
  if (sharedMicroGeom) return sharedMicroGeom;
  sharedMicroGeom = new THREE.BoxGeometry(1, 1, 1);
  return sharedMicroGeom;
}

function patchInstanceGlow(mat: THREE.MeshStandardMaterial, cacheKey: string): void {
  // Emission follows the per-instance colour so every glowing voxel keeps its own hue
  // (three.js only multiplies the diffuse term by instanceColor out of the box).
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uGlowScale = voxelSharedUniforms.uGlowScale;
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uGlowScale;')
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        #ifdef USE_COLOR
          totalEmissiveRadiance *= vColor.rgb * uGlowScale;
        #endif`,
      );
  };
  mat.customProgramCacheKey = () => cacheKey;
}

function patchWaterShimmer(mat: THREE.MeshPhysicalMaterial): void {
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = voxelSharedUniforms.uTime;
    shader.uniforms.uSkyTint = voxelSharedUniforms.uSkyTint;
    shader.uniforms.uCaustics = voxelSharedUniforms.uCaustics;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nvarying vec3 vWaterPos;\nvarying vec3 vWaterN;',
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vec4 vfWorld = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          vfWorld = instanceMatrix * vfWorld;
        #endif
        vWaterPos = (modelMatrix * vfWorld).xyz;
        vWaterN = normal;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        '#include <common>\nuniform float uTime;\nuniform float uCaustics;\nuniform vec3 uSkyTint;\nvarying vec3 vWaterPos;\nvarying vec3 vWaterN;',
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        {
          // Crisp voxel-quantised shimmer: glints live on a 1/8u lattice so they stay blocky.
          vec3 q = floor(vWaterPos * 8.0) / 8.0;
          if (vWaterN.y > 0.5) {
            float w1 = sin(q.x * 5.1 + uTime * 1.3) * sin(q.z * 4.3 - uTime * 1.1);
            float w2 = sin((q.x - q.z) * 2.3 + uTime * 0.8);
            float glint = pow(max(0.0, w1 * 0.62 + w2 * 0.38), 5.0);
            float fres = pow(1.0 - max(dot(normalize(normal), normalize(vViewPosition)), 0.0), 3.0);
            totalEmissiveRadiance += uSkyTint * (glint * 0.85 + fres * 0.42);
            // v3.0 Pillar 3 caustics: two drifting ridge sets cross into a bright web that crawls
            // slowly over the pond (still quantised to the 1/8u lattice, so it stays voxel-crisp).
            vec2 cp = q.xz * 3.2;
            float c1 = abs(sin(cp.x + sin(cp.y * 1.3 + uTime * 0.7) + uTime * 0.45));
            float c2 = abs(sin(cp.y * 1.1 - sin(cp.x * 0.9 - uTime * 0.55) + uTime * 0.38));
            float caustic = pow(1.0 - min(c1, c2), 6.0);
            totalEmissiveRadiance += mix(uSkyTint, vec3(1.0), 0.35) * caustic * uCaustics;
          } else {
            float lane = floor((vWaterPos.x + vWaterPos.z) * 4.0 + 0.5);
            float seed = fract(sin(lane * 12.9898) * 43758.5453);
            float streak = fract(q.y * 0.42 + uTime * (0.75 + seed * 0.5) + seed);
            float foam = smoothstep(0.62, 1.0, streak);
            totalEmissiveRadiance += mix(uSkyTint, vec3(1.0), 0.6) * foam * 0.5;
            // Caustic light bands ripple down the falling sheet of the waterfall
            float band = pow(1.0 - abs(sin(q.y * 6.0 + uTime * 2.2 + seed * 6.2832)), 5.0);
            totalEmissiveRadiance += uSkyTint * band * uCaustics * 0.45;
          }
        }`,
      );
  };
  mat.customProgramCacheKey = () => 'voxel-water-shimmer-caustics';
}

export function createVoxelMaterial(kind: VoxelMaterialKind): THREE.Material {
  switch (kind) {
    case 'matte':
      return new THREE.MeshStandardMaterial({
        color: 0xffffff,
        roughness: 0.86,
        metalness: 0.04,
      });
    case 'crystal': {
      const mat = new THREE.MeshPhysicalMaterial({
        color: 0xffffff,
        roughness: 0.16,
        metalness: 0.08,
        clearcoat: 0.75,
        clearcoatRoughness: 0.14,
        emissive: new THREE.Color(0xffffff),
        emissiveIntensity: 0.26,
      });
      patchInstanceGlow(mat, 'voxel-crystal-glow');
      return mat;
    }
    case 'gold':
      return new THREE.MeshStandardMaterial({
        color: 0xffffff,
        roughness: 0.24,
        metalness: 0.82,
        emissive: new THREE.Color(0x523400),
        emissiveIntensity: 0.14,
      });
    case 'emissive': {
      const mat = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        roughness: 0.22,
        metalness: 0.05,
        emissive: new THREE.Color(0xffffff),
        emissiveIntensity: 0.9,
      });
      patchInstanceGlow(mat, 'voxel-emissive-glow');
      return mat;
    }
    case 'glass':
      return new THREE.MeshPhysicalMaterial({
        color: 0xffffff,
        roughness: 0.1,
        metalness: 0.05,
        transparent: true,
        opacity: 0.44,
        clearcoat: 0.9,
        depthWrite: false,
      });
    case 'water': {
      const mat = new THREE.MeshPhysicalMaterial({
        color: 0xffffff,
        roughness: 0.1,
        metalness: 0.05,
        clearcoat: 0.6,
        clearcoatRoughness: 0.1,
        transparent: true,
        opacity: 0.8,
        emissive: new THREE.Color(0x0ea5e9),
        emissiveIntensity: 0.16,
      });
      patchWaterShimmer(mat);
      return mat;
    }
  }
}

const KEY_OFF = 2048;
const KEY_SPAN = 4096;

/** Packs a grid coordinate into one float-safe integer key (supports +-2048 cells per axis). */
export function cellKey(gx: number, gy: number, gz: number): number {
  return ((gx + KEY_OFF) * KEY_SPAN + (gy + KEY_OFF)) * KEY_SPAN + (gz + KEY_OFF);
}

function toGrid(worldVal: number): number {
  return Math.round(worldVal / VOXEL_UNIT);
}

function isOpaqueKind(kind: VoxelMaterialKind): boolean {
  return kind !== 'glass' && kind !== 'water';
}

// Baked per-voxel ambient-occlusion tones: crevices fall into cool lavender shade,
// exposed ridges catch a soft highlight (cheap MagicaVoxel-style depth without SSAO).
const AO_FACTORS = [0.72, 0.85, 1.0, 1.07] as const;
const NEIGHBORS_18: [number, number, number][] = [
  [1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1],
  [1, 1, 0], [1, -1, 0], [-1, 1, 0], [-1, -1, 0],
  [1, 0, 1], [1, 0, -1], [-1, 0, 1], [-1, 0, -1],
  [0, 1, 1], [0, 1, -1], [0, -1, 1], [0, -1, -1],
];

export function aoLevelFromOpenCount(open: number): number {
  if (open <= 3) return 0;
  if (open === 4) return 1;
  if (open <= 8) return 2;
  return 3;
}

const aoColorCache = new Map<number, number>();

export function shadeVoxelColor(color: number, level: number): number {
  if (level === 2) return color;
  const k = color * 4 + level;
  const hit = aoColorCache.get(k);
  if (hit !== undefined) return hit;
  const f = AO_FACTORS[level];
  const r = (color >> 16) & 255;
  const g = (color >> 8) & 255;
  const b = color & 255;
  // Shade leans cool: blue keeps ~45% of what red/green lose.
  const fb = f < 1 ? f + (1 - f) * 0.45 : f;
  const out =
    (Math.min(255, Math.round(r * f)) << 16) |
    (Math.min(255, Math.round(g * f)) << 8) |
    Math.min(255, Math.round(b * fb));
  aoColorCache.set(k, out);
  return out;
}

export interface FinishDetailOptions {
  /** Bake per-voxel ambient-occlusion tones into matte cell colours. */
  ao?: boolean;
  /** Drop cells that are fully enclosed by opaque neighbours (never visible). */
  cull?: boolean;
  /** Extra solidity (e.g. analytic terrain) consulted for AO + culling. */
  isSolidExternal?: (gx: number, gy: number, gz: number) => boolean;
}

/**
 * 0.25u Axis-Aligned VoxelBuilder with 3D greedy merging and InstancedMesh material buckets.
 * Always resets internal buffers on build() for deterministic rebuilds.
 */
export class VoxelBuilder {
  private cells = new Map<number, VoxelCell>();
  private paletteRegistry = new Set<number>();
  private premerged: MergedVoxelBox[] = [];

  public reset(): void {
    this.cells.clear();
    this.paletteRegistry.clear();
    this.premerged = [];
  }

  public addVoxel(
    x: number,
    y: number,
    z: number,
    color: number,
    opts: VoxelAddOptions = {},
  ): void {
    this.setCell(toGrid(x), toGrid(y), toGrid(z), color, opts);
  }

  /** Integer grid-coordinate cell write (the fast path used by procedural sculpt code). */
  public setCell(
    gx: number,
    gy: number,
    gz: number,
    color: number,
    opts: VoxelAddOptions = {},
  ): void {
    this.paletteRegistry.add(color);
    this.cells.set(cellKey(gx, gy, gz), {
      gx,
      gy,
      gz,
      color,
      material: opts.material ?? 'matte',
      detail: opts.detail ?? 'hero',
      masonry: Boolean(opts.masonry),
    });
  }

  public hasCell(gx: number, gy: number, gz: number): boolean {
    return this.cells.has(cellKey(gx, gy, gz));
  }

  public isOpaqueAt(gx: number, gy: number, gz: number): boolean {
    const c = this.cells.get(cellKey(gx, gy, gz));
    return c !== undefined && isOpaqueKind(c.material);
  }

  public removeCell(gx: number, gy: number, gz: number): void {
    this.cells.delete(cellKey(gx, gy, gz));
  }

  public removeCellsWhere(pred: (gx: number, gy: number, gz: number) => boolean): number {
    let removed = 0;
    for (const [k, c] of this.cells) {
      if (pred(c.gx, c.gy, c.gz)) {
        this.cells.delete(k);
        removed++;
      }
    }
    return removed;
  }

  /** Grid-coordinate box fill: cells [gx0, gx1) x [gy0, gy1) x [gz0, gz1). */
  public fillGrid(
    gx0: number,
    gy0: number,
    gz0: number,
    gx1: number,
    gy1: number,
    gz1: number,
    color: number,
    opts: VoxelAddOptions = {},
  ): void {
    for (let gx = gx0; gx < gx1; gx++) {
      for (let gy = gy0; gy < gy1; gy++) {
        for (let gz = gz0; gz < gz1; gz++) {
          this.setCell(gx, gy, gz, color, opts);
        }
      }
    }
  }

  public addBox(
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    color: number,
    opts: VoxelAddOptions = {},
  ): void {
    const gx0 = toGrid(x);
    const gy0 = toGrid(y);
    const gz0 = toGrid(z);
    const gw = Math.max(1, Math.round(w / VOXEL_UNIT));
    const gh = Math.max(1, Math.round(h / VOXEL_UNIT));
    const gd = Math.max(1, Math.round(d / VOXEL_UNIT));
    this.fillGrid(gx0, gy0, gz0, gx0 + gw, gy0 + gh, gz0 + gd, color, opts);
  }

  public fillColumn(
    x: number,
    z: number,
    yStart: number,
    yEnd: number,
    color: number,
    opts: VoxelAddOptions = {},
  ): void {
    const gx = toGrid(x);
    const gz = toGrid(z);
    const gyMin = Math.min(toGrid(yStart), toGrid(yEnd));
    const gyMax = Math.max(toGrid(yStart), toGrid(yEnd));
    for (let gy = gyMin; gy <= gyMax; gy++) {
      this.setCell(gx, gy, gz, color, opts);
    }
  }

  public fillEllipsoid(
    cx: number,
    cy: number,
    cz: number,
    rx: number,
    ry: number,
    rz: number,
    color: number,
    opts: VoxelAddOptions = {},
  ): void {
    const gxMin = toGrid(cx - rx);
    const gxMax = toGrid(cx + rx);
    const gyMin = toGrid(cy - ry);
    const gyMax = toGrid(cy + ry);
    const gzMin = toGrid(cz - rz);
    const gzMax = toGrid(cz + rz);
    const invRx = rx > 0 ? 1 / rx : 1;
    const invRy = ry > 0 ? 1 / ry : 1;
    const invRz = rz > 0 ? 1 / rz : 1;

    for (let gx = gxMin; gx <= gxMax; gx++) {
      const dx = (gx * VOXEL_UNIT - cx) * invRx;
      for (let gy = gyMin; gy <= gyMax; gy++) {
        const dy = (gy * VOXEL_UNIT - cy) * invRy;
        for (let gz = gzMin; gz <= gzMax; gz++) {
          const dz = (gz * VOXEL_UNIT - cz) * invRz;
          if (dx * dx + dy * dy + dz * dz <= 1.0) {
            this.setCell(gx, gy, gz, color, opts);
          }
        }
      }
    }
  }

  public addCylinderStep(
    cx: number,
    y: number,
    cz: number,
    radius: number,
    height: number,
    color: number,
    opts: VoxelAddOptions = {},
  ): void {
    const gxMin = toGrid(cx - radius);
    const gxMax = toGrid(cx + radius);
    const gzMin = toGrid(cz - radius);
    const gzMax = toGrid(cz + radius);
    const gy0 = toGrid(y);
    const gh = Math.max(1, Math.round(height / VOXEL_UNIT));
    const r2 = radius * radius + 0.001;

    for (let gx = gxMin; gx <= gxMax; gx++) {
      const dx = gx * VOXEL_UNIT - cx;
      for (let gz = gzMin; gz <= gzMax; gz++) {
        const dz = gz * VOXEL_UNIT - cz;
        if (dx * dx + dz * dz <= r2) {
          for (let dy = 0; dy < gh; dy++) {
            this.setCell(gx, gy0 + dy, gz, color, opts);
          }
        }
      }
    }
  }

  public getRawVoxelCount(): number {
    return this.cells.size;
  }

  public getPaletteSize(): number {
    return this.paletteRegistry.size;
  }

  /** Appends boxes that were merged elsewhere (e.g. a coarser terrain LOD lattice). */
  public addPremergedBoxes(boxes: MergedVoxelBox[]): void {
    for (const b of boxes) this.premerged.push(b);
  }

  /**
   * Optional craft pass run before merging: bakes ambient-occlusion tones into matte cells
   * and removes cells no camera can ever see.
   */
  public finishDetail(opts: FinishDetailOptions): void {
    const ext = opts.isSolidExternal;
    const solid = (gx: number, gy: number, gz: number): boolean => {
      const c = this.cells.get(cellKey(gx, gy, gz));
      if (c !== undefined) return isOpaqueKind(c.material);
      return ext ? ext(gx, gy, gz) : false;
    };
    const hidden: number[] = [];
    const recolor: [VoxelCell, number][] = [];
    for (const [k, c] of this.cells) {
      let openFaces = 0;
      let open = 0;
      for (let n = 0; n < 18; n++) {
        const d = NEIGHBORS_18[n];
        if (!solid(c.gx + d[0], c.gy + d[1], c.gz + d[2])) {
          open++;
          if (n < 6) openFaces++;
        }
      }
      if (opts.cull && openFaces === 0 && isOpaqueKind(c.material)) {
        hidden.push(k);
        continue;
      }
      if (opts.ao && c.material === 'matte') {
        const level = aoLevelFromOpenCount(open);
        if (level !== 2) recolor.push([c, shadeVoxelColor(c.color, level)]);
      }
    }
    for (const k of hidden) this.cells.delete(k);
    for (const [c, col] of recolor) {
      c.color = col;
      this.paletteRegistry.add(col);
    }
  }

  /**
   * 3D Greedy-merges adjacent identical cells.
   * Masonry cells cap merged run spans to <= MAX_MASONRY_VOXELS (0.75u) per axis.
   * When `chunkCells > 0`, runs never cross spatial chunk boundaries on X or Z.
   */
  public computeMergedBoxes(chunkCells = 0): MergedVoxelBox[] {
    const visited = new Set<number>();
    const sorted = Array.from(this.cells.values()).sort(
      (a, b) => a.gy - b.gy || a.gz - b.gz || a.gx - b.gx,
    );
    const boxes: MergedVoxelBox[] = [];
    const cells = this.cells;

    const matches = (base: VoxelCell, gx: number, gy: number, gz: number): boolean => {
      const k = cellKey(gx, gy, gz);
      const c = cells.get(k);
      if (c === undefined || visited.has(k)) return false;
      return (
        c.color === base.color &&
        c.material === base.material &&
        c.detail === base.detail &&
        c.masonry === base.masonry
      );
    };

    for (const cell of sorted) {
      const startKey = cellKey(cell.gx, cell.gy, cell.gz);
      if (visited.has(startKey)) continue;

      const maxSpan = cell.masonry ? MAX_MASONRY_VOXELS : MAX_MERGE_VOXELS;
      const chunkX = chunkCells > 0 ? Math.floor(cell.gx / chunkCells) : 0;
      const chunkZ = chunkCells > 0 ? Math.floor(cell.gz / chunkCells) : 0;

      // Expand along X
      let spanX = 1;
      while (
        spanX < maxSpan &&
        (chunkCells <= 0 || Math.floor((cell.gx + spanX) / chunkCells) === chunkX) &&
        matches(cell, cell.gx + spanX, cell.gy, cell.gz)
      ) {
        spanX++;
      }

      // Expand along Z
      let spanZ = 1;
      outerZ: while (
        spanZ < maxSpan &&
        (chunkCells <= 0 || Math.floor((cell.gz + spanZ) / chunkCells) === chunkZ)
      ) {
        for (let dx = 0; dx < spanX; dx++) {
          if (!matches(cell, cell.gx + dx, cell.gy, cell.gz + spanZ)) {
            break outerZ;
          }
        }
        spanZ++;
      }

      // Expand along Y
      let spanY = 1;
      outerY: while (spanY < maxSpan) {
        for (let dz = 0; dz < spanZ; dz++) {
          for (let dx = 0; dx < spanX; dx++) {
            if (!matches(cell, cell.gx + dx, cell.gy + spanY, cell.gz + dz)) {
              break outerY;
            }
          }
        }
        spanY++;
      }

      // Mark visited
      for (let dy = 0; dy < spanY; dy++) {
        for (let dz = 0; dz < spanZ; dz++) {
          for (let dx = 0; dx < spanX; dx++) {
            visited.add(cellKey(cell.gx + dx, cell.gy + dy, cell.gz + dz));
          }
        }
      }

      boxes.push({
        cx: (cell.gx + (spanX - 1) * 0.5) * VOXEL_UNIT,
        cy: (cell.gy + (spanY - 1) * 0.5) * VOXEL_UNIT,
        cz: (cell.gz + (spanZ - 1) * 0.5) * VOXEL_UNIT,
        sx: spanX * VOXEL_UNIT,
        sy: spanY * VOXEL_UNIT,
        sz: spanZ * VOXEL_UNIT,
        color: cell.color,
        material: cell.material,
        detail: cell.detail,
        masonry: cell.masonry,
      });
    }

    return boxes;
  }

  /**
   * Builds InstancedMesh buckets and resets internal palette/cell buffers afterward
   * so consecutive calls are strictly deterministic.
   * When `opts.chunkSize > 0`, partitions static voxel instances cleanly into spatial X/Z chunks
   * backed by zero-extra-draw-call instance compaction (`chunkController`).
   */
  public build(
    groupName = 'voxel-batch',
    opts: { chunkSize?: number } = {},
  ): {
    group: THREE.Group;
    heroMeshes: THREE.InstancedMesh[];
    microMeshes: THREE.InstancedMesh[];
    mergedBoxes: MergedVoxelBox[];
    instanceCount: number;
    heroCount: number;
    microCount: number;
    batchCount: number;
    materials: THREE.Material[];
    materialsByKind: Partial<Record<VoxelMaterialKind, THREE.Material[]>>;
    chunkController?: ChunkedMeshController;
  } {
    const chunkSize = opts.chunkSize ?? 0;
    const chunkCells = chunkSize > 0 ? Math.max(1, Math.round(chunkSize / VOXEL_UNIT)) : 0;
    const mergedBoxes = this.computeMergedBoxes(chunkCells);
    for (const b of this.premerged) mergedBoxes.push(b);
    const group = new THREE.Group();
    group.name = groupName;

    const heroMeshes: THREE.InstancedMesh[] = [];
    const microMeshes: THREE.InstancedMesh[] = [];
    const materials: THREE.Material[] = [];
    const materialsByKind: Partial<Record<VoxelMaterialKind, THREE.Material[]>> = {};

    // Spatial chunk assignment (when chunkSize > 0)
    const chunkMetaList: SpatialChunkMeta[] = [];
    const chunkKeyToId = new Map<string, number>();
    const boxChunkIds: number[] = chunkSize > 0 ? new Array<number>(mergedBoxes.length) : [];
    if (chunkSize > 0) {
      const counts = new Map<string, { cx: number; cz: number; count: number }>();
      for (const box of mergedBoxes) {
        const cx = Math.floor((box.cx + CELL_ORIGIN_SHIFT) / chunkSize);
        const cz = Math.floor((box.cz + CELL_ORIGIN_SHIFT) / chunkSize);
        const key = `${cx},${cz}`;
        const entry = counts.get(key);
        if (entry) entry.count++;
        else counts.set(key, { cx, cz, count: 1 });
      }
      const ordered = Array.from(counts.values()).sort((a, b) => a.cz - b.cz || a.cx - b.cx);
      ordered.forEach((entry, id) => {
        const key = `${entry.cx},${entry.cz}`;
        chunkKeyToId.set(key, id);
        chunkMetaList.push({
          id,
          cx: entry.cx,
          cz: entry.cz,
          centerX: (entry.cx + 0.5) * chunkSize,
          centerZ: (entry.cz + 0.5) * chunkSize,
          minX: entry.cx * chunkSize,
          maxX: (entry.cx + 1) * chunkSize,
          minZ: entry.cz * chunkSize,
          maxZ: (entry.cz + 1) * chunkSize,
          boxCount: entry.count,
        });
      });
      for (let i = 0; i < mergedBoxes.length; i++) {
        const box = mergedBoxes[i];
        const cx = Math.floor((box.cx + CELL_ORIGIN_SHIFT) / chunkSize);
        const cz = Math.floor((box.cz + CELL_ORIGIN_SHIFT) / chunkSize);
        boxChunkIds[i] = chunkKeyToId.get(`${cx},${cz}`) ?? 0;
      }
    }

    interface BucketEntry {
      box: MergedVoxelBox;
      chunkId: number;
    }
    const buckets = new Map<string, BucketEntry[]>();
    for (let i = 0; i < mergedBoxes.length; i++) {
      const box = mergedBoxes[i];
      const bKey = `${box.material}:${box.detail}`;
      const entry: BucketEntry = { box, chunkId: chunkSize > 0 ? boxChunkIds[i] : 0 };
      const list = buckets.get(bKey);
      if (list) list.push(entry);
      else buckets.set(bKey, [entry]);
    }

    const dummy = new THREE.Object3D();
    const tmpColor = new THREE.Color();
    let heroCount = 0;
    let microCount = 0;

    interface ManagedMesh {
      inst: THREE.InstancedMesh;
      allMatrices: Float32Array;
      allColors: Float32Array;
      slices: { chunkId: number; offset: number; count: number }[];
    }
    const managedMeshes: ManagedMesh[] = [];
    /** v5.2: tag -> (managed mesh, instance index) of every static instance of a choppable prop. */
    const tagRefs = new Map<number, { mesh: number; index: number }[]>();

    for (const matKind of MATERIAL_KINDS) {
      for (const detailKind of ['hero', 'micro'] as VoxelDetailKind[]) {
        const list = buckets.get(`${matKind}:${detailKind}`);
        if (!list || list.length === 0) continue;
        if (chunkSize > 0) list.sort((a, b) => a.chunkId - b.chunkId);

        const geom = detailKind === 'hero' ? getHeroVoxelGeometry() : getMicroVoxelGeometry();
        const mat = createVoxelMaterial(matKind);
        materials.push(mat);
        (materialsByKind[matKind] ??= []).push(mat);

        const inst = new THREE.InstancedMesh(geom, mat, list.length);
        inst.name = `${groupName}-${matKind}-${detailKind}`;
        const castsShadow = matKind !== 'glass' && matKind !== 'water' && matKind !== 'emissive';
        inst.castShadow = castsShadow;
        inst.receiveShadow = matKind !== 'glass';

        const slices: { chunkId: number; offset: number; count: number }[] = [];
        let curChunk = -1;
        for (let i = 0; i < list.length; i++) {
          const { box: b, chunkId } = list[i];
          if (chunkSize > 0) {
            if (chunkId !== curChunk) {
              slices.push({ chunkId, offset: i, count: 1 });
              curChunk = chunkId;
            } else {
              slices[slices.length - 1].count++;
            }
          }
          dummy.position.set(b.cx, b.cy, b.cz);
          dummy.rotation.set(0, b.yaw ?? 0, 0);
          dummy.scale.set(b.sx, b.sy, b.sz);
          dummy.updateMatrix();
          inst.setMatrixAt(i, dummy.matrix);
          tmpColor.setHex(b.color);
          inst.setColorAt(i, tmpColor);
          if (b.tag !== undefined && chunkSize > 0) {
            const ref = { mesh: managedMeshes.length, index: i };
            const refs = tagRefs.get(b.tag);
            if (refs) refs.push(ref);
            else tagRefs.set(b.tag, [ref]);
          }
        }
        inst.instanceMatrix.needsUpdate = true;
        if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
        if (chunkSize > 0) {
          // Dynamic chunk compaction changes inst.count without reallocating GPU buffers
          inst.frustumCulled = false;
          managedMeshes.push({
            inst,
            allMatrices: new Float32Array(inst.instanceMatrix.array as Float32Array),
            allColors: inst.instanceColor
              ? new Float32Array(inst.instanceColor.array as Float32Array)
              : new Float32Array(list.length * 3),
            slices,
          });
        } else {
          inst.computeBoundingSphere();
        }

        group.add(inst);
        if (detailKind === 'hero') {
          heroMeshes.push(inst);
          heroCount += list.length;
        } else {
          microMeshes.push(inst);
          microCount += list.length;
        }
      }
    }

    const totalInstances = heroCount + microCount;
    let chunkController: ChunkedMeshController | undefined;
    if (chunkSize > 0) {
      const totalChunks = chunkMetaList.length;
      const lastMask = new Uint8Array(totalChunks).fill(1);
      const nextMask = new Uint8Array(totalChunks);
      let curVisibleChunks = totalChunks;
      let curVisibleInstances = totalInstances;

      let tagsDirty = false;
      const hiddenTags = new Map<number, Float32Array>();
      const setTagHidden = (tag: number, hidden: boolean): boolean => {
        const refs = tagRefs.get(tag);
        if (!refs || hidden === hiddenTags.has(tag)) return false;
        if (hidden) {
          // Park the originals, then collapse every instance to a zero-scale matrix
          const saved = new Float32Array(refs.length * 16);
          refs.forEach((ref, n) => {
            const all = managedMeshes[ref.mesh].allMatrices;
            saved.set(all.subarray(ref.index * 16, ref.index * 16 + 16), n * 16);
            all.fill(0, ref.index * 16, ref.index * 16 + 15);
          });
          hiddenTags.set(tag, saved);
        } else {
          const saved = hiddenTags.get(tag)!;
          refs.forEach((ref, n) => {
            managedMeshes[ref.mesh].allMatrices.set(saved.subarray(n * 16, n * 16 + 16), ref.index * 16);
          });
          hiddenTags.delete(tag);
        }
        tagsDirty = true;
        // Re-compact with the current chunk mask so the change shows on the very next frame
        applyVisibility(chunk => lastMask[chunk.id] === 1);
        return true;
      };

      const applyVisibility = (isVisible: (chunk: SpatialChunkMeta) => boolean): ChunkVisibilityResult => {
        let visibleChunks = 0;
        let same = true;
        for (let i = 0; i < totalChunks; i++) {
          const v = isVisible(chunkMetaList[i]) ? 1 : 0;
          nextMask[i] = v;
          if (v) visibleChunks++;
          if (v !== lastMask[i]) same = false;
        }
        if (same && !tagsDirty) {
          return {
            totalChunks,
            visibleChunks: curVisibleChunks,
            visibleInstances: curVisibleInstances,
            changed: false,
          };
        }
        tagsDirty = false;
        lastMask.set(nextMask);
        let visibleInstances = 0;
        for (const m of managedMeshes) {
          const dstMat = m.inst.instanceMatrix.array as Float32Array;
          const dstCol = m.inst.instanceColor?.array as Float32Array | undefined;
          let writeIdx = 0;
          for (const sl of m.slices) {
            if (!lastMask[sl.chunkId]) continue;
            dstMat.set(
              m.allMatrices.subarray(sl.offset * 16, (sl.offset + sl.count) * 16),
              writeIdx * 16,
            );
            if (dstCol) {
              dstCol.set(
                m.allColors.subarray(sl.offset * 3, (sl.offset + sl.count) * 3),
                writeIdx * 3,
              );
            }
            writeIdx += sl.count;
          }
          m.inst.count = writeIdx;
          m.inst.instanceMatrix.needsUpdate = true;
          if (m.inst.instanceColor) m.inst.instanceColor.needsUpdate = true;
          visibleInstances += writeIdx;
        }
        curVisibleChunks = visibleChunks;
        curVisibleInstances = visibleInstances;
        return { totalChunks, visibleChunks, visibleInstances, changed: true };
      };

      const isPointVisible = (x: number, z: number): boolean => {
        const id = chunkKeyToId.get(`${Math.floor(x / chunkSize)},${Math.floor(z / chunkSize)}`);
        return id !== undefined && lastMask[id] === 1;
      };

      chunkController = {
        chunkSize,
        totalChunks,
        totalInstances,
        chunks: chunkMetaList,
        applyVisibility,
        showAll: () => applyVisibility(() => true),
        getVisibleChunks: () => curVisibleChunks,
        isPointVisible,
        setTagHidden,
      };
    }

    // Mandatory palette/buffer reset on every build() call
    this.reset();

    return {
      group,
      heroMeshes,
      microMeshes,
      mergedBoxes,
      instanceCount: totalInstances,
      heroCount,
      microCount,
      batchCount: heroMeshes.length + microMeshes.length,
      materials,
      materialsByKind,
      chunkController,
    };
  }
}

// ===========================================================================
// SINGLE-DRAW-CALL PROP MESHES (animated dioramas: pets, roof, islets, decor)
// ===========================================================================

const PROP_GLOW: Record<VoxelMaterialKind, number> = {
  matte: 0,
  crystal: 0.3,
  gold: 0.1,
  emissive: 1,
  glass: 0.06,
  water: 0.25,
};

export interface PropMaterialOptions {
  transparent?: boolean;
  opacity?: number;
  roughness?: number;
  metalness?: number;
}

/**
 * Vertex-coloured standard material whose emission is driven per-vertex by `aGlow`,
 * so one mesh can mix matte timber, glowing lantern panes, and crystal cores in one draw call.
 */
export function createPropMaterial(opts: PropMaterialOptions = {}): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: opts.roughness ?? 0.72,
    metalness: opts.metalness ?? 0.05,
    transparent: opts.transparent ?? false,
    opacity: opts.opacity ?? 1,
    depthWrite: !(opts.transparent ?? false),
  });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uGlowScale = voxelSharedUniforms.uGlowScale;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aGlow;\nvarying float vGlow;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGlow = aGlow;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uGlowScale;\nvarying float vGlow;')
      .replace(
        '#include <emissivemap_fragment>',
        '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vColor.rgb * vGlow * uGlowScale;',
      );
  };
  mat.customProgramCacheKey = () => 'voxel-prop-glow';
  return mat;
}

let sharedPropMaterial: THREE.MeshStandardMaterial | null = null;

export function getSharedPropMaterial(): THREE.MeshStandardMaterial {
  if (!sharedPropMaterial) sharedPropMaterial = createPropMaterial();
  return sharedPropMaterial;
}

export interface PropMeshOptions {
  name?: string;
  /** Uniform scale applied to box positions/sizes (0.25 turns 0.25u cells into 1/16u micro-voxels). */
  scale?: number;
  /** Pivot, in the builder's world units before scaling, subtracted from every box. */
  origin?: [number, number, number];
  material?: THREE.Material;
  filter?: (box: MergedVoxelBox) => boolean;
  castShadow?: boolean;
  receiveShadow?: boolean;
  /** Skip vertex colours (used for landmark spires whose material colour is engine-driven). */
  plainWhite?: boolean;
}

const BOX_FACES: { n: [number, number, number]; v: [number, number, number][] }[] = [
  { n: [1, 0, 0], v: [[1, -1, 1], [1, -1, -1], [1, 1, -1], [1, 1, 1]] },
  { n: [-1, 0, 0], v: [[-1, -1, -1], [-1, -1, 1], [-1, 1, 1], [-1, 1, -1]] },
  { n: [0, 1, 0], v: [[-1, 1, 1], [1, 1, 1], [1, 1, -1], [-1, 1, -1]] },
  { n: [0, -1, 0], v: [[-1, -1, -1], [1, -1, -1], [1, -1, 1], [-1, -1, 1]] },
  { n: [0, 0, 1], v: [[-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]] },
  { n: [0, 0, -1], v: [[1, -1, -1], [-1, -1, -1], [-1, 1, -1], [1, 1, -1]] },
];

export function buildPropGeometry(
  boxes: MergedVoxelBox[],
  opts: PropMeshOptions = {},
): THREE.BufferGeometry {
  const list = opts.filter ? boxes.filter(opts.filter) : boxes;
  const scale = opts.scale ?? 1;
  const [ox, oy, oz] = opts.origin ?? [0, 0, 0];
  const n = list.length;
  const positions = new Float32Array(n * 72);
  const normals = new Float32Array(n * 72);
  const colors = new Float32Array(n * 72);
  const glows = new Float32Array(n * 24);
  const indices = new Uint32Array(n * 36);
  const col = new THREE.Color();

  for (let i = 0; i < n; i++) {
    const b = list[i];
    const cx = (b.cx + CELL_ORIGIN_SHIFT - ox) * scale;
    const cy = (b.cy + CELL_ORIGIN_SHIFT - oy) * scale;
    const cz = (b.cz + CELL_ORIGIN_SHIFT - oz) * scale;
    const hx = b.sx * 0.5 * scale;
    const hy = b.sy * 0.5 * scale;
    const hz = b.sz * 0.5 * scale;
    if (opts.plainWhite) col.setRGB(1, 1, 1);
    else col.setHex(b.color);
    const glow = PROP_GLOW[b.material];
    for (let f = 0; f < 6; f++) {
      const face = BOX_FACES[f];
      const vBase = i * 24 + f * 4;
      for (let v = 0; v < 4; v++) {
        const p = (vBase + v) * 3;
        positions[p] = cx + face.v[v][0] * hx;
        positions[p + 1] = cy + face.v[v][1] * hy;
        positions[p + 2] = cz + face.v[v][2] * hz;
        normals[p] = face.n[0];
        normals[p + 1] = face.n[1];
        normals[p + 2] = face.n[2];
        colors[p] = col.r;
        colors[p + 1] = col.g;
        colors[p + 2] = col.b;
        glows[vBase + v] = glow;
      }
      const ii = i * 36 + f * 6;
      indices[ii] = vBase;
      indices[ii + 1] = vBase + 1;
      indices[ii + 2] = vBase + 2;
      indices[ii + 3] = vBase;
      indices[ii + 4] = vBase + 2;
      indices[ii + 5] = vBase + 3;
    }
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geom.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geom.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geom.setAttribute('aGlow', new THREE.BufferAttribute(glows, 1));
  geom.setIndex(new THREE.BufferAttribute(indices, 1));
  geom.computeBoundingSphere();
  geom.computeBoundingBox();
  return geom;
}

/** One merged, vertex-coloured mesh from greedy boxes: a whole animated prop in a single draw call. */
export function buildPropMesh(boxes: MergedVoxelBox[], opts: PropMeshOptions = {}): THREE.Mesh {
  const mesh = new THREE.Mesh(
    buildPropGeometry(boxes, opts),
    opts.material ?? getSharedPropMaterial(),
  );
  mesh.name = opts.name ?? 'voxel-prop';
  mesh.castShadow = opts.castShadow ?? true;
  mesh.receiveShadow = opts.receiveShadow ?? true;
  return mesh;
}

/**
 * Helper for creating the glowing 16x16 Voxel Mosaic CanvasTexture mounted on the island's easel.
 */
export function createEaselCanvasTexture(initialPixels: string): {
  canvas: HTMLCanvasElement;
  texture: THREE.CanvasTexture;
  updateFromGrid: (pixels: string) => void;
} {
  const canvas =
    typeof document !== 'undefined'
      ? document.createElement('canvas')
      : ({ width: 256, height: 256, getContext: () => null } as unknown as HTMLCanvasElement);
  canvas.width = 256;
  canvas.height = 256;

  const texture = new THREE.CanvasTexture(canvas);
  texture.magFilter = THREE.NearestFilter;
  texture.minFilter = THREE.NearestFilter;
  texture.colorSpace = THREE.SRGBColorSpace;

  const updateFromGrid = (pixels: string) => {
    const ctx = canvas.getContext?.('2d');
    if (!ctx) return;
    const cellSize = 16;
    ctx.fillStyle = MOSAIC_PALETTE[0];
    ctx.fillRect(0, 0, 256, 256);

    for (let i = 0; i < 256; i++) {
      const idx = parseInt(pixels.charAt(i) || '0', 10);
      const hex = MOSAIC_PALETTE[idx] ?? MOSAIC_PALETTE[0];
      const col = i % 16;
      const row = Math.floor(i / 16);
      ctx.fillStyle = hex;
      ctx.fillRect(col * cellSize, row * cellSize, cellSize, cellSize);
      // Subtle pixel bevel sheen
      ctx.fillStyle = 'rgba(255,255,255,0.12)';
      ctx.fillRect(col * cellSize, row * cellSize, cellSize, 2);
    }
    texture.needsUpdate = true;
  };

  updateFromGrid(initialPixels);
  return { canvas, texture, updateFromGrid };
}
