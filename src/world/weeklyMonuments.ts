import type { Camera } from 'three';
import type { ShopCompanionId, ShopDecorId } from '../state/storage';
import { MONUMENT_LIBRARY } from '../weeks/monuments';
import type { MonumentId } from '../weeks/types';

/**
 * Weekly Monuments — the bespoke centerpiece Violet grows on Central Sanctuary Plaza (Stage 0 → 4),
 * plus the small sculpts of the weekly economy around it: Trophy Walk pedestals, biome treasure
 * chests, shore gates, ring-link lantern runners, shop decor and shop companions.
 *
 * Pure immediate-mode sculpts: every piece is written into the shared instanced voxel + glow pools
 * (the "pen", implemented by MeadowBatch), so nothing here adds a draw batch. Box and glow counts
 * never depend on `t`, only on stage / options, so budgets are easy to prove in tests.
 */

const TAU = Math.PI * 2;
const QUARTER = Math.PI / 4;

/** The drawing surface a sculpt needs — implemented by the shared MeadowBatch pools. */
export interface MonumentPen {
  box(hex: number, x: number, y: number, z: number, w: number, h?: number, d?: number, roll?: number, yaw?: number, light?: number): void;
  glow(color: number, x: number, y: number, z: number, size: number, camera: Camera): void;
  beam(color: number, x: number, y: number, z: number, width: number, height: number, camera: Camera): void;
}

export interface RecordedBox { hex: number; x: number; y: number; z: number; w: number; h: number; d: number; roll: number; yaw: number; light: number }
export interface RecordedGlow { color: number; x: number; y: number; z: number; size: number }
export interface RecordedBeam { color: number; x: number; y: number; z: number; width: number; height: number }

/** A pen that just remembers what was drawn (tests, budgets, signatures). */
export interface RecordingPen extends MonumentPen {
  boxes: RecordedBox[];
  glows: RecordedGlow[];
  beams: RecordedBeam[];
}

export function createRecordingPen(): RecordingPen {
  const pen: RecordingPen = {
    boxes: [],
    glows: [],
    beams: [],
    box(hex, x, y, z, w, h = w, d = w, roll = 0, yaw = 0, light = 1) {
      pen.boxes.push({ hex, x, y, z, w, h, d, roll, yaw, light });
    },
    glow(color, x, y, z, size) {
      pen.glows.push({ color, x, y, z, size });
    },
    beam(color, x, y, z, width, height) {
      pen.beams.push({ color, x, y, z, width, height });
    },
  };
  return pen;
}

export interface Site { x: number; y: number; z: number }

/** Plinth radius (world units): nothing of a monument reaches past this. */
export const MONUMENT_FOOTPRINT_RADIUS = 2.0;
export const MONUMENT_BOX_BUDGET = 260;
export const MONUMENT_GLOW_BUDGET = 24;

/* ───────────────────────────── palettes ───────────────────────────── */

const STONE = 0x8b87a3;
const STONE_CAP = 0xb9b5d0;
const CLAIM_GOLD = 0xffd56b;

export const HEART_TREE_PALETTE = {
  seed: 0xe9d5ff,
  seedTip: 0xfdf4ff,
  seedGlow: 0xc084fc,
  amethyst: 0x9b6bd6,
  amethystDeep: 0x6d3fb0,
  amethystLight: 0xc4a1f0,
  frost: 0xeef6ff,
  ice: 0xbfe3ff,
  roseBud: 0xf9a8d4,
  roseDeep: 0xf472b6,
  canopy: 0xd8c7ff,
  canopyIce: 0xc7d8ff,
  canopyHi: 0xf1eaff,
  canopyGlow: 0xd8b4fe,
  /** Prismatic aurora bands the Finale canopy cycles through. */
  aurora: [0xf0abfc, 0x7dd3fc, 0xa7f3d0, 0xfde68a, 0xf9a8d4, 0xc4b5fd] as readonly number[],
  heartGold: 0xffcf4a,
  heartCore: 0xfff1b8,
  stem: 0x7fd6a6,
  flowerPetals: [0xf9a8d4, 0xfde68a, 0x7dd3fc, 0xc4b5fd, 0xa7f3d0] as readonly number[],
  flowerCore: 0xfff3b3,
  auraBeam: 0xc084fc,
} as const;

export const SNOWMAN_PALETTE = {
  snow: 0xf8fbff,
  snowTop: 0xffffff,
  snowShade: 0xdfe9f7,
  snowBlue: 0xcfe0f5,
  coal: 0x2b2838,
  coalGlint: 0x5a5670,
  shovelHandle: 0x9c6b43,
  shovelBlade: 0x8fb7d9,
  shovelMetal: 0xc9d6e6,
  scarf: 0xe75ea8,
  scarfStripe: 0x9b5de5,
  carrot: 0xff8a3d,
  carrotTip: 0xf26b1d,
  twig: 0x6b4a2f,
  blush: 0xffb3d1,
  hat: 0x7c4dcc,
  hatHi: 0x9d72e6,
  starBand: 0xffd54a,
  star: 0xfff0a0,
  staff: 0x7a5232,
  lanternFrame: 0xd4a84a,
  lanternGlow: 0xffe9a0,
  /** Snow-sparkle aura motes (pastel glitter). */
  sparkles: [0xffffff, 0xe0f0ff, 0xd4c4ff, 0xffc2e2, 0xfff1b0] as readonly number[],
  auraBeam: 0x93c5fd,
} as const;

/** One accent per biome island 1..5 (treasure chest crystal + beam). */
export const BIOME_TREASURE_ACCENTS = [0xff8fc8, 0x7fd8ff, 0x8ef0b8, 0xffd45e, 0xb98bff] as const;

/* ───────────────────────────── helpers ───────────────────────────── */

const clamp01 = (v: number): number => (Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0);

function mixHex(a: number, b: number, f: number): number {
  const ch = (s: number): number => {
    const ca = (a >> s) & 255, cb = (b >> s) & 255;
    return Math.round(ca + (cb - ca) * f) & 255;
  };
  return (ch(16) << 16) | (ch(8) << 8) | ch(0);
}

/** Smoothly cycling prismatic colour along the aurora bands. */
function auroraAt(phase: number): number {
  const a = HEART_TREE_PALETTE.aurora, n = a.length;
  const p = ((phase % n) + n) % n, i = Math.floor(p);
  return mixHex(a[i], a[(i + 1) % n], p - i);
}

/**
 * A local drawing frame: offsets are rotated by the object's yaw about its origin (like
 * skyCrates' `part()`), scaled, and every light value is multiplied (flash).
 */
interface Frame {
  at(ox: number, oy: number, oz: number): { x: number; y: number; z: number };
  part(hex: number, ox: number, oy: number, oz: number, w: number, h?: number, d?: number, light?: number, roll?: number, yaw?: number): void;
  /** A box stretched from point a to point b (branches, twigs, handles). */
  seg(hex: number, ax: number, ay: number, az: number, bx: number, by: number, bz: number, thick: number, light?: number): void;
  glow(color: number, ox: number, oy: number, oz: number, size: number): void;
  beam(color: number, ox: number, oy: number, oz: number, width: number, height: number): void;
  child(ox: number, oy: number, oz: number, yaw: number, scale?: number): Frame;
}

function frame(pen: MonumentPen, camera: Camera, x: number, y: number, z: number, yaw = 0, scale = 1, lightMul = 1): Frame {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  const at = (ox: number, oy: number, oz: number) => ({
    x: x + (ox * c + oz * s) * scale,
    y: y + oy * scale,
    z: z + (oz * c - ox * s) * scale,
  });
  const f: Frame = {
    at,
    part(hex, ox, oy, oz, w, h = w, d = w, light = 1, roll = 0, py = 0) {
      const p = at(ox, oy, oz);
      pen.box(hex, p.x, p.y, p.z, w * scale, h * scale, d * scale, roll, yaw + py, light * lightMul);
    },
    seg(hex, ax, ay, az, bx, by, bz, thick, light = 1) {
      const dx = bx - ax, dy = by - ay, dz = bz - az;
      const flat = Math.hypot(dx, dz), len = Math.hypot(flat, dy);
      f.part(hex, (ax + bx) / 2, (ay + by) / 2, (az + bz) / 2, len + thick * 0.3, thick, thick, light, Math.atan2(dy, flat), Math.atan2(-dz, dx));
    },
    glow(color, ox, oy, oz, size) {
      const p = at(ox, oy, oz);
      pen.glow(color, p.x, p.y, p.z, size * scale, camera);
    },
    beam(color, ox, oy, oz, width, height) {
      const p = at(ox, oy, oz);
      pen.beam(color, p.x, p.y, p.z, width * scale, height * scale, camera);
    },
    child(ox, oy, oz, cyaw, cscale = 1) {
      const p = at(ox, oy, oz);
      return frame(pen, camera, p.x, p.y, p.z, yaw + cyaw, scale * cscale, lightMul);
    },
  };
  return f;
}

