import * as THREE from 'three';
import {
  VoxelBuilder,
  createEaselCanvasTexture,
  type ClockHandsSpec,
  type IslandLandmark,
  type IslandSpec,
  type PetPadSpec,
  type WaterfallSpec,
} from './voxelBuilder';
import { createStarterMosaic } from '../state/storage';

/**
 * PURE-SCULPT MODULE #1 — FROSTCRYSTAL FLOATING POCKET ISLAND
 *
 * Wave 2 (Claude Fable) can freely replace/elevate every voxel sculpt in this file
 * while keeping the exact `IslandSpec` contract returned by `buildFrostcrystalIsland()`.
 */

const PAL = {
  snow: 0xf4f1ff,
  snowTint: 0xe9e4ff,
  lavenderGrass: 0xc4b5fd,
  mintSnow: 0xcffafe,
  cliffDark: 0x3b2a5e,
  cliffMid: 0x523b7a,
  cliffLight: 0x6b4f99,
  amethyst: 0xa855f7,
  amethystDeep: 0x7e22ce,
  roseQuartz: 0xf472b6,
  roseLight: 0xfbcfe8,
  gold: 0xfbbf24,
  goldWarm: 0xf59e0b,
  iceWater: 0x38bdf8,
  iceFoam: 0xbae6fd,
  timber: 0x7c4a32,
  timberLight: 0xa46848,
  slateRoof: 0x312352,
  cobble: 0xb7a6d6,
  pineLeaf: 0x34d399,
  pineDeep: 0x059669,
  warmGlow: 0xfde68a,
  glassTint: 0xd8f3ff,
} as const;

function buildClockFaceGroup(center: THREE.Vector3): {
  group: THREE.Group;
  clockHands: ClockHandsSpec;
} {
  const group = new THREE.Group();
  group.position.copy(center);

  // Outer gold bezel ring
  const bezel = new THREE.Mesh(
    new THREE.BoxGeometry(1.55, 1.55, 0.14),
    new THREE.MeshStandardMaterial({ color: PAL.gold, roughness: 0.25, metalness: 0.78 }),
  );
  group.add(bezel);

  // Crisp snow-white dial face
  const face = new THREE.Mesh(
    new THREE.BoxGeometry(1.32, 1.32, 0.17),
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.4,
      emissive: 0xfdf4ff,
      emissiveIntensity: 0.2,
    }),
  );
  group.add(face);

  // 12, 3, 6, 9 crystal hour pips
  const pipMat = new THREE.MeshStandardMaterial({ color: PAL.amethystDeep, roughness: 0.3 });
  const pipCoords: [number, number][] = [
    [0, 0.52],
    [0.52, 0],
    [0, -0.52],
    [-0.52, 0],
  ];
  for (const [px, py] of pipCoords) {
    const pip = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.11, 0.2), pipMat);
    pip.position.set(px, py, 0.02);
    group.add(pip);
  }

  // Real-time animated pivots
  const hourPivot = new THREE.Group();
  hourPivot.position.set(0, 0, 0.12);
  const hourHand = new THREE.Mesh(
    new THREE.BoxGeometry(0.11, 0.42, 0.06),
    new THREE.MeshStandardMaterial({ color: PAL.amethystDeep, roughness: 0.3 }),
  );
  hourHand.position.set(0, 0.17, 0);
  hourPivot.add(hourHand);
  group.add(hourPivot);

  const minutePivot = new THREE.Group();
  minutePivot.position.set(0, 0, 0.16);
  const minuteHand = new THREE.Mesh(
    new THREE.BoxGeometry(0.08, 0.56, 0.05),
    new THREE.MeshStandardMaterial({ color: PAL.roseQuartz, roughness: 0.25 }),
  );
  minuteHand.position.set(0, 0.24, 0);
  minutePivot.add(minuteHand);
  group.add(minutePivot);

  const centerPin = new THREE.Mesh(
    new THREE.BoxGeometry(0.14, 0.14, 0.22),
    new THREE.MeshStandardMaterial({ color: PAL.gold, metalness: 0.85, roughness: 0.2 }),
  );
  centerPin.position.set(0, 0, 0.12);
  group.add(centerPin);

  return {
    group,
    clockHands: { hourPivot, minutePivot, faceCenter: center.clone() },
  };
}

