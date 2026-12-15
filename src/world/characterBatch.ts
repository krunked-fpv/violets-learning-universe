import * as THREE from 'three';
import { collectEyes, type CharacterBox, type VoxelPetInstance } from './voxelPets';
import { TERRACE_CENTER } from './buildTerrace';
import type { Walker } from './violetWalk';

/** One dynamic cube batch for the articulated avatar, six pairs of eyes and hearth. */
export class CharacterBatch {
  readonly root = new THREE.Group();
  readonly mesh: THREE.InstancedMesh<THREE.BoxGeometry, THREE.MeshStandardMaterial>;
  private limbs: THREE.Group[] = [];
  private boxes: CharacterBox[] = [];
  private crown = new THREE.Group();
  private hearth = new THREE.Group();
  private matrix = new THREE.Matrix4();

  constructor(private pets: VoxelPetInstance[]) {
    const unit = 0.085;
    const cube = (pivot: THREE.Object3D, color: number, x: number, y: number, z: number,
      w: number, h: number, d: number) => {
      const local = new THREE.Matrix4().makeScale(w*unit, h*unit, d*unit)
        .setPosition(x*unit, y*unit, z*unit);
      this.boxes.push({ pivot, local, color });
    };
    const body = this.root;
    const skin = 0xffcda7, pink = 0xff88bc, hair = 0xffcb55, honey = 0xd98523;
    cube(body, skin, 0,16,0, 9,8,8);
    cube(body, hair, 0,20,0, 10,2,9);
    cube(body, hair, 0,16,-4, 10,7,2);
    cube(body, honey, 0,13,-4, 8,2,2.2);
    cube(body, hair, -2,19,4, 6,2,1.4);
    cube(body, hair, 3,18.5,4, 3,3,1.4);
    cube(body, 0xd05475, 0,14,4, 1.5,0.5,0.4);
    cube(body, pink, 0,9.75,0, 7,5.5,5);
    cube(body, 0xffbad8, 0,7.5,0, 7.2,1,5.3);
    for (const side of [-1,1]) {
      cube(body, 0x45275d, side*2.3,16,4, 1.2,2,0.5);
      cube(body, 0xffffff, side*2.3,16.5,4.3, 0.5,0.5,0.3);
      cube(body, 0xff93a8, side*3.4,14.5,4, 1.3,0.7,0.3);
      cube(body, hair, side*4.5,16.5,-1, 1.5,6,7);
      cube(body, 0xae62d3, side*5,15,-3, 2,2,3);
      cube(body, hair, side*5.5,12,-3, 2,5,3);
      cube(body, honey, side*5.5,9.5,-3, 2,1,2);
      cube(body, 0xffec88, side*2,16,-5, 1,6,0.3);
      for (const z of [-2.6,2.6]) {
        cube(body, 0xc093ff, 0,10,z, 3,1,0.4);
        cube(body, 0xc093ff, 0,10,z, 1,3,0.4);
        cube(body, 0xfff3ab, 0,10,z*1.08, 1,1,0.4);
      }
      const leg = new THREE.Group(), arm = new THREE.Group();
      body.add(leg, arm);
      this.limbs.push(leg, arm);
      leg.position.set(side*1.8*unit,7*unit,0);
      arm.position.set(side*4.5*unit,12*unit,0);
      cube(arm, pink, 0,-2,0, 2,4,3.7);
      cube(arm, skin, 0,-5,0, 1.9,2,3);
      cube(leg, 0xc0a2ff, 0,-2.5,0, 3.4,5,4);
      for (const y of [-1,-3]) cube(leg,0x9973e5,0,y,0, 3.5,1,4.1);
      cube(leg,0xead6ff,0,-2.5,0, 1,5,4.2);
      cube(leg,0x7033b5,0,-5.8,0.6, 3.5,1.6,5.4);
      cube(leg,0xff63ac,0,-6.6,0.6, 3.6,0.8,5.5);
    }
    body.add(this.crown);
    cube(this.crown,0xffad13,0,21.5,0, 10,1.5,8);
    for (const x of [-4,0,4]) {
      cube(this.crown,0xffda38,x,23,0, 2,x ? 2 : 3,8);
      cube(this.crown,0x63faff,x,x ? 23 : 24,0, 1.4,1.5,8.4);
    }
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
