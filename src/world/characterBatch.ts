import * as THREE from 'three';
import { collectEyes, type CharacterBox, type VoxelPetInstance } from './voxelPets';
import { TERRACE_CENTER } from './buildTerrace';
import type { Walker } from './violetWalk';

/** Adds one voxel box (in 0.085-unit avatar space) to the shared instanced batch. */
type Cube = (pivot: THREE.Object3D, color: number, x: number, y: number, z: number, w: number, h: number, d: number) => void;

/** v2.5 Wave B chibi palette: blonde layers, big sparkly eyes, pastel-pink top, lavender gingham, purple+pink sneakers. */
export const VIOLET_PALETTE = {
  skin: 0xffd3b0,
  blush: 0xff9fb6,
  mouth: 0xd9547a,
  hair: 0xffd166,
  hairShade: 0xf0b53f,
  hairHi: 0xfff0a8,
  hairTip: 0xd98f2b,
  eye: 0x3b2152,
  iris: 0x8e5fe0,
  sparkle: 0xffffff,
  lash: 0x2a1440,
  bowLavender: 0xc9a2ff,
  bowPink: 0xff8fc6,
  top: 0xffb3d4,
  collar: 0xfff2f8,
  hem: 0xff8fc1,
  heart: 0xff5fa8,
  pants: 0xcfb8ff,
  gingham: 0xb393f2,
  ginghamCross: 0x9670e0,
  sneaker: 0x7b3fd1,
  sneakerToe: 0xff9fd0,
  sole: 0xff63ac,
  lace: 0xffffff,
  crownBand: 0xffad13,
  crownPoint: 0xffda38,
  crownGem: 0x63faff,
  crownHeartGem: 0xff7fc8,
} as const;

const P = VIOLET_PALETTE;

/** Chibi head: an oversized skin block the hair, face and crown hug. Spans y 12..21, z ±4.5. */
function buildHead(cube: Cube, body: THREE.Object3D): void {
  cube(body, P.skin, 0, 16.5, 0, 10, 9, 9);
}

/** Layered blonde hair: cap, long back panel with a shade layer + honey tips, side curtains, 3-lock bangs. */
function buildHair(cube: Cube, body: THREE.Object3D): void {
  cube(body, P.hair, 0, 21.2, -0.4, 11, 2.4, 10);
  cube(body, P.hair, 0, 16.3, -4.9, 11, 9.5, 2.4);
  cube(body, P.hairShade, 0, 14, -4.9, 11.1, 1, 2.45);
  cube(body, P.hairTip, 0, 11.2, -4.9, 9, 1.6, 2.5);
  // Bangs: a fringe band plus three uneven locks that stop just above the eyes
  cube(body, P.hair, 0, 20.2, 4.8, 10.6, 1.6, 1.4);
  cube(body, P.hair, -3.4, 18.4, 4.85, 3.2, 2.8, 1.4);
  cube(body, P.hair, -0.2, 18.8, 4.85, 2.8, 2.2, 1.4);
  cube(body, P.hair, 3.0, 18.5, 4.85, 2.6, 2.8, 1.4);
  cube(body, P.hairHi, -2.6, 19.6, 5.6, 1, 1.4, 0.3);
  cube(body, P.hairHi, 2.2, 19.8, 5.6, 0.8, 1, 0.3);
  for (const side of [-1, 1]) {
    cube(body, P.hair, side * 5.4, 16.6, -0.6, 1.6, 7.5, 8);
    cube(body, P.hairShade, side * 5.4, 12.2, 1.2, 1.5, 2, 3);
  }
}

/** Big sparkly eyes (dark + violet iris + two glints + lashes), rosy cheeks and a little smile. */
function buildFace(cube: Cube, body: THREE.Object3D): void {
  for (const side of [-1, 1]) {
    const ex = side * 2.4;
    cube(body, P.eye, ex, 15.7, 4.55, 2, 2.6, 0.5);
    cube(body, P.iris, ex, 14.95, 4.6, 2, 1.1, 0.55);
    cube(body, P.sparkle, ex - 0.45, 16.35, 4.9, 0.9, 0.9, 0.3);
    cube(body, P.sparkle, ex + 0.5, 15.0, 4.92, 0.45, 0.45, 0.3);
    cube(body, P.lash, ex, 17.1, 4.6, 2.4, 0.4, 0.5);
    cube(body, P.lash, side * 3.6, 17.0, 4.6, 0.5, 0.6, 0.5);
    cube(body, P.blush, side * 3.5, 13.9, 4.6, 1.6, 0.8, 0.3);
  }
  cube(body, P.mouth, 0, 13.3, 4.6, 1.6, 0.45, 0.3);
  for (const side of [-1, 1]) cube(body, P.mouth, side * 1.0, 13.6, 4.6, 0.5, 0.45, 0.3);
}

