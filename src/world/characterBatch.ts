import * as THREE from 'three';
import { collectEyes, type CharacterBox, type VoxelPetInstance } from './voxelPets';
import { TERRACE_CENTER } from './buildTerrace';
import type { Walker } from './violetWalk';

/** Adds one voxel box (in 0.085-unit avatar space) to the shared instanced batch. */
type Cube = (pivot: THREE.Object3D, color: number, x: number, y: number, z: number, w: number, h: number, d: number) => void;

export const VIOLET_AVATAR_UNIT = 0.085;
/** Chibi Violet's standing height from sneaker soles (y=0) to top of blonde hair cap (22.4 avatar units = 1.904u). */
export const VIOLET_STANDING_HEIGHT = 22.4 * VIOLET_AVATAR_UNIT;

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
  pickHandle: 0x9b6240,
  pickCrystal: 0xb86bff,
  pickCrystalHi: 0x7dd3fc,
  pickRose: 0xff85c8,
  lanternGlow: 0xffe999,
  wingOuter: 0xd966ff,
  wingMid: 0xf472b6,
  wingTip: 0xfbcfe8,
  wingCyan: 0x9be7ff,
  // v3.0 Pillar 3 Wearable Wardrobe (distinct hexes: nothing here collides with her base outfit)
  capeRoyal: 0x5b2fb8,
  capeDeep: 0x43208f,
  capeGold: 0xffc94d,
  capeStar: 0xffe27a,
  hatLavender: 0xb79cff,
  hatDeep: 0x8f6fe6,
  hatStar: 0xfff6b0,
  // Sanctuary Shop saving-goal wearables (distinct hexes again: base outfit + Sky-Crate counts stay exact)
  berryBow: 0xe0367a,
  berryBowDeep: 0xb8235f,
  berryBowHi: 0xff86b9,
  scarfIce: 0x8fd3f4,
  scarfDeep: 0x5aaedc,
  scarfFlake: 0xf0f9ff,
  mageBlue: 0x7fb2f0,
  mageDeep: 0x4f7fd0,
  mageBand: 0xdff4ff,
  mageCrystal: 0xb8f6ff,
  mageCrystalCore: 0xe8fdff,
  auroraTeal: 0x2dd4bf,
  auroraGreen: 0x6ee7a0,
  auroraViolet: 0xa58bfa,
  auroraPink: 0xf9a8d4,
} as const;

const P = VIOLET_PALETTE;
const WING_SHIMMER = new THREE.Color(0xffffff);
/** Cyclic Aurora Wings gradient: teal → green → violet → pink → teal. */
const AURORA_STOPS = [P.auroraTeal, P.auroraGreen, P.auroraViolet, P.auroraPink].map(hex => new THREE.Color(hex));

/** Writes the aurora gradient colour at `phase` (any real number, wraps every 1.0) into `out`. */
export function auroraWingColor(phase: number, out: THREE.Color): THREE.Color {
  const n = AURORA_STOPS.length;
  const p = (((phase % 1) + 1) % 1) * n;
  const i = Math.floor(p) % n;
  return out.copy(AURORA_STOPS[i]).lerp(AURORA_STOPS[(i + 1) % n], p - Math.floor(p));
}

/**
 * Which cosmetics Violet is wearing (the Crown keeps its own flag). v3.0 Pillar 3 Sky-Crate prizes
 * (`cape`, `hat`, `wings`) plus the Sanctuary Shop saving-goal wearables (`bow`, `scarf`, `mageHat`,
 * `auroraWings`). Always fully populated in state; `setWardrobe` accepts any subset.
 */
export interface WardrobeLook {
  cape: boolean;
  hat: boolean;
  wings: boolean;
  /** Berry-Pink Bow (shop id `berry_bow`). */
  bow: boolean;
  /** Snowflake Scarf (shop id `snowflake_scarf`). */
  scarf: boolean;
  /** Frost Mage Hat (shop id `frost_mage_hat`) — replaces the Star-Wizard Hat while both are on. */
  mageHat: boolean;
  /** Aurora Wings (shop id `aurora_wings`) — the worn wings, tinted with a slow aurora gradient. */
  auroraWings: boolean;
}

/** The Sanctuary Shop wearables (keys only appear in `wardrobeShown` while actually drawn). */
export type ShopWardrobePart = 'bow' | 'scarf' | 'mageHat' | 'auroraWings';

/**
 * Wearable parts actually drawn on the last update (QA + tests). The four original flags are always
 * present; a shop wearable's flag is present (`true`) only while it is drawn, so pre-shop snapshots
 * keep their exact shape.
 */
export interface WardrobeShown {
  crown: boolean;
  cape: boolean;
  hat: boolean;
  wings: boolean;
  bow?: boolean;
  scarf?: boolean;
  mageHat?: boolean;
  auroraWings?: boolean;
}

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

/**
 * Starlight Cape: a royal-purple mantle on the shoulders and two hinged panels (so it can sway
 * and stream), lined in deep violet, hemmed and scattered with star-gold.
 */
