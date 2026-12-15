import { Ray, Vector3 } from 'three';
import type { PlacedBlock } from '../state/storage';
import { BLOCK_SIZE, TERRACE_CENTER } from './buildTerrace';

const STEP = 0.25;
const WIDTH = 256;
const COUNT = WIDTH * WIDTH;
const VOID = -999;
const index = (x: number, z: number) =>
  Math.abs(x) >= 32 || Math.abs(z) >= 32 ? -1 :
    Math.floor(x / STEP) + 128 + WIDTH * (Math.floor(z / STEP) + 128);
const world = (n: number) => (n - 127.5) * STEP;
const xAt = (i: number) => world(i % WIDTH);
const zAt = (i: number) => world(Math.floor(i / WIDTH));

/** Bake before culling the sculpt. The pet graph and Violet use the same dry top faces. */
export class WalkMap {
  private floor = new Float32Array(COUNT);
  private span = new Uint8Array(COUNT);
  private deck = new Map<number, PlacedBlock>();
  solid = [false, false, false, false, false];

  constructor(sample: (x: number, z: number) => number, spanAt?: (x: number, z: number) => number) {
    const raw = new Float32Array(COUNT);
    for (let i = 0; i < COUNT; i++) {
      raw[i] = sample(xAt(i), zAt(i));
      this.span[i] = spanAt?.(xAt(i), zAt(i)) ?? 0;
    }
    // Reserve a body radius at walls, water and the exposed edge.
    this.floor.fill(VOID);
    for (let i = WIDTH + 1; i < COUNT - WIDTH - 1; i++) {
      const y = raw[i];
      if (y === VOID) continue;
      if ([1,-1,WIDTH,-WIDTH,WIDTH+1,WIDTH-1,-WIDTH+1,-WIDTH-1].every(d =>
        raw[i+d] !== VOID && raw[i+d] <= y + 1.25)) this.floor[i] = y;
    }
  }

  setBlocks(blocks: readonly PlacedBlock[]): void {
    this.deck.clear();
    for (const block of blocks) {
      const key = block.x + 12 * block.z;
      if ((this.deck.get(key)?.y ?? -1) < block.y) this.deck.set(key, block);
    }
  }

  blockAt(x: number, z: number): PlacedBlock | undefined {
    const col = Math.floor((x - TERRACE_CENTER.x) / BLOCK_SIZE + 6);
    const row = Math.floor((z - TERRACE_CENTER.z) / BLOCK_SIZE + 6);
    if (col >= 0 && col < 12 && row >= 0 && row < 12) return this.deck.get(col + row * 12);
  }

  height(x: number, z: number): number {
    const i = index(x, z);
    if (i < 0 || (this.span[i] && !this.solid[this.span[i] - 1])) return VOID;
    const y = this.floor[i];
    if (y === VOID || !this.deck.size) return y;
    const b = this.blockAt(x, z);
    return b ? TERRACE_CENTER.y + (b.y + 1) * BLOCK_SIZE : y;
  }

  pick(ray: Ray): Vector3 | null {
    const p = new Vector3();
    for (let d = 0; d < 80; d += 0.06) {
      ray.at(d, p);
      const y = this.height(p.x, p.z);
      if (p.y < -1) break;
      if (p.y <= y && p.y >= y - 0.1) return p.setY(y);
    }
    return null;
  }

  /** Search on taps only. Cardinal links keep paths out of diagonally touching walls. */
  route(from: Vector3, goal: Vector3): Vector3[] {
    const start = index(from.x, from.z);
    const end = index(goal.x, goal.z);
    if (start < 0 || end < 0 || this.height(from.x,from.z) === VOID || this.height(goal.x,goal.z) === VOID) return [];
    const prev = new Int32Array(COUNT).fill(-1);
    const queue = [start];
    prev[start] = start;
    for (let k = 0; k < queue.length && prev[end] < 0; k++) {
      const i = queue[k];
      const y = this.height(xAt(i), zAt(i));
      for (const n of [i-1, i+1, i-WIDTH, i+WIDTH]) {
        if (prev[n] !== -1 || Math.abs(y - this.height(xAt(n), zAt(n))) > 1) continue;
        prev[n] = i;
        queue.push(n);
      }
    }
    if (prev[end] < 0) return [];
    const path = [goal.clone()];
    for (let n = end; n !== start; n = prev[n]) {
      const p = prev[n];
      if (n - p !== p - prev[p]) path.push(new Vector3(xAt(p), this.height(xAt(p), zAt(p)), zAt(p)));
    }
    return path.reverse();
  }
}

export function companionTarget(w: Walker): Vector3 {
  const p = w.position;
  // Stand just off the heel on wide ground. Tuck in single-file on narrow spans.
  const s = Math.sin(w.heading), c = Math.cos(w.heading);
  for (const side of [0.95,-0.95,0]) {
    const x = p.x - s*0.85 - c*side;
    const z = p.z - c*0.85 + s*side;
    const h = w.map.height(x,z);
    if (Math.abs(h-p.y) <= 1) return new Vector3(x,h,z);
  }
  return p.clone();
}

