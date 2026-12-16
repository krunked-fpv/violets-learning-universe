import { Box3, Ray, Vector3, type Camera } from 'three';

/**
 * v3.0 Pillar 3 — Smashable Sky-Crates. Finishing a homework station drops one ribbon-wrapped
 * crate onto the plaza under a golden sky-beam; Violet cracks it open with the Crystal Pickaxe.
 * This file is the crate state machine and its sculpt. It owns no mesh: crates are written into
 * the shared Meadow voxel + glow pools, so they add zero draw batches.
 */

export const SKY_CRATE_HITS = 3;
const SIZE = 0.8;
const DEFAULT_PLAZA = { x: 0, z: -3 };
const SEAT_RADIUS = 3.85;
const FALL_SECONDS = 0.95;
/** Bearings from the plaza centre (radians from south, toward east): one seat per station 1–5. */
const SEAT_BEARINGS = [-0.32, 0.32, 0.82, -1.28, 1.32];
const CONFETTI = [0xff6fb5, 0xffd45e, 0x7fd8ff, 0xb98bff, 0x7dffc4, 0xffffff, 0xff9d5c];

export interface SkyCrate {
  /** Homework station (1–5) that earned this crate. */
  readonly arena: number;
  readonly base: Vector3;
  readonly yaw: number;
  hits: number;
  /** 1 → 0 while it drops out of the sky; 0 once it has landed and can be struck. */
  fall: number;
  wobble: number;
  flash: number;
  age: number;
}

/** The drawing surface a crate needs — implemented by the shared MeadowBatch pools. */
export interface CratePen {
  box(hex: number, x: number, y: number, z: number, w: number, h?: number, d?: number, roll?: number, yaw?: number, light?: number): void;
  glow(color: number, x: number, y: number, z: number, size: number, camera: Camera): void;
  beam(color: number, x: number, y: number, z: number, width: number, height: number, camera: Camera): void;
}

export function skyCrateSeatAt(
  arena: number,
  center: { x: number; z: number } = DEFAULT_PLAZA,
): { x: number; z: number; yaw: number } {
  const bearing = SEAT_BEARINGS[(((arena - 1) % 5) + 5) % 5];
  return { x: center.x + Math.sin(bearing) * SEAT_RADIUS, z: center.z + Math.cos(bearing) * SEAT_RADIUS, yaw: bearing };
}

export function skyCrateSeat(arena: number): { x: number; z: number; yaw: number } {
  return skyCrateSeatAt(arena, DEFAULT_PLAZA);
}

export const skyCrateConfetti = (): readonly number[] => CONFETTI;

export class SkyCrateField {
  readonly crates: SkyCrate[] = [];
  private height: (x: number, z: number) => number = () => 0;
  private center: { x: number; z: number } = { ...DEFAULT_PLAZA };

  /** Seat crates on Central Sanctuary Plaza using IslandSpec anchors. */
  seat(height: (x: number, z: number) => number, center?: { x: number; z: number }): void {
    this.height = height;
    if (center) this.center = { x: center.x, z: center.z };
    for (const c of this.crates) {
      const seat = skyCrateSeatAt(c.arena, this.center);
      c.base.set(seat.x, this.ground(seat.x, seat.z), seat.z);
    }
  }

  private ground(x: number, z: number): number {
    const y = this.height(x, z);
    return y < -100 ? this.height(this.center.x, this.center.z + 2.9) : y;
  }

  /**
   * Reconcile with the persisted crate list. New arenas arrive from the sky (or are simply
   * waiting there when `animate` is false, e.g. after a reload); smashed ones are removed.
   */
  sync(arenas: readonly number[], animate = true): void {
    const want = new Set(arenas.filter(a => Number.isInteger(a) && a >= 1 && a <= 5));
    for (let i = this.crates.length - 1; i >= 0; i--) if (!want.has(this.crates[i].arena)) this.crates.splice(i, 1);
    for (const arena of [...want].sort((a, b) => a - b)) {
      if (this.crates.some(c => c.arena === arena)) continue;
      const seat = skyCrateSeatAt(arena, this.center);
      this.crates.push({
        arena,
        base: new Vector3(seat.x, this.ground(seat.x, seat.z), seat.z),
        yaw: seat.yaw,
        hits: 0,
        fall: animate ? 1 : 0,
        wobble: 0,
        flash: 0,
        age: 0,
      });
    }
  }

