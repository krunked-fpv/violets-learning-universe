import { HarvestField, REACH, type ChopKind, type ChopProp, type Harvest, type ResourceNode } from './harvest';
import { MeadowBatch } from './meadowBatch';
import { CharacterBatch } from './characterBatch';
import { Walker, companionTravel, companionTarget, walkCellIndex, type PlayZone, type PlayZoneKind } from './violetWalk';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type {
  PlacedBlock,
  QualityTierSetting,
  RenderDistanceSetting,
  ResolvedQualityTier,
  SkyMode,
  SkyMood,
  WardrobeId,
  WonderId,
} from '../state/storage';
import type { EventOverlay, MonumentId } from '../weeks/types';
import {
  MOSAIC_PALETTE,
  SHOP_COLLECTIBLES,
  SHOP_COMPANION_IDS,
  SHOP_DECOR_IDS,
  computeRingBridgeState,
  skyModeForMood,
  type ShopCompanionId,
  type ShopDecorId,
} from '../state/storage';
import {
  MONUMENT_FOOTPRINT_RADIUS,
  TROPHY_MEMORY_LAYER_H,
  TROPHY_WALK_MAX,
  drawBiomeTreasure,
  drawRingLinkGlow,
  drawShopCompanion,
  drawShopDecor,
  drawShoreGate,
  drawTrophyPedestal,
  drawWeeklyMonument,
  trophyWalkSeats,
  trophyWalkSlot,
  trophyWalkStacks,
} from './weeklyMonuments';
import {
  CLOCK_GEAR_SPEED,
  CLOCK_GOLD,
  CLOCK_GOLD_PALE,
  FIREFLY_GOLD,
  FIREFLY_TEAL,
  INTERIOR_PROP_REACH,
  clampCameraToInterior,
  clockAngles,
  domeFirefly,
  interiorAt,
  type InteriorZone,
  forgeBreath,
  pendulumAngle,
  wallClockSeconds,
} from './livingWorld';
import { SKY_CRATE_HITS, SkyCrateField, drawSkyCrate, skyCrateConfetti, type SkyCrate } from './skyCrates';
import { icon } from '../ui/icons';
import {
  BUILD_PALETTE,
  BUILD_CAMERA_POS,
  BUILD_CAMERA_TARGET,
  BuildTerrace3D,
  STATION_YARD_TOYS,
  buildStationYardToys,
  cellCenter,
  mergeYardBlocks,
  type BuildPickHit,
  TERRACE_CENTER,
} from './buildTerrace';
import { voxelSharedUniforms, type IslandSpec, type IslandToySpec } from './voxelBuilder';
import {
  MONUMENT_SITE,
  RING_LINKS,
  SHORE_GATE_BAND,
  buildFrostcrystalIsland,
  type FrostcrystalIslandSpec,
} from './frostcrystalIsland';
import {
  PetBedVisit,
  PetZoomies,
  createVoxelPet,
  updateVoxelPetAnimation,
  type PetId,
  type PetWorldContext,
  type VoxelPetInstance,
} from './voxelPets';

export type CameraGear = 'gods-eye' | 'swoop-to-station' | 'swoop-to-violet' | 'explore-3p' |
  'explore-1p' | 'build' | 'bridge-cinematic';

/** v5.2 first-person look: one raw mouse event may never turn the view further than this (pixels). */
export const POINTER_LOCK_SPIKE = 250;
/** Radians of yaw / pitch per pixel of raw pointer-locked mouse movement. */
export const POINTER_LOCK_YAW = 0.0026;
export const POINTER_LOCK_PITCH = 0.0022;

/**
 * Pure 1st-person mouse-look step. A locked `mousemove` with no buttons held steers yaw / pitch;
 * a single-event spike (browser warp on lock / focus change) is ignored outright.
 */
export function pointerLookDelta(dx: number, dy: number): { yaw: number; pitch: number } | null {
  if (!Number.isFinite(dx) || !Number.isFinite(dy)) return null;
  if (Math.abs(dx) > POINTER_LOCK_SPIKE || Math.abs(dy) > POINTER_LOCK_SPIKE) return null;
  if (!dx && !dy) return null;
  return { yaw: -dx * POINTER_LOCK_YAW, pitch: dy * POINTER_LOCK_PITCH };
}

interface WorldRewards {
  vaultClaimed?: boolean;
  crownEquipped?: boolean;
  activePetId?: string;
  petHome?: boolean;
  /** v3.0 Pillar 3: homework stations (1–5) whose Sky-Crate is waiting on the plaza. */
  skyCrates?: readonly number[];
  /** v3.0 Pillar 3: Wardrobe cosmetics Violet is wearing. */
  wardrobe?: readonly WardrobeId[];
  wonders?: readonly WonderId[];
  yardStations?: readonly number[];
  eventOverlay?: EventOverlay;
  /** v6 Weekly Ring: today's ring, the Weekly Monument and the permanent Trophy Walk. */
  ring?: WeeklyRingView;
  /** v6 expanded Sanctuary Shop: collectibles owned (decor + companions appear on the plaza). */
  shopOwned?: readonly string[];
  /** v6 expanded Sanctuary Shop: wearables Violet has on. */
  shopWorn?: readonly string[];
}

/** v6 Weekly Ring view the host pushes into the world (all derived from the persisted state). */
export interface WeeklyRingView {
  /** Stations cleared today (any order): each opens its Inner Spoke + lights its outer-ring spans. */
  readonly dailyCompletedArenas: readonly number[];
  /** Islands (1–5) whose Biome Treasure is waiting today. */
  readonly treasures: readonly number[];
  /** 5/5 today and Island #6's Daily Crown Chest not opened yet. */
  readonly crownChestReady: boolean;
  readonly monumentId: MonumentId;
  readonly monumentName: string;
  readonly monumentStage: number;
  readonly stageLabel: string;
  /** Thursday Finale reached and this week's trophy not yet claimed. */
  readonly trophyClaimable: boolean;
  /** Permanent Weekly Trophies, oldest first (all shown: 12 Trophy Walk seats, trophy 13+ stacks as memory layers). */
  readonly trophies: readonly { readonly monumentId: MonumentId; readonly plaque: string }[];
}

/** Where every v6 Weekly Ring prop stands on the built island (seated once per island build). */
interface RingSites {
  readonly monument: THREE.Vector3;
  /** Index = island - 1; null when no clear footing was found. */
  readonly treasures: readonly (THREE.Vector3 | null)[];
  readonly trophySeats: readonly { x: number; y: number; z: number; yaw: number }[];
  /** Per RING_LINKS entry: the Shore Gate posts at its `from` and `to` ends. */
  readonly shore: readonly { from: THREE.Vector3; to: THREE.Vector3 }[];
  readonly decor: Readonly<Record<ShopDecorId, THREE.Vector3>>;
  readonly companions: Readonly<Record<ShopCompanionId, { pos: THREE.Vector3; yaw: number }>>;
}

/** Plaza-edge decor seats round the Monument lawn (relative to MONUMENT_SITE; the plaza is to the west). */
const SHOP_DECOR_OFFSETS: Readonly<Record<ShopDecorId, readonly [number, number]>> = {
  crystal_harp: [-3.4, -3.8],
  glow_mushroom_ring: [-3.4, 3.8],
  snowflake_windmill: [5.9, 0],
};
/** Shop companions stand just beside these Sanctuary pet pads. */
const SHOP_COMPANION_PADS: Readonly<Record<ShopCompanionId, string>> = { mittens: 'luna', nova: 'clover' };
const RING_LINK_GLOW = 0xffe6a3;

/** v6 read-only QA view of the Weekly Ring world props. */
export interface WeeklyRingQa {
  readonly monument: { readonly id: MonumentId; readonly stage: number; readonly x: number; readonly y: number; readonly z: number; readonly claimable: boolean } | null;
  /** Every claimed trophy (oldest first) with the Trophy Walk seat + stack tier it rests on. */
  readonly trophies: readonly { readonly x: number; readonly z: number; readonly seat: number; readonly tier: number; readonly plaque: string }[];
  readonly treasures: readonly { readonly island: number; readonly x: number; readonly y: number; readonly z: number }[];
  readonly litLinks: readonly string[];
  readonly shoreGates: readonly { readonly link: string; readonly island: number; readonly x: number; readonly z: number }[];
  readonly decor: readonly string[];
  readonly companions: readonly string[];
}

/** One waiting Sky-Crate, as the QA hook reports it. */
export interface SkyCrateQa {
  readonly arena: number;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly hits: number;
  readonly hitsToSmash: number;
  readonly landed: boolean;
}

/** v5.0 Phase 1: the hex-star world as the QA hook reports it (read-only). */
export interface MegaWorldQa {
  readonly biomes: readonly {
    readonly id: string;
    readonly name: string;
    readonly station: number | null;
    readonly angle: number;
    readonly x: number;
    readonly z: number;
    readonly radius: number;
    /** True once the biome's wind barrier is down (its station is done; the Crown needs all five). */
    readonly open: boolean;
  }[];
  readonly gates: readonly {
    readonly station: number;
    readonly label: string;
    readonly built: boolean;
    readonly x: number;
    readonly z: number;
  }[];
  readonly toyZones: number;
  readonly skyRings: number;
  readonly violet: {
    readonly skating: boolean;
    readonly boost: number;
    readonly speedScale: number;
    readonly gateBump: number;
    readonly skyState: Walker['skyState'];
    readonly blockedStationId: number | null;
  };
  readonly camera: {
    readonly distance: number;
    readonly minDistance: number;
    readonly defaultDistance: number;
    readonly maxDistance: number;
    readonly firstPersonFov: number;
  };
}

export interface VoxelEngineCallbacks {
  /** A pickaxe hit landed on a Sky-Crate (1, 2 … rising chime crunch) */
  onCrateHit?: (hit: number, arena: number) => void;
  /** The final hit shattered a Sky-Crate: bank the reward + unlock the next Wardrobe cosmetic */
  onSmashCrate?: (arena: number) => void;
  onGear?: (gear: CameraGear) => void;
  onHome?: () => void;
  onGateWait?: () => void;
  onStuck?: (stuck: boolean) => void;
  onFootstep?: (type: PlacedBlock['type'], pitch: number) => void;
  onPickaxe?: (hit: number) => void;
  onCollect?: (loot: Harvest) => void;
  onHearth?: () => void;
  onSelectLandmark: (arenaIndex: number) => void;
  onTapPet: (petId: PetId, petName: string) => void;
  onToggleBuildMode?: () => void;
  onBuildPlace?: (pos: { x: number; y: number; z: number }) => void;
  onBuildMine?: (pos: { x: number; y: number; z: number }) => void;
  onBuildSelectSlot?: (slotIndex: number) => void;
  onBuildUndo?: () => void;
  /** v5.2: a Crystal-Pickaxe swing landed on a decorative tree / rock / snow-bush (`broke` = it fell). */
  onChop?: (kind: ChopKind, hit: number, broke: boolean, blocks: number) => void;
  /** v5.2: Violet walked into (zone) or back out of (null) a walk-in biome interior. */
  onInterior?: (zone: { id: string; name: string } | null) => void;
  /** v5.2: Violet used a room's interactive prop (Healing Station, Prism Loom, Lab Button, Bells...). */
  onInteriorProp?: (propId: string, zoneId: string, label: string) => void;
  /** An island toy was played (fountain, snowmen hat-tip, cocoa cart, mailbox) */
  onPlayToy?: (kind: IslandToySpec['kind'], toyId: string) => void;
  /** A Star Shard landed and snapped a bridge span solid (drives the rising chime cue) */
  onBridgeSpanLockIn?: (arenaIndex: number, builtCount: number) => void;
  /** The Crown Vault lock shattered open (all five spans built) */
  onVaultOpened?: () => void;
  /** The Crown Vault was tapped (unlocked = joyful sparkle burst, locked = shows what is still missing) */
  onTapVault?: (unlocked: boolean, builtCount: number) => void;
  /** Violet unfolded her translucent Crystal Wings in mid-air */
  onGlideStart?: () => void;
  /** Violet touched down gently from a Crystal-Wing glide */
  onGlideLand?: () => void;
  /**
   * v5.0: Violet set off a biome toy (Spark Geyser / wind updraft, bounce pad, Banana-Piano key,
   * Frozen Pond skating, Parade Bell, Sky-Ring). `note` is the toy's rising step along its chain.
   */
  onPlayground?: (kind: PlayZoneKind | 'swarm', zoneId: string, note: number) => void;
  /** v5.0: a sealed Bridge Gate's wind barrier gently bounced Violet back from Biome `station` (1..5) */
  onGateBump?: (station: number, biomeName: string) => void;
  /** v6: Violet opened island `island`'s sparkling daily Biome Treasure (E / tap / reticle). */
  onClaimBiomeTreasure?: (island: number) => void;
  /** v6: the Weekly Monument plinth was used (claims the trophy at the Thursday Finale). */
  onTapMonument?: () => void;
  /** v6: a Sanctuary Trophy Walk pedestal was tapped (index into the trophies shown). */
  onTapTrophy?: (index: number, plaque: string) => void;
  /** v6: a Sanctuary Shop companion got a cheer. */
  onTapCompanion?: (id: string) => void;
}

export function chimePitch(x: number, z: number): number {
  const scale = [392,440,493.88,587.33,659.25,783.99,880,987.77,1174.66,1318.51];
  return scale[((x + z) % scale.length + scale.length) % scale.length];
}

export const FIRST_PERSON_FOV = 88;
/**
 * v5.0 Cozy Walk (`explore-3p`) chase boom. The 220u+ hex-star needs more horizon around Violet, so
 * the boot distance and the furthest wheel zoom-out are both 20% further back than v4.x (5.8 / 11).
 * The close end is unchanged: she can still dolly right in and swap to the 88° first-person view.
 */
export const EXPLORE_3P_MIN_DISTANCE = 2.5;
export const EXPLORE_3P_DEFAULT_DISTANCE = 6.96;
export const EXPLORE_3P_MAX_DISTANCE = 13.2;
/** One normalized wheel step of the Cozy Walk chase boom (positive `dy` = zoom out). */
export function exploreWheelZoom(zoom: number, dy: number): number {
  return THREE.MathUtils.clamp(zoom * Math.exp(dy * 0.0018), EXPLORE_3P_MIN_DISTANCE, EXPLORE_3P_MAX_DISTANCE);
}
export const EXPLORE_CULL_RADIUS: Record<RenderDistanceSetting, number> = {
  4: 28,
  8: 56,
  16: 160,
};
export const EXPLORE_FOG_RANGE: Record<RenderDistanceSetting, readonly [number, number]> = {
  4: [12, 32],
  8: [32, 66],
  16: [78, 134],
};

/** Euclidean distance in XZ from point (x, z) to the closest point on a chunk's AABB (0 when inside). */
export function chunkDistanceToPoint(
  chunk: { readonly minX: number; readonly maxX: number; readonly minZ: number; readonly maxZ: number },
  x: number,
  z: number,
): number {
  const dx = x < chunk.minX ? chunk.minX - x : x > chunk.maxX ? x - chunk.maxX : 0;
  const dz = z < chunk.minZ ? chunk.minZ - z : z > chunk.maxZ ? z - chunk.maxZ : 0;
  return Math.hypot(dx, dz);
}

export interface VoxelEngineTelemetry {
  gear: CameraGear;
  violet: { x: number; y: number; z: number; crowned: boolean; gliding: boolean } | null;
  petHome: boolean;
  tier: ResolvedQualityTier;
  skyMode: SkyMode;
  renderDistance: RenderDistanceSetting;
  totalChunks: number;
  visibleChunks: number;
  cameraFov: number;
  instanceCount: number;
  heroCount: number;
  microCount: number;
  batchCount: number;
  pointLightCount: number;
  patrolVerified: boolean;
  /** v5.2: true while the canvas holds the mouse (Minecraft-style 1st-person look). */
  pointerLocked: boolean;
  /** v5.2: id of the walk-in interior Violet is standing in, else null. */
  interior: string | null;
  /** True while the live render loop is paused behind a glass overlay */
  renderPaused: boolean;
  /** Auto-quality FPS guard step (0 = none, 1 = smooth shadows/DPR, 2 = Tablet Cozy fallback) */
  autoSmoothStep: AutoSmoothStep;
}

export interface QaProjectedPoint {
  readonly x: number;
  readonly y: number;
  readonly onScreen: boolean;
}

export interface VoxelEngineQaSceneSnapshot {
  readonly landmarks: readonly (QaProjectedPoint & { readonly id: string; readonly arenaIndex: number })[];
  readonly pets: readonly (QaProjectedPoint & {
    readonly id: string;
    readonly name: string;
    readonly visible: boolean;
    readonly chirping: boolean;
    readonly worldX: number;
    readonly worldY: number;
    readonly worldZ: number;
  })[];
  readonly toys: readonly (QaProjectedPoint & {
    readonly id: string;
    readonly kind: string;
    readonly unlocked: boolean;
    readonly active: boolean;
  })[];
  /** v5.2 exploration feel: pointer lock, walk-in interiors and choppable decor (read-only). */
  readonly exploration: {
    readonly pointerLocked: boolean;
    readonly reticle: boolean;
    readonly lookHint: boolean;
    readonly interior: string | null;
    readonly interiorBlend: number;
    readonly interiors: readonly string[];
    readonly choppables: number;
    readonly chopped: number;
  };
  readonly terracePadCells: readonly (QaProjectedPoint & { readonly gx: number; readonly gz: number })[];
  readonly terraceBlocks: readonly (QaProjectedPoint & {
    readonly gx: number;
    readonly gy: number;
    readonly gz: number;
    readonly type: string;
  })[];
  readonly emotes: { readonly hearts: number; readonly stars: number; readonly particles: number };
  /** Pass 5B Dripping Pixels alive right now, per family (all inside the shared particle pool). */
  readonly dripPixels: { readonly ghostDrips: number; readonly spanSparkles: number; readonly vaultShower: number };
  /** Pass 5B Ghost Blueprint hologram cubes drawn right now (Build Mode only). */
  readonly buildHolograms: number;
  /** Track A — automatic Pip's Yard station toys materialized from completed stations (1-5). */
  readonly yardToys?: readonly string[];
  readonly meadow?: {
    nodes: (QaProjectedPoint & {kind: string; hits: number; cooldown: number; base: number[]})[];
    shards: number;
    pickups: number;
    sleeping: boolean;
    swing: number;
    near: number;
    far: number;
  };
  /** v3.0 Pillar 3 — Sky-Crates waiting on the plaza right now. */
  readonly skyCrates?: readonly SkyCrateQa[];
  /** v3.0 Pillar 3 — wearables really drawn on Violet this frame (all false in first person). */
  readonly wardrobe?: { readonly crown: boolean; readonly cape: boolean; readonly hat: boolean; readonly wings: boolean };
  /** v3.0 Pillar 3 — Ghibli Sky Mood + the light-shaft / caustic levels it drives. */
  readonly atmosphere?: {
    readonly skyMood: SkyMood;
    readonly grade: string;
    readonly shafts: boolean;
    readonly shaftOpacity: number;
    readonly caustics: number;
    readonly snowDrift: number;
  };
  /** v3.0 Pillar 3 — living landmarks (Clocktower, Forge hearth, Snow-Dome swirl, Pip zoomies). */
  readonly living?: {
    readonly clockSeconds: number;
    readonly minuteAngle: number;
    readonly hourAngle: number;
    readonly gearAngle: number;
    readonly pendulum: number;
    readonly forgeGlow: number;
    readonly forgeEmbers: number;
    readonly fireflies: number;
    readonly pipZoomies: boolean;
  };
  /** True once the Crown Vault is unlocked (5/5) and the Frostcrystal Crown is free */
  readonly crownVisible: boolean;
  /** Bridge to Completion, Crown Vault, Golden Beacon and Station Pin state */
  readonly progression: ProgressionSnapshot;
  readonly mosaicPixels: string;
  /** Smart render-pause state (paused behind a glass overlay; rafScheduled false once the backdrop is frozen) */
  readonly render: {
    readonly paused: boolean;
    readonly rafScheduled: boolean;
    readonly frames: number;
    readonly autoSmoothStep: AutoSmoothStep;
  };
  readonly camera: {
    readonly x: number;
    readonly y: number;
    readonly z: number;
    readonly tx: number;
    readonly ty: number;
    readonly tz: number;
    readonly fov: number;
  };
  readonly chunks: {
    readonly total: number;
    readonly visible: number;
    readonly renderDistance: RenderDistanceSetting;
  };
}

interface Canvas2DFirework {
  x: number;
  y: number;
  vx: number;
  vy: number;
  color: string;
  life: number;
}

/** One pooled voxel particle (smoke wisp, ember, steam, firefly, firework, water-gem, mist puff). */
interface VoxelParticle {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
  size: number;
  grow: number;
  gravity: number;
  drag: number;
  color: number;
  /** Pass 5B: tags Dripping Pixels (bridge + Vault) so QA can count them. */
  kind?: ParticleKind;
}

/** Dripping Pixels families (all share the one pooled voxel-particle InstancedMesh: 0 new batches). */
export type ParticleKind = 'ghost-drip' | 'span-sparkle' | 'vault-shower' | 'build-snap' | 'forge-ember' | 'crate-confetti';

interface ParticleEmitter {
  rate: number;
  acc: number;
  enabled?: () => boolean;
  emit: () => void;
}

interface EmoteSprite {
  x: number;
  y: number;
  z: number;
  vy: number;
  life: number;
  maxLife: number;
  phase: number;
  size: number;
}

/** One Star lock-in cinematic: Star Shard flight from a station gem into its bridge span. */
interface StarCelebration {
  arenaIndex: number;
  span: number;
  t: number;
  landed: boolean;
  /** This lock-in completes the bridge, so the Vault opens before the camera heads home. */
  finale: boolean;
  from: THREE.Vector3;
  ctrl: THREE.Vector3;
  to: THREE.Vector3;
}

const SHARD_LAUNCH_S = 0.4;
const SHARD_FLIGHT_S = 0.95;
const SPAN_SNAP_S = 0.5;
/** Total bridge visit per Star (the 5/5 finale lingers to watch the Vault open). */
const CELEBRATION_S = 2.2;
const CELEBRATION_FINALE_S = 4.1;

function easeOutBack(t: number): number {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
}

interface SkyPalette {
  zenith: number;
  mid: number;
  horizon: number;
  below: number;
  fog: number;
  fogDensity: number;
  hemiSky: number;
  hemiGround: number;
  hemiIntensity: number;
  sun: number;
  sunIntensity: number;
  rim: number;
  rimIntensity: number;
  exposure: number;
  glowScale: number;
  skyTint: number;
  mistColor: [number, number];
  mistOpacity: [number, number];
}

/**
 * v3.0 Pillar 3 — the four hand-graded skies. `day` and `aurora` are the two base skies the HUD
 * toggle has always switched between; `golden` (on the day base) and `twilight` (on the night
 * base) are the two extra Ghibli Sky Mood grades.
 */
export type SkyGrade = SkyMode | 'golden' | 'twilight';

/** Per-grade atmosphere FX: god-ray / aurora light shafts, sun bloom, caustics, snowfall drift. */
interface SkyFx {
  shaft: number;
  shaftOpacity: number;
  sunGlow: [number, number, number];
  caustics: number;
  /** Snowfall speed scale + sideways drift amplitude (world units / second). */
  snowFall: number;
  snowDrift: number;
  aurora: boolean;
  stars: boolean;
}

const SKY_FX: Record<SkyGrade, SkyFx> = {
  day: { shaft: 0xfff3d2, shaftOpacity: 0.15, sunGlow: [0.2, 0.165, 0.1], caustics: 0.5, snowFall: 1, snowDrift: 0.22, aurora: false, stars: false },
  // Low amber sun: long honeyed god-rays, slow lazy snowfall, the pond lit up with caustics
  golden: { shaft: 0xffc56e, shaftOpacity: 0.3, sunGlow: [0.46, 0.27, 0.1], caustics: 0.85, snowFall: 0.6, snowDrift: 0.34, aurora: false, stars: false },
  // Rose-violet dusk: first stars, faint pink shafts off the last light, lanterns carrying the scene
  twilight: { shaft: 0xffa8c9, shaftOpacity: 0.1, sunGlow: [0.17, 0.085, 0.11], caustics: 0.6, snowFall: 0.75, snowDrift: 0.3, aurora: false, stars: true },
  // Aurora curtains with soft mint light shafts falling out of them
  aurora: { shaft: 0x8ff2e0, shaftOpacity: 0.085, sunGlow: [0.035, 0.04, 0.085], caustics: 0.7, snowFall: 1, snowDrift: 0.26, aurora: true, stars: true },
};

const SKY: Record<SkyGrade, SkyPalette> = {
  // Golden Hour: honey-peach horizon under a soft periwinkle zenith, warm rim light on every edge
  golden: {
    zenith: 0x6f8fe0,
    mid: 0xffc9a0,
    horizon: 0xffe3b0,
    below: 0xf5c6b8,
    fog: 0xfbdcc0,
    fogDensity: 0.0015,
    hemiSky: 0xffe6c7,
    hemiGround: 0xc79ad8,
    hemiIntensity: 0.98,
    sun: 0xffc27a,
    sunIntensity: 2.7,
    rim: 0xffa25e,
    rimIntensity: 1.05,
    exposure: 1.06,
    glowScale: 0.95,
    skyTint: 0xffe2b8,
    mistColor: [0xffe9d2, 0xffd2c4],
    mistOpacity: [0.92, 0.88],
  },
  // Cozy Twilight: rosy dusk band melting up into deep violet, windows and lanterns glowing
  twilight: {
    zenith: 0x1d1650,
    mid: 0x5a3d9a,
    horizon: 0xf09ab0,
    below: 0x7a4f9e,
    fog: 0x6b4a9c,
    fogDensity: 0.0016,
    hemiSky: 0xa893ea,
    hemiGround: 0x3a2260,
    hemiIntensity: 0.78,
    sun: 0xffb9a0,
    sunIntensity: 1.35,
    rim: 0xff9a8a,
    rimIntensity: 0.8,
    exposure: 1.08,
    glowScale: 1.6,
    skyTint: 0xc9b4ff,
    mistColor: [0x9a82d8, 0x7c63bd],
    mistOpacity: [0.6, 0.52],
  },
  // Sunlit Snow-Day: bright, airy Ghibli winter daylight under an azure-lavender zenith
  day: {
    zenith: 0x5f90ee,
    mid: 0x98c4ff,
    horizon: 0xe6e8ff,
    below: 0xbccdfa,
    fog: 0xd7e0fd,
    fogDensity: 0.0014,
    hemiSky: 0xe4f0ff,
    hemiGround: 0xb9a8e8,
    hemiIntensity: 1.05,
    sun: 0xfff0cc,
    sunIntensity: 2.55,
    rim: 0x9cc9ff,
    rimIntensity: 0.5,
    exposure: 1.04,
    glowScale: 0.7,
    skyTint: 0xd4ecff,
    mistColor: [0xffffff, 0xf2e9ff],
    mistOpacity: [0.94, 0.9],
  },
  // Starlight Aurora: velvety twilight-indigo with warm lanterns doing the talking
  aurora: {
    zenith: 0x0a0624,
    mid: 0x1a1050,
    horizon: 0x47298a,
    below: 0x2b1a60,
    fog: 0x2c1b62,
    fogDensity: 0.0017,
    hemiSky: 0x7a6fd6,
    hemiGround: 0x160c3a,
    hemiIntensity: 0.6,
    sun: 0xb4c8ff,
    sunIntensity: 1.12,
    rim: 0xf472b6,
    rimIntensity: 0.6,
    exposure: 1.1,
    glowScale: 1.85,
    // Lagoon glints + fresnel pick up the mint hem of the aurora: shimmering ice-turquoise at night
    skyTint: 0x7fe6ec,
    mistColor: [0x6f5fc4, 0x56469f],
    mistOpacity: [0.48, 0.42],
  },
};

const MIST_Y = [-31, -39];
// v5.0: the 60° hex-star spans ~220u x 244u, so the Sky-Map hero fit and orbit pull-back grow with it
const HERO_HALF_WIDTH = 132;
const MIN_CAM_DISTANCE = 11;
const MAX_CAM_DISTANCE = 420;

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** One horizontal run of lit pixels in a pixel-art sprite: centre offset + width, in world units. */
interface PixelRun {
  x: number;
  y: number;
  w: number;
  cell: number;
}

/**
 * v3.0 Pillar 3 batch reclaim — hearts & stars no longer own a draw batch each. A sprite is the
 * same pixel pattern, cut into row-runs and written as boxes into the shared voxel-particle pool.
 */
function pixelRuns(rows: string[], cell: number): PixelRun[] {
  const runs: PixelRun[] = [];
  const h = rows.length;
  const w = rows[0].length;
  for (let r = 0; r < h; r++) {
    for (let c = 0; c < w; c++) {
      if (rows[r][c] !== 'X') continue;
      let end = c;
      while (end + 1 < w && rows[r][end + 1] === 'X') end++;
      runs.push({ x: ((c + end) / 2 - (w - 1) / 2) * cell, y: ((h - 1) / 2 - r) * cell, w: (end - c + 1) * cell, cell });
      c = end;
    }
  }
  return runs;
}

const HEART_ROWS = ['.XX.XX.', 'XXXXXXX', 'XXXXXXX', '.XXXXX.', '..XXX..', '...X...'];
const STAR_ROWS = ['...X...', '..XXX..', 'XXXXXXX', '.XXXXX.', '.XXXXX.', '.XX.XX.', 'X.....X'];
const HEART_RUNS = pixelRuns(HEART_ROWS, 0.085);
const STAR_RUNS = pixelRuns(STAR_ROWS, 0.08);
const EMOTE_CAP = 28;
const HEART_HEX = 0xff6fa8;
const STAR_HEX = 0xffd45e;
/** Dome fireflies ride the same pool: one glowing voxel + one soft halo voxel each. */
const FIREFLY_COUNT = 16;
/** Immediate-mode tail appended after the simulated particles (hearts, stars, fireflies). */
const SEASON_PARTICLES = 72;
const AURA_PARTICLES = 16;
const RAINBOW = [0xff5681, 0xffab51, 0xffea68, 0x83ffc4, 0x66c7ff, 0xde9aff];
const EVENT_LOOKS = {
  holiday: { tint: 0x53cd92, colors: [0xff6d8d, 0xffe791, 0x7fffd3], fall: 0.85, size: 0.17 },
  winter: { tint: 0x85caff, colors: [0xffffff, 0xdcf1ff, 0xbcddff], fall: 1.45, size: 0.13 },
  spring: { tint: 0xf09abc, colors: [0xffb4d5, 0xf87eb7, 0xffdfeb], fall: 1.8, size: 0.19 },
  celebration: { tint: 0xc796ff, colors: RAINBOW, fall: 2.55, size: 0.22 },
};
const SKY_RING_PIXELS = 20;
const PARTICLE_TAIL = SKY_RING_PIXELS + EMOTE_CAP * (HEART_RUNS.length + STAR_RUNS.length) + FIREFLY_COUNT * 2
  + SEASON_PARTICLES + AURA_PARTICLES;

function isTypingTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el || typeof el.tagName !== 'string') return false;
  const tag = el.tagName.toUpperCase();
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable === true;
}

export interface Rect2D {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

// ---------------------------------------------------------------------------
// PASS 5A — progression state, floating Station Pins and their zero-overlap layout (all pure / DOM-only)
// ---------------------------------------------------------------------------

/** One bridge span per Arena Star: span `i` is earned by Arena `i + 1`. */
export const BRIDGE_SPAN_COUNT = 5;

/** The five homework stations, in Arena order (labels are exactly what the Station Pins show). */
export const STATION_PINS = [
  { arenaIndex: 1, name: 'Spelling', landmark: 'Crystal Anvil Forge' },
  { arenaIndex: 2, name: 'Time & Coins', landmark: 'Frost-Clock & Market' },
  { arenaIndex: 3, name: 'Math', landmark: 'Number-Block Quarry' },
  { arenaIndex: 4, name: 'Insects', landmark: 'Insect Snow-Dome' },
  { arenaIndex: 5, name: 'Read & Art', landmark: 'Cozy Cabin Studio' },
] as const;

/** `next` = the one station to do now, `waiting` = unfinished, `done` = mastered. */
export type StationPinState = 'next' | 'waiting' | 'done';

export interface ProgressionState {
  /** spans[i] is true once Arena `i + 1` has earned its Star. */
  readonly spans: readonly boolean[];
  readonly builtCount: number;
  readonly vaultUnlocked: boolean;
  /** Station carrying the Golden Sky-Beacon (null once everything is mastered). */
  readonly nextArenaIndex: number | null;
  readonly stations: readonly { readonly arenaIndex: number; readonly state: StationPinState }[];
}

export function stationPinLabel(arenaIndex: number): string {
  const pin = STATION_PINS.find((p) => p.arenaIndex === arenaIndex);
  return pin ? `${pin.arenaIndex} · ${pin.name}` : String(arenaIndex);
}

/** Lowest-numbered Arena (1..5) that has not earned its Star yet. */
export function firstUnfinishedArena(completedArenas: readonly number[]): number | null {
  for (let i = 1; i <= BRIDGE_SPAN_COUNT; i++) {
    if (!completedArenas.includes(i)) return i;
  }
  return null;
}

/**
 * Pure progression model shared by the 3D island, the 2D Safe canvas and the Station Pins.
 * `nextArenaIndex` only counts when it names an unfinished Arena 1..5 — the Golden Beacon can
 * never sit on a mastered station.
 */
export function computeProgressionState(
  completedArenas: readonly number[],
  nextArenaIndex: number | null,
): ProgressionState {
  const spans = Array.from({ length: BRIDGE_SPAN_COUNT }, (_, i) => completedArenas.includes(i + 1));
  const builtCount = spans.filter(Boolean).length;
  const next =
    nextArenaIndex !== null &&
    Number.isInteger(nextArenaIndex) &&
    nextArenaIndex >= 1 &&
    nextArenaIndex <= BRIDGE_SPAN_COUNT &&
    !spans[nextArenaIndex - 1]
      ? nextArenaIndex
      : null;
  return {
    spans,
    builtCount,
    vaultUnlocked: builtCount >= BRIDGE_SPAN_COUNT,
    nextArenaIndex: next,
    stations: spans.map((done, i) => ({
      arenaIndex: i + 1,
      state: done ? 'done' : next === i + 1 ? 'next' : 'waiting',
    })),
  };
}

/**
 * Station Pins belong to the calm Hub only: never over Build Mode, Focus Arenas, Drawers,
 * a Star lock-in, or (v2.5 Wave B) the "Mystery Vault unlocked!" reveal card.
 */
export function shouldShowStationPins(s: {
  tier: ResolvedQualityTier;
  focusMode: boolean;
  buildMode: boolean;
  overlayOpen: boolean;
  celebrating: boolean;
  revealOpen?: boolean;
}): boolean {
  return (
    s.tier !== '2d-safe' &&
    !s.focusMode &&
    !s.buildMode &&
    !s.overlayOpen &&
    !s.celebrating &&
    !s.revealOpen
  );
}

export interface StationPinAnchor {
  readonly arenaIndex: number;
  /** Projected landmark anchor in viewport pixels. */
  readonly x: number;
  readonly y: number;
  readonly onScreen: boolean;
  readonly width: number;
  readonly height: number;
}

export interface StationPinPlacement extends Rect2D {
  readonly arenaIndex: number;
  readonly visible: boolean;
  readonly anchorX: number;
  readonly anchorY: number;
}

/** A screen rect pins must keep clear of; `ignoreFor` exempts one station (its own beacon column). */
export interface StationPinObstacle extends Rect2D {
  readonly ignoreFor?: number;
}

/** The Top HUD's 5/5 crown banner: the only HUD chrome that reaches below the pin safe line. */
const CROWN_BANNER_SELECTOR = '.crown-glass-pill';
/** Pass 5B: the 1-line Pip Bridge-Span nudge above the dock (pins step around it). */
const PIP_NUDGE_SELECTOR = '.pip-bridge-nudge:not([hidden])';
const PIN_MARGIN_X = 12;
const PIN_BOTTOM_SAFE = 96;
const PIN_LIFT = 10;
const PIN_GAP = 4;

/**
 * Floats each Station Pin just above its projected landmark, clamps it inside the safe zone (clear
 * of the Top HUD and Bottom Dock), then relaxes every overlapping pair apart — and away from any
 * fixed obstacle rectangles — so no pin ever touches another pin.
 * Deterministic: pins are ordered by their landmark, never by iteration luck.
 */
export function computeStationPinLayout(params: {
  anchors: readonly StationPinAnchor[];
  viewportWidth: number;
  viewportHeight: number;
  obstacles?: readonly StationPinObstacle[];
}): StationPinPlacement[] {
  const { anchors, viewportWidth: w, viewportHeight: h } = params;
  const obstacles = params.obstacles ?? [];
  const topSafe = w <= 1040 ? 74 : 82;
  interface Box { a: StationPinAnchor; cx: number; cy: number }
  const live: Box[] = [];
  const clampBox = (b: Box): void => {
    const hw = b.a.width / 2;
    const hh = b.a.height / 2;
    const minX = PIN_MARGIN_X + hw;
    const minY = topSafe + hh;
    b.cx = Math.max(minX, Math.min(Math.max(minX, w - PIN_MARGIN_X - hw), b.cx));
    b.cy = Math.max(minY, Math.min(Math.max(minY, h - PIN_BOTTOM_SAFE - hh), b.cy));
  };
  if (w > 0 && h > 0) {
    for (const a of anchors) {
      if (!a.onScreen) continue;
      const b: Box = { a, cx: a.x, cy: a.y - PIN_LIFT - a.height / 2 };
      clampBox(b);
      live.push(b);
    }
  }

  for (let iter = 0; iter < 64; iter++) {
    let moved = false;
    for (let i = 0; i < live.length; i++) {
      for (let j = i + 1; j < live.length; j++) {
        const p = live[i];
        const q = live[j];
        const ox = (p.a.width + q.a.width) / 2 + PIN_GAP - Math.abs(p.cx - q.cx);
        const oy = (p.a.height + q.a.height) / 2 + PIN_GAP - Math.abs(p.cy - q.cy);
        if (ox <= 0.01 || oy <= 0.01) continue;
        moved = true;
        if (oy <= ox) {
          // Pins are wide and short: stack them, keeping the landmark that is higher on screen on top
          const pUp = p.a.y !== q.a.y ? p.a.y < q.a.y : p.a.arenaIndex < q.a.arenaIndex;
          p.cy += (pUp ? -oy : oy) / 2;
          q.cy += (pUp ? oy : -oy) / 2;
        } else {
          const pLeft = p.a.x !== q.a.x ? p.a.x < q.a.x : p.a.arenaIndex < q.a.arenaIndex;
          p.cx += (pLeft ? -ox : ox) / 2;
          q.cx += (pLeft ? ox : -ox) / 2;
        }
      }
    }
    for (const b of live) {
      for (const o of obstacles) {
        if (o.ignoreFor === b.a.arenaIndex) continue;
        const ox = (b.a.width + (o.right - o.left)) / 2 + PIN_GAP - Math.abs(b.cx - (o.left + o.right) / 2);
        const oy = (b.a.height + (o.bottom - o.top)) / 2 + PIN_GAP - Math.abs(b.cy - (o.top + o.bottom) / 2);
        if (ox <= 0.01 || oy <= 0.01) continue;
        moved = true;
        // Shortest slide (up / down / left / right) that stays in the safe zone and lands clear of
        // EVERY obstacle and every other pin — so a squeezed pin can never ping-pong
        const hw = b.a.width / 2;
        const hh = b.a.height / 2;
        const slides: [number, number][] = [
          [0, o.top - PIN_GAP - hh - b.cy],
          [0, o.bottom + PIN_GAP + hh - b.cy],
          [o.left - PIN_GAP - hw - b.cx, 0],
          [o.right + PIN_GAP + hw - b.cx, 0],
        ];
        slides.sort((s1, s2) => Math.abs(s1[0]) + Math.abs(s1[1]) - (Math.abs(s2[0]) + Math.abs(s2[1])));
        const inSafe = (cx: number, cy: number): boolean =>
          cx - hw >= PIN_MARGIN_X - 0.01 && cx + hw <= w - PIN_MARGIN_X + 0.01 && cy - hh >= topSafe - 0.01 && cy + hh <= h - PIN_BOTTOM_SAFE + 0.01;
        const hitsObstacle = (cx: number, cy: number): boolean =>
          obstacles.some((q) => q.ignoreFor !== b.a.arenaIndex && cx - hw < q.right + PIN_GAP - 0.02 && cx + hw > q.left - PIN_GAP + 0.02 && cy - hh < q.bottom + PIN_GAP - 0.02 && cy + hh > q.top - PIN_GAP + 0.02);
        const hitsPin = (cx: number, cy: number): boolean =>
          live.some((q) => q !== b && Math.abs(cx - q.cx) < hw + q.a.width / 2 + PIN_GAP - 0.02 && Math.abs(cy - q.cy) < hh + q.a.height / 2 + PIN_GAP - 0.02);
        const slide =
          slides.find(([dx, dy]) => inSafe(b.cx + dx, b.cy + dy) && !hitsObstacle(b.cx + dx, b.cy + dy) && !hitsPin(b.cx + dx, b.cy + dy)) ??
          slides.find(([dx, dy]) => inSafe(b.cx + dx, b.cy + dy) && !hitsObstacle(b.cx + dx, b.cy + dy)) ??
          slides.find(([dx, dy]) => inSafe(b.cx + dx, b.cy + dy)) ??
          slides[0];
        b.cx += slide[0];
        b.cy += slide[1];
      }
      clampBox(b);
    }
    if (!moved) break;
  }

  return anchors.map((a) => {
    const b = live.find((l) => l.a === a);
    if (!b) {
      return { arenaIndex: a.arenaIndex, visible: false, left: 0, top: 0, right: 0, bottom: 0, anchorX: a.x, anchorY: a.y };
    }
    return {
      arenaIndex: a.arenaIndex,
      visible: true,
      left: b.cx - a.width / 2,
      top: b.cy - a.height / 2,
      right: b.cx + a.width / 2,
      bottom: b.cy + a.height / 2,
      anchorX: a.x,
      anchorY: a.y,
    };
  });
}

export interface StationPinSnapshot extends Rect2D {
  readonly arenaIndex: number;
  readonly label: string;
  readonly state: StationPinState;
  readonly visible: boolean;
}

export interface ProgressionSnapshot {
  readonly spans: readonly boolean[];
  readonly builtCount: number;
  readonly vaultUnlocked: boolean;
  readonly nextArenaIndex: number | null;
  /** Arena whose landmark currently carries the Golden Sky-Beacon. */
  readonly beaconArenaIndex: number | null;
  readonly stations: readonly { readonly arenaIndex: number; readonly state: StationPinState }[];
  readonly celebrating: boolean;
  readonly pinsHidden: boolean;
  readonly pins: readonly StationPinSnapshot[];
}

/** Visible glass pill is 34px tall inside a 48px (--hit) tap target. */
const PIN_BODY_INSET = 7;

/**
 * The five floating Station Pins: real buttons layered over the 3D canvas, positioned every frame
 * from projected landmark anchors. Owns only DOM — the engine feeds it anchors, states and visibility.
 */
export class StationPinLayer {
  public readonly root: HTMLDivElement;
  private readonly pins: {
    arenaIndex: number;
    el: HTMLButtonElement;
    stem: HTMLSpanElement;
    body: HTMLSpanElement;
    state: StationPinState;
    w: number;
    h: number;
    shown: boolean;
    lastTransform: string;
  }[] = [];
  private placements: StationPinPlacement[] = [];
  private hidden = false;

  constructor(host: HTMLElement, onSelect: (arenaIndex: number) => void) {
    const root = document.createElement('div');
    root.className = 'station-pin-layer';
    root.setAttribute('role', 'group');
    root.setAttribute('aria-label', 'Homework stations');
    for (const def of STATION_PINS) {
      const el = document.createElement('button');
      el.type = 'button';
      el.className = 'station-pin';
      el.dataset.action = `station-pin-${def.arenaIndex}`;
      el.dataset.station = String(def.arenaIndex);
      el.style.display = 'none';
      const stem = document.createElement('span');
      stem.className = 'station-pin-stem';
      stem.setAttribute('aria-hidden', 'true');
      const body = document.createElement('span');
      body.className = 'station-pin-body';
      el.append(stem, body);
      el.addEventListener('click', (e) => {
        e.stopPropagation();
        onSelect(def.arenaIndex);
      });
      root.appendChild(el);
      this.pins.push({ arenaIndex: def.arenaIndex, el, stem, body, state: 'waiting', w: 0, h: 0, shown: false, lastTransform: '' });
    }
    host.appendChild(root);
    this.root = root;
    this.setStates(STATION_PINS.map((p) => ({ arenaIndex: p.arenaIndex, state: 'waiting' as StationPinState })));
  }

  /** Next = rose-gold pulse + "Next" chip, waiting = calm frosted pill, done = compact gold check. */
  public setStates(stations: readonly { arenaIndex: number; state: StationPinState }[]): void {
    for (const pin of this.pins) {
      const state = stations.find((s) => s.arenaIndex === pin.arenaIndex)?.state ?? 'waiting';
      const def = STATION_PINS.find((p) => p.arenaIndex === pin.arenaIndex)!;
      pin.state = state;
      pin.el.dataset.state = state;
      pin.el.classList.toggle('is-next', state === 'next');
      pin.el.classList.toggle('is-waiting', state === 'waiting');
      pin.el.classList.toggle('is-done', state === 'done');
      const label = stationPinLabel(pin.arenaIndex);
      const mark =
        state === 'done'
          ? `<span class="station-pin-mark">${icon('check', 13)}</span>`
          : '<span class="station-pin-mark"><span class="station-pin-dot"></span></span>';
      pin.body.innerHTML =
        `${mark}<span class="station-pin-label">${label.replace('&', '&amp;')}</span>` +
        (state === 'next' ? '<span class="station-pin-next">Next</span>' : '');
      const status = state === 'done' ? 'Star earned, play again' : state === 'next' ? 'Your next quest' : 'Not finished yet';
      pin.el.setAttribute('aria-label', `Station ${pin.arenaIndex}, ${def.name}. ${status}. Opens ${def.landmark}.`);
      pin.w = 0; // re-measure: the label row changed width
      pin.h = 0;
    }
  }

  public setHidden(hidden: boolean): void {
    this.hidden = hidden;
    this.root.hidden = hidden;
    this.root.classList.toggle('is-hidden', hidden);
  }

  public isHidden(): boolean {
    return this.hidden;
  }

  /** Forget cached sizes (fonts finished loading, viewport resized). */
  public invalidateSizes(): void {
    for (const pin of this.pins) {
      pin.w = 0;
      pin.h = 0;
    }
  }

  /** Measured size, or a label-length estimate when the DOM cannot be measured yet. */
  private sizeOf(pin: StationPinLayer['pins'][number]): { w: number; h: number } {
    if (pin.w > 0 && pin.h > 0) return { w: pin.w, h: pin.h };
    const mw = pin.shown ? pin.el.offsetWidth : 0;
    const mh = pin.shown ? pin.el.offsetHeight : 0;
    if (mw > 0 && mh > 0) {
      pin.w = mw;
      pin.h = mh;
      return { w: mw, h: mh };
    }
    const label = stationPinLabel(pin.arenaIndex);
    return { w: Math.round(50 + label.length * 7.6 + (pin.state === 'next' ? 50 : 0)), h: 48 };
  }

  /** Positions every pin from projected anchors; returns the resolved, clamped placements. */
  public layout(
    anchors: readonly { arenaIndex: number; x: number; y: number; onScreen: boolean }[],
    viewportWidth: number,
    viewportHeight: number,
    obstacles: readonly StationPinObstacle[] = [],
  ): StationPinPlacement[] {
    const sized: StationPinAnchor[] = this.pins.map((pin) => {
      const a = anchors.find((x) => x.arenaIndex === pin.arenaIndex);
      const { w, h } = this.sizeOf(pin);
      return { arenaIndex: pin.arenaIndex, x: a?.x ?? 0, y: a?.y ?? 0, onScreen: Boolean(a?.onScreen) && !this.hidden, width: w, height: h };
    });
    this.placements = computeStationPinLayout({ anchors: sized, viewportWidth, viewportHeight, obstacles });
    for (const pin of this.pins) {
      const pl = this.placements.find((x) => x.arenaIndex === pin.arenaIndex);
      if (!pl || !pl.visible) {
        if (pin.shown) {
          pin.el.style.display = 'none';
          pin.shown = false;
        }
        continue;
      }
      if (!pin.shown) {
        pin.el.style.display = '';
        pin.shown = true;
      }
      const transform = `translate(${pl.left.toFixed(1)}px, ${pl.top.toFixed(1)}px)`;
      if (transform !== pin.lastTransform) {
        pin.el.style.transform = transform;
        pin.lastTransform = transform;
      }
      // Hairline stem from the pill down to its landmark, so a nudged pin still clearly belongs to it
      const sx = Math.max(pl.left + 16, Math.min(pl.right - 16, pl.anchorX));
      const sy = pl.bottom - PIN_BODY_INSET;
      const dx = pl.anchorX - sx;
      const dy = pl.anchorY - sy;
      const len = Math.hypot(dx, dy);
      if (dy < 5 || len < 7) {
        pin.stem.style.opacity = '0';
      } else {
        pin.stem.style.opacity = '';
        pin.stem.style.width = `${len.toFixed(1)}px`;
        pin.stem.style.transform = `translate(${(sx - pl.left).toFixed(1)}px, ${(sy - pl.top).toFixed(1)}px) rotate(${Math.atan2(dy, dx).toFixed(4)}rad)`;
      }
    }
    return this.placements;
  }

  public getSnapshot(): StationPinSnapshot[] {
    return this.pins.map((pin) => {
      const pl = this.placements.find((x) => x.arenaIndex === pin.arenaIndex);
      const visible = !this.hidden && Boolean(pl?.visible);
      const r = (n: number): number => Math.round(n * 10) / 10;
      return {
        arenaIndex: pin.arenaIndex,
        label: stationPinLabel(pin.arenaIndex),
        state: pin.state,
        visible,
        left: visible && pl ? r(pl.left) : 0,
        top: visible && pl ? r(pl.top) : 0,
        right: visible && pl ? r(pl.right) : 0,
        bottom: visible && pl ? r(pl.bottom) : 0,
      };
    });
  }

  public dispose(): void {
    this.root.remove();
  }
}

export interface Safe2DLandmarkNode {
  readonly arenaIndex: number;
  readonly x: number;
  readonly y: number;
  readonly r: number;
  readonly label: string;
  readonly icon: string;
  readonly color: string;
  readonly circleRect: Rect2D;
  readonly labelCenterY: number;
  readonly labelRect: Rect2D;
}

export interface Safe2DPetNode {
  readonly index: number;
  readonly x: number;
  readonly y: number;
  readonly r: number;
  readonly rect: Rect2D;
}

export interface Safe2DLayout {
  readonly cx: number;
  readonly iy: number;
  readonly scale: number;
  readonly meadowRx: number;
  readonly meadowRy: number;
  readonly meadowCy: number;
  readonly easelX: number;
  readonly easelY: number;
  readonly easelSize: number;
  readonly easelFrameRect: Rect2D;
  readonly landmarks: readonly Safe2DLandmarkNode[];
  readonly pets: readonly Safe2DPetNode[];
  readonly crownCenterY: number;
  /** Crown Vault badge: a sealed chest until 5/5, then the Frostcrystal Crown. */
  readonly crownRect: Rect2D;
  /** Five Bridge-to-Completion tiles stepping up toward the Vault (index = Arena Star - 1). */
  readonly bridgeSpans: readonly Rect2D[];
}

const SAFE_2D_LANDMARKS = [
  { arenaIndex: 0, dx: 0, dy: -56, label: 'Beacon', icon: 'B', color: '#f472b6' },
  { arenaIndex: 1, dx: -184, dy: -48, label: '1. Forge', icon: '1', color: '#c084fc' },
  { arenaIndex: 2, dx: 156, dy: -58, label: '2. Clock', icon: '2', color: '#fbbf24' },
  { arenaIndex: 3, dx: 242, dy: 26, label: '3. Quarry', icon: '3', color: '#38bdf8' },
  { arenaIndex: 4, dx: 132, dy: 68, label: '4. Dome', icon: '4', color: '#34d399' },
  { arenaIndex: 5, dx: -134, dy: 62, label: '5. Cabin', icon: '5', color: '#f472b6' },
] as const;

/**
 * Pure non-overlapping geometry layout for the 2D Safe illustrated island across desktop,
 * landscape tablet (1024x600), and portrait tablet (600x1024) viewports.
 */
export function compute2DSafeLayout(
  width: number,
  height: number,
  petCount: number,
  bobOffset = 0,
  petHops?: readonly number[],
): Safe2DLayout {
  const cx = width * 0.5;
  const cy = height * 0.53;
  const scale = Math.min(1.45, Math.min((width - 36) / 660, (height - 200) / 400));
  const safeScale = Math.max(0.45, scale);
  const iy = cy + bobOffset;

  const meadowRx = 315 * safeScale;
  const meadowRy = 112 * safeScale;
  const meadowCy = iy + 12 * safeScale;

  const easelSize = 46 * safeScale;
  const easelX = cx - 262 * safeScale;
  const easelY = iy + 20 * safeScale;
  const framePad = Math.max(3, 4 * safeScale);
  const easelFrameRect: Rect2D = {
    left: easelX - framePad,
    top: easelY - framePad,
    right: easelX + easelSize + framePad,
    bottom: easelY + easelSize + framePad,
  };

  const labelFontPx = Math.max(11, Math.round(12.5 * safeScale));
  const labelPillH = Math.max(18, Math.round(labelFontPx + 7));
  const landmarks: Safe2DLandmarkNode[] = SAFE_2D_LANDMARKS.map((n) => {
    const x = cx + n.dx * safeScale;
    const y = iy + n.dy * safeScale;
    const r = 27 * safeScale;
    const labelW = Math.max(58, Math.round((n.label.length + 2) * (labelFontPx * 0.6) + 14));
    const labelCenterY = y + r + Math.max(13, Math.round(15 * safeScale));
    return {
      arenaIndex: n.arenaIndex,
      x,
      y,
      r,
      label: n.label,
      icon: n.icon,
      color: n.color,
      circleRect: { left: x - r, top: y - r, right: x + r, bottom: y + r },
      labelCenterY,
      labelRect: {
        left: x - labelW / 2,
        top: labelCenterY - labelPillH / 2,
        right: x + labelW / 2,
        bottom: labelCenterY + labelPillH / 2,
      },
    };
  });

  const petR = 11.5 * safeScale;
  const petSpacing = 28 * safeScale;
  const clampedPets = Math.max(0, petCount);
  const pets: Safe2DPetNode[] = Array.from({ length: clampedPets }, (_, idx) => {
    const px = cx + (idx - (clampedPets - 1) / 2) * petSpacing;
    const hop = Math.min(7.5 * safeScale, Math.max(0, petHops?.[idx] ?? 0));
    const py = iy + 42 * safeScale - hop;
    return {
      index: idx,
      x: px,
      y: py,
      r: petR,
      rect: { left: px - petR, top: py - petR, right: px + petR, bottom: py + petR },
    };
  });

  const crownCenterY = iy - 114 * safeScale;
  const crownRect: Rect2D = {
    left: cx - 22 * safeScale,
    top: crownCenterY - 16 * safeScale,
    right: cx + 22 * safeScale,
    bottom: crownCenterY + 12 * safeScale,
  };

  const tileW = 19 * safeScale;
  const tileH = 10 * safeScale;
  const tileGap = 4 * safeScale;
  const bridgeSpans: Rect2D[] = Array.from({ length: BRIDGE_SPAN_COUNT }, (_, i) => {
    const fromVault = BRIDGE_SPAN_COUNT - 1 - i;
    const right = crownRect.left - tileGap - fromVault * (tileW + tileGap);
    const midY = crownCenterY + fromVault * 2.5 * safeScale;
    return { left: right - tileW, top: midY - tileH / 2, right, bottom: midY + tileH / 2 };
  });

  return {
    cx,
    iy,
    scale: safeScale,
    meadowRx,
    meadowRy,
    meadowCy,
    easelX,
    easelY,
    easelSize,
    easelFrameRect,
    landmarks,
    pets,
    crownCenterY,
    crownRect,
    bridgeSpans,
  };
}

export function detectAutoQualityTier(): ResolvedQualityTier {
  if (typeof navigator === 'undefined') return 'ultra-4k';
  const ua = navigator.userAgent || '';
  const isFireOrMobile = /Silk|KF[A-Z0-9]+|Fire OS|Android|iPhone|iPad/i.test(ua);
  const lowCores = typeof navigator.hardwareConcurrency === 'number' && navigator.hardwareConcurrency <= 4;
  if (isFireOrMobile || lowCores) {
    return 'tablet-cozy';
  }
  // Desktop / laptop with WebGL2 boots straight into the Ultra 4K flagship
  return 'ultra-4k';
}

export function resolveQualityTier(setting: QualityTierSetting): ResolvedQualityTier {
  if (setting === 'auto') return detectAutoQualityTier();
  return setting;
}

// ---------------------------------------------------------------------------
// GPU diagnostics (pure helpers — no WebGL needed to test them)
// ---------------------------------------------------------------------------

export interface GpuInfo {
  /** Clean, human-readable device name, e.g. "NVIDIA GeForce RTX 2060" */
  readonly renderer: string;
  /** Clean vendor name, e.g. "NVIDIA" (may be empty when the browser hides it) */
  readonly vendor: string;
  /** Integrated / iGPU (Intel UHD/Iris/HD, AMD "Radeon Graphics" / Vega / 780M-style APUs) */
  readonly integrated: boolean;
  /** CPU software rasterizer (SwiftShader, llvmpipe, Microsoft Basic Render Driver) */
  readonly software: boolean;
  /** Raw renderer string as reported by the browser */
  readonly raw: string;
}

export const UNKNOWN_GPU_NAME = 'Unknown GPU';

/** Minimal slice of a WebGL context needed to read the renderer strings. */
export interface GpuStringSource {
  getExtension(name: string): unknown;
  getParameter(pname: number): unknown;
}

const GL_VENDOR = 0x1f00;
const GL_RENDERER = 0x1f01;
const UNMASKED_VENDOR_WEBGL = 0x9245;
const UNMASKED_RENDERER_WEBGL = 0x9246;

/** Fully guarded read of the WebGL renderer/vendor strings (extension may be missing or getParameter may throw). */
export function readGpuStrings(gl: GpuStringSource | null | undefined): { renderer: string; vendor: string } {
  let renderer = '';
  let vendor = '';
  if (!gl) return { renderer, vendor };
  const asText = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');
  try {
    const ext = gl.getExtension('WEBGL_debug_renderer_info') as
      | { UNMASKED_RENDERER_WEBGL?: number; UNMASKED_VENDOR_WEBGL?: number }
      | null
      | undefined;
    if (ext) {
      renderer = asText(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL ?? UNMASKED_RENDERER_WEBGL));
      vendor = asText(gl.getParameter(ext.UNMASKED_VENDOR_WEBGL ?? UNMASKED_VENDOR_WEBGL));
    }
  } catch {
    // Extension blocked / deprecated — fall through to the plain RENDERER string
  }
  // Firefox (and privacy-hardened browsers) expose the sanitized device name on RENDERER directly
  if (!renderer) {
    try {
      renderer = asText(gl.getParameter(GL_RENDERER));
    } catch {
      renderer = '';
    }
  }
  if (!vendor) {
    try {
      vendor = asText(gl.getParameter(GL_VENDOR));
    } catch {
      vendor = '';
    }
  }
  return { renderer, vendor };
}

const SOFTWARE_GPU_RE = /swiftshader|llvmpipe|softpipe|lavapipe|microsoft basic render|software rasterizer|software adapter|mesa offscreen/i;

/** True when the renderer string is a CPU software rasterizer. */
export function isSoftwareGpu(raw: string): boolean {
  return SOFTWARE_GPU_RE.test(raw);
}

/**
 * Strips ANGLE wrapper noise from a renderer string:
 * "ANGLE (NVIDIA, NVIDIA GeForce RTX 2060 (0x00001F08) Direct3D11 vs_5_0 ps_5_0, D3D11)" -> "NVIDIA GeForce RTX 2060"
 */
export function cleanGpuRendererName(raw: string): string {
  let s = (raw || '').trim();
  if (!s) return UNKNOWN_GPU_NAME;
  if (/swiftshader/i.test(s)) return 'SwiftShader (software renderer)';
  if (/llvmpipe/i.test(s)) return 'llvmpipe (software renderer)';
  if (/lavapipe/i.test(s)) return 'lavapipe (software renderer)';

  const angle = /^ANGLE\s*\((.*)\)\s*$/i.exec(s);
  if (angle) {
    const parts = angle[1].split(/,\s+/);
    // ANGLE (<vendor>, <device>, <backend>) — keep the device part
    if (parts.length >= 3) s = parts.slice(1, -1).join(', ');
    else if (parts.length === 2) s = parts[1];
    else s = parts[0];
  }

  s = s
    .replace(/\bANGLE Metal Renderer:\s*/i, '')
    .replace(/\(0x[0-9a-f]+\)/gi, '')
    .replace(/\bDirect3D\s?\d+\w*/gi, '')
    .replace(/\bD3D\d+\w*/gi, '')
    .replace(/\b[vp]s_\d_\d\b/gi, '')
    .replace(/\bOpenGL(?:\s+ES)?(?:\s+\d+(?:\.\d+)*)?(?:\s+core)?\b/gi, '')
    .replace(/\bVulkan\s+\d+(?:\.\d+)*/gi, '')
    .replace(/\((?:R|TM)\)|®|™/gi, '')
    .replace(/^Mesa\s+/i, '')
    .replace(/\(\s*\)/g, '')
    .replace(/\s{2,}/g, ' ')
    .replace(/[\s,]+$/, '')
    .trim();
  return s || UNKNOWN_GPU_NAME;
}

/** "Google Inc. (NVIDIA)" -> "NVIDIA"; plain vendor strings pass through trimmed. */
export function cleanGpuVendorName(rawVendor: string, rawRenderer = ''): string {
  const v = (rawVendor || '').trim();
  const wrapped = /\(([^()]+)\)\s*$/.exec(v);
  if (wrapped) return wrapped[1].trim();
  const angle = /^ANGLE\s*\(([^,]+),/i.exec(rawRenderer.trim());
  if ((!v || /^(google inc\.?|webkit|mozilla)$/i.test(v)) && angle) return angle[1].trim();
  return v;
}

/**
 * Integrated-GPU heuristic. Apple M-series, mobile GPUs (Mali/Adreno/PowerVR) and every discrete
 * NVIDIA / AMD RX / Intel Arc A-B series card count as "fine" so parents are never nagged needlessly.
 */
export function isIntegratedGpu(raw: string): boolean {
  const s = (raw || '').replace(/\((?:R|TM)\)|®|™/gi, ' ').replace(/\s+/g, ' ');
  if (!s.trim() || isSoftwareGpu(s) || /\bapple\b/i.test(s)) return false;
  if (/\bintel\b/i.test(s)) {
    // Discrete Intel Arc carries a model number (A380, A770, B580); Meteor Lake "Arc Graphics" is an iGPU
    return !/\bArc\b[^,]*\b[AB]\d{3}\b/i.test(s);
  }
  if (/\b(amd|radeon|ati)\b/i.test(s)) {
    if (/\bRX\b|\bPro\b|\bFirePro\b|\bInstinct\b|\bR[579]\s?\d{3}\b|\bHD\s?\d{4}\b|\bVII\b/i.test(s)) return false;
    if (/\bRadeon\s+Graphics\b/i.test(s)) return true; // "AMD Radeon(TM) Graphics" — APU without a model number
    if (/\bVega\s*\d{1,2}\b/i.test(s)) return true; // Vega 3/6/7/8/10/11 iGPU (discrete Vega 56/64 carry "RX")
    if (/\bRadeon\s+\d{3}M\b/i.test(s)) return true; // Radeon 680M / 780M / 890M APUs
    return false;
  }
  return false;
}

export function classifyGpu(rawRenderer: string, rawVendor = ''): GpuInfo {
  const raw = (rawRenderer || '').trim();
  const software = isSoftwareGpu(raw);
  return {
    renderer: cleanGpuRendererName(raw),
    vendor: cleanGpuVendorName(rawVendor, raw),
    integrated: !software && isIntegratedGpu(raw),
    software,
    raw,
  };
}

// ---------------------------------------------------------------------------
// Smart render-pause controller (owns requestAnimationFrame for the engine)
// ---------------------------------------------------------------------------

export interface FrameScheduler {
  request(cb: (now: number) => void): number;
  cancel(id: number): void;
  now(): number;
}

const browserFrameScheduler: FrameScheduler = {
  request: (cb) => requestAnimationFrame(cb),
  cancel: (id) => cancelAnimationFrame(id),
  now: () => performance.now(),
};

/** Longest a paused loop keeps running to let a camera glide / roof slide land before freezing the backdrop. */
export const RENDER_PAUSE_MAX_SETTLE_MS = 2500;
const MAX_FRAME_DT = 0.05;

/**
 * Live render loop with a "smart pause" for glass overlays.
 *
 * - Running: one rAF per frame, frame(dt) updates + renders.
 * - setPaused(true): the loop keeps ticking only while `isSettling()` reports an in-flight camera glide
 *   (bounded by `maxSettleMs`), then renders ONE final clean backdrop frame and stops scheduling rAF.
 * - requestFrame(): while paused, renders a single fresh still frame (resize, progress/mosaic change)
 *   — or resumes settling if a new glide began.
 * - setPaused(false): resumes immediately; the clock is re-based so dt never jumps after a long pause.
 */
export class RenderLoopController {
  private readonly frame: (dt: number, now: number) => void;
  private readonly scheduler: FrameScheduler;
  private readonly isSettling: () => boolean;
  private readonly maxSettleMs: number;
  private rafId: number | null = null;
  private active = false;
  private paused = false;
  private settleDeadline = 0;
  private lastTime = 0;
  private generation = 0;
  private frames = 0;

  constructor(
    frame: (dt: number, now: number) => void,
    opts: { scheduler?: FrameScheduler; isSettling?: () => boolean; maxSettleMs?: number } = {},
  ) {
    this.frame = frame;
    this.scheduler = opts.scheduler ?? browserFrameScheduler;
    this.isSettling = opts.isSettling ?? (() => false);
    this.maxSettleMs = opts.maxSettleMs ?? RENDER_PAUSE_MAX_SETTLE_MS;
  }

  /** (Re)starts the loop. Honours the current pause state: paused => one backdrop frame (+ settle) then stop. */
  public start(): void {
    this.stop();
    this.active = true;
    this.lastTime = this.scheduler.now();
    this.settleDeadline = this.lastTime + this.maxSettleMs;
    this.schedule();
  }

  /** Hard stop (tier teardown / dispose). */
  public stop(): void {
    if (this.rafId !== null) this.scheduler.cancel(this.rafId);
    this.rafId = null;
    this.active = false;
    this.generation++;
  }

  public setPaused(paused: boolean): void {
    if (paused) {
      this.paused = true;
      this.settleDeadline = this.scheduler.now() + this.maxSettleMs;
    } else {
      this.paused = false;
    }
    // Pause: draw at least one more (fresh) backdrop frame. Resume: restart the live loop immediately.
    this.wake();
  }

  /** While paused, render one fresh still frame (no-op while the live loop is already running). */
  public requestFrame(): void {
    if (!this.paused) return;
    this.settleDeadline = this.scheduler.now() + this.maxSettleMs;
    this.wake();
  }

  public isPaused(): boolean {
    return this.paused;
  }

  /** True while a requestAnimationFrame callback is scheduled. */
  public isScheduled(): boolean {
    return this.rafId !== null;
  }

  public getFrameCount(): number {
    return this.frames;
  }

  private wake(): void {
    if (!this.active || this.rafId !== null) return;
    // Re-base the clock so the first frame after a pause never sees a giant dt
    this.lastTime = this.scheduler.now();
    this.schedule();
  }

  private schedule(): void {
    if (this.rafId === null) this.rafId = this.scheduler.request(this.tick);
  }

  private tick = (now: number): void => {
    this.rafId = null;
    if (!this.active) return;
    const gen = this.generation;
    const dt = Math.min(MAX_FRAME_DT, Math.max(0, (now - this.lastTime) / 1000));
    this.lastTime = now;
    try {
      this.frames++;
      this.frame(dt, now);
    } finally {
      // frame() may have restarted/stopped the loop (tier reboot) — that call owns scheduling now
      if (gen === this.generation && this.active) {
        const keepGoing =
          !this.paused || (this.isSettling() && this.scheduler.now() < this.settleDeadline);
        if (keepGoing) this.schedule();
      }
    }
  };
}

// ---------------------------------------------------------------------------
// Auto-smooth FPS guard (pure; fed with frame timestamps)
// ---------------------------------------------------------------------------

export type AutoSmoothStep = 0 | 1 | 2;

export const AUTO_SMOOTH_FPS_THRESHOLD = 28;
export const AUTO_SMOOTH_SUSTAIN_MS = 3000;
export const AUTO_SMOOTH_SHADOW_MAP = 1024;
export const AUTO_SMOOTH_MAX_DPR = 1.25;

/**
 * Watches frame timestamps on the Hub and escalates when FPS stays below the threshold:
 *   step 1 ("smooth"): shadow map 2048 -> 1024 + pixel ratio clamp 1.25
 *   step 2: fall back to the Tablet Cozy tier
 * FPS is measured over a sliding 1 s window; the window must stay below threshold for `sustainMs`
 * continuously. Ineligible frames (paused / overlay / hidden tab) and long gaps reset the measurement,
 * so paused time can never count as low FPS.
 */
export class AutoSmoothFpsGuard {
  private readonly threshold: number;
  private readonly sustainMs: number;
  private readonly windowMs: number;
  private readonly maxGapMs: number;
  private samples: number[] = [];
  private measureStart: number | null = null;
  private lowSince: number | null = null;
  private step: AutoSmoothStep = 0;
  private lastFps = 0;

  constructor(opts: { thresholdFps?: number; sustainMs?: number; windowMs?: number; maxGapMs?: number } = {}) {
    this.threshold = opts.thresholdFps ?? AUTO_SMOOTH_FPS_THRESHOLD;
    this.sustainMs = opts.sustainMs ?? AUTO_SMOOTH_SUSTAIN_MS;
    this.windowMs = opts.windowMs ?? 1000;
    this.maxGapMs = opts.maxGapMs ?? 1000;
  }

  /**
   * Feed one frame. Returns the step that was newly triggered by this frame (1 or 2), else 0.
   * `eligible` = Hub visible and live (not paused, no overlay, tab visible, Auto + Ultra tier).
   */
  public sample(now: number, eligible: boolean): AutoSmoothStep {
    if (!eligible || this.step >= 2) {
      this.resetMeasurement();
      return 0;
    }
    const prev = this.samples.length > 0 ? this.samples[this.samples.length - 1] : null;
    if (prev !== null && (now - prev > this.maxGapMs || now < prev)) {
      // Long gap (tab hidden / resumed / debugger) — never counts as a slow frame
      this.resetMeasurement();
    }
    if (this.measureStart === null) this.measureStart = now;
    this.samples.push(now);
    while (this.samples.length > 0 && now - this.samples[0] > this.windowMs) this.samples.shift();

    // Need one full measurement window first (a single hitch right after resume is not evidence)
    if (now - this.measureStart < this.windowMs || this.samples.length < 2) return 0;

    const span = now - this.samples[0];
    this.lastFps = span > 0 ? ((this.samples.length - 1) * 1000) / span : 0;
    if (this.lastFps >= this.threshold) {
      this.lowSince = null;
      return 0;
    }
    // The low stretch began where the (already slow) measurement window began
    if (this.lowSince === null) this.lowSince = this.samples[0];
    if (now - this.lowSince >= this.sustainMs) {
      this.step = (this.step + 1) as AutoSmoothStep;
      // The next step needs its own fresh sustained window after this mitigation lands
      this.resetMeasurement();
      return this.step;
    }
    return 0;
  }

  public getStep(): AutoSmoothStep {
    return this.step;
  }

  public getMeasuredFps(): number {
    return this.lastFps;
  }

  /** Full reset (tier reboot / quality setting change). */
  public reset(): void {
    this.step = 0;
    this.lastFps = 0;
    this.resetMeasurement();
  }

  private resetMeasurement(): void {
    this.samples = [];
    this.lowSince = null;
    this.measureStart = null;
  }
}

export class VoxelEngine {
  private container: HTMLElement;
  private callbacks: VoxelEngineCallbacks;

  private qualitySetting: QualityTierSetting = 'auto';
  private activeTier: ResolvedQualityTier = 'ultra-4k';
  private skyMode: SkyMode = 'aurora';
  private renderDistance: RenderDistanceSetting = 8;
  private totalChunks = 0;
  private visibleChunks = 0;
  private wasGliding = false;
  private lastWalkMs?: number;
  private stuckShown = false;
  private completedArenas = new Set<number>();
  private unlockedPets = new Set<string>(['pip']);
  private unlockedDecor = new Set<string>();
  private readyCheckDone = false;
  private mosaicPixels = '';
  private placedBlocks: PlacedBlock[] = [];
  private readonly harvest = new HarvestField();
  private meadow?: MeadowBatch;
  private bedVisit = new PetBedVisit();
  // v3.0 Pillar 3 — Sky-Crates, Pip zoomies, Sky Mood and living landmarks (all 0 new draw batches)
  private crates = new SkyCrateField();
  private zoomies = new PetZoomies();
  private skyMood: SkyMood = 'auto';
  private clockSeconds = wallClockSeconds();
  private gearAngle = 0;
  private forgeGlow = 0;
  // v6 Weekly Ring — Monument, Trophy Walk, Biome Treasures, Shore Gates, Shop decor + companions
  // (all immediate-mode in the shared Meadow pens: 0 new draw batches)
  private ringSites?: RingSites;
  private ringSitesFor?: FrostcrystalIslandSpec;
  private monumentFlash = 0;
  private trophyFlash: number[] = [];
  /** Per Trophy Walk seat: how many taps so far (steps newest → oldest through a stacked seat). */
  private trophyBrowse: number[] = [];
  private companionCheer = new Map<string, number>();
  // v5.0 Phase 1 — Bridge Gates + biome playground toys (every visual rides the shared Meadow pens / particle pool)
  private gateBumpAt = -Infinity;
  private skateAcc = 0;
  private zonePulse = new Map<string, number>();
  private bellRungAt = -Infinity;
  private swarms: { home: THREE.Vector3; pos: THREE.Vector3; scatter: number }[] = [];
  private ringHoops: { zone: PlayZone; yaw: number }[] = [];
  private buddySpots: THREE.Vector3[] = [];
  private fireflyHome: { center: THREE.Vector3; radius: number } | null = null;
  private forgeLight: THREE.PointLight | null = null;
  private shaftOpacity = 0;
  private nextCrackle = 0;
  private bedInvitation = 0;
  private hover: BuildPickHit | null = null;
  private aim = new THREE.Vector2();
  private buildMode = false;
  private selectedSlot = 0;
  private placing = 0;
  private buildTool: 'place' | 'mine' = 'place';
  private focusModeHidden = false;
  private pointerButton = 0;
  private gear: CameraGear = 'explore-3p';
  private hubGear: 'explore-3p' | 'gods-eye' = 'explore-3p';
  private preBuildGear: CameraGear = 'explore-3p';
  private walker?: Walker;
  private characters?: CharacterBatch;
  private rewards: WorldRewards = {};
  private keys = new Set<string>();
  private yaw = -0.60;
  private pitch = -0.20;
  private zoom = EXPLORE_3P_DEFAULT_DISTANCE;
  private drag?: { x: number; y: number };
  private prompt?: HTMLButtonElement;
  private touchWalk?: HTMLDivElement;
  private interact?: () => void;
  private flightStart = 0;
  private flightDuration = 0;
  private flightOrigin = new THREE.Vector3();
  private flightLook = new THREE.Vector3();
  private onLanded?: () => void;
  private afterRender?: () => void;
  private ignition?: { start: number; finish: () => void };
  private petLift = 0;
  private petDestination = '';
  private petRoute: THREE.Vector3[] = [];
  private nextHeart = 0;
  private nextMeteor = 0;

  private get exploring(): boolean {
    return this.gear === 'explore-3p' || this.gear === 'explore-1p';
  }

  private setGear(gear: CameraGear): void {
    if (this.gear === gear) return;
    this.clearGatePrompt();
    this.gear = gear;
    if (gear === 'explore-3p' || gear === 'explore-1p') this.hubGear = 'explore-3p';
    else if (gear === 'gods-eye' && !this.ignition) this.hubGear = 'gods-eye';
    this.aim.set(0,0);
    this.hover = null;
    this.buildTerrace?.setHoveredHit(null);
    this.container.closest('.universe-stage')?.classList.toggle('walking',this.exploring);
    this.clearInput();
    this.walker?.stop();
    if (gear === 'explore-3p') {
      this.pitch = THREE.MathUtils.clamp(this.pitch, -0.22, 1.0);
    } else if (gear === 'explore-1p') {
      this.pitch = THREE.MathUtils.clamp(this.pitch, -0.85, 1.32);
    }
    if (this.controls) this.controls.enabled = !this.exploring && !gear.startsWith('swoop') && gear !== 'bridge-cinematic';
    // v5.2: the mouse belongs to the canvas in 1st person only. 3rd person, Sky-Map, Build
    // overview, swoops and cinematics always hand the cursor straight back.
    if (gear !== 'explore-1p') this.releasePointerLock();
    this.refreshLookUi();
    this.updateChunkCulling();
    this.applyExploreFog();
    this.refreshPinVisibility();
    this.prompt?.classList.remove('resource-prompt');
    this.callbacks.onGear?.(gear);
  }

  // Three.js WebGL state
  private renderer: THREE.WebGLRenderer | null = null;
  private scene: THREE.Scene | null = null;
  private camera: THREE.PerspectiveCamera | null = null;
  private controls: OrbitControls | null = null;
  private island: FrostcrystalIslandSpec | null = null;
  private buildTerrace: BuildTerrace3D | null = null;
  private pets: VoxelPetInstance[] = [];
  private petContext: PetWorldContext | null = null;

  private hemiLight: THREE.HemisphereLight | null = null;
  private dirLight: THREE.DirectionalLight | null = null;
  private rimLight: THREE.DirectionalLight | null = null;
  private beaconLight: THREE.PointLight | null = null;

  // Atmosphere
  private skyDome: THREE.Mesh | null = null;
  private skyUniforms: Record<string, THREE.IUniform> | null = null;
  private starPoints: THREE.Points | null = null;
  private auroraMesh: THREE.Mesh | null = null;
  private sunbeamMesh: THREE.Mesh | null = null;
  private underMistLayers: THREE.Group[] = [];
  private mistMaterials: THREE.MeshBasicMaterial[] = [];
  private snowPoints: THREE.Points | null = null;
  private waterfallPoints: THREE.Points | null = null;
  private waterfallMeta: { fall: number; speed: number }[] = [];
  private splashRings: THREE.InstancedMesh | null = null;

  // Pooled voxel FX
  private particleMesh: THREE.InstancedMesh | null = null;
  private particles: VoxelParticle[] = [];
  private particleCapacity = 0;
  private emitters: ParticleEmitter[] = [];
  private hearts: EmoteSprite[] = [];
  private stars: EmoteSprite[] = [];
  private toyTimers = new Map<string, number>();

  private engineDisposables: { dispose: () => void }[] = [];

  /** v2.5 Wave B: the "Mystery Vault unlocked!" reveal card is on screen (Station Pins step aside). */
  private vaultRevealOpen = false;

  // v5.2 — Minecraft-style pointer lock in 1st person (reticle + "click world to look" hint are plain DOM)
  private pointerLocked = false;
  /** Last pointer that touched the canvas: touch never asks for pointer lock. */
  private lastPointerType = 'mouse';
  /** The click that (re)acquired pointer lock is swallowed: it must not also swing the pickaxe. */
  private swallowClick = false;
  private reticle: HTMLDivElement | null = null;
  private lookHint: HTMLDivElement | null = null;
  /** When the last walk-mode wheel notch arrived: only a fresh scroll-in at closest zoom steps into 1st person. */
  private lastExploreWheel = -Infinity;
  /** Consecutive refused lock requests (sandboxed iframe, headless): after three, clicks fall back to drag-look. */
  private lockRefusals = 0;
  private lockRefusedAt = -Infinity;

  // v5.2 — walk-in biome interiors: which room Violet is in and how far the 3P camera is pulled inside
  private interiorZone: InteriorZone | null = null;
  private interiorCamZone: InteriorZone | null = null;
  private interiorBlend = 0;
  private interiorPropCooldown = 0;
  private readonly interiorCam = new THREE.Vector3();
  private readonly interiorHead = new THREE.Vector3();
  /** Top HUD crown banner (shown at 5/5), measured sparingly so Station Pins never slide under it. */
  private crownBannerRect: Rect2D | null = null;
  private crownBannerCheckedAt = -Infinity;

  // Pass 5A — Bridge to Completion, Crown Vault, dormant/awakened stations, Station Pins
  private progression: ProgressionState = computeProgressionState([], 1);
  private progressionBooted = false;
  /** Displayed span scale (0 = ghost, 1 = solid; overshoots briefly while it snaps in). */
  private spanShown: number[] = new Array<number>(BRIDGE_SPAN_COUNT).fill(0);
  /** Seconds into each span's snap-in animation (-1 = idle). */
  private spanAnim: number[] = new Array<number>(BRIDGE_SPAN_COUNT).fill(-1);
  /** Spans earned behind an overlay stay ghosts until the Hub is live again (or their Star Shard lands). */
  private heldSpans = new Set<number>();
  /** Displayed frost per station (1 = dormant veil, 0 = awakened). */
  private veilShown: number[] = new Array<number>(BRIDGE_SPAN_COUNT).fill(1);
  private beaconShown: number[] = new Array<number>(BRIDGE_SPAN_COUNT).fill(0);
  private vaultOpen = 0;
  private vaultWasOpen = false;
  private bridgeGlow = 0;
  private crownSpinBoost = 0;
  private celebration: StarCelebration | null = null;
  private celebrationQueue: number[] = [];
  private celebrationSkipped = false;
  private pinLayer: StationPinLayer | null = null;
  /** Pass 5B: measured rect of the 1-line Pip nudge above the dock (pins keep clear of it). */
  private pipNudgeRect: Rect2D | null = null;
  private pipNudgeCheckedAt = -Infinity;
  /** Pass 5B: active Ghost Blueprint target slots (empty = Free Build). */
  private blueprintSlots: PlacedBlock[] = [];
  private fallbackSpanFlash: number[] = new Array<number>(BRIDGE_SPAN_COUNT).fill(0);

  // 2D Safe Fallback Canvas state
  private fallbackCanvas: HTMLCanvasElement | null = null;
  private fallbackCtx: CanvasRenderingContext2D | null = null;
  private fallbackHotspots: { arenaIndex: number; x: number; y: number; r: number; label: string; icon: string; color: string }[] = [];
  private fallbackFireworks: Canvas2DFirework[] = [];

  /** Owns requestAnimationFrame: live loop on the Hub, one clean backdrop frame behind glass overlays. */
  private loop = new RenderLoopController((dt, now) => this.renderFrame(dt, now), {
    isSettling: () => this.isCameraSettling(),
  });
  /** Auto-quality FPS guard: step 1 = smooth (1024 shadows + DPR 1.25), step 2 = Tablet Cozy fallback. */
  private fpsGuard = new AutoSmoothFpsGuard();
  private gpuInfo: GpuInfo | null = null;
  private elapsed = 0;
  private pointerDownPos = { x: 0, y: 0 };
  private skyPress?: { id: number };
  private raycaster = new THREE.Raycaster();
  private resizeObserver: ResizeObserver | null = null;
  private disposed = false;

  // Smooth camera transition target + normalized wheel zoom
  private camLerpPos: THREE.Vector3 | null = null;
  private camLerpTarget: THREE.Vector3 | null = null;
  private zoomGoal: number | null = null;
  private viewIsHero = true;
  /** True while the orbit target is still engine-owned (hero / zoom blend), false after a landmark glide. */
  private targetIsHero = true;
  private zoomTargetGoal: THREE.Vector3 | null = null;

  private tmpVec = new THREE.Vector3();
  private tmpObj = new THREE.Object3D();
  private tmpColor = new THREE.Color();

  constructor(
    container: HTMLElement,
    callbacks: VoxelEngineCallbacks,
    initial: WorldRewards & {
      qualityTier: QualityTierSetting;
      renderDistance?: RenderDistanceSetting;
      skyMode: SkyMode;
      skyMood?: SkyMood;
      completedArenas: number[];
      unlockedPets: string[];
      unlockedDecor: string[];
      readyCheckDone: boolean;
      mosaicPixels: string;
      placedBlocks?: PlacedBlock[];
    },
  ) {
    this.container = container;
    this.callbacks = callbacks;
    this.rewards = initial;
    this.qualitySetting = initial.qualityTier;
    this.renderDistance = initial.renderDistance ?? 8;
    this.skyMood = initial.skyMood ?? 'auto';
    this.skyMode = skyModeForMood(this.skyMood, initial.skyMode);
    this.completedArenas = new Set(initial.completedArenas);
    this.unlockedPets = new Set(initial.unlockedPets);
    this.unlockedDecor = new Set(initial.unlockedDecor);
    this.readyCheckDone = initial.readyCheckDone;
    this.mosaicPixels = initial.mosaicPixels;
    this.placedBlocks = (initial.placedBlocks ?? []).map((b) => ({ ...b }));
    this.progression = computeProgressionState(initial.completedArenas, firstUnfinishedArena(initial.completedArenas));

    this.bootTier(resolveQualityTier(this.qualitySetting));

    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => this.handleResize());
      this.resizeObserver.observe(this.container);
    }
    window.addEventListener('resize', this.handleResize);
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.clearInput);
    window.addEventListener('pointerdown', this.onAnyPointerDown, true);
  }

  public getTelemetry(): VoxelEngineTelemetry {
    const t = this.island?.telemetry;
    // Count the entire provisioned scene, even hidden pets, decor and the Build-only grid.
    let batchCount = 0;
    this.scene?.traverse(o => {
      const obj = o as THREE.Mesh;
      if (!(obj.isMesh || (o as THREE.Points).isPoints || (o as THREE.Line).isLine)) return;
      for (const mat of Array.isArray(obj.material) ? obj.material : [obj.material]) {
        if (mat.visible) batchCount += mat.transparent && mat.side === THREE.DoubleSide && !mat.forceSinglePass ? 2 : 1;
      }
    });
    const pos = this.gear === 'build' ? this.characters?.root.position : this.walker?.position;
    return {
      gear: this.gear,
      violet: pos
        ? {
            x: pos.x,
            y: pos.y + (this.gear === 'build' ? 0 : this.walker?.lift ?? 0),
            z: pos.z,
            crowned: !!this.rewards.crownEquipped,
            gliding: this.exploring && Boolean(this.walker?.gliding),
          }
        : null,
      petHome: !!this.rewards.petHome,
      tier: this.activeTier,
      skyMode: this.skyMode,
      renderDistance: this.renderDistance,
      totalChunks: this.totalChunks,
      visibleChunks: this.visibleChunks,
      cameraFov: Math.round((this.camera?.fov ?? 44) * 10) / 10,
      instanceCount: t?.instanceCount ?? 0,
      heroCount: t?.heroCount ?? 0,
      microCount: t?.microCount ?? 0,
      // Honest draw-batch ceiling: island buckets + props, every pet part, build terrace, and all atmosphere/FX meshes
      batchCount,
      pointLightCount: t?.pointLightCount ?? 0,
      patrolVerified: this.island?.patrolGraph.verified ?? false,
      pointerLocked: this.pointerLocked,
      interior: this.interiorZone?.id ?? null,
      renderPaused: this.loop.isPaused(),
      autoSmoothStep: this.fpsGuard.getStep(),
    };
  }

  /**
   * Smart render-pause behind glass overlays (Arena Focus Studios, Quests, Sanctuary, Chapters, Settings).
   * Paused: the loop finishes any in-flight camera glide (e.g. focusLandmark, bounded by
   * RENDER_PAUSE_MAX_SETTLE_MS), renders one clean backdrop frame and stops scheduling rAF.
   * Unpaused: the live loop resumes immediately with a re-based clock (no animation jump).
   */
  public setOverlayPaused(paused: boolean): void {
    // Behind frosted glass a camera glide is barely visible but costs every frame of the card's
    // entrance animation on a laptop iGPU: land it instantly, render ONE clean frame, then freeze.
    if (paused) {
      this.clearInput();
      // v5.2: any Arena, Sanctuary, Chapters, Settings or modal overlay gets the cursor back at once
      this.releasePointerLock();
      if (this.prompt) this.prompt.hidden = true;
      this.finishCelebrationsNow(true); // an overlay opening over a lock-in cinematic lands it instantly
      this.landCameraNow();
    }
    // Re-pausing while already paused (overlay -> overlay hand-off) still refreshes the backdrop once
    this.loop.setPaused(paused);
    this.refreshPinVisibility();
    this.refreshLookUi();
    // Star celebrations never play behind glass: they wait here until the Hub is live again
    if (!paused) this.startNextCelebration();
  }

  /** Lands any in-flight camera glide / wheel zoom at its destination immediately. */
  private landCameraNow(): void {
    if (!this.camera || !this.controls) return;
    const landed = this.camLerpPos && this.camLerpTarget ? this.onLanded : undefined;
    if (this.camLerpPos && this.camLerpTarget) {
      this.camera.position.copy(this.camLerpPos);
      this.controls.target.copy(this.camLerpTarget);
      this.camLerpPos = null;
      this.camLerpTarget = null;
      this.onLanded = undefined;
    }
    if (this.zoomTargetGoal) {
      this.controls.target.copy(this.zoomTargetGoal);
      this.zoomTargetGoal = null;
    }
    if (this.zoomGoal !== null) {
      const offset = this.tmpVec.copy(this.camera.position).sub(this.controls.target);
      this.camera.position.copy(this.controls.target).addScaledVector(offset.normalize(), this.zoomGoal);
      this.zoomGoal = null;
    }
    if (this.controls.enabled) this.controls.update();
    else this.camera.lookAt(this.controls.target);
    landed?.();
  }

  /** Read-only: true while the engine is render-paused behind an overlay. */
  public isRenderPaused(): boolean {
    return this.loop.isPaused();
  }

  /** Read-only: true while a requestAnimationFrame callback is scheduled (false once the paused backdrop is frozen). */
  public isRenderLoopScheduled(): boolean {
    return this.loop.isScheduled();
  }

  /** Read-only GPU diagnostics (WEBGL_debug_renderer_info, fully guarded). */
  public getGpuInfo(): GpuInfo {
    if (!this.gpuInfo && this.renderer) {
      this.gpuInfo = this.probeGpuInfo(this.renderer.getContext());
    }
    if (!this.gpuInfo) {
      // 2D Safe tier: briefly probe a throwaway context, then release it
      try {
        const canvas = document.createElement('canvas');
        const gl = (canvas.getContext('webgl2') ?? canvas.getContext('webgl')) as WebGLRenderingContext | null;
        if (gl) {
          this.gpuInfo = this.probeGpuInfo(gl);
          (gl.getExtension('WEBGL_lose_context') as { loseContext?: () => void } | null)?.loseContext?.();
        }
      } catch {
        // No WebGL at all
      }
    }
    return this.gpuInfo ?? classifyGpu('', '');
  }

  private probeGpuInfo(gl: GpuStringSource | null): GpuInfo | null {
    const { renderer, vendor } = readGpuStrings(gl);
    return renderer ? classifyGpu(renderer, vendor) : null;
  }

  /** True while a camera glide / wheel zoom is still landing (paused loop keeps ticking until done). */
  private isCameraSettling(): boolean {
    if (this.activeTier === '2d-safe') return false;
    return this.camLerpPos !== null || this.zoomGoal !== null || this.zoomTargetGoal !== null;
  }

  private explorationQa(): VoxelEngineQaSceneSnapshot['exploration'] {
    return {
      pointerLocked: this.pointerLocked,
      reticle: !!this.reticle && !this.reticle.hidden,
      lookHint: !!this.lookHint && !this.lookHint.hidden,
      interior: this.interiorZone?.id ?? null,
      interiorBlend: Math.round(this.interiorBlend * 1000) / 1000,
      interiors: this.island?.interiors.map((z) => z.id) ?? [],
      choppables: this.harvest.props.length,
      chopped: this.harvest.props.reduce((n, p) => n + (p.cooldown > 0 ? 1 : 0), 0),
    };
  }

  private renderQaState(): VoxelEngineQaSceneSnapshot['render'] {
    return {
      paused: this.loop.isPaused(),
      rafScheduled: this.loop.isScheduled(),
      frames: this.loop.getFrameCount(),
      autoSmoothStep: this.fpsGuard.getStep(),
    };
  }

  /** Strictly read-only viewport projections & live scene metrics for QA observation. */
  public getQaSceneSnapshot(): VoxelEngineQaSceneSnapshot {
    const emptyCam = { x: 0, y: 0, z: 0, tx: 0, ty: 0, tz: 0, fov: 44 };
    const chunkInfo = { total: this.totalChunks, visible: this.visibleChunks, renderDistance: this.renderDistance };

    if (this.activeTier === '2d-safe' && this.fallbackCanvas) {
      const rect = this.fallbackCanvas.getBoundingClientRect();
      const sx = rect.width / Math.max(1, this.fallbackCanvas.width);
      const sy = rect.height / Math.max(1, this.fallbackCanvas.height);
      const landmarks = this.fallbackHotspots.map((spot) => ({
        id: `arena-${spot.arenaIndex}`,
        arenaIndex: spot.arenaIndex,
        x: Math.round((rect.left + spot.x * sx) * 10) / 10,
        y: Math.round((rect.top + spot.y * sy) * 10) / 10,
        onScreen: true,
      }));
      return {
        landmarks,
        pets: [],
        toys: [],
        exploration: this.explorationQa(),
        terracePadCells: [],
        terraceBlocks: [],
        emotes: { hearts: 0, stars: 0, particles: this.fallbackFireworks.length },
        dripPixels: { ghostDrips: 0, spanSparkles: 0, vaultShower: 0 },
        buildHolograms: 0,
        crownVisible: this.progression.vaultUnlocked,
        progression: this.getProgressionSnapshot(),
        mosaicPixels: this.mosaicPixels,
        render: this.renderQaState(),
        camera: emptyCam,
        chunks: chunkInfo,
      };
    }

    if (!this.renderer || !this.camera || !this.island) {
      return {
        landmarks: [],
        pets: [],
        toys: [],
        exploration: this.explorationQa(),
        terracePadCells: [],
        terraceBlocks: [],
        emotes: { hearts: this.hearts.length, stars: this.stars.length, particles: this.particles.length },
        dripPixels: this.countDripPixels(),
        buildHolograms: 0,
        crownVisible: false,
        progression: this.getProgressionSnapshot(),
        mosaicPixels: this.mosaicPixels,
        render: this.renderQaState(),
        camera: emptyCam,
        chunks: chunkInfo,
      };
    }

    const rect = this.renderer.domElement.getBoundingClientRect();
    const cam = this.camera;
    const projectWorld = (worldPos: THREE.Vector3): QaProjectedPoint => {
      const v = this.tmpVec.copy(worldPos).project(cam);
      const x = rect.left + (v.x * 0.5 + 0.5) * rect.width;
      const y = rect.top + (-v.y * 0.5 + 0.5) * rect.height;
      const onScreen = v.z >= -1 && v.z <= 1 && x >= rect.left + 2 && x <= rect.right - 2 && y >= rect.top + 2 && y <= rect.bottom - 2;
      return { x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10, onScreen };
    };
    const worldCenter = new THREE.Vector3();

    const landmarks = this.island.landmarks.map((lm) => {
      lm.hitCollider.updateWorldMatrix(true, false);
      lm.hitCollider.getWorldPosition(worldCenter);
      return { id: lm.id, arenaIndex: lm.arenaIndex, ...projectWorld(worldCenter) };
    });

    const pets = this.pets.map((p) => {
      p.hitCollider.updateWorldMatrix(true, false);
      p.hitCollider.getWorldPosition(worldCenter);
      return {
        id: p.id,
        name: p.name,
        visible: p.root.visible,
        chirping: p.chirpTimer > 0,
        worldX: Math.round(p.root.position.x * 100) / 100,
        worldY: Math.round(p.root.position.y * 100) / 100,
        worldZ: Math.round(p.root.position.z * 100) / 100,
        ...projectWorld(worldCenter),
      };
    });

    const toys = this.island.toys.map((t) => {
      t.hitCollider.updateWorldMatrix(true, false);
      t.hitCollider.getWorldPosition(worldCenter);
      const unlocked = !t.decorId || this.unlockedDecor.has(t.decorId);
      const active = (this.toyTimers.get(t.id) ?? 0) > 0;
      return { id: t.id, kind: t.kind, unlocked, active, ...projectWorld(worldCenter) };
    });

    const sampleCoords: [number, number][] = [
      [2, 2], [4, 4], [5, 5], [6, 5], [7, 5], [5, 6], [6, 6], [7, 6], [8, 7], [9, 8],
    ];
    const terracePadCells = this.buildTerrace
      ? sampleCoords.map(([gx, gz]) => {
          this.buildTerrace!.cellToWorld(gx, 0, gz, worldCenter);
          worldCenter.y = TERRACE_CENTER.y + 0.01;
          return { gx, gz, ...projectWorld(worldCenter) };
        })
      : [];

    const terraceBlocks = this.buildTerrace
      ? this.placedBlocks.slice(0, 32).map((b) => {
          this.buildTerrace!.cellToWorld(b.x, b.y, b.z, worldCenter);
          return { gx: b.x, gy: b.y, gz: b.z, type: b.type, ...projectWorld(worldCenter) };
        })
      : [];

    const tgt = this.controls?.target;
    return {
      landmarks,
      pets,
      toys,
      exploration: this.explorationQa(),
      terracePadCells,
      terraceBlocks,
      emotes: {
        hearts: this.hearts.length,
        stars: this.stars.length,
        particles: this.particles.length,
      },
      dripPixels: this.countDripPixels(),
      buildHolograms: this.buildTerrace?.getHologramSlots().length ?? 0,
      yardToys: STATION_YARD_TOYS.filter(t =>
        this.rewards.yardStations?.includes(t.arenaIndex) ?? this.completedArenas.has(t.arenaIndex)).map(t => t.id),
      meadow: {
        nodes: this.harvest.nodes.map(n => ({
          ...projectWorld(n.base.clone().add(new THREE.Vector3(0,0.81,0))),
          kind:n.kind, hits:n.hits, cooldown:n.cooldown, base:n.base.toArray(),
        })),
        shards: this.harvest.shards.length,
        pickups: this.harvest.drops.reduce((sum,drop) => sum + drop.pieces.length,0),
        sleeping: this.bedVisit.sleeping,
        swing: this.harvest.swing,
        near: this.camera!.near,
        far: this.camera!.far,
      },
      skyCrates: this.getSkyCrates(),
      wardrobe: { ...(this.characters?.wardrobeShown ?? { crown: false, cape: false, hat: false, wings: false }) },
      atmosphere: {
        skyMood: this.skyMood,
        grade: this.skyGrade,
        shafts: !!this.sunbeamMesh?.visible,
        shaftOpacity: Math.round(this.shaftOpacity * 1000) / 1000,
        caustics: voxelSharedUniforms.uCaustics.value,
        snowDrift: SKY_FX[this.skyGrade].snowDrift,
      },
      living: {
        clockSeconds: this.clockSeconds,
        minuteAngle: clockAngles(this.clockSeconds).minute,
        hourAngle: clockAngles(this.clockSeconds).hour,
        gearAngle: this.gearAngle,
        pendulum: pendulumAngle(this.elapsed),
        forgeGlow: this.forgeGlow,
        forgeEmbers: this.particles.reduce((n, p) => n + (p.kind === 'forge-ember' ? 1 : 0), 0),
        fireflies: this.fireflyHome ? FIREFLY_COUNT : 0,
        pipZoomies: this.zoomies.active,
      },
      crownVisible: this.vaultOpen > 0.5,
      progression: this.getProgressionSnapshot(),
      mosaicPixels: this.mosaicPixels,
      render: this.renderQaState(),
      camera: {
        x: Math.round(cam.position.x * 100) / 100,
        y: Math.round(cam.position.y * 100) / 100,
        z: Math.round(cam.position.z * 100) / 100,
        tx: Math.round((tgt?.x ?? 0) * 100) / 100,
        ty: Math.round((tgt?.y ?? 0) * 100) / 100,
        tz: Math.round((tgt?.z ?? 0) * 100) / 100,
        fov: Math.round(cam.fov * 10) / 10,
      },
      chunks: chunkInfo,
    };
  }

  public setRenderDistance(distance: RenderDistanceSetting): void {
    this.renderDistance = distance;
    this.updateChunkCulling();
    this.applyExploreFog();
    this.loop.requestFrame();
  }

  public getRenderDistance(): RenderDistanceSetting {
    return this.renderDistance;
  }

  public getCameraFov(): number {
    return this.camera?.fov ?? 44;
  }

  public setQualityTier(setting: QualityTierSetting): void {
    this.qualitySetting = setting;
    // An explicit parent choice always starts the Auto FPS guard over from a clean slate
    this.fpsGuard.reset();
    const target = resolveQualityTier(setting);
    if (target !== this.activeTier) {
      this.bootTier(target);
    }
  }

  /** The HUD Day / Aurora toggle. Flipping the base sky hands the Sky Mood back to Auto. */
  public setSkyMode(mode: SkyMode): void {
    if (skyModeForMood(this.skyMood, mode) !== mode) this.skyMood = 'auto';
    this.skyMode = mode;
    this.applySkyAppearance();
    this.loop.requestFrame();
  }

  /**
   * v3.0 Pillar 3 — Ghibli Sky Mood. Auto keeps the Day / Aurora toggle (homework progress deepens
   * the light shafts); Golden Hour, Cozy Twilight and Aurora each pin one graded showcase sky.
   */
  public setSkyMood(mood: SkyMood): void {
    this.skyMood = mood;
    this.skyMode = skyModeForMood(mood, this.skyMode);
    this.applySkyAppearance();
    this.loop.requestFrame();
  }

  public getSkyMood(): SkyMood {
    return this.skyMood;
  }

  /** The graded palette in use: Auto follows the Day / Aurora base, a pinned mood names its own. */
  private get skyGrade(): SkyGrade {
    return this.skyMood === 'golden' ? 'golden' : this.skyMood === 'twilight' ? 'twilight' : this.skyMode;
  }

  /** v3.0 Pillar 3 — read-only list of the Sky-Crates waiting on the plaza (QA / demo hook). */
  public getSkyCrates(): SkyCrateQa[] {
    return this.crates.crates.map(c => ({
      arena: c.arena,
      x: Math.round(c.base.x * 100) / 100,
      y: Math.round(c.base.y * 100) / 100,
      z: Math.round(c.base.z * 100) / 100,
      hits: c.hits,
      hitsToSmash: SKY_CRATE_HITS,
      landed: c.fall === 0,
    }));
  }

  /**
   * v5.0 Phase 1 — read-only snapshot of the hex-star: the 60° biome table, every Bridge Gate, the
   * wind barrier Violet is leaning on (if any) and the Cozy Walk chase-boom distances. No cheats:
   * a gate only reads `built` once its homework station is really finished.
   */
  public getMegaWorldQa(): MegaWorldQa {
    const play = this.island?.playground;
    const w = this.walker;
    const round = (v: number): number => Math.round(v * 100) / 100;
    const done = (station: number | null): boolean =>
      station === null ? this.progression.vaultUnlocked : !!this.island?.walkMap.solid[station - 1];
    return {
      biomes: (play?.biomes ?? []).map(b => ({
        id: b.id, name: b.name, station: b.station, angle: b.angle, x: b.x, z: b.z, radius: b.radius, open: done(b.station),
      })),
      gates: (play?.pedestals ?? []).map(g => ({
        station: g.arenaIndex,
        label: this.bridgeGateLabel(g.arenaIndex),
        built: done(g.arenaIndex),
        x: round(g.position.x),
        z: round(g.position.z),
      })),
      toyZones: play ? play.zones.filter(z => z.kind !== 'ring').length : 0,
      skyRings: play ? play.zones.filter(z => z.kind === 'ring').length : 0,
      violet: {
        skating: !!w?.skating,
        boost: round(w?.boostTime ?? 0),
        speedScale: round(w?.speedScale ?? 1),
        gateBump: w?.gateBump ?? 0,
        skyState: w?.skyState ?? 'idle',
        blockedStationId: w?.blockedStationId ?? null,
      },
      camera: {
        distance: round(this.zoom),
        minDistance: EXPLORE_3P_MIN_DISTANCE,
        defaultDistance: EXPLORE_3P_DEFAULT_DISTANCE,
        maxDistance: EXPLORE_3P_MAX_DISTANCE,
        firstPersonFov: FIRST_PERSON_FOV,
      },
    };
  }

  /**
   * v3.0 Pillar 3 QA / demo hook — one Crystal-Pickaxe hit on a waiting Sky-Crate, through exactly
   * the path a player's swing takes (wobble, sparkle, SFX, and on the last hit the shatter + reward
   * callback). It cannot create a crate or skip hits: no waiting, landed crate → returns 0.
   */
  public whackSkyCrate(arena?: number): number {
    const crate = this.crates.crates.find(c => c.fall === 0 && (arena === undefined || c.arena === arena));
    return crate ? this.strikeCrate(crate, true) : 0;
  }

  /** User-placed blocks combined with non-overlapping automatic Pip's Yard station toys. */
  private getEffectiveYardBlocks(): PlacedBlock[] {
    return mergeYardBlocks(this.placedBlocks, this.rewards.yardStations ?? Array.from(this.completedArenas));
  }

  /** Sync both user-placed blocks and automatic Pip's Yard station toys to mesh & collision. */
  private syncYardBlocksToWorld(): void {
    const autoToys = buildStationYardToys(this.rewards.yardStations ?? Array.from(this.completedArenas));
    this.buildTerrace?.syncBlocks(this.placedBlocks);
    this.buildTerrace?.syncAutoToys(autoToys);
    this.island?.walkMap.setBlocks(this.getEffectiveYardBlocks());
    this.walker?.unstick();
  }

  public syncProgress(state: WorldRewards & {
    completedArenas: number[];
    unlockedPets: string[];
    unlockedDecor: string[];
    readyCheckDone: boolean;
    mosaicPixels: string;
    placedBlocks?: PlacedBlock[];
  }): void {
    if (state.completedArenas.some(i => !this.completedArenas.has(i))) this.regrowResources();
    const eventChanged = this.rewards.eventOverlay !== state.eventOverlay;
    this.rewards = state;
    this.applyWardrobeAndCrates(true);
    this.completedArenas = new Set(state.completedArenas);
    this.unlockedPets = new Set(state.unlockedPets);
    this.unlockedDecor = new Set(state.unlockedDecor);
    this.readyCheckDone = state.readyCheckDone;
    this.mosaicPixels = state.mosaicPixels;
    if (state.placedBlocks) {
      this.placedBlocks = state.placedBlocks.map((b) => ({ ...b }));
    }
    this.syncYardBlocksToWorld();
    // The Golden Beacon defaults to the first unfinished station (syncProgression can re-aim it)
    const keepNext = this.progression.nextArenaIndex;
    const next = keepNext !== null && !this.completedArenas.has(keepNext) ? keepNext : firstUnfinishedArena(state.completedArenas);
    this.progression = computeProgressionState(state.completedArenas, next);
    this.applyProgressToScene();
    if (eventChanged) this.applySkyAppearance();
    // Paused behind a glass overlay: refresh the static backdrop once (lit spires, crown, pets)
    this.loop.requestFrame();
  }

  public clearAdventureEffects(): void {
    this.harvest.drops.length = 0;
    this.harvest.shards.length = 0;
    this.harvest.ripples.length = 0;
    this.harvest.swing = 0;
    for (const node of this.harvest.nodes) {
      node.cooldown = node.hits = node.flash = 0;
      node.growth = 1;
    }
    this.particles.length = 0;
    this.hearts.length = 0;
    this.stars.length = 0;
    this.fallbackFireworks.length = 0;
  }

  /**
   * Clean progression sync for the whole "restore the world" loop: all 5 bridge spans (built vs ghost),
   * the Crown Vault lock, dormant/awakened station glows, the floating Station Pins and the Golden
   * Sky-Beacon position — mirrored on the 2D Safe canvas. `nextArenaIndex` is the station to do next
   * (null = no beacon); it is ignored unless it names an unfinished Arena 1..5.
   */
  public syncProgression(completedArenas: number[], nextArenaIndex: number | null): void {
    this.completedArenas = new Set(completedArenas);
    this.syncYardBlocksToWorld();
    this.progression = computeProgressionState(completedArenas, nextArenaIndex);
    this.applyProgressToScene();
    this.loop.requestFrame();
  }

  /** Read-only progression state (what the island, the Vault, the Beacon and the pins are showing). */
  public getProgressionSnapshot(): ProgressionSnapshot {
    const p = this.progression;
    return {
      spans: [...p.spans],
      builtCount: p.builtCount,
      vaultUnlocked: p.vaultUnlocked,
      nextArenaIndex: p.nextArenaIndex,
      beaconArenaIndex: p.nextArenaIndex,
      stations: p.stations.map((st) => ({ ...st })),
      celebrating: this.celebration !== null || this.celebrationQueue.length > 0,
      pinsHidden: this.pinLayer ? this.pinLayer.isHidden() : true,
      pins: this.pinLayer ? this.pinLayer.getSnapshot() : [],
    };
  }

  /**
   * Star lock-in cinematic (~2.2s, skippable with any pointer press on the island): the camera glides
   * to the bridge, a luminous Star Shard arcs from the newly awakened station into its ghost span,
   * the span snaps solid with a sparkle burst + chime cue, then the camera returns to the Hero Overlook.
   * Calls queue up (one per newly earned Star) and never play behind a glass overlay.
   */
  public celebrateStarUnlock(arenaIndex: number): void {
    if (!Number.isInteger(arenaIndex) || arenaIndex < 1 || arenaIndex > BRIDGE_SPAN_COUNT) return;
    if (!this.progression.spans[arenaIndex - 1]) return; // nothing to celebrate: that Star is not earned
    if (this.celebration?.arenaIndex === arenaIndex || this.celebrationQueue.includes(arenaIndex)) return;
    this.celebrationQueue.push(arenaIndex);
    if (this.activeTier !== '2d-safe') {
      // Rewind this span to its ghost so the lock-in is seen landing, not already finished
      this.heldSpans.add(arenaIndex - 1);
      this.spanShown[arenaIndex - 1] = 0;
      this.spanAnim[arenaIndex - 1] = -1;
      this.veilShown[arenaIndex - 1] = 1;
      this.writeProgressionUniforms(this.elapsed);
    }
    this.refreshPinVisibility();
    if (!this.loop.isPaused()) this.startNextCelebration();
    this.loop.requestFrame();
  }

  /** True while a Star lock-in cinematic is playing or waiting to play. */
  public isCelebrating(): boolean {
    return this.celebration !== null || this.celebrationQueue.length > 0;
  }

  /** Pass 5B: Ghost Blueprint target slots for the Builder's Wing (empty array = Free Build). */
  public setBuildBlueprint(slots: readonly PlacedBlock[]): void {
    this.blueprintSlots = slots.map((b) => ({ ...b }));
    this.buildTerrace?.setBlueprintSlots(this.blueprintSlots);
    this.loop.requestFrame();
  }

  /**
   * Pass 5B ASMR Blueprint Snap: a small burst of crisp gold pixels at the snapped cell plus a
   * hologram glow surge; on the final slot, a joyful pixel fountain, hearts + stars and fireworks.
   */
  public celebrateBuildSnap(pos: { x: number; y: number; z: number }, complete: boolean): void {
    const terrace = this.buildTerrace;
    if (!terrace || this.activeTier === '2d-safe') return;
    terrace.pulseBlueprint(complete);
    const at = terrace.cellToWorld(pos.x, pos.y, pos.z, new THREE.Vector3());
    const n = complete ? 34 : 12;
    const colors = [0xffd45e, 0xfff3c4, 0xff9cc8, 0xc9a6ff, 0x8be9ff];
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 0.6 + Math.random() * (complete ? 2.2 : 1.2);
      this.spawnParticle(
        at.x, at.y + 0.1, at.z,
        Math.cos(a) * sp, 1 + Math.random() * (complete ? 2.6 : 1.4), Math.sin(a) * sp,
        0.7 + Math.random() * 0.6, 0.05 + Math.random() * 0.05,
        colors[i % colors.length],
        2.4, 0.8, -0.4,
        'build-snap',
      );
    }
    if (complete) {
      this.spawnEmotes(at.clone().setY(at.y + 0.6), 6, 6);
      this.triggerFireworks(new THREE.Vector3(TERRACE_CENTER.x, TERRACE_CENTER.y + 5.5, TERRACE_CENTER.z));
    }
    this.loop.requestFrame();
  }

  private countDripPixels(): { ghostDrips: number; spanSparkles: number; vaultShower: number } {
    let ghostDrips = 0;
    let spanSparkles = 0;
    let vaultShower = 0;
    for (const p of this.particles) {
      if (p.kind === 'ghost-drip') ghostDrips++;
      else if (p.kind === 'span-sparkle') spanSparkles++;
      else if (p.kind === 'vault-shower') vaultShower++;
    }
    return { ghostDrips, spanSparkles, vaultShower };
  }

  public regrowResources(): void {
    this.harvest.regrow();
  }

  public setBuildMode(active: boolean): void {
    const wasActive = this.buildMode;
    this.buildMode = active;
    this.hover = null;
    this.buildTerrace?.setBuildMode(active);
    if (active) {
      this.finishCelebrationsNow();
      if (!wasActive || !this.exploring) {
        if (this.gear !== 'build') this.preBuildGear = this.hubGear;
        this.overview();
      }
    } else if (!this.exploring) {
      if (this.preBuildGear === 'gods-eye') this.resetCameraView();
      else if (this.loop.isPaused() && this.walker) {
        this.setGear('explore-3p');
        const { pos, target } = this.walkPose(false);
        this.glideCamera(pos, target, 0);
      } else this.toggleExplore();
    }
    this.refreshPinVisibility();
  }

  private overview(): void {
    this.setGear('build');
    this.glideCamera(BUILD_CAMERA_POS, BUILD_CAMERA_TARGET);
  }

  public setBuildTool(tool: 'place' | 'mine', slot = this.selectedSlot): void {
    this.selectedSlot = slot;
    this.buildTool = tool;
  }

  public setFocusMode(active: boolean): void {
    this.focusModeHidden = active;
    if (active) this.releasePointerLock(); // an Arena Focus Studio always gets the cursor back
    this.refreshPinVisibility();
    this.refreshLookUi();
  }

  public isBuildMode(): boolean {
    return this.buildMode;
  }

  public updateMosaic(pixels: string): void {
    this.mosaicPixels = pixels;
    this.island?.easelCanvasRef.updateFromGrid(pixels);
    this.loop.requestFrame();
  }

  public focusLandmark(arenaIndex: number, done?: () => void): void {
    const lm = this.island?.landmarks.find(l => l.arenaIndex === arenaIndex);
    if (!lm || !this.camera || !this.controls) { done?.(); return; }
    this.finishCelebrationsNow();
    this.setGear('swoop-to-station');
    this.glideCamera(lm.cameraPos, lm.cameraTarget, 550, done);
  }

  /** Smoothly glides back to the Hero Overlook (fitted to the current aspect ratio). */
  public resetCameraView(): void {
    this.setGear('gods-eye');
    const pose = this.computeHeroPose();
    if (!pose) return;
    this.glideCamera(pose.pos, pose.target);
    this.viewIsHero = true;
    this.targetIsHero = true;
  }

  /**
   * Returns to the player's Hub view after closing an Arena or finishing a Star bridge lock-in:
   * grounded Cozy Walk (`explore-3p`) if she was exploring, or Sky-Map (`gods-eye`) if she
   * intentionally opened the overview first.
   */
  public returnToHubView(): void {
    if (this.hubGear === 'gods-eye' || !this.walker || !this.camera || !this.controls) {
      this.resetCameraView();
      return;
    }
    this.camLerpPos = this.camLerpTarget = this.zoomTargetGoal = null;
    this.zoomGoal = null;
    this.onLanded = undefined;
    this.viewIsHero = false;
    this.targetIsHero = false;
    this.setGear('explore-3p');
    const { pos, target } = this.walkPose(false);
    // Pull far cameras (station/bridge) to a local chase lead-in so Cozy Walk settles smoothly
    // without clipping hills, while keeping WASD and the Home pill active on frame 0.
    if (this.loop.isPaused() || this.camera.position.distanceTo(pos) > 14) {
      this.camera.position.copy(pos).lerp(target, -0.18);
      this.controls.target.copy(target);
      this.camera.lookAt(target);
    }
    this.updateChunkCulling();
    this.loop.requestFrame();
  }

  // ---------------------------------------------------------------------------
  // v5.2 — Minecraft-style pointer lock (1st person only, mouse only, always from a user gesture)
  // ---------------------------------------------------------------------------

  /** Read-only: true while the canvas holds the mouse. */
  public isPointerLocked(): boolean {
    return this.pointerLocked;
  }

  /**
   * Asks the browser for pointer lock on the 3D canvas. Only ever called from a user gesture
   * (`V`, a zoom-in, the HUD view toggle, or a click on the world) while in `explore-1p`, and never
   * for a touch pointer: touch-drag look stays exactly as it was. Unsupported / headless browsers
   * and rejected promises are ignored.
   */
  private acquirePointerLock(): boolean {
    const canvas = this.renderer?.domElement;
    if (!canvas || this.gear !== 'explore-1p' || this.pointerLocked) return false;
    if (this.lastPointerType === 'touch' || this.loop.isPaused() || this.focusModeHidden) return false;
    const overlay = document.getElementById('overlay-backdrop');
    if (overlay && !overlay.hidden) return false;
    const request = (canvas as HTMLCanvasElement & { requestPointerLock?: () => unknown }).requestPointerLock;
    if (typeof request !== 'function') return false;
    try {
      const pending = request.call(canvas) as Promise<void> | undefined;
      if (pending && typeof pending.catch === 'function') pending.catch(() => this.onPointerLockError());
      return true;
    } catch {
      // Headless / sandboxed iframe / user denied: 1st person simply keeps click-drag look
      this.onPointerLockError();
      return false;
    }
  }

  /** Hands the cursor back (3rd person, Sky-Map, Build overview, any overlay or Arena). Safe to call anytime. */
  private releasePointerLock(): void {
    this.swallowClick = false;
    const canvas = this.renderer?.domElement;
    const doc = document as Document & { exitPointerLock?: () => void };
    if (!this.pointerLocked && (!canvas || doc.pointerLockElement !== canvas)) return;
    this.pointerLocked = false;
    try {
      doc.exitPointerLock?.();
    } catch {
      // Nothing to release
    }
    this.refreshLookUi();
  }

  private onPointerLockChange = (): void => {
    const canvas = this.renderer?.domElement;
    const locked = !!canvas && document.pointerLockElement === canvas;
    if (locked && this.gear !== 'explore-1p') {
      // The lock landed after she already left 1st person: give it straight back
      this.pointerLocked = true;
      this.releasePointerLock();
      return;
    }
    this.pointerLocked = locked;
    this.drag = undefined;
    if (locked) {
      this.lockRefusals = 0;
      this.aim.set(0, 0);
    } else this.clearInput();
    this.refreshLookUi();
  };

  private onPointerLockError = (): void => {
    if (this.pointerLocked) return;
    // The rejected promise and the `pointerlockerror` event describe the same refusal: count it once
    const now = performance.now();
    if (now - this.lockRefusedAt > 300) this.lockRefusals++;
    this.lockRefusedAt = now;
    this.swallowClick = false;
    this.refreshLookUi();
  };

  /**
   * Three refusals in a row (sandboxed iframe, headless): world clicks stop asking and the hint pill
   * goes away; 1st person is plain click-drag look. `V` / the view toggle still try, and one success resets it.
   */
  private lockUnavailable(): boolean {
    return this.lockRefusals >= 3;
  }

  /** Raw mouse look while locked: no click-hold, spikes ignored, pitch clamped like the drag look. */
  private onLockedMouseMove = (e: MouseEvent): void => {
    if (!this.pointerLocked || this.gear !== 'explore-1p' || e.buttons !== 0) return;
    if (this.loop.isPaused() || this.focusModeHidden) return;
    const look = pointerLookDelta(e.movementX, e.movementY);
    if (!look) return;
    this.yaw += look.yaw;
    this.pitch = THREE.MathUtils.clamp(this.pitch + look.pitch, -0.85, 1.32);
    this.aim.set(0, 0);
    this.loop.requestFrame();
  };

  /** Centre crosshair dot (locked) and the desktop-only "Click world to look" pill (unlocked 1st person). */
  private refreshLookUi(): void {
    const first = this.gear === 'explore-1p' && !this.loop.isPaused() && !this.focusModeHidden && this.activeTier !== '2d-safe';
    if (this.reticle) this.reticle.hidden = !(first && this.pointerLocked);
    const canLock = this.lastPointerType !== 'touch' && !this.lockUnavailable() &&
      typeof (this.renderer?.domElement as { requestPointerLock?: unknown } | undefined)?.requestPointerLock === 'function';
    if (this.lookHint) this.lookHint.hidden = !(first && !this.pointerLocked && canLock);
    this.container.closest('.universe-stage')?.classList.toggle('pointer-locked', first && this.pointerLocked);
  }

  private buildLookUi(): void {
    const reticle = document.createElement('div');
    reticle.className = 'fpv-reticle';
    reticle.setAttribute('aria-hidden', 'true');
    reticle.hidden = true;
    const hint = document.createElement('div');
    hint.className = 'fpv-look-hint';
    hint.setAttribute('role', 'status');
    hint.textContent = 'Click world to look · Esc for cursor';
    hint.hidden = true;
    this.container.append(reticle, hint);
    this.reticle = reticle;
    this.lookHint = hint;
  }

  public triggerFireworks(origin?: THREE.Vector3): void {
    const colors = [0xf472b6, 0xc084fc, 0xfbbf24, 0x38bdf8, 0x34d399];
    if (this.activeTier === '2d-safe') {
      const w = this.fallbackCanvas?.width || 800;
      const h = this.fallbackCanvas?.height || 500;
      for (let i = 0; i < 36; i++) {
        const ang = Math.random() * Math.PI * 2;
        const spd = 2 + Math.random() * 5;
        this.fallbackFireworks.push({
          x: w * 0.5,
          y: h * 0.34,
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd - 1.5,
          color: ['#f472b6', '#c084fc', '#fbbf24', '#38bdf8', '#34d399'][i % 5],
          life: 1.0,
        });
      }
      return;
    }

    if (!this.scene || !this.island) return;
    const o = origin ?? new THREE.Vector3(this.island.beaconBeamRef.position.x, 13.5, this.island.beaconBeamRef.position.z);
    const count = this.activeTier === 'tablet-cozy' ? 26 : 54;
    for (let i = 0; i < count; i++) {
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.random() * Math.PI * 0.75;
      const speed = 6 + Math.random() * 8.5;
      this.spawnParticle(
        o.x,
        o.y,
        o.z,
        Math.sin(phi) * Math.cos(theta) * speed,
        Math.cos(phi) * speed + 4,
        Math.sin(phi) * Math.sin(theta) * speed,
        1.3 + Math.random() * 0.7,
        0.26 + Math.random() * 0.14,
        colors[i % colors.length],
        12,
        0.6,
        0,
      );
    }
  }

  private glideCamera(pos: THREE.Vector3, target: THREE.Vector3, duration = 750, done?: () => void): void {
    if (!this.camera || !this.controls) return;
    this.flightOrigin.copy(this.camera.position);
    this.flightLook.copy(this.controls.target);
    this.flightStart = performance.now();
    this.flightDuration = duration;
    this.onLanded = done;
    this.camLerpPos = pos.clone();
    this.camLerpTarget = target.clone();
    this.zoomGoal = null;
    this.zoomTargetGoal = null;
    this.viewIsHero = false;
    this.targetIsHero = false;
    // Paused behind an overlay (e.g. Quests -> Arena hand-off): land instantly, render one fresh backdrop frame
    if (this.loop.isPaused()) this.landCameraNow();
    this.loop.requestFrame();
  }

  private computeHeroPose(): { pos: THREE.Vector3; target: THREE.Vector3 } | null {
    if (!this.island || !this.camera) return null;
    const target = this.island.heroCameraTarget.clone();
    const dir = this.island.heroCameraPos.clone().sub(target);
    const baseDist = dir.length();
    dir.normalize();
    // Widen the pull-back on narrow (portrait) screens using the settled overview FoV (never transient 88° 1P FoV)
    const halfV = THREE.MathUtils.degToRad(this.adaptiveFov(this.camera.aspect) / 2);
    const halfH = Math.atan(Math.tan(halfV) * this.camera.aspect);
    const dist = Math.min(MAX_CAM_DISTANCE - 4, Math.max(baseDist, HERO_HALF_WIDTH / Math.tan(halfH)));
    return { pos: target.clone().addScaledVector(dir, dist), target };
  }

  private teardownRenderer(): void {
    this.loop.stop();
    this.touchWalk?.remove();
    this.touchWalk = undefined;
    this.prompt?.remove();
    this.prompt = undefined;
    this.showStuck(false);
    this.walker = undefined;
    this.characters = undefined;
    this.onLanded = undefined;
    this.afterRender = undefined;
    this.ignition = undefined;
    this.gear = this.buildMode ? 'build' : 'explore-3p';
    this.petDestination = '';
    this.petRoute = [];
    this.clearInput();
    this.container.closest('.universe-stage')?.classList.remove('walking');
    this.gpuInfo = null;
    this.controls?.dispose();
    this.controls = null;
    this.island?.dispose();
    this.island = null;
    this.meadow?.dispose();
    this.meadow = undefined;
    this.bedVisit = new PetBedVisit();
    this.buildTerrace?.dispose();
    this.buildTerrace = null;
    for (const pet of this.pets) {
      pet.root.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh) m.geometry.dispose();
      });
    }
    this.pets = [];
    this.petContext = null;
    for (const d of this.engineDisposables) d.dispose();
    this.engineDisposables = [];

    this.underMistLayers = [];
    this.mistMaterials = [];
    this.skyDome = null;
    this.skyUniforms = null;
    this.starPoints = null;
    this.auroraMesh = null;
    this.sunbeamMesh = null;
    this.snowPoints = null;
    this.waterfallPoints = null;
    this.waterfallMeta = [];
    this.splashRings = null;
    this.particleMesh = null;
    this.particles = [];
    this.emitters = [];
    this.fireflyHome = null;
    this.swarms = [];
    this.ringHoops = [];
    this.buddySpots = [];
    this.zonePulse.clear();
    this.forgeLight = null;
    this.hearts = [];
    this.stars = [];
    this.toyTimers.clear();
    this.hemiLight = null;
    this.dirLight = null;
    this.rimLight = null;
    this.beaconLight = null;
    this.releasePointerLock();
    this.pointerLocked = false;
    this.reticle = null;
    this.lookHint = null;
    this.interiorZone = this.interiorCamZone = null;
    this.interiorBlend = 0;
    document.removeEventListener('pointerlockchange', this.onPointerLockChange);
    document.removeEventListener('pointerlockerror', this.onPointerLockError);
    document.removeEventListener('mousemove', this.onLockedMouseMove);
    this.pinLayer?.dispose();
    this.pinLayer = null;
    this.celebration = null;
    this.celebrationQueue = [];
    this.celebrationSkipped = false;
    this.heldSpans.clear();
    this.progressionBooted = false;
    this.camLerpPos = null;
    this.camLerpTarget = null;
    this.zoomGoal = null;
    this.zoomTargetGoal = null;
    this.viewIsHero = true;
    this.targetIsHero = true;

    if (this.renderer) {
      this.renderer.domElement.removeEventListener('pointerdown', this.onPointerDown);
      this.renderer.domElement.removeEventListener('pointermove', this.onPointerMove);
      this.renderer.domElement.removeEventListener('pointerup', this.onPointerUp);
      this.renderer.domElement.removeEventListener('pointercancel', this.cancelSkyPress);
      this.renderer.domElement.removeEventListener('contextmenu', this.onContextMenu);
      this.renderer.domElement.removeEventListener('wheel', this.onWheel, true);
      this.renderer.dispose();
      this.renderer = null;
    }
    if (this.fallbackCanvas) {
      this.fallbackCanvas.removeEventListener('click', this.onFallbackClick);
      this.fallbackCanvas = null;
      this.fallbackCtx = null;
    }
    this.scene = null;
    this.camera = null;
    this.container.innerHTML = '';
  }

  private bootTier(tier: ResolvedQualityTier): void {
    const reboot = !!this.scene || !!this.fallbackCanvas;
    const pending = this.gear === 'swoop-to-station' ? this.onLanded : this.ignition?.finish;
    this.teardownRenderer();
    this.activeTier = tier;

    try {
      if (tier === '2d-safe') this.init2DSafeCanvas();
      else this.initThreeScene(tier);
    } catch {
      // Automatic fallback if WebGL fails -> NEVER black-screen!
      this.teardownRenderer();
      this.activeTier = '2d-safe';
      this.init2DSafeCanvas();
    }
    if (this.buildMode && this.island) this.glideCamera(BUILD_CAMERA_POS, BUILD_CAMERA_TARGET);
    this.loop.start();
    if (reboot) this.callbacks.onGear?.(this.gear);
    this.refreshLookUi();
    pending?.();
  }

  /** Register all engine-owned geometry and materials for tier changes. */
  private addFx<T extends THREE.Object3D>(parent: THREE.Object3D, obj: T): T {
    parent.add(obj);
    obj.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh || (o as THREE.Points).isPoints) {
        this.engineDisposables.push(m.geometry);
        const mats = Array.isArray(m.material) ? m.material : [m.material];
        for (const mat of mats) this.engineDisposables.push(mat);
      }
    });
    return obj;
  }

  private initThreeScene(tier: 'ultra-4k' | 'tablet-cozy'): void {
    const ultra = tier === 'ultra-4k';
    const width = Math.max(320, this.container.clientWidth || window.innerWidth);
    const height = Math.max(240, this.container.clientHeight || window.innerHeight);

    const renderer = new THREE.WebGLRenderer({
      antialias: ultra,
      // Always ask for the discrete GPU on dual-GPU laptops (Tablet Cozy included — it is also the
      // Auto FPS-guard fallback on desktops, where a low-power hint would pin the weaker iGPU)
      powerPreference: 'high-performance',
      alpha: false,
    });
    const maxDpr = ultra ? 2 : 1.25;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, maxDpr));
    renderer.setSize(width, height);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;

    if (ultra) {
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    } else {
      renderer.shadowMap.enabled = false;
    }

    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.touchAction = 'none';

    // Handle context loss gracefully by falling back to 2D Safe
    renderer.domElement.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      if (!this.disposed) {
        this.bootTier('2d-safe');
      }
    });

    this.container.appendChild(renderer.domElement);
    this.renderer = renderer;

    const scene = new THREE.Scene();
    this.scene = scene;

    const aspect = width / height;
    const camera = new THREE.PerspectiveCamera(this.adaptiveFov(aspect), aspect, 0.5, 900);
    this.camera = camera;

    // Normalized wheel zoom is handled by the engine (registered first, in capture, so
    // OrbitControls never applies its own stepwise wheel dolly). Pinch-zoom stays with OrbitControls.
    renderer.domElement.addEventListener('wheel', this.onWheel, { capture: true, passive: false });

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.enablePan = false;
    controls.rotateSpeed = 0.62;
    controls.zoomSpeed = 0.8;
    controls.minPolarAngle = 0.32;
    controls.maxPolarAngle = Math.PI / 2 + 0.16;
    controls.minDistance = MIN_CAM_DISTANCE;
    controls.maxDistance = MAX_CAM_DISTANCE;
    this.controls = controls;

    // Lighting rig: hemisphere + sun/moon key + rim, plus <= 10 purposeful point lights
    const hemiLight = new THREE.HemisphereLight(0xf3e8ff, 0x3b1f63, 1.0);
    scene.add(hemiLight);
    this.hemiLight = hemiLight;

    const dirLight = new THREE.DirectionalLight(0xfff5e4, 2.2);
    // Key light rakes in from the front-left so every landmark throws a readable shadow toward the lagoon
    dirLight.position.set(-42, 54, 30);
    dirLight.target.position.set(0, -2, 0);
    scene.add(dirLight.target);
    if (ultra) {
      dirLight.castShadow = true;
      dirLight.shadow.mapSize.set(2048, 2048);
      dirLight.shadow.camera.near = 4;
      dirLight.shadow.camera.far = 220;
      dirLight.shadow.camera.left = -36;
      dirLight.shadow.camera.right = 36;
      dirLight.shadow.camera.top = 36;
      dirLight.shadow.camera.bottom = -36;
      dirLight.shadow.bias = -0.0006;
      dirLight.shadow.normalBias = 0.045;
    }
    scene.add(dirLight);
    this.dirLight = dirLight;

    const rimLight = new THREE.DirectionalLight(0xf472b6, 0.6);
    rimLight.position.set(32, 22, -36);
    scene.add(rimLight);
    this.rimLight = rimLight;

    // Build Frostcrystal Island via pure-sculpt module #1 (full flagship or lean Tablet Cozy LOD pass)
    const island = buildFrostcrystalIsland(this.mosaicPixels, { lod: ultra ? 'ultra' : 'cozy' });
    scene.add(island.group);
    this.island = island;
    this.totalChunks = island.chunkController.totalChunks;
    this.visibleChunks = island.chunkController.totalChunks;

    // Seat on the gate-free floor: geodes and veins on a still-sealed biome wait there in plain view
    this.harvest.seat((x, z) => island.walkMap.baseHeight(x, z), island.anchors.harvestSites);
    // v5.2: every decorative pine, boulder cluster and snow-bush is a choppable prop (fresh on each boot / reload)
    this.harvest.setProps(island.choppables);
    this.seatPlayground(island);
    this.meadow = new MeadowBatch(scene);
    const terrace = new BuildTerrace3D(ultra);
    terrace.setBlueprintSlots(this.blueprintSlots);
    terrace.setBuildMode(this.buildMode);
    scene.add(terrace.group);
    this.buildTerrace = terrace;

    const beaconPos = island.beaconBeamRef.position;
    const beaconLight = new THREE.PointLight(0xf472b6, 8, 16, 2);
    beaconLight.position.set(beaconPos.x, 5.6, beaconPos.z);
    scene.add(beaconLight);
    this.beaconLight = beaconLight;

    // Build 6 Voxel Companion Pets via pure-sculpt module #2
    this.pets = island.petPads.map((pad) => {
      const pet = createVoxelPet(pad.petId as PetId, pad.position, pad.facingY, island.patrolGraph.nodes);
      scene.add(pet.root);
      return pet;
    });
    this.walker = new Walker(island.walkMap, island.anchors.spawn, () => this.finishHomeWarp());
    this.yaw = -0.60;
    this.pitch = -0.20;
    this.zoom = EXPLORE_3P_DEFAULT_DISTANCE;
    this.walker.heading = Math.PI + this.yaw;
    this.syncYardBlocksToWorld();
    // Seat active companion (Pip) right beside Violet's feet on Frame 1 of grounded boot
    const activePet = this.pets.find((p) => p.id === (this.rewards.activePetId ?? 'pip'));
    if (activePet) {
      activePet.root.position.copy(companionTarget(this.walker));
      activePet.root.rotation.y = this.walker.heading;
      this.petDestination = activePet.id + '-follow';
    }
    this.characters = new CharacterBatch(this.pets);
    this.addFx(scene, this.characters.mesh);
    scene.add(this.characters.firstPersonMesh, this.characters.wingsMesh);
    this.engineDisposables.push(
      this.characters.mesh,
      this.characters.firstPersonMesh,
      this.characters.wingsMesh,
      this.characters.wingsMesh.material,
    );
    // v3.0 Pillar 3: waiting Sky-Crates sit on Central Sanctuary Plaza; Violet wears her Wardrobe
    this.crates.seat((x, z) => island.walkMap.height(x, z), island.anchors.plaza);
    this.applyWardrobeAndCrates(false);
    this.forgeLight = island.lights.reduce<THREE.PointLight | null>((best, spec) =>
      !best || spec.light.position.distanceToSquared(island.fx.forgeHearth) < best.position.distanceToSquared(island.fx.forgeHearth)
        ? spec.light : best, null);
    const prompt = document.createElement('button');
    prompt.className = 'walk-prompt glass-capsule';
    prompt.hidden = true;
    prompt.onclick = () => this.interact?.();
    this.container.appendChild(prompt);
    this.prompt = prompt;
    const touch = document.createElement('div');
    touch.className = 'touch-walk';
    for (const [key,label] of [['w','Walk'],[' ','Jump / Glide']]) {
      const button = document.createElement('button');
      button.textContent = label;
      button.className = 'glass-capsule';
      button.onpointerdown = e => {
        button.setPointerCapture(e.pointerId);
        this.keys.add(key);
        if (key === ' ') this.walker?.jump();
      };
      button.onlostpointercapture = () => this.keys.delete(key);
      touch.appendChild(button);
    }
    this.container.appendChild(touch);
    this.touchWalk = touch;
    this.petContext = {
      nodes: island.patrolGraph.nodes,
      edges: island.patrolGraph.edges,
      canPatrol: island.patrolGraph.verified,
      walkHeightAt: island.walkHeightAt,
      cameraPos: camera.position,
      pets: this.pets,
    };

    // Atmosphere: sky dome, stars, aurora curtains, sunbeams, 2-layer cumulus sea, snow, water FX
    this.buildSkyDome(scene, ultra);
    this.buildAuroraCurtains(scene, ultra);
    this.buildSunbeams(scene);
    this.buildUnderMistSea(scene, ultra);
    this.buildSnowSparkles(scene, ultra);
    this.buildWaterFx(scene, island, ultra);
    this.buildParticleSystems(scene, island, ultra);
    this.buildLookUi();
    document.addEventListener('pointerlockchange', this.onPointerLockChange);
    document.addEventListener('pointerlockerror', this.onPointerLockError);
    document.addEventListener('mousemove', this.onLockedMouseMove);
    this.buildStationPins();

    // Grounded boot directly onto Violet's feet in 3rd-Person Explore right beside Pip (never floating-cake orbit!)
    if (!this.buildMode) {
      this.gear = 'explore-3p';
      this.hubGear = 'explore-3p';
      this.yaw = -0.60;
      this.pitch = -0.20;
      this.zoom = EXPLORE_3P_DEFAULT_DISTANCE;
      this.walker.heading = Math.PI + this.yaw;
      this.viewIsHero = false;
      this.targetIsHero = false;
      controls.enabled = false;
      const pose = this.walkPose(false);
      camera.position.copy(pose.pos);
      controls.target.copy(pose.target);
      camera.lookAt(pose.target);
      this.container.closest('.universe-stage')?.classList.add('walking');
    } else {
      this.gear = 'build';
      camera.position.copy(BUILD_CAMERA_POS);
      controls.target.copy(BUILD_CAMERA_TARGET);
      controls.update();
    }

    this.applySkyAppearance();
    this.applyProgressToScene();
    this.updateChunkCulling();
    this.applyExploreFog();
    this.characters.update(
      this.walker,
      0,
      false,
      !!this.rewards.crownEquipped,
      !!this.rewards.petHome,
      this.gear === 'build',
      camera,
      0,
      true,
      undefined,
      0,
    );

    renderer.domElement.addEventListener('pointerdown', this.onPointerDown);
    renderer.domElement.addEventListener('pointermove', this.onPointerMove);
    renderer.domElement.addEventListener('pointerup', this.onPointerUp);
    renderer.domElement.addEventListener('pointercancel', this.cancelSkyPress);
    renderer.domElement.addEventListener('contextmenu', this.onContextMenu);
  }

  private adaptiveFov(aspect: number): number {
    return aspect < 1 ? Math.min(62, Math.round(44 / Math.pow(aspect, 0.42))) : 44;
  }

  // =========================================================================
  // ATMOSPHERE
  // =========================================================================
  private buildSkyDome(scene: THREE.Scene, ultra: boolean): void {
    const uniforms: Record<string, THREE.IUniform> = {
      uZenith: { value: new THREE.Color() },
      uMid: { value: new THREE.Color() },
      uHorizon: { value: new THREE.Color() },
      uBelow: { value: new THREE.Color() },
      uSunDir: { value: new THREE.Vector3(-42, 56, 30).normalize() },
      uSunGlow: { value: new THREE.Color() },
    };
    const mat = new THREE.ShaderMaterial({
      uniforms,
      side: THREE.BackSide,
      depthWrite: false,
      depthTest: false,
      fog: false,
      vertexShader: `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: `
        uniform vec3 uZenith;
        uniform vec3 uMid;
        uniform vec3 uHorizon;
        uniform vec3 uBelow;
        uniform vec3 uSunDir;
        uniform vec3 uSunGlow;
        varying vec3 vDir;
        void main() {
          vec3 dir = normalize(vDir);
          float h = dir.y;
          // The cloud sea sits far below the island, so the luminous "horizon" band lives below eye level.
          // Long overlapping ramps keep the sky-to-cloud blend silky (no visible gradient shoulders).
          vec3 col = mix(uBelow, uHorizon, smoothstep(-0.84, -0.46, h));
          col = mix(col, uMid, smoothstep(-0.5, -0.12, h));
          col = mix(col, uZenith, smoothstep(-0.22, 0.5, h));
          // Soft haze where the far cumulus dissolves into the sky
          float haze = exp(-pow((h + 0.47) / 0.13, 2.0));
          col = mix(col, uHorizon, haze * 0.3);
          // Broad painterly bloom around the key light (sun by day, moon-glow by night)
          float sd = max(dot(dir, uSunDir), 0.0);
          col += uSunGlow * (pow(sd, 5.0) * 0.55 + pow(sd, 28.0) * 0.45);
          // Ordered-noise dither: hides 8-bit banding in the long gradients
          float n = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
          col += (n - 0.5) / 255.0;
          gl_FragColor = vec4(col, 1.0);
          #include <colorspace_fragment>
        }`,
    });
    const dome = new THREE.Mesh(new THREE.SphereGeometry(620, 32, 20), mat);
    dome.name = 'sky-dome';
    dome.renderOrder = -10;
    dome.frustumCulled = false;
    this.skyDome = this.addFx(scene, dome);
    this.skyUniforms = uniforms;

    // Twinkling starfield (Starlight Aurora only)
    const count = ultra ? 900 : 380;
    const rand = mulberry32(77);
    const positions = new Float32Array(count * 3);
    const phase = new Float32Array(count);
    const size = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      const y = -0.5 + rand() * 1.5;
      const yy = Math.min(1, y);
      const r = Math.sqrt(Math.max(0, 1 - yy * yy));
      const a = rand() * Math.PI * 2;
      positions[i * 3] = Math.cos(a) * r * 560;
      positions[i * 3 + 1] = yy * 560;
      positions[i * 3 + 2] = Math.sin(a) * r * 560;
      phase[i] = rand() * Math.PI * 2;
      size[i] = 1.2 + rand() * rand() * 3.2;
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    starGeo.setAttribute('aPhase', new THREE.BufferAttribute(phase, 1));
    starGeo.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
    const starMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: voxelSharedUniforms.uTime,
        uPixelRatio: { value: this.renderer?.getPixelRatio() ?? 1 },
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      fog: false,
      vertexShader: `
        attribute float aPhase;
        attribute float aSize;
        uniform float uTime;
        uniform float uPixelRatio;
        varying float vTwinkle;
        varying float vPhase;
        void main() {
          vTwinkle = 0.55 + 0.45 * sin(uTime * (0.9 + fract(aPhase) * 1.6) + aPhase);
          vTwinkle *= smoothstep(-0.5, -0.22, normalize(position).y);
          vPhase = aPhase;
          gl_PointSize = aSize * uPixelRatio * (0.75 + 0.35 * vTwinkle);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: `
        varying float vTwinkle;
        varying float vPhase;
        void main() {
          vec2 p = abs(gl_PointCoord - 0.5);
          float a = (1.0 - smoothstep(0.18, 0.5, max(p.x, p.y))) * vTwinkle;
          vec3 tint = mix(vec3(1.0, 0.95, 0.86), vec3(0.8, 0.84, 1.0), fract(vPhase * 3.7));
          gl_FragColor = vec4(tint * a, a);
          #include <colorspace_fragment>
        }`,
    });
    const stars = new THREE.Points(starGeo, starMat);
    stars.name = 'starfield';
    stars.renderOrder = -9;
    stars.frustumCulled = false;
    this.starPoints = this.addFx(scene, stars);
  }

  private buildAuroraCurtains(scene: THREE.Scene, ultra: boolean): void {
    // Tall translucent curtains on wide rings behind the island; only inner faces render,
    // so the far side always glows behind the archipelago and never veils it.
    const rings = [
      { r: 210, y0: -26, h: 64, seed: 0.0 },
      { r: 240, y0: -16, h: 78, seed: 2.4 },
      { r: 270, y0: -32, h: 92, seed: 4.9 },
    ];
    const parts: THREE.BufferGeometry[] = [];
    for (const ring of ultra ? rings : rings.slice(0, 2)) {
      const g = new THREE.CylinderGeometry(ring.r, ring.r, ring.h, ultra ? 240 : 120, 6, true);
      g.translate(0, ring.y0 + ring.h / 2, 0);
      const seeds = new Float32Array(g.getAttribute('position').count).fill(ring.seed);
      g.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 1));
      parts.push(g);
    }
    const geo = mergeGeometries(parts, false) ?? parts[0].clone();
    for (const p of parts) p.dispose();
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: voxelSharedUniforms.uTime,
        uMint: { value: new THREE.Color(0x4fffc0) },
        uPurple: { value: new THREE.Color(0xb565ff) },
        uRose: { value: new THREE.Color(0xff7ac3) },
        uIntensity: { value: 1.3 },
      },
      side: THREE.BackSide,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      fog: false,
      vertexShader: `
        attribute float aSeed;
        uniform float uTime;
        varying vec2 vUv;
        varying float vSeed;
        void main() {
          vUv = uv;
          vSeed = aSeed;
          vec3 p = position;
          float a = atan(p.z, p.x);
          // Gentle undulating folds: the hem sways a little, the crown billows more
          float fold = sin(a * 7.0 + uTime * 0.22 + aSeed) * 5.0 + sin(a * 19.0 - uTime * 0.31 + aSeed * 2.0) * 2.2;
          float sway = 0.35 + uv.y * 0.9;
          p.xz *= 1.0 + (fold * sway) / length(p.xz);
          p.y += sin(a * 4.0 + uTime * 0.17 + aSeed * 1.3) * 4.5;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
        }`,
      fragmentShader: `
        uniform float uTime;
        uniform vec3 uMint;
        uniform vec3 uPurple;
        uniform vec3 uRose;
        uniform float uIntensity;
        varying vec2 vUv;
        varying float vSeed;
        void main() {
          float a = vUv.x * 6.28318;
          float band = (sin(a * 2.0 + vSeed * 1.7 + uTime * 0.045) * 0.5 + 0.5)
                     * (sin(a * 5.0 - vSeed * 2.3 - uTime * 0.07) * 0.5 + 0.5);
          // Ribbons, not a wall: generous dark sky is left between the curtains
          band = smoothstep(0.2, 0.7, band);
          // Silky pleats: broad folds carry the light, fine rays only whisper on top
          float pleat = 0.62 + 0.38 * sin(a * 41.0 + sin(a * 9.0 + uTime * 0.21) * 2.6 + vSeed * 5.0);
          float rays = 0.86 + 0.14 * sin(a * 150.0 + sin(a * 17.0 + uTime * 0.5) * 3.0 + vSeed * 9.0);
          float v = vUv.y;
          // The hem ripples up and down along the ribbon so its lower edge is never a ruled line
          float hem = 0.05 + 0.05 * sin(a * 11.0 + uTime * 0.13 + vSeed * 3.0);
          float profile = smoothstep(hem - 0.05, hem + 0.07, v) * pow(1.0 - v, 1.5);
          vec3 col = mix(uMint, uPurple, smoothstep(0.08, 0.46, v));
          col = mix(col, uRose, smoothstep(0.46, 0.92, v));
          // A bright mint-white lip right at the hem, like the real thing
          col = mix(col, vec3(0.82, 1.0, 0.93), (1.0 - smoothstep(hem, hem + 0.12, v)) * 0.35);
          float alpha = band * pleat * rays * profile * uIntensity;
          gl_FragColor = vec4(col * alpha, alpha);
          #include <colorspace_fragment>
        }`,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = 'aurora-curtains';
    mesh.renderOrder = -5;
    mesh.frustumCulled = false;
    this.auroraMesh = this.addFx(scene, mesh);
  }

  private buildSunbeams(scene: THREE.Scene): void {
    // Soft, wide, painterly light shafts (Sunlit Snow-Day only). Every shaft is ONE ribbon that is
    // billboarded around its own axis in the vertex shader, so it can never be seen edge-on as a hard
    // streak; the fragment shader feathers it to nothing on all four sides.
    const sunPoint = new THREE.Vector3(-42, 56, 30).normalize().multiplyScalar(240);
    // [base x, y, z, half-width]: broad sunbeam fans across Central Sanctuary & the archipelago islands
    const shafts: [number, number, number, number][] = [
      [0, -1, -2, 9.0],
      [44, 4, -48, 10.5],
      [-44, 6, -49, 10.5],
      [62, 1, 2, 9.5],
      [43, 0, 50, 9.5],
      [-48, 0, 45, 9.5],
      [0, 4, -80, 9.0],
    ];
    const SEG = 6;
    const positions: number[] = [];
    const axes: number[] = [];
    const sides: number[] = [];
    const uvs: number[] = [];
    const seeds: number[] = [];
    const indices: number[] = [];
    let vi = 0;
    shafts.forEach(([bx, by, bz, w], si) => {
      const base = new THREE.Vector3(bx, by, bz);
      const axis = sunPoint.clone().sub(base).normalize(); // gently convergent: a true fan of rays
      for (let k = 0; k <= SEG; k++) {
        const v = k / SEG;
        const p = base.clone().addScaledVector(axis, -24 + 104 * v);
        // Wider where the light lands, tapering toward its source
        const half = w * (1.3 - 0.7 * v);
        for (const side of [-1, 1]) {
          positions.push(p.x, p.y, p.z);
          axes.push(axis.x, axis.y, axis.z);
          sides.push(side * half);
          uvs.push(side * 0.5 + 0.5, v);
          seeds.push(si * 1.7 + 0.3);
        }
        if (k < SEG) indices.push(vi, vi + 1, vi + 3, vi, vi + 3, vi + 2);
        vi += 2;
      }
    });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('aAxis', new THREE.Float32BufferAttribute(axes, 3));
    geo.setAttribute('aSide', new THREE.Float32BufferAttribute(sides, 1));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setAttribute('aSeed', new THREE.Float32BufferAttribute(seeds, 1));
    geo.setIndex(indices);
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: voxelSharedUniforms.uTime,
        uColor: { value: new THREE.Color(0xfff3d2) },
        uOpacity: { value: 0.15 },
      },
      side: THREE.DoubleSide,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      fog: false,
      vertexShader: `
        attribute vec3 aAxis;
        attribute float aSide;
        attribute float aSeed;
        varying vec2 vUv;
        varying float vSeed;
        varying float vNear;
        void main() {
          vUv = uv;
          vSeed = aSeed;
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vec3 toCam = cameraPosition - wp.xyz;
          vec3 side = cross(aAxis, normalize(toCam));
          float sl = length(side);
          side = sl > 0.001 ? side / sl : vec3(1.0, 0.0, 0.0);
          wp.xyz += side * aSide;
          // Looking straight down a shaft (or flying through one) dissolves it instead of flashing
          vNear = smoothstep(0.12, 0.5, sl) * smoothstep(6.0, 26.0, length(toCam));
          gl_Position = projectionMatrix * viewMatrix * wp;
        }`,
      fragmentShader: `
        uniform float uTime;
        uniform vec3 uColor;
        uniform float uOpacity;
        varying vec2 vUv;
        varying float vSeed;
        varying float vNear;
        void main() {
          float x = vUv.x * 2.0 - 1.0;
          // Feathered gaussian cross-section that reaches exactly zero at both edges
          float feather = exp(-x * x * 3.4) * (1.0 - smoothstep(0.5, 1.0, abs(x)));
          // Two or three soft sub-shafts drifting very slowly inside the cone
          float inner = 0.74 + 0.26 * sin(x * 4.6 + vSeed * 3.1 + uTime * 0.045) * sin(x * 2.1 - vSeed * 1.7);
          float ends = smoothstep(0.0, 0.42, vUv.y) * (1.0 - smoothstep(0.4, 1.0, vUv.y));
          float breathe = 0.82 + 0.18 * sin(uTime * 0.28 + vSeed);
          float alpha = feather * inner * ends * breathe * vNear * uOpacity;
          gl_FragColor = vec4(uColor * alpha, alpha);
          #include <colorspace_fragment>
        }`,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = 'sunbeams';
    mesh.renderOrder = 6;
    mesh.frustumCulled = false;
    this.sunbeamMesh = this.addFx(scene, mesh);
  }

  private buildUnderMistSea(scene: THREE.Scene, ultra: boolean): void {
    // Two parallax layers of flat-bottomed voxel cumulus. Each layer is one InstancedMesh plus a
    // depth pre-pass twin, so overlapping puffs blend exactly once (velvety, never blotchy).
    const boxGeo = new THREE.BoxGeometry(1, 1, 1);
    this.engineDisposables.push(boxGeo);
    // Bake storybook cloud shading into the cube: sunlit tops, cool lavender flanks, deep undersides
    const normals = boxGeo.getAttribute('normal');
    const shade = new Float32Array(normals.count * 3);
    for (let i = 0; i < normals.count; i++) {
      const nx = normals.getX(i);
      const ny = normals.getY(i);
      const nz = normals.getZ(i);
      let c: [number, number, number] = [0.7, 0.76, 0.96];
      if (ny > 0.5) c = [1, 1, 1];
      else if (ny < -0.5) c = [0.56, 0.6, 0.84];
      else if (nx < -0.5 || nz > 0.5) c = [0.85, 0.89, 1];
      shade.set(c, i * 3);
    }
    boxGeo.setAttribute('color', new THREE.BufferAttribute(shade, 3));
    const layerCfg = [
      { clusters: ultra ? 64 : 30, rMax: 185, seed: 11, spin: 0.008 },
      { clusters: ultra ? 50 : 24, rMax: 240, seed: 29, spin: -0.005 },
    ];
    layerCfg.forEach((cfg, li) => {
      const rand = mulberry32(cfg.seed);
      const q = (v: number): number => Math.max(0.5, Math.round(v * 2) / 2);
      const mats: THREE.Matrix4[] = [];
      const tints: number[] = [];
      // Deck slabs sit a touch cooler than the billows so every cumulus crown reads against its base
      const put = (x: number, y: number, z: number, sx: number, sy: number, sz: number, tint = 1): void => {
        tints.push(tint);
        mats.push(new THREE.Matrix4().compose(
          new THREE.Vector3(x, y + sy / 2, z),
          new THREE.Quaternion(),
          new THREE.Vector3(sx, sy, sz),
        ));
      };
      for (let c = 0; c < cfg.clusters; c++) {
        const ang = rand() * Math.PI * 2;
        const dist = Math.sqrt(rand()) * cfg.rMax;
        const cx = Math.cos(ang) * dist;
        const cz = Math.sin(ang) * dist;
        const scale = 0.8 + rand() * 0.9 + (li === 1 ? 0.35 : 0);
        // Keep the cloud deck low directly beneath the keel so the geode tip floats clear
        const lowCeiling = li === 0 && dist < 16;
        const bw = q((9 + rand() * 8) * scale);
        const bd = q((7 + rand() * 6) * scale);
        const bh = q(1.5 + rand() * 1.0);
        put(cx, 0, cz, bw, bh, bd, 0.84);
        put(cx + (rand() - 0.5) * bw * 0.5, -0.5, cz + (rand() - 0.5) * bd * 0.5, q(bw * 0.62), 0.5, q(bd * 0.62), 0.78);
        const billows = lowCeiling ? 3 : 7 + Math.floor(rand() * 5);
        for (let b = 0; b < billows; b++) {
          const w = q(bw * (0.18 + rand() * 0.24));
          const d = q(bd * (0.22 + rand() * 0.26));
          const h = q((lowCeiling ? 1 : 1.5 + rand() * 3.2) * scale);
          const ox = (rand() - 0.5) * (bw - w) * 0.9;
          const oz = (rand() - 0.5) * (bd - d) * 0.9;
          put(cx + ox, bh, cz + oz, w, h, d, 0.93);
          if (!lowCeiling && rand() > 0.45) {
            put(cx + ox + (rand() - 0.5) * w * 0.3, bh + h, cz + oz + (rand() - 0.5) * d * 0.3, q(w * 0.55), q(h * 0.55), q(d * 0.55));
          }
        }
      }

      const layer = new THREE.Group();
      layer.name = `under-mist-${li}`;
      layer.position.y = MIST_Y[li];
      layer.userData = { baseY: MIST_Y[li], spin: cfg.spin };

      const colorMat = new THREE.MeshBasicMaterial({
        color: 0xffffff,
        vertexColors: true,
        transparent: true,
        opacity: 0.9,
        depthWrite: false,
      });
      // Silky horizon: the far rim of each cumulus layer feathers out instead of ending in a hard edge
      const fadeStart = cfg.rMax * 0.7;
      const fadeEnd = cfg.rMax * 1.16;
      colorMat.onBeforeCompile = (shader) => {
        shader.vertexShader = shader.vertexShader
          .replace('#include <common>', '#include <common>\nvarying float vMistR;')
          .replace(
            '#include <project_vertex>',
            `#include <project_vertex>
            vec4 mistWorld = vec4(transformed, 1.0);
            #ifdef USE_INSTANCING
              mistWorld = instanceMatrix * mistWorld;
            #endif
            mistWorld = modelMatrix * mistWorld;
            vMistR = length(mistWorld.xz);`,
          );
        shader.fragmentShader = shader.fragmentShader
          .replace('#include <common>', '#include <common>\nvarying float vMistR;')
          .replace(
            '#include <color_fragment>',
            `#include <color_fragment>
            diffuseColor.a *= 1.0 - smoothstep(${fadeStart.toFixed(1)}, ${fadeEnd.toFixed(1)}, vMistR);`,
          );
      };
      colorMat.customProgramCacheKey = () => `mist-fade-${li}`;
      const depthMat = new THREE.MeshBasicMaterial({ colorWrite: false, transparent: true });
      const depthMesh = new THREE.InstancedMesh(boxGeo, depthMat, mats.length);
      const colorMesh = new THREE.InstancedMesh(boxGeo, colorMat, mats.length);
      mats.forEach((m, i) => {
        depthMesh.setMatrixAt(i, m);
        colorMesh.setMatrixAt(i, m);
        const tint = tints[i];
        colorMesh.setColorAt(i, this.tmpColor.setRGB(tint * tint, tint * (0.5 + tint * 0.5), 1));
      });
      for (const mesh of [depthMesh, colorMesh]) {
        mesh.instanceMatrix.needsUpdate = true;
        mesh.frustumCulled = false;
        mesh.castShadow = false;
        mesh.receiveShadow = false;
      }
      depthMesh.renderOrder = 2 + li * 2;
      colorMesh.renderOrder = 3 + li * 2;
      // Shared geometry is disposed once via engineDisposables; count the two batches by hand
      layer.add(depthMesh, colorMesh);

      this.engineDisposables.push(colorMat, depthMat, depthMesh, colorMesh);
      scene.add(layer);
      this.underMistLayers.push(layer);
      this.mistMaterials.push(colorMat);
    });
  }

  private buildSnowSparkles(scene: THREE.Scene, ultra: boolean): void {
    const count = ultra ? 460 : 170;
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      positions[i * 3] = (Math.random() - 0.5) * 64;
      positions[i * 3 + 1] = Math.random() * 40 - 10;
      positions[i * 3 + 2] = (Math.random() - 0.5) * 64;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const mat = new THREE.PointsMaterial({
      color: 0xfff7ff,
      size: ultra ? 0.2 : 0.26,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
    });
    const points = new THREE.Points(geo, mat);
    points.name = 'snow-sparkles';
    points.frustumCulled = false;
    this.snowPoints = this.addFx(scene, points);
  }

  private buildWaterFx(scene: THREE.Scene, island: IslandSpec, ultra: boolean): void {
    // Falling droplets that carry each cliff-ledge waterfall all the way down into the cloud sea
    const perFall = ultra ? 120 : 48;
    const falls = island.waterfalls;
    const positions = new Float32Array(perFall * falls.length * 3);
    const seaY = MIST_Y[0] + 1.5;
    this.waterfallMeta = [];
    falls.forEach((wf, f) => {
      for (let i = 0; i < perFall; i++) {
        const idx = (f * perFall + i) * 3;
        positions[idx] = wf.topPos.x + (Math.random() - 0.5) * wf.width;
        positions[idx + 1] = THREE.MathUtils.lerp(wf.topPos.y, seaY, Math.random());
        positions[idx + 2] = wf.topPos.z + (Math.random() - 0.5) * wf.width;
        this.waterfallMeta.push({ fall: f, speed: 0.8 + Math.random() * 0.5 });
      }
    });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const mat = new THREE.PointsMaterial({
      color: 0xf2fbff,
      size: 0.24,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
    });
    const points = new THREE.Points(geo, mat);
    points.name = 'waterfall-droplets';
    points.frustumCulled = false;
    this.waterfallPoints = this.addFx(scene, points);

    // Animated splash rings on every cascade step and where the cascade meets the lagoon
    const t = 0.1;
    const ringParts = [
      new THREE.BoxGeometry(1, 0.06, t).translate(0, 0, 0.5 - t / 2),
      new THREE.BoxGeometry(1, 0.06, t).translate(0, 0, -0.5 + t / 2),
      new THREE.BoxGeometry(t, 0.06, 1 - t * 2).translate(0.5 - t / 2, 0, 0),
      new THREE.BoxGeometry(t, 0.06, 1 - t * 2).translate(-0.5 + t / 2, 0, 0),
    ];
    const ringGeo = mergeGeometries(ringParts, false) ?? ringParts[0].clone();
    for (const p of ringParts) p.dispose();
    const ringMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.78, depthWrite: false });
    const rings = new THREE.InstancedMesh(ringGeo, ringMat, island.fx.splashRings.length * 2);
    rings.name = 'splash-rings';
    rings.frustumCulled = false;
    this.splashRings = this.addFx(scene, rings);
  }

  private buildParticleSystems(scene: THREE.Scene, island: FrostcrystalIslandSpec, ultra: boolean): void {
    // Pass 5B Dripping Pixels share this pool (0 new batches): a little extra headroom, same single draw
    this.particleCapacity = ultra ? 760 : 340;
    const geo = new THREE.BoxGeometry(1, 1, 1);
    const mat = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
    // v3.0 Pillar 3: emote hearts, emote stars and the Snow-Dome fireflies are an immediate-mode tail
    // on this same InstancedMesh (2 draw batches reclaimed, nothing new added).
    const mesh = new THREE.InstancedMesh(geo, mat, this.particleCapacity + PARTICLE_TAIL);
    mesh.name = 'voxel-particles';
    mesh.count = 0;
    mesh.frustumCulled = false;
    mesh.setColorAt(0, this.tmpColor.set(0xffffff));
    this.particleMesh = this.addFx(scene, mesh);

    const k = ultra ? 1 : 0.55;
    const night = (): boolean => this.skyMode === 'aurora';
    const rnd = (a: number, b: number): number => a + Math.random() * (b - a);
    const fx = island.fx;
    this.fireflyHome = { center: fx.fireflyCenter, radius: fx.fireflyRadius };
    const seaY = MIST_Y[0] + 2.4;

    this.emitters = [
      // Lazy voxel smoke wisps curling from the cabin's stone chimney
      {
        rate: 2.3 * k,
        acc: 0,
        emit: () =>
          this.spawnParticle(
            fx.chimneySmoke.x + rnd(-0.14, 0.14), fx.chimneySmoke.y, fx.chimneySmoke.z + rnd(-0.14, 0.14),
            rnd(0.1, 0.3), rnd(0.5, 0.78), rnd(-0.1, 0.06),
            rnd(4, 5.6), rnd(0.24, 0.36),
            night() ? (Math.random() > 0.5 ? 0x8e85b6 : 0x7a71a3) : (Math.random() > 0.5 ? 0xf6f3fb : 0xe3ddf0),
            -0.03, 0.22, 1.5,
          ),
      },
      // Rising orange spark motes above the forge chimney
      {
        rate: 5 * k,
        acc: 0,
        emit: () =>
          this.spawnParticle(
            fx.forgeSparks.x + rnd(-0.22, 0.22), fx.forgeSparks.y, fx.forgeSparks.z + rnd(-0.22, 0.22),
            rnd(-0.3, 0.3), rnd(1.2, 2.3), rnd(-0.3, 0.3),
            rnd(1.2, 2.1), rnd(0.07, 0.12),
            [0xffb347, 0xff7a2e, 0xffe08a][Math.floor(Math.random() * 3)],
            0.15, 0.5, 0,
            'forge-ember',
          ),
      },
      // v3.0 Pillar 3 living Forge: each time the hearth breathes in, a puff of long-lived embers
      // climbs out of the chimney and drifts off on the wind (same pooled particles, 0 batches)
      {
        rate: 9 * k,
        acc: 0,
        enabled: () => this.forgeGlow > 0.62,
        emit: () =>
          this.spawnParticle(
            fx.forgeSparks.x + rnd(-0.18, 0.18), fx.forgeSparks.y + rnd(0, 0.3), fx.forgeSparks.z + rnd(-0.18, 0.18),
            rnd(0.05, 0.6), rnd(1.6, 2.9), rnd(-0.25, 0.25),
            rnd(2.0, 3.1), rnd(0.06, 0.1),
            [0xff5a1f, 0xff9a3c, 0xffd166, 0xfff0b8][Math.floor(Math.random() * 4)],
            -0.12, 0.35, -0.5,
            'forge-ember',
          ),
      },
      // Steam off the hot cocoa cart
      {
        rate: 1.5 * k,
        acc: 0,
        emit: () =>
          this.spawnParticle(
            fx.cocoaSteam.x + rnd(-0.3, 0.3), fx.cocoaSteam.y, fx.cocoaSteam.z + rnd(-0.12, 0.12),
            rnd(-0.05, 0.05), rnd(0.3, 0.45), rnd(-0.05, 0.05),
            rnd(1.5, 2.2), rnd(0.09, 0.14),
            night() ? 0xb9b0dc : 0xffffff,
            0, 0.3, 0.9,
          ),
      },
      // v3.0 Pillar 3 living Snow-Dome: the fireflies themselves now swirl as a golden-teal vortex
      // (drawn in updateEmotes); this emitter just leaves a fading glitter trail behind them
      {
        rate: 3.2 * k,
        acc: 0,
        emit: () => {
          const i = Math.floor(Math.random() * FIREFLY_COUNT);
          const p = domeFirefly(i, this.elapsed, fx.fireflyCenter, fx.fireflyRadius, this.tmpVec);
          this.spawnParticle(
            p.x, p.y, p.z,
            rnd(-0.05, 0.05), rnd(-0.1, 0.02), rnd(-0.05, 0.05),
            rnd(0.9, 1.5), rnd(0.035, 0.055),
            i % 2 ? FIREFLY_TEAL : FIREFLY_GOLD,
            0, 0, -0.6,
          );
        },
      },
      // Cascade step splashes
      {
        rate: 7 * k,
        acc: 0,
        emit: () => {
          const p = fx.splashRings[Math.floor(Math.random() * fx.splashRings.length)];
          this.spawnParticle(
            p.x + rnd(-0.35, 0.35), p.y + 0.05, p.z + rnd(-0.2, 0.2),
            rnd(-0.5, 0.5), rnd(1.1, 1.9), rnd(-0.2, 0.6),
            rnd(0.4, 0.6), rnd(0.06, 0.09),
            night() ? 0xc9c2f2 : 0xffffff,
            5.5, 0, 0,
          );
        },
      },
      // Celebration sparkles around the freed 5/5 Frostcrystal Crown
      {
        rate: 8 * k,
        acc: 0,
        enabled: () => this.vaultOpen > 0.6,
        emit: () => {
          const a = Math.random() * Math.PI * 2;
          const c = island.crownGroup.position;
          this.spawnParticle(
            c.x + Math.cos(a) * rnd(0.8, 2), c.y + rnd(-0.4, 1.6), c.z + Math.sin(a) * rnd(0.8, 2),
            0, rnd(0.25, 0.6), 0,
            rnd(1, 1.6), rnd(0.08, 0.14),
            [0xffd45e, 0xff9cc8, 0xffffff, 0xc9a6ff][Math.floor(Math.random() * 4)],
            0, 0, 0,
          );
        },
      },
    ];
    // Awakened stations: gentle warm-gold sparkle motes drifting up through the landmark
    island.progression.stations.forEach((st, idx) => {
      this.emitters.push({
        rate: 2.6 * k,
        acc: 0,
        enabled: () => this.veilShown[idx] < 0.35,
        emit: () => {
          const a = Math.random() * Math.PI * 2;
          const r = Math.sqrt(Math.random());
          this.spawnParticle(
            st.base.x + Math.cos(a) * r * st.extent.x * 0.62,
            st.base.y + rnd(0.6, Math.min(5.5, st.extent.y * 0.55)),
            st.base.z + Math.sin(a) * r * st.extent.z * 0.62,
            rnd(-0.08, 0.08), rnd(0.45, 0.95), rnd(-0.08, 0.08),
            rnd(1.7, 2.6), rnd(0.07, 0.12),
            [0xffd45e, 0xffe9a8, 0xffb86b][Math.floor(Math.random() * 3)],
            -0.04, 0.1, 0,
          );
        },
      });
    });
    this.buildDrippingPixelEmitters(island, k);
    // Luminous swirling mist where each cliff-ledge waterfall frays out and where it meets the cloud sea
    for (const wf of island.waterfalls) {
      this.emitters.push({
        rate: 3 * k,
        acc: 0,
        emit: () =>
          this.spawnParticle(
            wf.bottomPos.x + rnd(-0.8, 0.8), wf.bottomPos.y + rnd(-1, 1.5), wf.bottomPos.z + rnd(-0.8, 0.8),
            rnd(-0.35, 0.35), rnd(-0.5, 0.1), rnd(-0.35, 0.35),
            rnd(1.8, 2.6), rnd(0.2, 0.34),
            night() ? 0xa99de6 : 0xffffff,
            0.4, 0.4, 1.2,
          ),
      });
      this.emitters.push({
        rate: 4.5 * k,
        acc: 0,
        emit: () =>
          this.spawnParticle(
            wf.bottomPos.x + rnd(-1.6, 1.6), seaY + rnd(-0.6, 0.6), wf.bottomPos.z + rnd(-1.6, 1.6),
            rnd(-0.7, 0.7), rnd(0.25, 0.8), rnd(-0.7, 0.7),
            rnd(2.4, 3.6), rnd(0.5, 0.85),
            night() ? 0x9d8fe0 : 0xffffff,
            -0.02, 0.35, 1.3,
          ),
      });
    }
  }

  /**
   * Pass 5B — Dripping Pixels on the 5-Span Bridge & Crown Vault (0 new draw batches: every droplet
   * is one more instance in the pooled voxel-particle InstancedMesh, crisp square pixels).
   *  - Ghost spans (unbuilt): icy-cyan + lavender droplets bead under the deck and drip down like melting stardust.
   *  - Built spans (earned): warm gold + rainbow-prism sparkles drift up off the deck and cascade off the underside.
   *  - Crown Vault: a continuous gold/amethyst pixel shower off the Vault ring, bursting brighter at 5/5.
   */
  private buildDrippingPixelEmitters(island: FrostcrystalIslandSpec, k: number): void {
    const P = island.progression;
    const rnd = (a: number, b: number): number => a + Math.random() * (b - a);
    const pick = (list: readonly number[]): number => list[Math.floor(Math.random() * list.length)];
    const night = (): boolean => this.skyMode === 'aurora';
    const anchors = P.spanAnchors;
    const alongZ = anchors.length > 1 && Math.abs(anchors[1].z - anchors[0].z) > Math.abs(anchors[1].x - anchors[0].x);
    const spanHalf = anchors.length > 1
      ? Math.hypot(anchors[1].x - anchors[0].x, anchors[1].z - anchors[0].z) * 0.46
      : 4.1;
    const halfX = alongZ ? 0.85 : spanHalf;
    const halfZ = alongZ ? spanHalf : 0.45;
    const ICE_NIGHT = [0x9be7ff, 0xc4b5fd, 0xe0f2fe, 0xd8b4fe, 0xa5f3fc];
    const ICE_DAY = [0x38bdf8, 0x8b5cf6, 0x60a5fa, 0xa78bfa, 0x22d3ee];
    const PRISM = [0xffd45e, 0xffe9a8, 0xffb86b, 0xff9cc8, 0xc9a6ff, 0x8be9ff, 0x9ff5c4];
    anchors.forEach((anchor, i) => {
      const ghost = (): boolean => this.spanShown[i] < 0.5;
      // Ghost span: droplets bead along the underside and fall, accelerating, into the clouds
      this.emitters.push({
        rate: 6.5 * k,
        acc: 0,
        enabled: ghost,
        emit: () =>
          this.spawnParticle(
            anchor.x + rnd(-halfX, halfX), anchor.y - rnd(0.25, 0.55), anchor.z + rnd(-halfZ, halfZ),
            rnd(-0.03, 0.03), -rnd(0.05, 0.3), rnd(-0.03, 0.03),
            rnd(1.8, 2.8), rnd(0.11, 0.17),
            pick(night() ? ICE_NIGHT : ICE_DAY),
            1.15, 0.15, -0.35,
            'ghost-drip',
          ),
      });
      // Built span: golden / prism sparkles drifting up off the deck…
      this.emitters.push({
        rate: 3.4 * k,
        acc: 0,
        enabled: () => !ghost(),
        emit: () =>
          this.spawnParticle(
            anchor.x + rnd(-halfX, halfX), anchor.y + rnd(0.05, 0.4), anchor.z + rnd(-halfZ, halfZ),
            rnd(-0.06, 0.06), rnd(0.35, 0.75), rnd(-0.06, 0.06),
            rnd(1.4, 2.3), rnd(0.09, 0.14),
            Math.random() < 0.35 ? P.spanColors[i] ?? 0xffd45e : pick(PRISM),
            -0.05, 0.2, -0.2,
            'span-sparkle',
          ),
      });
      // …and cascading gently off the underside of the arch
      this.emitters.push({
        rate: 3 * k,
        acc: 0,
        enabled: () => !ghost(),
        emit: () =>
          this.spawnParticle(
            anchor.x + rnd(-halfX, halfX), anchor.y - rnd(0.35, 0.6), anchor.z + rnd(-halfZ, halfZ),
            rnd(-0.04, 0.04), -rnd(0.1, 0.3), rnd(-0.04, 0.04),
            rnd(1.6, 2.4), rnd(0.1, 0.15),
            pick(PRISM),
            0.7, 0.2, -0.3,
            'span-sparkle',
          ),
      });
    });
    // Crown Vault: a gold / amethyst pixel shower dripping off the ring (always on, brighter once open)
    const V = P.vault;
    const VAULT_LOCKED = [0xffd45e, 0xc084fc, 0xa78bfa, 0xfde68a, 0xe9d5ff];
    const VAULT_OPEN = [0xffd45e, 0xfff3c4, 0xff9cc8, 0xc9a6ff, 0xffffff, 0x8be9ff];
    const vaultDrip = (open: boolean) => () => {
      const a = Math.random() * Math.PI * 2;
      const r = V.domeRadius * rnd(0.86, 1.04);
      this.spawnParticle(
        V.center.x + Math.cos(a) * r, V.center.y + rnd(0.2, open ? 1.2 : 0.6), V.center.z + Math.sin(a) * r,
        Math.cos(a) * rnd(0.02, open ? 0.35 : 0.12), open ? rnd(-0.1, 0.5) : -rnd(0.05, 0.25), Math.sin(a) * rnd(0.02, open ? 0.35 : 0.12),
        rnd(1.8, 2.8), open ? rnd(0.13, 0.2) : rnd(0.1, 0.15),
        pick(open ? VAULT_OPEN : VAULT_LOCKED),
        open ? 0.55 : 0.95, 0.15, -0.3,
        'vault-shower',
      );
    };
    this.emitters.push({ rate: 7 * k, acc: 0, emit: vaultDrip(false), enabled: () => this.vaultOpen <= 0.6 });
    this.emitters.push({ rate: 15 * k, acc: 0, emit: vaultDrip(true), enabled: () => this.vaultOpen > 0.6 });
  }

  private spawnParticle(
    x: number, y: number, z: number,
    vx: number, vy: number, vz: number,
    life: number, size: number, color: number,
    gravity: number, drag: number, grow: number,
    kind?: ParticleKind,
  ): void {
    if (!this.particleMesh || this.particles.length >= this.particleCapacity) return;
    this.particles.push({ x, y, z, vx, vy, vz, life: 0, maxLife: life, size, grow, gravity, drag, color, kind });
  }

  private spawnEmotes(at: THREE.Vector3, hearts: number, stars: number, scale = 1): void {
    const push = (list: EmoteSprite[], n: number): void => {
      for (let i = 0; i < n && list.length < 28; i++) {
        list.push({
          x: at.x + (Math.random() - 0.5) * 1.3 * scale,
          y: at.y + Math.random() * 0.5 * scale,
          z: at.z + (Math.random() - 0.5) * 1.3 * scale,
          vy: (1.1 + Math.random() * 0.8) * Math.sqrt(scale),
          life: -i * 0.07,
          maxLife: 1.5 + Math.random() * 0.5,
          phase: Math.random() * Math.PI * 2,
          size: (0.8 + Math.random() * 0.5) * scale,
        });
      }
    };
    push(this.hearts, hearts);
    push(this.stars, stars);
  }

  // =========================================================================
  // PASS 5A — BRIDGE TO COMPLETION, CROWN VAULT, DORMANT/AWAKENED STATIONS, STATION PINS
  // =========================================================================
  private buildStationPins(): void {
    this.pinLayer = new StationPinLayer(this.container, (arenaIndex) => {
      // Exactly the same as tapping the 3D building itself
      this.callbacks.onSelectLandmark(arenaIndex);
    });
    this.pinLayer.setStates(this.progression.stations);
    this.refreshPinVisibility();
    if (typeof document !== 'undefined' && document.fonts?.ready) {
      void document.fonts.ready.then(() => {
        if (!this.disposed) this.pinLayer?.invalidateSizes();
      });
    }
  }

  /** Station Pins only float over the calm Hub (applied immediately, even while the render loop is paused). */
  private refreshPinVisibility(): void {
    if (!this.pinLayer) return;
    const show = shouldShowStationPins({
      tier: this.activeTier,
      focusMode: this.focusModeHidden,
      buildMode: this.buildMode,
      overlayOpen: this.loop.isPaused(),
      celebrating: this.isCelebrating(),
      revealOpen: this.vaultRevealOpen,
    });
    this.pinLayer.setHidden(!show || this.gear !== 'gods-eye' || !!this.ignition);
  }

  /** v2.5 Wave B: hide Station Pins while the Vault reveal card is visible (idempotent; applies immediately). */
  public setVaultRevealOpen(open: boolean): void {
    if (this.vaultRevealOpen === open) return;
    this.vaultRevealOpen = open;
    this.refreshPinVisibility();
  }

  public isVaultRevealOpen(): boolean {
    return this.vaultRevealOpen;
  }

  private updateStationPins(camera: THREE.PerspectiveCamera, island: FrostcrystalIslandSpec): void {
    const layer = this.pinLayer;
    if (!layer || layer.isHidden()) return;
    const { w, h } = this.viewportSize();
    const anchors = island.progression.stations.map((st) => {
      const v = this.tmpVec.copy(st.gem).setY(st.gem.y + 0.9).project(camera);
      return {
        arenaIndex: st.arenaIndex,
        x: (v.x * 0.5 + 0.5) * w,
        y: (-v.y * 0.5 + 0.5) * h,
        onScreen: v.z >= -1 && v.z <= 1 && Math.abs(v.x) < 1.04 && Math.abs(v.y) < 1.04,
      };
    });
    // Pins also keep clear of the Crown Vault itself (it is the prize: never label over it)
    const obstacles: StationPinObstacle[] = [];
    // The Golden Sky-Beacon rises out of the NEXT pin only: every other pin steps off its column
    const nextIdx = this.progression.nextArenaIndex;
    const nextStation = nextIdx === null ? undefined : island.progression.stations.find((st) => st.arenaIndex === nextIdx);
    const nextAnchor = nextIdx === null ? undefined : anchors.find((a) => a.arenaIndex === nextIdx);
    if (nextStation && nextAnchor?.onScreen) {
      const tip = this.tmpVec.copy(nextStation.gem).setY(nextStation.gem.y + island.progression.beaconHeight * 0.72).project(camera);
      const tipY = (-tip.y * 0.5 + 0.5) * h;
      obstacles.push({ left: nextAnchor.x - 9, right: nextAnchor.x + 9, top: Math.min(tipY, nextAnchor.y), bottom: nextAnchor.y, ignoreFor: nextStation.arenaIndex });
    }
    const V = island.progression.vault;
    const reach = V.domeRadius + 0.75;
    let left = Infinity;
    let right = -Infinity;
    let top = Infinity;
    let bottom = -Infinity;
    let vaultInView = true;
    for (const [dx, dy] of [[-reach, 0], [reach, 0], [0, V.crownOpenY - V.center.y + 1.1], [0, -3.4]] as [number, number][]) {
      const v = this.tmpVec.set(V.center.x + dx, V.center.y + dy, V.center.z).project(camera);
      if (v.z < -1 || v.z > 1) vaultInView = false;
      const sx = (v.x * 0.5 + 0.5) * w;
      const sy = (-v.y * 0.5 + 0.5) * h;
      left = Math.min(left, sx);
      right = Math.max(right, sx);
      top = Math.min(top, sy);
      bottom = Math.max(bottom, sy);
    }
    if (vaultInView && right > 0 && left < w && bottom > 0 && top < h) obstacles.push({ left, top, right, bottom });
    // 5/5: the Top HUD's crown banner hangs below the pin safe line — measured twice a second, never per frame
    if (this.progression.vaultUnlocked) {
      if (this.elapsed - this.crownBannerCheckedAt > 0.5 || this.elapsed < this.crownBannerCheckedAt) {
        this.crownBannerCheckedAt = this.elapsed;
        const banner = document.querySelector<HTMLElement>(CROWN_BANNER_SELECTOR);
        const r = banner?.getBoundingClientRect();
        const origin = this.container.getBoundingClientRect();
        this.crownBannerRect =
          r && r.width > 0 && r.height > 0
            ? { left: r.left - origin.left, top: r.top - origin.top, right: r.right - origin.left, bottom: r.bottom - origin.top }
            : null;
      }
      if (this.crownBannerRect) obstacles.push(this.crownBannerRect);
    } else {
      this.crownBannerRect = null;
      this.crownBannerCheckedAt = -Infinity;
    }
    // Pass 5B: the 1-line Pip Bridge-Span nudge above the dock (measured twice a second, never per frame)
    if (this.elapsed - this.pipNudgeCheckedAt > 0.5 || this.elapsed < this.pipNudgeCheckedAt) {
      this.pipNudgeCheckedAt = this.elapsed;
      const nudge = this.prompt?.matches('.gate-wait:not([hidden])') ? this.prompt
        : document.querySelector<HTMLElement>(PIP_NUDGE_SELECTOR);
      const r = nudge?.getBoundingClientRect();
      const origin = this.container.getBoundingClientRect();
      this.pipNudgeRect =
        r && r.width > 0 && r.height > 0
          ? { left: r.left - origin.left - 6, top: r.top - origin.top - 6, right: r.right - origin.left + 6, bottom: r.bottom - origin.top + 6 }
          : null;
    }
    if (this.pipNudgeRect) obstacles.push(this.pipNudgeRect);
    layer.layout(anchors, w, h, obstacles);
  }

  /** Pushes the current ProgressionState into the scene: instant on boot, animated on the live Hub. */
  private applyProgression(): void {
    this.pinLayer?.setStates(this.progression.stations);
    this.refreshPinVisibility();
    if (!this.island) return;
    const p = this.progression;
    const boot = !this.progressionBooted;
    this.progressionBooted = true;
    const paused = this.loop.isPaused();
    for (let i = 0; i < BRIDGE_SPAN_COUNT; i++) {
      if (!p.spans[i]) {
        // Not earned (or a weekly reset): straight back to a ghost span and a frosted station
        this.spanShown[i] = 0;
        this.spanAnim[i] = -1;
        this.heldSpans.delete(i);
        if (boot) this.veilShown[i] = 1;
      } else if (boot) {
        this.spanShown[i] = 1;
        this.spanAnim[i] = -1;
        this.veilShown[i] = 0;
      } else if (this.spanShown[i] < 1 && this.spanAnim[i] < 0 && !this.heldSpans.has(i)) {
        // Newly earned: snap in live — or wait behind the overlay so the lock-in is actually seen
        if (paused) this.heldSpans.add(i);
        else this.spanAnim[i] = 0;
      }
    }
    if (boot) {
      this.vaultOpen = p.vaultUnlocked ? 1 : 0;
      this.vaultWasOpen = p.vaultUnlocked;
      this.bridgeGlow = this.vaultOpen;
      for (let i = 0; i < BRIDGE_SPAN_COUNT; i++) this.beaconShown[i] = p.nextArenaIndex === i + 1 ? 1 : 0;
    }
    this.applyProgressionPalette();
    this.writeProgressionUniforms(this.elapsed);
  }

  /** Day needs deeper frost tints to read against the bright sky; Aurora lets pale light glow. */
  private applyProgressionPalette(): void {
    const P = this.island?.progression;
    if (!P) return;
    const day = this.skyMode === 'day';
    const parts = P.uniforms.parts.value;
    const tint = (index: number, hex: number): void => {
      const c = this.tmpColor.setHex(hex);
      const v = parts[index];
      v.x = c.r;
      v.y = c.g;
      v.z = c.b;
    };
    for (let i = 0; i < BRIDGE_SPAN_COUNT; i++) {
      tint(P.parts.ghost[i], day ? 0x7d86f2 : 0xbcd4ff);
      tint(P.parts.veil[i], day ? 0xa9d2ff : 0xcfe2ff);
      tint(P.parts.halo[i], day ? 0xffb347 : 0xffc56b);
      tint(P.parts.beacon[i], day ? 0xffa514 : 0xffd66b);
    }
    tint(P.parts.vaultDome, day ? 0xb9a2ff : 0xd9ccff);
    tint(P.parts.vaultLock, 0xffcf5c);
  }

  /** Writes span scales + every FX part alpha from the eased display state. */
  private writeProgressionUniforms(elapsed: number): void {
    const P = this.island?.progression;
    if (!P) return;
    const day = this.skyMode === 'day';
    const parts = P.uniforms.parts.value;
    for (let i = 0; i < BRIDGE_SPAN_COUNT; i++) {
      P.uniforms.spanPop.value[i] = this.spanShown[i];
      const ghost = 1 - Math.min(1, this.spanShown[i] * 1.5);
      parts[P.parts.ghost[i]].w = (day ? 0.92 : 0.62) * ghost * (0.86 + 0.14 * Math.sin(elapsed * 1.7 + i * 0.9));
      parts[P.parts.veil[i]].w = (day ? 0.8 : 0.4) * this.veilShown[i];
      parts[P.parts.halo[i]].w = (day ? 0.5 : 0.42) * (1 - this.veilShown[i]) * (0.82 + 0.18 * Math.sin(elapsed * 2.1 + i));
      parts[P.parts.beacon[i]].w = (day ? 1 : 0.82) * this.beaconShown[i] * (0.86 + 0.14 * Math.sin(elapsed * 1.6));
    }
    P.uniforms.open.value = this.vaultOpen;
    parts[P.parts.vaultDome].w = (day ? 0.72 : 0.6) * (1 - Math.min(1, this.vaultOpen * 1.6));
    const lock = 0.97 * (1 - Math.min(1, this.vaultOpen * 2.6));
    parts[P.parts.vaultLock].w = lock;
    parts[P.parts.vaultKeyhole].w = lock;
    // Daylight already lifts the crystal: a full-strength surge would bleach the rainbow to white
    P.uniforms.bridgeGlow.value = this.bridgeGlow * (day ? 0.45 : 1);
  }

  private updateProgression(dt: number, elapsed: number): void {
    const island = this.island;
    if (!island) return;
    const p = this.progression;
    const P = island.progression;
    const live = !this.loop.isPaused();
    const approach = (v: number, goal: number, step: number): number =>
      goal > v ? Math.min(goal, v + step) : Math.max(goal, v - step);

    // Spans earned behind an overlay start snapping in once the Hub is live — unless a Star Shard is on its way
    if (live && this.heldSpans.size > 0) {
      for (const i of [...this.heldSpans]) {
        if (this.celebration?.span === i || this.celebrationQueue.includes(i + 1)) continue;
        this.heldSpans.delete(i);
        if (p.spans[i]) this.spanAnim[i] = 0;
      }
    }

    for (let i = 0; i < BRIDGE_SPAN_COUNT; i++) {
      if (this.spanAnim[i] >= 0) {
        this.spanAnim[i] += dt;
        const t = Math.min(1, this.spanAnim[i] / SPAN_SNAP_S);
        this.spanShown[i] = t >= 1 ? 1 : Math.max(0.02, easeOutBack(t));
        if (t >= 1) this.spanAnim[i] = -1;
      }
      island.walkMap.solid[i] = p.spans[i] && this.spanShown[i] >= 1 && this.spanAnim[i] < 0;
      // A station wakes the moment its Star is shown: live, or as its lock-in cinematic begins
      const awake = p.spans[i] && (!this.heldSpans.has(i) || this.celebration?.span === i);
      const before = this.veilShown[i];
      this.veilShown[i] = approach(before, awake ? 0 : 1, dt / 0.7);
      if (live && awake && before >= 0.999 && this.veilShown[i] < before) this.burstStationAwake(i);
      this.beaconShown[i] = approach(this.beaconShown[i], p.nextArenaIndex === i + 1 ? 1 : 0, dt / 0.6);
    }

    // The Vault opens only once all five spans are physically solid
    const allSolid = p.vaultUnlocked && this.heldSpans.size === 0 && this.spanShown.every((v, i) => v >= 1 && this.spanAnim[i] < 0);
    this.vaultOpen = approach(this.vaultOpen, allSolid ? 1 : 0, dt / (allSolid ? 1.15 : 0.4));
    if (allSolid && !this.vaultWasOpen) {
      this.vaultWasOpen = true;
      if (live) this.burstVaultOpen();
    }
    if (!p.vaultUnlocked) this.vaultWasOpen = false;
    this.bridgeGlow = approach(this.bridgeGlow, allSolid ? 1 : 0, dt / 0.9);
    this.crownSpinBoost = Math.max(0, this.crownSpinBoost - dt);

    // Frostcrystal Crown: sealed and small under the dome, then it rises, grows and spins free
    const e = this.vaultOpen * this.vaultOpen * (3 - 2 * this.vaultOpen);
    const crown = island.crownGroup;
    crown.position.y =
      THREE.MathUtils.lerp(P.vault.crownLockedY, P.vault.crownOpenY, e) +
      Math.sin(elapsed * 2.2) * THREE.MathUtils.lerp(0.06, 0.3, e);
    crown.scale.setScalar(THREE.MathUtils.lerp(P.vault.crownLockedScale, 1, e));
    crown.rotation.y += dt * (THREE.MathUtils.lerp(0.22, 0.85, e) + this.crownSpinBoost * 7);

    // Next-quest gem breathes warmly so the eye lands on it even without the beacon in frame
    if (p.nextArenaIndex !== null) {
      const lm = island.landmarks.find((l) => l.arenaIndex === p.nextArenaIndex);
      if (lm) {
        (lm.spireEmissiveMeshRef.material as THREE.MeshStandardMaterial).emissiveIntensity = 1.05 + 0.45 * Math.sin(elapsed * 2.6);
      }
    }

    this.writeProgressionUniforms(elapsed);
    this.updateCelebration(dt);
  }

  /** Frost veil shatters outward as a station wakes, with a puff of warm gold motes. */
  private burstStationAwake(stationIdx: number): void {
    const st = this.island?.progression.stations[stationIdx];
    if (!st) return;
    const rnd = (lo: number, hi: number): number => lo + Math.random() * (hi - lo);
    for (let i = 0; i < 30; i++) {
      const a = Math.random() * Math.PI * 2;
      const up = rnd(0.15, 0.9);
      const frost = i % 3 !== 0;
      this.spawnParticle(
        st.base.x + Math.cos(a) * st.extent.x * 0.8,
        st.base.y + up * Math.min(6, st.extent.y * 0.7),
        st.base.z + Math.sin(a) * st.extent.z * 0.8,
        Math.cos(a) * rnd(1.2, 3), rnd(0.6, 2.6), Math.sin(a) * rnd(1.2, 3),
        rnd(0.8, 1.4), frost ? rnd(0.12, 0.2) : rnd(0.08, 0.13),
        frost ? (i % 2 === 0 ? 0xe6f4ff : 0xbfe0ff) : 0xffd45e,
        frost ? 3.5 : -0.3, 0.6, 0,
      );
    }
    this.spawnEmotes(this.tmpVec.copy(st.gem), 0, 3);
  }

  /** The crystal dome and gold lock burst apart in a shower of prism shards. */
  private burstVaultOpen(): void {
    const P = this.island?.progression;
    if (!P) return;
    const c = P.vault.center;
    const rnd = (lo: number, hi: number): number => lo + Math.random() * (hi - lo);
    const prism = [0xd9ccff, 0xffffff, 0xffd45e, 0xff9cc8, 0x9be7ff, 0xc9a6ff];
    for (let i = 0; i < 52; i++) {
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.random() * Math.PI * 0.5;
      const speed = rnd(2.2, 5.6);
      this.spawnParticle(
        c.x + Math.sin(phi) * Math.cos(theta) * P.vault.domeRadius,
        c.y + Math.cos(phi) * P.vault.domeHeight * 0.9,
        c.z + Math.sin(phi) * Math.sin(theta) * P.vault.domeRadius,
        Math.sin(phi) * Math.cos(theta) * speed, Math.cos(phi) * speed + 1.4, Math.sin(phi) * Math.sin(theta) * speed,
        rnd(1.1, 1.9), rnd(0.12, 0.22), prism[i % prism.length],
        5.5, 0.5, 0,
      );
    }
    this.spawnEmotes(this.tmpVec.set(c.x, P.vault.crownOpenY, c.z), 2, 6);
    this.callbacks.onVaultOpened?.();
  }

  /** Unlocked: a joyful sparkle fountain + crown twirl. Locked: a frosty shimmer and a look at what is missing. */
  private tapVault(): void {
    const P = this.island?.progression;
    if (!P) return;
    const c = P.vault.center;
    const rnd = (lo: number, hi: number): number => lo + Math.random() * (hi - lo);
    const open = this.progression.vaultUnlocked && this.vaultOpen > 0.85;
    if (open) {
      const prism = [0xffd45e, 0xff9cc8, 0xffffff, 0xc9a6ff, 0x9be7ff, 0x8ff0c8];
      for (let i = 0; i < 56; i++) {
        const a = Math.random() * Math.PI * 2;
        const spd = rnd(0.6, 2.8);
        this.spawnParticle(
          c.x, P.vault.crownOpenY - 0.2, c.z,
          Math.cos(a) * spd, rnd(3.4, 6.4), Math.sin(a) * spd,
          rnd(1.1, 1.8), rnd(0.1, 0.19), prism[i % prism.length],
          8, 0.25, 0,
        );
      }
      this.spawnEmotes(this.tmpVec.set(c.x, P.vault.crownOpenY + 0.6, c.z), 3, 6);
      this.crownSpinBoost = 1.3;
    } else {
      for (let i = 0; i < 16; i++) {
        const a = Math.random() * Math.PI * 2;
        this.spawnParticle(
          c.x + Math.cos(a) * P.vault.domeRadius, c.y + rnd(0.4, 2.8), c.z + Math.sin(a) * P.vault.domeRadius,
          Math.cos(a) * 0.5, rnd(0.2, 0.9), Math.sin(a) * 0.5,
          rnd(0.8, 1.3), rnd(0.09, 0.15), i % 2 === 0 ? 0xe6f4ff : 0xd9ccff,
          0.4, 0.4, 0,
        );
      }
      // Show her the bridge side-on so the missing spans are unmistakable
      const pose = this.computeBridgePose();
      if (pose && !this.exploring) this.glideCamera(pose.pos, pose.target);
    }
    this.callbacks.onTapVault?.(open, this.progression.builtCount);
  }

  /** Side-on view of the whole bridge + Vault, pulled back on narrow screens so nothing is cropped. */
  private computeBridgePose(): { pos: THREE.Vector3; target: THREE.Vector3 } | null {
    if (!this.island || !this.camera) return null;
    const P = this.island.progression;
    const target = P.cameraTarget.clone();
    const dir = P.cameraPos.clone().sub(target);
    const baseDist = dir.length();
    dir.normalize();
    const halfV = THREE.MathUtils.degToRad(this.adaptiveFov(this.camera.aspect) / 2);
    const halfH = Math.atan(Math.tan(halfV) * this.camera.aspect);
    const dist = Math.min(MAX_CAM_DISTANCE - 4, Math.max(baseDist, 14.5 / Math.tan(halfH)));
    return { pos: target.clone().addScaledVector(dir, dist), target };
  }

  private startNextCelebration(): void {
    if (this.celebration || this.celebrationQueue.length === 0 || this.loop.isPaused()) return;
    const arenaIndex = this.celebrationQueue.shift() as number;
    const span = arenaIndex - 1;
    if (this.activeTier === '2d-safe' || !this.island) {
      // 2D Safe mirror: the span tile flashes in under a firework pop
      this.fallbackSpanFlash[span] = 1.4;
      this.triggerFireworks();
      this.callbacks.onBridgeSpanLockIn?.(arenaIndex, this.progression.builtCount);
      this.startNextCelebration();
      return;
    }
    const P = this.island.progression;
    const from = P.stations[span].gem.clone();
    const to = P.spanAnchors[span].clone();
    const ctrl = from.clone().lerp(to, 0.5);
    ctrl.y = Math.max(from.y, to.y) + 5 + from.distanceTo(to) * 0.16;
    const finale = this.progression.vaultUnlocked && this.celebrationQueue.length === 0;
    this.setGear('bridge-cinematic');
    this.celebration = { arenaIndex, span, t: 0, landed: false, finale, from, ctrl, to };
    const pose = this.computeBridgePose();
    if (pose) this.glideCamera(pose.pos, pose.target);
    this.refreshPinVisibility();
  }

  private updateCelebration(dt: number): void {
    const c = this.celebration;
    if (!c || !this.island) return;
    const P = this.island.progression;
    const rnd = (lo: number, hi: number): number => lo + Math.random() * (hi - lo);
    c.t += dt;
    const u = (c.t - SHARD_LAUNCH_S) / SHARD_FLIGHT_S;
    if (u >= 0 && !c.landed) {
      const hue = P.spanColors[c.span];
      if (u < 1) {
        // Luminous Star Shard riding a high arc from the awakened station into its ghost span
        const k0 = (1 - u) * (1 - u);
        const k1 = 2 * (1 - u) * u;
        const k2 = u * u;
        const x = k0 * c.from.x + k1 * c.ctrl.x + k2 * c.to.x;
        const y = k0 * c.from.y + k1 * c.ctrl.y + k2 * c.to.y;
        const z = k0 * c.from.z + k1 * c.ctrl.z + k2 * c.to.z;
        this.spawnParticle(x, y, z, 0, 0, 0, 0.2, 0.46, 0xfff6c8, 0, 0, 0);
        this.spawnParticle(x, y, z, 0, 0, 0, 0.3, 0.3, 0xffd45e, 0, 0, 0);
        for (let i = 0; i < 2; i++) {
          this.spawnParticle(
            x + rnd(-0.15, 0.15), y + rnd(-0.15, 0.15), z + rnd(-0.15, 0.15),
            rnd(-0.5, 0.5), rnd(-0.2, 0.5), rnd(-0.5, 0.5),
            rnd(0.5, 0.9), rnd(0.1, 0.18), i === 0 ? hue : 0xffffff,
            1.4, 0.6, 0,
          );
        }
      } else {
        // Lock-in: the span snaps solid in a sparkle burst
        c.landed = true;
        this.heldSpans.delete(c.span);
        this.spanAnim[c.span] = 0;
        const burst = [hue, 0xffd45e, 0xffffff, 0xfff1b8];
        for (let i = 0; i < 38; i++) {
          const a = Math.random() * Math.PI * 2;
          const spd = rnd(1.2, 4.2);
          this.spawnParticle(
            c.to.x + rnd(-1, 1), c.to.y, c.to.z + rnd(-0.7, 0.7),
            Math.cos(a) * spd, rnd(1.8, 5), Math.sin(a) * spd * 0.7,
            rnd(0.8, 1.4), rnd(0.1, 0.2), burst[i % burst.length],
            7, 0.35, 0,
          );
        }
        this.spawnEmotes(this.tmpVec.copy(c.to).setY(c.to.y + 0.4), 0, 5);
        // v5.0: Station N's radial homework bridge materialises out of its astral outline at the same instant
        const deck = P.bridgeAnchors[c.span];
        if (deck) {
          for (let i = 0; i < 28; i++) {
            const a = Math.random() * Math.PI * 2;
            this.spawnParticle(
              deck.x + rnd(-2.6, 2.6), deck.y + rnd(0, 0.6), deck.z + rnd(-2.6, 2.6),
              Math.cos(a) * rnd(0.6, 2.4), rnd(1.6, 4.2), Math.sin(a) * rnd(0.6, 2.4),
              rnd(0.8, 1.3), rnd(0.1, 0.18), burst[i % burst.length],
              6, 0.35, 0,
            );
          }
          this.spawnEmotes(this.tmpVec.copy(deck).setY(deck.y + 0.5), 0, 4);
        }
        const shown = this.progression.spans.filter((b, i) => b && !this.heldSpans.has(i)).length;
        this.callbacks.onBridgeSpanLockIn?.(c.arenaIndex, shown);
      }
    }
    if (c.t >= (c.finale ? CELEBRATION_FINALE_S : CELEBRATION_S)) {
      this.celebration = null;
      if (this.celebrationQueue.length > 0) {
        this.startNextCelebration();
      } else {
        this.returnToHubView();
        this.refreshPinVisibility();
      }
    }
  }

  /** Lands every playing (and, unless `activeOnly`, queued) Star lock-in instantly. */
  private finishCelebrationsNow(activeOnly = false): void {
    const spans: number[] = [];
    if (this.celebration) spans.push(this.celebration.span);
    this.celebration = null;
    if (!activeOnly) {
      for (const a of this.celebrationQueue) spans.push(a - 1);
      this.celebrationQueue = [];
    }
    if (spans.length === 0) return;
    if (this.gear === 'bridge-cinematic') this.returnToHubView();
    for (const i of spans) {
      this.heldSpans.delete(i);
      if (this.progression.spans[i]) {
        this.spanShown[i] = 1;
        this.spanAnim[i] = -1;
        this.veilShown[i] = 0;
      }
    }
    this.writeProgressionUniforms(this.elapsed);
    this.refreshPinVisibility();
    this.loop.requestFrame();
  }

  private applySkyAppearance(): void {
    if (!this.scene) return;
    const isDay = this.skyMode === 'day';
    const pal = SKY[this.skyGrade];
    const fx = SKY_FX[this.skyGrade];
    this.scene.background = new THREE.Color(pal.fog);
    this.applyExploreFog();
    if (this.renderer) this.renderer.toneMappingExposure = pal.exposure;

    if (this.skyUniforms) {
      (this.skyUniforms.uZenith.value as THREE.Color).setHex(pal.zenith);
      (this.skyUniforms.uMid.value as THREE.Color).setHex(pal.mid);
      (this.skyUniforms.uHorizon.value as THREE.Color).setHex(pal.horizon);
      (this.skyUniforms.uBelow.value as THREE.Color).setHex(pal.below);
      // Warm sun bloom by day; a faint cool moon-glow at night so the aurora still owns the sky
      // (Golden Hour swells it into a low amber sun; Cozy Twilight keeps a last rosy ember of it)
      (this.skyUniforms.uSunGlow.value as THREE.Color).setRGB(fx.sunGlow[0], fx.sunGlow[1], fx.sunGlow[2]);
    }
    if (this.hemiLight) {
      this.hemiLight.color.setHex(pal.hemiSky);
      this.hemiLight.groundColor.setHex(pal.hemiGround);
      this.hemiLight.intensity = pal.hemiIntensity;
    }
    if (this.dirLight) {
      this.dirLight.color.setHex(pal.sun);
      this.dirLight.intensity = pal.sunIntensity;
    }
    if (this.rimLight) {
      this.rimLight.color.setHex(pal.rim);
      this.rimLight.intensity = pal.rimIntensity;
    }
    this.mistMaterials.forEach((mat, i) => {
      mat.color.setHex(pal.mistColor[i] ?? pal.mistColor[0]);
      mat.opacity = pal.mistOpacity[i] ?? pal.mistOpacity[0];
    });
    voxelSharedUniforms.uGlowScale.value = pal.glowScale;
    voxelSharedUniforms.uSkyTint.value.setHex(pal.skyTint);
    const overlay = this.rewards.eventOverlay ?? 'classic';
    if (overlay !== 'classic') {
      const tint = this.tmpColor.setHex(EVENT_LOOKS[overlay].tint);
      (this.skyUniforms?.uZenith.value as THREE.Color | undefined)?.lerp(tint, isDay ? 0.16 : 0.11);
      (this.skyUniforms?.uMid.value as THREE.Color | undefined)?.lerp(tint, 0.26);
      (this.skyUniforms?.uHorizon.value as THREE.Color | undefined)?.lerp(tint, 0.33);
      voxelSharedUniforms.uSkyTint.value.lerp(tint, 0.26);
    }

    voxelSharedUniforms.uCaustics.value = fx.caustics;
    if (this.auroraMesh) this.auroraMesh.visible = fx.aurora;
    if (this.starPoints) this.starPoints.visible = fx.stars;
    this.applyLightShafts();
    if (this.snowPoints) (this.snowPoints.material as THREE.PointsMaterial).opacity = isDay ? 0.85 : 0.7;
    if (this.waterfallPoints) {
      (this.waterfallPoints.material as THREE.PointsMaterial).color.setHex(isDay ? 0xf2fbff : 0xbfc4ff);
    }
    if (this.splashRings) {
      (this.splashRings.material as THREE.MeshBasicMaterial).color.setHex(isDay ? 0xffffff : 0xaeb0f5);
    }
    this.refreshLightLevels(0);
    this.applyProgressionPalette();
    this.writeProgressionUniforms(this.elapsed);
  }

  /**
   * v3.0 Pillar 3 — soft translucent light shafts on the one existing `sunbeams` mesh (0 new
   * batches): daytime sunbeams, honeyed Golden Hour god-rays, a faint rosy Twilight glow and mint
   * shafts falling out of the Aurora. In Auto the shafts deepen with every Star earned; at night
   * they only appear once the first Star is in, so the opening aurora sky stays as it always was.
   */
  private applyLightShafts(): void {
    const mesh = this.sunbeamMesh;
    if (!mesh) return;
    const fx = SKY_FX[this.skyGrade];
    const progress = Math.min(1, this.completedArenas.size / 5);
    const level = this.skyMood !== 'auto' ? 1 : this.skyMode === 'day' ? 1 + 0.35 * progress : progress;
    this.shaftOpacity = fx.shaftOpacity * level;
    const uniforms = (mesh.material as THREE.ShaderMaterial).uniforms;
    (uniforms.uColor.value as THREE.Color).setHex(fx.shaft);
    uniforms.uOpacity.value = this.shaftOpacity;
    mesh.visible = this.shaftOpacity > 0.001;
  }

  /** Point lights glow softly by day and carry the scene at night (hearth/forge flicker gently). */
  private refreshLightLevels(elapsed: number): void {
    if (!this.island) return;
    const isDay = this.skyMode === 'day';
    this.island.lights.forEach((spec, i) => {
      const base = isDay ? spec.day : spec.night;
      const flicker =
        spec.flicker > 0
          ? 1 + spec.flicker * (Math.sin(elapsed * 9.1 + i * 2.3) * 0.5 + Math.sin(elapsed * 14.7 + i) * 0.5) * 0.6
          : 1;
      // v3.0 Pillar 3 living Forge: the ember-coal light swells and ebbs with the hearth's breath
      const breath = spec.light === this.forgeLight ? 0.72 + 0.6 * this.forgeGlow : 1;
      spec.light.intensity = base * flicker * breath;
    });
    if (this.beaconLight) {
      this.beaconLight.color.setHex(this.readyCheckDone ? 0xfbbf24 : 0xf472b6);
      const base = isDay ? 5 : 34;
      this.beaconLight.intensity = base * (this.readyCheckDone ? 1.45 : 1);
    }
  }

  private applyProgressToScene(): void {
    if (!this.island) {
      // 2D Safe: the canvas reads the progression state directly every frame
      this.pinLayer?.setStates(this.progression.stations);
      return;
    }

    this.applyLightShafts(); // Auto · Progress: every Star deepens the light shafts
    // Landmark gems: starlight gold once mastered, warm rose-gold on the next quest,
    // a sleepy pale frost on every other unfinished station (the Launchpad keeps its own colours)
    for (const lm of this.island.landmarks) {
      const mat = lm.spireEmissiveMeshRef.material as THREE.MeshStandardMaterial;
      const station = this.progression.stations.find((st) => st.arenaIndex === lm.arenaIndex);
      const done = lm.arenaIndex === 0 ? this.readyCheckDone : station?.state === 'done';
      if (done) {
        mat.color.setHex(0xfbbf24);
        mat.emissive.setHex(0xfbbf24);
        mat.emissiveIntensity = 1.15;
      } else if (station?.state === 'next') {
        mat.color.setHex(0xffb48f);
        mat.emissive.setHex(0xff9a6b);
        mat.emissiveIntensity = 1.0;
      } else if (station) {
        mat.color.setHex(0xcfe4f7);
        mat.emissive.setHex(0x9fc4e8);
        mat.emissiveIntensity = 0.22;
      } else {
        mat.color.set(lm.color);
        mat.emissive.set(lm.color);
        mat.emissiveIntensity = 0.65;
      }
    }

    // Beacon beam intensity
    const beamMat = this.island.beaconBeamRef.material as THREE.MeshBasicMaterial;
    // While a station carries the Golden Sky-Beacon the plaza beam steps back, so only ONE
    // golden column asks for her attention
    const stationBeacon = this.progression.nextArenaIndex !== null;
    beamMat.opacity = this.readyCheckDone ? (stationBeacon ? 0.13 : 0.4) : stationBeacon ? 0.1 : 0.15;
    beamMat.color.setHex(this.readyCheckDone ? 0xfbbf24 : 0xf472b6);
    this.refreshLightLevels(this.elapsed);

    // Bridge spans, Crown Vault lock, station frost veils, Golden Beacon and Station Pins
    this.applyProgression();

    // Show unlocked Sanctuary Decorations
    this.island.setGarlandPosts(this.unlockedDecor.has('lanterns'));
    for (const [decorId, grp] of Object.entries(this.island.decorGroups)) {
      grp.visible = this.unlockedDecor.has(decorId);
    }

    // Show unlocked Companion Pets
    for (const pet of this.pets) {
      pet.root.visible = this.unlockedPets.has(pet.id);
    }

    // Update 3D Mosaic Easel
    this.island.easelCanvasRef.updateFromGrid(this.mosaicPixels);
    this.updateChunkCulling();
  }

  // =========================================================================
  // INPUT: pointer taps, normalized wheel zoom, laptop keyboard shortcuts
  // =========================================================================
  private clearInput = (): void => {
    this.cancelSkyPress();
    this.lastWalkMs = undefined;
    this.walker?.interruptInput();
    this.keys.clear();
    this.drag = undefined;
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.key.toLowerCase());
  };

  public get inFlight(): boolean {
    return !!this.ignition || this.gear.startsWith('swoop') && !!this.camLerpPos;
  }

  public warpHome(): void {
    if (this.disposed || this.focusModeHidden || this.loop.isPaused() || this.inFlight ||
        this.isCelebrating() || (!this.exploring && this.gear !== 'build' && this.gear !== 'gods-eye')) return;
    this.walker?.home();
  }

  private showStuck(stuck: boolean): void {
    if (stuck === this.stuckShown) return;
    this.stuckShown = stuck;
    this.callbacks.onStuck?.(stuck);
  }

  /** Manual Home and automatic floor recovery share the entire landing. */
  private finishHomeWarp(): void {
    const w = this.walker!;
    this.clearInput();
    this.showStuck(false);
    this.wasGliding = false;
    this.clearGatePrompt();
    if (this.interiorZone) this.callbacks.onInterior?.(null);
    this.interiorZone = this.interiorCamZone = null;
    this.interiorBlend = 0;
    this.yaw = 0;
    this.pitch = 0.12;
    this.zoom = EXPLORE_3P_DEFAULT_DISTANCE;
    // Walk inside Build, retaining the player's palette and plan.
    const sky = this.gear === 'gods-eye';
    if (sky) this.resetCameraView();
    else if (this.gear === 'explore-3p') this.releasePointerLock();
    else this.setGear('explore-3p'); // also releases pointer lock

    this.petRoute = [];
    this.petLift = 0;
    const pet = this.pets.find(p => p.id === (this.rewards.activePetId ?? 'pip'));
    if (pet) {
      this.bedVisit.wake(pet);
      if (pet.id === 'pip') this.zoomies.stop();
      pet.root.position.copy(companionTarget(w));
      pet.heading = pet.root.rotation.y = w.heading;
      pet.root.scale.setScalar(pet.baseScale);
      pet.bodyPivot.position.y = 0;
      this.petDestination = pet.id + '-follow';
    }

    this.callbacks.onHome?.();
    if (sky) return;
    // Start just inside the new chase pose and ease back locally. Never fly
    // the camera through terrain between the pocket and the Plaza.
    const { pos, target } = this.walkPose(false);
    this.camLerpPos = this.camLerpTarget = this.zoomTargetGoal = null;
    this.zoomGoal = null;
    this.onLanded = undefined;
    this.camera!.position.copy(pos).lerp(target, 0.12);
    this.controls!.target.copy(target);
    this.camera!.lookAt(target);
    this.updateChunkCulling();
  }

  public toggleExplore(): void {
    if (!this.walker || this.inFlight || this.loop.isPaused() || this.isCelebrating()) return;
    const yardGate = new THREE.Vector3(TERRACE_CENTER.x, 0, TERRACE_CENTER.z - 7.5);
    if (this.exploring) {
      // Leave a sealed room via Pip's Yard North Gate even when there's no path back out.
      if (this.placedBlocks.length && this.walker.position.distanceTo(TERRACE_CENTER) < 12) {
        if (!this.walker.map.route(this.walker.position, yardGate).length) this.walker.relocate(yardGate);
      }
      if (this.buildMode) this.overview();
      else this.resetCameraView();
      return;
    }
    if (this.buildMode) {
      const landing = TERRACE_CENTER.clone();
      landing.z += 4.25;
      landing.y = this.walker.map.height(landing.x, landing.z);
      if (this.placedBlocks.length && !this.walker.map.route(yardGate, landing).length) {
        landing.copy(yardGate);
        this.yaw = Math.PI;
      } else this.yaw = 0;
      this.walker.relocate(landing);
      this.walker.unstick();
      this.walker.heading = Math.PI + this.yaw;
      this.pitch = 0.22;
    }
    if (this.walker.skyState !== 'idle') {
      this.yaw = this.walker.heading - Math.PI;
      this.pitch = 0.18;
    }
    this.setGear('swoop-to-violet');
    const { pos, target } = this.walkPose(false);
    this.glideCamera(pos, target, 750, () => this.setGear('explore-3p'));
  }

  /**
   * `V`, the HUD view toggle and a held zoom-in all land here (each one is a user gesture).
   * Entering 1st person asks for pointer lock; leaving it always releases the mouse (see `setGear`).
   */
  public togglePerspective(): void {
    if (!this.exploring || this.loop.isPaused()) return;
    const first = this.gear === 'explore-3p';
    this.setGear(first ? 'explore-1p' : 'explore-3p');
    if (first) this.acquirePointerLock();
  }

  /** Records which kind of pointer the player is using (HUD taps included): touch never locks the mouse. */
  private onAnyPointerDown = (e: PointerEvent): void => {
    if (e.pointerType) this.lastPointerType = e.pointerType;
  };

  private clipCamera(camera: THREE.PerspectiveCamera): boolean {
    const first = this.gear === 'explore-1p';
    const near = first ? 0.08 : 0.5;
    const far = first ? Math.max(96,EXPLORE_FOG_RANGE[this.renderDistance][1]+8) : 900;
    if (camera.near === near && camera.far === far) return false;
    camera.near = near;
    camera.far = far;
    const scale = first ? far / 640 : 1;
    this.skyDome?.scale.setScalar(scale);
    this.starPoints?.scale.setScalar(scale);
    this.auroraMesh?.scale.setScalar(first ? far / 295 : 1);
    return true;
  }

  private applyExploreFog(): void {
    if (!this.scene) return;
    const pal = SKY[this.skyGrade];
    if (this.exploring) {
      const [near, far] = EXPLORE_FOG_RANGE[this.renderDistance];
      if (this.scene.fog instanceof THREE.Fog) {
        this.scene.fog.color.setHex(pal.fog);
        this.scene.fog.near = near;
        this.scene.fog.far = far;
      } else {
        this.scene.fog = new THREE.Fog(pal.fog, near, far);
      }
      voxelSharedUniforms.uFxFadeRange.value.set(near, far);
    } else {
      if (this.scene.fog instanceof THREE.FogExp2) {
        this.scene.fog.color.setHex(pal.fog);
        this.scene.fog.density = pal.fogDensity;
      } else {
        this.scene.fog = new THREE.FogExp2(pal.fog, pal.fogDensity);
      }
      voxelSharedUniforms.uFxFadeRange.value.set(900, 1000);
    }
  }

  private updateChunkCulling(): void {
    const island = this.island;
    if (!island) {
      this.totalChunks = 0;
      this.visibleChunks = 0;
      return;
    }
    const cc = island.chunkController;
    this.totalChunks = cc.totalChunks;
    if (!this.exploring || !this.walker) {
      const res = cc.showAll();
      this.visibleChunks = res.visibleChunks;
      for (const prop of island.distanceCullProps) {
        prop.object.visible = prop.respectUnlock ? this.unlockedDecor.has(prop.respectUnlock) : true;
      }
      voxelSharedUniforms.uFxFadeRange.value.set(900, 1000);
      return;
    }
    const radius = EXPLORE_CULL_RADIUS[this.renderDistance];
    const [fogNear, fogFar] = EXPLORE_FOG_RANGE[this.renderDistance];
    const vx = this.walker.position.x;
    const vz = this.walker.position.z;
    const res = cc.applyVisibility((chunk) => chunkDistanceToPoint(chunk, vx, vz) <= radius);
    this.visibleChunks = res.visibleChunks;
    for (const prop of island.distanceCullProps) {
      if (prop.respectUnlock && !this.unlockedDecor.has(prop.respectUnlock)) {
        prop.object.visible = false;
        continue;
      }
      prop.object.visible = Math.hypot(prop.x - vx, prop.z - vz) <= radius + prop.radius;
    }
    voxelSharedUniforms.uFxOrigin.value.set(vx, vz);
    voxelSharedUniforms.uFxFadeRange.value.set(fogNear, fogFar);
  }

  private walkPose(first: boolean) {
    const w = this.walker!;
    const target = w.position.clone();
    target.y += w.lift + (first ? 1.39 : 1.18);
    const back = new THREE.Vector3(Math.sin(this.yaw), 0, Math.cos(this.yaw));
    if (first) {
      const pos = target.clone();
      const cosP = Math.cos(this.pitch);
      const sinP = Math.sin(this.pitch);
      target.addScaledVector(back, -cosP);
      target.y -= sinP;
      return { pos, target };
    }
    const pos = target.clone().addScaledVector(back, this.zoom);
    pos.y += this.zoom * (0.32 + this.pitch);
    // Raise the chase boom over rising terraces, even when walking downhill.
    for (let d = 0.5; d <= this.zoom; d += 0.25) {
      const x = target.x + back.x*d, z = target.z + back.z*d;
      const h = w.map.terrainHeight(x,z);
      const boomY = target.y + d * (0.32 + this.pitch);
      // Pull the chase camera inside a constructed room instead of looking through its roof.
      if (w.map.ceiling(x,z,boomY-0.16,0.09) < boomY+0.16) {
        pos.copy(target).addScaledVector(back,Math.max(0.3,d-0.45));
        pos.y += (0.32+this.pitch)*Math.max(0.3,d-0.45);
        break;
      }
      pos.y = Math.max(pos.y, target.y + (h + 0.45 - target.y) * this.zoom / d);
    }
    return { pos, target };
  }

  private updateSkyHop(w: Walker, dt: number): void {
    if (w.skyState === 'idle') return;
    w.stepSky(dt);
    if (w.justLanded) {
      const p = w.position;
      for (let i = 0; i < 7; i++) {
        const a = i * Math.PI * 2 / 7;
        this.spawnParticle(p.x, p.y + 0.25, p.z, Math.cos(a) * 4, 2 + i % 3, Math.sin(a) * 4,
          0.42, 0.46, i % 2 ? 0xffdf80 : 0xfff6ff, 5, 0.5, -0.6);
      }
    }
    const id = w.blockedStationId;
    if (w.skyState !== 'waiting-at-gate' || !id || !this.prompt) return;
    if (!this.interact) {
      this.callbacks.onGateWait?.();
      this.interact = () => this.callbacks.onSelectLandmark(id);
      this.prompt.classList.add('gate-wait');
      this.pipNudgeCheckedAt = -Infinity;
      this.prompt.textContent = w.crownGate ? 'Crown Bridge · Finish remaining stations!'
        : `Gate #${id} · Tap to open ${STATION_PINS[id - 1].name}`;
    }
    this.prompt.hidden = this.focusModeHidden;
  }

  private clearGatePrompt(): void {
    this.pipNudgeCheckedAt = -Infinity;
    this.interact = undefined;
    if (this.prompt) {
      this.prompt.hidden = true;
      this.prompt.classList.remove('gate-wait');
    }
  }

  private updateWalk(dt: number, nowMs: number): void {
    const w = this.walker;
    if (!w || this.loop.isPaused()) return;
    if (this.gear === 'gods-eye') return this.updateSkyHop(w, dt);
    if (!this.exploring) return;
    const down = (a: string,b: string) => Number(this.keys.has(a) || this.keys.has(b));
    const x = down('d','arrowright') - down('a','arrowleft');
    const z = down('s','arrowdown') - down('w','arrowup');
    const c = Math.cos(this.yaw), s = Math.sin(this.yaw);
    // Physics dt is capped at 50ms. Count real held time even on slower tablets.
    const inputDt = this.lastWalkMs === undefined ? dt : Math.max(0, (nowMs - this.lastWalkMs) / 1000);
    this.lastWalkMs = nowMs;
    const hit = w.step(dt, x*c+z*s, z*c-x*s, this.keys.has(' '), inputDt);
    this.showStuck(w.stuck);
    if (w.gateBump) this.bumpBridgeGate(w.gateBump);
    for (const zone of w.events) this.playZone(zone);
    if (w.skating && w.moving) this.skateSparkle(dt);
    if (hit && (hit.type === 'star_bounce' || hit.type === 'chime_note')) {
      this.callbacks.onFootstep?.(hit.type,chimePitch(hit.x,hit.z));
      this.harvest.ripples.push({ origin: w.position.clone(), age: 0, star: hit.type === 'star_bounce' });
      this.spawnEmotes(w.position, 0, hit.type === 'star_bounce' ? 8 : 3, 0.52);
      if (hit.type === 'star_bounce') this.petLift = 1.17;
    }
    if (w.gliding && !this.wasGliding) {
      this.callbacks.onGlideStart?.();
    }
    this.wasGliding = w.gliding;
    if (w.gliding && w.lift > 0.05) {
      const p = w.position;
      const hx = Math.cos(w.heading);
      const hz = -Math.sin(w.heading);
      const rainbow = this.rewards.wonders?.includes('rainbow_trail');
      const colors = [0xf472b6, 0xd8b4fe, 0x9be7ff, 0xffe788];
      for (const side of [-1, 1]) {
        const tipX = p.x + hx * side * 0.95 + (Math.random() - 0.5) * 0.16;
        const tipY = p.y + w.lift + 1.05 + (Math.random() - 0.5) * 0.18;
        const tipZ = p.z + hz * side * 0.95 + (Math.random() - 0.5) * 0.16;
        this.spawnParticle(
          tipX, tipY, tipZ,
          (Math.random() - 0.5) * 0.3, 0.25 + Math.random() * 0.3, (Math.random() - 0.5) * 0.3,
          rainbow ? 1.05 : 0.55, rainbow ? 0.16 : 0.09,
          rainbow ? RAINBOW[(Math.floor(this.elapsed * 17) + (side > 0 ? 3 : 0)) % RAINBOW.length]
            : colors[Math.floor(Math.random() * colors.length)],
          0.4, 0.3, -0.35,
        );
      }
    }
    if (w.justLanded && w.landedFromGlide) {
      const p = w.position;
      for (let i = 0; i < 10; i++) {
        const ang = (i / 10) * Math.PI * 2 + Math.random() * 0.3;
        const spd = 1.0 + Math.random() * 0.9;
        this.spawnParticle(
          p.x + Math.cos(ang) * 0.2, p.y + 0.08, p.z + Math.sin(ang) * 0.2,
          Math.cos(ang) * spd, 0.45 + Math.random() * 0.35, Math.sin(ang) * spd,
          0.5, 0.11, i % 2 === 0 ? 0xf7f5ff : 0xe9d5ff,
          1.4, 1.8, 0.4,
        );
      }
      this.callbacks.onGlideLand?.();
    }
    const first = this.gear === 'explore-1p';
    const {pos,target} = this.walkPose(first);
    const k = first ? 1 : 1 - Math.exp(-14*dt);
    this.updateInterior(dt, w, first, pos, target);
    if (this.harvest.swing) {
      const shake = this.harvest.swing ** 2 * Math.sin(17*this.harvest.swing);
      pos.x += 0.022*shake;
      pos.y += 0.035*shake;
    }
    this.camera!.position.lerp(pos,k);
    this.controls!.target.lerp(target,k);
    this.updateChunkCulling();
  }

  /**
   * v5.2 walk-in interiors. Tracks which room Violet is standing in and, in 3rd person, eases the
   * chase camera inside the room box (never behind an exterior wall or above the roof), then eases
   * it back out once she steps through the doorway. 1st person is untouched: she simply walks in.
   */
  private updateInterior(dt: number, w: Walker, first: boolean, pos: THREE.Vector3, head: THREE.Vector3): void {
    const zones = this.island?.interiors;
    if (!zones) return;
    const zone = interiorAt(zones, w.position.x, w.position.z) ?? null;
    if (zone !== this.interiorZone) {
      this.interiorZone = zone;
      this.callbacks.onInterior?.(zone ? { id: zone.id, name: zone.name } : null);
    }
    if (zone) this.interiorCamZone = zone;
    this.interiorPropCooldown = Math.max(0, this.interiorPropCooldown - dt);
    this.interiorBlend = zone ? Math.min(1, this.interiorBlend + dt * 5.5) : Math.max(0, this.interiorBlend - dt * 4.0);
    if (first || !this.interiorCamZone || this.interiorBlend <= 0) return;
    const e = this.interiorBlend * this.interiorBlend * (3 - 2 * this.interiorBlend);
    const z = this.interiorCamZone;
    // Frame an elevated over-the-shoulder indoor chase vantage so Violet never occludes the room
    // or its interactive prop, then clamp strictly inside the room box (zero wall/ceiling clip).
    const fx = -Math.sin(this.yaw);
    const fz = -Math.cos(this.yaw);
    const rx = Math.cos(this.yaw);
    const rz = -Math.sin(this.yaw);
    const boom = Math.min(this.zoom, 3.6);
    this.interiorHead.set(head.x, Math.min(z.ceilY - 0.5, head.y + 0.35), head.z);
    this.tmpVec.set(
      this.interiorHead.x - fx * boom + rx * 0.9,
      this.interiorHead.y + 1.55 + boom * Math.max(0, this.pitch * 0.5),
      this.interiorHead.z - fz * boom + rz * 0.9,
    );
    clampCameraToInterior(z, this.interiorHead, this.tmpVec, this.interiorCam, 0.45);
    pos.lerp(this.interiorCam, e);
    // Ease the look target slightly ahead of Violet into the room so the counter/prop stays centered
    const lookX = THREE.MathUtils.clamp(head.x + fx * 1.35 + rx * 0.12, z.minX + 0.5, z.maxX - 0.5);
    const lookY = THREE.MathUtils.clamp(head.y + 0.14, z.floorY + 0.7, z.ceilY - 0.6);
    const lookZ = THREE.MathUtils.clamp(head.z + fz * 1.35 + rz * 0.12, z.minZ + 0.5, z.maxZ - 0.5);
    head.set(
      head.x + (lookX - head.x) * e,
      head.y + (lookY - head.y) * e,
      head.z + (lookZ - head.z) * e,
    );
  }

  /** `E` / click on a room's interactive prop: a sparkle burst in its colours + its own chime. */
  private useInteriorProp(zone: InteriorZone): void {
    if (this.interiorPropCooldown > 0) return;
    this.interiorPropCooldown = 0.45;
    const { prop } = zone;
    const origin = this.tmpVec.set(prop.x, prop.y, prop.z);
    const swirl = zone.id === 'spirit-hollow';
    for (let i = 0; i < 26; i++) {
      const a = (i / 26) * Math.PI * 2 + this.elapsed;
      const r = swirl ? 0.9 + (i % 5) * 0.22 : 0.18;
      const spd = swirl ? 0.5 : 1.1 + (i % 4) * 0.35;
      this.spawnParticle(
        origin.x + Math.cos(a) * r, origin.y + (swirl ? (i % 7) * 0.22 - 0.4 : 0.1), origin.z + Math.sin(a) * r,
        (swirl ? -Math.sin(a) : Math.cos(a)) * spd, swirl ? 0.35 + (i % 3) * 0.2 : 1.3 + (i % 5) * 0.3, (swirl ? Math.cos(a) : Math.sin(a)) * spd,
        swirl ? 1.5 : 0.9, swirl ? 0.09 : 0.11, prop.colors[i % prop.colors.length],
        swirl ? 0.2 : 1.6, 0.6, swirl ? -0.1 : 0.5,
      );
    }
    this.spawnEmotes(origin, zone.id === 'candy-bakery' || zone.id === 'poke-center' ? 2 : 0, 3, 0.5);
    this.harvest.ripples.push({ origin: new THREE.Vector3(prop.x, zone.floorY + 0.05, prop.z), age: 0, star: true });
    this.callbacks.onInteriorProp?.(prop.id, zone.id, prop.label);
  }

  /** The interior prop within reach of Violet (same room only), if any. */
  private interiorPropInReach(pos: THREE.Vector3): InteriorZone | null {
    const zone = this.interiorZone;
    if (!zone) return null;
    return Math.hypot(pos.x - zone.prop.x, pos.z - zone.prop.z) < INTERIOR_PROP_REACH ? zone : null;
  }

  /** Returns true when the prompt names a place (room prop, vault, gate, yard, station) rather than a pet. */
  private updatePrompt(island: FrostcrystalIslandSpec, pos: THREE.Vector3): boolean {
    if (!this.prompt) return false;
    if (this.buildMode || this.walker?.gliding || this.harvest.drops.length) {
      this.prompt.hidden = true;
      this.interact = undefined;
      return this.buildMode || !!this.walker?.gliding;
    }
    const near = (v: THREE.Vector3, radius: number) => Math.hypot(pos.x-v.x,pos.z-v.z) < radius;
    const lm = island.landmarks.find(l => near(l.hitCollider.position,l.arenaIndex === 0 ? 3 : 5));
    const pet = this.pets.find(p => p.root.visible && near(p.root.position,2));
    const gate = island.playground.pedestals.find(p => near(p.position,2.6));
    let label = '';
    this.interact = undefined;
    const room = this.interiorPropInReach(pos);
    const ringTarget = this.interiorZone ? null : this.ringTargetNear(island, pos);
    if (room) {
      // v5.2: the interactive prop of the walk-in interior she is standing in
      label = room.prop.label;
      this.interact = () => this.useInteriorProp(room);
    } else if (!this.interiorZone && this.vaultOpen > 0.85 && near(island.progression.vault.center,3.5)) {
      // v6: at 5/5 today the Vault dais holds Island #6's Daily Crown Chest
      label = this.rewards.ring?.crownChestReady ? 'Open the Daily Crown Chest' : 'Frostcrystal Mystery Chest';
      this.interact = () => this.tapVault();
    } else if (ringTarget) {
      // v6 Weekly Ring: Biome Treasure, Weekly Monument plinth, Trophy Walk pedestal or a Shop companion
      label = ringTarget.label;
      this.interact = ringTarget.act;
    } else if (!this.interiorZone && gate) {
      // Bridge Gate Pedestal: opens Station N's arena; once the bridge stands it replays the homework
      label = this.bridgeGateLabel(gate.arenaIndex);
      this.interact = () => this.callbacks.onSelectLandmark(gate.arenaIndex);
    } else if (!this.interiorZone && near(TERRACE_CENTER, 7)) {
      label = "Pip's Yard";
      this.interact = this.callbacks.onToggleBuildMode;
    } else if (!this.interiorZone && lm) {
      label = lm.shortLabel;
      this.interact = () => this.callbacks.onSelectLandmark(lm.arenaIndex);
    } else if (pet) {
      label = 'Pet ' + pet.name;
      this.interact = () => {
        if (pet.id === 'pip') {
          this.bedInvitation = this.elapsed + 12;
          this.startPipZoomies();
        }
        pet.triggerChirp();
        this.spawnEmotes(pet.root.position,3,1);
        this.callbacks.onTapPet(pet.id,pet.name);
      };
    }
    this.prompt.hidden = !label;
    const text = 'E  ·  ' + label;
    if (this.prompt.textContent !== text) this.prompt.textContent = text;
    return !!label && !(pet && !room && !gate && !lm && label.startsWith('Pet '));
  }

  private updateCompanions(dt: number): void {
    const w = this.walker;
    if (!w) return;
    const t = this.elapsed;
    const home = !!this.rewards.petHome;
    const overview = this.gear === 'build';
    const sky = this.gear === 'gods-eye';
    const hopping = w.skyState === 'hopping';
    const waiting = w.skyState === 'waiting-at-gate';
    // Give both silhouettes a little more screen space at overview altitude.
    const mapScale = sky && this.camera ? THREE.MathUtils.clamp(this.camera.position.distanceTo(w.position) / 135, 1, 2.4) : 1;
    this.characters?.root.scale.setScalar(mapScale);
    let bed: THREE.Vector3 | undefined;
    let nap: THREE.Vector3 | undefined;
    const feet = w.position.clone();
    feet.y += w.lift;
    const yardBlocks = this.getEffectiveYardBlocks();
    for (const b of yardBlocks) {
      if (b.type !== 'cozy_pet_bed' && b.type !== 'crackling_hearth') continue;
      const at = cellCenter(b.x, b.y, b.z);
      at.y += 0.25;
      const distance = at.distanceTo(feet);
      if (b.type === 'cozy_pet_bed') {
        if ((overview || distance < 6.0 || (this.bedInvitation > t && distance < 10.5)) &&
            (!bed || bed.distanceTo(feet) > distance)) bed = at;
      } else if (this.exploring && distance < 3.5 && t > this.nextCrackle) {
        this.callbacks.onHearth?.();
        this.nextCrackle = t + 0.51 + 0.3 * Math.random();
      }
    }
    this.petLift = Math.max(0,this.petLift-dt);
    for (const pet of this.pets) {
      const active = pet.id === (this.rewards.activePetId ?? 'pip');
      const visiting = active && !sky && !this.exploring && (home || this.buildMode);
      const hops = this.completedArenas.size === 5 || (!!this.rewards.vaultClaimed && t % 8 < 2);
      const headingToBed = !!bed && pet.id === 'pip';
      updateVoxelPetAnimation(pet,dt,t,hops,active || headingToBed ? undefined : this.petContext ?? undefined);
      // Joyful Zoomies: a brief happy circling hop; afterwards the follow / Pet-Bed logic resumes
      if (pet.root.visible && this.zoomies.step(pet,w.map,dt,t,at =>
        this.spawnEmotes(at.clone().setY(at.y+pet.height*0.6),1,1,0.5))) {
        if (active) this.petDestination = '';
        continue;
      }
      if (pet.root.visible && this.bedVisit.step(pet,w.map,sky && active ? undefined : bed,dt,t)) {
        if (active) this.petDestination = '';
        if (this.bedVisit.sleeping) {
          nap = pet.root.position;
          if (t > this.nextHeart) {
            this.nextHeart = t + 1.55;
            this.spawnEmotes(nap.clone().setY(nap.y+0.44),1,0,0.19);
          }
        }
        continue;
      }
      if (!active) {
        pet.root.scale.setScalar(pet.baseScale);
        continue;
      }
      const pos = pet.root.position;
      const destination = pet.id + (visiting ? '-visit' : '-follow');
      if (destination !== this.petDestination) {
        this.petDestination = destination;
        const gate = TERRACE_CENTER.clone().add(new THREE.Vector3(1.8,0,-1.5));
        this.petRoute = w.map.route(pos,visiting ? gate : w.position);
      }
      while (this.petRoute.length && Math.hypot(this.petRoute[0].x-pos.x, this.petRoute[0].z-pos.z) < 0.05) {
        this.petRoute.shift();
      }
      const target = this.petRoute[0] ?? (hopping ? w.position : visiting
        ? TERRACE_CENTER.clone().add(home ? new THREE.Vector3(-0.15,0,-0.15) : new THREE.Vector3(1.8,0,0.8))
        : companionTarget(w));
      const delta = target.clone().sub(pos).setY(0);
      const distance = delta.length();
      const step = hopping && !this.petRoute.length
        ? Math.min(Math.max(0, distance - 2.5), dt * 10)
        : companionTravel(distance,dt);
      const settling = visiting && home && !this.petRoute.length;
      const size = pet.baseScale * (settling ? 0.72 : mapScale);
      pet.root.scale.setScalar(THREE.MathUtils.lerp(pet.root.scale.x,size,1-Math.exp(-dt*6)));
      if (step > 0) {
        pet.heading = Math.atan2(delta.x,delta.z);
        pet.root.rotation.y = pet.heading;
        pos.addScaledVector(delta,step/distance);
        if (!pet.chirpTimer && step > 0.001) pet.bodyPivot.position.y = hopping
          ? Math.abs(Math.sin(t * 8.5)) * 0.62 : Math.abs(Math.sin(t*12))*0.18;
      } else if (visiting) pet.root.rotation.y = 0;
      const ground = w.map.height(pos.x,pos.z,pos.y+0.7);
      const y = visiting && distance < 0.8 ? target.y : ground < -100 ? w.position.y : ground;
      pos.y += (y - pos.y) * (1 - Math.exp(-16*dt));
      if (!visiting && !step) pet.root.rotation.y = w.heading;
      if (waiting && distance < 0.1 && !pet.chirpTimer) {
        pet.root.scale.y *= 0.8;
        pet.bodyPivot.position.y = 0;
      }
      if (this.petLift) pet.bodyPivot.position.y = 2.8*Math.sin(this.petLift*Math.PI/1.17);
      if (settling && distance < 0.5 && t > this.nextHeart) {
        this.nextHeart = t + 1.4;
        this.spawnEmotes(pos.clone().setY(pos.y+pet.height*0.55),2,0);
      }
    }
    this.placing = Math.max(0,this.placing - dt/0.25);
    const held = this.buildMode && this.buildTool === 'place' ? BUILD_PALETTE[this.selectedSlot]?.hex : undefined;
    this.characters?.update(w, t, this.gear === 'explore-1p', !!this.rewards.crownEquipped, home, overview, this.camera ?? undefined,
      this.harvest.swing, this.exploring || overview, held, this.placing);
    if (this.camera) {
      const pack = this.characters!.root.position.clone();
      pack.y += 0.88;
      this.harvest.advance(dt, pack, loot => this.callbacks.onCollect?.(loot), w.position);
      this.syncChoppables();
      this.updatePlaygroundLife(dt);
      this.meadow?.draw(this.harvest, yardBlocks, this.hover, nap, t, this.camera, this.drawLivingWorld);
    }
  }

  /** Sky-Crates waiting on the plaza + the Wardrobe Violet is wearing, from the persisted rewards. */
  private applyWardrobeAndCrates(animate: boolean): void {
    this.crates.sync(this.rewards.skyCrates ?? [],animate);
    const worn = this.rewards.wardrobe ?? [];
    const shop = this.rewards.shopWorn ?? [];
    this.characters?.setWardrobe({
      cape: worn.includes('cape'), hat: worn.includes('hat'), wings: worn.includes('wings'),
      // v6 Sanctuary Shop wearables (ride the same instanced meshes: 0 new batches)
      bow: shop.includes('berry_bow'), scarf: shop.includes('snowflake_scarf'),
      mageHat: shop.includes('frost_mage_hat'), auroraWings: shop.includes('aurora_wings'),
    });
    const wonders = this.rewards.wonders ?? [];
    this.characters?.setWonders(wonders.includes('pet_party') ? (this.rewards.activePetId ?? 'pip') : undefined,
      wonders.includes('dragon_wings'));
  }

  /** Living landmarks that keep time on the frame clock (the tower starts on the real time of day). */
  private updateLivingLandmarks(dt: number, island: FrostcrystalIslandSpec): void {
    this.clockSeconds = (this.clockSeconds + dt) % 86400;
    this.gearAngle = (this.gearAngle + dt*CLOCK_GEAR_SPEED) % (Math.PI*2);
    const { hour, minute } = clockAngles(this.clockSeconds);
    island.clockHands.minutePivot.rotation.z = -minute;
    island.clockHands.hourPivot.rotation.z = -hour;
    this.forgeGlow = forgeBreath(this.elapsed);
    // v6: monument / trophy / companion sparkle flashes fade out
    this.monumentFlash = Math.max(0, this.monumentFlash - dt * 1.6);
    for (let i = 0; i < this.trophyFlash.length; i++) this.trophyFlash[i] = Math.max(0, this.trophyFlash[i] - dt * 1.8);
    for (const [id, v] of this.companionCheer) this.companionCheer.set(id, Math.max(0, v - dt * 1.4));
    // A new crate waits in the sky until any Star lock-in cinematic is over, so its drop is seen
    if (this.isCelebrating()) return;
    for (const crate of this.crates.advance(dt)) {
      this.harvest.ripples.push({ origin: crate.base.clone(), age: 0, star: true });
      this.callbacks.onCrateHit?.(0,crate.arena);
    }
  }

  /**
   * v3.0 Pillar 3 — everything alive that rides the two shared Meadow pools (0 new draw batches):
   * the Clocktower's golden hands, gear train and pendulum, the Forge's breathing hearth glow and
   * every waiting Sky-Crate with its golden sky-beam.
   */
  private drawLivingWorld = (pen: MeadowBatch): void => {
    const island = this.island, camera = this.camera;
    if (!island || !camera) return;
    const t = this.elapsed;
    const { hour, minute } = clockAngles(this.clockSeconds);
    const clock = island.clockHands, dial = clock.faceCenter;
    const hand = (z: number, a: number, length: number, width: number, depth: number, reach: number): void => {
      const s = Math.sin(a), c = Math.cos(a);
      pen.box(CLOCK_GOLD,dial.x+s*reach,dial.y+c*reach,dial.z+z,width,length,depth,-a,0,1.2);
      const tip = reach + length*0.5;
      pen.box(CLOCK_GOLD_PALE,dial.x+s*tip,dial.y+c*tip,dial.z+z,width*1.3,width*1.3,depth,Math.PI/4-a,0,1.5);
    };
    hand(clock.hourPivot.position.z,hour,0.62,0.2,0.07,0.25);
    hand(clock.minutePivot.position.z,minute,0.94,0.13,0.06,0.4);
    // Exterior gear train on the shaft: a six-tooth wheel driving a smaller counter-turning pinion
    const g = clock.gearCenter, ga = this.gearAngle;
    for (let k = 0; k < 3; k++) pen.box(CLOCK_GOLD,g.x,g.y,g.z,0.86,0.15,0.1,ga+k*Math.PI/3,0,1.1);
    pen.box(CLOCK_GOLD_PALE,g.x,g.y,g.z+0.03,0.3,0.3,0.12,ga,0,1.3);
    const px = g.x+0.6, py = g.y+0.36, pa = 0.4-ga*1.75;
    for (let k = 0; k < 2; k++) pen.box(CLOCK_GOLD_PALE,px,py,g.z,0.5,0.12,0.09,pa+k*Math.PI/2,0,1.1);
    pen.box(CLOCK_GOLD,px,py,g.z+0.03,0.18,0.18,0.11,pa,0,1.3);
    // Pendulum swinging under the snow-eave
    const P = clock.pendulumPivot, swing = pendulumAngle(t), L = 1.45;
    const bx = P.x+Math.sin(swing)*L, by = P.y-Math.cos(swing)*L;
    pen.box(0xb8862b,P.x,P.y,P.z,0.26,0.14,0.14);
    pen.box(CLOCK_GOLD,(P.x+bx)/2,(P.y+by)/2,P.z,0.07,L,0.06,swing,0,1.1);
    pen.box(CLOCK_GOLD,bx,by,P.z+0.02,0.34,0.34,0.1,swing+Math.PI/4,0,1.25);
    pen.box(CLOCK_GOLD_PALE,bx,by,P.z+0.05,0.15,0.15,0.1,swing+Math.PI/4,0,1.6);
    // Anvil Forge: the ember bed breathes (the forge point light breathes with it)
    const hearth = island.fx.forgeHearth, breath = this.forgeGlow;
    pen.glow(0xff7a2e,hearth.x,hearth.y+0.2,hearth.z,2.4+2.2*breath,camera);
    pen.glow(0xffc04d,hearth.x,hearth.y,hearth.z,1+1.1*breath,camera);
    for (const crate of this.crates.crates) drawSkyCrate(pen,crate,t,camera);
    this.drawChoppables(pen,island,camera);
    if (this.rewards.wonders?.includes('sky_lanterns')) {
      const p = island.anchors.plaza;
      for (let i = 0; i < 7; i++) {
        const angle = i * Math.PI * 2 / 7 + t * 0.12;
        const x = p.x + Math.cos(angle) * (8 + i % 2 * 2);
        const y = p.y + 5 + i % 3 * 1.45 + Math.sin(t * 0.8 + i) * 0.7;
        const z = p.z + Math.sin(angle) * (8 + i % 2 * 2);
        pen.box(0xffae75, x, y, z, 0.76, 0.99, 0.76, 0, angle, 1.2);
        pen.box(0xffdf91, x, y + 0.48, z, 0.63, 0.13, 0.63, 0, angle, 1.5);
        pen.box(0xb65764, x, y - 0.49, z, 0.62, 0.12, 0.62, 0, angle);
        pen.glow(0xffa36d, x, y, z, 1.8, camera);
      }
    }
    this.drawWeeklyRing(pen, island, camera, t);
    this.drawPlayground(pen, island, camera, t);
  };

  // =========================================================================
  // v6 WEEKLY RING — Monument, Trophy Walk, Biome Treasures, Shore Gates, Shop decor + companions
  // =========================================================================

  /** Seats every Weekly Ring prop on real footing of this island build (once per build). */
  private getRingSites(island: FrostcrystalIslandSpec): RingSites {
    if (this.ringSites && this.ringSitesFor === island) return this.ringSites;
    const map = island.walkMap;
    const ground = (x: number, z: number, fallback: number): number => {
      const y = map.baseHeight(x, z);
      return y < -100 ? fallback : y;
    };
    const monument = new THREE.Vector3(MONUMENT_SITE.x, ground(MONUMENT_SITE.x, MONUMENT_SITE.z, 0), MONUMENT_SITE.z);
    // The plinth is solid: Violet walks round it, never through it
    const cells: number[] = [];
    const r = MONUMENT_FOOTPRINT_RADIUS * 0.8;
    for (let x = monument.x - r; x <= monument.x + r; x += 0.5) {
      for (let z = monument.z - r; z <= monument.z + r; z += 0.5) {
        if (Math.hypot(x - monument.x, z - monument.z) <= r) cells.push(walkCellIndex(x, z));
      }
    }
    map.setObstacle(cells.filter(c => c >= 0), true);
    // One Biome Treasure per homework island: a few steps in from its Inner Spoke landing, beside the walk
    const treasures = island.anchors.bridges.map((br) => {
      const dir = br.end.clone().sub(br.start).setY(0).normalize();
      const perp = new THREE.Vector3(-dir.z, 0, dir.x);
      for (const along of [7, 9, 5, 11]) {
        for (const side of [3, -3, 1.5, -1.5]) {
          const x = br.end.x + dir.x * along + perp.x * side;
          const z = br.end.z + dir.z * along + perp.z * side;
          const y = map.baseHeight(x, z);
          if (y > -100 && !map.obstacleNear(x, z)) return new THREE.Vector3(x, y, z);
        }
      }
      return null;
    });
    const trophySeats = trophyWalkSeats(TROPHY_WALK_MAX, monument).map(s => ({ ...s, y: ground(s.x, s.z, monument.y) }));
    const shore = RING_LINKS.map((l) => {
      const at = (d: number, fallback: number): THREE.Vector3 => {
        const x = l.ax + l.ux * d, z = l.az + l.uz * d;
        return new THREE.Vector3(x, ground(x, z, fallback), z);
      };
      return { from: at(SHORE_GATE_BAND, l.ay), to: at(l.len - SHORE_GATE_BAND, l.by) };
    });
    const decor = Object.fromEntries(SHOP_DECOR_IDS.map((id) => {
      const [dx, dz] = SHOP_DECOR_OFFSETS[id];
      const x = monument.x + dx, z = monument.z + dz;
      return [id, new THREE.Vector3(x, ground(x, z, monument.y), z)];
    })) as Record<ShopDecorId, THREE.Vector3>;
    const companions = Object.fromEntries(SHOP_COMPANION_IDS.map((id) => {
      const pad = island.petPads.find(p => p.petId === SHOP_COMPANION_PADS[id]);
      const base = pad ? pad.position : island.anchors.plaza;
      const x = base.x + 1.3, z = base.z + 0.9;
      return [id, { pos: new THREE.Vector3(x, ground(x, z, base.y), z), yaw: (pad?.facingY ?? 0) + 0.4 }];
    })) as Record<ShopCompanionId, { pos: THREE.Vector3; yaw: number }>;
    this.ringSites = { monument, treasures, trophySeats, shore, decor, companions };
    this.ringSitesFor = island;
    return this.ringSites;
  }

  private drawWeeklyRing(pen: MeadowBatch, island: FrostcrystalIslandSpec, camera: THREE.Camera, t: number): void {
    const sites = this.getRingSites(island);
    const ring = this.rewards.ring;
    if (ring) {
      drawWeeklyMonument(pen, ring.monumentId, ring.monumentStage, sites.monument, t, camera,
        { claimable: ring.trophyClaimable, flash: this.monumentFlash });
      // Every trophy stays in the world: a seat's newest wears the miniature, earlier ones stack as memory layers
      trophyWalkStacks(ring.trophies.length).forEach((stack, seat) => {
        const s = sites.trophySeats[seat];
        const top = ring.trophies[stack[stack.length - 1]];
        const earlier = stack.slice(0, -1).map(i => ring.trophies[i].monumentId);
        drawTrophyPedestal(pen, top.monumentId, s.x, s.y, s.z, s.yaw, t, camera, this.trophyFlash[seat] ?? 0, earlier);
      });
      for (const isl of ring.treasures) {
        const p = sites.treasures[isl - 1];
        if (p) drawBiomeTreasure(pen, isl, p.x, p.y, p.z, t, camera);
      }
      // Outer ring: a span glows as soon as either neighbour opens; a Shore Gate guards each locked end
      const links = computeRingBridgeState(ring.dailyCompletedArenas).outerLinks;
      links.forEach((link, k) => {
        const l = RING_LINKS[k];
        if (!link.lit || !l) return;
        drawRingLinkGlow(pen, l.ax, l.ay + 0.6, l.az, l.bx, l.by + 0.6, l.bz, t, camera, RING_LINK_GLOW);
        for (const isl of link.shoreGates) {
          const g = isl === link.from ? sites.shore[k].from : sites.shore[k].to;
          drawShoreGate(pen, g.x, g.y, g.z, l.ux, l.uz, l.width, t, camera);
        }
      });
    }
    const owned = this.rewards.shopOwned ?? [];
    for (const id of SHOP_DECOR_IDS) {
      if (!owned.includes(id)) continue;
      const p = sites.decor[id];
      drawShopDecor(pen, id, p.x, p.y, p.z, t, camera);
    }
    for (const id of SHOP_COMPANION_IDS) {
      if (!owned.includes(id)) continue;
      const c = sites.companions[id];
      drawShopCompanion(pen, id, c.pos.x, c.pos.y, c.pos.z, c.yaw, t, this.companionCheer.get(id) ?? 0, camera);
    }
  }

  /** The Weekly Ring prop within reach of Violet (treasure, monument, trophy pedestal, companion). */
  private ringTargetNear(island: FrostcrystalIslandSpec, pos: THREE.Vector3):
    { label: string; point: THREE.Vector3; reach: number; act: () => void } | null {
    const sites = this.getRingSites(island);
    const ring = this.rewards.ring;
    const near = (x: number, z: number, radius: number) => Math.hypot(pos.x - x, pos.z - z) < radius;
    if (ring) {
      for (const isl of ring.treasures) {
        const p = sites.treasures[isl - 1];
        if (p && near(p.x, p.z, 1.9)) {
          return { label: 'Biome Treasure', point: p.clone().setY(p.y + 0.6), reach: 1.4, act: () => this.openBiomeTreasure(isl, p) };
        }
      }
      const m = sites.monument;
      if (near(m.x, m.z, MONUMENT_FOOTPRINT_RADIUS + 1.6)) {
        const label = ring.trophyClaimable
          ? `Claim This Week's Trophy · ${ring.monumentName}`
          : `${ring.monumentName} · Day ${ring.monumentStage}/4 · ${ring.stageLabel}`;
        return { label, point: m.clone().setY(m.y + 1.6), reach: 2.6, act: () => this.useMonument() };
      }
      const stacks = trophyWalkStacks(ring.trophies.length);
      for (let seat = 0; seat < stacks.length; seat++) {
        const s = sites.trophySeats[seat];
        const stack = stacks[seat];
        if (near(s.x, s.z, 1.15)) {
          // Newest first; each tap steps down the column so every older plaque can still be read
          const k = (this.trophyBrowse[seat] ?? 0) % stack.length;
          const index = stack[stack.length - 1 - k];
          const plaque = ring.trophies[index].plaque;
          const label = stack.length > 1 ? `${plaque} · ${k + 1}/${stack.length}` : plaque;
          const top = s.y + 0.7 + TROPHY_MEMORY_LAYER_H * (stack.length - 1);
          return { label, point: new THREE.Vector3(s.x, top, s.z), reach: 1.0, act: () => this.tapTrophy(seat, index, plaque) };
        }
      }
    }
    const owned = this.rewards.shopOwned ?? [];
    for (const id of SHOP_COMPANION_IDS) {
      if (!owned.includes(id)) continue;
      const c = sites.companions[id];
      if (near(c.pos.x, c.pos.z, 1.6)) {
        const name = SHOP_COLLECTIBLES.find(item => item.id === id)?.name ?? id;
        return { label: `Cheer ${name}`, point: c.pos.clone().setY(c.pos.y + 0.5), reach: 1.0, act: () => this.cheerCompanion(id, c.pos) };
      }
    }
    return null;
  }

  /** A joyful sparkle burst in `colors` rising from `origin` (shared particle pool + emotes). */
  private ringSparkle(origin: THREE.Vector3, colors: readonly number[], count = 30): void {
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + this.elapsed;
      const out = 0.9 + (i % 5) * 0.3;
      this.spawnParticle(origin.x, origin.y, origin.z, Math.cos(a) * out, 2 + (i % 7) * 0.35, Math.sin(a) * out,
        1.1 + (i % 4) * 0.15, 0.08 + (i % 3) * 0.03, colors[i % colors.length], 4.5, 0.6, -0.3);
    }
    this.spawnEmotes(origin, 2, 3, 0.7);
    this.harvest.ripples.push({ origin: origin.clone(), age: 0, star: true });
    this.loop.requestFrame();
  }

  private openBiomeTreasure(island: number, at: THREE.Vector3): void {
    this.ringSparkle(at.clone().setY(at.y + 0.6), [0xfff3b3, 0xff8fc8, 0x7fd8ff, 0xb98bff, 0x8ef0b8], 40);
    this.callbacks.onClaimBiomeTreasure?.(island);
  }

  private useMonument(): void {
    const island = this.island;
    if (!island) return;
    const m = this.getRingSites(island).monument;
    this.monumentFlash = 1;
    this.ringSparkle(m.clone().setY(m.y + 2.2), [0xffd45e, 0xf0abfc, 0x7dd3fc, 0xffffff], this.rewards.ring?.trophyClaimable ? 70 : 28);
    this.callbacks.onTapMonument?.();
  }

  private tapTrophy(seat: number, index: number, plaque: string): void {
    const island = this.island;
    if (!island) return;
    const s = this.getRingSites(island).trophySeats[seat];
    this.trophyFlash[seat] = 1;
    this.trophyBrowse[seat] = (this.trophyBrowse[seat] ?? 0) + 1;
    this.ringSparkle(new THREE.Vector3(s.x, s.y + 0.9, s.z), [0xffd45e, 0xfff3b3, 0xffffff], 18);
    this.callbacks.onTapTrophy?.(index, plaque);
  }

  private cheerCompanion(id: ShopCompanionId, at: THREE.Vector3): void {
    this.companionCheer.set(id, 1);
    this.spawnEmotes(at.clone().setY(at.y + 0.8), 3, 1, 0.6);
    this.loop.requestFrame();
    this.callbacks.onTapCompanion?.(id);
  }

  /** v6 read-only QA: where the Weekly Ring props stand right now. */
  public getWeeklyRingQa(): WeeklyRingQa {
    const island = this.island;
    const ring = this.rewards.ring;
    if (!island) return { monument: null, trophies: [], treasures: [], litLinks: [], shoreGates: [], decor: [], companions: [] };
    const sites = this.getRingSites(island);
    const links = ring ? computeRingBridgeState(ring.dailyCompletedArenas).outerLinks : [];
    const owned = this.rewards.shopOwned ?? [];
    return {
      monument: ring ? {
        id: ring.monumentId, stage: ring.monumentStage, claimable: ring.trophyClaimable,
        x: sites.monument.x, y: sites.monument.y, z: sites.monument.z,
      } : null,
      trophies: (ring?.trophies ?? []).map((tr, i) => {
        const { seat, tier } = trophyWalkSlot(i);
        return { x: sites.trophySeats[seat].x, z: sites.trophySeats[seat].z, seat, tier, plaque: tr.plaque };
      }),
      treasures: (ring?.treasures ?? []).flatMap((isl) => {
        const p = sites.treasures[isl - 1];
        return p ? [{ island: isl, x: p.x, y: p.y, z: p.z }] : [];
      }),
      litLinks: links.flatMap((l, k) => l.lit && RING_LINKS[k] ? [RING_LINKS[k].id] : []),
      shoreGates: links.flatMap((l, k) => l.shoreGates.map((isl) => {
        const g = isl === l.from ? sites.shore[k].from : sites.shore[k].to;
        return { link: RING_LINKS[k].id, island: isl, x: g.x, z: g.z };
      })),
      decor: SHOP_DECOR_IDS.filter(id => owned.includes(id)),
      companions: SHOP_COMPANION_IDS.filter(id => owned.includes(id)),
    };
  }

  // =========================================================================
  // v5.0 PHASE 1 — BRIDGE GATES + BIOME PLAYGROUND TOYS (0 new draw batches)
  // =========================================================================

  /** Seats the animated playground props (firefly swarms, goggle buddies, sky hoops) on the built island. */
  private seatPlayground(island: FrostcrystalIslandSpec): void {
    const play = island.playground;
    this.swarms = play.swarms.map(home => ({ home: home.clone(), pos: home.clone(), scatter: 0 }));
    this.buddySpots = play.buddies.map(b => {
      const y = island.walkMap.baseHeight(b.x, b.z);
      return new THREE.Vector3(b.x, y < -100 ? b.y : y, b.z);
    });
    const chainOf = (zone: PlayZone): string => zone.id.slice(0, zone.id.lastIndexOf('-'));
    const rings = play.zones.filter(zone => zone.kind === 'ring');
    this.ringHoops = rings.map(zone => {
      // Each hoop faces along its own flight line: towards its nearest neighbour on the same chain
      let mate: PlayZone | undefined;
      for (const other of rings) {
        if (other === zone || chainOf(other) !== chainOf(zone)) continue;
        if (!mate || Math.hypot(other.x - zone.x, other.z - zone.z) < Math.hypot(mate.x - zone.x, mate.z - zone.z)) mate = other;
      }
      return { zone, yaw: mate ? Math.atan2(mate.x - zone.x, mate.z - zone.z) : 0 };
    });
    this.zonePulse.clear();
    this.gateBumpAt = this.bellRungAt = -Infinity;
  }

  /** `Unlock Bridge #N · <biome>` while Station N waits; `Replay Bridge #N · <biome>` once its bridge stands. */
  private bridgeGateLabel(station: number): string {
    const gate = this.island?.playground.pedestals.find(p => p.arenaIndex === station);
    if (!gate) return '';
    return this.progression.spans[station - 1] ? gate.replayLabel : gate.label;
  }

  /** The invisible wind barrier of a sealed biome caught Violet: a soft puff of wind motes, never a wall thud. */
  private bumpBridgeGate(station: number): void {
    const w = this.walker, island = this.island;
    if (!w || !island) return;
    const gate = island.playground.pedestals.find(p => p.arenaIndex === station);
    const hue = gate?.color ?? 0xd8b4fe;
    const p = w.position;
    const hx = Math.sin(w.heading), hz = Math.cos(w.heading);
    for (let i = 0; i < 14; i++) {
      const side = (i / 13 - 0.5) * 2.6;
      this.spawnParticle(
        p.x + hx * 0.7 - hz * side, p.y + w.lift + 0.3 + Math.random() * 1.5, p.z + hz * 0.7 + hx * side,
        -hx * (0.8 + Math.random()), 0.3 + Math.random() * 0.5, -hz * (0.8 + Math.random()),
        0.7, 0.1, i % 3 === 0 ? hue : 0xf7f5ff,
        -0.2, 1.2, 0.3,
      );
    }
    // One whoosh + hint per approach, however long she leans on the barrier
    if (this.elapsed - this.gateBumpAt < 1.4 && this.elapsed >= this.gateBumpAt) return;
    this.gateBumpAt = this.elapsed;
    this.callbacks.onGateBump?.(station, gate?.biomeName ?? '');
  }

  /** A biome toy went off under (or around) Violet: burst its particles and report it for the chime. */
  private playZone(zone: PlayZone): void {
    const rnd = (lo: number, hi: number): number => lo + Math.random() * (hi - lo);
    const { x, y, z } = zone;
    this.zonePulse.set(zone.id, this.elapsed);
    if (zone.kind === 'geyser') {
      // Spark Geyser (golden sparks) or an outer-ring Updraft Wind Geyser (icy wind motes)
      const hues = zone.biome === 1 ? [0xffe066, 0xfff3bf, 0xffffff, 0xffd43b] : [0x9be7ff, 0xffffff, 0xd8b4fe, 0xa5f3fc];
      for (let i = 0; i < 26; i++) {
        const a = Math.random() * Math.PI * 2, r = rnd(0, 0.9);
        this.spawnParticle(
          x + Math.cos(a) * r, y + 0.1, z + Math.sin(a) * r,
          Math.cos(a) * rnd(0.1, 0.6), rnd(5, 10.5), Math.sin(a) * rnd(0.1, 0.6),
          rnd(0.7, 1.2), rnd(0.09, 0.16), hues[i % hues.length],
          7.5, 0.3, 0,
        );
      }
      this.harvest.ripples.push({ origin: new THREE.Vector3(x, y, z), age: 0, star: true });
      this.petLift = 1.17;
    } else if (zone.kind === 'bounce') {
      this.harvest.ripples.push({ origin: new THREE.Vector3(x, y, z), age: 0, star: true });
      this.spawnEmotes(this.tmpVec.set(x, y + 0.4, z), 0, 3, 0.6);
      this.petLift = 1.17;
    } else if (zone.kind === 'piano') {
      this.harvest.ripples.push({ origin: new THREE.Vector3(x, y, z), age: 0, star: false });
      this.spawnEmotes(this.tmpVec.set(x, y + 0.5, z), 0, 2, 0.5);
    } else if (zone.kind === 'ice') {
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * Math.PI * 2;
        const p = this.walker?.position ?? zone;
        this.spawnParticle(
          p.x + Math.cos(a) * 0.3, p.y + 0.08, p.z + Math.sin(a) * 0.3,
          Math.cos(a) * rnd(0.9, 1.8), rnd(0.5, 1.2), Math.sin(a) * rnd(0.9, 1.8),
          rnd(0.5, 0.8), rnd(0.07, 0.11), i % 2 === 0 ? 0xe6fbff : 0x9be7ff,
          1.8, 1.5, 0.3,
        );
      }
    } else if (zone.kind === 'bell') {
      // Pet Zoomie Parade: the bell swings, Pip tears off in happy circles and every pet chirps along
      this.bellRungAt = this.elapsed;
      this.startPipZoomies();
      for (const pet of this.pets) {
        if (!pet.root.visible) continue;
        pet.triggerChirp();
        this.spawnEmotes(this.tmpVec.copy(pet.root.position).setY(pet.root.position.y + pet.height + 0.3), 1, 2, 0.7);
      }
      const bell = this.island?.playground.bell ?? zone;
      for (let i = 0; i < 24; i++) {
        const a = Math.random() * Math.PI * 2;
        this.spawnParticle(
          bell.x, bell.y, bell.z,
          Math.cos(a) * rnd(0.6, 2.2), rnd(1.4, 3.4), Math.sin(a) * rnd(0.6, 2.2),
          rnd(0.9, 1.4), rnd(0.08, 0.14), i % 3 === 0 ? 0xff8fab : i % 3 === 1 ? 0xffd45e : 0xfff1b8,
          5.5, 0.3, 0,
        );
      }
    } else {
      // Sky-Ring: a golden halo bursts outward as she threads the hoop
      for (let i = 0; i < 18; i++) {
        const a = (i / 18) * Math.PI * 2;
        this.spawnParticle(
          x, y, z,
          Math.cos(a) * rnd(1.4, 2.4), Math.sin(a) * rnd(1.4, 2.4) + 0.4, rnd(-0.6, 0.6),
          rnd(0.6, 1.0), rnd(0.08, 0.13), i % 2 === 0 ? 0xffd45e : 0xfff1b8,
          0.6, 0.9, 0,
        );
      }
      this.spawnEmotes(this.tmpVec.set(x, y, z), 0, 2, 0.6);
    }
    this.callbacks.onPlayground?.(zone.kind, zone.id, zone.note);
    this.loop.requestFrame();
  }

  /** Ice-skating on the Frozen Pond / a Frosted Ice-Slide: a trail of ice sparkle puffs off her blades. */
  private skateSparkle(dt: number): void {
    const w = this.walker;
    if (!w) return;
    this.skateAcc += dt * 22;
    const p = w.position;
    const hx = Math.sin(w.heading), hz = Math.cos(w.heading);
    while (this.skateAcc >= 1) {
      this.skateAcc -= 1;
      this.spawnParticle(
        p.x + (Math.random() - 0.5) * 0.5, p.y + 0.06, p.z + (Math.random() - 0.5) * 0.5,
        -hx * 0.7 + (Math.random() - 0.5) * 0.5, 0.5 + Math.random() * 0.7, -hz * 0.7 + (Math.random() - 0.5) * 0.5,
        0.55, 0.08, Math.random() < 0.5 ? 0xe6fbff : 0x9be7ff,
        1.6, 1.4, 0.3,
      );
    }
  }

  /** Chaseable firefly / soot-sprite swarms drift away as Violet runs at them and burst into sparkles when caught. */
  private updatePlaygroundLife(dt: number): void {
    const w = this.walker;
    const k = 1 - Math.exp(-dt * 1.6);
    for (let i = 0; i < this.swarms.length; i++) {
      const s = this.swarms[i];
      s.scatter = Math.max(0, s.scatter - dt);
      let gx = s.home.x, gz = s.home.z;
      if (w && this.exploring) {
        const dx = s.pos.x - w.position.x, dz = s.pos.z - w.position.z;
        const d = Math.hypot(dx, dz);
        if (d < 1.1 && s.scatter <= 0) {
          s.scatter = 2.6;
          this.spawnEmotes(this.tmpVec.set(s.pos.x, s.pos.y + 0.4, s.pos.z), 0, 4, 0.7);
          for (let n = 0; n < 16; n++) {
            const a = (n / 16) * Math.PI * 2;
            this.spawnParticle(
              s.pos.x, s.pos.y, s.pos.z,
              Math.cos(a) * 1.8, 0.8 + (n % 4) * 0.4, Math.sin(a) * 1.8,
              0.9, 0.09, n % 2 === 0 ? FIREFLY_GOLD : FIREFLY_TEAL,
              0.4, 0.8, 0,
            );
          }
          this.callbacks.onPlayground?.('swarm', `firefly-swarm-${i}`, i);
        } else if (d < 5 && d > 0.001 && s.scatter <= 0) {
          // Flee just faster than she walks, but stay leashed to the glade so she can corner them
          gx = s.pos.x + (dx / d) * 3;
          gz = s.pos.z + (dz / d) * 3;
          const hx = gx - s.home.x, hz = gz - s.home.z, hd = Math.hypot(hx, hz);
          if (hd > 6) {
            gx = s.home.x + (hx / hd) * 6;
            gz = s.home.z + (hz / hd) * 6;
          }
        }
      }
      s.pos.x += (gx - s.pos.x) * k;
      s.pos.z += (gz - s.pos.z) * k;
    }
  }

  /**
   * Everything animated on the hex-star playground, drawn through the two shared Meadow pools:
   * Bridge Gate gems, Sky-Ring hoops, geyser plumes, toy flashes, the Parade Bell clapper, the hopping
   * goggle buddies of the Banana Lab and the Spirit Forest's firefly / soot-sprite swarms.
   */
  private drawPlayground(pen: MeadowBatch, island: FrostcrystalIslandSpec, camera: THREE.Camera, t: number): void {
    const play = island.playground;
    const w = this.walker;
    const range = this.exploring && w ? EXPLORE_FOG_RANGE[this.renderDistance][1] + 6 : Infinity;
    const seen = (x: number, z: number): boolean =>
      range === Infinity || !w || Math.hypot(x - w.position.x, z - w.position.z) <= range;
    const pulse = (id: string, seconds: number): number => {
      const at = this.zonePulse.get(id);
      if (at === undefined) return 0;
      const age = t - at;
      return age < 0 || age >= seconds ? 0 : 1 - age / seconds;
    };

    // Bridge Gate Pedestals: orbiting motes + a hovering key-star, brightest on the next homework gate
    for (const gate of play.pedestals) {
      if (!seen(gate.position.x, gate.position.z)) continue;
      const built = this.progression.spans[gate.arenaIndex - 1];
      const next = this.progression.nextArenaIndex === gate.arenaIndex;
      const g = gate.gem;
      const hue = built ? 0xffe9a8 : gate.color;
      const bob = Math.sin(t * 2.2 + gate.arenaIndex) * 0.1;
      pen.box(hue, g.x, g.y + 1.25 + bob, g.z, 0.3, 0.3, 0.3, Math.PI / 4, t * (built ? 0.6 : 1.5), built ? 1.3 : 1.9);
      pen.box(0xffffff, g.x, g.y + 1.25 + bob, g.z, 0.13, 0.46, 0.13, 0, -t * 1.1, 1.8);
      for (let i = 0; i < 3; i++) {
        const a = t * (built ? 0.8 : 1.7) + (i * Math.PI * 2) / 3;
        pen.box(i === 0 ? 0xffffff : hue, g.x + Math.cos(a) * 0.62, g.y + 0.15 + 0.3 * Math.sin(a * 1.3 + i), g.z + Math.sin(a) * 0.62, 0.09, 0.09, 0.09, a, a, 2);
      }
      pen.glow(hue, g.x, g.y + 0.3, g.z, (built ? 1.6 : 2.4) + (next ? 0.8 : 0.25) * Math.sin(t * 3.1 + gate.arenaIndex), camera);
    }

    // Sky-Ring hoops: twelve golden segments facing the flight line; a threaded hoop flares and swells
    for (const hoop of this.ringHoops) {
      const zone = hoop.zone;
      if (!seen(zone.x, zone.z)) continue;
      const flare = pulse(zone.id, 0.8);
      const radius = (zone.r - 0.35) * (1 + 0.22 * flare);
      const sx = Math.cos(hoop.yaw), sz = -Math.sin(hoop.yaw);
      const spin = t * 0.5 + zone.note;
      for (let i = 0; i < 12; i++) {
        const a = spin + (i * Math.PI) / 6;
        const c = Math.cos(a) * radius, s = Math.sin(a) * radius;
        pen.box(i % 2 === 0 ? 0xffd45e : 0xfff1b8, zone.x + sx * c, zone.y + s, zone.z + sz * c, 0.66, 0.15, 0.15, a + Math.PI / 2, hoop.yaw, 1.5 + flare);
      }
      pen.glow(0xffd45e, zone.x, zone.y, zone.z, 1.6 + 2.6 * flare + 0.2 * Math.sin(t * 2.4 + zone.note), camera);
    }

    // Floor toys: geyser plumes idle gently; pads, keys and ice flash when she sets them off
    for (const zone of play.zones) {
      if (zone.kind === 'ring' || !seen(zone.x, zone.z)) continue;
      if (zone.kind === 'geyser') {
        const spark = zone.biome === 1;
        const burst = pulse(zone.id, 0.9);
        for (let i = 0; i < 5; i++) {
          const h = (t * 0.85 + i / 5) % 1;
          const s = 0.09 * Math.sin(h * Math.PI) * (1 + burst);
          const a = i * 2.4 + t * 1.3;
          pen.box(spark ? (i % 2 === 0 ? 0xffe066 : 0xffffff) : i % 2 === 0 ? 0x9be7ff : 0xffffff,
            zone.x + Math.cos(a) * 0.45, zone.y + 0.15 + h * (2.6 + 2 * burst), zone.z + Math.sin(a) * 0.45, s, s * 3, s, 0, a, 2);
        }
        pen.glow(spark ? 0xffd43b : 0x9be7ff, zone.x, zone.y + 0.3, zone.z, 1.5 + 0.25 * Math.sin(t * 3 + zone.note) + 2.4 * burst, camera);
      } else {
        const flash = pulse(zone.id, zone.kind === 'bell' ? 1.2 : 0.6);
        if (!flash) continue;
        const hue = zone.kind === 'piano' ? [0xff8787, 0xffa94d, 0xffe066, 0x8ce99a, 0x66d9e8, 0x74c0fc, 0xb197fc, 0xf783ac][zone.note % 8]
          : zone.kind === 'ice' ? 0x9be7ff : 0xffd45e;
        pen.glow(hue, zone.x, zone.y + 0.25, zone.z, 1.2 + 2.6 * flash, camera);
        if (zone.kind === 'piano') {
          // A little voxel note pops out of the key
          const rise = (1 - flash) * 1.4;
          pen.box(hue, zone.x, zone.y + 0.5 + rise, zone.z, 0.2, 0.16, 0.12, 0.3, t * 2, 1.8);
          pen.box(hue, zone.x + 0.08, zone.y + 0.72 + rise, zone.z, 0.05, 0.4, 0.05, 0, t * 2, 1.8);
        }
      }
    }

    // Parade Bell: the golden clapper swings and the bell glows while the parade is on
    const bell = play.bell;
    if (seen(bell.x, bell.z)) {
      const age = t - this.bellRungAt;
      const ringing = age >= 0 && age < 2.6 ? 1 - age / 2.6 : 0;
      const swing = Math.sin(age * 11) * 0.7 * ringing;
      pen.box(0xffe9a8, bell.x + Math.sin(swing) * 0.28, bell.y - 0.62 - (1 - Math.cos(swing)) * 0.1, bell.z + 0.12, 0.16, 0.3, 0.16, swing, 0, 1.5);
      pen.glow(0xffd45e, bell.x, bell.y, bell.z + 0.12, 1.3 + 0.2 * Math.sin(t * 2.1) + 2.8 * ringing, camera);
    }

    // Banana Lab buddies: silver goggles, blue overalls, waving and hopping (faster when Violet visits)
    for (let i = 0; i < this.buddySpots.length; i++) {
      const b = this.buddySpots[i];
      if (!seen(b.x, b.z)) continue;
      const dx = w ? w.position.x - b.x : 0, dz = w ? w.position.z - b.z : 1;
      const excited = this.exploring && w ? Math.hypot(dx, dz) < 6 : false;
      const yaw = excited ? Math.atan2(dx, dz) : i * 1.7 + Math.sin(t * 0.4 + i) * 0.6;
      const hop = Math.abs(Math.sin(t * (excited ? 5.2 : 2.6) + i * 1.3)) * (excited ? 0.42 : 0.2);
      const fx = Math.sin(yaw), fz = Math.cos(yaw);
      const sx = Math.cos(yaw), sz = -Math.sin(yaw);
      const y = b.y + hop;
      pen.box(0xffd43b, b.x, y + 0.47, b.z, 0.42, 0.5, 0.34, 0, yaw);
      pen.box(0xffd43b, b.x, y + 0.76, b.z, 0.32, 0.1, 0.26, 0, yaw);
      pen.box(0x3b5bdb, b.x, y + 0.24, b.z, 0.44, 0.22, 0.36, 0, yaw);
      pen.box(0x3b5bdb, b.x + fx * 0.16, y + 0.4, b.z + fz * 0.16, 0.2, 0.12, 0.06, 0, yaw);
      pen.box(0x343a40, b.x, y + 0.58, b.z, 0.44, 0.06, 0.36, 0, yaw);
      pen.box(0xced4da, b.x + fx * 0.17, y + 0.58, b.z + fz * 0.17, 0.2, 0.2, 0.06, 0, yaw, 1.3);
      pen.box(0xffffff, b.x + fx * 0.19, y + 0.58, b.z + fz * 0.19, 0.13, 0.13, 0.05, 0, yaw, 1.4);
      pen.box(0x5c3d2e, b.x + fx * 0.21, y + 0.58, b.z + fz * 0.21, 0.06, 0.06, 0.04, 0, yaw);
      for (const side of [-1, 1]) {
        pen.box(0x212529, b.x + sx * 0.11 * side, y + 0.07, b.z + sz * 0.11 * side, 0.13, 0.1, 0.2, 0, yaw);
        // Left arm waves hello; the right one swings with the hop
        const wave = side < 0 ? 2.2 + Math.sin(t * (excited ? 9 : 5) + i) * 0.5 : 0.5 + hop;
        pen.box(0xffd43b, b.x + sx * 0.29 * side, y + 0.5 + (side < 0 ? 0.16 : 0), b.z + sz * 0.29 * side, 0.08, 0.3, 0.08, -wave * side, yaw);
      }
    }

    // Spirit Forest swarms: glowing fireflies swirl above a few bouncing soot sprites
    for (let n = 0; n < this.swarms.length; n++) {
      const s = this.swarms[n];
      if (!seen(s.pos.x, s.pos.z)) continue;
      const spread = 1 + s.scatter * 1.6;
      for (let i = 0; i < 6; i++) {
        const a = t * (1.1 + 0.17 * i) + i * 1.05 + n;
        const r = (0.45 + 0.25 * Math.sin(t * 0.9 + i * 2)) * spread;
        const x = s.pos.x + Math.cos(a) * r, z = s.pos.z + Math.sin(a) * r;
        const y = s.pos.y + 0.35 * Math.sin(t * 1.7 + i * 2.1) + s.scatter * 0.4;
        const hue = i % 2 ? FIREFLY_TEAL : FIREFLY_GOLD;
        pen.box(hue, x, y, z, 0.07, 0.07, 0.07, a, a, 2.2);
        pen.glow(hue, x, y, z, 0.5 + 0.15 * Math.sin(t * 5.2 + i * 1.9), camera);
      }
      for (let i = 0; i < 3; i++) {
        const a = -t * 0.8 + (i * Math.PI * 2) / 3 + n;
        const r = 0.95 * spread;
        const x = s.pos.x + Math.cos(a) * r, z = s.pos.z + Math.sin(a) * r;
        const y = s.home.y - 1.12 + Math.abs(Math.sin(t * 4.2 + i * 1.4 + n)) * 0.26;
        pen.box(0x1f1b2e, x, y, z, 0.2, 0.2, 0.2, t * 2 + i, a);
        pen.box(0xffffff, x, y + 0.03, z, 0.22, 0.05, 0.1, t * 2 + i, a, 1.4);
      }
    }
  }

  private startPipZoomies(): void {
    const pip = this.pets.find(p => p.id === 'pip' && p.root.visible);
    const w = this.walker;
    if (!pip || !w) return;
    this.bedVisit.wake(pip);
    const p = pip.root.position;
    const beside = this.exploring && Math.hypot(p.x-w.position.x,p.z-w.position.z) < 3.2;
    this.zoomies.start(pip,beside ? w.position.clone() : undefined);
    this.spawnEmotes(p.clone().setY(p.y+pip.height*0.7),2,2,0.7);
    this.loop.requestFrame();
  }

  /** The Sky-Crate Violet can whack right now: under her aim, or simply the one she walked up to. */
  private crateTarget(): SkyCrate | undefined {
    if (!this.exploring || !this.walker) return;
    const aimed = this.crates.pick(this.raycaster.ray,Infinity);
    if (aimed && this.withinReach(aimed.base)) return aimed;
    return this.crates.nearest(this.walker.position,2.3);
  }

  /** One Crystal-Pickaxe hit: wobble + sparkle flash + chime; the last hit is the confetti shatter. */
  private strikeCrate(crate: SkyCrate, demo = false): number {
    const hits = this.crates.strike(crate);
    if (!hits) return 0;
    const origin = crate.base.clone();
    origin.y += 0.55;
    const smashed = hits >= SKY_CRATE_HITS;
    const colors = skyCrateConfetti();
    this.harvest.whack(origin,colors,smashed ? 9 : 0);
    this.spawnEmotes(origin,0,smashed ? 6 : 1+hits,smashed ? 1.1 : 0.6);
    const w = this.walker;
    if (w && this.exploring && !demo) w.heading = Math.atan2(crate.base.x-w.position.x,crate.base.z-w.position.z);
    this.callbacks.onCrateHit?.(hits,crate.arena);
    if (smashed) {
      for (let i = 0; i < 70; i++) {
        const a = i*2.399963, out = 1.2+(i%7)*0.5;
        this.spawnParticle(origin.x,origin.y,origin.z,Math.cos(a)*out,2.2+(i%9)*0.45,Math.sin(a)*out,
          1.1+(i%5)*0.16,0.09+(i%4)*0.03,colors[i%colors.length],6.5,0.6,-0.4,'crate-confetti');
      }
      this.startPipZoomies();
      this.callbacks.onSmashCrate?.(crate.arena);
    }
    this.loop.requestFrame();
    return hits;
  }

  public igniteBeacon(finish: () => void): void {
    if (!this.island) { finish(); return; }
    this.ignition = { start: performance.now(), finish };
    this.setGear('gods-eye');
    if (this.controls) this.controls.enabled = false;
    this.refreshPinVisibility();
    const p = this.island.anchors.plaza;
    this.glideCamera(new THREE.Vector3(p.x + 10, 15, p.z + 25), new THREE.Vector3(p.x, 6, p.z), 650);
    if (this.progression.nextArenaIndex) this.beaconShown[this.progression.nextArenaIndex - 1] = 0;
  }

  private updateFestival(island: FrostcrystalIslandSpec, now: number): void {
    if (this.rewards.vaultClaimed && this.elapsed >= this.nextMeteor) {
      this.nextMeteor = this.elapsed + 4;
      for (let i = 0; i < 12; i++) this.spawnParticle(-36 - i * 0.44, 26 + i * 0.1, -30, 30, -7, 0,
        1.8, 0.38 - i * 0.026, i % 2 ? 0xffe888 : 0xffffff, 0, 0, 0);
    }
    if (!this.ignition) return;
    const p = Math.min(1,(now-this.ignition.start)/1600);
    const beam = island.beaconBeamRef;
    const mat = beam.material as THREE.MeshBasicMaterial;
    const pulse = Math.sin(p*Math.PI);
    beam.scale.set(1+3*pulse,1+1.4*pulse,1+3*pulse);
    beam.position.y = 4.7 + beam.scale.y * 6.5;
    mat.opacity = 0.13 + 0.84*pulse;
    mat.color.setHSL(p,0.95,0.7);
    const next = this.progression.nextArenaIndex;
    if (next) this.beaconShown[next-1] = THREE.MathUtils.smoothstep(p,0.5,0.9);
    for (let i=0;i<10;i++) {
      const a = (i/10 + p)*Math.PI*2;
      this.spawnParticle(beam.position.x+Math.cos(a)*p*11,1+p,beam.position.z+Math.sin(a)*p*11,
        0,3,0,0.48,0.18,i%2 ? 0xffbf5c : 0x96fff4,1,0,0);
    }
    if (p >= 1) {
      this.afterRender = this.ignition.finish;
      this.ignition = undefined;
      if (this.controls) this.controls.enabled = true;
      this.applyProgressToScene();
    }
  }

  private cancelSkyPress = (): void => { this.skyPress = undefined; };

  private onPointerDown = (e: PointerEvent): void => {
    this.skyPress = this.gear === 'gods-eye' && !this.inFlight && !this.loop.isPaused() &&
      !this.focusModeHidden && e.button === 0 && e.isPrimary !== false ? { id: e.pointerId } : undefined;
    this.pointerDownPos = { x: e.clientX, y: e.clientY };
    this.pointerButton = e.button;
    if (e.pointerType) this.lastPointerType = e.pointerType;
    this.swallowClick = false;
    if (this.inFlight) return;
    if (this.exploring) {
      if (this.gear === 'explore-1p' && this.lastPointerType !== 'touch') {
        // Locked: the click acts at the centre reticle, there is nothing to drag
        if (this.pointerLocked) return;
        // Unlocked: a click on the world takes the mouse back, and that one click does nothing else.
        // The drag below still starts, so if the browser refuses the lock (sandboxed iframe, headless,
        // no Pointer Lock API) the very same press is an ordinary click-drag look / tap again.
        if (e.button === 0 && !this.lockUnavailable() && this.acquirePointerLock()) this.swallowClick = true;
      }
      this.drag = { ...this.pointerDownPos };
      this.renderer?.domElement.setPointerCapture?.(e.pointerId);
      return;
    }
    // Any press on the island skips a Star lock-in cinematic (everything lands instantly)
    if (this.isCelebrating()) {
      this.finishCelebrationsNow();
      this.celebrationSkipped = true;
    }
    // User manual drag cancels any active camera auto-glide
    this.camLerpPos = null;
    this.camLerpTarget = null;
    this.zoomGoal = null;
    this.zoomTargetGoal = null;
  };

  private onContextMenu = (e: MouseEvent): void => {
    if (this.buildMode || this.exploring) {
      e.preventDefault();
    }
  };

  private onPointerMove = (e: PointerEvent): void => {
    if (this.skyPress && Math.hypot(e.clientX - this.pointerDownPos.x, e.clientY - this.pointerDownPos.y) >= 6) {
      this.cancelSkyPress();
      this.viewIsHero = false;
    }
    if (this.pointerLocked && this.gear === 'explore-1p') {
      // Look is driven by the raw `mousemove` deltas; the reticle stays dead centre
      this.aim.set(0,0);
      return;
    }
    if (this.exploring && this.drag) {
      this.yaw -= (e.clientX - this.drag.x)*0.007;
      const [minP, maxP] = this.gear === 'explore-1p' ? [-0.85, 1.32] : [-0.22, 1.0];
      this.pitch = THREE.MathUtils.clamp(this.pitch + (e.clientY-this.drag.y)*0.004, minP, maxP);
      this.drag = { x:e.clientX, y:e.clientY };
      this.aim.set(0,0);
      return;
    }
    if ((!this.buildMode && !this.exploring) || !this.renderer) return;
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.aim.set(((e.clientX-rect.left)/rect.width)*2-1, 1-((e.clientY-rect.top)/rect.height)*2);
  };

  private withinReach(target: THREE.Vector3): boolean {
    if (this.gear === 'build') {
      // Diorama mode can reach the entire plot, including its harvestable rim.
      return Math.max(Math.abs(target.x-TERRACE_CENTER.x),Math.abs(target.z-TERRACE_CENTER.z)) <= 7.5;
    }
    if (!this.walker) return false;
    const hand = this.walker.position.clone();
    hand.y += this.walker.lift + 1;
    return hand.distanceTo(target) <= REACH;
  }

  private targetCell(tool: 'place' | 'mine'): BuildPickHit | null {
    const hit = this.buildTerrace?.pickCell(this.raycaster,tool);
    if (!hit || !this.withinReach(cellCenter(hit.x,hit.y,hit.z))) return null;
    if (tool === 'place' && this.exploring && this.walker?.overlaps(hit)) return null;
    return hit;
  }

  private resourceTarget(): ResourceNode | undefined {
    const ray = this.raycaster;
    const node = this.harvest.pick(ray.ray,Infinity);
    if (!node || !this.withinReach(node.base) || !this.buildTerrace) return;
    return this.harvest.pick(ray.ray,this.buildTerrace.obstructionDistance(ray));
  }

  private strikeResource(node: ResourceNode): void {
    if (!this.walker || !this.withinReach(node.base)) return;
    const hit = this.harvest.strike(node);
    if (!hit) return;
    this.callbacks.onPickaxe?.(hit);
    const p = this.walker.position;
    if (this.exploring) this.walker.heading = Math.atan2(node.base.x-p.x,node.base.z-p.z);
  }

  private updateBuildAim(camera: THREE.PerspectiveCamera, island: FrostcrystalIslandSpec): void {
    if ((!this.buildMode && !this.exploring) || this.inFlight || !this.walker) return;
    camera.updateMatrixWorld();
    this.raycaster.setFromCamera(this.aim,camera);
    const mining = this.resourceTarget();
    const crate = mining ? undefined : this.crateTarget();
    if (this.exploring && this.prompt) {
      this.prompt.classList.toggle('resource-prompt',!!mining || !!crate);
      if (mining) {
        const name = { geode:'Crystal Geode', vein:'Amethyst Vein', log:'Star-Pine Log' }[mining.kind];
        const label = name + '   ' + '◆'.repeat(mining.hits) + '◇'.repeat(3-mining.hits);
        this.prompt.hidden = false;
        if (this.prompt.textContent !== label) this.prompt.textContent = label;
        this.interact = () => this.strikeResource(mining);
      } else if (crate) {
        const label = 'Sky-Crate   ' + '◆'.repeat(crate.hits) + '◇'.repeat(SKY_CRATE_HITS-crate.hits);
        this.prompt.hidden = false;
        if (this.prompt.textContent !== label) this.prompt.textContent = label;
        this.interact = () => { this.strikeCrate(crate); };
      } else {
        const place = this.updatePrompt(island,this.walker.position);
        const chop = place || this.buildMode ? undefined : this.chopTarget();
        if (chop) {
          // No room prop, gate or station to press E on: the tree / rock / bush under the reticle shows
          // its chop pips (Pip trotting alongside never hides it)
          const name = { tree:'Snow Pine', rock:'Frost Boulder', bush:'Snow-Bush' }[chop.kind];
          const label = name + '   ' + '◆'.repeat(chop.hits) + '◇'.repeat(chop.hitsToBreak-chop.hits);
          this.prompt.classList.add('resource-prompt');
          this.prompt.hidden = false;
          if (this.prompt.textContent !== label) this.prompt.textContent = label;
          this.interact = () => this.strikeChop(chop);
        }
      }
    }
    if (this.buildMode) {
      this.hover = mining ? null : this.targetCell(this.buildTool);
      this.buildTerrace?.setHoveredHit(this.hover);
    }
  }

  /**
   * v5.2: the decorative pine / boulder / snow-bush under the tap (3rd person) or the centre reticle
   * (1st person), if Violet is close enough to swing at it. Landmarks, buildings, Bridge Gate
   * Pedestals, bridges and Pip's Yard fence are never in this registry, so they can never be chopped.
   */
  private chopTarget(): ChopProp | undefined {
    const w = this.walker, island = this.island;
    // Indoors there is nothing to chop, and a swing never reaches a bush through the wall
    if (!w || !island || !this.exploring || this.interiorZone) return;
    const ray = this.raycaster;
    const prop = this.harvest.pickProp(ray.ray,this.buildTerrace?.obstructionDistance(ray) ?? Infinity);
    if (!prop) return;
    const p = w.position;
    const gap = Math.hypot(prop.base.x-p.x,prop.base.z-p.z) - prop.radius;
    if (gap > REACH*0.62 || Math.abs(prop.base.y-p.y) > 2.5) return;
    return prop;
  }

  private strikeChop(prop: ChopProp): void {
    const w = this.walker, island = this.island;
    if (!w || !island) return;
    const result = this.harvest.strikeProp(prop);
    if (!result.hits) return;
    // The prop leaves the static island batch and wobbles through the shared Meadow pool instead
    island.setChoppableHidden(prop.id,true);
    if (result.broke) {
      // Felled: its trunk cells open up this very frame
      island.walkMap.setObstacle(prop.cells,false);
      for (let i = 0; i < 10; i++) {
        const a = Math.random()*Math.PI*2, s = 0.5+Math.random()*1.1;
        this.spawnParticle(prop.base.x,prop.base.y+0.4+Math.random()*Math.min(2,prop.height*0.6),prop.base.z,
          Math.cos(a)*s,1.2+Math.random()*1.6,Math.sin(a)*s,0.7+Math.random()*0.5,0.09+Math.random()*0.06,
          prop.colors[i%prop.colors.length],6.5,0.25,0);
      }
    }
    if (this.gear !== 'explore-1p') w.heading = Math.atan2(prop.base.x-w.position.x,prop.base.z-w.position.z);
    this.callbacks.onChop?.(prop.kind,result.hits,result.broke,result.blocks);
    this.loop.requestFrame();
  }

  /** Regrown props block their cells again; settled ones hand their voxels back to the static batch. */
  private syncChoppables(): void {
    const island = this.island;
    if (!island) return;
    for (const prop of this.harvest.regrown) island.walkMap.setObstacle(prop.cells,true);
    for (const prop of this.harvest.settled) island.setChoppableHidden(prop.id,false);
  }

  /** Live props (wobbling, regrowing) and the stumps of felled ones, all on the shared Meadow pool. */
  private drawChoppables(pen: MeadowBatch, island: FrostcrystalIslandSpec, camera: THREE.Camera): void {
    const eye = camera.position;
    const isAurora = this.skyMode === 'aurora';
    const stumpLight = isAurora ? 0.36 : 0.50;
    const baseLight = isAurora ? 0.30 : 0.42;
    for (const prop of this.harvest.props) {
      if (!prop.live && !prop.cooldown) continue;
      const { x,y,z } = prop.base;
      if (Math.abs(x-eye.x) > 90 || Math.abs(z-eye.z) > 90) continue;
      if (prop.cooldown) {
        // Felled: a little stump / rubble / snow tuft marks where it will grow back
        const [dark,pale] = prop.colors;
        if (prop.kind === 'tree') {
          pen.box(dark,x,y+0.16,z,0.56,0.32,0.56,0,0,stumpLight);
          pen.box(0xe9c79a,x,y+0.335,z,0.44,0.04,0.44,0,0,stumpLight+0.08);
          pen.box(0xb98a5c,x,y+0.36,z,0.2,0.02,0.2,0,0.6,stumpLight+0.08);
        } else if (prop.kind === 'rock') {
          pen.box(dark,x-0.18,y+0.09,z+0.08,0.34,0.18,0.3,0,0.4,stumpLight);
          pen.box(pale ?? dark,x+0.2,y+0.07,z-0.12,0.24,0.14,0.26,0,-0.3,stumpLight);
        } else pen.box(pale ?? dark,x,y+0.06,z,0.5,0.12,0.5,0,0.5,stumpLight+0.05);
        continue;
      }
      const spec = island.choppables[prop.id-1];
      if (!spec) continue;
      const g = prop.growth;
      // Wobble about the base: a damped rock toward the side the swing came from
      const roll = prop.lean * prop.flash * 0.11 * Math.sin(prop.flash*9) * (prop.kind === 'tree' ? 1 : 0.6);
      const s = Math.sin(roll), c = Math.cos(roll);
      // Compensate for MeadowBatch's +0.64 self-emissive lift + subtle vertical AO so wobbling trees match static neighbors
      const flashBoost = prop.flash * 0.16;
      const invH = 1 / Math.max(1, prop.height);
      for (const b of spec.boxes) {
        const dx = (b.cx-x)*g, dy = (b.cy-y)*g;
        const aoShade = 0.80 + 0.20 * Math.min(1, Math.max(0, (b.cy - y) * invH));
        pen.box(b.color,x+dx*c-dy*s,y+dx*s+dy*c,z+(b.cz-z)*g,b.sx*g,b.sy*g,b.sz*g,roll,b.yaw ?? 0,baseLight*aoShade+flashBoost);
      }
    }
  }

  private usePickaxeOrPlace(): boolean {
    if (!this.walker || !(this.gear === 'build' || this.exploring)) return false;
    const node = this.resourceTarget();
    if (node) {
      this.strikeResource(node);
      return true;
    }
    const crate = this.crateTarget();
    if (crate) {
      this.strikeCrate(crate);
      return true;
    }
    const action = this.pointerButton === 2 || !this.buildMode ? 'mine' : this.buildTool;
    const hit = this.targetCell(action);
    if (!hit) {
      // Nothing of Pip's Yard under the reticle: a decorative tree / rock / snow-bush takes the swing
      const chop = this.chopTarget();
      if (chop) this.strikeChop(chop);
      return !!chop;
    }
    const { x,y,z } = hit;
    if (hit.kind === 'mine') {
      const block = this.placedBlocks.find(b => b.x === x && b.y === y && b.z === z);
      if (block) {
        this.harvest.mine(block);
        this.callbacks.onBuildMine?.({ x,y,z });
      }
    } else {
      const count = this.placedBlocks.length;
      this.callbacks.onBuildPlace?.({ x,y,z });
      if (this.placedBlocks.length > count) this.placing = 1;
    }
    return true;
  }

  private onWheel = (e: WheelEvent): void => {
    if (!this.camera || !this.controls) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    // Normalize mouse wheels (big line/page steps) and trackpads (tiny pixel deltas) to one feel
    let dy = e.deltaY;
    if (e.deltaMode === 1) dy *= 16;
    else if (e.deltaMode === 2) dy *= 100;
    dy = Math.max(-120, Math.min(120, dy));
    if (this.inFlight || this.isCelebrating()) return;
    if (this.exploring) {
      const now = performance.now();
      const fresh = now - this.lastExploreWheel > 180;
      this.lastExploreWheel = now;
      if (this.gear === 'explore-1p') {
        // Scrolling back out of 1st person returns to the chase camera at its closest boom
        if (dy > 0 && fresh) {
          this.zoom = EXPLORE_3P_MIN_DISTANCE;
          this.togglePerspective();
        }
        return;
      }
      // A fresh scroll-in once the chase camera is already all the way in steps into 1st person
      if (dy < 0 && fresh && this.gear === 'explore-3p' && this.zoom <= EXPLORE_3P_MIN_DISTANCE + 1e-6) {
        this.togglePerspective();
        return;
      }
      this.zoom = exploreWheelZoom(this.zoom, dy);
      return;
    }
    const current = this.zoomGoal ?? this.camera.position.distanceTo(this.controls.target);
    this.zoomGoal = Math.max(MIN_CAM_DISTANCE, Math.min(MAX_CAM_DISTANCE, current * Math.exp(dy * 0.0011)));
    if (this.targetIsHero && this.island) {
      // Zooming in dollies toward the living plaza & lagoon instead of the middle of the keel
      const k = 1 - THREE.MathUtils.smoothstep(this.zoomGoal, 24, 56);
      this.zoomTargetGoal = this.island.heroCameraTarget.clone().lerp(this.island.closeupCameraTarget, k);
    }
    this.camLerpPos = null;
    this.camLerpTarget = null;
    this.viewIsHero = false;
  };

  private onKeyDown = (e: KeyboardEvent): void => {
    if (this.disposed || e.altKey) return;
    if (e.repeat) {
      if (this.exploring && this.keys.has(e.key.toLowerCase())) e.preventDefault();
      return;
    }
    if (isTypingTarget(e.target)) return;
    // Shortcuts belong to the island view: never fire underneath an open arena/shop/parent overlay
    const overlay = document.getElementById('overlay-backdrop');
    if (overlay && !overlay.hidden) return;

    const key = e.key.toLowerCase();
    if ((e.ctrlKey || e.metaKey) && key === 'z' && this.buildMode) {
      this.callbacks.onBuildUndo?.();
      e.preventDefault();
      return;
    }
    if (e.ctrlKey || e.metaKey) return;

    if (this.inFlight || this.isCelebrating() || this.loop.isPaused()) return;
    if (key === 'h' && !e.isComposing && !isTypingTarget(document.activeElement)) {
      this.warpHome();
      return;
    }
    if (key === 'm') { this.toggleExplore(); return; }
    if (key === 'v') { this.togglePerspective(); return; }
    if (this.gear === 'gods-eye' && ['a','s','d','w','arrowleft','arrowright','arrowup','arrowdown'].includes(key)) {
      this.walker?.stop();
      this.clearGatePrompt();
      return;
    }
    if (this.exploring) {
      if (key === 'e') { this.interact?.(); return; }
      if (['a','s','d','w','arrowleft','arrowright','arrowup','arrowdown',' '].includes(key)) {
        e.preventDefault();
        this.keys.add(key);
        if (key === ' ') this.walker?.jump();
        return;
      }
    }
    if (key === 'b') {
      this.callbacks.onToggleBuildMode?.();
      e.preventDefault();
      return;
    }
    if (key === 'escape' && this.buildMode) {
      this.callbacks.onToggleBuildMode?.();
      e.preventDefault();
      return;
    }
    if (this.buildMode && (key === '-' || key === '=')) {
      this.callbacks.onBuildSelectSlot?.(key === '-' ? 10 : 11);
      e.preventDefault();
      return;
    }
    if (this.buildMode && key >= '0' && key <= '9' && key.length === 1) {
      this.callbacks.onBuildSelectSlot?.((Number(key) + 9) % 10);
      e.preventDefault();
      return;
    }

    if (key >= '0' && key <= '5' && key.length === 1) {
      const arenaIndex = Number(key);
      this.callbacks.onSelectLandmark(arenaIndex);
      e.preventDefault();
    } else if (key === 'l') {
      // Route through the HUD toggle so the choice is saved exactly like a tap on the sky button
      const btn = document.querySelector<HTMLElement>('[data-action="toggle-sky"]');
      if (btn) btn.click();
      else this.setSkyMode(this.skyMode === 'day' ? 'aurora' : 'day');
      e.preventDefault();
    } else if (key === 'r' && !this.buildMode) {
      this.resetCameraView();
      e.preventDefault();
    }
  };

  private onPointerUp = (e: PointerEvent): void => {
    const press = this.skyPress;
    this.cancelSkyPress();
    if (!this.renderer || !this.camera || !this.island) return;
    this.drag = undefined;
    if (this.swallowClick) {
      // The click that took the mouse back: it only re-locks, it never swings, walks or opens anything
      this.swallowClick = false;
      return;
    }
    if (this.inFlight) return;
    // Locked 1st person: the action lands at the centre reticle (the hidden cursor never moves)
    const reticle = this.pointerLocked && this.gear === 'explore-1p';
    const dist = reticle ? 0 : Math.hypot(e.clientX - this.pointerDownPos.x, e.clientY - this.pointerDownPos.y);
    const skippedCelebration = this.celebrationSkipped;
    this.celebrationSkipped = false;
    if (dist > 8) {
      this.viewIsHero = false;
      return; // Dragging orbit, not tapping
    }
    if (skippedCelebration) {
      // A skip-tap only skips: it heads straight back to the Hub view and never opens whatever was under the finger
      if (!this.buildMode) this.returnToHubView();
      return;
    }
    if (this.gear === 'gods-eye' && (!press || press.id !== e.pointerId || dist >= 6 || e.button !== 0 ||
        this.focusModeHidden || this.loop.isPaused())) return;

    const rect = this.renderer.domElement.getBoundingClientRect();
    const ndc = reticle ? new THREE.Vector2(0, 0) : new THREE.Vector2(
      ((e.clientX - rect.left) / rect.width) * 2 - 1,
      -((e.clientY - rect.top) / rect.height) * 2 + 1,
    );
    this.raycaster.setFromCamera(ndc, this.camera);

    this.aim.copy(ndc);
    if (this.usePickaxeOrPlace()) return;
    if (this.buildMode && !this.exploring) return;

    // v5.2: a click aimed at the interactive prop of the room she is standing in uses it
    if (this.exploring && this.walker) {
      const room = this.interiorPropInReach(this.walker.position);
      if (room && this.raycaster.ray.distanceSqToPoint(this.tmpVec.set(room.prop.x, room.prop.y, room.prop.z)) < 1.2 * 1.2) {
        this.useInteriorProp(room);
        return;
      }
      // v6: a tap / reticle click on the Weekly Ring prop she is standing beside uses it
      const ringTarget = this.interiorZone ? null : this.ringTargetNear(this.island, this.walker.position);
      if (ringTarget && this.raycaster.ray.distanceSqToPoint(ringTarget.point) < ringTarget.reach * ringTarget.reach) {
        ringTarget.act();
        return;
      }
    }

    // One ray, nearest tappable thing wins: pets, toys, then landmarks
    const island = this.island;
    const exploreRadius = EXPLORE_CULL_RADIUS[this.renderDistance];
    const exploreFogFar = EXPLORE_FOG_RANGE[this.renderDistance][1];
    const inExploreRange = (x: number, z: number, pad = 0): boolean => {
      if (!this.exploring || !this.walker) return true;
      const d = Math.hypot(x - this.walker.position.x, z - this.walker.position.z);
      return d <= Math.min(exploreRadius + pad, exploreFogFar);
    };
    const isChunkShown = (x: number, z: number): boolean =>
      !this.exploring || island.chunkController.isPointVisible(x, z);

    const targets: THREE.Object3D[] = [];
    for (const p of this.pets) {
      if (p.root.visible && inExploreRange(p.root.position.x, p.root.position.z, 2)) {
        targets.push(p.hitCollider);
      }
    }
    for (const toy of island.toys) {
      if (
        (!toy.decorId || this.unlockedDecor.has(toy.decorId)) &&
        inExploreRange(toy.anchor.x, toy.anchor.z, 3) &&
        isChunkShown(toy.anchor.x, toy.anchor.z)
      ) {
        targets.push(toy.hitCollider);
      }
    }
    const vaultPos = island.progression.vault.center;
    if (
      (!this.exploring || island.crownGroup.visible) &&
      inExploreRange(vaultPos.x, vaultPos.z, 6) &&
      isChunkShown(vaultPos.x, vaultPos.z)
    ) {
      targets.push(island.progression.vault.hitCollider);
    }
    // Bridge Gate Pedestals at the Sanctuary rim: tapping one is the same as tapping its station
    for (const gate of island.playground.pedestals) {
      if (inExploreRange(gate.position.x, gate.position.z, 3) && isChunkShown(gate.position.x, gate.position.z)) {
        targets.push(gate.hitCollider);
      }
    }
    for (const l of island.landmarks) {
      if (this.exploring) {
        if (l.spireEmissiveMeshRef.parent && !l.spireEmissiveMeshRef.parent.visible) continue;
        const hx = l.hitCollider.position.x;
        const hz = l.hitCollider.position.z;
        if (!inExploreRange(hx, hz, 3) || !isChunkShown(hx, hz)) continue;
      }
      targets.push(l.hitCollider, l.spireEmissiveMeshRef);
    }

    const hits = this.raycaster.intersectObjects(targets, false);
    if (reticle) {
      // Reticle clicks never tap-to-walk (WASD drives): with nothing under the dot she just swings
      if (!hits.length) {
        this.harvest.swing = 1;
        return;
      }
    } else if (this.gear === 'gods-eye' && this.walker && !hits.length) {
      const point = island.walkMap.pick(this.raycaster.ray, true);
      if (point && this.walker.hopTo(point)) {
        this.clearGatePrompt();
        this.showStuck(false);
        this.zoomies.stop();
        this.petRoute = [];
      }
      return;
    } else if (this.exploring && this.walker) {
      const point = island.walkMap.pick(this.raycaster.ray);
      if (
        point &&
        inExploreRange(point.x, point.z, 8) &&
        (!hits.length || point.distanceTo(this.camera.position) < hits[0].distance)
      ) {
        this.walker.walkTo(point);
        return;
      }
    }
    if (hits.length === 0) return;
    // Pets get priority over anything they stand in front of or inside (plaza, porch)
    const hit = hits.find((h) => typeof h.object.userData.petId === 'string') ?? hits[0];
    const data = hit.object.userData as {
      petId?: PetId;
      toyId?: string;
      crownVault?: boolean;
      arenaIndex?: number;
    };

    if (data.petId) {
      const pet = this.pets.find((p) => p.id === data.petId);
      if (pet) {
        if (pet.id === 'pip') {
          this.bedInvitation = this.elapsed + 12;
          this.startPipZoomies();
        }
        pet.triggerChirp();
        this.spawnEmotes(this.tmpVec.copy(pet.root.position).setY(pet.root.position.y + pet.height + 0.3), 4, 4);
        this.callbacks.onTapPet(pet.id, pet.name);
      }
      return;
    }
    if (data.toyId) {
      const toy = island.toys.find((t) => t.id === data.toyId);
      if (toy) this.playToy(toy);
      return;
    }
    if (data.crownVault) {
      this.tapVault();
      return;
    }
    if (typeof data.arenaIndex === 'number') {
      this.callbacks.onSelectLandmark(data.arenaIndex);
    }
  };

  private playToy(toy: IslandToySpec): void {
    this.toyTimers.set(toy.id, 1.6);
    this.callbacks.onPlayToy?.(toy.kind, toy.id);
    const a = toy.anchor;
    const rnd = (lo: number, hi: number): number => lo + Math.random() * (hi - lo);
    if (toy.kind === 'fountain') {
      // Burst of sparkling water-gems
      const gems = [0x7dd3fc, 0xc084fc, 0xf9a8d4, 0xffffff, 0xa5f3fc];
      for (let i = 0; i < 34; i++) {
        const ang = Math.random() * Math.PI * 2;
        const spd = rnd(0.8, 2.6);
        this.spawnParticle(
          a.x, a.y + 0.3, a.z,
          Math.cos(ang) * spd, rnd(3.2, 5.6), Math.sin(ang) * spd,
          rnd(1, 1.5), rnd(0.09, 0.16), gems[i % gems.length],
          8.5, 0.2, 0,
        );
      }
      this.spawnEmotes(this.tmpVec.copy(a).setY(a.y + 0.8), 0, 4);
    } else if (toy.kind === 'snowmen') {
      this.spawnEmotes(this.tmpVec.copy(a).setY(a.y + 0.9), 2, 3);
    } else if (toy.kind === 'cocoa') {
      for (let i = 0; i < 12; i++) {
        this.spawnParticle(
          a.x + rnd(-0.4, 0.4), a.y, a.z + rnd(-0.15, 0.15),
          rnd(-0.15, 0.15), rnd(0.5, 1.1), rnd(-0.15, 0.15),
          rnd(1.2, 2), rnd(0.1, 0.16), 0xffffff,
          0, 0.3, 1,
        );
      }
      this.spawnEmotes(this.tmpVec.copy(a).setY(a.y + 0.6), 3, 0);
    } else {
      for (let i = 0; i < 12; i++) {
        const ang = Math.random() * Math.PI * 2;
        this.spawnParticle(
          a.x, a.y, a.z,
          Math.cos(ang) * rnd(0.5, 1.4), rnd(1.6, 3), Math.sin(ang) * rnd(0.5, 1.4),
          rnd(0.8, 1.2), rnd(0.08, 0.12), i % 2 === 0 ? 0xffd45e : 0xfff1b8,
          6, 0.2, 0,
        );
      }
      this.spawnEmotes(this.tmpVec.copy(a).setY(a.y + 0.5), 1, 4);
    }
  }

  private handleResize = (): void => {
    if (this.disposed) return;
    const width = Math.max(320, this.container.clientWidth || window.innerWidth);
    const height = Math.max(240, this.container.clientHeight || window.innerHeight);

    if (this.renderer && this.camera) {
      const aspect = width / height;
      this.camera.aspect = aspect;
      this.camera.fov = this.gear === 'explore-1p' ? FIRST_PERSON_FOV : this.adaptiveFov(aspect);
      this.clipCamera(this.camera);
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(width, height);
      // Keep the whole archipelago framed while the player is still on the Hero Overlook
      if (this.viewIsHero && this.controls && !this.camLerpPos) {
        const hero = this.computeHeroPose();
        if (hero) {
          this.camera.position.copy(hero.pos);
          this.controls.target.copy(hero.target);
        }
      }
      this.pinLayer?.invalidateSizes();
      this.crownBannerCheckedAt = -Infinity;
    }
    if (this.fallbackCanvas) {
      this.fallbackCanvas.width = width;
      this.fallbackCanvas.height = height;
    }
    // Resizing clears the drawing buffer — while paused behind an overlay, paint one fresh backdrop frame
    this.loop.requestFrame();
  };

  // =========================================================================
  // 2D SAFE FALLBACK CANVAS — Charming 2.5D Illustrated Floating Island
  // =========================================================================
  private init2DSafeCanvas(): void {
    this.gear = 'gods-eye';
    const canvas = document.createElement('canvas');
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.display = 'block';
    canvas.style.cursor = 'pointer';
    canvas.width = Math.max(320, this.container.clientWidth || window.innerWidth);
    canvas.height = Math.max(240, this.container.clientHeight || window.innerHeight);
    canvas.addEventListener('click', this.onFallbackClick);
    this.container.appendChild(canvas);
    this.fallbackCanvas = canvas;
    this.fallbackCtx = canvas.getContext('2d');
  }

  private onFallbackClick = (e: MouseEvent): void => {
    if (!this.fallbackCanvas) return;
    const rect = this.fallbackCanvas.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * this.fallbackCanvas.width;
    const y = ((e.clientY - rect.top) / rect.height) * this.fallbackCanvas.height;
    for (const spot of this.fallbackHotspots) {
      if (Math.hypot(x - spot.x, y - spot.y) <= spot.r + 12) {
        this.callbacks.onSelectLandmark(spot.arenaIndex);
        return;
      }
    }
  };

  private render2DSafe(dt: number): void {
    const ctx = this.fallbackCtx;
    const canvas = this.fallbackCanvas;
    if (!ctx || !canvas) return;
    const w = canvas.width;
    const h = canvas.height;
    const isDay = this.skyMode === 'day';

    const petsArr = Array.from(this.unlockedPets);
    const baseScale = Math.max(0.45, Math.min(1.45, Math.min((w - 36) / 660, (h - 200) / 400)));
    const bob = Math.sin(this.elapsed * 1.4) * 5 * baseScale;
    const petHops = petsArr.map((_, idx) => Math.abs(Math.sin(this.elapsed * 3.5 + idx)) * 7.5 * baseScale);
    const layout = compute2DSafeLayout(w, h, petsArr.length, bob, petHops);
    const { cx, iy, scale } = layout;

    // Sky gradient
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    if (isDay) {
      grad.addColorStop(0, '#7dd3fc');
      grad.addColorStop(0.6, '#e0f2fe');
      grad.addColorStop(1, '#ede9fe');
    } else {
      grad.addColorStop(0, '#170a35');
      grad.addColorStop(0.55, '#311564');
      grad.addColorStop(1, '#4c1d95');
    }
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
    const overlay = this.rewards.eventOverlay ?? 'classic';
    if (overlay !== 'classic') {
      const look = EVENT_LOOKS[overlay];
      ctx.save();
      ctx.globalAlpha = 0.2;
      ctx.fillStyle = `#${look.tint.toString(16)}`;
      ctx.fillRect(0, 0, w, h);
      ctx.globalAlpha = 0.82;
      for (let i = 0; i < 36; i++) {
        const x = (i * 0.618 % 1) * w + Math.sin(this.elapsed + i) * 12;
        const y = ((i * 0.217 + this.elapsed * look.fall * 0.025) % 1) * h * 0.68;
        ctx.fillStyle = `#${look.colors[i % look.colors.length].toString(16)}`;
        ctx.fillRect(x, y, 2 + i % 3, 2 + i % 4);
      }
      ctx.restore();
    }

    // Aurora ribbons or sunbeams
    if (!isDay) {
      ctx.save();
      ctx.globalAlpha = 0.25;
      for (let r = 0; r < 2; r++) {
        ctx.fillStyle = r === 0 ? '#c084fc' : '#34d399';
        ctx.beginPath();
        ctx.moveTo(0, h * 0.22 + r * 35);
        for (let x = 0; x <= w; x += 60) {
          ctx.lineTo(x, h * 0.2 + r * 32 + Math.sin(x * 0.01 + this.elapsed + r) * 26);
        }
        ctx.lineTo(w, 0);
        ctx.lineTo(0, 0);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    } else {
      ctx.fillStyle = 'rgba(254, 240, 138, 0.45)';
      ctx.beginPath();
      ctx.arc(w * 0.84, h * 0.18, 48 * scale, 0, Math.PI * 2);
      ctx.fill();
    }

    // Floating snow sparkles
    ctx.fillStyle = 'rgba(255,255,255,0.72)';
    for (let i = 0; i < 36; i++) {
      const sx = ((i * 97 + this.elapsed * 18) % w);
      const sy = ((i * 61 + this.elapsed * 26) % h);
      ctx.fillRect(sx, sy, 3, 3);
    }

    // Island rock underside polygon
    ctx.fillStyle = '#4c2c7a';
    ctx.beginPath();
    ctx.moveTo(cx - 300 * scale, iy + 22 * scale);
    ctx.lineTo(cx + 300 * scale, iy + 22 * scale);
    ctx.lineTo(cx + 130 * scale, iy + 152 * scale);
    ctx.lineTo(cx, iy + 202 * scale);
    ctx.lineTo(cx - 130 * scale, iy + 152 * scale);
    ctx.closePath();
    ctx.fill();

    // Cascading waterfall ribbons
    ctx.fillStyle = 'rgba(125, 211, 252, 0.75)';
    ctx.fillRect(cx + 225 * scale, iy + 24 * scale, 22 * scale, 150 * scale);
    ctx.fillRect(cx - 255 * scale, iy + 24 * scale, 18 * scale, 135 * scale);

    // Snow meadow top ellipse
    ctx.fillStyle = '#f4f1ff';
    ctx.beginPath();
    ctx.ellipse(cx, layout.meadowCy, layout.meadowRx, layout.meadowRy, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#c4b5fd';
    ctx.lineWidth = 4 * scale;
    ctx.stroke();

    // Mini 16x16 mosaic easel preview on western terrace (clear of Forge & Cabin)
    const { easelX: ex, easelY: ey, easelSize: es, easelFrameRect: ef } = layout;
    ctx.fillStyle = '#fbbf24';
    ctx.fillRect(ef.left, ef.top, ef.right - ef.left, ef.bottom - ef.top);
    const cell = es / 16;
    for (let i = 0; i < 256; i++) {
      const pi = parseInt(this.mosaicPixels.charAt(i) || '0', 10);
      ctx.fillStyle = MOSAIC_PALETTE[pi] ?? '#fff';
      ctx.fillRect(ex + (i % 16) * cell, ey + Math.floor(i / 16) * cell, cell + 0.5, cell + 0.5);
    }

    // Clickable landmarks with frosted dark label pills (AA/AAA legible in Day & Aurora)
    this.fallbackHotspots = [];
    const labelFontPx = Math.max(11, Math.round(12.5 * scale));
    for (const n of layout.landmarks) {
      const done =
        n.arenaIndex === 0 ? this.readyCheckDone : this.completedArenas.has(n.arenaIndex);
      this.fallbackHotspots.push({
        arenaIndex: n.arenaIndex,
        x: n.x,
        y: n.y,
        r: n.r,
        label: n.label,
        icon: n.icon,
        color: n.color,
      });

      const isNext = n.arenaIndex !== 0 && this.progression.nextArenaIndex === n.arenaIndex;
      const dormant = n.arenaIndex !== 0 && !done && !isNext;
      if (isNext) {
        // Golden Sky-Beacon + breathing rose-gold ring on the next quest
        const beam = ctx.createLinearGradient(0, n.y - n.r - 64 * scale, 0, n.y - n.r);
        beam.addColorStop(0, 'rgba(251, 191, 36, 0)');
        beam.addColorStop(1, 'rgba(251, 191, 36, 0.62)');
        ctx.fillStyle = beam;
        ctx.fillRect(n.x - 7 * scale, n.y - n.r - 64 * scale, 14 * scale, 64 * scale);
        ctx.strokeStyle = `rgba(255, 180, 143, ${0.55 + 0.35 * Math.sin(this.elapsed * 3)})`;
        ctx.lineWidth = 4 * scale;
        ctx.beginPath();
        ctx.arc(n.x, n.y, n.r + 5 * scale, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.fillStyle = done ? '#fbbf24' : n.color;
      ctx.beginPath();
      ctx.arc(n.x, n.y, n.r, 0, Math.PI * 2);
      ctx.fill();
      if (dormant) {
        // Dormant station: a soft icy frost veil until it is woken up
        ctx.fillStyle = 'rgba(226, 240, 255, 0.5)';
        ctx.fill();
      }
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 3;
      ctx.stroke();

      ctx.fillStyle = done ? '#1a0d2e' : '#ffffff';
      ctx.font = `800 ${Math.round(19 * scale)}px "Plus Jakarta Sans Variable", -apple-system, BlinkMacSystemFont, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(n.icon, n.x, n.y);

      const text = done ? `${n.label} *` : n.label;
      ctx.font = `700 ${labelFontPx}px "Plus Jakarta Sans Variable", -apple-system, BlinkMacSystemFont, sans-serif`;
      const pillW = Math.min(
        n.labelRect.right - n.labelRect.left,
        Math.max(48, Math.ceil(ctx.measureText(text).width) + 14),
      );
      const pillH = n.labelRect.bottom - n.labelRect.top;
      const pillX = n.x - pillW / 2;
      const pillY = n.labelCenterY - pillH / 2;
      const rad = pillH / 2;
      ctx.fillStyle = 'rgba(18, 16, 36, 0.86)';
      ctx.beginPath();
      ctx.moveTo(pillX + rad, pillY);
      ctx.lineTo(pillX + pillW - rad, pillY);
      ctx.arcTo(pillX + pillW, pillY, pillX + pillW, pillY + rad, rad);
      ctx.arcTo(pillX + pillW, pillY + pillH, pillX + pillW - rad, pillY + pillH, rad);
      ctx.lineTo(pillX + rad, pillY + pillH);
      ctx.arcTo(pillX, pillY + pillH, pillX, pillY + rad, rad);
      ctx.arcTo(pillX, pillY, pillX + rad, pillY, rad);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = done ? '#fde68a' : '#f8f7ff';
      ctx.fillText(text, n.x, n.labelCenterY + 0.5);
    }

    // Hopping unlocked pets on the central snow promenade (clear of Beacon, Cabin & Dome)
    const petColors: Record<string, string> = {
      pip: '#f9a8d4',
      mochi: '#c084fc',
      luna: '#a855f7',
      waddles: '#38bdf8',
      clover: '#f472b6',
      sparkle: '#fbbf24',
    };
    layout.pets.forEach((pNode, idx) => {
      const pid = petsArr[idx] ?? 'pip';
      ctx.fillStyle = petColors[pid] ?? '#c084fc';
      ctx.beginPath();
      ctx.arc(pNode.x, pNode.y, pNode.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.fillStyle = '#1a0d2e';
      ctx.font = `800 ${Math.max(10, Math.round(11 * scale))}px "Plus Jakarta Sans Variable", -apple-system, BlinkMacSystemFont, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(pid.slice(0, 1).toUpperCase(), pNode.x, pNode.y + 0.5);
    });

    // Bridge to Completion: one tile per Arena Star, stepping up to the Crown Vault
    const hues = ['#f472b6', '#ffb454', '#6ee7b7', '#7dd3fc', '#a855f7'];
    layout.bridgeSpans.forEach((r, i) => {
      const flash = this.fallbackSpanFlash[i];
      if (flash > 0) this.fallbackSpanFlash[i] = Math.max(0, flash - dt);
      const bw = r.right - r.left;
      const bh = r.bottom - r.top;
      if (this.progression.spans[i]) {
        ctx.fillStyle = hues[i];
        ctx.fillRect(r.left, r.top, bw, bh);
        ctx.strokeStyle = flash > 0 ? '#ffffff' : '#fbbf24';
        ctx.lineWidth = flash > 0 ? 3 : 2;
        ctx.strokeRect(r.left, r.top, bw, bh);
      } else {
        ctx.save();
        ctx.fillStyle = isDay ? 'rgba(99, 102, 241, 0.16)' : 'rgba(226, 240, 255, 0.14)';
        ctx.fillRect(r.left, r.top, bw, bh);
        ctx.setLineDash([3, 3]);
        ctx.strokeStyle = isDay ? 'rgba(79, 70, 229, 0.6)' : 'rgba(226, 240, 255, 0.62)';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(r.left, r.top, bw, bh);
        ctx.restore();
      }
    });
    if (!this.progression.vaultUnlocked) {
      // Locked Crown Vault: a Mystery Chest sealed under a crystal dome
      const v = layout.crownRect;
      const vw = v.right - v.left;
      const vh = v.bottom - v.top;
      ctx.fillStyle = '#7e22ce';
      ctx.fillRect(v.left + vw * 0.2, v.top + vh * 0.45, vw * 0.6, vh * 0.55);
      ctx.fillStyle = '#fbbf24';
      ctx.fillRect(v.left + vw * 0.2, v.top + vh * 0.62, vw * 0.6, vh * 0.12);
      ctx.fillRect(v.left + vw * 0.44, v.top + vh * 0.56, vw * 0.12, vh * 0.26);
      ctx.fillStyle = isDay ? 'rgba(129, 140, 248, 0.3)' : 'rgba(217, 204, 255, 0.26)';
      ctx.strokeStyle = isDay ? 'rgba(79, 70, 229, 0.7)' : 'rgba(226, 240, 255, 0.75)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(layout.cx, v.bottom, vw * 0.5, vh * 0.96, 0, Math.PI, Math.PI * 2);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }

    // Frostcrystal Crown badge at 5/5 stars
    if (this.progression.vaultUnlocked) {
      const cyCrown = layout.crownCenterY + Math.sin(this.elapsed * 3) * 4 * scale;
      ctx.fillStyle = '#fbbf24';
      ctx.beginPath();
      ctx.moveTo(cx - 22 * scale, cyCrown + 12 * scale);
      ctx.lineTo(cx - 18 * scale, cyCrown - 12 * scale);
      ctx.lineTo(cx - 6 * scale, cyCrown);
      ctx.lineTo(cx, cyCrown - 16 * scale);
      ctx.lineTo(cx + 6 * scale, cyCrown);
      ctx.lineTo(cx + 18 * scale, cyCrown - 12 * scale);
      ctx.lineTo(cx + 22 * scale, cyCrown + 12 * scale);
      ctx.closePath();
      ctx.fill();
    }

    // 2D fireworks
    for (let i = this.fallbackFireworks.length - 1; i >= 0; i--) {
      const fw = this.fallbackFireworks[i];
      fw.x += fw.vx;
      fw.y += fw.vy;
      fw.vy += 0.12;
      fw.life -= dt * 0.9;
      if (fw.life <= 0) {
        this.fallbackFireworks.splice(i, 1);
        continue;
      }
      ctx.globalAlpha = Math.max(0, fw.life);
      ctx.fillStyle = fw.color;
      ctx.fillRect(fw.x, fw.y, 6, 6);
      ctx.globalAlpha = 1;
    }
  }

  /** One engine frame, driven by the RenderLoopController (live, settling, or a single paused still). */
  private renderFrame(dt: number, now: number): void {
    if (this.disposed) return;
    this.elapsed += dt;

    if (this.activeTier === '2d-safe') {
      this.render2DSafe(dt);
      return;
    }

    this.updateThreeScene(dt, now);
    if (this.renderer && this.scene && this.camera) {
      this.renderer.render(this.scene, this.camera);
    }
    const done = this.afterRender;
    this.afterRender = undefined;
    done?.();
    this.runAutoSmoothGuard(now);
  }

  /**
   * Auto quality only, Ultra tier only: sustained < 28 fps on the live Hub (not paused, no overlay,
   * tab visible) for 3 s => step 1 smooth (shadow map 1024 + DPR <= 1.25); sustained again => Tablet Cozy.
   */
  private runAutoSmoothGuard(now: number): void {
    if (this.qualitySetting !== 'auto' || this.activeTier !== 'ultra-4k') return;
    const visible = typeof document === 'undefined' || document.visibilityState !== 'hidden';
    const step = this.fpsGuard.sample(now, visible && !this.loop.isPaused() && !this.ignition && !this.camLerpPos);
    if (step === 1) {
      this.applyAutoSmoothStep();
    } else if (step === 2) {
      // Same Tablet Cozy LOD the parent can pick by hand; qualitySetting stays 'auto'
      this.bootTier('tablet-cozy');
    }
  }

  private applyAutoSmoothStep(): void {
    const light = this.dirLight;
    if (light && light.castShadow && light.shadow.mapSize.x > AUTO_SMOOTH_SHADOW_MAP) {
      light.shadow.mapSize.set(AUTO_SMOOTH_SHADOW_MAP, AUTO_SMOOTH_SHADOW_MAP);
      // Drop the old 2048 target so three re-allocates it at the new size on the next shadow pass
      light.shadow.map?.dispose();
      light.shadow.map = null;
    }
    const renderer = this.renderer;
    if (renderer) {
      const capped = Math.min(window.devicePixelRatio || 1, AUTO_SMOOTH_MAX_DPR);
      if (renderer.getPixelRatio() > capped) {
        renderer.setPixelRatio(capped);
        this.handleResize();
      }
    }
  }

  private updateThreeScene(dt: number, nowMs: number): void {
    const camera = this.camera;
    const controls = this.controls;
    const island = this.island;
    if (!camera || !controls || !island) return;
    const elapsed = this.elapsed;
    voxelSharedUniforms.uTime.value = elapsed;

    this.updateWalk(dt, nowMs);
    if (this.camLerpPos && this.camLerpTarget) {
      const p = THREE.MathUtils.clamp((nowMs - this.flightStart) / this.flightDuration, 0, 1);
      const t = p < 0.5 ? 4 * p ** 3 : 1 - 4 * (1 - p) ** 3;
      camera.position.lerpVectors(this.flightOrigin, this.camLerpPos, t);
      controls.target.lerpVectors(this.flightLook, this.camLerpTarget, t);
      if (p >= 1) {
        this.camLerpPos = this.camLerpTarget = null;
        this.afterRender = this.onLanded;
        this.onLanded = undefined;
      }
    }
    // Normalized, eased wheel zoom
    if (this.zoomTargetGoal) {
      controls.target.lerp(this.zoomTargetGoal, 1 - Math.exp(-dt * 7));
      if (controls.target.distanceTo(this.zoomTargetGoal) < 0.01) {
        controls.target.copy(this.zoomTargetGoal);
        this.zoomTargetGoal = null;
      }
    }
    if (this.zoomGoal !== null) {
      const offset = this.tmpVec.copy(camera.position).sub(controls.target);
      const dist = offset.length();
      let next = dist + (this.zoomGoal - dist) * (1 - Math.exp(-dt * 10));
      if (Math.abs(next - this.zoomGoal) < 0.01) {
        next = this.zoomGoal;
        this.zoomGoal = null;
      }
      camera.position.copy(controls.target).addScaledVector(offset.normalize(), next);
    }
    if (controls.enabled && !this.camLerpPos) controls.update();
    else camera.lookAt(controls.target);

    // Smoothly glide camera FoV (88° in 1st-person Cozy Walk, 62° indoor 3P room lens, standard FoV otherwise)
    const indoorEase = this.gear === 'explore-3p' ? this.interiorBlend * this.interiorBlend * (3 - 2 * this.interiorBlend) : 0;
    const baseFov = this.adaptiveFov(camera.aspect);
    const targetFov = this.gear === 'explore-1p' ? FIRST_PERSON_FOV : baseFov + Math.max(0, 62 - baseFov) * indoorEase;
    let projDirty = this.clipCamera(camera);
    if (Math.abs(camera.fov - targetFov) > 0.04) {
      camera.fov += (targetFov - camera.fov) * (1 - Math.exp(-dt * 12));
      if (Math.abs(camera.fov - targetFov) <= 0.04) camera.fov = targetFov;
      projDirty = true;
    } else if (camera.fov !== targetFov) {
      camera.fov = targetFov;
      projDirty = true;
    }
    if (projDirty) camera.updateProjectionMatrix();

    // Sky follows the camera so the gradient and stars never parallax
    if (this.auroraMesh) {
      if (this.gear === 'explore-1p') this.auroraMesh.position.copy(camera.position);
      else this.auroraMesh.position.set(0, 0, 0);
    }
    if (this.skyDome) this.skyDome.position.copy(camera.position);
    if (this.starPoints) this.starPoints.position.copy(camera.position);

    // Keep shadow frustum crisp around Violet in Explore Mode, and wide across all 7 islands in Sky-Map
    if (this.dirLight && this.dirLight.castShadow) {
      const sCam = this.dirLight.shadow.camera;
      if (this.exploring && this.walker) {
        const qx = Math.round(this.walker.position.x / 4) * 4;
        const qz = Math.round(this.walker.position.z / 4) * 4;
        this.dirLight.target.position.set(qx, this.walker.position.y, qz);
        this.dirLight.position.set(qx - 42, this.walker.position.y + 54, qz + 30);
        if (sCam.right !== 36) {
          sCam.left = -36; sCam.right = 36; sCam.top = 36; sCam.bottom = -36;
          sCam.far = 220;
          sCam.updateProjectionMatrix();
        }
      } else {
        // One frustum over the whole hex-star (Sanctuary + six 60° biomes + outer ring)
        this.dirLight.target.position.set(0, 0, 0);
        this.dirLight.position.set(-84, 108, 60);
        if (sCam.right !== 156) {
          sCam.left = -156; sCam.right = 156; sCam.top = 156; sCam.bottom = -156;
          sCam.far = 420;
          sCam.updateProjectionMatrix();
        }
      }
    }

    // Gently hover & spin landmark spires
    for (let i = 0; i < island.landmarks.length; i++) {
      const lm = island.landmarks[i];
      lm.spireEmissiveMeshRef.rotation.y += dt * 1.1;
      lm.spireEmissiveMeshRef.position.y = Math.sin(elapsed * 2.4 + i) * 0.28;
    }

    // Living landmarks: golden Frost-Clock hands, gear train + pendulum, breathing Forge, Sky-Crate drops
    this.updateLivingLandmarks(dt, island);

    // Bridge spans, frost veils, Golden Beacon, Vault lock, the hovering Crown and any Star lock-in cinematic
    this.updateProgression(dt, elapsed);

    // Orbital satellite islets bob on staggered sine waves
    for (const sat of island.satellites) {
      sat.group.position.y = sat.basePos.y + Math.sin(elapsed * sat.bobSpeed + sat.phase) * sat.bobAmp;
    }

    this.updateStationPins(camera, island);

    this.updateToys(dt, island);
    this.updateBuildAim(camera,island);
    this.buildTerrace?.update(dt, elapsed);
    this.refreshLightLevels(elapsed);

    // Companion Pets: stroll, pause, blink, tap spin-hop, synchronized 5-star celebration
    this.updateCompanions(dt);
    this.updateFestival(island, nowMs);

    // Billowing 2-layer under-mist cloud sea (counter-rotating parallax + slow breathing)
    this.underMistLayers.forEach((layer, idx) => {
      layer.rotation.y += dt * (layer.userData.spin as number);
      layer.position.y = (layer.userData.baseY as number) + Math.sin(elapsed * 0.32 + idx * 1.9) * 0.45;
    });

    // Floating snow sparkles follow Violet across the multi-island archipelago
    if (this.snowPoints) {
      if (this.exploring && this.walker) {
        this.snowPoints.position.set(this.walker.position.x, this.walker.position.y, this.walker.position.z);
      } else {
        this.snowPoints.position.set(0, 0, 0);
      }
      const posAttr = this.snowPoints.geometry.getAttribute('position') as THREE.BufferAttribute;
      // v3.0 Pillar 3: gentle drifting snowfall. Each flake sways on its own slow zero-mean breeze
      // (so the cloud never wanders off) and the Sky Mood sets how lazily it falls.
      const snow = SKY_FX[this.skyGrade];
      for (let i = 0; i < posAttr.count; i++) {
        let y = posAttr.getY(i) - dt * (0.9 + (i % 5) * 0.12) * snow.snowFall;
        if (y < -10) y = 30;
        posAttr.setY(i, y);
        posAttr.setX(i, posAttr.getX(i) + dt * snow.snowDrift * Math.sin(elapsed * 0.35 + i * 0.7));
        posAttr.setZ(i, posAttr.getZ(i) + dt * snow.snowDrift * 0.6 * Math.cos(elapsed * 0.27 + i * 1.3));
      }
      posAttr.needsUpdate = true;
      this.snowPoints.rotation.y += dt * 0.02;
    }

    // Waterfall droplets accelerate off the stone spouts down into the cloud sea
    if (this.waterfallPoints) {
      const posAttr = this.waterfallPoints.geometry.getAttribute('position') as THREE.BufferAttribute;
      const seaY = MIST_Y[0] + 1.5;
      for (let i = 0; i < posAttr.count; i++) {
        const meta = this.waterfallMeta[i];
        const wf = island.waterfalls[meta.fall];
        let y = posAttr.getY(i);
        y -= dt * meta.speed * (5 + (wf.topPos.y - y) * 0.5);
        if (y < seaY) {
          y = wf.topPos.y;
          posAttr.setX(i, wf.topPos.x + (Math.random() - 0.5) * wf.width);
          posAttr.setZ(i, wf.topPos.z + (Math.random() - 0.5) * wf.width);
        }
        posAttr.setY(i, y);
      }
      posAttr.needsUpdate = true;
    }

    // Expanding splash rings
    if (this.splashRings) {
      const anchors = island.fx.splashRings;
      const o = this.tmpObj;
      o.rotation.set(0, 0, 0);
      for (let i = 0; i < anchors.length * 2; i++) {
        const p = anchors[i >> 1];
        const t = (elapsed * 0.55 + (i % 2) * 0.5 + (i >> 1) * 0.23) % 1;
        const s = 0.25 + t * 0.95;
        o.position.set(p.x, p.y + 0.02, p.z + 0.25);
        o.scale.set(s, Math.max(0.01, 1 - t), s);
        o.updateMatrix();
        this.splashRings.setMatrixAt(i, o.matrix);
      }
      this.splashRings.instanceMatrix.needsUpdate = true;
    }

    this.updateParticles(dt);
    this.updateEmotes(dt, camera);
  }

  /** CSS-pixel size of the live canvas (falls back to the host / window before first layout). */
  private viewportSize(): { w: number; h: number } {
    const dom = this.renderer?.domElement;
    return {
      w: dom?.clientWidth || this.container.clientWidth || window.innerWidth,
      h: dom?.clientHeight || this.container.clientHeight || window.innerHeight,
    };
  }

  private updateToys(dt: number, island: IslandSpec): void {
    for (const toy of island.toys) {
      const timer = Math.max(0, (this.toyTimers.get(toy.id) ?? 0) - dt);
      if (this.toyTimers.has(toy.id)) this.toyTimers.set(toy.id, timer);
      const active = timer > 0;
      const p = active ? 1 - timer / 1.6 : 1;
      if (toy.kind === 'fountain') {
        // Hovering starlight droplet (leaps when the fountain is tapped)
        for (const part of toy.animParts) {
          const baseY = (part.userData.baseY as number) ?? part.position.y;
          part.position.y = baseY + Math.sin(this.elapsed * 2.1) * 0.14 + (active ? Math.sin(p * Math.PI) * 1.1 : 0);
          part.rotation.y += dt * (active ? 6 : 1.2);
        }
      } else if (toy.kind === 'snowmen') {
        // Hats bounce & tip in a staggered wave
        toy.animParts.forEach((part, i) => {
          const baseY = (part.userData.baseY as number) ?? part.position.y;
          const local = active ? Math.max(0, Math.min(1, p * 1.5 - i * 0.18)) : 1;
          const bounce = local < 1 ? Math.abs(Math.sin(local * Math.PI * 2)) * (1 - local) : 0;
          part.position.y = baseY + bounce * 0.75;
          part.rotation.z = local < 1 ? Math.sin(local * Math.PI * 3) * 0.42 * (1 - local) : 0;
        });
      }
    }
  }

  private updateParticles(dt: number): void {
    const mesh = this.particleMesh;
    if (!mesh) return;
    for (const em of this.emitters) {
      if (em.enabled && !em.enabled()) continue;
      em.acc += em.rate * dt;
      while (em.acc >= 1) {
        em.acc -= 1;
        em.emit();
      }
    }
    const list = this.particles;
    const arr = mesh.instanceMatrix.array as Float32Array;
    let n = 0;
    for (let i = 0; i < list.length; i++) {
      const p = list[i];
      p.life += dt;
      if (p.life >= p.maxLife) continue;
      const damp = Math.max(0, 1 - p.drag * dt);
      p.vx *= damp;
      p.vz *= damp;
      p.vy = p.vy * damp - p.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      const t = p.life / p.maxLife;
      const s = p.size * (1 + p.grow * t) * Math.min(1, t * 10) * Math.min(1, (1 - t) * 3.2);
      // Axis-aligned voxel: write the scale/translation matrix directly
      const o = n * 16;
      arr[o] = s; arr[o + 1] = 0; arr[o + 2] = 0; arr[o + 3] = 0;
      arr[o + 4] = 0; arr[o + 5] = s; arr[o + 6] = 0; arr[o + 7] = 0;
      arr[o + 8] = 0; arr[o + 9] = 0; arr[o + 10] = s; arr[o + 11] = 0;
      arr[o + 12] = p.x; arr[o + 13] = p.y; arr[o + 14] = p.z; arr[o + 15] = 1;
      mesh.setColorAt(n, this.tmpColor.setHex(p.color));
      list[n++] = p;
    }
    list.length = n;
    mesh.count = n;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }

  /**
   * Immediate-mode tail of the shared voxel-particle pool: camera-facing emote hearts & stars
   * (pixel-art row runs) and the swirling Snow-Dome fireflies. Runs right after updateParticles,
   * so the tail starts at the live particle count — one draw batch for all of it.
   */
  private updateEmotes(dt: number, camera: THREE.PerspectiveCamera): void {
    const mesh = this.particleMesh;
    if (!mesh) return;
    const o = this.tmpObj;
    const cap = mesh.instanceMatrix.count;
    let at = mesh.count;
    const run = (list: EmoteSprite[], runs: readonly PixelRun[], hex: number): void => {
      let n = 0;
      for (let i = 0; i < list.length; i++) {
        const s = list[i];
        s.life += dt;
        if (s.life >= s.maxLife) continue;
        list[n++] = s;
        if (s.life < 0) continue; // staggered launch
        s.y += s.vy * dt;
        const t = s.life / s.maxLife;
        const scale = Math.max(0.001, s.size * Math.min(1, t * 7) * Math.min(1, (1 - t) * 3));
        const sx = s.x + Math.sin(this.elapsed * 3 + s.phase) * 0.18;
        this.tmpColor.setHex(hex);
        for (const r of runs) {
          if (at >= cap) break;
          o.position.set(r.x * scale, r.y * scale, 0).applyQuaternion(camera.quaternion);
          o.position.x += sx;
          o.position.y += s.y;
          o.position.z += s.z;
          o.quaternion.copy(camera.quaternion);
          o.scale.set(r.w * scale, r.cell * scale, r.cell * scale);
          o.updateMatrix();
          mesh.setMatrixAt(at, o.matrix);
          mesh.setColorAt(at++, this.tmpColor);
        }
      }
      list.length = n;
    };
    run(this.hearts, HEART_RUNS, HEART_HEX);
    run(this.stars, STAR_RUNS, STAR_HEX);
    o.quaternion.identity();
    // Living landmark: golden-teal fireflies swirl inside the Insect Snow-Dome
    const home = this.fireflyHome;
    if (home) {
      const t = this.elapsed;
      for (let i = 0; i < FIREFLY_COUNT && at + 1 < cap; i++) {
        const p = domeFirefly(i, t, home.center, home.radius, this.tmpVec);
        const twinkle = 0.7 + 0.3 * Math.sin(t * 5.2 + i * 1.9);
        const s = 0.075 * twinkle;
        this.tmpColor.setHex(i % 2 ? FIREFLY_TEAL : FIREFLY_GOLD);
        o.position.copy(p);
        o.scale.setScalar(s);
        o.updateMatrix();
        mesh.setMatrixAt(at, o.matrix);
        mesh.setColorAt(at++, this.tmpColor);
        // A thin cross-bar flips between wide and tall so each light reads as a twinkle
        const wide = Math.sin(t * 3.1 + i) > 0;
        o.scale.set(wide ? s * 2.6 : s * 0.4, wide ? s * 0.4 : s * 2.6, s * 0.4);
        o.updateMatrix();
        mesh.setMatrixAt(at, o.matrix);
        mesh.setColorAt(at++, this.tmpColor.setHex(i % 2 ? 0xd9fff6 : 0xfff6c2));
      }
    }
    const drawMote = (x: number, y: number, z: number, size: number, hue: number, flatten = 1) => {
      if (at >= cap) return;
      o.position.set(x, y, z);
      o.scale.set(size, size, size * flatten);
      o.updateMatrix();
      mesh.setMatrixAt(at, o.matrix);
      mesh.setColorAt(at++, this.tmpColor.setHex(hue));
    };
    const t = this.elapsed;
    const overlay = this.rewards.eventOverlay ?? 'classic';
    const plaza = this.island?.anchors.plaza;
    const marker = this.walker?.skyMarker;
    if (marker) {
      const pulse = Math.sin(t * 4);
      const radius = 2.2 + pulse * 0.28;
      for (let i = 0; i < SKY_RING_PIXELS; i++) {
        const a = i * 2 * Math.PI / SKY_RING_PIXELS + t * 0.55;
        drawMote(marker.x + Math.cos(a) * radius, marker.y + 0.4, marker.z + Math.sin(a) * radius,
          (i % 5 ? 0.39 : 0.65) + pulse * 0.09, i % 5 ? 0xffcf64 : 0xfffaff);
      }
    }
    if (overlay !== 'classic' && plaza) {
      const look = EVENT_LOOKS[overlay];
      const count = this.activeTier === 'ultra-4k' ? SEASON_PARTICLES : SEASON_PARTICLES / 2;
      for (let i = 0; i < count; i++) {
        const a = i * 2.399963;
        const r = 3 + (i * 0.618 % 1) * 21;
        const phase = (i * 0.397 + t * look.fall * 0.069) % 1;
        const size = look.size * Math.min(1, phase * 14, (1 - phase) * 14) + 0.005;
        const drift = Math.sin(t * 1.35 + i) * 0.85;
        o.rotation.set(t * 0.4 + i, a, t * 0.8);
        drawMote(plaza.x + Math.cos(a) * r + drift, plaza.y + 1.2 + (1 - phase) * 14,
          plaza.z + Math.sin(a) * r, size, look.colors[i % look.colors.length], overlay === 'winter' ? 1 : 0.4);
      }
    }
    const avatar = this.characters?.root.position;
    if (avatar && this.rewards.wonders?.includes('star_aura')) {
      o.rotation.set(0, t, Math.PI / 4);
      for (let i = 0; i < AURA_PARTICLES; i++) {
        const a = t * 1.35 + i * 2.399963;
        const y = avatar.y + 0.5 + (i * 0.618 % 1) * 2.4 + Math.sin(a * 2) * 0.22;
        const size = i % 4 === 0 ? 0.19 : 0.09;
        drawMote(avatar.x + Math.cos(a) * 1.25, y, avatar.z + Math.sin(a) * 1.25,
          size, i % 2 ? 0xffd154 : 0xfff1a0);
      }
    }
    o.scale.setScalar(1);
    mesh.count = at;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }

  public dispose(): void {
    this.disposed = true;
    window.removeEventListener('resize', this.handleResize);
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.clearInput);
    window.removeEventListener('pointerdown', this.onAnyPointerDown, true);
    this.resizeObserver?.disconnect();
    this.teardownRenderer();
  }
}