function buildCape(cube: Cube, mantle: THREE.Object3D, upper: THREE.Object3D, lower: THREE.Object3D): void {
  cube(mantle, P.capeRoyal, 0, 12.35, -0.2, 8.2, 0.9, 6.0);
  cube(mantle, P.capeGold, 0, 12.3, 3.0, 1.3, 1.3, 0.4); // star clasp at the collar
  cube(mantle, P.capeStar, 0, 12.3, 3.2, 0.6, 0.6, 0.3);
  cube(upper, P.capeRoyal, 0, -2.4, -0.2, 8.6, 5.0, 0.8);
  cube(upper, P.capeDeep, 0, -2.4, 0.3, 8.0, 4.6, 0.4);
  cube(upper, P.capeStar, -2.2, -1.6, -0.66, 1.0, 1.0, 0.2);
  cube(upper, P.capeStar, 1.9, -3.2, -0.66, 0.8, 0.8, 0.2);
  cube(lower, P.capeRoyal, 0, -2.2, -0.2, 9.6, 4.6, 0.8);
  cube(lower, P.capeDeep, 0, -2.2, 0.3, 9.0, 4.2, 0.4);
  cube(lower, P.capeGold, 0, -4.7, -0.2, 9.9, 0.8, 0.95); // star-gold hem
  cube(lower, P.capeStar, 0.3, -1.6, -0.66, 1.2, 1.2, 0.2);
  cube(lower, P.capeStar, -2.9, -3.0, -0.66, 0.7, 0.7, 0.2);
  cube(lower, P.capeStar, 3.1, -2.6, -0.66, 0.7, 0.7, 0.2);
}

/** Star-Wizard Hat: wide brim, gold band + star buckle, a bent lavender cone and a glowing star tip. */
function buildWizardHat(cube: Cube, hat: THREE.Object3D, star: THREE.Object3D): void {
  cube(hat, P.hatDeep, 0, 0.35, 0, 13.4, 0.7, 12.4);
  cube(hat, P.hatLavender, 0, 0.8, 0, 11, 0.5, 10);
  cube(hat, P.capeGold, 0, 1.5, 0, 8.4, 1.1, 7.8);
  cube(hat, P.capeStar, 0, 1.5, 3.95, 1.2, 1.2, 0.3);
  cube(hat, P.hatLavender, 0.2, 3.1, 0, 7.2, 2.2, 6.8);
  cube(hat, P.hatDeep, 0.6, 5.1, -0.1, 5.4, 2.0, 5.2);
  cube(hat, P.hatLavender, 1.3, 6.9, -0.2, 3.8, 1.8, 3.8);
  cube(hat, P.hatDeep, 2.3, 8.4, -0.3, 2.4, 1.5, 2.4);
  cube(star, P.hatStar, 0, 0, 0, 1.5, 1.5, 1.0);
  cube(star, P.hatStar, 0, 0, 0, 2.9, 0.6, 0.6);
  cube(star, P.hatStar, 0, 0, 0, 0.6, 2.9, 0.6);
}

/**
 * Berry-Pink Bow: a big bow clipped to the side of her hair above the right ear (pivot-local; the
 * loops spread front/back along z so it reads clearly from the front and in profile). Distinct from
 * her small lavender bow at the back.
 */
function buildBerryBow(cube: Cube, bow: THREE.Object3D): void {
  cube(bow, P.berryBow, 0, 0, 0, 1.4, 1.8, 1.8); // knot
  for (const side of [-1, 1]) {
    cube(bow, P.berryBow, 0, 0.1, side * 2.4, 1.2, 2.8, 3.0); // loop
    cube(bow, P.berryBowDeep, 0, 0, side * 1.3, 1.25, 1.5, 0.8); // pinched inner fold
    cube(bow, P.berryBowHi, 0.62, 0.6, side * 2.7, 0.2, 0.9, 1.2); // glossy highlight
    cube(bow, P.berryBowDeep, 0, -1.8, side * 0.8, 0.9, 2.0, 0.9); // ribbon tail
  }
}

/** Snowflake Scarf: an ice-blue wrap at the neck with a deeper stripe and white snowflake specks. */
function buildScarf(cube: Cube, scarf: THREE.Object3D, tail: THREE.Object3D): void {
  cube(scarf, P.scarfIce, 0, 12.0, 0, 7.4, 1.4, 5.8);
  cube(scarf, P.scarfDeep, 0, 12.45, 0, 7.5, 0.35, 5.9);
  cube(scarf, P.scarfFlake, -2.2, 11.85, 2.95, 0.6, 0.6, 0.2);
  cube(scarf, P.scarfFlake, 0.4, 12.0, 2.95, 0.45, 0.45, 0.2);
  cube(scarf, P.scarfFlake, -3.75, 12.0, 0.8, 0.2, 0.55, 0.55);
  cube(scarf, P.scarfFlake, 3.75, 11.9, -1.0, 0.2, 0.55, 0.55);
  // Hanging tail (its own pivot so it sways over her chest)
  cube(tail, P.scarfIce, 0, -2.0, 0.2, 1.8, 4.0, 0.7);
  cube(tail, P.scarfDeep, 0, -4.2, 0.2, 1.9, 0.5, 0.75); // fringe
  cube(tail, P.scarfFlake, 0, -1.6, 0.6, 0.55, 0.55, 0.2);
}

/** Frost Mage Hat: a wide frost-blue brim, pale band and a tall stacked cone, topped by an ice crystal. */
function buildMageHat(cube: Cube, hat: THREE.Object3D, tip: THREE.Object3D): void {
  cube(hat, P.mageDeep, 0, 0.35, 0, 12.6, 0.7, 11.6);
  cube(hat, P.mageBand, 0, 1.3, 0, 8.6, 1.0, 8.0);
  cube(hat, P.mageBlue, 0, 2.9, 0, 7.6, 2.2, 7.2);
  cube(hat, P.mageDeep, 0.2, 5.0, 0, 6.0, 2.2, 5.8);
  cube(hat, P.mageBlue, 0.4, 7.1, 0, 4.6, 2.2, 4.4);
  cube(hat, P.mageDeep, 0.6, 9.1, 0, 3.2, 2.0, 3.2);
  cube(hat, P.mageBlue, 0.8, 10.9, 0, 2.0, 1.8, 2.0);
  cube(hat, P.mageBand, -1.6, 3.2, 3.65, 0.7, 0.7, 0.2); // frost specks
  cube(hat, P.mageBand, 1.3, 5.6, 2.95, 0.6, 0.6, 0.2);
  cube(tip, P.mageCrystal, 0, 0, 0, 1.4, 2.6, 1.4);
  cube(tip, P.mageCrystal, 0, 0, 0, 2.4, 0.6, 0.6);
  cube(tip, P.mageCrystalCore, 0, 0, 0, 0.6, 0.6, 2.4);
}

