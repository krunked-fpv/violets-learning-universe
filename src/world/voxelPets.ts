import * as THREE from 'three';
import type { WalkMap } from './violetWalk';
import {
  CELL_ORIGIN_SHIFT,
  VOXEL_UNIT,
  VoxelBuilder,
  buildPropMesh,
  createPropMaterial,
  type VoxelAddOptions,
} from './voxelBuilder';

/**
 * PURE-SCULPT MODULE #2 — VOXEL COMPANION PETS (WAVE 2)
 *
 * Six handcrafted companions at crisp micro-voxel scale (1 cell = 1/16u), each merged into a
 * handful of vertex-coloured meshes (body, eyes, and a few animated limbs).
 *
 * Unlocked pets stroll a verified waypoint graph, pause to look around and blink, and answer a
 * tap by turning to the camera for a joyful spin-hop. The Wave 1 `VoxelPetInstance` contract
 * (ids, names, pivots, eyes, hit collider, chirp trigger) is preserved.
 */

export type PetId = 'pip' | 'mochi' | 'luna' | 'waddles' | 'clover' | 'sparkle';

export type PetMoveState = 'idle' | 'walk';

export interface PetParts {
  head?: THREE.Object3D;
  wingL?: THREE.Object3D;
  wingR?: THREE.Object3D;
  ears?: THREE.Object3D;
  gills?: THREE.Object3D;
  tail?: THREE.Object3D;
}

export interface VoxelPetInstance {
  id: PetId;
  name: string;
  root: THREE.Group;
  bodyPivot: THREE.Group;
  eyes: THREE.Object3D[];
  tailOrWing: THREE.Group;
  hitCollider: THREE.Mesh;
  baseY: number;
  baseScale: number;
  phaseOffset: number;
  chirpTimer: number;
  blinkTimer: number;
  isBlinking: boolean;
  triggerChirp: () => void;
  // ---- Wave 2 living-world state ----
  parts: PetParts;
  moveState: PetMoveState;
  nodeIndex: number;
  targetIndex: number;
  walkT: number;
  idleTimer: number;
  walkSpeed: number;
  hopHeight: number;
  heading: number;
  /** World-space height of the pet (used for emote spawn points). */
  height: number;
  drawCalls: number;
}

/** Everything a pet needs to know about the world to stroll safely. */
export interface PetWorldContext {
  nodes: THREE.Vector3[];
  edges: [number, number][];
  /** Only true when the island verified every node + edge as flat, dry and unobstructed. */
  canPatrol: boolean;
  walkHeightAt: (x: number, z: number) => number;
  cameraPos: THREE.Vector3;
  pets: VoxelPetInstance[];
}

const U = VOXEL_UNIT;
const PV = 0.25; // prop scale: 0.25u builder cells become 1/16u pet micro-voxels
const CELL = U * PV;
const CHIRP_TIME = 0.95;

const MI: VoxelAddOptions = { material: 'matte', detail: 'micro' };
const GD: VoxelAddOptions = { material: 'gold', detail: 'micro' };
const CR: VoxelAddOptions = { material: 'crystal', detail: 'micro' };
const EM: VoxelAddOptions = { material: 'emissive', detail: 'micro' };

let wingMaterial: THREE.MeshStandardMaterial | null = null;
function getIceWingMaterial(): THREE.MeshStandardMaterial {
  if (!wingMaterial) {
    wingMaterial = createPropMaterial({ transparent: true, opacity: 0.66, roughness: 0.25 });
    wingMaterial.side = THREE.FrontSide;
  }
  return wingMaterial;
}

export interface CharacterBox {
  pivot: THREE.Object3D;
  local: THREE.Matrix4;
  color: number;
}

const eyeBoxes = new WeakMap<THREE.Object3D, CharacterBox[]>();

// Keep animated eye pivots (including blinks) but submit their voxels in Violet's batch.
export function collectEyes(pet: VoxelPetInstance): CharacterBox[] {
  return pet.eyes.flatMap((eye, i) => {
    const boxes = eyeBoxes.get(eye);
    if (!boxes) return [];
    const pivot = new THREE.Group();
    pivot.position.copy(eye.position);
    pivot.scale.copy(eye.scale);
    eye.parent?.add(pivot);
    eye.removeFromParent();
    (eye as THREE.Mesh).geometry.dispose();
    pet.eyes[i] = pivot;
    for (const box of boxes) box.pivot = pivot;
    pet.drawCalls--;
    return boxes;
  });
}

type Sculpt = (vb: VoxelBuilder) => void;

/** Sculpts one animated part around `pivot` (in pet cells) and returns it as a single mesh. */
function part(
  parent: THREE.Object3D,
  pivot: [number, number, number],
  sculpt: Sculpt,
  material?: THREE.Material,
  batchEyes = false,
): THREE.Mesh {
  const vb = new VoxelBuilder();
  sculpt(vb);
  vb.finishDetail({ ao: true, cull: true });
  const boxes = vb.computeMergedBoxes();
  vb.reset();
  const mesh = buildPropMesh(boxes, {
    scale: PV,
    origin: [pivot[0] * U, pivot[1] * U, pivot[2] * U],
    material,
  });
  mesh.position.set(pivot[0] * CELL, pivot[1] * CELL, pivot[2] * CELL);
  if (batchEyes) eyeBoxes.set(mesh, boxes.map(b => ({
    pivot: mesh,
    local: new THREE.Matrix4().makeScale(b.sx * PV, b.sy * PV, b.sz * PV).setPosition(
      (b.cx + CELL_ORIGIN_SHIFT - pivot[0] * U) * PV,
      (b.cy + CELL_ORIGIN_SHIFT - pivot[1] * U) * PV,
      (b.cz + CELL_ORIGIN_SHIFT - pivot[2] * U) * PV),
    color: b.color,
  })));
  parent.add(mesh);
  return mesh;
}

/** Fills a box with softly rounded vertical edges (plump silhouettes instead of bricks). */
function plump(
  vb: VoxelBuilder,
  x0: number,
  y0: number,
  z0: number,
  x1: number,
  y1: number,
  z1: number,
  color: number,
  opts: VoxelAddOptions = MI,
): void {
  for (let x = x0; x < x1; x++) {
    for (let y = y0; y < y1; y++) {
      for (let z = z0; z < z1; z++) {
        const ex = x === x0 || x === x1 - 1;
        const ey = y === y0 || y === y1 - 1;
        const ez = z === z0 || z === z1 - 1;
        if ((ex && ey && ez) || (ex && ez && x1 - x0 > 4 && z1 - z0 > 4)) continue;
        vb.setCell(x, y, z, color, opts);
      }
    }
  }
}