function buildFloatingCrown(center: THREE.Vector3): THREE.Group {
  const crown = new THREE.Group();
  crown.name = 'frostcrystal-crown';
  crown.position.copy(center);

  const goldMat = new THREE.MeshStandardMaterial({
    color: PAL.gold,
    metalness: 0.85,
    roughness: 0.2,
    emissive: 0xf59e0b,
    emissiveIntensity: 0.45,
  });
  const gemMat = new THREE.MeshStandardMaterial({
    color: PAL.roseQuartz,
    roughness: 0.15,
    emissive: 0xf472b6,
    emissiveIntensity: 0.75,
  });
  const amethystMat = new THREE.MeshStandardMaterial({
    color: PAL.amethyst,
    roughness: 0.15,
    emissive: 0xc084fc,
    emissiveIntensity: 0.85,
  });

  // Ring of 8 golden voxel segments
  const segCount = 8;
  const radius = 1.15;
  for (let i = 0; i < segCount; i++) {
    const angle = (i / segCount) * Math.PI * 2;
    const x = Math.cos(angle) * radius;
    const z = Math.sin(angle) * radius;

    const baseSeg = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.35, 0.32), goldMat);
    baseSeg.position.set(x, 0, z);
    baseSeg.rotation.y = -angle + Math.PI / 2;
    crown.add(baseSeg);

    // Alternating tall spires & jewels
    const spireH = i % 2 === 0 ? 0.7 : 0.42;
    const spire = new THREE.Mesh(new THREE.BoxGeometry(0.24, spireH, 0.24), goldMat);
    spire.position.set(x, 0.18 + spireH * 0.5, z);
    crown.add(spire);

    const jewel = new THREE.Mesh(
      new THREE.OctahedronGeometry(i % 2 === 0 ? 0.2 : 0.14, 0),
      i % 2 === 0 ? amethystMat : gemMat,
    );
    jewel.position.set(x, 0.3 + spireH, z);
    crown.add(jewel);
  }

  crown.visible = false; // Ignites when all 5/5 Arena Stars are earned!
  return crown;
}