/* ───────────────────────────── monuments ───────────────────────────── */

const PLINTH_TOP = 0.42;
/** Monuments face the plaza, which lies to the west (-x) of the site. */
const FRONT_YAW = -Math.PI / 2;

/** The only shared piece: a low, round-ish stone plinth (~3.6u) from four yawed slabs + cap. */
function drawPlinth(f: Frame): void {
  for (let k = 0; k < 4; k++) f.part(STONE, 0, 0.14, 0, 3.6, 0.28, 1.5, 1, 0, k * QUARTER);
  for (let k = 0; k < 4; k++) f.part(STONE_CAP, 0, 0.35, 0, 3.2, 0.14, 1.32, 1, 0, k * QUARTER);
}

function sculptHeartTree(f: Frame, stage: number, t: number): void {
  const H = HEART_TREE_PALETTE, P = PLINTH_TOP;
  const finale = stage >= 4;
  const pulse = 0.5 + 0.5 * Math.sin(t * 2.4);

  // Stage 0 — amethyst inlay star with a glowing crystal seed (the clue)
  f.part(H.amethystDeep, 0, P + 0.025, 0, 1.1, 0.05, 1.1, 1, 0, 0);
  f.part(H.amethystDeep, 0, P + 0.025, 0, 1.1, 0.05, 1.1, 1, 0, QUARTER);
  f.part(H.seed, 0, P + 0.3, 0, 0.26, 0.26, 0.26, 1.5 + 0.9 * pulse, QUARTER, QUARTER);
  f.part(H.seedTip, 0, P + 0.52, 0, 0.09, 0.16, 0.09, 2.2, 0, QUARTER);
  f.part(H.amethystLight, 0.18, P + 0.1, 0.06, 0.08, 0.15, 0.08, 1.5, -0.45);
  f.part(H.amethystLight, -0.15, P + 0.09, -0.1, 0.07, 0.12, 0.07, 1.5, 0.45, 0.8);
  f.glow(H.seedGlow, 0, P + 0.35, 0, stage === 0 ? 0.9 + 0.6 * pulse : 0.8 + 0.2 * pulse);
  if (stage < 1) return;

  // Stage 1 — six faceted amethyst roots and a short trunk
  for (let i = 0; i < 6; i++) {
    const b = (i * TAU) / 6 + 0.25, cb = Math.cos(b), sb = Math.sin(b);
    f.seg(H.amethystDeep, cb * 0.2, P + 0.16, sb * 0.2, cb * 0.95, P + 0.08, sb * 0.95, 0.22);
    f.seg(H.amethyst, cb * 0.95, P + 0.08, sb * 0.95, cb * 1.4, P + 0.05, sb * 1.4, 0.14);
    f.part(H.amethystLight, cb * 1.48, P + 0.08, sb * 1.48, 0.12, 0.12, 0.12, 1.6, QUARTER, -b);
  }
  const trunk: [number, number, number][] = [[0, 0.5, 0.62], [0.5, 1.0, 0.54], [1.0, 1.45, 0.47]];
  trunk.forEach(([a, b, w], k) => f.part(k % 2 ? H.amethyst : H.amethystDeep, 0, P + (a + b) / 2, 0, w, b - a + 0.02, w, 1, 0, k * 0.4));
  for (let k = 0; k < 3; k++) {
    const b = (k * TAU) / 3 + 0.5;
    f.part(H.amethystLight, Math.cos(b) * 0.27, P + 0.35 + k * 0.38, Math.sin(b) * 0.27, 0.14, 0.14, 0.14, 1.5, QUARTER, -b);
  }
  if (stage < 2) return;

  // Stage 2 — taller trunk, frost collars, five frosted branches tipped with rose-quartz buds
  const upper: [number, number, number][] = [[1.45, 1.95, 0.4], [1.95, 2.45, 0.33]];
  upper.forEach(([a, b, w], k) => f.part(k ? H.amethystDeep : H.amethyst, 0, P + (a + b) / 2, 0, w, b - a + 0.02, w, 1, 0, 1.2 + k * 0.4));
  for (const [yy, w] of [[1.0, 0.6], [1.45, 0.52], [1.95, 0.45]]) f.part(H.frost, 0, P + yy, 0, w, 0.06, w, 1.15, 0, QUARTER);
  for (let j = 0; j < 5; j++) {
    const b = (j * TAU) / 5 + 0.6, cb = Math.cos(b), sb = Math.sin(b);
    const h0 = P + 1.6 + 0.18 * j;
    const r1 = 0.75 * Math.cos(0.55), y1 = h0 + 0.75 * Math.sin(0.55);
    const r2 = r1 + 0.55 * Math.cos(0.95), y2 = y1 + 0.55 * Math.sin(0.95);
    f.seg(H.frost, cb * 0.15, h0, sb * 0.15, cb * r1, y1, sb * r1, 0.16, 1.1);
    f.seg(H.ice, cb * r1, y1, sb * r1, cb * r2, y2, sb * r2, 0.12, 1.15);
    const bt = b + 0.6, rm = r1 * 0.6, ym = h0 + (y1 - h0) * 0.6;
    f.seg(H.frost, cb * rm, ym, sb * rm, Math.cos(bt) * (rm + 0.3), ym + 0.28, Math.sin(bt) * (rm + 0.3), 0.07, 1.2);
    const bud = 1.2 + 0.25 * Math.sin(t * 1.8 + j);
    f.part(H.roseBud, cb * r2, y2 + 0.06, sb * r2, 0.17, 0.17, 0.17, bud, QUARTER, -b);
    f.part(H.roseDeep, cb * r2, y2 + 0.17, sb * r2, 0.08, 0.1, 0.08, bud + 0.3, 0, -b);
  }
  if (stage < 3) return;

  // Stage 3 — luminous lavender-ice canopy (Stage 4 turns it into cycling aurora bands)
  const C = P + 3.2;
  const lit = finale ? 1.55 : 1.2;
  const tint = (layer: number, k: number, base: number): number => (finale ? auroraAt(layer * 0.9 + k * 0.35 + t * 0.8) : base);
  const ring = (n: number, r: number, y: number, w: number, h: number, base: number, layer: number, off: number): void => {
    for (let k = 0; k < n; k++) {
      const b = (k * TAU) / n + off;
      f.part(tint(layer, k, base), Math.cos(b) * r, y, Math.sin(b) * r, w, h, w, lit + 0.08 * Math.sin(t * 1.3 + k + layer), 0, -b);
    }
  };
  ring(6, 1.05, C - 0.25, 0.75, 0.5, H.canopyIce, 0, 0.3);
  f.part(tint(1, 9, H.canopy), 0, C + 0.35, 0, 1.5, 1.0, 1.5, lit, 0, QUARTER);
  ring(8, 1.0, C + 0.2, 0.95, 0.7, H.canopy, 1, 0);
  ring(6, 0.65, C + 0.75, 0.9, 0.65, H.canopyHi, 2, 0.5);
  ring(3, 0.3, C + 1.2, 0.75, 0.55, H.canopy, 3, 0.2);
  f.part(tint(4, 0, H.canopyHi), 0, C + 1.6, 0, 0.55, 0.55, 0.55, lit + 0.1, 0, QUARTER);
  for (let k = 0; k < 6; k++) {
    const b = (k * TAU) / 6 + 0.3;
    f.part(H.ice, Math.cos(b) * 1.25, C - 0.62, Math.sin(b) * 1.25, 0.08, 0.36, 0.08, 1.4); // icicles
  }
  for (let k = 0; k < 6; k++) {
    const b = (k * TAU) / 6 + 0.1, tw = Math.max(0, Math.sin(t * 3.1 + k * 1.9));
    f.part(0xffffff, Math.cos(b) * 1.4, C + 0.1 + (k % 3) * 0.5, Math.sin(b) * 1.4, 0.07, 0.07, 0.07, 1.5 + 1.5 * tw, QUARTER, -b);
  }
  f.glow(finale ? auroraAt(t * 0.6) : H.canopyGlow, 0, C + 0.5, 0, finale ? 4.2 : 3.2);
  if (!finale) return;

  // Stage 4 — Thursday Finale: aurora streamers ...
  for (let k = 0; k < 6; k++) {
    const b = (k * TAU) / 6 + 0.15;
    for (let m = 0; m < 3; m++) {
      const sway = Math.sin(t * 1.4 + k + m * 0.7) * 0.18;
      const r = 1.45 + m * 0.12, y = C + 0.55 + m * 0.42;
      f.part(auroraAt(k * 0.8 + m * 0.5 + t * 1.1), Math.cos(b) * r, y, Math.sin(b) * r, 0.34, 0.46, 0.06, 1.9, sway, Math.PI / 2 - b);
    }
  }
  // ... a hovering, spinning golden heart-crystal ...
  const hy = C + 2.35 + 0.14 * Math.sin(t * 1.6);
  const heart = f.child(0, hy, 0, t * 1.1);
  const gl = 1.9 + 0.4 * Math.sin(t * 3);
  heart.part(H.heartGold, -0.15, 0.1, 0, 0.3, 0.3, 0.24, gl);
  heart.part(H.heartGold, 0.15, 0.1, 0, 0.3, 0.3, 0.24, gl);
  heart.part(H.heartGold, -0.13, 0.27, 0, 0.18, 0.06, 0.2, gl);
  heart.part(H.heartGold, 0.13, 0.27, 0, 0.18, 0.06, 0.2, gl);
  heart.part(H.heartGold, 0, -0.05, 0, 0.4, 0.22, 0.24, gl);
  heart.part(H.heartGold, 0, -0.2, 0, 0.24, 0.16, 0.22, gl);
  heart.part(H.heartGold, 0, -0.3, 0, 0.14, 0.14, 0.18, gl, QUARTER);
  heart.part(H.heartCore, -0.13, 0.14, 0.13, 0.1, 0.1, 0.04, 2.6);
  heart.part(0xffffff, 0.12, 0.02, 0.13, 0.06, 0.06, 0.03, 2.4, QUARTER);
  heart.part(0xffffff, 0, -0.1, -0.13, 0.08, 0.08, 0.03, 2.2, QUARTER);
  f.glow(H.heartGold, 0, hy, 0, 1.6 + 0.3 * Math.sin(t * 3));
  f.glow(H.heartCore, 0, hy + 0.05, 0, 0.7);
  // ... a ring of glowing flowers on the plinth rim ...
  for (let i = 0; i < 10; i++) {
    const b = (i * TAU) / 10 + 0.31, cb = Math.cos(b) * 1.62, sb = Math.sin(b) * 1.62;
    const bloom = 1.6 + 0.4 * Math.sin(t * 2 + i * 0.9), petal = H.flowerPetals[i % 5];
    f.part(H.stem, cb, P + 0.11, sb, 0.05, 0.22, 0.05);
    f.part(petal, cb, P + 0.25, sb, 0.26, 0.06, 0.09, bloom, 0, -b);
    f.part(petal, cb, P + 0.25, sb, 0.26, 0.06, 0.09, bloom, 0, Math.PI / 2 - b);
    f.part(H.flowerCore, cb, P + 0.29, sb, 0.08, 0.06, 0.08, 2);
    if (i % 2 === 0) f.glow(petal, cb, P + 0.3, sb, 0.55 + 0.1 * Math.sin(t * 2 + i));
  }
  // ... and prismatic motes rising through a twin aura beam
  for (let k = 0; k < 8; k++) {
    const h = (t * 0.22 + k / 8) % 1, a = (k * TAU) / 8 + t * 0.5, s = 0.05 + 0.06 * Math.sin(Math.PI * h);
    f.part(H.aurora[k % H.aurora.length], Math.cos(a) * 1.85, P + 0.3 + h * 5, Math.sin(a) * 1.85, s, s, s, 2.2, QUARTER, a);
  }
  f.beam(H.auraBeam, 0, P + 3.5, 0, 3.4, 8);
  f.beam(auroraAt(t * 0.5 + 2), 0, P + 4, 0, 1.6, 9);
}