/** First-person chibi sleeve + hand + glowing miniature Frostcrystal Lantern (lower-left). */
function buildFpLeftArm(cube: Cube, arm: THREE.Object3D): void {
  // Puffy pastel-pink sleeve + cuff + chibi forearm/hand reaching forward into the 88 deg FoV
  cube(arm, P.top, 0, -0.5, 2.2, 2.5, 2.6, 3.6);
  cube(arm, P.collar, 0, -0.5, 0.1, 2.3, 2.3, 0.8);
  cube(arm, P.skin, 0, -0.4, -1.3, 1.8, 1.8, 2.2);
  cube(arm, P.skin, 0.2, -0.2, -2.5, 2.0, 1.9, 1.4);
  // Miniature Frostcrystal Lantern held in left hand
  cube(arm, P.crownBand, 0.3, 1.0, -2.8, 1.1, 0.35, 1.1);
  cube(arm, P.crownPoint, 0.3, 1.75, -2.8, 0.35, 1.3, 0.35);
  cube(arm, P.crownBand, 0.3, 2.35, -2.8, 1.6, 0.45, 1.6);
  cube(arm, P.bowLavender, 0.3, 2.8, -2.8, 1.0, 0.55, 1.0);
  cube(arm, P.lanternGlow, 0.3, 1.15, -2.8, 1.3, 1.7, 1.3);
  cube(arm, P.crownBand, 0.3, 0.15, -2.8, 1.6, 0.4, 1.6);
}

/** First-person chibi sleeve + hand + glowing Crystal Pickaxe (lower-right, animated grip). */
function buildFpRightArm(cube: Cube, arm: THREE.Object3D): void {
  cube(arm, P.top, 0, -0.5, 2.2, 2.5, 2.6, 3.6);
  cube(arm, P.collar, 0, -0.5, 0.1, 2.3, 2.3, 0.8);
  cube(arm, P.skin, 0, -0.4, -1.3, 1.8, 1.8, 2.2);
  cube(arm, P.skin, -0.2, -0.2, -2.5, 2.0, 1.9, 1.4);
  buildPickaxe(cube, arm);
}

function buildPickaxe(cube: Cube, arm: THREE.Object3D): void {
  cube(arm, P.pickHandle, -0.35, -1.1, -2.7, 0.72, 2.2, 0.72);
  cube(arm, 0xffab2c, -0.35, -2.2, -2.7, 0.9, 0.5, 0.9);
  cube(arm, P.pickHandle, -0.35, 1.4, -2.9, 0.72, 3.4, 0.72);
  cube(arm, 0xffcb49, -0.35, 3.1, -3.0, 1.1, 0.9, 1.1);
  // Faceted amethyst + rose + ice-crystal curved twin pickaxe head
  cube(arm, P.pickCrystal, -0.35, 3.8, -3.0, 1.1, 1.1, 1.4);
  cube(arm, P.pickCrystal, -0.35, 3.55, -4.3, 0.95, 1.0, 1.5);
  cube(arm, P.pickRose, -0.35, 3.05, -5.5, 0.85, 0.9, 1.3);
  cube(arm, P.pickCrystalHi, -0.35, 2.45, -6.4, 0.7, 0.75, 1.0);
  cube(arm, P.pickCrystal, -0.35, 3.55, -1.7, 0.95, 1.0, 1.5);
  cube(arm, P.pickRose, -0.35, 3.05, -0.6, 0.85, 0.9, 1.3);
  cube(arm, P.pickCrystalHi, -0.35, 2.45, 0.25, 0.7, 0.75, 1.0);
}

/** One translucent glowing purple-pink Crystal Wing (11 closed voxel prism feathers, mirrored by side). */
function buildCrystalWing(cube: Cube, wing: THREE.Object3D, side: number): void {
  const s = side;
  // Golden-amethyst root clasp
  cube(wing, P.crownPoint, s * 1.1, 0.4, -0.25, 1.8, 1.6, 0.9);
  // Upper sweeping primary crystal plumes
  cube(wing, P.wingOuter, s * 3.6, 1.7, -0.45, 3.8, 2.5, 0.85);
  cube(wing, P.wingMid, s * 7.2, 3.2, -0.65, 4.2, 2.4, 0.8);
  cube(wing, P.wingTip, s * 10.8, 4.7, -0.85, 4.0, 2.0, 0.72);
  cube(wing, P.wingCyan, s * 13.8, 5.9, -0.95, 3.0, 1.5, 0.65);
  // Mid crystalline fan feathers
  cube(wing, P.wingMid, s * 4.8, 0.1, -0.55, 4.6, 2.2, 0.8);
  cube(wing, P.wingOuter, s * 8.9, 1.3, -0.75, 4.4, 2.0, 0.74);
  cube(wing, P.wingTip, s * 12.1, 2.2, -0.85, 3.0, 1.6, 0.65);
  // Lower scalloped butterfly-crystal lobe
  cube(wing, P.wingOuter, s * 3.4, -2.1, -0.45, 3.6, 2.6, 0.8);
  cube(wing, P.wingMid, s * 6.4, -3.3, -0.6, 3.4, 2.2, 0.72);
  cube(wing, P.wingTip, s * 8.8, -4.2, -0.75, 2.4, 1.6, 0.65);
}

