import * as THREE from 'three';

/**
 * PURE-SCULPT MODULE #2 — VOXEL COMPANION PETS
 *
 * Wave 2 (Claude Fable) can replace or elevate the voxel geometry of each pet here
 * while keeping the exact `VoxelPetInstance` animation & interaction contract.
 */

export type PetId = 'pip' | 'mochi' | 'luna' | 'waddles' | 'clover' | 'sparkle';

export interface VoxelPetInstance {
  id: PetId;
  name: string;
  root: THREE.Group;
  bodyPivot: THREE.Group;
  eyes: THREE.Mesh[];
  tailOrWing: THREE.Group;
  hitCollider: THREE.Mesh;
  baseY: number;
  phaseOffset: number;
  chirpTimer: number;
  blinkTimer: number;
  isBlinking: boolean;
  triggerChirp: () => void;
}

function addPart(
  parent: THREE.Object3D,
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
  color: number,
  emissive = 0x000000,
  emissiveIntensity = 0,
): THREE.Mesh {
  const mat = new THREE.MeshStandardMaterial({
    color,
    roughness: 0.48,
    metalness: 0.05,
    emissive,
    emissiveIntensity,
  });
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

function addEyes(
  parent: THREE.Object3D,
  y: number,
  z: number,
  spread = 0.14,
  color = 0x1e1033,
): THREE.Mesh[] {
  const left = addPart(parent, 0.09, 0.1, 0.06, -spread, y, z, color);
  const right = addPart(parent, 0.09, 0.1, 0.06, spread, y, z, color);
  // Sparkle eye-catch highlight
  addPart(left, 0.03, 0.03, 0.02, 0.02, 0.02, 0.03, 0xffffff, 0xffffff, 0.6);
  addPart(right, 0.03, 0.03, 0.02, 0.02, 0.02, 0.03, 0xffffff, 0xffffff, 0.6);
  return [left, right];
}

export function createVoxelPet(id: PetId, basePos: THREE.Vector3, facingY: number): VoxelPetInstance {
  const root = new THREE.Group();
  root.name = `pet-${id}`;
  root.position.copy(basePos);
  root.rotation.y = facingY;
  root.scale.setScalar(1.22);

  const bodyPivot = new THREE.Group();
  root.add(bodyPivot);

  const tailOrWing = new THREE.Group();
  bodyPivot.add(tailOrWing);

  let eyes: THREE.Mesh[] = [];
  let petName = 'Pip';

  switch (id) {
    case 'pip': {
      petName = 'Pip';
      // Snow-Fox "Pip": creamy white coat, lavender ear tips, rose scarf, fluffy tail
      addPart(bodyPivot, 0.56, 0.42, 0.72, 0, 0.32, 0, 0xfaf7ff);
      addPart(bodyPivot, 0.14, 0.22, 0.14, -0.18, 0.11, 0.22, 0xe9d5ff);
      addPart(bodyPivot, 0.14, 0.22, 0.14, 0.18, 0.11, 0.22, 0xe9d5ff);
      addPart(bodyPivot, 0.14, 0.22, 0.14, -0.18, 0.11, -0.22, 0xe9d5ff);
      addPart(bodyPivot, 0.14, 0.22, 0.14, 0.18, 0.11, -0.22, 0xe9d5ff);
      // Pink cozy scarf
      addPart(bodyPivot, 0.52, 0.12, 0.48, 0, 0.54, 0.18, 0xf472b6);
      // Head & snout
      addPart(bodyPivot, 0.54, 0.46, 0.5, 0, 0.76, 0.24, 0xffffff);
      addPart(bodyPivot, 0.24, 0.18, 0.22, 0, 0.68, 0.54, 0xfef2f8);
      addPart(bodyPivot, 0.1, 0.08, 0.08, 0, 0.74, 0.66, 0x3b175c);
      // Pointy ears with lavender tips
      addPart(bodyPivot, 0.15, 0.22, 0.12, -0.18, 1.08, 0.22, 0xfaf7ff);
      addPart(bodyPivot, 0.15, 0.22, 0.12, 0.18, 1.08, 0.22, 0xfaf7ff);
      addPart(bodyPivot, 0.12, 0.12, 0.12, -0.18, 1.2, 0.22, 0xc084fc);
      addPart(bodyPivot, 0.12, 0.12, 0.12, 0.18, 1.2, 0.22, 0xc084fc);
      eyes = addEyes(bodyPivot, 0.8, 0.49, 0.15);
      // Fluffy wagging tail
      tailOrWing.position.set(0, 0.42, -0.34);
      addPart(tailOrWing, 0.26, 0.26, 0.55, 0, 0.1, -0.25, 0xfaf7ff);
      addPart(tailOrWing, 0.22, 0.22, 0.2, 0, 0.18, -0.54, 0xf472b6);
      break;
    }

    case 'mochi': {
      petName = 'Mochi';
      // Lavender Axolotl "Mochi"
      addPart(bodyPivot, 0.56, 0.34, 0.72, 0, 0.24, 0, 0xd8b4fe);
      addPart(bodyPivot, 0.6, 0.44, 0.48, 0, 0.44, 0.36, 0xe9d5ff);
      // Rosy frilly gills!
      addPart(bodyPivot, 0.22, 0.1, 0.1, -0.38, 0.56, 0.32, 0xf472b6, 0xf472b6, 0.25);
      addPart(bodyPivot, 0.24, 0.1, 0.1, -0.4, 0.44, 0.32, 0xec4899, 0xec4899, 0.25);
      addPart(bodyPivot, 0.22, 0.1, 0.1, 0.38, 0.56, 0.32, 0xf472b6, 0xf472b6, 0.25);
      addPart(bodyPivot, 0.24, 0.1, 0.1, 0.4, 0.44, 0.32, 0xec4899, 0xec4899, 0.25);
      // Tiny stubby legs
      addPart(bodyPivot, 0.16, 0.12, 0.16, -0.24, 0.08, 0.16, 0xc084fc);
      addPart(bodyPivot, 0.16, 0.12, 0.16, 0.24, 0.08, 0.16, 0xc084fc);
      addPart(bodyPivot, 0.16, 0.12, 0.16, -0.24, 0.08, -0.2, 0xc084fc);
      addPart(bodyPivot, 0.16, 0.12, 0.16, 0.24, 0.08, -0.2, 0xc084fc);
      eyes = addEyes(bodyPivot, 0.48, 0.6, 0.17);
      // Swishy fin tail
      tailOrWing.position.set(0, 0.26, -0.36);
      addPart(tailOrWing, 0.18, 0.32, 0.56, 0, 0.04, -0.26, 0xf472b6);
      break;
    }

    case 'luna': {
      petName = 'Luna';
      // Amethyst Owl "Luna"
      addPart(bodyPivot, 0.58, 0.66, 0.52, 0, 0.45, 0, 0x9333ea);
      addPart(bodyPivot, 0.42, 0.42, 0.12, 0, 0.4, 0.24, 0xf3e8ff);
      addPart(bodyPivot, 0.54, 0.42, 0.48, 0, 0.92, 0.02, 0xa855f7);
      // Ear tufts
      addPart(bodyPivot, 0.14, 0.18, 0.12, -0.22, 1.18, 0.04, 0x6b21a8);
      addPart(bodyPivot, 0.14, 0.18, 0.12, 0.22, 1.18, 0.04, 0x6b21a8);
      // Golden beak & spectacles glow
      addPart(bodyPivot, 0.12, 0.14, 0.14, 0, 0.85, 0.3, 0xfbbf24, 0xf59e0b, 0.3);
      addPart(bodyPivot, 0.18, 0.18, 0.05, -0.15, 0.94, 0.26, 0xfde68a);
      addPart(bodyPivot, 0.18, 0.18, 0.05, 0.15, 0.94, 0.26, 0xfde68a);
      eyes = addEyes(bodyPivot, 0.94, 0.29, 0.15);
      // Feet
      addPart(bodyPivot, 0.14, 0.12, 0.2, -0.16, 0.06, 0.08, 0xfbbf24);
      addPart(bodyPivot, 0.14, 0.12, 0.2, 0.16, 0.06, 0.08, 0xfbbf24);
      // Wing flutter pivot
      tailOrWing.position.set(0, 0.58, 0);
      addPart(tailOrWing, 0.14, 0.42, 0.34, -0.34, -0.06, 0, 0x7e22ce);
      addPart(tailOrWing, 0.14, 0.42, 0.34, 0.34, -0.06, 0, 0x7e22ce);
      break;
    }

    case 'waddles': {
      petName = 'Waddles';
      // Glitter Penguin "Waddles"
      addPart(bodyPivot, 0.56, 0.68, 0.5, 0, 0.44, 0, 0x4c1d95);
      addPart(bodyPivot, 0.38, 0.52, 0.12, 0, 0.42, 0.24, 0xf8fafc);
      addPart(bodyPivot, 0.5, 0.42, 0.46, 0, 0.94, 0.02, 0x581c87);
      // Rose-gold bow tie & golden beak
      addPart(bodyPivot, 0.28, 0.12, 0.1, 0, 0.7, 0.28, 0xf472b6, 0xf472b6, 0.35);
      addPart(bodyPivot, 0.16, 0.1, 0.16, 0, 0.88, 0.3, 0xfbbf24);
      eyes = addEyes(bodyPivot, 0.98, 0.26, 0.14, 0x0f172a);
      // Flipper feet
      addPart(bodyPivot, 0.18, 0.1, 0.24, -0.16, 0.05, 0.1, 0xf59e0b);
      addPart(bodyPivot, 0.18, 0.1, 0.24, 0.16, 0.05, 0.1, 0xf59e0b);
      // Flipper wings
      tailOrWing.position.set(0, 0.56, 0);
      addPart(tailOrWing, 0.12, 0.38, 0.26, -0.34, -0.04, 0, 0x38bdf8, 0x38bdf8, 0.2);
      addPart(tailOrWing, 0.12, 0.38, 0.26, 0.34, -0.04, 0, 0x38bdf8, 0x38bdf8, 0.2);
      break;
    }

    case 'clover': {
      petName = 'Clover';
      // Starlight Bunny "Clover"
      addPart(bodyPivot, 0.52, 0.46, 0.6, 0, 0.3, 0, 0xfdf2f8);
      addPart(bodyPivot, 0.48, 0.44, 0.46, 0, 0.72, 0.18, 0xfce7f3);
      // Tall cute bunny ears
      addPart(bodyPivot, 0.14, 0.52, 0.12, -0.14, 1.16, 0.16, 0xfbcfe8);
      addPart(bodyPivot, 0.14, 0.52, 0.12, 0.14, 1.16, 0.16, 0xfbcfe8);
      addPart(bodyPivot, 0.08, 0.34, 0.06, -0.14, 1.14, 0.22, 0xf472b6);
      addPart(bodyPivot, 0.08, 0.34, 0.06, 0.14, 1.14, 0.22, 0xf472b6);
      // Cute pink nose
      addPart(bodyPivot, 0.1, 0.08, 0.08, 0, 0.68, 0.44, 0xec4899);
      eyes = addEyes(bodyPivot, 0.76, 0.42, 0.14);
      // Glowing gold star-puff tail
      tailOrWing.position.set(0, 0.3, -0.34);
      addPart(tailOrWing, 0.24, 0.24, 0.24, 0, 0.02, -0.08, 0xfbbf24, 0xfbbf24, 0.55);
      break;
    }

    case 'sparkle': {
      petName = 'Sparkle';
      // Baby Frost Dragon "Sparkle"
      addPart(bodyPivot, 0.54, 0.44, 0.76, 0, 0.34, 0, 0x38bdf8);
      addPart(bodyPivot, 0.4, 0.32, 0.12, 0, 0.32, 0.36, 0xe0f2fe);
      // Head + snout + golden horns
      addPart(bodyPivot, 0.5, 0.44, 0.52, 0, 0.78, 0.28, 0x7dd3fc);
      addPart(bodyPivot, 0.3, 0.22, 0.24, 0, 0.72, 0.58, 0xbae6fd);
      addPart(bodyPivot, 0.1, 0.24, 0.1, -0.16, 1.08, 0.18, 0xfbbf24, 0xf59e0b, 0.45);
      addPart(bodyPivot, 0.1, 0.24, 0.1, 0.16, 1.08, 0.18, 0xfbbf24, 0xf59e0b, 0.45);
      // Amethyst crest spines
      addPart(bodyPivot, 0.12, 0.16, 0.16, 0, 0.62, -0.08, 0xc084fc, 0xc084fc, 0.35);
      addPart(bodyPivot, 0.12, 0.14, 0.16, 0, 0.54, -0.3, 0xc084fc, 0xc084fc, 0.35);
      eyes = addEyes(bodyPivot, 0.82, 0.55, 0.15, 0x4c1d95);
      // Little rose-quartz wings + dragon tail
      tailOrWing.position.set(0, 0.52, -0.05);
      addPart(tailOrWing, 0.45, 0.32, 0.08, -0.46, 0.12, 0, 0xf472b6, 0xf472b6, 0.35);
      addPart(tailOrWing, 0.45, 0.32, 0.08, 0.46, 0.12, 0, 0xf472b6, 0xf472b6, 0.35);
      addPart(tailOrWing, 0.2, 0.2, 0.55, 0, -0.18, -0.58, 0x38bdf8);
      break;
    }
  }

  // Click/tap collider so Violet can tap any pet to make it chirp & jump!
  const hitCollider = new THREE.Mesh(
    new THREE.SphereGeometry(0.95, 8, 8),
    new THREE.MeshBasicMaterial({ visible: false }),
  );
  hitCollider.position.set(0, 0.65, 0);
  hitCollider.userData = { petId: id };
  root.add(hitCollider);

  const instance: VoxelPetInstance = {
    id,
    name: petName,
    root,
    bodyPivot,
    eyes,
    tailOrWing,
    hitCollider,
    baseY: basePos.y,
    phaseOffset: Math.random() * Math.PI * 2,
    chirpTimer: 0,
    blinkTimer: 2 + Math.random() * 3,
    isBlinking: false,
    triggerChirp: () => {
      instance.chirpTimer = 0.72;
    },
  };

  return instance;
}

export function updateVoxelPetAnimation(
  pet: VoxelPetInstance,
  dt: number,
  elapsed: number,
  celebratingAllStars: boolean,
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

  // Tail wag / wing flutter
  pet.tailOrWing.rotation.y = Math.sin(elapsed * 5.2 + pet.phaseOffset) * 0.24;
  pet.tailOrWing.rotation.z = Math.sin(elapsed * 4.5 + pet.phaseOffset) * 0.12;

  if (pet.chirpTimer > 0) {
    pet.chirpTimer = Math.max(0, pet.chirpTimer - dt);
    const p = 1 - pet.chirpTimer / 0.72;
    pet.bodyPivot.position.y = Math.sin(p * Math.PI) * 0.85;
    pet.bodyPivot.rotation.y = p * Math.PI * 2;
    return;
  }

  pet.bodyPivot.rotation.y = 0;

  if (celebratingAllStars) {
    // Synchronized joyful hops when 5/5 Arena Stars ignite the Frostcrystal Crown!
    const syncHop = Math.abs(Math.sin(elapsed * 4.2)) * 0.55;
    pet.bodyPivot.position.y = syncHop;
    pet.bodyPivot.rotation.z = Math.sin(elapsed * 4.2) * 0.08;
  } else {
    // Cozy idle hop & gentle bob
    const idleCycle = Math.sin(elapsed * 2.1 + pet.phaseOffset);
    pet.bodyPivot.position.y = Math.max(0, idleCycle) * 0.14;
    pet.bodyPivot.rotation.z = Math.sin(elapsed * 1.4 + pet.phaseOffset) * 0.03;
  }
}