/** A rounded snow ball: five layers, each three yawed slabs (≈12-gon silhouette). */
function snowBall(f: Frame, cy: number, r: number, light: number, spin: number): void {
  const S = SNOWMAN_PALETTE;
  [-0.72, -0.36, 0, 0.36, 0.72].forEach((k, i) => {
    const w = (2 * r * Math.sqrt(1 - k * k)) / 1.08;
    const col = i === 0 ? S.snowShade : i === 4 ? S.snowTop : S.snow;
    for (let m = 0; m < 3; m++) f.part(col, 0, cy + k * r, 0, w, 0.4 * r, w * 0.58, light, 0, spin + (m * Math.PI) / 3 + i * 0.2);
  });
}

/** A point on a ball's surface: az from the front (+z) toward +x, el up from the equator. */
function onBall(r: number, cy: number, az: number, el: number): [number, number, number] {
  return [r * Math.cos(el) * Math.sin(az), cy + r * Math.sin(el), r * Math.cos(el) * Math.cos(az)];
}

function sculptSnowman(f: Frame, stage: number, t: number): void {
  const S = SNOWMAN_PALETTE, P = PLINTH_TOP;
  const finale = stage >= 4;
  const twinkle = (i: number): number => 1.5 + 1.5 * Math.max(0, Math.sin(t * 3.3 + i * 1.7));

  // Stage 0 — snow drift on the plinth, a leaning snow shovel and two coal-button teasers
  for (let m = 0; m < 3; m++) f.part(S.snowShade, 0, P + 0.04, 0, 2.9, 0.08, 1.6, 1.05, 0, (m * Math.PI) / 3 + 0.1);
  f.part(S.snow, 0.55, P + 0.14, 1.02, 0.46, 0.18, 0.34, 1.1, 0, 0.3); // drift mound beside the coal
  f.part(S.shovelBlade, 1.12, P + 0.28, 0.82, 0.4, 0.46, 0.05, 1.1, 0.12, -0.5);
  f.part(S.shovelMetal, 1.12, P + 0.07, 0.82, 0.42, 0.05, 0.08, 1.2, 0.12, -0.5);
  f.seg(S.shovelHandle, 1.15, P + 0.48, 0.8, 1.38, P + 1.55, 0.66, 0.07);
  f.part(S.shovelMetal, 1.17, P + 0.56, 0.79, 0.1, 0.1, 0.1, 1.2);
  f.part(S.shovelHandle, 1.39, P + 1.6, 0.66, 0.26, 0.07, 0.07, 1, 0, -0.5);
  const coalPulse = 1 + 0.5 * (0.5 + 0.5 * Math.sin(t * 2.2));
  for (const [cx, cz] of [[-0.35, 1.2], [0.05, 1.32]]) {
    f.part(S.coal, cx, P + 0.09, cz, 0.16, 0.14, 0.16, 1, QUARTER, 0.3);
    f.part(S.coalGlint, cx + 0.03, P + 0.15, cz + 0.05, 0.05, 0.05, 0.05, coalPulse);
  }
  f.glow(S.snowBlue, -0.15, P + 0.25, 1.25, stage === 0 ? 0.7 + 0.3 * Math.sin(t * 2.2) : 0.5);
  if (stage < 1) return;

  // Stage 1 — giant packed snowball base with lumps and glitter specks
  const BR = 1.0, BY = P + 0.95;
  snowBall(f, BY, BR, 1.1, 0);
  for (let i = 0; i < 6; i++) {
    const [x, y, z] = onBall(BR * 0.95, BY, (i * TAU) / 6 + 0.4, (i % 2 ? 0.25 : -0.2));
    f.part(S.snowShade, x, y, z, 0.34, 0.26, 0.34, 1.05, QUARTER, i);
  }
  f.part(S.snowBlue, 0, P + 0.06, 0, 1.3, 0.1, 1.3, 1, 0, QUARTER);
  for (let i = 0; i < 8; i++) {
    const [x, y, z] = onBall(BR + 0.02, BY, i * 2.4, -0.5 + ((i * 0.37) % 1) * 1.2);
    f.part(0xffffff, x, y, z, 0.05, 0.05, 0.05, twinkle(i), QUARTER, i);
  }
  f.glow(S.sparkles[1], 0, BY, 0, 2.4);
  if (stage < 2) return;

  // Stage 2 — stacked torso, berry scarf, coal buttons
  const TR = 0.7, TY = BY + BR + 0.6;
  snowBall(f, TY, TR, 1.12, 0.5);
  for (let i = 0; i < 3; i++) {
    const [x, y, z] = onBall(TR * 0.95, TY, (i * TAU) / 3 + 2.2, 0.1);
    f.part(S.snowShade, x, y, z, 0.26, 0.2, 0.26, 1.05, QUARTER, i);
  }
  for (let i = 0; i < 4; i++) {
    const [x, y, z] = onBall(TR + 0.02, TY, 1 + i * 1.9, -0.3 + i * 0.25);
    f.part(0xffffff, x, y, z, 0.05, 0.05, 0.05, twinkle(i + 8), QUARTER, i);
  }
  const NY = TY + TR * 0.92;
  for (let m = 0; m < 3; m++) f.part(S.scarf, 0, NY, 0, 0.98, 0.2, 0.56, 1.1, 0, (m * Math.PI) / 3);
  f.part(S.scarfStripe, 0, NY + 0.02, 0, 1.0, 0.06, 0.58, 1.15, 0, Math.PI / 6);
  const tailSway = 0.08 * Math.sin(t * 1.5);
  for (let k = 0; k < 3; k++) {
    const dy = NY - TY - 0.2 - k * 0.18;
    const z = Math.sqrt(Math.max(0, TR * TR - dy * dy)) + 0.05;
    f.part(k % 2 ? S.scarfStripe : S.scarf, 0.24 + k * 0.02, TY + dy, z, 0.2, 0.19, 0.07, 1.1, tailSway * (k + 1));
  }
  const fringeY = NY - 0.2 - 3 * 0.18;
  f.part(S.scarfStripe, 0.2, fringeY, 0.72, 0.05, 0.08, 0.04, 1.1, tailSway * 3);
  f.part(S.scarfStripe, 0.32, fringeY, 0.72, 0.05, 0.08, 0.04, 1.1, tailSway * 3);
  for (const el of [0.42, 0.05, -0.32]) {
    const [x, y, z] = onBall(TR + 0.02, TY, 0, el);
    f.part(S.coal, x, y, z, 0.13, 0.13, 0.08, 1, QUARTER);
  }
  if (stage < 3) return;

  // Stage 3 — smiling head, carrot nose, twig arms
  const HR = 0.5, HY = NY + 0.42;
  snowBall(f, HY, HR, 1.15, 1.1);
  for (const sx of [-1, 1]) {
    const [x, y, z] = onBall(HR, HY, sx * 0.33, 0.22);
    f.part(S.coal, x, y, z, 0.09, 0.11, 0.05);
    f.part(0xffffff, x - 0.02, y + 0.03, z + 0.03, 0.035, 0.035, 0.02, 2);
  }
  for (let k = 0; k < 5; k++) {
    const az = -0.38 + k * 0.19, u = az / 0.38;
    const [x, y, z] = onBall(HR + 0.01, HY, az, -0.25 - 0.1 * (1 - u * u));
    f.part(S.coal, x, y, z, 0.07, 0.07, 0.05, 1, QUARTER, az);
  }
  f.part(S.carrot, 0, HY + 0.02, HR + 0.05, 0.14, 0.14, 0.14);
  f.part(S.carrot, 0, HY + 0.01, HR + 0.17, 0.1, 0.1, 0.14);
  f.part(S.carrotTip, 0, HY, HR + 0.29, 0.06, 0.06, 0.12);
  for (const sx of [-1, 1]) {
    const [x, y, z] = onBall(HR, HY, sx * 0.55, -0.1);
    f.part(S.blush, x, y, z, 0.12, 0.06, 0.03, 1.2, 0, sx * 0.55);
  }
  const wave = 0.05 * Math.sin(t * 2);
  // Left arm reaches up in a wave
  f.seg(S.twig, -0.62, TY + 0.22, 0, -1.2, TY + 0.55, 0.08, 0.07);
  f.seg(S.twig, -1.2, TY + 0.55, 0.08, -1.5, TY + 0.95 + wave, 0.12, 0.055);
  f.seg(S.twig, -1.5, TY + 0.95 + wave, 0.12, -1.62, TY + 1.12 + wave, 0.1, 0.035);
  f.seg(S.twig, -1.5, TY + 0.95 + wave, 0.12, -1.7, TY + 0.98 + wave, 0.2, 0.035);
  // Right arm reaches forward with a curled twig hand (holds the Finale lantern staff)
  const hx = 1.38, hy = TY + 0.42, hz = 0.34;
  f.seg(S.twig, 0.62, TY + 0.2, 0, 1.1, TY + 0.3, 0.22, 0.07);
  f.seg(S.twig, 1.1, TY + 0.3, 0.22, hx, hy, hz, 0.055);
  f.seg(S.twig, hx, hy, hz, 1.5, hy + 0.08, 0.3, 0.035);
  f.seg(S.twig, hx, hy, hz, 1.46, hy - 0.06, 0.44, 0.035);
  if (!finale) return;

  // Stage 4 — Thursday Finale: sparkly amethyst top-hat with a gold star band ...
  const top = HY + HR - 0.04;
  const shine = 1.2 + 0.15 * Math.sin(t * 2.5);
  for (let m = 0; m < 3; m++) f.part(S.hat, 0, top + 0.035, 0, 0.86, 0.07, 0.5, shine, 0, (m * Math.PI) / 3);
  f.part(S.hat, 0, top + 0.38, 0, 0.55, 0.62, 0.55, shine);
  f.part(S.hatHi, 0, top + 0.7, 0, 0.57, 0.05, 0.57, shine + 0.15);
  f.part(S.starBand, 0, top + 0.15, 0, 0.58, 0.11, 0.58, 1.6);
  for (const [dx, dz] of [[0.295, 0], [-0.295, 0], [0, -0.295], [0.18, -0.295]]) {
    f.part(S.star, dx, top + 0.15, dz, 0.05, 0.05, 0.05, 2.2, QUARTER);
  }
  const starY = top + 0.42, starZ = 0.29, starLit = 2 + 0.6 * Math.sin(t * 3.4);
  f.part(S.starBand, 0, starY, starZ, 0.17, 0.05, 0.03, starLit);
  f.part(S.starBand, 0, starY, starZ, 0.05, 0.17, 0.03, starLit);
  f.part(S.star, 0, starY, starZ + 0.01, 0.1, 0.1, 0.03, starLit + 0.3, QUARTER);
  for (let i = 0; i < 2; i++) f.part(0xffffff, i ? 0.36 : -0.3, top + 0.08, i ? -0.1 : 0.2, 0.04, 0.04, 0.04, twinkle(i + 20), QUARTER);
  f.glow(S.starBand, 0, starY, starZ + 0.05, 0.6 + 0.15 * Math.sin(t * 3.4));
  // ... a glowing lantern staff held in the right twig hand ...
  const sx = 1.47, sz = 0.38, staffTop = TY + 1.35;
  f.seg(S.staff, sx, P, sz, sx, staffTop, sz, 0.07);
  f.seg(S.staff, sx, staffTop, sz, sx + 0.16, staffTop + 0.1, sz, 0.05);
  f.seg(S.staff, sx + 0.16, staffTop + 0.1, sz, sx + 0.26, staffTop - 0.02, sz, 0.045);
  const lx = sx + 0.26 + 0.03 * Math.sin(t * 1.7), ly = staffTop - 0.3;
  const flicker = 2.2 + 0.4 * Math.sin(t * 9) * Math.sin(t * 3.7);
  f.seg(S.lanternFrame, sx + 0.26, staffTop - 0.02, sz, lx, ly + 0.15, sz, 0.02);
  f.part(S.lanternFrame, lx, ly + 0.13, sz, 0.2, 0.05, 0.2, 1.3);
  f.part(S.lanternFrame, lx, ly - 0.13, sz, 0.22, 0.05, 0.22, 1.3);
  for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) f.part(S.lanternFrame, lx + dx * 0.08, ly, sz + dz * 0.08, 0.03, 0.24, 0.03, 1.3);
  f.part(S.lanternGlow, lx, ly, sz, 0.14, 0.2, 0.14, flicker);
  f.part(S.lanternFrame, lx, ly + 0.18, sz, 0.06, 0.06, 0.06, 1.5, QUARTER);
  f.glow(S.lanternGlow, lx, ly, sz, 1.1 + 0.15 * Math.sin(t * 9));
  f.glow(0xffffff, lx, ly, sz, 0.45);
  // ... extra pastel glitter across all three snow balls ...
  const balls: [number, number][] = [[BR, BY], [TR, TY], [HR, HY]];
  for (let i = 0; i < 10; i++) {
    const [r, cy] = balls[i % 3];
    const [x, y, z] = onBall(r + 0.025, cy, i * 1.37 + 0.6, -0.4 + ((i * 0.53) % 1) * 0.9);
    f.part(S.sparkles[i % S.sparkles.length], x, y, z, 0.06, 0.06, 0.06, twinkle(i + 30), QUARTER, i);
  }
  // ... and a swirl of snow-sparkle aura motes spiralling up around him
  for (let i = 0; i < 14; i++) {
    const h = (t * 0.25 + i / 14) % 1, a = (i * TAU) / 14 + t * 0.9;
    const r = 1.6 + 0.2 * Math.sin(t * 1.3 + i), s = 0.05 + 0.05 * Math.sin(Math.PI * h);
    const col = S.sparkles[i % S.sparkles.length];
    f.part(col, Math.cos(a) * r, P + 0.3 + h * 4.6, Math.sin(a) * r, s, s, s, 2.3, QUARTER, a);
    if (i % 2 === 0) f.glow(col, Math.cos(a) * r, P + 0.3 + h * 4.6, Math.sin(a) * r, 0.3 + 0.25 * Math.sin(Math.PI * h));
  }
  f.beam(S.auraBeam, 0, P + 3, 0, 3.2, 7.5);
  f.glow(S.auraBeam, 0, TY, 0, 4.4 + 0.3 * Math.sin(t * 1.4));
}