/**
 * Expressive eyes as one mesh: crisp dark pupils, a bright catch-light plus a soft lower glint, and an
 * optional gold iris ring or eye-white so they read against any coat from the hero overlook.
 * Built around the midpoint between the eyes so a blink is a simple scale.y squash.
 */
function eyes(
  parent: THREE.Object3D,
  center: [number, number, number],
  halfGap: number,
  w: number,
  h: number,
  color: number,
  style: { iris?: number; sclera?: number } = {},
): THREE.Mesh {
  const mesh = part(parent, center, (vb) => {
    for (const sgn of [-1, 1]) {
      const x0 = sgn === 1 ? center[0] + halfGap : center[0] - halfGap - w;
      const yb = center[1] - Math.floor(h / 2);
      const inner = sgn === 1 ? x0 : x0 + w - 1;
      const outer = sgn === 1 ? x0 + w - 1 : x0;
      if (style.iris !== undefined) {
        vb.fillGrid(x0 - 1, yb - 1, center[2], x0 + w + 1, yb + h + 1, center[2] + 1, style.iris, GD);
      }
      if (style.sclera !== undefined) {
        // Eye-white hugging the outer and lower edge of the pupil
        vb.fillGrid(outer + sgn, yb, center[2], outer + sgn + 1, yb + h, center[2] + 1, style.sclera, MI);
        vb.fillGrid(x0, yb - 1, center[2], x0 + w, yb, center[2] + 1, style.sclera, MI);
      }
      vb.fillGrid(x0, yb, center[2], x0 + w, yb + h, center[2] + 1, color, MI);
      // Sparkle catch-light on the top-inner corner, soft second glint low on the outer side
      vb.setCell(inner, yb + h - 1, center[2], 0xffffff, EM);
      if (h >= 3 && w >= 2) vb.setCell(outer, yb, center[2], 0xcfe2ff, EM);
    }
  }, undefined, true);
  mesh.scale.z = 0.45;
  mesh.castShadow = false;
  return mesh;
}

interface PetBuild {
  name: string;
  eyes: THREE.Mesh;
  parts: PetParts;
  heightCells: number;
  scale: number;
  walkSpeed: number;
  hopHeight: number;
}

function buildPip(body: THREE.Group, tail: THREE.Group): PetBuild {
  const coat = 0xfaf7ff;
  const ice = 0xdbe9ff;
  part(body, [0, 0, 0], (vb) => {
    // Legs + lavender paws
    for (const [x, z] of [[-4, -5], [2, -5], [-4, 1], [2, 1]] as [number, number][]) {
      vb.fillGrid(x, 0, z, x + 2, 4, z + 2, ice, MI);
      vb.fillGrid(x, 0, z, x + 2, 1, z + 3, 0xc9b8f0, MI);
    }
    plump(vb, -4, 3, -6, 4, 10, 4, coat);
    vb.fillGrid(-3, 9, -5, 3, 10, -2, 0xcbbdf2, MI); // soft lavender saddle so the white coat reads on snow
    vb.fillGrid(-2, 9, -6, 2, 10, -5, 0xdcd2f7, MI);
    vb.fillGrid(-3, 4, 4, 3, 9, 5, 0xffffff, MI); // chest fluff
    vb.fillGrid(-2, 5, 5, 2, 8, 6, 0xffffff, MI);
    // Berry-rose collar with a little gold star tag
    for (let x = -5; x < 5; x++) {
      for (let z = -2; z < 6; z++) {
        if (x !== -5 && x !== 4 && z !== -2 && z !== 5) continue;
        vb.setCell(x, 8, z, (x + z) % 4 === 0 ? 0xff9cc8 : 0xf0569a, MI);
      }
    }
    vb.fillGrid(-1, 6, 6, 1, 8, 7, 0xfbbf24, GD);
    vb.setCell(-1, 7, 7, 0xfde68a, GD);
    vb.setCell(0, 7, 7, 0xfde68a, GD);
    // Big head
    plump(vb, -5, 9, -1, 5, 17, 7, coat);
    vb.fillGrid(-2, 9, 7, 2, 12, 9, 0xfff5f9, MI); // snout
    vb.fillGrid(-1, 11, 9, 1, 12, 10, 0x3b1f5c, MI); // nose
    vb.setCell(-1, 9, 9, 0xff9cc0, MI); // tiny tongue smile
    vb.setCell(0, 9, 9, 0xff9cc0, MI);
    // Rosy cheeks + fluffy cheek ruffs
    vb.fillGrid(-5, 10, 6, -3, 12, 7, 0xff9cc0, MI);
    vb.fillGrid(3, 10, 6, 5, 12, 7, 0xff9cc0, MI);
    vb.fillGrid(-6, 10, 2, -5, 13, 5, coat, MI);
    vb.fillGrid(5, 10, 2, 6, 13, 5, coat, MI);
    vb.setCell(-6, 9, 3, 0xffffff, MI);
    vb.setCell(5, 9, 3, 0xffffff, MI);
    vb.fillGrid(-1, 16, 3, 1, 17, 6, 0xcbbdf2, MI); // lavender forehead blaze
    // Lavender-tipped ears with pink inner
    for (const sgn of [-1, 1]) {
      const x0 = sgn === 1 ? 2 : -5;
      vb.fillGrid(x0, 17, 1, x0 + 3, 20, 3, coat, MI);
      vb.fillGrid(x0 + 1, 17, 3, x0 + 2, 19, 4, 0xffb3cf, MI);
      const xt = sgn === 1 ? 3 : -5;
      vb.fillGrid(xt, 20, 1, xt + 2, 22, 3, 0xb89bf0, MI);
      vb.setCell(sgn === 1 ? 4 : -5, 22, 1, 0xa184e6, MI);
      vb.setCell(sgn === 1 ? 4 : -5, 22, 2, 0xa184e6, MI);
    }
  });
  // Fluffy curled white-and-ice tail
  tail.position.set(0, 6 * CELL, -6 * CELL);
  part(tail, [0, 0, 0], (vb) => {
    plump(vb, -2, -2, -4, 2, 3, 1, coat);
    plump(vb, -3, 1, -8, 3, 8, -3, coat);
    plump(vb, -2, 7, -7, 2, 12, -2, ice);
    vb.fillGrid(-2, 10, -4, 2, 13, -1, 0xbfdcff, MI); // ice-dipped curl tip
    vb.fillGrid(-3, 3, -9, 3, 6, -8, 0xffffff, MI); // extra fluff tufts down the plume
    vb.fillGrid(-1, 12, -6, 1, 13, -4, 0xa9cfff, MI);
  });
  return {
    name: 'Pip',
    eyes: eyes(body, [0, 14, 7], 2, 2, 3, 0x1e1033),
    parts: { tail },
    heightCells: 23,
    scale: 0.68,
    walkSpeed: 1.5,
    hopHeight: 0.28,
  };
}