/** One dynamic cube batch for the articulated avatar, six pairs of eyes and hearth, plus 1st-person body & Crystal Wings. */
export class CharacterBatch {
  readonly root = new THREE.Group();
  readonly mesh: THREE.InstancedMesh<THREE.BoxGeometry, THREE.MeshStandardMaterial>;
  /** 1st-person body viewmodel (bobbing sleeves/hands, Crystal Pickaxe, Frostcrystal Lantern, look-down gingham legs & sneakers). Strictly visible in explore-1p. */
  readonly firstPersonMesh: THREE.InstancedMesh<THREE.BoxGeometry, THREE.MeshStandardMaterial>;
  /** Translucent glowing purple-pink Crystal Wings unfolded when gliding in mid-air (1 FrontSide draw batch). */
  readonly wingsMesh: THREE.InstancedMesh<THREE.BoxGeometry, THREE.MeshStandardMaterial>;
  private limbs: THREE.Group[] = [];
  private boxes: CharacterBox[] = [];
  private held = new THREE.Group();
  private fpHeld = new THREE.Group();
  private heldIndex = 0;
  private fpHeldIndex = 0;
  private heldColor = new THREE.Color();
  private pickaxe = new THREE.Group();
  private crown = new THREE.Group();
  // v3.0 Pillar 3 Wearable Wardrobe: cape + hat live in this same shared instanced batch (0 new batches)
  private capeMantle = new THREE.Group();
  private cape = new THREE.Group();
  private capeLower = new THREE.Group();
  private hat = new THREE.Group();
  private hatStar = new THREE.Group();
  // Sanctuary Shop wearables: also boxes of the same shared batch (still 0 new batches)
  private berryBow = new THREE.Group();
  private scarf = new THREE.Group();
  private scarfTail = new THREE.Group();
  private mageHat = new THREE.Group();
  private mageTip = new THREE.Group();
  private wear = new Map<THREE.Object3D, keyof WardrobeLook>();
  private look: WardrobeLook = {
    cape: false, hat: false, wings: false, bow: false, scarf: false, mageHat: false, auroraWings: false,
  };
  private partyBuddy?: string;
  private iridescentWings = false;
  private readonly partyAccessories = new Map<THREE.Object3D, string>();
  private shown: WardrobeShown = { crown: false, cape: false, hat: false, wings: false };
  private capeSwing = 0;
  private wingTint = new THREE.Color();
  private hearth = new THREE.Group();
  // 1st-person viewmodel rigs (camera-space arms + world-space look-down legs)
  private fpCamRig = new THREE.Group();
  private fpLeftArm = new THREE.Group();
  private fpRightArm = new THREE.Group();
  private fpLegsRig = new THREE.Group();
  private fpLegs: THREE.Group[] = [];
  private fpBoxes: CharacterBox[] = [];
  // Crystal-Wing Glide rigs (attached behind Violet in 3P or framing periphery in 1P)
  private wingsRig = new THREE.Group();
  private wingL = new THREE.Group();
  private wingR = new THREE.Group();
  private wingBoxes: CharacterBox[] = [];
  private matrix = new THREE.Matrix4();
  private tmpForward = new THREE.Vector3();
  /** Violet's own boxes (head..crown), before the hearth and pet eyes. */
  readonly violetBoxCount: number;
  /** Count of camera-space arm/tool boxes in firstPersonMesh (followed by look-down leg boxes). */
  readonly firstPersonArmBoxCount: number;