function clampStage(stage: number): number {
  return Number.isFinite(stage) ? Math.max(0, Math.min(4, Math.floor(stage))) : 0;
}

export function drawWeeklyMonument(
  pen: MonumentPen,
  id: MonumentId,
  stage: number,
  site: Site,
  t: number,
  camera: Camera,
  opts: { claimable?: boolean; flash?: number } = {},
): void {
  const s = clampStage(stage);
  const flash = clamp01(opts.flash ?? 0);
  const f = frame(pen, camera, site.x, site.y, site.z, FRONT_YAW, 1, 1 + 1.2 * flash);
  drawPlinth(f);
  if (id === 'glitter-snowman') sculptSnowman(f, s, t);
  else sculptHeartTree(f, s, t);
  if (opts.claimable) {
    // Gentle golden "claim me" beam + glow
    const pulse = 0.85 + 0.15 * Math.sin(t * 2.2);
    f.beam(CLAIM_GOLD, 0, 5.2, 0, 2.4 * pulse, 11);
    f.glow(CLAIM_GOLD, 0, PLINTH_TOP + 0.6, 0, 3 * pulse + flash * 1.5);
  }
}

/** The recording pen never touches the camera; signatures need no real one. */
const NO_CAMERA = undefined as unknown as Camera;

/** Deterministic geometry fingerprint at t=0 (FNV-1a over rounded box/glow/beam data). */
export function monumentSignature(id: MonumentId, stage: number): string {
  const pen = createRecordingPen();
  drawWeeklyMonument(pen, id, stage, { x: 0, y: 0, z: 0 }, 0, NO_CAMERA);
  let hash = 0x811c9dc5;
  const feed = (v: number): void => {
    const str = `${Math.round(v * 1000)},`;
    for (let i = 0; i < str.length; i++) hash = Math.imul(hash ^ str.charCodeAt(i), 0x01000193);
  };
  for (const b of pen.boxes) [b.hex, b.x, b.y, b.z, b.w, b.h, b.d, b.roll, b.yaw, b.light].forEach(feed);
  for (const g of pen.glows) [g.color, g.x, g.y, g.z, g.size].forEach(feed);
  for (const g of pen.beams) [g.color, g.x, g.y, g.z, g.width, g.height].forEach(feed);
  return `b${pen.boxes.length}-g${pen.glows.length + pen.beams.length}-${(hash >>> 0).toString(16).padStart(8, '0')}`;
}

