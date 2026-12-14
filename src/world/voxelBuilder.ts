import * as THREE from 'three';
import { MOSAIC_PALETTE } from '../state/storage';

export const VOXEL_UNIT = 0.25;
export const MAX_MASONRY_VOXELS = 3; // <= 0.75u cap for stone/cliff masonry feel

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
}

export interface EaselCanvasRef {
  canvas: HTMLCanvasElement;
  texture: THREE.CanvasTexture;
  mesh: THREE.Mesh;
  updateFromGrid: (pixels: string) => void;
}

export interface IslandTelemetry {
  instanceCount: number;
  heroCount: number;
  microCount: number;
  batchCount: number;
  pointLightCount: number;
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

export function createVoxelMaterial(kind: VoxelMaterialKind): THREE.Material {
  switch (kind) {
    case 'matte':
      return new THREE.MeshStandardMaterial({
        color: 0xffffff,
        roughness: 0.86,
        metalness: 0.04,
      });
    case 'crystal':
      return new THREE.MeshPhysicalMaterial({
        color: 0xffffff,
        roughness: 0.16,
        metalness: 0.08,
        clearcoat: 0.75,
        clearcoatRoughness: 0.14,
        emissive: new THREE.Color(0x2a104b),
        emissiveIntensity: 0.18,
      });
    case 'gold':
      return new THREE.MeshStandardMaterial({
        color: 0xffffff,
        roughness: 0.24,
        metalness: 0.82,
        emissive: new THREE.Color(0x523400),
        emissiveIntensity: 0.14,
      });
    case 'emissive':
      return new THREE.MeshStandardMaterial({
        color: 0xffffff,
        roughness: 0.22,
        metalness: 0.05,
        emissive: new THREE.Color(0xffffff),
        emissiveIntensity: 0.52,
      });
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
    case 'water':
      return new THREE.MeshPhysicalMaterial({
        color: 0xffffff,
        roughness: 0.12,
        metalness: 0.05,
        transparent: true,
        opacity: 0.78,
        emissive: new THREE.Color(0x0ea5e9),
        emissiveIntensity: 0.22,
      });
  }
}

function cellKey(gx: number, gy: number, gz: number): string {
  return `${gx},${gy},${gz}`;
}

function toGrid(worldVal: number): number {
  return Math.round(worldVal / VOXEL_UNIT);
}

/**
 * 0.25u Axis-Aligned VoxelBuilder with 3D greedy merging and InstancedMesh material buckets.
 * Always resets internal buffers on build() for deterministic rebuilds.
 */
export class VoxelBuilder {
  private cells = new Map<string, VoxelCell>();
  private paletteRegistry = new Set<number>();

  public reset(): void {
    this.cells.clear();
    this.paletteRegistry.clear();
  }

  public addVoxel(
    x: number,
    y: number,
    z: number,
    color: number,
    opts: VoxelAddOptions = {},
  ): void {
    const gx = toGrid(x);
    const gy = toGrid(y);
    const gz = toGrid(z);
    this.setGridCell(gx, gy, gz, color, opts);
  }