  constructor(private pets: VoxelPetInstance[]) {
    const unit = VIOLET_AVATAR_UNIT;
    const makeCube = (target: CharacterBox[]): Cube => (pivot, color, x, y, z, w, h, d) => {
      const local = new THREE.Matrix4().makeScale(w * unit, h * unit, d * unit)
        .setPosition(x * unit, y * unit, z * unit);
      target.push({ pivot, local, color });
    };
    const cube = makeCube(this.boxes);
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
    // Wardrobe: Starlight Cape (shoulder mantle + two swaying panels) and the tilted Star-Wizard Hat
    body.add(this.capeMantle, this.cape, this.hat);
    this.cape.add(this.capeLower);
    this.cape.position.set(0, 12 * unit, -3 * unit);
    this.capeLower.position.set(0, -4.9 * unit, 0);
    buildCape(cube, this.capeMantle, this.cape, this.capeLower);
    this.hat.add(this.hatStar);
    this.hat.position.set(0, 22.3 * unit, -0.4 * unit);
    this.hat.rotation.set(-0.1, 0, -0.2);
    this.hatStar.position.set(3.3 * unit, 9.8 * unit, -0.3 * unit);
    buildWizardHat(cube, this.hat, this.hatStar);
    for (const pivot of [this.capeMantle, this.cape, this.capeLower]) this.wear.set(pivot, 'cape');
    for (const pivot of [this.hat, this.hatStar]) this.wear.set(pivot, 'hat');
    // Sanctuary Shop wearables: side Berry-Pink Bow, Snowflake Scarf (+ swaying tail), Frost Mage Hat
    body.add(this.berryBow, this.scarf, this.mageHat);
    this.berryBow.position.set(5.8 * unit, 20.4 * unit, 0.4 * unit);
    this.berryBow.rotation.set(0.35, 0, 0);
    buildBerryBow(cube, this.berryBow);
    this.scarf.add(this.scarfTail);
    this.scarfTail.position.set(2.0 * unit, 11.6 * unit, 2.8 * unit);
    buildScarf(cube, this.scarf, this.scarfTail);
    this.mageHat.add(this.mageTip);
    this.mageHat.position.set(0, 22.3 * unit, -0.4 * unit);
    this.mageHat.rotation.set(-0.08, 0, 0.12);
    this.mageTip.position.set(0.8 * unit, 12.6 * unit, 0);
    buildMageHat(cube, this.mageHat, this.mageTip);
    this.wear.set(this.berryBow, 'bow');
    for (const pivot of [this.scarf, this.scarfTail]) this.wear.set(pivot, 'scarf');
    for (const pivot of [this.mageHat, this.mageTip]) this.wear.set(pivot, 'mageHat');
    const hand = this.limbs[1];
    hand.add(this.pickaxe);
    buildPickaxe(cube,this.pickaxe);
    this.limbs[3].add(this.held);
    this.heldIndex = this.boxes.length;
    cube(this.held,0xa855f7,0,-6,2.6,3.6,3.6,3.6);
    this.violetBoxCount = this.boxes.length;
    this.hearth.position.copy(TERRACE_CENTER).add(new THREE.Vector3(0.65,0,1.4));
    cube(this.hearth,0x753b46,0,1,0, 4,2,4);
    cube(this.hearth,0xffbd38,0,4,0, 3,4,3);
    cube(this.hearth,0xffec9a,0,4,0, 2,3,3.2);
    cube(this.hearth,0x974358,0,6,0, 4,1,4);
    for (const pet of pets) {
      this.boxes.push(...collectEyes(pet));
      const accessory = new THREE.Group();
      pet.bodyPivot.add(accessory);
      this.partyAccessories.set(accessory, pet.id);
      const headY = pet.height / (pet.baseScale * unit);
      cube(accessory, 0xa730b2, 0, headY - 0.8, 0.55, 4.1, 0.65, 3.3);
      cube(accessory, 0xde55c0, 0, headY + 0.1, 0.55, 2.75, 1.2, 2.4);
      cube(accessory, 0xffd96c, 0, headY + 1.1, 0.55, 1.2, 0.9, 1.25);
      cube(accessory, 0xa730b2, 0, headY * 0.42, 1.3, 3.7, 0.7, 2.9);
      cube(accessory, 0xffd96c, -0.85, headY * 0.42 - 0.76, 2.8, 0.74, 1.25, 0.55);
    }
    const sharedGeo = new THREE.BoxGeometry();
    const sharedMat = new THREE.MeshStandardMaterial({ roughness: 0.68 });
    // A soft fill keeps the pastels legible on the shaded side of the aurora scene.
    sharedMat.onBeforeCompile = shader => {
      shader.fragmentShader = shader.fragmentShader.replace('#include <emissivemap_fragment>',
        '#include <emissivemap_fragment>\n totalEmissiveRadiance += diffuseColor.rgb * 0.55;');
    };
    this.mesh = new THREE.InstancedMesh(sharedGeo, sharedMat, this.boxes.length);
    this.mesh.name = 'violet-and-companions';
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = true;
    const color = new THREE.Color();
    this.boxes.forEach((b,i) => this.mesh.setColorAt(i, color.setHex(b.color)));

    // --- 1st-person body viewmodel (shares sharedMat -> 1 extra opaque batch!) ---
    const fpCube = makeCube(this.fpBoxes);
    this.fpCamRig.add(this.fpLeftArm, this.fpRightArm);
    buildFpLeftArm(fpCube, this.fpLeftArm);
    this.fpLeftArm.add(this.fpHeld);
    this.fpHeldIndex = this.fpBoxes.length;
    fpCube(this.fpHeld,0xa855f7,0.35,4.36,-2.85,3.4,3.4,3.4);
    buildFpRightArm(fpCube, this.fpRightArm);
    this.firstPersonArmBoxCount = this.fpBoxes.length;
    for (const side of [-1, 1]) {
      const leg = new THREE.Group();
      this.fpLegsRig.add(leg);
      this.fpLegs.push(leg);
      leg.position.set(side * 1.9 * unit, 7 * unit, 0);
      buildLeg(fpCube, leg);
    }
    this.firstPersonMesh = new THREE.InstancedMesh(sharedGeo, sharedMat, this.fpBoxes.length);
    this.firstPersonMesh.name = 'violet-first-person-body';
    this.firstPersonMesh.frustumCulled = false;
    this.firstPersonMesh.castShadow = false;
    this.firstPersonMesh.visible = false;
    this.firstPersonMesh.count = 0;
    this.fpBoxes.forEach((b, i) => this.firstPersonMesh.setColorAt(i, color.setHex(b.color)));

    // --- Translucent glowing purple-pink Crystal Wings (FrontSide closed voxel prisms -> 1 batch!) ---
    const wingCube = makeCube(this.wingBoxes);
    this.wingsRig.add(this.wingL, this.wingR);
    buildCrystalWing(wingCube, this.wingL, -1);
    buildCrystalWing(wingCube, this.wingR, 1);
    const wingMat = new THREE.MeshStandardMaterial({
      roughness: 0.16,
      metalness: 0.12,
      transparent: true,
      opacity: 0.84,
      depthWrite: false,
      side: THREE.FrontSide,
    });
    wingMat.onBeforeCompile = shader => {
      shader.fragmentShader = shader.fragmentShader.replace('#include <emissivemap_fragment>',
        '#include <emissivemap_fragment>\n totalEmissiveRadiance += diffuseColor.rgb * 0.92;');
    };
    this.wingsMesh = new THREE.InstancedMesh(sharedGeo, wingMat, this.wingBoxes.length);
    this.wingsMesh.name = 'violet-crystal-wings';
    this.wingsMesh.frustumCulled = false;
    this.wingsMesh.castShadow = false;
    this.wingsMesh.renderOrder = 3;
    this.wingsMesh.visible = false;
    this.wingsMesh.count = 0;
    this.wingBoxes.forEach((b, i) => this.wingsMesh.setColorAt(i, color.setHex(b.color)));
  }