/* ───────────────────────────── Trophy Walk ───────────────────────────── */

const TROPHY_RADIUS = 4.0;
/** 0.35 rad at r=4 → ~1.39u between neighbouring seats; 12 seats span ±110° about +x. */
const TROPHY_STEP = 0.35;
/** Pedestal seats on the Trophy Walk arc (trophy 13+ stacks onto seat 1+ — nothing ever leaves the world). */
export const TROPHY_WALK_MAX = 12;
/** Height of one earlier trophy's memory layer under a seat's newest miniature. */
export const TROPHY_MEMORY_LAYER_H = 0.12;

/**
 * Every claimed trophy keeps a place in the world: trophy `i` (oldest first) sits on seat
 * `i % TROPHY_WALK_MAX` at tier `floor(i / TROPHY_WALK_MAX)`. A seat's newest trophy wears the full
 * miniature; the earlier ones on that seat stay as glowing memory layers in its column.
 */
export function trophyWalkSlot(index: number): { seat: number; tier: number } {
  const i = Number.isFinite(index) ? Math.max(0, Math.floor(index)) : 0;
  return { seat: i % TROPHY_WALK_MAX, tier: Math.floor(i / TROPHY_WALK_MAX) };
}

/** Trophy indices (oldest first) resting on each seat, for a collection of `count` trophies. */
export function trophyWalkStacks(count: number): number[][] {
  const n = Number.isFinite(count) ? Math.max(0, Math.floor(count)) : 0;
  const stacks: number[][] = [];
  for (let i = 0; i < n; i++) {
    const { seat } = trophyWalkSlot(i);
    (stacks[seat] ??= []).push(i);
  }
  return stacks;
}

/**
 * Pedestal seats on an arc around the monument, on the side away from the plaza (-x).
 * Seat k is stable as the collection grows: 0 at +10°, 1 at -10°, 2 at +30°, 3 at -30° …
 * `yaw` turns a pedestal's local +z (its front) toward the monument.
 */
export function trophyWalkSeats(count: number, site: Site): { x: number; z: number; yaw: number }[] {
  const n = Number.isFinite(count) ? Math.max(0, Math.min(TROPHY_WALK_MAX, Math.floor(count))) : 0;
  const seats: { x: number; z: number; yaw: number }[] = [];
  for (let k = 0; k < n; k++) {
    const theta = (k % 2 === 0 ? 1 : -1) * (Math.floor(k / 2) + 0.5) * TROPHY_STEP;
    const x = site.x + Math.cos(theta) * TROPHY_RADIUS, z = site.z + Math.sin(theta) * TROPHY_RADIUS;
    seats.push({ x, z, yaw: Math.atan2(site.x - x, site.z - z) });
  }
  return seats;
}

/**
 * Low stone memory pedestal with a ~0.6u miniature of the monument's Finale on top. `earlier` lists
 * the older trophies sharing this seat (oldest first): each stays as one glowing memory layer
 * (1 box) in the column under the newest miniature, so a trophy never leaves the world.
 */