  /** The crate under the aim ray (landed crates only). */
  pick(ray: Ray, maxDistance: number): SkyCrate | undefined {
    const box = new Box3(), p = new Vector3();
    let closest: SkyCrate | undefined;
    for (const c of this.crates) {
      if (c.fall > 0) continue;
      const { x, y, z } = c.base;
      const r = SIZE * 0.62;
      box.min.set(x - r, y, z - r);
      box.max.set(x + r, y + SIZE * 1.45, z + r);
      if (!ray.intersectBox(box, p)) continue;
      const d = p.distanceTo(ray.origin);
      if (d < maxDistance) {
        maxDistance = d;
        closest = c;
      }
    }
    return closest;
  }

  /** The nearest landed crate within `radius` of a point on the ground (walk-up-and-whack). */
  nearest(at: Vector3, radius: number): SkyCrate | undefined {
    let closest: SkyCrate | undefined;
    for (const c of this.crates) {
      if (c.fall > 0) continue;
      const d = Math.hypot(c.base.x - at.x, c.base.z - at.z);
      if (d < radius) {
        radius = d;
        closest = c;
      }
    }
    return closest;
  }

  /** One pickaxe hit. Returns the hit number (1…3); the third shatters and removes the crate. */
  strike(crate: SkyCrate): number {
    const i = this.crates.indexOf(crate);
    if (i < 0 || crate.fall > 0) return 0;
    crate.hits++;
    crate.wobble = 1;
    crate.flash = 1;
    if (crate.hits >= SKY_CRATE_HITS) this.crates.splice(i, 1);
    return crate.hits;
  }

  /** Returns the crates that touched down this frame (for a landing puff + thump). */
  advance(dt: number): SkyCrate[] {
    const landed: SkyCrate[] = [];
    for (const c of this.crates) {
      c.age += dt;
      if (c.fall > 0) {
        c.fall = Math.max(0, c.fall - dt / FALL_SECONDS);
        if (!c.fall) {
          c.wobble = 0.7;
          c.flash = 0.6;
          landed.push(c);
        }
      }
      c.wobble = Math.max(0, c.wobble - dt * 2.6);
      c.flash = Math.max(0, c.flash - dt * 3.2);
    }
    return landed;
  }
}