export function companionTravel(distance: number, dt: number): number {
  return Math.min(distance, dt * Math.max(6, distance * 2));
}

export const GLIDE_GRAVITY = 3.2;
export const NORMAL_GRAVITY = 17;
export const GLIDE_MAX_DESCENT = -1.35;

export class Walker {
  readonly position: Vector3;
  heading = Math.PI;
  lift = 0;
  velocity = 0;
  moving = false;
  gliding = false;
  /** Smooth 0..1 Crystal-Wing unfold factor driven by glide state. */
  wingOpen = 0;
  /** True on the exact tick Violet touches down after being airborne. */
  justLanded = false;
  /** True when the touch-down came out of a Crystal-Wing glide. */
  landedFromGlide = false;
  private contact?: PlacedBlock;
  private path: Vector3[] = [];
  private wasGliding = false;

  constructor(readonly map: WalkMap, readonly spawn: Vector3) {
    this.position = spawn.clone();
  }

  walkTo(goal: Vector3): boolean {
    this.path = this.map.route(this.position, goal);
    return this.path.length > 0;
  }

  stop(): void {
    this.path = [];
    this.moving = false;
  }

  jump(): void {
    if (!this.lift && !this.velocity) this.velocity = 6.8;
  }

  step(dt: number, dx: number, dz: number, glide: boolean): PlacedBlock | undefined {
    const p = this.position;
    this.justLanded = false;
    this.landedFromGlide = false;
    if (this.map.height(p.x, p.z) < -100) {
      p.copy(this.spawn);
      this.lift = 0;
      this.velocity = 0;
      this.gliding = false;
      this.wasGliding = false;
      this.stop();
    }
    if (dx || dz) this.path = [];
    const goal = this.path[0];
    if (goal) {
      dx = goal.x - p.x;
      dz = goal.z - p.z;
    }
    const wasAirborne = this.lift > 0.02;
    const glideNow = glide && this.lift > 0.05 && this.velocity <= 1.2;
    this.gliding = glideNow;
    if (glideNow) this.wasGliding = true;
    const len = Math.hypot(dx, dz);
    const speed = glideNow ? 5.8 : 4.6;
    const travel = Math.min(dt * speed, goal ? len : Infinity);
    this.moving = false;
    const absYBefore = p.y + this.lift;
    if (len > 0.001) {
      this.heading = Math.atan2(dx, dz);
      const steps = Math.ceil(travel / 0.1);
      for (let i = 0; i < steps; i++) {
        const x = p.x + dx / len * travel / steps;
        const z = p.z + dz / len * travel / steps;
        const h = this.map.height(p.x, p.z);
        const hx = this.map.height(x, p.z);
        const canCross = (nextH: number, curH: number): boolean => {
          if (nextH < -100) return false; // Hard rim clamp: never enter the void!
          if (Math.abs(nextH - curH) <= 1) return true;
          // Airborne leap/glide: allow soaring off upper terraces onto LOWER valid ground only.
          // Climbing up stays bound by the 1-block step rule so jumps never scale walls/roofs.
          return this.lift > 0.05 && nextH < curH;
        };
        if (canCross(hx, h)) p.x = x;
        const curH = this.map.height(p.x, p.z);
        const hz = this.map.height(p.x, z);
        if (canCross(hz, curH)) p.z = z;
      }
      this.moving = true;
    }
    if (goal && Math.hypot(p.x-goal.x,p.z-goal.z) < 0.005) this.path.shift();
    const ground = this.map.height(p.x, p.z);
    if (this.lift > 0.05 && ground > -100 && Math.abs(ground - p.y) > 0.5) {
      // Seamless altitude handoff when gliding across a terrace drop!
      this.lift = Math.max(0, absYBefore - ground);
      p.y = ground;
    } else {
      p.y = Math.max(ground - 0.02, p.y + (ground - p.y) * (1 - Math.exp(-24 * dt)));
    }
    const grav = glideNow ? GLIDE_GRAVITY : NORMAL_GRAVITY;
    this.velocity -= grav * dt;
    if (glideNow && this.velocity < GLIDE_MAX_DESCENT) {
      this.velocity = Math.max(GLIDE_MAX_DESCENT, this.velocity + 24 * dt);
      if (this.velocity < GLIDE_MAX_DESCENT) this.velocity = GLIDE_MAX_DESCENT;
    }
    this.lift = Math.max(0, this.lift + dt * this.velocity);
    const wingGoal = this.gliding && this.lift > 0.05 ? 1 : 0;
    this.wingOpen += (wingGoal - this.wingOpen) * (1 - Math.exp(-dt * (wingGoal ? 16 : 11)));
    if (this.wingOpen < 0.004 && !wingGoal) this.wingOpen = 0;
    if (this.lift > 0) return;
    if (wasAirborne) {
      this.justLanded = true;
      this.landedFromGlide = this.wasGliding;
    }
    this.gliding = false;
    this.wasGliding = false;
    this.velocity = 0;
    const block = this.map.blockAt(p.x, p.z);
    if (block === this.contact) return;
    this.contact = block;
    if (block?.type === 'star_bounce') this.velocity = 10;
    return block;
  }
}