function buildMochi(body: THREE.Group, tail: THREE.Group): PetBuild {
  const skin = 0xcdb4f6;
  const light = 0xddc9fb;
  part(body, [0, 0, 0], (vb) => {
    for (const [x, z] of [[-6, -6], [4, -6], [-6, 0], [4, 0]] as [number, number][]) {
      vb.fillGrid(x, 0, z, x + 2, 3, z + 2, 0xb99be9, MI); // splayed stubby legs
      vb.fillGrid(x, 0, z + 2, x + 2, 1, z + 3, 0xefe4ff, MI); // pale toe nubs
    }
    plump(vb, -4, 1, -8, 4, 8, 3, skin);
    vb.fillGrid(-3, 1, -6, 3, 2, 2, 0xefe4ff, MI); // pale belly
    // Wide chubby head
    plump(vb, -6, 2, 1, 6, 11, 9, light);
    // Happy smile + blush
    vb.fillGrid(-2, 4, 8, 2, 5, 9, 0xb0508a, MI);
    vb.setCell(-3, 5, 8, 0xb0508a, MI);
    vb.setCell(2, 5, 8, 0xb0508a, MI);
    vb.fillGrid(-5, 4, 8, -3, 6, 9, 0xff8fc0, MI);
    vb.fillGrid(3, 4, 8, 5, 6, 9, 0xff8fc0, MI);
    // Soft pink dorsal crest: three rounded nubs down the spine
    for (const z of [-6, -3, 0]) vb.fillGrid(-1, 8, z, 1, 9, z + 2, 0xff9cc8, MI);
    vb.fillGrid(-1, 10, 3, 1, 11, 6, 0xefe4ff, MI); // pale forehead stripe
  });
  // Unmistakable pink frilly external gills (three stalks per side)
  const gills = new THREE.Group();
  gills.position.set(0, 7 * CELL, 4 * CELL);
  body.add(gills);
  part(gills, [0, 0, 0], (vb) => {
    for (const sgn of [-1, 1]) {
      const stalk = (len: number, y: number, tipUp: number): void => {
        for (let i = 0; i < len; i++) {
          const x = sgn === 1 ? 6 + i : -7 - i;
          const rise = i >= len - 1 ? tipUp : 0;
          vb.fillGrid(x, y + rise, -1, x + 1, y + rise + 2, 1, i >= len - 1 ? 0xffb3d1 : 0xff7eb6, MI);
        }
        // feathery frill nubs
        const fx = sgn === 1 ? 7 : -8;
        vb.setCell(fx, y + 2, -1, 0xffb3d1, MI);
        vb.setCell(fx, y - 1, 0, 0xff9cc8, MI);
        // a second, fluffier pair of fronds toward the tip
        const fx2 = sgn === 1 ? 5 + len - 1 : -6 - len + 1;
        vb.setCell(fx2, y + 2, 0, 0xffd0e4, MI);
        vb.setCell(fx2 - sgn, y + 2, 0, 0xffb3d1, MI);
      };
      stalk(4, 2, 1);
      stalk(4, -1, 0);
      stalk(3, -4, -1);
    }
  });
  tail.position.set(0, 4 * CELL, -8 * CELL);
  part(tail, [0, 0, 0], (vb) => {
    vb.fillGrid(-1, -2, -8, 1, 4, 0, skin, MI);
    vb.fillGrid(-1, 4, -7, 1, 6, -1, 0xff9cc8, MI); // fin ridge
    vb.fillGrid(-1, 1, -10, 1, 5, -8, 0xff7eb6, MI);
  });
  return {
    name: 'Mochi',
    eyes: eyes(body, [0, 8, 9], 3, 2, 3, 0x1e1033),
    parts: { tail, gills },
    heightCells: 12,
    scale: 1.24,
    walkSpeed: 0.95,
    hopHeight: 0.14,
  };
}

function buildLuna(body: THREE.Group, wings: THREE.Group): PetBuild {
  const feather = 0x7c4ddb;
  const dark = 0x5b34b8;
  part(body, [0, 0, 0], (vb) => {
    vb.fillGrid(-4, 0, 1, -1, 2, 5, 0xfbbf24, GD); // golden feet
    vb.fillGrid(1, 0, 1, 4, 2, 5, 0xfbbf24, GD);
    plump(vb, -5, 2, -4, 5, 12, 4, feather);
    // Lilac belly with a deliberate constellation of feather-stars
    vb.fillGrid(-3, 3, 4, 3, 10, 5, 0xd9c8ff, MI);
    for (const [x, y] of [[-2, 8], [1, 8], [-1, 6], [2, 5], [-2, 4]] as [number, number][]) {
      vb.setCell(x, y, 4, 0xfde68a, GD);
    }
    vb.fillGrid(-2, 2, -6, 2, 5, -4, dark, MI); // tail feathers
    vb.fillGrid(-3, 2, -7, 3, 3, -5, 0xd9c8ff, MI); // pale fanned feather tips
    // Fluffy scalloped chest ruff under the chin
    for (let x = -4; x < 4; x++) vb.setCell(x, (x & 1) === 0 ? 10 : 11, 4, 0xc9b3ff, MI);
  });
  // Head on its own pivot for the signature tilt
  const head = new THREE.Group();
  head.position.set(0, 12 * CELL, 0);
  body.add(head);
  part(head, [0, 0, 0], (vb) => {
    plump(vb, -6, 0, -4, 6, 9, 5, 0x8f63e6);
    vb.fillGrid(-5, 1, 5, 5, 8, 6, 0xe6dcff, MI); // facial disc
    vb.fillGrid(-1, 2, 6, 1, 4, 7, 0xfbbf24, GD); // beak
    vb.setCell(0, 1, 6, 0xf59e0b, GD);
    // Rosy cheeks on the facial disc + a little widow's-peak brow
    vb.fillGrid(-5, 2, 5, -3, 3, 6, 0xffa8cf, MI);
    vb.fillGrid(3, 2, 5, 5, 3, 6, 0xffa8cf, MI);
    vb.fillGrid(-1, 7, 5, 1, 8, 6, dark, MI);
    for (const sgn of [-1, 1]) {
      const x0 = sgn === 1 ? 4 : -6;
      vb.fillGrid(x0, 9, -1, x0 + 2, 11, 2, dark, MI); // ear tufts
      vb.fillGrid(sgn === 1 ? 5 : -6, 11, 0, sgn === 1 ? 6 : -5, 13, 1, dark, MI);
      vb.setCell(sgn === 1 ? 5 : -6, 13, 0, 0xd9c8ff, MI); // pale tuft tip
    }
  });
  const eyeMesh = eyes(head, [0, 5, 6], 1, 2, 2, 0x1e1033, { iris: 0xffc533 });
  // Wings on shoulder pivots
  const wing = (sgn: number): THREE.Group => {
    const g = new THREE.Group();
    g.position.set(sgn * 5 * CELL, 11 * CELL, 0);
    wings.add(g);
    part(g, [0, 0, 0], (vb) => {
      const x0 = sgn === 1 ? 0 : -2;
      vb.fillGrid(x0, -8, -3, x0 + 2, 0, 3, 0x6a3fcf, MI);
      vb.fillGrid(x0, -10, -2, x0 + 2, -8, 2, dark, MI);
      vb.fillGrid(x0, -11, -1, x0 + 2, -10, 1, 0xd9c8ff, MI);
      // Layered feather bars across the wing
      vb.fillGrid(x0, -4, -3, x0 + 2, -3, 3, 0x9a78ec, MI);
      vb.fillGrid(x0, -7, -3, x0 + 2, -6, 3, 0x9a78ec, MI);
    });
    return g;
  };
  return {
    name: 'Luna',
    eyes: eyeMesh,
    parts: { head, wingL: wing(-1), wingR: wing(1) },
    heightCells: 25,
    scale: 0.64,
    walkSpeed: 1.05,
    hopHeight: 0.22,
  };
}