  /** v3.0 Pillar 3 — put Sky-Crate cosmetics on / take them off (applied on the next update). */
  setWardrobe(look: Partial<WardrobeLook>): void {
    const hadWings = this.look.wings;
    const hadAurora = this.look.auroraWings;
    const next = { ...this.look };
    // Only known keys with real booleans are taken (older callers pass just { cape, hat, wings })
    for (const key of Object.keys(next) as (keyof WardrobeLook)[]) {
      if (typeof look[key] === 'boolean') next[key] = look[key] as boolean;
    }
    this.look = next;
    if ((hadWings && !this.look.wings) || (hadAurora && !this.look.auroraWings)) {
      // Hand the shimmer back: glide-only wings keep their plain sculpted colours
      const color = new THREE.Color();
      this.wingBoxes.forEach((b, i) => this.wingsMesh.setColorAt(i, color.setHex(b.color)));
      if (this.wingsMesh.instanceColor) this.wingsMesh.instanceColor.needsUpdate = true;
    }
  }

  setWonders(partyBuddy: string | undefined, iridescentWings: boolean): void {
    this.partyBuddy = partyBuddy;
    if (this.iridescentWings && !iridescentWings) {
      this.wingBoxes.forEach((b, i) => this.wingsMesh.setColorAt(i, this.wingTint.setHex(b.color)));
      if (this.wingsMesh.instanceColor) this.wingsMesh.instanceColor.needsUpdate = true;
    }
    this.iridescentWings = iridescentWings;
  }

  get wardrobe(): Readonly<WardrobeLook> {
    return this.look;
  }

  /** Which wearables were really drawn on the last update. */
  get wardrobeShown(): Readonly<WardrobeShown> {
    return this.shown;
  }