export function drawTrophyPedestal(
  pen: MonumentPen,
  monumentId: MonumentId,
  x: number,
  y: number,
  z: number,
  yaw: number,
  t: number,
  camera: Camera,
  flash = 0,
  earlier: readonly MonumentId[] = [],
): void {
  const fl = clamp01(flash);
  const f = frame(pen, camera, x, y, z, yaw, 1, 1 + 1.4 * fl);
  const moodOf = (id: MonumentId): number => MONUMENT_LIBRARY[id]?.plazaMood.glow ?? HEART_TREE_PALETTE.auraBeam;
  const mood = moodOf(monumentId);
  f.part(STONE, 0, 0.08, 0, 0.8, 0.16, 0.8);
  f.part(STONE_CAP, 0, 0.33, 0, 0.6, 0.34, 0.6, 1, 0, QUARTER);
  f.part(STONE_CAP, 0, 0.55, 0, 0.78, 0.1, 0.78);
  f.part(mood, 0, 0.6, 0, 0.7, 0.02, 0.7, 1.4);
  f.part(0xffd54a, 0, 0.3, 0.32, 0.3, 0.1, 0.03, 1.5); // gold name plate on the front
  earlier.forEach((id, j) => {
    f.part(moodOf(id), 0, 0.61 + TROPHY_MEMORY_LAYER_H * (j + 0.5), 0, 0.62, TROPHY_MEMORY_LAYER_H - 0.02, 0.62,
      j % 2 ? 1.15 : 1.35, 0, j % 2 ? QUARTER : 0);
  });
  const y0 = 0.61 + TROPHY_MEMORY_LAYER_H * earlier.length;
  const m = f.child(0, y0, 0, 0.35 * Math.sin(t * 0.5));
  if (monumentId === 'glitter-snowman') {
    const S = SNOWMAN_PALETTE;
    m.part(S.snow, 0, 0.12, 0, 0.26, 0.22, 0.26, 1.15);
    m.part(S.snow, 0, 0.12, 0, 0.26, 0.22, 0.26, 1.15, 0, QUARTER);
    m.part(S.snow, 0, 0.3, 0, 0.19, 0.17, 0.19, 1.15);
    m.part(S.snow, 0, 0.3, 0, 0.19, 0.17, 0.19, 1.15, 0, QUARTER);
    m.part(S.snowTop, 0, 0.45, 0, 0.14, 0.13, 0.14, 1.2);
    m.part(S.scarf, 0, 0.385, 0, 0.17, 0.04, 0.17, 1.2);
    m.part(S.carrot, 0, 0.45, 0.1, 0.03, 0.03, 0.07);
    m.part(S.coal, -0.035, 0.475, 0.07, 0.025, 0.025, 0.01);
    m.part(S.coal, 0.035, 0.475, 0.07, 0.025, 0.025, 0.01);
    m.part(S.hat, 0, 0.52, 0, 0.17, 0.02, 0.17, 1.3);
    m.part(S.hat, 0, 0.57, 0, 0.1, 0.09, 0.1, 1.3);
    m.part(S.starBand, 0, 0.54, 0, 0.105, 0.025, 0.105, 1.8);
    m.part(S.staff, 0.16, 0.25, 0.04, 0.02, 0.5, 0.02);
    m.part(S.lanternGlow, 0.16, 0.5, 0.04, 0.06, 0.07, 0.06, 2.2 + 0.3 * Math.sin(t * 6));
    m.part(S.twig, 0.11, 0.33, 0.02, 0.1, 0.015, 0.015, 1, 0.3);
  } else {
    const H = HEART_TREE_PALETTE;
    m.part(H.amethystDeep, 0, 0.015, 0, 0.36, 0.03, 0.08, 1, 0, QUARTER);
    m.part(H.amethystDeep, 0, 0.015, 0, 0.36, 0.03, 0.08, 1, 0, -QUARTER);
    m.part(H.amethyst, 0, 0.1, 0, 0.08, 0.16, 0.08);
    m.part(H.amethyst, 0, 0.22, 0, 0.065, 0.12, 0.065, 1, 0, QUARTER);
    m.part(auroraAt(t * 0.8), 0, 0.33, 0, 0.3, 0.14, 0.3, 1.6, 0, QUARTER);
    for (let k = 0; k < 4; k++) {
      const b = (k * TAU) / 4;
      m.part(auroraAt(t * 0.8 + k + 1), Math.cos(b) * 0.13, 0.3, Math.sin(b) * 0.13, 0.15, 0.12, 0.15, 1.6, 0, -b);
    }
    m.part(auroraAt(t * 0.8 + 3), 0, 0.42, 0, 0.17, 0.09, 0.17, 1.6);
    const hy = 0.56 + 0.02 * Math.sin(t * 1.6);
    m.part(H.heartGold, -0.035, hy, 0, 0.06, 0.06, 0.04, 2);
    m.part(H.heartGold, 0.035, hy, 0, 0.06, 0.06, 0.04, 2);
    m.part(H.heartGold, 0, hy - 0.05, 0, 0.06, 0.06, 0.04, 2, QUARTER);
    m.part(H.flowerPetals[0], 0.15, 0.03, 0.12, 0.05, 0.03, 0.05, 1.8);
    m.part(H.flowerPetals[2], -0.14, 0.03, -0.12, 0.05, 0.03, 0.05, 1.8);
  }
  f.glow(mood, 0, y0 + 0.35, 0, 1.1 + 0.1 * Math.sin(t * 2));
  if (fl > 0) f.glow(0xffffff, 0, y0 + 0.4, 0, 0.6 + 1.4 * fl);
}

/* ───────────────────────────── archipelago bits ───────────────────────────── */

/** Sparkling crystal chest (~0.8u) bobbing over a biome island, accent coloured per island. */
export function drawBiomeTreasure(pen: MonumentPen, island: number, x: number, y: number, z: number, t: number, camera: Camera): void {
  const idx = Number.isFinite(island) ? (((Math.floor(island) - 1) % 5) + 5) % 5 : 0;
  const accent = BIOME_TREASURE_ACCENTS[idx];
  const bob = 0.1 + 0.06 * Math.sin(t * 2 + idx);
  const f = frame(pen, camera, x, y + bob, z, 0.3 * Math.sin(t * 0.6 + idx));
  const shine = 1.15 + 0.15 * Math.sin(t * 2.6 + idx);
  for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) f.part(0xffcf5a, dx * 0.34, 0.03, dz * 0.22, 0.1, 0.06, 0.1, 1.2);
  f.part(0xdff1ff, 0, 0.26, 0, 0.8, 0.4, 0.56, shine);
  f.part(accent, -0.25, 0.27, 0, 0.1, 0.42, 0.58, shine);
  f.part(accent, 0.25, 0.27, 0, 0.1, 0.42, 0.58, shine);
  f.part(0xffcf5a, 0, 0.47, 0, 0.86, 0.05, 0.62, 1.3);
  f.part(mixHex(accent, 0xffffff, 0.45), 0, 0.57, 0, 0.84, 0.18, 0.6, shine);
  f.part(0xffcf5a, 0, 0.42, 0.29, 0.12, 0.14, 0.04, 1.6);
  for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) f.part(accent, dx * 0.38, 0.68, dz * 0.26, 0.1, 0.1, 0.1, 1.8, QUARTER, QUARTER);
  f.part(accent, 0, 0.82, 0, 0.18, 0.3, 0.18, 2, 0, QUARTER);
  f.part(mixHex(accent, 0xffffff, 0.3), -0.12, 0.76, 0.02, 0.1, 0.2, 0.1, 1.9, 0.4);
  f.part(mixHex(accent, 0xffffff, 0.3), 0.12, 0.76, -0.02, 0.1, 0.2, 0.1, 1.9, -0.4);
  // Sparkle motes orbit and rise (world space, so they don't bob with the chest)
  for (let i = 0; i < 6; i++) {
    const h = (t * 0.5 + i / 6) % 1, a = i * 2.1 + t * 1.2, s = 0.025 + 0.04 * Math.sin(Math.PI * h);
    pen.box(i % 2 ? accent : 0xffffff, x + Math.cos(a) * 0.6, y + 0.2 + h * 1.6, z + Math.sin(a) * 0.6, s, s, s, QUARTER, a, 2.2);
  }
  pen.beam(accent, x, y + 2.2, z, 0.9 + 0.1 * Math.sin(t * 2), 4.2, camera);
  f.glow(accent, 0, 0.45, 0, 1.4 + 0.2 * Math.sin(t * 2.4));
  f.glow(0xffffff, 0, 0.85, 0, 0.5);
}

/** Shimmering frost curtain across a bridge end; (ux,uz) is the bridge heading. */
export function drawShoreGate(pen: MonumentPen, x: number, y: number, z: number, ux: number, uz: number, width: number, t: number, camera: Camera): void {
  let len = Math.hypot(ux, uz);
  if (!(len > 1e-6)) { ux = 1; uz = 0; len = 1; }
  const px = -uz / len, pz = ux / len; // across the bridge
  const w = Math.max(0.5, Number.isFinite(width) ? width : 0.5), half = w / 2;
  const f = frame(pen, camera, x, y, z, Math.atan2(-pz, px)); // local +x spans the gate
  for (const sx of [-1, 1]) {
    f.part(0xcfe9ff, sx * half, 1.15, 0, 0.24, 2.3, 0.24, 1.2);
    f.part(0xeaf6ff, sx * half, 2.42, 0, 0.22, 0.22, 0.22, 2, QUARTER, QUARTER);
  }
  f.part(0xeef6ff, 0, 2.3, 0, w + 0.3, 0.14, 0.18, 1.25);
  for (let i = 0; i < 8; i++) {
    const u = (i + 0.5) / 8 - 0.5, ripple = Math.sin(t * 3 + i * 0.8);
    f.part(i % 2 ? 0xd9ccff : 0xe0f2ff, u * (w - 0.3), 1.12 + 0.04 * ripple, 0.02 * ripple, 0.04, 2.0, 0.03, 1.3 + 0.7 * Math.max(0, ripple));
  }
  for (let k = 0; k < 3; k++) {
    f.part(0xf2f9ff, 0, 0.6 + k * 0.6 + 0.05 * Math.sin(t * 1.7 + k), 0, w - 0.25, 0.025, 0.02, 1.4 + 0.5 * Math.max(0, Math.sin(t * 2.3 + k * 2)));
  }
  for (const sx of [-1, 1]) f.part(0xbfe3ff, sx * w * 0.25, 2.1, 0, 0.06, 0.26, 0.06, 1.5);
  for (const sx of [-1, 1]) f.glow(0xbfe3ff, sx * half, 2.42, 0, 0.8 + 0.15 * Math.sin(t * 2 + sx));
  for (let k = 0; k < 2; k++) f.glow(0xe0f2ff, Math.sin(t * 0.8 + k * Math.PI) * w * 0.35, 1.2 + 0.4 * Math.sin(t * 1.1 + k), 0, 1.1);
}

