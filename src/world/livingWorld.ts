import { Vector3 } from 'three';

/**
 * v3.0 Pillar 3 — Living Landmarks. Pure, dt-driven motion maths shared by the engine and its
 * tests: Clocktower hands / gear / pendulum, the breathing Forge hearth and the Snow-Dome swirl.
 * Nothing here owns a mesh — every part is drawn into pools that already exist.
 */

/** v5.2: the one interactive prop inside each walk-in biome interior. */
export interface InteriorPropSpec {
  readonly id: string;
  /** Short kid-readable prompt, e.g. "Crystal Healing Station". */
  readonly label: string;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  /** Sparkle palette of its burst. */
  readonly colors: readonly number[];
}

/**
 * v5.2 walk-in biome interior. The box is the clear air of the room (inside faces of the walls,
 * floor top to ceiling underside) in world units. Violet enters through `door`, an always-open
 * doorway on one wall; the 3rd-person chase camera is pulled inside the box while she is in it.
 */
export interface InteriorZone {
  readonly id: string;
  readonly name: string;
  /** Hex-star biome: 1..5 = homework biome (its Bridge Gate), 6 = Crown Citadel (5/5). */
  readonly biome: number;
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number;
  readonly maxZ: number;
  readonly floorY: number;
  readonly ceilY: number;
  readonly door: {
    /** Centre of the doorway on the wall line. */
    readonly x: number;
    readonly z: number;
    /** Outward unit normal (points from the room to the outdoors). */
    readonly nx: number;
    readonly nz: number;
    readonly width: number;
    readonly height: number;
  };
  readonly prop: InteriorPropSpec;
}

/** Reach (world units) of an interior prop's `E` / click prompt. */
export const INTERIOR_PROP_REACH = 2.6;

/** The interior whose room box contains (x, z), widened by `margin`. */
export function interiorAt(zones: readonly InteriorZone[], x: number, z: number, margin = 0): InteriorZone | undefined {
  for (const zone of zones) {
    if (x > zone.minX - margin && x < zone.maxX + margin && z > zone.minZ - margin && z < zone.maxZ + margin) return zone;
  }
  return undefined;
}

/**
 * Pulls a chase-camera position inside a room: the boom from `head` to `camera` is shortened where
 * it would leave the room box (walls and ceiling, less a small margin), so the lens never ends up
 * behind an exterior wall or above the roof. Returns `out` (may alias `camera`).
 */
export function clampCameraToInterior(
  zone: InteriorZone, head: Vector3, camera: Vector3, out: Vector3 = new Vector3(), margin = 0.4,
): Vector3 {
  const lo = [zone.minX + margin, zone.floorY + 0.45, zone.minZ + margin];
  const hi = [zone.maxX - margin, zone.ceilY - 0.3, zone.maxZ - margin];
  const h = [head.x, head.y, head.z];
  const c = [camera.x, camera.y, camera.z];
  let t = 1;
  for (let a = 0; a < 3; a++) {
    // A head hugging a wall is nudged inside first so the boom always starts in the room
    h[a] = Math.min(hi[a], Math.max(lo[a], h[a]));
    const d = c[a] - h[a];
    if (d > 1e-6) t = Math.min(t, (hi[a] - h[a]) / d);
    else if (d < -1e-6) t = Math.min(t, (lo[a] - h[a]) / d);
  }
  t = Math.max(0, Math.min(1, t));
  return out.set(h[0] + (c[0] - h[0]) * t, h[1] + (c[1] - h[1]) * t, h[2] + (c[2] - h[2]) * t);
}

/** True when a point sits inside the room's air (used by tests and the QA snapshot). */
export function insideInterior(zone: InteriorZone, p: { x: number; y: number; z: number }, slack = 0.001): boolean {
  return p.x >= zone.minX - slack && p.x <= zone.maxX + slack &&
    p.z >= zone.minZ - slack && p.z <= zone.maxZ + slack &&
    p.y >= zone.floorY - slack && p.y <= zone.ceilY + slack;
}

export const FIREFLY_GOLD = 0xffd966;
export const FIREFLY_TEAL = 0x5eead4;
/** Golden clock hands & clockwork (drawn in the shared Meadow voxel pool). */
export const CLOCK_GOLD = 0xffc23a;
export const CLOCK_GOLD_PALE = 0xffe9a3;
/** Exterior gear: radians per second (the small counter-gear turns the other way, faster). */
export const CLOCK_GEAR_SPEED = 0.42;

/** Wall-clock seconds since local midnight: the tower starts on the real time, then runs on dt. */
export function wallClockSeconds(now: Date = new Date()): number {
  return now.getHours() * 3600 + now.getMinutes() * 60 + now.getSeconds() + now.getMilliseconds() / 1000;
}

/** Seconds since midnight → hand sweep in radians, clockwise from 12 o'clock. */
export function clockAngles(seconds: number): { hour: number; minute: number } {
  const s = ((seconds % 43200) + 43200) % 43200;
  return { minute: ((s % 3600) / 3600) * Math.PI * 2, hour: (s / 43200) * Math.PI * 2 };
}

/** Pendulum swing (radians either side of plumb). */
export function pendulumAngle(t: number): number {
  return Math.sin(t * 2.05) * 0.3;
}

/** Forge hearth: a slow warm breath (0..1) with a faint crackle riding on top. */
export function forgeBreath(t: number): number {
  const breath = 0.5 + 0.5 * Math.sin(t * 1.3);
  const crackle = 0.06 * Math.sin(t * 9.1) * Math.sin(t * 5.3);
  return Math.min(1, Math.max(0, breath * 0.9 + 0.05 + crackle));
}

/**
 * One firefly of the Snow-Dome swirl. Every light keeps its own lane, speed and bob, all turning
 * the same way, so the swarm reads as a slow golden-teal vortex that never leaves the glass.
 */
export function domeFirefly(i: number, t: number, center: Vector3, radius: number, out: Vector3 = new Vector3()): Vector3 {
  const seed = i * 2.399963;
  const lane = 0.28 + 0.62 * ((i * 0.618034) % 1);
  const speed = 0.55 + 0.4 * ((i * 0.37) % 1);
  const a = seed + t * speed;
  const r = radius * lane * (0.82 + 0.18 * Math.sin(t * 0.9 + seed));
  return out.set(
    center.x + Math.cos(a) * r,
    center.y + 0.4 + 0.75 * Math.sin(t * 0.62 + seed * 1.7),
    center.z + Math.sin(a) * r,
  );
}