/** Sculpt one crate (≈40 boxes, 3 glow quads) into the shared pools. */
export function drawSkyCrate(pen: CratePen, c: SkyCrate, t: number, camera: Camera): void {
  const { x, z } = c.base;
  const drop = c.fall * c.fall * 9;
  const y = c.base.y + drop;
  const roll = Math.sin(t * 34 + c.arena) * 0.2 * c.wobble;
  const squash = 1 - 0.14 * c.wobble * Math.abs(Math.sin(t * 17));
  const shine = 1 + 0.12 * Math.sin(t * 2.6 + c.arena) + c.flash * 1.5;
  const cr = Math.cos(roll), sr = Math.sin(roll), cy = Math.cos(c.yaw), sy = Math.sin(c.yaw);
  // Every part pivots about the crate's base so a whack rocks the whole parcel as one object
  const part = (hex: number, ox: number, oy: number, oz: number, w: number, h: number, d: number, light = 1, tilt = 0): void => {
    const lx = ox * cr - oy * squash * sr;
    const ly = ox * sr + oy * squash * cr;
    pen.box(hex, x + lx * cy + oz * sy, y + ly, z - lx * sy + oz * cy, w, h * squash, d, roll + tilt, c.yaw, light);
  };
  const S = SIZE, H = S / 2;
  part(0x6a4fb8, 0, 0.05, 0, S + 0.1, 0.1, S + 0.1); // plinth skirt
  part(0x8fc8ff, 0, 0.1 + H, 0, S, S, S, shine); // sky-blue body
  part(0xc9e8ff, 0, 0.1 + S + 0.05, 0, S + 0.08, 0.1, S + 0.08, shine); // lid
  for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) {
    part(0xffcf5a, dx * (H - 0.02), 0.1 + H, dz * (H - 0.02), 0.1, S + 0.02, 0.1, shine); // gilded corner posts
  }
  // Rose ribbon wrapped both ways, tied in a bow on the lid
  part(0xff6fb5, 0, 0.1 + H + 0.04, 0, 0.18, S + 0.1, S + 0.03, shine);
  part(0xff6fb5, 0, 0.1 + H + 0.04, 0, S + 0.03, S + 0.1, 0.18, shine);
  const top = 0.1 + S + 0.14;
  part(0xff9fd0, -0.17, top + 0.06, 0, 0.3, 0.14, 0.16, shine, 0.5);
  part(0xff9fd0, 0.17, top + 0.06, 0, 0.3, 0.14, 0.16, shine, -0.5);
  part(0xffe1f1, 0, top + 0.02, 0, 0.13, 0.13, 0.19, shine);
  part(0xff6fb5, -0.14, top - 0.05, 0.12, 0.09, 0.05, 0.22, shine, 0.3);
  part(0xff6fb5, 0.14, top - 0.05, 0.12, 0.09, 0.05, 0.22, shine, -0.3);
  // A little gold star stamped on each face that the ribbon leaves clear
  for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) {
    const fx = dx * 0.24, fz = dz * (H + 0.012);
    part(0xffe27a, fx, 0.1 + H * 0.62, fz, 0.16, 0.055, 0.02, 2);
    part(0xffe27a, fx, 0.1 + H * 0.62, fz, 0.055, 0.16, 0.02, 2);
  }
  // Bright-edged cracks split the body a little more with every hit
  const splits = [0, 0.1, -0.04, 0.07, -0.09, 0.03, -0.06];
  for (let side = 0; side < 2 && c.hits; side++) {
    const face = side ? -1 : 1;
    for (let j = 0; j < c.hits * 3 && j < 6; j++) {
      const dx = splits[j + 1] - splits[j];
      const py = 0.1 + S - 0.08 - j * 0.11;
      const tilt = Math.atan2(dx, 0.11);
      const h = Math.hypot(dx, 0.11) + 0.02;
      const px = face * 0.2 + (splits[j] + splits[j + 1]) / 2;
      part(0x2b1a4d, px, py, face * (H + 0.02), 0.06, h, 0.02, 1, tilt);
      part(0xfff3b3, px, py, face * (H + 0.032), 0.022, h, 0.012, 2.2, tilt);
    }
  }
  // Soft golden sky-beam with sparkle motes rising through it
  const pulse = 0.85 + 0.15 * Math.sin(t * 2.2 + c.arena);
  pen.beam(0xffd56b, x, c.base.y + 5.2, z, 1.9 * pulse, 11.5, camera);
  pen.beam(0xfff3c4, x, c.base.y + 4.4, z, 0.8 * pulse, 9.6, camera);
  pen.glow(0xffd56b, x, y + 0.55, z, 2.5 + 0.3 * pulse + c.flash * 1.6, camera);
  for (let i = 0; i < 6; i++) {
    const h = (t * 0.42 + i / 6 + c.arena * 0.13) % 1;
    const a = i * 2.4 + t * 0.9;
    const s = 0.03 * Math.sin(h * Math.PI);
    const px = x + Math.sin(a) * 0.62, pz = z + Math.cos(a) * 0.62;
    pen.box(0xfff3b3, px, c.base.y + 0.3 + 2.9 * h, pz, s, 4 * s, s, 0, a, 2);
    pen.box(0xffffff, px, c.base.y + 0.3 + 2.9 * h, pz, 3 * s, s, s, 0, a, 2);
  }
}