function buildWaddles(body: THREE.Group, wings: THREE.Group): PetBuild {
  const tux = 0x2b2a4a;
  part(body, [0, 0, 0], (vb) => {
    vb.fillGrid(-4, 0, 0, -1, 1, 6, 0xff9f2e, MI); // orange feet
    vb.fillGrid(1, 0, 0, 4, 1, 6, 0xff9f2e, MI);
    plump(vb, -5, 1, -4, 5, 13, 4, tux);
    vb.fillGrid(-3, 2, 4, 3, 11, 5, 0xfdfdff, MI); // tuxedo belly
    vb.fillGrid(-2, 11, 4, 2, 12, 5, 0xfdfdff, MI);
    plump(vb, -5, 13, -4, 5, 20, 4, tux);
    vb.fillGrid(-3, 14, 4, 3, 18, 5, 0xfdfdff, MI); // face patch
    vb.fillGrid(-2, 18, 4, -1, 19, 5, 0xfdfdff, MI);
    vb.fillGrid(1, 18, 4, 2, 19, 5, 0xfdfdff, MI);
    vb.fillGrid(-1, 14, 5, 1, 16, 7, 0xff9f2e, MI); // beak
    vb.fillGrid(-3, 14, 4, -2, 16, 5, 0xff9cc0, MI); // rosy cheeks
    vb.fillGrid(2, 14, 4, 3, 16, 5, 0xff9cc0, MI);
    vb.fillGrid(-2, 8, 4, 2, 11, 5, 0xffe9a8, MI); // warm golden bib
    vb.fillGrid(-1, 1, -5, 1, 3, -4, tux, MI); // stubby tail
    // Cosy rose beanie with a folded brim and a snow-white pom-pom
    for (let x = -6; x < 6; x++) {
      for (let z = -5; z < 5; z++) {
        if (x > -6 && x < 5 && z > -5 && z < 4) continue;
        vb.setCell(x, 19, z, 0xffd9ea, MI);
      }
    }
    plump(vb, -5, 20, -4, 5, 22, 4, 0xff6fa8);
    vb.fillGrid(-3, 22, -3, 3, 23, 3, 0xff8fbd, MI);
    vb.fillGrid(-1, 23, -1, 1, 25, 1, 0xffffff, MI);
    // Sparkly rose-pink scarf: glitter runs in an even checker, never random
    for (let x = -6; x < 6; x++) {
      for (let z = -5; z < 5; z++) {
        if (x > -6 && x < 5 && z > -5 && z < 4) continue;
        for (let y = 12; y < 14; y++) {
          vb.setCell(x, y, z, (x + y + z) % 3 === 0 ? 0xffd9ea : 0xff6fa8, (x + y + z) % 3 === 0 ? EM : MI);
        }
      }
    }
    vb.fillGrid(-5, 8, 5, -3, 12, 6, 0xff6fa8, MI); // scarf tail
    vb.fillGrid(-5, 7, 5, -3, 8, 6, 0xffd9ea, MI);
  });
  const flipper = (sgn: number): THREE.Group => {
    const g = new THREE.Group();
    g.position.set(sgn * 5 * CELL, 11 * CELL, 0);
    wings.add(g);
    part(g, [0, 0, 0], (vb) => {
      const x0 = sgn === 1 ? 0 : -1;
      vb.fillGrid(x0, -7, -2, x0 + 1, 0, 2, tux, MI);
      vb.fillGrid(x0, -8, -1, x0 + 1, -7, 1, 0x3d3b63, MI);
      vb.fillGrid(x0, -7, 1, x0 + 1, -1, 2, 0x5a5788, MI); // pale leading edge
    });
    return g;
  };
  return {
    name: 'Waddles',
    eyes: eyes(body, [0, 17, 5], 1, 2, 2, 0x0f172a),
    parts: { wingL: flipper(-1), wingR: flipper(1) },
    heightCells: 25,
    scale: 0.64,
    walkSpeed: 0.85,
    hopHeight: 0.1,
  };
}