  private setGridCell(
    gx: number,
    gy: number,
    gz: number,
    color: number,
    opts: VoxelAddOptions,
  ): void {
    const material = opts.material ?? 'matte';
    const detail = opts.detail ?? 'hero';
    const masonry = Boolean(opts.masonry);
    this.paletteRegistry.add(color);
    this.cells.set(cellKey(gx, gy, gz), {
      gx,
      gy,
      gz,
      color,
      material,
      detail,
      masonry,
    });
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
    for (let dx = 0; dx < gw; dx++) {
      for (let dy = 0; dy < gh; dy++) {
        for (let dz = 0; dz < gd; dz++) {
          this.setGridCell(gx0 + dx, gy0 + dy, gz0 + dz, color, opts);
        }
      }
    }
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
      this.setGridCell(gx, gy, gz, color, opts);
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
            this.setGridCell(gx, gy, gz, color, opts);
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
            this.setGridCell(gx, gy0 + dy, gz, color, opts);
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

  /**
   * 3D Greedy-merges adjacent identical cells.
   * Masonry cells cap merged run spans to <= MAX_MASONRY_VOXELS (0.75u) per axis.
   */
  public computeMergedBoxes(): MergedVoxelBox[] {
    const visited = new Set<string>();
    const sorted = Array.from(this.cells.values()).sort(
      (a, b) => a.gy - b.gy || a.gz - b.gz || a.gx - b.gx,
    );
    const boxes: MergedVoxelBox[] = [];

    const matches = (
      base: VoxelCell,
      gx: number,
      gy: number,
      gz: number,
    ): VoxelCell | null => {
      const k = cellKey(gx, gy, gz);
      if (visited.has(k)) return null;
      const c = this.cells.get(k);
      if (!c) return null;
      if (
        c.color === base.color &&
        c.material === base.material &&
        c.detail === base.detail &&
        c.masonry === base.masonry
      ) {
        return c;
      }
      return null;
    };

    for (const cell of sorted) {
      const startKey = cellKey(cell.gx, cell.gy, cell.gz);
      if (visited.has(startKey)) continue;

      const maxSpan = cell.masonry ? MAX_MASONRY_VOXELS : 16;

      // Expand along X
      let spanX = 1;
      while (spanX < maxSpan && matches(cell, cell.gx + spanX, cell.gy, cell.gz)) {
        spanX++;
      }

      // Expand along Z
      let spanZ = 1;
      outerZ: while (spanZ < maxSpan) {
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

      const sx = spanX * VOXEL_UNIT;
      const sy = spanY * VOXEL_UNIT;
      const sz = spanZ * VOXEL_UNIT;
      const cx = (cell.gx + (spanX - 1) * 0.5) * VOXEL_UNIT;
      const cy = (cell.gy + (spanY - 1) * 0.5) * VOXEL_UNIT;
      const cz = (cell.gz + (spanZ - 1) * 0.5) * VOXEL_UNIT;

      boxes.push({
        cx,
        cy,
        cz,
        sx,
        sy,
        sz,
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
   */
  public build(groupName = 'voxel-batch'): {
    group: THREE.Group;
    heroMeshes: THREE.InstancedMesh[];
    microMeshes: THREE.InstancedMesh[];
    mergedBoxes: MergedVoxelBox[];
    instanceCount: number;
    heroCount: number;
    microCount: number;
    batchCount: number;
    materials: THREE.Material[];
  } {
    const mergedBoxes = this.computeMergedBoxes();
    const group = new THREE.Group();
    group.name = groupName;

    const heroMeshes: THREE.InstancedMesh[] = [];
    const microMeshes: THREE.InstancedMesh[] = [];
    const materials: THREE.Material[] = [];

    const buckets = new Map<string, MergedVoxelBox[]>();
    for (const box of mergedBoxes) {
      const bKey = `${box.material}:${box.detail}`;
      const list = buckets.get(bKey);
      if (list) list.push(box);
      else buckets.set(bKey, [box]);
    }

    const dummy = new THREE.Object3D();
    const tmpColor = new THREE.Color();
    let heroCount = 0;
    let microCount = 0;

    for (const matKind of MATERIAL_KINDS) {
      for (const detailKind of ['hero', 'micro'] as VoxelDetailKind[]) {
        const list = buckets.get(`${matKind}:${detailKind}`);
        if (!list || list.length === 0) continue;

        const geom = detailKind === 'hero' ? getHeroVoxelGeometry() : getMicroVoxelGeometry();
        const mat = createVoxelMaterial(matKind);
        materials.push(mat);

        const inst = new THREE.InstancedMesh(geom, mat, list.length);
        inst.name = `${groupName}-${matKind}-${detailKind}`;
        const castsShadow = matKind !== 'glass' && matKind !== 'water' && matKind !== 'emissive';
        inst.castShadow = castsShadow;
        inst.receiveShadow = matKind !== 'glass';

        for (let i = 0; i < list.length; i++) {
          const b = list[i];
          dummy.position.set(b.cx, b.cy, b.cz);
          dummy.rotation.set(0, 0, 0);
          dummy.scale.set(b.sx, b.sy, b.sz);
          dummy.updateMatrix();
          inst.setMatrixAt(i, dummy.matrix);
          tmpColor.setHex(b.color);
          inst.setColorAt(i, tmpColor);
        }
        inst.instanceMatrix.needsUpdate = true;
        if (inst.instanceColor) inst.instanceColor.needsUpdate = true;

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

    // Mandatory palette/buffer reset on every build() call
    this.reset();

    return {
      group,
      heroMeshes,
      microMeshes,
      mergedBoxes,
      instanceCount: heroCount + microCount,
      heroCount,
      microCount,
      batchCount: heroMeshes.length + microMeshes.length,
      materials,
    };
  }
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