function buildUnlockableDecor(): Record<string, THREE.Group> {
  const decorGroups: Record<string, THREE.Group> = {};

  // 1) Rose-Quartz Fairy Lanterns along paths
  const lanterns = new THREE.Group();
  lanterns.name = 'decor-lanterns';
  const postMat = new THREE.MeshStandardMaterial({ color: PAL.timber, roughness: 0.8 });
  const glowMat = new THREE.MeshStandardMaterial({
    color: PAL.roseLight,
    emissive: PAL.roseQuartz,
    emissiveIntensity: 0.9,
    roughness: 0.2,
  });
  const lanternCoords: [number, number, number][] = [
    [-2.5, 1.0, 2.2],
    [2.5, 1.0, 2.2],
    [-3.8, 1.0, -0.5],
    [3.8, 1.0, -0.5],
    [0, 1.0, 4.5],
  ];
  for (const [lx, ly, lz] of lanternCoords) {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.18, 1.1, 0.18), postMat);
    post.position.set(lx, ly + 0.55, lz);
    lanterns.add(post);

    const cap = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.14, 0.42), postMat);
    cap.position.set(lx, ly + 1.32, lz);
    lanterns.add(cap);

    const bulb = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.32, 0.28), glowMat);
    bulb.position.set(lx, ly + 1.12, lz);
    lanterns.add(bulb);
  }
  lanterns.visible = false;
  decorGroups.lanterns = lanterns;

  // 2) Rainbow Aurora Crystal Arch spanning front terrace
  const auroraArch = new THREE.Group();
  auroraArch.name = 'decor-aurora_arch';
  const archColors = [0xf472b6, 0xc084fc, 0x38bdf8, 0x34d399, 0xfbbf24];
  for (let i = 0; i <= 10; i++) {
    const t = i / 10;
    const angle = Math.PI * t;
    const ax = Math.cos(angle) * 2.8;
    const ay = 1.0 + Math.sin(angle) * 2.8;
    const az = 3.4;
    const mat = new THREE.MeshStandardMaterial({
      color: archColors[i % archColors.length],
      emissive: archColors[i % archColors.length],
      emissiveIntensity: 0.55,
      roughness: 0.2,
    });
    const block = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.45, 0.42), mat);
    block.position.set(ax, ay, az);
    auroraArch.add(block);
  }
  auroraArch.visible = false;
  decorGroups.aurora_arch = auroraArch;

  // 3) Crystal Wishing Fountain in courtyard
  const fountain = new THREE.Group();
  fountain.name = 'decor-wishing_fountain';
  fountain.position.set(0, 1.0, 2.75);
  const basin = new THREE.Mesh(
    new THREE.BoxGeometry(1.7, 0.45, 1.7),
    new THREE.MeshStandardMaterial({ color: PAL.snow, roughness: 0.6 }),
  );
  basin.position.y = 0.22;
  fountain.add(basin);

  const waterPool = new THREE.Mesh(
    new THREE.BoxGeometry(1.32, 0.35, 1.32),
    new THREE.MeshStandardMaterial({
      color: PAL.iceWater,
      emissive: 0x0284c7,
      emissiveIntensity: 0.45,
      roughness: 0.15,
    }),
  );
  waterPool.position.y = 0.32;
  fountain.add(waterPool);

  const spout = new THREE.Mesh(
    new THREE.BoxGeometry(0.36, 1.05, 0.36),
    new THREE.MeshStandardMaterial({
      color: PAL.amethyst,
      emissive: PAL.amethyst,
      emissiveIntensity: 0.45,
    }),
  );
  spout.position.y = 0.72;
  fountain.add(spout);

  const topper = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.32, 0),
    new THREE.MeshStandardMaterial({
      color: PAL.gold,
      emissive: PAL.goldWarm,
      emissiveIntensity: 0.6,
      metalness: 0.8,
      roughness: 0.2,
    }),
  );
  topper.position.y = 1.48;
  fountain.add(topper);
  fountain.visible = false;
  decorGroups.wishing_fountain = fountain;

  // 4) Glitter Snowman Trio
  const snowmen = new THREE.Group();
  snowmen.name = 'decor-snowman_trio';
  const snowMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.5 });
  const hatMat = new THREE.MeshStandardMaterial({ color: PAL.amethystDeep, roughness: 0.4 });
  const scarfMat = new THREE.MeshStandardMaterial({ color: PAL.roseQuartz, roughness: 0.5 });
  const positions: [number, number, number, number][] = [
    [-2.4, 1.0, 4.1, 1.0],
    [-1.4, 1.0, 4.6, 0.82],
    [-3.2, 1.0, 4.5, 0.78],
  ];
  for (const [sx, sy, sz, sc] of positions) {
    const sm = new THREE.Group();
    sm.position.set(sx, sy, sz);
    sm.scale.setScalar(sc);
    const bot = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.6, 0.7), snowMat);
    bot.position.y = 0.3;
    sm.add(bot);
    const mid = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.48, 0.52), snowMat);
    mid.position.y = 0.8;
    sm.add(mid);
    const scarf = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.12, 0.56), scarfMat);
    scarf.position.y = 1.04;
    sm.add(scarf);
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.4, 0.4), snowMat);
    head.position.y = 1.24;
    sm.add(head);
    const brim = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.08, 0.52), hatMat);
    brim.position.y = 1.46;
    sm.add(brim);
    const top = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.34, 0.32), hatMat);
    top.position.y = 1.66;
    sm.add(top);
    snowmen.add(sm);
  }
  snowmen.visible = false;
  decorGroups.snowman_trio = snowmen;

  return decorGroups;
}

function addPineTree(vb: VoxelBuilder, x: number, y: number, z: number, height = 2.0): void {
  vb.fillColumn(x, z, y, y + 0.75, PAL.timber, { material: 'matte', detail: 'hero' });
  const tiers = [
    { dy: 0.75, r: 0.75, c: PAL.pineDeep },
    { dy: 1.25, r: 0.55, c: PAL.pineLeaf },
    { dy: 1.75, r: 0.3, c: PAL.snow },
  ];
  for (const t of tiers) {
    if (t.dy > height) break;
    vb.addCylinderStep(x, y + t.dy, z, t.r, 0.5, t.c, { material: 'matte', detail: 'hero' });
  }
  vb.addVoxel(x, y + height + 0.25, z, PAL.snow, { material: 'matte', detail: 'micro' });
}

function makeLandmarkSpire(pos: THREE.Vector3, colorHex: number): {
  spireGroup: THREE.Group;
  spireMesh: THREE.Mesh;
  hitCollider: THREE.Mesh;
} {
  const spireGroup = new THREE.Group();
  spireGroup.position.copy(pos);

  const spireMat = new THREE.MeshStandardMaterial({
    color: colorHex,
    emissive: colorHex,
    emissiveIntensity: 0.75,
    roughness: 0.18,
    metalness: 0.12,
  });
  const spireMesh = new THREE.Mesh(new THREE.OctahedronGeometry(0.46, 0), spireMat);
  spireMesh.scale.set(0.85, 1.45, 0.85);
  spireGroup.add(spireMesh);

  // Generous invisible collider sphere for forgiving touch tapping on Fire tablets
  const hitCollider = new THREE.Mesh(
    new THREE.SphereGeometry(1.75, 10, 10),
    new THREE.MeshBasicMaterial({ visible: false }),
  );
  hitCollider.position.set(0, -0.75, 0);
  spireGroup.add(hitCollider);

  return { spireGroup, spireMesh, hitCollider };
}

