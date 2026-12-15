import * as THREE from 'three';
import {
  CROWN_BLOCKS,
  BUILD_GRID_X,
  BUILD_GRID_Y,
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
];

const BLOCK_HEX_MAP: Record<BuildBlockType, number> = {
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
  return (
    Number.isInteger(x) &&
    Number.isInteger(y) &&
    Number.isInteger(z) &&
    x >= 0 &&
    x < BUILD_GRID_X &&
    y >= 0 &&
    y < BUILD_GRID_Y &&
    z >= 0 &&
    z < BUILD_GRID_Z
  );
}

export function placeBuildBlock(
  state: UniverseState,
  block: PlacedBlock,
  undoStack: readonly BuildUndoEntry[],
): BuildMutationResult {
  if (CROWN_BLOCKS.some(id => id === block.type) && !state.vaultClaimed) {
    return { ok: false, state, undoStack: [...undoStack], reason: 'Open the Crown Vault first' };
  }
  if (!isValidBuildCoord(block.x, block.y, block.z)) {
    return { ok: false, state, undoStack: [...undoStack], reason: 'Out of terrace bounds' };
  }
  if (state.blockInventory <= 0) {
    return {
      ok: false,
      state,
      undoStack: [...undoStack],
      reason: 'No blocks left — complete a quest or open Sanctuary for a 20-Block Pack!',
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
  const exists = state.placedBlocks.some(
    (b) => b.x === block.x && b.y === block.y && b.z === block.z,
  );
  if (exists) {
    return { ok: false, state, undoStack: [...undoStack], reason: 'Cell already occupied' };
  }
  const nextState: UniverseState = {
    ...state,
    blockInventory: state.blockInventory - 1,
    placedBlocks: [...state.placedBlocks, { ...block }],
  };
  return {
    ok: true,
    state: nextState,
    undoStack: [...undoStack.slice(-49), { kind: 'place', block: { ...block } }],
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
        placedBlocks: remaining,
      },
      undoStack: nextStack,
    };
  }

  if (last.kind === 'mine') {
    const occupied = state.placedBlocks.some(
      (b) => b.x === last.block.x && b.y === last.block.y && b.z === last.block.z,
    );
    if (occupied || state.blockInventory <= 0) {
      return { ok: false, state, undoStack: nextStack };
    }
    return {
      ok: true,
      state: {
        ...state,
        blockInventory: state.blockInventory - 1,
        placedBlocks: [...state.placedBlocks, { ...last.block }],
      },
      undoStack: nextStack,
    };
  }

  // Undo 'clear'
  const needed = last.blocks.length;
  if (state.blockInventory < needed) {
    return { ok: false, state, undoStack: nextStack };
  }
  return {
    ok: true,
    state: {
      ...state,
      blockInventory: state.blockInventory - needed,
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
      placedBlocks: [],
    },
    undoStack: [...undoStack.slice(-49), { kind: 'clear', blocks: prev }],
  };
}

// =========================================================================
// 3D VOXEL BUILD TERRACE — 12x12x8 PAD (2 MESH BATCHES TOTAL: PAD + INSTANCED BLOCKS)
// =========================================================================

export const TERRACE_CENTER = new THREE.Vector3(-2, 0.25, 23.25);
export const BLOCK_SIZE = 0.5; // Exact 2x VOXEL_UNIT (12 * 0.50 = 6.00u grid aligned pixel-perfect to pad!)
export const BUILD_CAMERA_POS = new THREE.Vector3(-2, 10.6, 35.45);
export const BUILD_CAMERA_TARGET = new THREE.Vector3(-2, 0.5, 23.65);

export interface BuildPickHit {
  kind: 'place' | 'mine';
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

    // 1) Merged Terrace Pad + Glowing Corner Frame + Floating Amethyst Keel (1 batch)
    // Inner playable 12x12 grid occupies exact voxel cells [-12..11] (= 6.00u); rim wraps outside at [-13, 12]
    const vb = new VoxelBuilder();
    const innerMin = -BUILD_GRID_X; // -12
    const innerMax = BUILD_GRID_X - 1; // 11
    const outerMin = innerMin - 1; // -13
    const outerMax = innerMax + 1; // 12

    // Flat top deck (2x2 voxel tiles = 1 build cell, checkerboard frosted crystal-snow)
    for (let gz = outerMin; gz <= outerMax; gz++) {
      for (let gx = outerMin; gx <= outerMax; gx++) {
        const isRim =
          gx === outerMin || gx === outerMax || gz === outerMin || gz === outerMax;
        const isCorner =
          (gx <= outerMin + 1 || gx >= outerMax - 1) &&
          (gz <= outerMin + 1 || gz >= outerMax - 1) &&
          isRim;
        if (isCorner) {
          vb.setCell(gx, -1, gz, 0xfbbf24, { material: 'gold', detail: 'hero' });
        } else if (isRim) {
          vb.setCell(gx, -1, gz, 0xa855f7, { material: 'crystal', detail: 'hero' });
        } else {
          const cellX = Math.floor((gx - innerMin) / 2);
          const cellZ = Math.floor((gz - innerMin) / 2);
          const checker = (cellX + cellZ) % 2 === 0;
          vb.setCell(gx, -1, gz, checker ? 0xeef2ff : 0xd9d2fc, { material: 'matte', detail: 'micro' });
        }
      }
    }

