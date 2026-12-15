import { Vector3 } from 'three';

/**
 * v3.0 Pillar 3 — Living Landmarks. Pure, dt-driven motion maths shared by the engine and its
 * tests: Clocktower hands / gear / pendulum, the breathing Forge hearth and the Snow-Dome swirl.
 * Nothing here owns a mesh — every part is drawn into pools that already exist.
 */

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