/** Lantern runner: glow motes travelling a → b along a ring link (7 glows, no boxes). */
export function drawRingLinkGlow(
  pen: MonumentPen,
  ax: number, ay: number, az: number,
  bx: number, by: number, bz: number,
  t: number,
  camera: Camera,
  color: number,
): void {
  const along = (f: number, lift: number): [number, number, number] => [
    ax + (bx - ax) * f,
    ay + (by - ay) * f + Math.sin(Math.PI * f) * lift,
    az + (bz - az) * f,
  ];
  for (let i = 0; i < 6; i++) {
    const f = (t * 0.3 + i / 6) % 1;
    const [x, y, z] = along(f, 0.5);
    pen.glow(color, x, y, z, 0.35 + 0.15 * Math.sin(t * 3 + i), camera);
  }
  const [x, y, z] = along((t * 0.22) % 1, 0.7);
  pen.glow(mixHex(color, 0xfff3c4, 0.5), x, y, z, 0.75 + 0.1 * Math.sin(t * 5), camera);
}

/* ───────────────────────────── shop decor ───────────────────────────── */

export function drawShopDecor(pen: MonumentPen, id: ShopDecorId, x: number, y: number, z: number, t: number, camera: Camera): void {
  const f = frame(pen, camera, x, y, z);
  if (id === 'crystal_harp') drawCrystalHarp(f, t);
  else if (id === 'glow_mushroom_ring') drawMushroomRing(f, t);
  else drawSnowflakeWindmill(f, t);
}

function drawCrystalHarp(f: Frame, t: number): void {
  const frameCol = 0xc4b5fd, deep = 0x9d86f0, board = 0xe9e2ff;
  f.part(0xb3a6e8, 0, 0.06, 0, 1.0, 0.12, 0.4);
  // Pillar (front post), slightly bowed
  f.seg(frameCol, 0.42, 0.12, 0, 0.46, 0.78, 0, 0.11, 1.2);
  f.seg(frameCol, 0.46, 0.78, 0, 0.4, 1.45, 0, 0.11, 1.2);
  // Curved neck from the pillar top down to the soundboard top
  const neckY = (u: number): number => 1.45 + (1.2 - 1.45) * u + 0.12 * Math.sin(TAU * u);
  for (let k = 0; k < 6; k++) {
    const u0 = k / 6, u1 = (k + 1) / 6;
    f.seg(deep, 0.4 - 0.9 * u0, neckY(u0), 0, 0.4 - 0.9 * u1, neckY(u1), 0, 0.1, 1.25);
  }
  // Diagonal soundboard
  const sbY = (px: number): number => 0.14 + ((0.32 - px) / 0.82) * 1.06;
  for (let k = 0; k < 3; k++) {
    const x0 = 0.32 - (0.82 * k) / 3, x1 = 0.32 - (0.82 * (k + 1)) / 3;
    f.seg(board, x0, sbY(x0), 0, x1, sbY(x1), 0, 0.15, 1.15);
  }
  // Eight shimmering strings with a travelling ripple of light
  for (let i = 0; i < 8; i++) {
    const sx = -0.38 + i * 0.095, u = (0.4 - sx) / 0.9;
    const yb = sbY(sx), yt = neckY(u);
    f.part(i % 2 ? 0xc9f0ff : 0xf9d4ff, sx, (yb + yt) / 2, 0, 0.022, Math.max(0.05, yt - yb), 0.022, 1.3 + 0.9 * Math.max(0, Math.sin(t * 5 - i * 0.7)));
  }
  const gem = 1.8 + 0.4 * Math.sin(t * 2.2);
  f.part(0xff9fd0, 0.4, 1.55, 0, 0.13, 0.13, 0.13, gem, QUARTER);
  f.part(0x7dd3fc, -0.5, 1.28, 0, 0.1, 0.1, 0.1, gem, QUARTER);
  f.part(0xfde68a, 0.43, 0.82, 0.07, 0.08, 0.08, 0.04, gem, QUARTER);
  f.part(0xa7f3d0, -0.35, 0.16, 0.12, 0.09, 0.14, 0.09, 1.6, 0.3);
  f.part(0xf0abfc, 0.3, 0.16, -0.12, 0.08, 0.12, 0.08, 1.6, -0.3);
  f.glow(0xff9fd0, 0.4, 1.55, 0, 0.6 + 0.1 * Math.sin(t * 2.2));
  f.glow(0xc9f0ff, 0, 0.85, 0, 1.3 + 0.25 * Math.sin(t * 5));
}

function drawMushroomRing(f: Frame, t: number): void {
  const caps = [0x7dd3fc, 0xf9a8d4, 0xc4b5fd, 0xa7f3d0];
  for (let k = 0; k < 4; k++) f.part(0x8fd6a0, 0, 0.025, 0, 2.0, 0.05, 0.85, 1, 0, k * QUARTER);
  for (let i = 0; i < 8; i++) {
    const b = (i * TAU) / 8, mx = Math.cos(b) * 0.85, mz = Math.sin(b) * 0.85;
    const h = 0.25 + 0.2 * ((i * 0.618) % 1), cap = caps[i % 4];
    const lit = 1.4 + 0.5 * Math.sin(t * 2 + i * 0.8);
    f.part(0xf3ead8, mx, 0.05 + h / 2, mz, 0.09, h, 0.09);
    f.part(cap, mx, 0.05 + h + 0.04, mz, 0.34, 0.1, 0.34, lit, 0, -b);
    f.part(mixHex(cap, 0xffffff, 0.35), mx, 0.05 + h + 0.12, mz, 0.22, 0.08, 0.22, lit, 0, -b + QUARTER);
    f.part(0xffffff, mx + 0.08, 0.05 + h + 0.1, mz + 0.05, 0.04, 0.03, 0.04, lit + 0.4);
    f.part(0xffffff, mx - 0.06, 0.05 + h + 0.1, mz - 0.07, 0.04, 0.03, 0.04, lit + 0.4);
    if (i % 2 === 0) f.glow(cap, mx, 0.05 + h + 0.1, mz, 0.6 + 0.15 * Math.sin(t * 2 + i * 0.8));
  }
}

function drawSnowflakeWindmill(f: Frame, t: number): void {
  f.part(0x9ea7c4, 0, 0.09, 0, 0.7, 0.18, 0.7);
  const body: [number, number, number, number][] = [[0.18, 0.63, 0.56, 0xe8f0ff], [0.63, 1.08, 0.48, 0xb9d4f5], [1.08, 1.48, 0.4, 0xe8f0ff]];
  for (const [a, b, w, col] of body) f.part(col, 0, (a + b) / 2, 0, w, b - a + 0.01, w);
  f.part(0xb39ddb, 0, 1.57, 0, 0.55, 0.18, 0.55, 1, 0, QUARTER);
  f.part(0xb39ddb, 0, 1.72, 0, 0.35, 0.16, 0.35);
  f.part(0xc9b6ee, 0, 1.85, 0, 0.15, 0.14, 0.15, 1.2, 0, QUARTER);
  f.part(0x8a6a4a, 0, 0.36, 0.285, 0.18, 0.3, 0.02);
  const win = 1.7 + 0.3 * Math.sin(t * 1.5);
  f.part(0xfff0b3, 0, 0.85, 0.245, 0.12, 0.12, 0.02, win);
  f.part(0xfff0b3, 0, 1.28, 0.205, 0.1, 0.1, 0.02, win);
  // Snowflake sails turning in the wind, hub on the front face
  const hy = 1.3, hz = 0.33, spin = t * 1.4;
  f.part(0xeaf6ff, 0, hy, hz, 0.16, 0.16, 0.1, 1.5);
  f.part(0xbfe3ff, 0, hy, hz + 0.04, 0.2, 0.2, 0.04, 1.6, spin + QUARTER);
  for (let k = 0; k < 6; k++) {
    const a = spin + (k * TAU) / 6, ca = Math.cos(a), sa = Math.sin(a);
    f.part(0xf2f9ff, ca * 0.3, hy + sa * 0.3, hz + 0.02, 0.6, 0.06, 0.03, 1.5, a);
    for (const side of [-1, 1]) {
      const ba = a + side * 0.7;
      f.part(0xd6ecff, ca * 0.38 + Math.cos(ba) * 0.09, hy + sa * 0.38 + Math.sin(ba) * 0.09, hz + 0.02, 0.18, 0.04, 0.03, 1.5, ba);
    }
    f.part(0xffffff, ca * 0.62, hy + sa * 0.62, hz + 0.02, 0.07, 0.07, 0.04, 1.9, a + QUARTER);
  }
  f.glow(0xbfe3ff, 0, hy, hz + 0.05, 0.9 + 0.15 * Math.sin(t * 2));
  f.glow(0xfff0b3, 0, 0.85, 0.27, 0.45);
}