function buildClover(body: THREE.Group, tail: THREE.Group): PetBuild {
  const cream = 0xfff6ea;
  part(body, [0, 0, 0], (vb) => {
    vb.fillGrid(-5, 0, -6, -2, 2, -1, 0xfdebd8, MI); // big back feet
    vb.fillGrid(2, 0, -6, 5, 2, -1, 0xfdebd8, MI);
    vb.fillGrid(-4, 0, 1, -2, 3, 4, 0xfdebd8, MI); // front paws
    vb.fillGrid(2, 0, 1, 4, 3, 4, 0xfdebd8, MI);
    plump(vb, -4, 2, -6, 4, 9, 3, cream);
    plump(vb, -5, 8, -1, 5, 16, 7, cream);
    vb.fillGrid(-1, 10, 7, 1, 11, 8, 0xff8fb8, MI); // nose
    vb.setCell(-1, 9, 7, 0xd9a3b4, MI);
    vb.setCell(0, 9, 7, 0xd9a3b4, MI);
    vb.fillGrid(-5, 9, 6, -3, 11, 7, 0xffa3c6, MI); // blush
    vb.fillGrid(3, 9, 6, 5, 11, 7, 0xffa3c6, MI);
    vb.fillGrid(-6, 9, 2, -5, 12, 5, cream, MI); // puffy cheek fluff
    vb.fillGrid(5, 9, 2, 6, 12, 5, cream, MI);
    vb.fillGrid(-2, 3, 3, 2, 6, 4, 0xffffff, MI); // white chest fluff
    vb.fillGrid(-3, 8, -5, 3, 9, -2, 0xf6dcc0, MI); // warm biscuit saddle so the cream coat reads on snow
    // Lucky four-leaf clover tucked between the ears
    vb.fillGrid(-1, 16, 5, 1, 17, 6, 0x22c55e, MI);
    vb.fillGrid(-2, 17, 5, 0, 18, 6, 0x4ade80, MI);
    vb.fillGrid(0, 17, 5, 2, 18, 6, 0x4ade80, MI);
    vb.fillGrid(-1, 18, 5, 1, 19, 6, 0x86efac, MI);
    // Rose collar + golden star charm
    vb.fillGrid(-4, 8, 3, 4, 9, 4, 0xff7eb6, MI);
    vb.fillGrid(-1, 5, 3, 1, 8, 4, 0xfbbf24, GD);
    vb.fillGrid(-2, 6, 3, 2, 7, 4, 0xfde68a, GD);
  });
  // Tall pink-lined ears on one bobbing pivot
  const ears = new THREE.Group();
  ears.position.set(0, 16 * CELL, 3 * CELL);
  body.add(ears);
  part(ears, [0, 0, 0], (vb) => {
    for (const sgn of [-1, 1]) {
      const x0 = sgn === 1 ? 2 : -4;
      vb.fillGrid(x0, 0, -1, x0 + 2, 9, 1, cream, MI);
      vb.fillGrid(x0, 1, 1, x0 + 2, 8, 2, 0xffb3cf, MI); // pink lining faces forward
      const flop = sgn === 1 ? 1 : 0; // right ear tip flops forward
      vb.fillGrid(x0, 9, -1 + flop, x0 + 2, 10, 1 + flop, 0xf6dcc0, MI);
      vb.fillGrid(x0, 8, -1, x0 + 2, 9, 0, 0xf6dcc0, MI); // biscuit-tipped ear backs
    }
  });
  // Fluffy cotton tail
  tail.position.set(0, 5 * CELL, -6 * CELL);
  part(tail, [0, 0, 0], (vb) => {
    plump(vb, -3, -3, -4, 3, 3, 0, 0xffffff);
    vb.fillGrid(-2, -2, -5, 2, 2, -4, 0xffffff, MI);
    vb.fillGrid(-1, 3, -3, 1, 4, -1, 0xffffff, MI);
  });
  return {
    name: 'Clover',
    eyes: eyes(body, [0, 13, 7], 2, 2, 3, 0x1e1033),
    parts: { tail, ears },
    heightCells: 26,
    scale: 0.64,
    walkSpeed: 1.3,
    hopHeight: 0.34,
  };
}

function buildSparkle(body: THREE.Group, wings: THREE.Group): PetBuild {
  const scaleA = 0x9b7bf0;
  const scaleB = 0xb49cf7;
  const iri = 0x9fd8ff;
  // Iridescent crystal scales: a regular 2x2 lattice with an ice glint on every third diagonal
  const scaly = (x: number, y: number, z: number): number => {
    const k = (x >> 1) + (y >> 1) + (z >> 1);
    if (k % 3 === 0 && ((x >> 1) + (z >> 1)) % 2 === 0) return iri;
    return k % 2 === 0 ? scaleA : scaleB;
  };
  part(body, [0, 0, 0], (vb) => {
    for (const [x, z] of [[-4, -5], [2, -5], [-4, 1], [2, 1]] as [number, number][]) {
      vb.fillGrid(x, 0, z, x + 2, 3, z + 2, 0x8566e0, MI);
      vb.fillGrid(x, 0, z + 2, x + 2, 1, z + 3, 0xe9e2ff, MI); // claws
    }
    for (let x = -4; x < 4; x++) {
      for (let y = 2; y < 10; y++) {
        for (let z = -6; z < 3; z++) {
          const ex = x === -4 || x === 3;
          const ez = z === -6 || z === 2;
          if (ex && ez) continue;
          vb.setCell(x, y, z, scaly(x, y, z), CR);
        }
      }
    }
    vb.fillGrid(-3, 2, 3, 3, 8, 4, 0xffc9de, MI); // pastel-pink belly
    vb.fillGrid(-3, 1, -4, 3, 2, 2, 0xffc9de, MI);
    for (let x = -5; x < 5; x++) {
      for (let y = 9; y < 17; y++) {
        for (let z = 0; z < 8; z++) {
          const ex = x === -5 || x === 4;
          const ey = y === 9 || y === 16;
          const ez = z === 0 || z === 7;
          if ((ex && ey && ez) || (ex && ez)) continue;
          vb.setCell(x, y, z, scaly(x, y, z), CR);
        }
      }
    }
    vb.fillGrid(-3, 9, 8, 3, 13, 10, 0xc9b6fb, MI); // snout
    vb.setCell(-2, 12, 10, 0x4c1d95, MI);
    vb.setCell(1, 12, 10, 0x4c1d95, MI);
    vb.fillGrid(-2, 9, 10, 2, 10, 11, 0xffc9de, MI); // smile
    vb.fillGrid(-4, 10, 7, -3, 12, 8, 0xff8fc0, MI); // rosy cheeks
    vb.fillGrid(3, 10, 7, 4, 12, 8, 0xff8fc0, MI);
    for (const y of [3, 5, 7]) vb.fillGrid(-3, y, 3, 3, y + 1, 4, 0xffe0ec, MI); // banded belly plates
    // Tiny crown horns (a three-point tiara)
    vb.fillGrid(-4, 17, 3, -3, 19, 5, 0xffd45e, GD);
    vb.fillGrid(-1, 17, 3, 1, 20, 5, 0xffd45e, GD);
    vb.fillGrid(3, 17, 3, 4, 19, 5, 0xffd45e, GD);
    vb.fillGrid(-1, 20, 3, 1, 21, 5, 0xfff1b8, GD);
    vb.fillGrid(-1, 18, 5, 1, 19, 6, 0xff7eb6, EM); // rose gem set in the tiara
    // Ice crystal back spines
    for (const z of [-5, -2, 1]) vb.fillGrid(-1, 10, z, 1, 12, z + 2, iri, CR);
  });
  // Tail with a crystal arrow tip
  const tail = new THREE.Group();
  tail.position.set(0, 4 * CELL, -6 * CELL);
  body.add(tail);
  part(tail, [0, 0, 0], (vb) => {
    vb.fillGrid(-2, -1, -4, 2, 3, 0, scaleA, CR);
    vb.fillGrid(-1, -2, -8, 1, 1, -4, scaleB, CR);
    vb.fillGrid(-2, -3, -11, 2, -1, -8, iri, CR);
    vb.fillGrid(-1, -3, -12, 1, -1, -11, 0xe0f4ff, CR);
    vb.fillGrid(-3, -3, -10, 3, -1, -9, 0xe0f4ff, CR); // flared arrow barbs
    vb.fillGrid(-1, 3, -3, 1, 4, -1, iri, CR); // crystal spine nubs
    vb.fillGrid(-1, 1, -7, 1, 2, -5, iri, CR);
  });
  // Translucent fluttering ice wings
  const wing = (sgn: number): THREE.Group => {
    const g = new THREE.Group();
    g.position.set(sgn * 3 * CELL, 10 * CELL, -2 * CELL);
    wings.add(g);
    part(
      g,
      [0, 0, 0],
      (vb) => {
        for (let i = 0; i < 11; i++) {
          const x = sgn === 1 ? i : -1 - i;
          const top = 9 - Math.floor(i / 3);
          const bottom = i % 3 === 2 ? 2 : i % 3 === 1 ? 1 : 0; // scalloped trailing edge
          vb.fillGrid(x, bottom, 0, x + 1, top, 1, i % 3 === 0 ? 0xe6f6ff : 0xbfeaff, CR);
          vb.setCell(x, top - 1, 0, 0xc9b6fb, CR); // lavender leading edge
          if (i % 3 === 0 && i > 0) vb.setCell(x, bottom, 0, 0xffc9de, CR); // rose-tipped wing fingers
        }
      },
      getIceWingMaterial(),
    ).castShadow = false;
    return g;
  };
  return {
    name: 'Sparkle',
    eyes: eyes(body, [0, 14, 8], 2, 2, 3, 0x2e1065, { sclera: 0xffffff }),
    parts: { tail, wingL: wing(-1), wingR: wing(1) },
    heightCells: 21,
    scale: 0.74,
    walkSpeed: 1.15,
    hopHeight: 0.26,
  };
}

