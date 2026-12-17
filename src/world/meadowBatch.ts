import * as THREE from 'three';
import { MAX_PLACED_BLOCKS, MAX_WEEKLY_TROPHIES, type PlacedBlock } from '../state/storage';
import { cellCenter, type BuildPickHit } from './buildTerrace';
import type { HarvestField, ResourceNode } from './harvest';

const front = new THREE.Vector3(0,0,1);
const up = new THREE.Vector3(0,1,0);
const white = 0xfff9ef;

/** Two shared submissions for the whole island. Even a deck full of hearths fits. */
export class MeadowBatch {
  private readonly cube = new THREE.Object3D();
  private readonly color = new THREE.Color();
  private readonly point = new THREE.Vector3();
  private readonly voxels = new THREE.InstancedMesh(
    new THREE.BoxGeometry(),
    new THREE.MeshStandardMaterial({ roughness: 0.42 }),
    // + v5.0 playground pens (gate gems, sky hoops, goggle buddies, swarms) and three more harvest sites
    // + v6 Weekly Ring: Stage 4 monument (<= 260), 12 Trophy Walk pedestals, 5 Biome Treasures,
    //   Shore Gates and the Shop decor / companions (all immediate-mode: capacity only, 0 new batches)
    // + one 1-box memory layer per stacked trophy beyond the 12 seats (MAX_WEEKLY_TROPHIES is the bound)
    MAX_PLACED_BLOCKS * 27 + 2800 + 1400 + MAX_WEEKLY_TROPHIES,
  );
  private readonly lights = new THREE.InstancedMesh(
    new THREE.PlaneGeometry(),
    new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false }),
    MAX_PLACED_BLOCKS + 256 + 160,
  );
  private readonly face = new THREE.InstancedBufferAttribute(new Float32Array(this.lights.count),1);

  constructor(scene: THREE.Scene) {
    this.voxels.name = 'meadow-crystals-furniture-and-loot';
    this.lights.name = 'meadow-glow-and-target-face';
    this.voxels.material.onBeforeCompile = shader => {
      shader.fragmentShader = shader.fragmentShader.replace('#include <emissivemap_fragment>',
        '#include <emissivemap_fragment>\n totalEmissiveRadiance += diffuseColor.rgb * 0.64;');
    };
    this.lights.geometry.setAttribute('aFace',this.face);
    this.lights.material.onBeforeCompile = shader => {
      shader.vertexShader = 'attribute float aFace; varying float face; varying vec2 coords;\n' +
        shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n face = aFace; coords = uv - 0.5;');
      shader.fragmentShader = 'varying float face; varying vec2 coords;\n' +
        shader.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
          float edge = max(abs(coords.x),abs(coords.y));
          if (face > 0.5) {
            float crosshair = (1.0-step(0.028,min(abs(coords.x),abs(coords.y)))) * (1.0-step(0.135,edge));
            float line = max(step(0.446,edge),crosshair);
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.0),line);
            if (edge > 0.413 && edge < 0.446) diffuseColor.rgb *= 0.14;
            diffuseColor.a = max(0.41, max(crosshair, step(0.413,edge)));
          } else {
            diffuseColor.a *= 0.64 * pow(max(0.0,1.0-length(coords)*2.0),2.0);
          }`);
    };
    for (const mesh of [this.voxels,this.lights]) {
      mesh.frustumCulled = false;
      mesh.count = 0;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.setColorAt(0,this.color);
      scene.add(mesh);
    }
  }

  /**
   * v3.0 Pillar 3: the pens are public so Sky-Crates, the Clocktower's golden hands / gear /
   * pendulum and the Forge hearth glow ride these two pools instead of owning draw batches.
   * Only valid inside the `extras` callback of `draw`.
   */
  box(hex: number, x: number, y: number, z: number, w: number, h = w, d = w, roll = 0, yaw = 0, light = 1) {
    const o = this.cube, m = this.voxels;
    if (m.count >= m.instanceMatrix.count) return;
    o.position.set(x,y,z);
    o.rotation.set(0,yaw,roll,'YXZ');
    o.scale.set(w,h,d);
    o.updateMatrix();
    m.setMatrixAt(m.count,o.matrix);
    m.setColorAt(m.count++,this.color.setHex(hex).multiplyScalar(light));
  }

  /** A tall, soft light shaft: an upright quad that only turns about Y to face the camera. */
  beam(color: number, x: number, y: number, z: number, width: number, height: number, camera: THREE.Camera) {
    const o = this.cube, m = this.lights;
    if (m.count >= m.instanceMatrix.count) return;
    o.position.set(x,y,z);
    o.rotation.set(0,Math.atan2(camera.position.x-x,camera.position.z-z),0);
    o.scale.set(width,height,1);
    o.updateMatrix();
    m.setMatrixAt(m.count,o.matrix);
    this.face.setX(m.count,0);
    m.setColorAt(m.count++,this.color.setHex(color));
  }

  glow(color: number, x: number, y: number, z: number, size: number, camera: THREE.Camera, normal?: THREE.Vector3) {
    const o = this.cube, m = this.lights;
    if (m.count >= m.instanceMatrix.count) return;
    o.position.set(x,y,z);
    if (normal) o.quaternion.setFromUnitVectors(front,normal);
    else o.quaternion.copy(camera.quaternion);
    o.scale.setScalar(size);
    o.updateMatrix();
    m.setMatrixAt(m.count,o.matrix);
    this.face.setX(m.count,normal ? 1 : 0);
    m.setColorAt(m.count++,this.color.setHex(color));
  }

  private node(n: ResourceNode, t: number, camera: THREE.Camera) {
    const { x,y,z } = n.base;
    const wood = n.kind === 'log', gold = n.kind === 'vein';
    const gem = wood ? 0x55ffbe : gold ? 0xffb136 : 0xbb66ff;
    const tip = wood ? 0xffea86 : gold ? 0xfff49b : 0x82faff;
    const g = n.growth;
    const shine = 1.1 + 0.22 * Math.sin(t*3 + x) + n.flash*1.6;
    // A dark plinth remains after harvest. A sprout grows out of its centre.
    this.box(wood ? 0x513738 : 0x383257,x,y+0.08,z,1.06,0.16,0.95);
    for (let i = 0; i < 8; i++) {
      const a = i*Math.PI/4;
      this.box(i%2 ? 0x806b9f : 0x5a597e,x+0.5*Math.sin(a),y+0.11,z+0.5*Math.cos(a),0.37,0.22,0.27,0,a);
    }
    if (!g) {
      this.box(gem,x,y+0.21,z,0.13,0.2,0.13,0.32,t);
      return;
    }
    if (wood) {
      this.box(0x804538,x,y+0.69*g,z,0.77,1.24*g,0.77);
      this.box(0xe3a46d,x,y+1.34*g,z,0.74,0.08*g,0.74);
      this.box(0x9e5c3d,x,y+1.39*g,z,0.44,0.03*g,0.44);
      this.box(tip,x,y+1.42*g,z,0.21,0.05*g,0.21,0,t,shine);
      for (const k of [-1,1]) {
        this.box(0x9b5642,x+k*0.32,y+0.72*g,z,0.22,1.26*g,0.86);
        this.box(0x22796d,x+k*0.48,y+0.87*g,z,0.52,0.19*g,0.48,0.35*k);
        this.box(gem,x+k*0.6,y+1.06*g,z,0.29,0.26*g,0.3,0.35*k,0,shine);
      }
      this.box(0xfee997,x,y+0.43*g,z,0.88,0.09*g,0.89);
    } else {
      this.box(0x463c73,x,y+0.52*g,z,1.11,0.9*g,1.11);
      for (const k of [-1,1]) {
        this.box(0x5c4885,x+0.49*k,y+0.39*g,z,0.19,0.46*g,1.17);
        this.box(0x77558f,x,y+0.32*g,z+0.49*k,1.15,0.32*g,0.19);
        this.box(tip,x-0.32*k,y+0.59*g,z+0.575*k,0.13,0.13*g,0.03,0.78);
      }
      this.box(gold ? 0x914b6d : 0x7631bc,x,y+0.65*g,z,1.14,0.51*g,1.14,0,0,shine);
      for (let i = 0; i < 7; i++) {
        const a = i * Math.PI/3;
        const r = i === 6 ? 0 : 0.48;
        const px = x + r*Math.sin(a), pz = z + r*Math.cos(a);
        const h = (i === 6 ? 1.1 : i%2 ? 0.67 : 0.48)*g;
        const w = i === 6 ? 0.46 : 0.3;
        const tilt = i === 6 ? -0.12 : -0.36;
        const yaw = a - Math.PI/2;
        this.box(i%2 ? 0x7923b4 : gem,px,y+0.68*g+h*0.39,pz,w,h,w,tilt,yaw,shine);
        this.box(i%2 ? 0xff83d8 : tip,px+0.12*h*Math.sin(a),y+0.68*g+h*0.94,pz+0.12*h*Math.cos(a),
          w*0.68,h*0.27,w*0.68,tilt,yaw,shine);
        this.box(white,px+0.15*h*Math.sin(a),y+0.68*g+h*1.09,pz+0.15*h*Math.cos(a),w*0.32,h*0.1,w*0.32,tilt,yaw);
      }
    }
    // A branching, bright-edged split runs down each side as the core breaks.
    const splits = [0,0.11,0.025,0.044,-0.068,-0.03,-0.165];
    for (let side = 0; side < 4 && n.hits; side++) {
      const a = side*Math.PI/2;
      for (let j = 0; j < n.hits*3; j++) {
        const d = (splits[j]+splits[j+1])/2;
        const r = wood ? 0.45 : 0.58;
        const px = x + r*Math.sin(a) + d*Math.cos(a);
        const pz = z + r*Math.cos(a) - d*Math.sin(a);
        const py = y+0.91-j*0.117;
        const dx = splits[j+1]-splits[j];
        const roll = Math.atan2(dx,0.117), h = Math.hypot(dx,0.117)+0.022;
        this.box(0x241336,px,py,pz,0.064,h,0.049,roll,a);
        this.box(tip,px+0.028*Math.sin(a),py,pz+0.028*Math.cos(a),0.022,h,0.01,roll,a,2);
        if (j === 3) {
          this.box(0x271046,px+0.13*Math.cos(a),py-0.026,pz-0.13*Math.sin(a),0.046,0.27,0.034,1.22,a);
        }
      }
    }
    for (let i = 0; i < 7; i++) {
      const a = i*2.4 + t*0.8;
      const h = (t*0.54+i*0.29)%1;
      const s = 0.026*Math.sin(h*Math.PI)*(g < 1 ? 2.4 : 1);
      const px = x + Math.sin(a)*0.82, pz = z + Math.cos(a)*0.82;
      this.box(tip,px,y+0.3+1.62*h,pz,s,4*s,s,0,a,2);
      this.box(white,px,y+0.3+1.62*h,pz,3*s,s,s,0,a,2);
    }
    this.glow(gem,x,y+1.48*g,z,2.1+0.22*shine,camera);
  }

  private furniture(b: PlacedBlock,t: number,camera: THREE.Camera) {
    const { x,y,z } = cellCenter(b.x,b.y,b.z,this.point);
    if (b.type === 'cozy_pet_bed') {
      this.box(0xe38abd,x,y+0.12,z,0.52,0.12,0.52);
      this.box(0xffc4e4,x,y+0.218,z,0.51,0.09,0.51);
      for (const side of [-1,1]) {
        this.box(0xc097f3,x+side*0.235,y+0.265,z,0.08,0.12,0.52);
        this.box(0xffebf9,x+side*0.065,y+0.1,z+0.266,0.09,0.09,0.02);
      }
      this.box(0xfee6ff,x,y+0.277,z-0.19,0.38,0.1,0.14);
      this.box(0xffecff,x,y+0.06,z+0.266,0.09,0.1,0.02);
    } else {
      for (const side of [-1,1]) {
        this.box(0x673f57,x+side*0.18,y+0.19,z,0.13,0.12,0.5);
        this.box(0xab6954,x,y-0.14,z+side*0.236,0.46,0.09,0.034);
      }
      this.box(0x421c38,x,y+0.237,z,0.36,0.04,0.42);
      this.box(0x6a4554,x,y-0.197,z,0.52,0.092,0.52);
      this.box(0x462034,x,y+0.019,z,0.36,0.24,0.49);
      for (let j = -1; j <= 1; j++) {
        const h = 0.09+0.027*Math.cos(j*3+t*7);
        this.box(0xff8023,x+j*0.091,y-0.035,z,0.073,h,0.495,0,0,1.9);
      }
      for (const side of [-1,1]) this.box(0x964523,x,y+0.285,z+0.066*side,0.35,0.067,0.06,0,side*0.54);
      for (let j = -1; j <= 1; j++) {
        const h = 0.24 + 0.086*Math.sin(t*9 + j*2) + (j === 0 ? 0.14 : 0);
        this.box(0xff5613,x+j*0.093,y+0.25+h/2,z,0.126,h,0.17,-j*0.19);
        this.box(0xffca40,x+j*0.085,y+0.25+h/3,z+0.04,0.08,h*0.7,0.136,-j*0.19,0,2.1);
      }
      for (let j = 0; j < 6; j++) {
        const h = (t*0.83+j/6)%1;
        this.box(0xffc35b,x+0.18*Math.sin(4*j+h*4),y+0.48+h*0.67,z+0.13*Math.cos(j),0.034*(1-h),0.043*(1-h),0.024,0,t,2);
      }
      this.glow(0xff8833,x,y+0.56,z,2.25+0.15*Math.cos(t*8),camera);
    }
  }

  draw(field: HarvestField, blocks: readonly PlacedBlock[], hover: BuildPickHit | null,
    sleeping: THREE.Vector3 | undefined, t: number, camera: THREE.Camera, extras?: (pen: MeadowBatch) => void): void {
    this.voxels.count = this.lights.count = 0;
    extras?.(this);
    for (const n of field.nodes) this.node(n,t,camera);
    for (const b of blocks) if (b.type === 'cozy_pet_bed' || b.type === 'crackling_hearth') this.furniture(b,t,camera);
    for (const { age, origin, velocity, color, size, duration } of field.shards) {
      const p = this.point.copy(origin).addScaledVector(velocity,age);
      p.y -= 6*age*age;
      const s = size * (1 - Math.pow(age/duration,3));
      this.box(color,p.x,p.y,p.z,s,1.46*s,s,age*11,age*15,1.8);
    }
    for (const drop of field.drops) for (const {position: p, color, gem} of drop.pieces) {
      const a = t*4;
      this.box(color,p.x,p.y,p.z,0.24,0.24,0.24,gem ? Math.PI/4 : 0.16,a,1.4);
      this.box(white,p.x,p.y+0.065,p.z,0.247,0.034,0.247,gem ? Math.PI/4 : 0.16,a);
      this.glow(color,p.x,p.y,p.z,0.97,camera);
    }
    for (const {origin,age,star} of field.ripples) {
      for (let i=0;i<12;i++) {
        const r = 0.12 + 1.2*age, a = i*Math.PI/6;
        const x = origin.x + Math.sin(a)*r, z = origin.z + Math.cos(a)*r;
        const y = origin.y + age*(star ? 3 : 1.5) + 0.12*Math.sin(i*4);
        const s = 0.083*(1-age);
        this.box(star ? 0xffbe2b : 0x89eaff,x,y,z,2*s,s,s,0,a,1.8);
        this.box(white,x,y+s,z,s,3*s,s);
        if (!star) this.box(0x89eaff,x+s,y+s*2,z,s*2,s,s);
      }
    }
    if (sleeping) {
      for (let i = 0; i < 3; i++) {
        const f = (t*0.45 + i/3)%1;
        const x = sleeping.x+0.16+f*0.17, y = sleeping.y+0.38+f*0.61, z = sleeping.z;
        const s = 0.045 + f*0.039;
        for (const d of [-1,1]) this.box(0xffd3fc,x,y+d*s,z,2*s,0.43*s,0.5*s);
        this.box(0xffd3fc,x,y,z,0.45*s,s*2.7,0.54*s,-0.78);
      }
    }
    if (hover) {
      const p = cellCenter(hover.x,hover.y,hover.z,this.point);
      const normal = hover.face ?? up;
      const mining = hover.kind === 'mine';
      p.addScaledVector(normal,mining ? 0.246 : -0.242);
      this.glow(mining ? 0xff5377 : 0x53ffe9,p.x,p.y,p.z,0.493,camera,normal);
    }
    this.face.needsUpdate = true;
    for (const mesh of [this.voxels,this.lights]) {
      for (const buffer of [mesh.instanceMatrix,mesh.instanceColor!]) {
        buffer.clearUpdateRanges();
        buffer.addUpdateRange(0,mesh.count*buffer.itemSize);
        buffer.needsUpdate = true;
      }
    }
  }

  dispose() {
    for (const m of [this.voxels,this.lights]) {
      m.geometry.dispose();
      m.material.dispose();
      m.dispose();
    }
  }
}