    // 4 subtle glowing corner frame beacons strictly outside the 12x12 playable grid
    const corners: [number, number][] = [
      [outerMin, outerMin],
      [outerMax, outerMin],
      [outerMin, outerMax],
      [outerMax, outerMax],
    ];
    for (const [cx, cz] of corners) {
      vb.setCell(cx, 0, cz, 0xf472b6, { material: 'emissive', detail: 'hero' });
      vb.setCell(cx, 1, cz, 0xfde68a, { material: 'emissive', detail: 'hero' });
    }

    // Floating crystalline amethyst underside keel
    for (let layer = 2; layer <= 8; layer++) {
      const shrink = Math.floor(layer * 1.45);
      const lo = outerMin + shrink;
      const hi = outerMax - shrink;
      if (lo >= hi) break;
      const col = layer <= 3 ? 0x9084be : layer <= 5 ? 0x633f9c : 0x3c2c78;
      for (let gz = lo; gz <= hi; gz++) {
        for (let gx = lo; gx <= hi; gx++) {
          const edge = gx === lo || gx === hi || gz === lo || gz === hi;
          if (!edge && layer < 7) continue;
          vb.setCell(gx, -layer, gz, col, { material: 'matte', detail: 'micro' });
        }
      }
    }

    vb.finishDetail({ ao: ultra, cull: true });
    const padBoxes = vb.computeMergedBoxes();
    vb.reset();
    this.padMesh = buildPropMesh(padBoxes, {
      name: 'build-terrace-pad',
      castShadow: ultra,
      receiveShadow: true,
    });
    // Cell gx spans [gx * U, (gx + 1) * U], so [-12..11] spans exact [-3.00u, +3.00u] centered at TERRACE_CENTER!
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
          // Solid Crown blocks encode their effect in the unused negative range of aHolo.
          if (vHolo < -1.5 && vHoloLocal.y > 0.23) {
            vec2 p = vHoloLocal.xz / 0.24;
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
    this.blocksMesh = new THREE.InstancedMesh(blockGeo, blockMat, MAX_PLACED_BLOCKS + MAX_HOLOGRAM_SLOTS);
    this.holoAttr = new THREE.InstancedBufferAttribute(new Float32Array(MAX_PLACED_BLOCKS + MAX_HOLOGRAM_SLOTS), 1);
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
    this.disposables.push(blockGeo, blockMat);

    // 3) Invisible raycast ground plane for snapping onto y = 0
    const planeGeo = new THREE.PlaneGeometry(BUILD_GRID_X * BLOCK_SIZE, BUILD_GRID_Z * BLOCK_SIZE);
    planeGeo.rotateX(-Math.PI / 2);
    const planeMat = new THREE.MeshBasicMaterial({ visible: false });
    this.padCollider = new THREE.Mesh(planeGeo, planeMat);
    this.padCollider.position.set(TERRACE_CENTER.x, TERRACE_CENTER.y + 0.01, TERRACE_CENTER.z);
    this.padCollider.name = 'build-terrace-collider';
    this.group.add(this.padCollider);
    this.disposables.push(planeGeo, planeMat);

    // 4) Crisp 12x12 glowing grid lines (visible only in Build Mode)
    const gridVerts: number[] = [];
    const halfSpan = (BUILD_GRID_X * BLOCK_SIZE) / 2;
    const gridY = TERRACE_CENTER.y + 0.025;
    for (let i = 0; i <= BUILD_GRID_X; i++) {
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
    const tint = new THREE.Color(0xd8b4fe);
    for (let i = 0; i < this.gridCount; i++) colors.setXYZ(i, tint.r, tint.g, tint.b);
    gridGeo.setAttribute('color', colors);
    gridGeo.setDrawRange(0, this.gridCount);
    gridVerts.push(...new Array(this.outline.count * 3).fill(0));
    gridGeo.setAttribute('position', new THREE.Float32BufferAttribute(gridVerts, 3));
    const gridMat = new THREE.LineBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
    });
    this.gridLines = new THREE.LineSegments(gridGeo, gridMat);
    this.gridLines.name = 'build-terrace-grid';
    this.gridLines.visible = false;
    this.group.add(this.gridLines);
    this.disposables.push(gridGeo, gridMat);
  }

  public cellToWorld(gx: number, gy: number, gz: number, out = new THREE.Vector3()): THREE.Vector3 {
    return out.set(
      TERRACE_CENTER.x + (gx - (BUILD_GRID_X - 1) / 2) * BLOCK_SIZE,
      TERRACE_CENTER.y + (gy + 0.5) * BLOCK_SIZE,
      TERRACE_CENTER.z + (gz - (BUILD_GRID_Z - 1) / 2) * BLOCK_SIZE,
    );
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

  private rebuildInstances(): void {
    const o = this.tmpObj;
    o.rotation.set(0, 0, 0);
    for (let i = 0; i < this.blocks.length; i++) {
      const b = this.blocks[i];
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
    }
    this.blocks.forEach((b,i) => this.holoAttr.setX(i, -1 - CROWN_BLOCKS.findIndex(id => id === b.type)));

    // Ghost Blueprint holograms: the still-empty slots, appended after the solid blocks
    const occupied = new Set(this.blocks.map((b) => `${b.x},${b.y},${b.z}`));
    this.holos = this.buildMode
      ? this.blueprintSlots.filter((b) => !occupied.has(`${b.x},${b.y},${b.z}`)).slice(0, MAX_HOLOGRAM_SLOTS)
      : [];
    o.scale.setScalar(0.94);
    for (let j = 0; j < this.holos.length; j++) {
      const h = this.holos[j];
      const idx = this.blocks.length + j;
      this.cellToWorld(h.x, h.y, h.z, o.position);
      o.updateMatrix();
      this.blocksMesh.setMatrixAt(idx, o.matrix);
      this.blocksMesh.setColorAt(idx, this.tmpColor.setHex(BLOCK_HEX_MAP[h.type] ?? 0xa855f7));
      this.holoAttr.setX(idx, 1);
    }
    this.holoAttr.needsUpdate = true;

    this.blocksMesh.count = this.blocks.length + this.holos.length;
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

  public pickCell(raycaster: THREE.Raycaster, mode: 'place' | 'mine'): BuildPickHit | null {
    const occupied = new Set(this.blocks.map((b) => `${b.x},${b.y},${b.z}`));
    const targets: THREE.Object3D[] = [];
    if (this.blocksMesh.count > 0) targets.push(this.blocksMesh);
    if (mode === 'place') targets.push(this.padCollider);

    const hits = raycaster.intersectObjects(targets, false);
    for (const hit of hits) {
      if (hit.object === this.blocksMesh && typeof hit.instanceId === 'number' && hit.instanceId >= this.blocks.length) {
        // A glowing hologram slot: tap it to fill it directly (when it rests on the deck or a block)
        if (mode !== 'place') continue;
        const slot = this.holos[hit.instanceId - this.blocks.length];
        if (slot && !occupied.has(`${slot.x},${slot.y},${slot.z}`) && isSlotSupported(slot, this.blocks)) {
          return { kind: 'place', x: slot.x, y: slot.y, z: slot.z };
        }
        continue;
      }
      return this.resolveSolidHit(hit, mode, occupied);
    }
    return null;
  }

  private resolveSolidHit(
    hit: THREE.Intersection,
    mode: 'place' | 'mine',
    occupied: ReadonlySet<string>,
  ): BuildPickHit | null {
    if (hit.object === this.blocksMesh && typeof hit.instanceId === 'number') {
      const b = this.blocks[hit.instanceId];
      if (!b) return null;
      if (mode === 'mine') {
        return { kind: 'mine', x: b.x, y: b.y, z: b.z };
      }
      const n = hit.face?.normal;
      if (!n) return null;
      const nx = b.x + Math.round(n.x);
      const ny = b.y + Math.round(n.y);
      const nz = b.z + Math.round(n.z);
      if (!isValidBuildCoord(nx, ny, nz) || occupied.has(`${nx},${ny},${nz}`)) return null;
      return { kind: 'place', x: nx, y: ny, z: nz };
    }

    if (hit.object === this.padCollider && mode === 'place') {
      const halfSpan = (BUILD_GRID_X * BLOCK_SIZE) / 2;
      const gx = Math.floor((hit.point.x - (TERRACE_CENTER.x - halfSpan)) / BLOCK_SIZE);
      const gz = Math.floor((hit.point.z - (TERRACE_CENTER.z - halfSpan)) / BLOCK_SIZE);
      if (!isValidBuildCoord(gx, 0, gz) || occupied.has(`${gx},0,${gz}`)) return null;
      return { kind: 'place', x: gx, y: 0, z: gz };
    }

    return null;
  }

  public setHoveredHit(hit: BuildPickHit | null): void {
    this.hoveredHit = hit;
    if (!hit) this.gridLines.geometry.setDrawRange(0, this.gridCount);
  }

  public dispose(): void {
    for (const d of this.disposables) d.dispose();
  }
}