function nearestNode(nodes: THREE.Vector3[], pos: THREE.Vector3): number {
  let best = 0;
  let bestD = Infinity;
  for (let i = 0; i < nodes.length; i++) {
    const d = Math.hypot(nodes[i].x - pos.x, nodes[i].z - pos.z);
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  return best;
}

export function createVoxelPet(
  id: PetId,
  basePos: THREE.Vector3,
  facingY: number,
  patrolNodes: THREE.Vector3[] = [],
): VoxelPetInstance {
  const root = new THREE.Group();
  root.name = `pet-${id}`;
  root.position.copy(basePos);
  root.rotation.y = facingY;

  const bodyPivot = new THREE.Group();
  root.add(bodyPivot);

  const tailOrWing = new THREE.Group();
  bodyPivot.add(tailOrWing);

  let build: PetBuild;
  switch (id) {
    case 'pip':
      build = buildPip(bodyPivot, tailOrWing);
      break;
    case 'mochi':
      build = buildMochi(bodyPivot, tailOrWing);
      break;
    case 'luna':
      build = buildLuna(bodyPivot, tailOrWing);
      break;
    case 'waddles':
      build = buildWaddles(bodyPivot, tailOrWing);
      break;
    case 'clover':
      build = buildClover(bodyPivot, tailOrWing);
      break;
    case 'sparkle':
      build = buildSparkle(bodyPivot, tailOrWing);
      break;
  }
  root.scale.setScalar(build.scale);
  const height = build.heightCells * CELL * build.scale;

  // Click/tap collider so Violet can tap any pet to make it chirp & spin-hop!
  const hitCollider = new THREE.Mesh(
    new THREE.SphereGeometry(Math.max(0.65, height * 0.68) / build.scale, 8, 8),
    new THREE.MeshBasicMaterial({ visible: false }),
  );
  hitCollider.position.set(0, (height * 0.5) / build.scale, 0);
  hitCollider.userData = { petId: id };
  root.add(hitCollider);

  let drawCalls = 0;
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.isMesh && m !== hitCollider) drawCalls++;
  });

  const startNode = patrolNodes.length > 0 ? nearestNode(patrolNodes, basePos) : -1;
  const phaseOffset = Math.random() * Math.PI * 2;
  const instance: VoxelPetInstance = {
    id,
    name: build.name,
    root,
    bodyPivot,
    eyes: [build.eyes],
    tailOrWing,
    hitCollider,
    baseY: basePos.y,
    baseScale: build.scale,
    phaseOffset,
    chirpTimer: 0,
    blinkTimer: 2 + Math.random() * 3,
    isBlinking: false,
    triggerChirp: () => {
      instance.chirpTimer = CHIRP_TIME;
    },
    parts: build.parts,
    moveState: 'idle',
    nodeIndex: startNode,
    targetIndex: startNode,
    walkT: 0,
    idleTimer: 1.5 + (phaseOffset % 3),
    walkSpeed: build.walkSpeed,
    hopHeight: build.hopHeight,
    heading: facingY,
    height,
    drawCalls,
  };

  return instance;
}

function turnToward(current: number, target: number, maxStep: number): number {
  let diff = (target - current) % (Math.PI * 2);
  if (diff > Math.PI) diff -= Math.PI * 2;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return current + Math.max(-maxStep, Math.min(maxStep, diff));
}

function nodeTaken(ctx: PetWorldContext, self: VoxelPetInstance, node: number): boolean {
  for (const other of ctx.pets) {
    if (other === self || !other.root.visible) continue;
    if (other.nodeIndex === node || other.targetIndex === node) return true;
  }
  return false;
}

function pickNextNode(ctx: PetWorldContext, pet: VoxelPetInstance): number {
  const options: number[] = [];
  for (const [a, b] of ctx.edges) {
    if (a === pet.nodeIndex && !nodeTaken(ctx, pet, b)) options.push(b);
    else if (b === pet.nodeIndex && !nodeTaken(ctx, pet, a)) options.push(a);
  }
  if (options.length === 0) return -1;
  return options[Math.floor(Math.random() * options.length)];
}