/** Lavender/pink bow tied at the back of the hair (two loops, knot, ribbon tails). */
function buildBow(cube: Cube, body: THREE.Object3D): void {
  cube(body, P.bowPink, 0, 18.2, -6.5, 1.6, 1.6, 1.2);
  for (const side of [-1, 1]) {
    cube(body, P.bowLavender, side * 2.3, 18.2, -6.4, 2.8, 2.4, 1);
    cube(body, P.bowPink, side * 2.6, 18.2, -6.4, 1, 1, 1.05);
    cube(body, P.bowLavender, side * 0.9, 16.2, -6.4, 0.9, 2.4, 0.8);
    cube(body, P.bowPink, side * 0.9, 14.9, -6.4, 0.9, 0.6, 0.85);
  }
}

/** Pastel-pink top with a soft collar, hem band and a tiny heart on the chest. */
function buildTorso(cube: Cube, body: THREE.Object3D): void {
  cube(body, P.top, 0, 9.75, 0, 7, 5, 5);
  cube(body, P.collar, 0, 12.0, 0, 4.2, 0.8, 5.15);
  cube(body, P.hem, 0, 7.55, 0, 7.2, 0.9, 5.3);
  for (const side of [-1, 1]) cube(body, P.heart, side * 0.45, 10.4, 2.6, 0.8, 0.8, 0.3);
  cube(body, P.heart, 0, 9.85, 2.6, 0.9, 0.7, 0.3);
}

/** Puffy sleeve + cuff + forearm + hand, hung from a shoulder pivot that sits clear of the torso. */
function buildArm(cube: Cube, arm: THREE.Object3D, side: number): void {
  const x = side * 0.2;
  cube(arm, P.top, x, -1.2, 0, 2.2, 2.6, 2.8);
  cube(arm, P.collar, x, -2.7, 0, 2.0, 0.6, 2.4);
  cube(arm, P.skin, x, -4.0, 0, 1.7, 2.0, 2.0);
  cube(arm, P.skin, x, -5.5, 0, 1.9, 1.2, 2.2);
}

/** Lavender gingham pant leg (crossing bands, darker crossings) on a purple-and-pink sneaker. */
function buildLeg(cube: Cube, leg: THREE.Object3D): void {
  cube(leg, P.pants, 0, -2.3, 0, 2.8, 4.6, 3.2);
  cube(leg, P.gingham, 0, -2.3, 0, 0.7, 4.6, 3.3);
  for (const y of [-1.3, -3.3]) {
    cube(leg, P.gingham, 0, y, 0, 2.9, 0.7, 3.3);
    cube(leg, P.ginghamCross, 0, y, 0, 0.75, 0.75, 3.35);
  }
  cube(leg, P.sneaker, 0, -5.45, 0.5, 3.0, 1.7, 4.4);
  cube(leg, P.sneakerToe, 0, -5.8, 2.2, 3.05, 1.0, 1.2);
  cube(leg, P.lace, 0, -4.85, 2.6, 1.6, 0.3, 0.3);
  cube(leg, P.sole, 0, -6.65, 0.5, 3.2, 0.7, 4.6);
}

/** Snug Frostcrystal Crown: a band hugging the hair cap, three points, front + back gems. */
function buildCrown(cube: Cube, crown: THREE.Object3D): void {
  cube(crown, P.crownBand, 0, 22.8, -0.4, 9.6, 1.2, 8.6);
  for (const x of [-3.6, 0, 3.6]) {
    const h = x ? 1.6 : 2.4;
    cube(crown, P.crownPoint, x, 23.4 + h / 2, -0.4, 1.8, h, 8.6);
    const gemY = x ? 24.0 : 24.4;
    for (const z of [3.95, -4.75]) cube(crown, x ? P.crownGem : P.crownHeartGem, x, gemY, z, 1.0, 1.0, 0.3);
  }
}

