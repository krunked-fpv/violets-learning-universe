import * as THREE from 'three';
import {
  BUILD_GRID_X,
  BUILD_GRID_Y,
  BUILD_GRID_Z,
  MAX_PLACED_BLOCKS,
  type BuildBlockType,
  type PlacedBlock,
  type UniverseState,
} from '../state/storage';
import { VoxelBuilder, buildPropMesh, voxelSharedUniforms } from './voxelBuilder';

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

const BLOCK_HEX_MAP: Record<BuildBlockType, number> = {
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

export const TERRACE_CENTER = new THREE.Vector3(-1.6, 0.25, 18.6);
export const BLOCK_SIZE = 0.5; // Exact 2x VOXEL_UNIT (12 * 0.50 = 6.00u grid aligned pixel-perfect to pad!)
export const BUILD_CAMERA_POS = new THREE.Vector3(-1.6, 10.6, 30.8);
export const BUILD_CAMERA_TARGET = new THREE.Vector3(-1.6, 0.85, 18.1);

export interface BuildPickHit {
  kind: 'place' | 'mine';
  x: number;
  y: number;
  z: number;
}

export class BuildTerrace3D {
  public readonly group = new THREE.Group();
  public readonly drawCalls = 2; // 1 merged terrace deck + 1 InstancedMesh for all placed blocks

  private readonly padMesh: THREE.Mesh;
  private readonly blocksMesh: THREE.InstancedMesh;
  private readonly padCollider: THREE.Mesh;
  private readonly gridLines: THREE.LineSegments;
  private readonly ghostWire: THREE.LineSegments;
  private readonly ghostMat: THREE.LineBasicMaterial;
  private readonly disposables: { dispose: () => void }[] = [];

  private blocks: PlacedBlock[] = [];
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
    blockMat.onBeforeCompile = (shader) => {
      shader.uniforms.uGlowScale = voxelSharedUniforms.uGlowScale;
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform float uGlowScale;')
        .replace(
          '#include <emissivemap_fragment>',
          `#include <emissivemap_fragment>
          totalEmissiveRadiance *= diffuseColor.rgb * uGlowScale;`,
        );
    };
    blockMat.customProgramCacheKey = () => 'build-terrace-crystal-glow';
    this.blocksMesh = new THREE.InstancedMesh(blockGeo, blockMat, MAX_PLACED_BLOCKS);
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
    const gridGeo = new THREE.BufferGeometry();
    gridGeo.setAttribute('position', new THREE.Float32BufferAttribute(gridVerts, 3));
    const gridMat = new THREE.LineBasicMaterial({
      color: 0xd8b4fe,
      transparent: true,
      opacity: 0.48,
      depthWrite: false,
    });
    this.gridLines = new THREE.LineSegments(gridGeo, gridMat);
    this.gridLines.name = 'build-terrace-grid';
    this.gridLines.visible = false;
    this.group.add(this.gridLines);
    this.disposables.push(gridGeo, gridMat);

    // 5) Translucent wireframe placement/mine ghost cube (visible only when hovering in Build Mode)
    const ghostBox = new THREE.BoxGeometry(BLOCK_SIZE * 1.02, BLOCK_SIZE * 1.02, BLOCK_SIZE * 1.02);
    const ghostEdges = new THREE.EdgesGeometry(ghostBox);
    ghostBox.dispose();
    this.ghostMat = new THREE.LineBasicMaterial({
      color: 0xfde68a,
      transparent: true,
      opacity: 0.95,
      depthTest: true,
    });
    this.ghostWire = new THREE.LineSegments(ghostEdges, this.ghostMat);
    this.ghostWire.name = 'build-terrace-ghost';
    this.ghostWire.visible = false;
    this.group.add(this.ghostWire);
    this.disposables.push(ghostEdges, this.ghostMat);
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
      this.ghostWire.visible = false;
    }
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
    this.blocksMesh.count = this.blocks.length;
    this.blocksMesh.instanceMatrix.needsUpdate = true;
    if (this.blocksMesh.instanceColor) this.blocksMesh.instanceColor.needsUpdate = true;
    this.blocksMesh.computeBoundingSphere();
  }

  public update(dt: number, elapsed: number): void {
    if (this.popTimers.size > 0) {
      for (const [key, t] of Array.from(this.popTimers.entries())) {
        const next = t + dt;
        if (next >= 0.24) this.popTimers.delete(key);
        else this.popTimers.set(key, next);
      }
      this.rebuildInstances();
    }
    if (this.buildMode && this.hoveredHit) {
      this.ghostWire.visible = true;
      this.cellToWorld(this.hoveredHit.x, this.hoveredHit.y, this.hoveredHit.z, this.ghostWire.position);
      const pulse = 1 + Math.sin(elapsed * 5.2) * 0.025;
      this.ghostWire.scale.setScalar(pulse);
      this.ghostMat.color.setHex(this.hoveredHit.kind === 'mine' ? 0xfb7185 : 0xfde68a);
    } else {
      this.ghostWire.visible = false;
    }
  }

  public pickCell(raycaster: THREE.Raycaster, mode: 'place' | 'mine'): BuildPickHit | null {
    const occupied = new Set(this.blocks.map((b) => `${b.x},${b.y},${b.z}`));
    const targets: THREE.Object3D[] = [];
    if (this.blocks.length > 0) targets.push(this.blocksMesh);
    if (mode === 'place') targets.push(this.padCollider);

    const hits = raycaster.intersectObjects(targets, false);
    if (hits.length === 0) return null;

    const hit = hits[0];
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
    if (!hit) this.ghostWire.visible = false;
  }

  public dispose(): void {
    for (const d of this.disposables) d.dispose();
  }
}