/** Species signature motions layered on top of locomotion. */
function animateSignature(pet: VoxelPetInstance, elapsed: number, walking: boolean): void {
  const t = elapsed + pet.phaseOffset;
  const p = pet.parts;
  switch (pet.id) {
    case 'pip':
      pet.tailOrWing.rotation.y = Math.sin(t * 5.2) * 0.3;
      pet.tailOrWing.rotation.x = Math.sin(t * 2.6) * 0.06;
      break;
    case 'mochi':
      if (p.gills) p.gills.rotation.z = Math.sin(t * 6.5) * 0.07;
      pet.tailOrWing.rotation.y = Math.sin(t * 3.4) * 0.34;
      pet.bodyPivot.rotation.z = Math.sin(t * (walking ? 9 : 2.2)) * (walking ? 0.09 : 0.03);
      break;
    case 'luna': {
      // Slow curious head-tilt with a hold at each side, plus periodic wing flaps
      if (p.head) p.head.rotation.z = Math.max(-1, Math.min(1, Math.sin(t * 0.9) * 2.2)) * 0.26;
      const flap = Math.max(0, Math.sin(t * 0.7)) > 0.82 || walking ? Math.abs(Math.sin(t * 11)) : 0;
      if (p.wingL) p.wingL.rotation.z = -0.08 - flap * 0.75;
      if (p.wingR) p.wingR.rotation.z = 0.08 + flap * 0.75;
      break;
    }
    case 'waddles': {
      const rock = Math.sin(t * (walking ? 8.5 : 1.8)) * (walking ? 0.17 : 0.03);
      pet.bodyPivot.rotation.z = rock;
      if (p.wingL) p.wingL.rotation.z = -0.12 - Math.max(0, rock) * 1.6;
      if (p.wingR) p.wingR.rotation.z = 0.12 - Math.min(0, rock) * 1.6;
      break;
    }
    case 'clover':
      if (p.ears) {
        p.ears.rotation.x = Math.sin(t * (walking ? 9 : 2.4)) * (walking ? 0.2 : 0.07);
        p.ears.rotation.z = Math.sin(t * 1.3) * 0.04;
      }
      pet.tailOrWing.rotation.y = Math.sin(t * 7) * 0.12;
      break;
    case 'sparkle': {
      const flutter = Math.sin(t * 16) * 0.32 + 0.3;
      if (p.wingL) p.wingL.rotation.y = flutter;
      if (p.wingR) p.wingR.rotation.y = -flutter;
      if (p.tail) p.tail.rotation.y = Math.sin(t * 3.1) * 0.3;
      break;
    }
  }
}

/** Pip follows the same dry ledges as Violet but can duck below a lower roof. */
export class PetBedVisit {
  private destination?: THREE.Vector3;
  private path: THREE.Vector3[] = [];
  private revision = -1;
  sleeping = false;

  step(pet: VoxelPetInstance, map: WalkMap, bed: THREE.Vector3 | undefined, dt: number, time: number): boolean {
    if (pet.id !== 'pip') return false;
    const p = pet.root.position;
    if (this.sleeping) {
      pet.bodyPivot.scale.setScalar(1);
      pet.bodyPivot.rotation.z = 0;
      pet.root.scale.setScalar(pet.baseScale);
    }
    this.sleeping = false;
    if (!bed) {
      this.destination = undefined;
      return false;
    }
    if (!this.destination?.equals(bed) || this.revision !== map.revision) {
      this.destination = bed.clone();
      this.revision = map.revision;
      this.path = map.route(p,bed,0.78,0.1);
    }
    const target = this.path[0];
    if (target) {
      const dx = target.x - p.x, dz = target.z - p.z;
      const length = Math.hypot(dx,dz);
      const f = length ? Math.min(1,dt*5.4/length) : 1;
      pet.root.rotation.y = Math.atan2(dx,dz);
      p.x += f*dx;
      p.z += f*dz;
      const y = map.height(p.x,p.z,p.y+0.65);
      p.y = THREE.MathUtils.lerp(p.y,y > -100 ? y : target.y,1-Math.exp(-16*dt));
      pet.bodyPivot.position.y = Math.abs(Math.sin(time*13))*0.17;
      if (f === 1) this.path.shift();
      return true;
    }
    if (p.distanceToSquared(bed) > 0.36) return false;
    p.copy(bed);
    if (pet.chirpTimer > 0) return true;
    this.sleeping = true;
    pet.root.rotation.y = -0.29;
    pet.root.scale.setScalar(pet.baseScale*0.64);
    pet.bodyPivot.scale.set(1.02,0.58+0.032*Math.sin(time*2.4),0.92);
    pet.bodyPivot.position.y = 0.025;
    pet.bodyPivot.rotation.set(0.13,0,-0.15);
    pet.tailOrWing.rotation.set(0.12,-1.52,0.24);
    for (const eye of pet.eyes) eye.scale.y = 0.095;
    return true;
  }

  /** Something exciting happened: Pip springs out of his nap pose (the visit re-plans afterwards). */
  wake(pet: VoxelPetInstance): void {
    if (pet.id !== 'pip' || !this.sleeping) return;
    pet.bodyPivot.scale.setScalar(1);
    pet.bodyPivot.rotation.set(0,0,0);
    pet.root.scale.setScalar(pet.baseScale);
    this.sleeping = false;
    this.destination = undefined;
  }
}

/** How long one burst of Pip's Joyful Zoomies lasts (seconds). */
export const ZOOMIES_SECONDS = 2.6;
const ZOOMIES_RADIUS = 0.95;

/**
 * v3.0 Pillar 3 — Pip Joyful Zoomies. Petting Pip or smashing a Sky-Crate sends him tearing round
 * in a happy little hopping circle, puffing hearts and sparkles. When the burst ends his normal
 * follow / Pet-Bed logic simply resumes, so he settles beside Violet or curls up in his bed.
 */
export class PetZoomies {
  private left = 0;
  private center = new THREE.Vector3();
  private angle = 0;
  private nextPuff = 0;
  /** Radians swept in the current / last burst (QA + tests: a real circle, not a wiggle). */
  swept = 0;

  get active(): boolean {
    return this.left > 0;
  }

  /** A warp invalidates the old orbit centre immediately. */
  stop(): void {
    this.left = 0;
  }

  /** Circle `around` a point (Violet, when she is close) or around Pip's own spot. */
  start(pet: VoxelPetInstance, around?: THREE.Vector3): void {
    if (pet.id !== 'pip') return;
    const p = pet.root.position;
    this.center.copy(around ?? p);
    this.angle = around ? Math.atan2(p.x-around.x,p.z-around.z) : pet.root.rotation.y;
    this.left = ZOOMIES_SECONDS;
    this.nextPuff = 0;
    this.swept = 0;
  }