  update(
    walker: Walker,
    t: number,
    first: boolean,
    crowned: boolean,
    home: boolean,
    building: boolean,
    camera?: THREE.Camera,
    swing = 0,
    equipped = false,
    heldColor?: number,
    placing = 0,
  ): void {
    const unit = VIOLET_AVATAR_UNIT;
    const walkBob = walker.moving && !walker.lift ? Math.abs(Math.sin(t * 11)) * 0.07 : 0;
    const wingOpen = walker.wingOpen ?? 0;
    const gliding = Boolean(walker.gliding);
    this.root.position.copy(walker.position);
    this.root.position.y += walker.lift + walkBob;
    this.root.rotation.y = building ? 0.38 : walker.heading;
    this.root.rotation.x = !building && wingOpen > 0.02 ? wingOpen * 0.2 : 0;
    if (building) this.root.position.copy(TERRACE_CENTER).add(new THREE.Vector3(-3.7,0,0));
    this.limbs.forEach((limb,i) => {
      if (wingOpen > 0.05 && !building) {
        // Joyful buoyant glide pose: arms sweep slightly wide, legs trail softly behind
        limb.rotation.x = i % 2 === 0 ? -0.35 * wingOpen + Math.sin(t * 6 + i) * 0.06 : -0.25 * wingOpen;
        if (i % 2) limb.rotation.z = (i === 1 ? -1 : 1) * (0.45 + 0.55 * wingOpen);
      } else {
        limb.rotation.x = (walker.moving ? Math.sin(t*11)*0.48 : 0) * ([1,-1,-1,1][i]);
        if (i%2) limb.rotation.z = (i===1 ? -1 : 1) * (walker.lift ? 1.3 : 0.1);
      }
    });
    // Fast downswing, longer recovery. Keep the grip fixed in the swinging hand.
    const strike = Math.sin(Math.PI*Math.pow(1-swing,0.57));
    if (equipped) {
      const arm = this.limbs[1];
      arm.rotation.x = -1.32 + strike*0.62;
      arm.rotation.z = -0.63;
      // Keep the head outside the hair silhouette, then bring the tip forward at contact.
      this.pickaxe.rotation.set(1.42 + strike*0.66,0,0.54);
      this.pickaxe.scale.setScalar(1.35);
      this.pickaxe.position.set(0.35,0.2,2.7).multiplyScalar(1.35).applyQuaternion(this.pickaxe.quaternion);
      this.pickaxe.position.y -= 5.4;
      this.pickaxe.position.multiplyScalar(unit);
    }
    const reach = Math.sin(placing * Math.PI);
    if (heldColor !== undefined) {
      this.heldColor.setHex(heldColor);
      this.mesh.setColorAt(this.heldIndex,this.heldColor);
      this.firstPersonMesh.setColorAt(this.fpHeldIndex,this.heldColor);
      this.mesh.instanceColor!.needsUpdate = this.firstPersonMesh.instanceColor!.needsUpdate = true;
      this.limbs[3].rotation.x = -0.72 - 0.58*reach;
    }
    // Wardrobe motion: the cape trails behind a walk, billows on a jump and streams out on a glide;
    // the wizard hat rides a little higher over the Crown and its star tip twinkles.
    const look = this.look;
    if (look.cape) {
      const goal = building ? 0.1 : gliding || wingOpen > 0.3 ? 1.05 : walker.lift > 0 ? 0.78 : walker.moving ? 0.42 : 0.1;
      this.capeSwing += (goal - this.capeSwing) * 0.2;
      const flap = walker.moving || walker.lift > 0 ? Math.sin(t * 11) * 0.09 : Math.sin(t * 1.7) * 0.025;
      this.cape.rotation.x = this.capeSwing + flap;
      this.capeLower.rotation.x = this.capeSwing * 0.45 + Math.sin(t * 11 - 1.1) * (walker.moving ? 0.12 : 0.02);
    }
    if (look.hat) {
      this.hat.position.y = (crowned ? 23.5 : 22.3) * unit;
      this.hat.rotation.z = -0.2 + (walker.moving ? Math.sin(t * 11) * 0.025 : 0);
      this.hatStar.rotation.z = t * 1.6;
      this.hatStar.scale.setScalar(1 + 0.22 * Math.sin(t * 5.2));
    }
    // The Frost Mage Hat wins over the Star-Wizard Hat when both are switched on
    const showHat = look.hat && !look.mageHat;
    if (look.mageHat) {
      this.mageHat.position.y = (crowned ? 23.5 : 22.3) * unit;
      this.mageHat.rotation.z = 0.12 + (walker.moving ? Math.sin(t * 11 + 0.6) * 0.025 : 0);
      this.mageTip.rotation.y = t * 1.2;
      this.mageTip.scale.setScalar(1 + 0.18 * Math.sin(t * 4.4));
    }
    if (look.scarf) {
      // The scarf tail swings with her stride and lifts back on a jump or glide
      const lift = gliding || wingOpen > 0.3 ? 0.55 : walker.lift > 0 ? 0.35 : 0;
      this.scarfTail.rotation.x = lift + (walker.moving ? Math.sin(t * 11 + 0.4) * 0.16 : Math.sin(t * 1.9) * 0.03);
      this.scarfTail.rotation.z = walker.moving ? Math.sin(t * 5.5) * 0.08 : 0;
    }
    if (look.bow) this.berryBow.rotation.z = walker.moving ? Math.sin(t * 11) * 0.04 : 0;
    this.shown.crown = crowned && !first;
    this.shown.cape = look.cape && !first;
    this.shown.hat = showHat && !first;
    this.setShopShown('bow', look.bow && !first);
    this.setShopShown('scarf', look.scarf && !first);
    this.setShopShown('mageHat', look.mageHat && !first);
    this.root.updateMatrixWorld();
    this.hearth.updateMatrixWorld();
    for (const pet of this.pets) if (pet.root.visible) pet.root.updateMatrixWorld();
    this.boxes.forEach(({pivot,local}, i) => {
      let parent = pivot;
      while (parent.parent && !(parent.parent as THREE.Scene).isScene) parent = parent.parent;
      const worn = this.wear.get(pivot);
      const accessory = this.partyAccessories.get(pivot);
      if ((pivot === this.held && heldColor === undefined) || (pivot === this.pickaxe && !equipped) || !parent.visible || (parent === this.root && (first || (pivot === this.crown && !crowned))) ||
          (worn !== undefined && (worn === 'hat' ? !showHat : !look[worn])) ||
          (accessory !== undefined && accessory !== this.partyBuddy) ||
          (parent === this.hearth && !home)) this.matrix.makeScale(0,0,0);
      else this.matrix.multiplyMatrices(pivot.matrixWorld,local);
      this.mesh.setMatrixAt(i,this.matrix);
    });
    this.mesh.instanceMatrix.needsUpdate = true;

    // --- Update 1st-person body viewmodel (strictly visible in explore-1p!) ---
    if (first && !building) {
      this.firstPersonMesh.visible = true;
      this.firstPersonMesh.count = this.fpBoxes.length;
      if (camera) {
        camera.updateMatrixWorld();
        this.fpCamRig.position.copy(camera.position);
        this.fpCamRig.quaternion.copy(camera.quaternion);
        camera.getWorldDirection(this.tmpForward);
      } else {
        this.fpCamRig.position.set(walker.position.x, walker.position.y + walker.lift + 1.39, walker.position.z);
        this.fpCamRig.rotation.set(0, walker.heading + Math.PI, 0);
        this.tmpForward.set(Math.sin(walker.heading), 0, Math.cos(walker.heading));
      }
      const stride = walker.moving && !walker.lift ? Math.sin(t * 11) : 0;
      const idleBreathe = Math.sin(t * 2.2) * 0.008;
      const jumpDip = walker.lift > 0 ? THREE.MathUtils.clamp(-walker.velocity * 0.012, -0.06, 0.05) : 0;
      const glideLift = wingOpen * 0.04;
      // Lower-left sleeve + Frostcrystal Lantern
      this.fpLeftArm.position.set(
        -0.44 + reach*0.16 - Math.abs(stride) * 0.015,
        -0.37 + stride * 0.028 + idleBreathe + jumpDip + glideLift,
        -0.48 - reach*0.14 + stride * 0.025,
      );
      this.fpLeftArm.rotation.set(0.24 + stride * 0.09, 0.26, -0.14 - wingOpen * 0.14);
      this.fpLeftArm.scale.setScalar(0.68);
      // Lower-right sleeve + glowing Crystal Pickaxe (animated grip)
      this.fpRightArm.position.set(
        0.46 + Math.abs(stride) * 0.015 - 0.24*strike,
        -0.38 + strike*0.19 - stride * 0.03 + idleBreathe + jumpDip + glideLift,
        -0.50 - strike*0.09 - stride * 0.025,
      );
      this.fpRightArm.rotation.set(0.18 - stride * 0.12 - strike*0.62, 0.26 + strike*0.47, 0.16 + wingOpen * 0.14 + strike*0.58);
      this.fpRightArm.scale.setScalar(0.68);

      // World-space lavender gingham pants & purple-pink sneakers stepping right beneath the camera
      const flatLen = Math.hypot(this.tmpForward.x, this.tmpForward.z);
      const bodyYaw = flatLen > 0.001 ? Math.atan2(this.tmpForward.x, this.tmpForward.z) : walker.heading;
      const backStep = 0.05;
      this.fpLegsRig.position.set(
        walker.position.x - (flatLen > 0.001 ? (this.tmpForward.x / flatLen) * backStep : 0),
        walker.position.y + walker.lift + walkBob,
        walker.position.z - (flatLen > 0.001 ? (this.tmpForward.z / flatLen) * backStep : 0),
      );
      this.fpLegsRig.rotation.set(0, bodyYaw, 0);
      this.fpLegs.forEach((leg, idx) => {
        if (wingOpen > 0.05) {
          leg.rotation.x = -0.32 * wingOpen;
        } else {
          leg.rotation.x = (walker.moving ? Math.sin(t * 11) * 0.48 : 0) * (idx === 0 ? 1 : -1);
        }
      });

      this.fpCamRig.updateMatrixWorld(true);
      this.fpLegsRig.updateMatrixWorld(true);
      this.fpBoxes.forEach(({ pivot, local }, i) => {
        if (pivot === this.fpHeld && heldColor === undefined) this.matrix.makeScale(0,0,0);
        else this.matrix.multiplyMatrices(pivot.matrixWorld, local);
        this.firstPersonMesh.setMatrixAt(i, this.matrix);
      });
      this.firstPersonMesh.instanceMatrix.needsUpdate = true;
    } else {
      this.firstPersonMesh.visible = false;
      this.firstPersonMesh.count = 0;
    }

    // --- Update translucent glowing purple-pink Crystal Wings ---
    // Wardrobe Crystal Wings are always worn (half-folded, shimmering) and flare wider on a glide;
    // without the cosmetic they only unfold in mid-air, exactly as before.
    const wornWings = look.wings || look.auroraWings || this.iridescentWings;
    const firstPersonView = first && !building;
    if (wornWings ? !first || firstPersonView : wingOpen > 0.01 && !building) {
      this.wingsMesh.visible = true;
      this.wingsMesh.count = this.wingBoxes.length;
      const resting = wornWings && wingOpen <= 0.42;
      const open = wornWings ? Math.max(wingOpen, firstPersonView ? 0.3 : 0.42) : wingOpen;
      const flare = wornWings ? 1 + 0.14 * wingOpen : 1;
      const flutter = resting
        ? Math.sin(t * 2.4) * 0.05
        : Math.sin(t * (gliding ? 7.8 : 5.2)) * (gliding ? 0.14 : 0.06);
      if (firstPersonView) {
        // 1st-person: glowing crystal wingtips framing the left/right periphery of the 88 deg FoV
        this.wingsRig.position.copy(this.fpCamRig.position);
        this.wingsRig.quaternion.copy(this.fpCamRig.quaternion);
        const tuck = resting ? 0.07 : 0;
        this.wingL.position.set(-0.56 - tuck, 0.14 - tuck * 2, -0.44);
        this.wingR.position.set(0.56 + tuck, 0.14 - tuck * 2, -0.44);
        this.wingL.rotation.set(0.08, -(0.45 + flutter), -0.14);
        this.wingR.rotation.set(0.08, 0.45 + flutter, 0.14);
        const s = 0.56 * open * flare;
        this.wingL.scale.setScalar(s);
        this.wingR.scale.setScalar(s);
      } else {
        // 3rd-person: full luminous purple-pink Crystal Wings sweeping backward & upward from Violet's shoulders!
        this.wingsRig.position.copy(this.root.position);
        this.wingsRig.rotation.copy(this.root.rotation);
        this.wingL.position.set(-1.3 * unit, 10.6 * unit, -2.9 * unit);
        this.wingR.position.set(1.3 * unit, 10.6 * unit, -2.9 * unit);
        const sweep = (0.24 + (1 - open) * 0.92) / flare;
        this.wingL.rotation.set(0.1, -(sweep + flutter), -(0.12 * open + flutter * 0.35));
        this.wingR.rotation.set(0.1, sweep + flutter, 0.12 * open + flutter * 0.35);
        const s = (0.32 + 0.92 * open) * flare;
        this.wingL.scale.set(s, s, s);
        this.wingR.scale.set(s, s, s);
      }
      this.wingsRig.updateMatrixWorld(true);
      this.wingBoxes.forEach(({ pivot, local, color }, i) => {
        this.matrix.multiplyMatrices(pivot.matrixWorld, local);
        this.wingsMesh.setMatrixAt(i, this.matrix);
        // Aurora Wings: a slow teal → green → violet → pink gradient drifts along each wing
        if (look.auroraWings) {
          const feather = i % (this.wingBoxes.length / 2);
          auroraWingColor(t * 0.09 + feather * 0.07, this.wingTint);
          this.wingsMesh.setColorAt(i, this.wingTint.lerp(WING_SHIMMER, 0.12 * (0.5 + 0.5 * Math.sin(t * 2.6 + feather))));
        } else if (this.iridescentWings) {
          // A slow violet-pink shimmer runs along the worn wings
          const hue = (t * 0.17 + (i % (this.wingBoxes.length / 2)) * 0.043) % 1;
          this.wingsMesh.setColorAt(i, this.wingTint.setHSL(hue, 0.82, 0.72));
        } else if (wornWings) {
          const glint = 0.5 + 0.5 * Math.sin(t * 3 + i * 0.9);
          this.wingsMesh.setColorAt(i, this.wingTint.setHex(color).lerp(WING_SHIMMER, 0.22 * glint));
        }
      });
      this.wingsMesh.instanceMatrix.needsUpdate = true;
      if (wornWings && this.wingsMesh.instanceColor) this.wingsMesh.instanceColor.needsUpdate = true;
    } else {
      this.wingsMesh.visible = false;
      this.wingsMesh.count = 0;
    }
    this.shown.wings = this.wingsMesh.visible;
    this.setShopShown('auroraWings', look.auroraWings && this.wingsMesh.visible);
  }

  /** Shop wearable flags only exist in `wardrobeShown` while drawn (pre-shop snapshots keep their shape). */
  private setShopShown(part: ShopWardrobePart, drawn: boolean): void {
    if (drawn) this.shown[part] = true;
    else delete this.shown[part];
  }
}