/* ───────────────────────────── shop companions ───────────────────────────── */

export function drawShopCompanion(
  pen: MonumentPen,
  id: ShopCompanionId,
  x: number,
  y: number,
  z: number,
  yaw: number,
  t: number,
  cheer: number,
  camera: Camera,
): void {
  const c = clamp01(cheer);
  const hop = c * Math.abs(Math.sin(t * 8)) * 0.3;
  const f = frame(pen, camera, x, y + hop, z, yaw, 1, 1 + 0.4 * c);
  const breathe = 0.015 * Math.sin(t * 2.2);
  if (id === 'nova') drawNova(f, t, c, breathe);
  else drawMittens(f, t, c, breathe);
  if (c > 0.01) {
    const p = f.at(0, 0.9, 0);
    pen.glow(0xfff3b3, p.x, p.y + 0.1 * Math.sin(t * 6), p.z, 0.4 + 0.6 * c, camera);
  }
}

/** Mittens the Starlight Kitten: cream & gold cat with a star-tipped tail (faces local +z). */
function drawMittens(f: Frame, t: number, cheer: number, b: number): void {
  const cream = 0xfff1d6, gold = 0xf5c25b, white = 0xfffaf0, pink = 0xffb3c7, eye = 0x3a2f5a;
  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) f.part(sz > 0 ? cream : gold, sx * 0.09, 0.08, sz * 0.13, 0.08, 0.16, 0.08);
  f.part(cream, 0, 0.25 + b, 0, 0.26, 0.2 + b, 0.42);
  f.part(white, 0, 0.16, 0, 0.2, 0.06, 0.3);
  f.part(gold, 0, 0.355 + b * 1.5, 0.08, 0.27, 0.04, 0.06);
  f.part(gold, 0, 0.355 + b * 1.5, -0.08, 0.27, 0.04, 0.06);
  f.part(white, 0, 0.3 + b, 0.2, 0.22, 0.2, 0.1);
  const hy = 0.47 + b * 1.5;
  f.part(cream, 0, hy, 0.26, 0.28, 0.24, 0.24);
  f.part(white, 0, hy - 0.05, 0.39, 0.12, 0.07, 0.05);
  f.part(pink, 0, hy - 0.02, 0.41, 0.04, 0.03, 0.02, 1.2);
  const blink = Math.sin(t * 0.9) > 0.97 ? 0.015 : 0.06;
  for (const sx of [-1, 1]) {
    f.part(eye, sx * 0.065, hy + 0.03, 0.385, 0.05, blink, 0.02);
    f.part(0xffffff, sx * 0.065 - 0.01, hy + 0.045, 0.392, 0.015, 0.015, 0.01, 2);
    f.part(cream, sx * 0.09, hy + 0.15, 0.25, 0.08, 0.1, 0.05, 1, -sx * 0.25);
    f.part(pink, sx * 0.09, hy + 0.14, 0.276, 0.04, 0.06, 0.01, 1.1, -sx * 0.25);
    f.part(0xffffff, sx * 0.12, hy - 0.04, 0.38, 0.16, 0.012, 0.012, 1.3, sx * 0.1);
  }
  f.part(0xb98bff, 0, hy - 0.12, 0.27, 0.2, 0.04, 0.14, 1.2);
  f.part(gold, 0, hy - 0.16, 0.35, 0.04, 0.04, 0.04, 1.8);
  // Curling tail that wags (faster when cheering), tipped with a spinning star
  const wag = Math.sin(t * (2.6 + 6 * cheer)) * (0.35 + 0.3 * cheer);
  const pts: [number, number, number][] = [[0, 0.3, -0.21]];
  const steps: [number, number, number][] = [[0.05, 0.08, -0.08], [0.1, 0.12, -0.03], [0.12, 0.12, 0.02], [0.1, 0.08, 0.05]];
  for (const [dx, dy, dz] of steps) {
    const [px, py, pz] = pts[pts.length - 1];
    pts.push([px + Math.sin(wag) * dx * 4, py + dy, pz + dz]);
  }
  for (let k = 0; k < 4; k++) {
    const [ax, ay, az] = pts[k], [bx, by, bz] = pts[k + 1];
    f.seg(k < 2 ? cream : gold, ax, ay, az, bx, by, bz, 0.06);
  }
  const [tx, ty, tz] = pts[4];
  const spin = t * 2, lit = 2 + 0.5 * Math.sin(t * 4);
  f.part(0xffd54a, tx, ty + 0.04, tz, 0.15, 0.045, 0.04, lit, spin);
  f.part(0xffd54a, tx, ty + 0.04, tz, 0.15, 0.045, 0.04, lit, spin + Math.PI / 2);
  f.part(0xfff0a0, tx, ty + 0.04, tz, 0.09, 0.09, 0.045, lit + 0.3, spin + QUARTER);
  f.part(0xffffff, tx, ty + 0.04, tz, 0.035, 0.035, 0.05, lit + 0.6);
  f.glow(0xffd54a, tx, ty + 0.04, tz, 0.45 + 0.1 * Math.sin(t * 4));
}

/** Nova the Mini Pegasus: white pony, pastel rainbow mane + tail, flapping tiny wings. */
function drawNova(f: Frame, t: number, cheer: number, b: number): void {
  const white = 0xf9f7ff, hoof = 0xc4b5fd, eye = 0x3a2f5a, wing = 0xe9e2ff;
  const rainbow = [0xff9fd0, 0xffd38f, 0xfff3a0, 0xa7f3d0, 0x9ad7ff, 0xc4b5fd];
  const prance = cheer * Math.sin(t * 8) * 0.05;
  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    const lift = sz > 0 ? Math.max(0, prance) : 0;
    f.part(white, sx * 0.11, 0.19 + lift, sz * 0.2, 0.09, 0.26, 0.09);
    f.part(hoof, sx * 0.11, 0.03 + lift, sz * 0.2, 0.1, 0.06, 0.1, 1.1);
  }
  f.part(white, 0, 0.42 + b, 0, 0.3, 0.26 + b, 0.56);
  f.part(white, 0, 0.46 + b, 0.28, 0.26, 0.24, 0.14);
  f.seg(white, 0, 0.5 + b, 0.26, 0, 0.72 + b, 0.38, 0.17);
  const hy = 0.78 + b * 1.5;
  f.part(white, 0, hy, 0.46, 0.2, 0.18, 0.26);
  f.part(0xffe4f1, 0, hy - 0.05, 0.6, 0.15, 0.12, 0.1);
  for (const sx of [-1, 1]) {
    f.part(eye, sx * 0.1, hy + 0.03, 0.5, 0.025, 0.06, 0.06);
    f.part(white, sx * 0.06, hy + 0.14, 0.4, 0.05, 0.09, 0.04, 1, -sx * 0.2);
  }
  // Rainbow mane down the back of the neck, forelock between the ears
  for (let i = 0; i < 5; i++) {
    const u = i / 4;
    f.part(rainbow[i], 0.02 * Math.sin(t * 2 + i), hy + 0.12 - u * 0.38, 0.38 - u * 0.2, 0.07, 0.1, 0.08, 1.25);
  }
  f.part(rainbow[0], 0, hy + 0.11, 0.53, 0.08, 0.06, 0.06, 1.25);
  // Rainbow tail that swishes
  const swish = Math.sin(t * 2.4) * (0.06 + 0.06 * cheer);
  for (let k = 0; k < 4; k++) {
    f.part(rainbow[(k + 2) % rainbow.length], swish * (k + 1), 0.46 - k * 0.08, -0.3 - k * 0.05, 0.07, 0.1, 0.07, 1.25, swish * 2);
  }
  // Tiny feathered wings: three feathers each side, flapping (fast when cheering)
  const flap = 0.35 + 0.25 * Math.sin(t * 3) + cheer * 0.5 * Math.sin(t * 14);
  for (const sx of [-1, 1]) {
    for (let k = 0; k < 3; k++) {
      const len = 0.28 - 0.05 * k, a = flap + k * 0.15;
      f.part(k ? wing : 0xffffff, sx * (0.16 + (Math.cos(a) * len) / 2), 0.55 + b + (Math.sin(a) * len) / 2, 0.05 - 0.06 * k, len, 0.05, 0.07, 1.2, sx * a);
    }
  }
  const n = rainbow.length;
  f.glow(rainbow[((Math.floor(t * 1.5) % n) + n) % n], 0, 0.6 + b, 0.05, 0.5);
}