/** One dynamic cube batch for the articulated avatar, six pairs of eyes and hearth. */
export class CharacterBatch {
  readonly root = new THREE.Group();
  readonly mesh: THREE.InstancedMesh<THREE.BoxGeometry, THREE.MeshStandardMaterial>;
  private limbs: THREE.Group[] = [];
  private boxes: CharacterBox[] = [];
  private crown = new THREE.Group();
  private hearth = new THREE.Group();
  private matrix = new THREE.Matrix4();
  /** Violet's own boxes (head..crown), before the hearth and pet eyes. */
  readonly violetBoxCount: number;

  constructor(private pets: VoxelPetInstance[]) {
    const unit = 0.085;
    const cube: Cube = (pivot, color, x, y, z, w, h, d) => {
      const local = new THREE.Matrix4().makeScale(w*unit, h*unit, d*unit)
        .setPosition(x*unit, y*unit, z*unit);
      this.boxes.push({ pivot, local, color });
    };
    const body = this.root;
    buildHead(cube, body);
    buildHair(cube, body);
    buildFace(cube, body);
    buildBow(cube, body);
    buildTorso(cube, body);
    for (const side of [-1,1]) {
      // Separated limbs: legs leave a gap between them, shoulders sit clear of the torso
      const leg = new THREE.Group(), arm = new THREE.Group();
      body.add(leg, arm);
      this.limbs.push(leg, arm);
      leg.position.set(side*1.9*unit,7*unit,0);
      arm.position.set(side*4.7*unit,12*unit,0);
      buildArm(cube, arm, side);
      buildLeg(cube, leg);
    }
    body.add(this.crown);
    buildCrown(cube, this.crown);
    this.violetBoxCount = this.boxes.length;
    this.hearth.position.copy(TERRACE_CENTER).add(new THREE.Vector3(0.65,0,1.4));
    cube(this.hearth,0x753b46,0,1,0, 4,2,4);
    cube(this.hearth,0xffbd38,0,4,0, 3,4,3);
    cube(this.hearth,0xffec9a,0,4,0, 2,3,3.2);
    cube(this.hearth,0x974358,0,6,0, 4,1,4);
    for (const pet of pets) this.boxes.push(...collectEyes(pet));
    this.mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(),
      new THREE.MeshStandardMaterial({ roughness: 0.68 }), this.boxes.length);
    // A soft fill keeps the pastels legible on the shaded side of the aurora scene.
    this.mesh.material.onBeforeCompile = shader => {
      shader.fragmentShader = shader.fragmentShader.replace('#include <emissivemap_fragment>',
        '#include <emissivemap_fragment>\n totalEmissiveRadiance += diffuseColor.rgb * 0.55;');
    };
    this.mesh.name = 'violet-and-companions';
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = true;
    const color = new THREE.Color();
    this.boxes.forEach((b,i) => this.mesh.setColorAt(i, color.setHex(b.color)));
  }

  update(walker: Walker, t: number, first: boolean, crowned: boolean, home: boolean, building: boolean): void {
    this.root.position.copy(walker.position);
    this.root.position.y += walker.lift + (walker.moving ? Math.abs(Math.sin(t*11))*0.07 : 0);
    this.root.rotation.y = building ? 0.38 : walker.heading;
    if (building) this.root.position.copy(TERRACE_CENTER).add(new THREE.Vector3(-3.7,0,0));
    this.limbs.forEach((limb,i) => {
      limb.rotation.x = (walker.moving ? Math.sin(t*11)*0.48 : 0) * ([1,-1,-1,1][i]);
      if (i%2) limb.rotation.z = (i===1 ? -1 : 1) * (walker.lift ? 1.3 : 0.1);
    });
    this.root.updateMatrixWorld();
    this.hearth.updateMatrixWorld();
    for (const pet of this.pets) if (pet.root.visible) pet.root.updateMatrixWorld();
    this.boxes.forEach(({pivot,local}, i) => {
      let parent = pivot;
      while (parent.parent && !(parent.parent as THREE.Scene).isScene) parent = parent.parent;
      if (!parent.visible || (parent === this.root && (first || (pivot === this.crown && !crowned))) ||
          (parent === this.hearth && !home)) this.matrix.makeScale(0,0,0);
      else this.matrix.multiplyMatrices(pivot.matrixWorld,local);
      this.mesh.setMatrixAt(i,this.matrix);
    });
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