export function buildFrostcrystalIsland(initialMosaic = createStarterMosaic()): IslandSpec {
  const vb = new VoxelBuilder();
  vb.reset();

  // =========================================================================
  // 1) FLOATING ISLAND TERRAIN — Tapered Amethyst Slate Underside + Snow Decks
  // =========================================================================
  // Layered underside cone with masonry cap <= 0.75u
  const underLayers: { y: number; r: number; h: number; color: number }[] = [
    { y: -4.25, r: 1.0, h: 0.75, color: PAL.amethystDeep },
    { y: -3.5, r: 2.25, h: 0.75, color: PAL.cliffDark },
    { y: -2.75, r: 3.75, h: 0.75, color: PAL.cliffDark },
    { y: -2.0, r: 5.25, h: 0.75, color: PAL.cliffMid },
    { y: -1.25, r: 6.5, h: 0.75, color: PAL.cliffMid },
    { y: -0.5, r: 7.5, h: 0.75, color: PAL.cliffLight },
  ];
  for (const layer of underLayers) {
    vb.addCylinderStep(0, layer.y, 0, layer.r, layer.h, layer.color, {
      material: 'matte',
      detail: 'hero',
      masonry: true,
    });
  }

  // Hanging glowing crystal stalactites under the hull
  const crystalVeins: [number, number, number, number][] = [
    [0, -5.25, 0, PAL.amethyst],
    [-2.5, -3.5, 2.0, PAL.roseQuartz],
    [2.75, -3.25, -1.75, PAL.amethyst],
    [-3.75, -2.5, -2.75, PAL.iceWater],
    [3.5, -2.75, 2.75, PAL.roseQuartz],
  ];
  for (const [cx, cy, cz, col] of crystalVeins) {
    vb.fillColumn(cx, cz, cy, cy + 1.25, col, { material: 'crystal', detail: 'hero' });
  }

  // Top snowy frosted meadow deck (y = 0.25 .. 0.75 -> top walkable surface = 1.0)
  vb.addCylinderStep(0, 0.25, 0, 7.75, 0.5, PAL.lavenderGrass, {
    material: 'matte',
    detail: 'hero',
  });
  vb.addCylinderStep(0, 0.75, 0, 7.25, 0.25, PAL.snow, {
    material: 'matte',
    detail: 'hero',
  });

  // Raised northern terrace behind Beacon Plaza for Clocktower & Forge
  vb.addCylinderStep(0, 1.0, -3.0, 4.25, 0.5, PAL.snowTint, {
    material: 'matte',
    detail: 'hero',
  });

  // Cobblestone courtyard & radiating walking paths
  vb.addCylinderStep(0, 0.75, 0, 2.25, 0.25, PAL.cobble, { material: 'matte', detail: 'hero' });
  vb.addBox(-5.25, 0.75, -0.5, 10.5, 0.25, 1.0, PAL.cobble, { material: 'matte', detail: 'hero' });
  vb.addBox(-0.5, 0.75, -4.5, 1.0, 0.25, 9.5, PAL.cobble, { material: 'matte', detail: 'hero' });

  // Crystal brook & dual waterfall spillways on North-West and South-East rims
  vb.addBox(-1.25, 0.75, -7.25, 1.5, 0.25, 2.5, PAL.iceWater, {
    material: 'water',
    detail: 'hero',
  });
  vb.addBox(5.25, 0.75, 3.0, 2.0, 0.25, 1.5, PAL.iceWater, {
    material: 'water',
    detail: 'hero',
  });

  // =========================================================================
  // 2) CENTRAL CO-OP BEACON LAUNCHPAD (Arena 0) — (0, 1.0, 0)
  // =========================================================================
  vb.addCylinderStep(0, 1.0, 0, 1.5, 0.25, PAL.gold, { material: 'gold', detail: 'hero' });
  vb.addCylinderStep(0, 1.25, 0, 1.0, 0.25, PAL.amethyst, { material: 'crystal', detail: 'hero' });
  vb.addBox(-0.5, 1.5, -0.5, 1.0, 1.25, 1.0, PAL.roseQuartz, {
    material: 'crystal',
    detail: 'hero',
  });
  vb.addBox(-0.25, 2.75, -0.25, 0.5, 0.75, 0.5, PAL.gold, {
    material: 'gold',
    detail: 'hero',
  });

  // =========================================================================
  // 3) LANDMARK 1 — CRYSTAL ANVIL FORGE (North-West: x=-4.5, z=-2.25)
  // =========================================================================
  const f1x = -4.5;
  const f1z = -2.25;
  vb.addBox(f1x - 1.25, 1.0, f1z - 1.25, 2.5, 0.25, 2.5, PAL.cliffMid, {
    material: 'matte',
    detail: 'hero',
    masonry: true,
  });
  // Timber smithy pillars & dark slate pitched snow roof
  vb.fillColumn(f1x - 1.0, f1z - 1.0, 1.25, 3.0, PAL.timber);
  vb.fillColumn(f1x + 1.0, f1z - 1.0, 1.25, 3.0, PAL.timber);
  vb.fillColumn(f1x - 1.0, f1z + 1.0, 1.25, 3.0, PAL.timber);
  vb.fillColumn(f1x + 1.0, f1z + 1.0, 1.25, 3.0, PAL.timber);
  vb.addBox(f1x - 1.5, 3.0, f1z - 1.5, 3.0, 0.25, 3.0, PAL.slateRoof);
  vb.addBox(f1x - 1.0, 3.25, f1z - 1.0, 2.0, 0.25, 2.0, PAL.snow);
  // Glowing Crystal Anvil & Forge Hearth
  vb.addBox(f1x - 0.5, 1.25, f1z - 0.25, 1.0, 0.5, 0.5, PAL.amethyst, { material: 'crystal' });
  vb.addBox(f1x - 0.75, 1.75, f1z - 0.25, 1.5, 0.25, 0.5, PAL.gold, { material: 'gold' });
  vb.addBox(f1x + 0.5, 1.25, f1z - 1.0, 0.5, 0.75, 0.5, PAL.roseQuartz, {
    material: 'emissive',
    detail: 'micro',
  });

  // =========================================================================
  // 4) LANDMARK 2 — FROST-CLOCK & VILLAGE MARKET (North-East: x=3.5, z=-3.25)
  // =========================================================================
  const f2x = 3.5;
  const f2z = -3.25;
  vb.addBox(f2x - 1.0, 1.25, f2z - 1.0, 2.0, 4.25, 2.0, PAL.cliffLight, {
    material: 'matte',
    masonry: true,
  });
  // Trim bands & snow spire roof
  vb.addBox(f2x - 1.25, 5.5, f2z - 1.25, 2.5, 0.25, 2.5, PAL.gold, { material: 'gold' });
  vb.addBox(f2x - 1.0, 5.75, f2z - 1.0, 2.0, 0.5, 2.0, PAL.amethystDeep, { material: 'crystal' });
  vb.addBox(f2x - 0.5, 6.25, f2z - 0.5, 1.0, 0.5, 1.0, PAL.snow);
  // Village Market Stall beside clocktower
  vb.addBox(f2x + 1.25, 1.0, f2z + 0.5, 1.5, 0.75, 1.0, PAL.timberLight);
  vb.addBox(f2x + 1.25, 2.5, f2z + 0.5, 1.5, 0.25, 1.0, PAL.roseQuartz, { detail: 'micro' });
  vb.fillColumn(f2x + 1.25, f2z + 0.5, 1.75, 2.5, PAL.timber);
  vb.fillColumn(f2x + 2.5, f2z + 0.5, 1.75, 2.5, PAL.timber);

  // =========================================================================
  // 5) LANDMARK 3 — NUMBER-BLOCK QUARRY (East: x=5.0, z=0.75)
  // =========================================================================
  const f3x = 5.0;
  const f3z = 0.75;
  vb.addBox(f3x - 1.25, 1.0, f3z - 1.25, 2.5, 1.5, 2.25, PAL.cliffMid, {
    material: 'matte',
    masonry: true,
  });
  vb.addBox(f3x - 0.75, 2.5, f3z - 1.0, 1.5, 1.0, 1.5, PAL.cliffLight, {
    material: 'matte',
    masonry: true,
  });
  // Glowing Ten-Pillars & Ones-Gems crystal stacks!
  vb.fillColumn(f3x - 1.25, f3z + 1.25, 1.0, 2.75, PAL.gold, { material: 'gold' });
  vb.fillColumn(f3x - 0.75, f3z + 1.25, 1.0, 2.5, PAL.amethyst, { material: 'crystal' });
  vb.addVoxel(f3x - 0.25, 1.0, f3z + 1.25, PAL.roseQuartz, { material: 'emissive', detail: 'micro' });
  vb.addVoxel(f3x + 0.25, 1.0, f3z + 1.25, PAL.iceWater, { material: 'emissive', detail: 'micro' });
  vb.addVoxel(f3x + 0.75, 1.0, f3z + 1.25, PAL.gold, { material: 'emissive', detail: 'micro' });

  // =========================================================================
  // 6) LANDMARK 4 — INSECT SNOW-DOME (South-East: x=2.75, z=4.0)
  // =========================================================================
  const f4x = 2.75;
  const f4z = 4.0;
  vb.addCylinderStep(f4x, 1.0, f4z, 1.75, 0.25, PAL.gold, { material: 'gold' });
  // Mini glowing garden inside dome
  vb.addCylinderStep(f4x, 1.25, f4z, 1.25, 0.25, PAL.pineLeaf, { material: 'matte' });
  vb.fillColumn(f4x, f4z, 1.5, 2.25, PAL.timber);
  vb.addBox(f4x - 0.5, 2.25, f4z - 0.5, 1.0, 0.5, 1.0, PAL.pineDeep, { detail: 'micro' });
  vb.addVoxel(f4x + 0.5, 1.5, f4z + 0.5, PAL.roseQuartz, { material: 'emissive', detail: 'micro' });
  vb.addVoxel(f4x - 0.5, 1.5, f4z - 0.5, PAL.warmGlow, { material: 'emissive', detail: 'micro' });
  // Translucent Crystal Snow-Dome Shell
  vb.fillEllipsoid(f4x, 1.5, f4z, 1.6, 1.6, 1.6, PAL.glassTint, {
    material: 'glass',
    detail: 'hero',
  });

  // =========================================================================
  // 7) LANDMARK 5 — COZY CABIN STUDIO & 3D ART EASEL (South-West: x=-3.75, z=3.25)
  // =========================================================================
  const f5x = -3.75;
  const f5z = 3.25;
  vb.addBox(f5x - 1.25, 1.0, f5z - 1.25, 2.5, 1.75, 2.25, PAL.timberLight);
  // Warm glowing cabin windows
  vb.addBox(f5x - 0.75, 1.5, f5z + 1.0, 0.5, 0.5, 0.25, PAL.warmGlow, {
    material: 'emissive',
    detail: 'micro',
  });
  vb.addBox(f5x + 0.25, 1.5, f5z + 1.0, 0.5, 0.5, 0.25, PAL.warmGlow, {
    material: 'emissive',
    detail: 'micro',
  });
  // Snow-frosted gable roof & chimney
  vb.addBox(f5x - 1.5, 2.75, f5z - 1.5, 3.0, 0.25, 2.75, PAL.amethystDeep);
  vb.addBox(f5x - 1.25, 3.0, f5z - 1.25, 2.5, 0.25, 2.25, PAL.snow);
  vb.addBox(f5x - 0.75, 3.25, f5z - 0.75, 1.5, 0.25, 1.25, PAL.snow);
  vb.fillColumn(f5x + 0.75, f5z - 0.75, 2.75, 4.0, PAL.cliffMid, { masonry: true });

  // Decorative Pine Trees & Crystal Outcrops around rim
  addPineTree(vb, -6.0, 1.0, 0.5, 2.25);
  addPineTree(vb, -1.75, 1.5, -5.25, 2.0);
  addPineTree(vb, 5.75, 1.0, -2.0, 2.0);
  addPineTree(vb, 0.5, 1.0, 6.0, 1.75);
  vb.fillColumn(-5.5, 3.75, 1.0, 2.25, PAL.amethyst, { material: 'crystal' });
  vb.fillColumn(-5.0, 4.25, 1.0, 1.75, PAL.roseQuartz, { material: 'crystal', detail: 'micro' });
  vb.fillColumn(5.75, 3.25, 1.0, 2.0, PAL.amethyst, { material: 'crystal' });

  // Build InstancedMesh voxel terrain & architecture (resets builder buffers!)
  const built = vb.build('frostcrystal-island');
  const rootGroup = new THREE.Group();
  rootGroup.name = 'frostcrystal-island-root';
  rootGroup.add(built.group);

  // =========================================================================
  // 8) DYNAMIC ANIMATED PROPS: Clock Hands, 3D Mosaic Easel, Beacon, Crown, Decor
  // =========================================================================
  const clockAssembly = buildClockFaceGroup(new THREE.Vector3(f2x, 4.35, f2z + 1.04));
  rootGroup.add(clockAssembly.group);

  // Glowing 3D Wooden Art Easel beside Cozy Cabin Studio
  const easelGroup = new THREE.Group();
  easelGroup.name = 'voxel-mosaic-easel';
  easelGroup.position.set(f5x + 2.15, 1.0, f5z + 1.55);
  easelGroup.rotation.y = 0.42;

  const easelWoodMat = new THREE.MeshStandardMaterial({ color: PAL.timber, roughness: 0.75 });
  const legL = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.9, 0.14), easelWoodMat);
  legL.position.set(-0.62, 0.92, 0);
  legL.rotation.z = -0.1;
  easelGroup.add(legL);
  const legR = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.9, 0.14), easelWoodMat);
  legR.position.set(0.62, 0.92, 0);
  legR.rotation.z = 0.1;
  easelGroup.add(legR);
  const frameGlow = new THREE.Mesh(
    new THREE.BoxGeometry(1.75, 1.75, 0.12),
    new THREE.MeshStandardMaterial({
      color: PAL.gold,
      emissive: PAL.goldWarm,
      emissiveIntensity: 0.32,
      roughness: 0.3,
      metalness: 0.65,
    }),
  );
  frameGlow.position.set(0, 1.55, 0.04);
  easelGroup.add(frameGlow);

  const easelCanvas = createEaselCanvasTexture(initialMosaic);
  const easelMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(1.48, 1.48),
    new THREE.MeshBasicMaterial({ map: easelCanvas.texture }),
  );
  easelMesh.position.set(0, 1.55, 0.115);
  easelGroup.add(easelMesh);
  rootGroup.add(easelGroup);

  // Beacon Light Beam (intensifies when Ready Check completes!)
  const beaconBeamRef = new THREE.Mesh(
    new THREE.CylinderGeometry(0.18, 0.45, 7.5, 12, 1, true),
    new THREE.MeshBasicMaterial({
      color: PAL.roseQuartz,
      transparent: true,
      opacity: 0.24,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  );
  beaconBeamRef.position.set(0, 6.75, 0);
  rootGroup.add(beaconBeamRef);

  // Floating Frostcrystal Crown (5/5 Arena Stars celebration)
  const crownGroup = buildFloatingCrown(new THREE.Vector3(0, 7.2, 0));
  rootGroup.add(crownGroup);

  // 4 Unlockable 3D Island Decorations
  const decorGroups = buildUnlockableDecor();
  for (const g of Object.values(decorGroups)) {
    rootGroup.add(g);
  }

  // =========================================================================
  // 9) LANDMARK REGISTRY, PET PADS & WATERFALL ANCHORS
  // =========================================================================
  const landmarkDefs: {
    id: string;
    arenaIndex: number;
    label: string;
    shortLabel: string;
    icon: string;
    color: string;
    hex: number;
    pos: THREE.Vector3;
    camPos: THREE.Vector3;
    camTarget: THREE.Vector3;
  }[] = [
    {
      id: 'beacon',
      arenaIndex: 0,
      label: 'Co-Op Beacon Launchpad',
      shortLabel: 'Beacon',
      icon: '✨',
      color: '#f472b6',
      hex: PAL.roseQuartz,
      pos: new THREE.Vector3(0, 4.15, 0),
      camPos: new THREE.Vector3(0, 8.5, 13.5),
      camTarget: new THREE.Vector3(0, 2.2, 0),
    },
    {
      id: 'anvil-forge',
      arenaIndex: 1,
      label: 'Crystal Anvil Forge',
      shortLabel: '1. Spelling',
      icon: '⚒️',
      color: '#c084fc',
      hex: PAL.amethyst,
      pos: new THREE.Vector3(f1x, 4.35, f1z),
      camPos: new THREE.Vector3(-9.5, 7.2, 5.5),
      camTarget: new THREE.Vector3(f1x, 2.2, f1z),
    },
    {
      id: 'frost-clock',
      arenaIndex: 2,
      label: 'Frost-Clock & Market',
      shortLabel: '2. Time & Coins',
      icon: '🕰️',
      color: '#fbbf24',
      hex: PAL.gold,
      pos: new THREE.Vector3(f2x, 7.4, f2z),
      camPos: new THREE.Vector3(9.5, 8.2, 5.5),
      camTarget: new THREE.Vector3(f2x, 3.4, f2z),
    },
    {
      id: 'number-quarry',
      arenaIndex: 3,
      label: 'Number-Block Quarry',
      shortLabel: '3. Math Boss',
      icon: '⛏️',
      color: '#38bdf8',
      hex: PAL.iceWater,
      pos: new THREE.Vector3(f3x, 4.45, f3z),
      camPos: new THREE.Vector3(12.2, 7.0, 7.5),
      camTarget: new THREE.Vector3(f3x, 2.2, f3z),
    },
    {
      id: 'insect-dome',
      arenaIndex: 4,
      label: 'Insect Snow-Dome',
      shortLabel: '4. Insects & Move',
      icon: '🦋',
      color: '#34d399',
      hex: PAL.pineLeaf,
      pos: new THREE.Vector3(f4x, 4.05, f4z),
      camPos: new THREE.Vector3(8.5, 6.8, 12.2),
      camTarget: new THREE.Vector3(f4x, 2.0, f4z),
    },
    {
      id: 'cozy-cabin',
      arenaIndex: 5,
      label: 'Cozy Cabin Studio',
      shortLabel: '5. Read & Art',
      icon: '🎨',
      color: '#f472b6',
      hex: PAL.roseQuartz,
      pos: new THREE.Vector3(f5x, 4.45, f5z),
      camPos: new THREE.Vector3(-9.5, 6.8, 11.2),
      camTarget: new THREE.Vector3(f5x, 2.2, f5z),
    },
  ];

  const landmarks: IslandLandmark[] = landmarkDefs.map((def) => {
    const { spireGroup, spireMesh, hitCollider } = makeLandmarkSpire(def.pos, def.hex);
    hitCollider.userData = { landmarkId: def.id, arenaIndex: def.arenaIndex };
    spireMesh.userData = { landmarkId: def.id, arenaIndex: def.arenaIndex };
    rootGroup.add(spireGroup);
    return {
      id: def.id,
      arenaIndex: def.arenaIndex,
      label: def.label,
      shortLabel: def.shortLabel,
      icon: def.icon,
      color: def.color,
      worldPos: def.pos.clone(),
      cameraPos: def.camPos.clone(),
      cameraTarget: def.camTarget.clone(),
      spireEmissiveMeshRef: spireMesh,
      hitCollider,
    };
  });

  // Verified flat snow/cobble terrace coordinates for all 6 voxel companion pets
  const petPads: PetPadSpec[] = [
    { id: 'pad-pip', petId: 'pip', position: new THREE.Vector3(-0.95, 1.0, 3.25), facingY: 0.28 },
    { id: 'pad-mochi', petId: 'mochi', position: new THREE.Vector3(1.65, 1.0, 1.85), facingY: -0.45 },
    { id: 'pad-luna', petId: 'luna', position: new THREE.Vector3(1.5, 1.5, -2.5), facingY: 0.2 },
    { id: 'pad-waddles', petId: 'waddles', position: new THREE.Vector3(3.15, 1.0, 0.65), facingY: -0.8 },
    { id: 'pad-clover', petId: 'clover', position: new THREE.Vector3(0.45, 1.0, 4.6), facingY: 0.0 },
    { id: 'pad-sparkle', petId: 'sparkle', position: new THREE.Vector3(-2.6, 1.0, -0.45), facingY: 0.85 },
  ];

  const waterfalls: WaterfallSpec[] = [
    {
      id: 'wf-north',
      topPos: new THREE.Vector3(-0.5, 0.85, -7.25),
      bottomPos: new THREE.Vector3(-0.5, -5.2, -7.85),
      width: 1.25,
      color: PAL.iceFoam,
    },
    {
      id: 'wf-east',
      topPos: new THREE.Vector3(7.15, 0.85, 3.75),
      bottomPos: new THREE.Vector3(7.85, -5.0, 3.95),
      width: 1.15,
      color: PAL.iceFoam,
    },
  ];

  // Count scene batches conservatively (instanced terrain batches + dynamic prop meshes)
  const dynamicBatchCount = 12;

  return {
    group: rootGroup,
    heroMeshes: built.heroMeshes,
    microMeshes: built.microMeshes,
    landmarks,
    petPads,
    waterfalls,
    clockHands: clockAssembly.clockHands,
    easelCanvasRef: {
      canvas: easelCanvas.canvas,
      texture: easelCanvas.texture,
      mesh: easelMesh,
      updateFromGrid: easelCanvas.updateFromGrid,
    },
    crownGroup,
    beaconBeamRef,
    decorGroups,
    telemetry: {
      instanceCount: built.instanceCount,
      heroCount: built.heroCount,
      microCount: built.microCount,
      batchCount: built.batchCount + dynamicBatchCount,
      pointLightCount: 0, // Engine manages scene lighting <= 10 point lights
    },
    dispose: () => {
      easelCanvas.texture.dispose();
      for (const m of built.materials) m.dispose();
    },
  };
}