  /** True while Pip is zooming: the caller skips his normal movement for that frame. */
  step(pet: VoxelPetInstance, map: WalkMap, dt: number, time: number, puff: (at: THREE.Vector3) => void): boolean {
    if (pet.id !== 'pip' || this.left <= 0) return false;
    this.left = Math.max(0,this.left-dt);
    // Spins up fast, winds down as the burst runs out
    const ease = Math.min(1,(ZOOMIES_SECONDS-this.left)*4,this.left*3);
    const turn = dt*7.2*(0.35+0.65*ease);
    this.angle += turn;
    this.swept += turn;
    const p = pet.root.position;
    const tx = this.center.x + Math.sin(this.angle)*ZOOMIES_RADIUS;
    const tz = this.center.z + Math.cos(this.angle)*ZOOMIES_RADIUS;
    const ground = map.height(tx,tz,p.y+0.7);
    if (ground > -100) {
      // Glide onto the orbit so the first frame never teleports, and never leave dry footing
      const k = 1-Math.exp(-dt*12);
      p.x += (tx-p.x)*k;
      p.z += (tz-p.z)*k;
      p.y += (ground-p.y)*(1-Math.exp(-16*dt));
    }
    pet.heading = pet.root.rotation.y = this.angle + Math.PI/2;
    pet.root.scale.setScalar(pet.baseScale);
    pet.bodyPivot.position.y = Math.abs(Math.sin(time*15))*0.34;
    pet.bodyPivot.rotation.z = this.left ? Math.sin(time*15)*0.12 : 0;
    if ((this.nextPuff -= dt) <= 0) {
      this.nextPuff = 0.42;
      puff(p);
    }
    return this.left > 0;
  }
}

export function updateVoxelPetAnimation(
  pet: VoxelPetInstance,
  dt: number,
  elapsed: number,
  celebratingAllStars: boolean,
  ctx?: PetWorldContext,
): void {
  if (!pet.root.visible) return;

  // Periodic natural blink
  pet.blinkTimer -= dt;
  if (pet.blinkTimer <= 0) {
    pet.isBlinking = !pet.isBlinking;
    pet.blinkTimer = pet.isBlinking ? 0.12 : 2.6 + (pet.phaseOffset % 2.4);
  }
  const eyeScaleY = pet.isBlinking ? 0.14 : 1.0;
  for (const eye of pet.eyes) {
    eye.scale.y = eyeScaleY;
  }

  const walking = pet.moveState === 'walk' && pet.chirpTimer <= 0;
  animateSignature(pet, elapsed, walking);

  // ---- Tap response: turn to the camera, then a joyful spin-hop ----
  if (pet.chirpTimer > 0) {
    pet.chirpTimer = Math.max(0, pet.chirpTimer - dt);
    const p = 1 - pet.chirpTimer / CHIRP_TIME;
    if (ctx) {
      const toCam = Math.atan2(ctx.cameraPos.x - pet.root.position.x, ctx.cameraPos.z - pet.root.position.z);
      pet.heading = turnToward(pet.heading, toCam, dt * 14);
      pet.root.rotation.y = pet.heading;
    }
    const hopP = Math.max(0, (p - 0.18) / 0.82);
    const ease = hopP * hopP * (3 - 2 * hopP);
    pet.bodyPivot.position.y = Math.sin(hopP * Math.PI) * 0.95;
    pet.bodyPivot.rotation.y = ease * Math.PI * 2;
    pet.bodyPivot.rotation.x = 0;
    if (pet.chirpTimer === 0) pet.bodyPivot.rotation.y = 0;
    return;
  }
  pet.bodyPivot.rotation.y = 0;

  if (celebratingAllStars && pet.moveState === 'idle') {
    // Synchronized joyful hops when 5/5 Arena Stars ignite the Frostcrystal Crown!
    pet.bodyPivot.position.y = Math.abs(Math.sin(elapsed * 4.2)) * 0.55;
    pet.bodyPivot.rotation.x = 0;
    if (pet.id !== 'waddles' && pet.id !== 'mochi') pet.bodyPivot.rotation.z = Math.sin(elapsed * 4.2) * 0.08;
  }

  const canPatrol = Boolean(ctx && ctx.canPatrol && pet.nodeIndex >= 0);

  if (pet.moveState === 'idle') {
    if (!celebratingAllStars) {
      // Cozy idle: gentle breathing bob and a slow look-around
      const idleCycle = Math.sin(elapsed * 2.1 + pet.phaseOffset);
      pet.bodyPivot.position.y = Math.max(0, idleCycle) * 0.05;
      pet.bodyPivot.rotation.x = 0;
      if (pet.id !== 'waddles' && pet.id !== 'mochi') pet.bodyPivot.rotation.z = 0;
      const look = Math.sin(elapsed * 0.8 + pet.phaseOffset * 2);
      pet.root.rotation.y = pet.heading + Math.max(-1, Math.min(1, look * 1.8)) * 0.38;
    }
    if (canPatrol && ctx) {
      pet.idleTimer -= dt;
      if (pet.idleTimer <= 0) {
        const next = pickNextNode(ctx, pet);
        if (next >= 0) {
          pet.targetIndex = next;
          pet.walkT = 0;
          pet.moveState = 'walk';
        } else {
          pet.idleTimer = 1.2 + Math.random() * 1.5;
        }
      }
    }
    return;
  }

  // ---- Strolling / hopping between waypoints ----
  if (!ctx || !canPatrol) {
    pet.moveState = 'idle';
    return;
  }
  const from = ctx.nodes[pet.nodeIndex];
  const to = ctx.nodes[pet.targetIndex];
  const dist = Math.max(0.001, Math.hypot(to.x - from.x, to.z - from.z));
  pet.walkT = Math.min(1, pet.walkT + (dt * pet.walkSpeed) / dist);
  const x = from.x + (to.x - from.x) * pet.walkT;
  const z = from.z + (to.z - from.z) * pet.walkT;
  const ground = ctx.walkHeightAt(x, z);
  const groundY = ground > -100 ? ground : from.y + (to.y - from.y) * pet.walkT;
  // Ease small steps (porch lip, bridge treads) so feet never pop through or float
  const prevY = pet.root.position.y;
  const y = prevY + (groundY - prevY) * Math.min(1, dt * 16);
  pet.root.position.set(x, groundY >= prevY ? Math.max(y, groundY - 0.02) : y, z);
  pet.baseY = groundY;

  pet.heading = turnToward(pet.heading, Math.atan2(to.x - from.x, to.z - from.z), dt * 7);
  pet.root.rotation.y = pet.heading;

  const gait = elapsed * (pet.id === 'waddles' || pet.id === 'mochi' ? 8.5 : 6.5) + pet.phaseOffset;
  pet.bodyPivot.position.y = Math.abs(Math.sin(gait)) * pet.hopHeight;
  pet.bodyPivot.rotation.x = pet.id === 'pip' || pet.id === 'clover' ? Math.cos(gait * 2) * 0.1 : 0;

  if (pet.walkT >= 1) {
    pet.nodeIndex = pet.targetIndex;
    pet.moveState = 'idle';
    pet.idleTimer = 2.2 + Math.random() * 3.8;
    pet.bodyPivot.position.y = 0;
    pet.bodyPivot.rotation.x = 0;
    pet.root.position.set(to.x, ctx.walkHeightAt(to.x, to.z) > -100 ? ctx.walkHeightAt(to.x, to.z) : to.y, to.z);
  }
}
