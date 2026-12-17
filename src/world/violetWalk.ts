import { Ray, Vector3 } from 'three';
import { BUILD_GRID_X, type PlacedBlock } from '../state/storage';
import { BLOCK_SIZE, TERRACE_CENTER, GRID_ORIGIN, cellCenter, isValidBuildCoord } from './buildTerrace';

const BODY = 1.91;
const WALK_SPEED = 4.6;
const SKY_SPEED = WALK_SPEED * 1.6;
const HOP_SECONDS = 0.46;
const HOP_HEIGHT = 1.65;
const RADIUS = 0.18;
const EPS = 0.001;
const top = (b: PlacedBlock) => TERRACE_CENTER.y + (b.y + 1) * BLOCK_SIZE;
const STEP = 0.5;
const HALF = 264;
const WIDTH = HALF * 2; // 528 cells * 0.5u = 264u x 264u navigable envelope ([-132, +132]) for the v5.0 mega-landmass
const COUNT = WIDTH * WIDTH;
const VOID = -999;
const ZONE_CELL = 8;

/** Bit `n` of a gate mask = "needs homework Station n + 1" (bits 0..4). `GATE_ALL` = all five (Crown Citadel). */
export const GATE_ALL = 31;
export const gateBit = (station: number): number => 1 << (station - 1);
/**
 * v6 Weekly Ring: flag bit for an "any-of" cell (the middle of an outer-ring span). The cell is
 * open as soon as ANY of its station bits is finished today; plain masks still need ALL of them.
 */
export const GATE_ANY = 128;

/** Station bits of a gate mask that still lock it, given the bits of unfinished stations. */
export function gateLockedBits(mask: number, locked: number): number {
  if (!mask) return 0;
  const need = mask & GATE_ALL;
  if (mask & GATE_ANY) return (need & ~locked) ? 0 : need & locked;
  return need & locked;
}

interface SkyRoute {
  path: Vector3[];
  marker: Vector3;
  blockedStationId: number | null;
  crown: boolean;
}

/**
 * v5.0 walk-through playground toys. Ground toys fire while Violet stands inside the disc; `ring`
 * is a floating hoop she has to glide through (sphere test around `y`).
 */
export type PlayZoneKind = 'geyser' | 'bounce' | 'piano' | 'ice' | 'bell' | 'ring';

export interface PlayZone {
  readonly id: string;
  readonly kind: PlayZoneKind;
  /** Biome the toy lives on: 0 = Sanctuary, 1..5 = homework biome, 6 = Crown Citadel, 7 = outer ring. */
  readonly biome: number;
  readonly x: number;
  /** Ground height for floor toys, hoop centre for `ring`. */
  readonly y: number;
  readonly z: number;
  readonly r: number;
  /** Launch velocity (geyser / bounce) or speed multiplier (ice / ring). */
  readonly power: number;
  /** Rising chime step (piano keys, sky rings, bounce chains). */
  readonly note: number;
}
const index = (x: number, z: number) =>
  Math.abs(x) >= HALF * STEP || Math.abs(z) >= HALF * STEP ? -1 :
    Math.floor(x / STEP) + HALF + WIDTH * (Math.floor(z / STEP) + HALF);
const world = (n: number) => (n - HALF + 0.5) * STEP;
const xAt = (i: number) => world(i % WIDTH);
const zAt = (i: number) => world(Math.floor(i / WIDTH));
const RING = [1, -1, WIDTH, -WIDTH, WIDTH + 1, WIDTH - 1, -WIDTH + 1, -WIDTH - 1];

/** Index of the 0.5u walk cell under (x, z), or -1 outside the navigable envelope. */
export const walkCellIndex = (x: number, z: number): number => index(x, z);
/** World-space centre of a walk cell (inverse of `walkCellIndex`). */
export const walkCellCenter = (i: number): { x: number; z: number } => ({ x: xAt(i), z: zAt(i) });

export interface NavigableBounds {
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number;
  readonly maxZ: number;
  readonly spanX: number;
  readonly spanZ: number;
  readonly walkableCells: number;
}

/** Bake before culling the sculpt. The pet graph and Violet use the same dry top faces. */
export class WalkMap {
  private floor = new Float32Array(COUNT);
  /** Un-eroded sampled heights. Kept so choppable props can clear and restore their cells live. */
  private raw: Float32Array;
  /** Slideable scenery only. Companions read this map but never occupy collision cells. */
  private blocked = new Uint8Array(COUNT);
  private pockets = new Set<number>();
  private span = new Uint8Array(COUNT);
  private deck = new Map<number, PlacedBlock[]>();
  private zoneGrid = new Map<number, PlayZone[]>();
  zones: readonly PlayZone[] = [];
  revision = 0;
  /** `solid[n]` = homework Station n + 1 is done: its bridge is built and its biome's wind barrier is down. */
  solid = [false, false, false, false, false];
  readonly gateSites = new Map<number, { pedestal: Vector3; stand: Vector3 }>();
  isCrownBridge?: (x: number, z: number) => boolean;

  /**
   * `gateAt` returns the Bridge-Gate mask of a cell: 0 = always open (Sanctuary + Pip's Yard),
   * otherwise one bit per homework station that must be finished before the cell is walkable.
   */
  constructor(sample: (x: number, z: number) => number, gateAt?: (x: number, z: number) => number) {
    const raw = this.raw = new Float32Array(COUNT);
    for (let i = 0; i < COUNT; i++) {
      raw[i] = sample(xAt(i), zAt(i));
      this.span[i] = gateAt?.(xAt(i), zAt(i)) ?? 0;
    }
    // Reserve a body radius at walls, water and the exposed edge.
    this.floor.fill(VOID);
    for (let i = WIDTH + 1; i < COUNT - WIDTH - 1; i++) this.refloor(i);
  }

  /** Re-derive one eroded floor cell from the raw sample and the obstacle overlay. */
  private refloor(i: number): void {
    if (i < WIDTH + 1 || i >= COUNT - WIDTH - 1) return;
    const raw = this.raw, blocked = this.blocked;
    const y = raw[i];
    let open = y !== VOID && !blocked[i];
    for (let k = 0; open && k < 8; k++) {
      const n = i + RING[k];
      if (raw[n] === VOID || blocked[n] || raw[n] > y + 1.25) open = false;
    }
    this.floor[i] = open ? y : VOID;
  }

  /**
   * v5.2 choppable props. `solid = true` stands a trunk / rock on the given walk cells,
   * `false` clears it again (chopped): the cells and their body-radius ring re-open at once.
   */
  setObstacle(cells: readonly number[], solid: boolean): void {
    const blocked = this.blocked;
    for (const i of cells) {
      if (i < 0 || i >= COUNT) continue;
      blocked[i] = solid ? Math.min(255, blocked[i] + 1) : Math.max(0, blocked[i] - 1);
    }
    for (const i of cells) {
      if (i < 0 || i >= COUNT) continue;
      this.refloor(i);
      for (let k = 0; k < 8; k++) this.refloor(i + RING[k]);
    }
    // The eroded ring can leave a one-cell notch between a trunk and
    // another prop or wall. Round off its entrance, and reopen it on chop.
    // Read the unrounded floor so the correction never cascades down a path.
    for (const i of cells) {
      if (i < 0 || i >= COUNT) continue;
      for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++) {
        const n = i + dz * WIDTH + dx;
        if (n < 0 || n >= COUNT) continue;
        this.pockets.delete(n);
        if (this.floor[n] === VOID) continue;
        let exits = 0, nearProp = false;
        for (let k = 0; k < 4; k++) {
          const j = n + RING[k];
          if (Math.abs(this.floor[n] - this.floor[j]) <= 1) exits++;
          else nearProp ||= this.propAtOrAdjacent(j);
        }
        if (nearProp && exits < 2) this.pockets.add(n);
      }
    }
    this.revision++;
  }

  /** True while a slideable prop stands on the walk cell under (x, z). */
  obstacleAt(x: number, z: number): boolean {
    const i = index(x, z);
    return i >= 0 && this.blocked[i] > 0;
  }

  /**
   * True when (x, z) is refused because of a slender post or choppable prop: its cell or the body-radius ring
   * round it. Walls, fences, placed blocks and the void never count, so they stay dead stops.
   */
  obstacleNear(x: number, z: number): boolean {
    const i = index(x, z);
    return i >= 0 && (this.pockets.has(i) || this.propAtOrAdjacent(i));
  }

  private propAtOrAdjacent(i: number): boolean {
    if (this.blocked[i]) return true;
    for (let k = 0; k < 8; k++) if (this.blocked[i + RING[k]]) return true;
    return false;
  }

  setBlocks(blocks: readonly PlacedBlock[]): void {
    this.deck.clear();
    this.revision++;
    for (const block of blocks) {
      const key = block.x + BUILD_GRID_X * block.z;
      const stack = this.deck.get(key) ?? [];
      stack.push(block);
      this.deck.set(key, stack);
    }
    for (const stack of this.deck.values()) stack.sort((a,b) => b.y - a.y);
  }

  private column(x: number, z: number) {
    if (!this.deck.size) return;
    const col = Math.floor((x - TERRACE_CENTER.x) / BLOCK_SIZE + GRID_ORIGIN);
    const row = Math.floor((z - TERRACE_CENTER.z) / BLOCK_SIZE + GRID_ORIGIN);
    if (isValidBuildCoord(col, 0, row)) return this.deck.get(col + row * BUILD_GRID_X);
  }

  blockAt(x: number, z: number, maxTop = Infinity): PlacedBlock | undefined {
    return this.column(x,z)?.find(b => top(b) <= maxTop + EPS);
  }

  /** Mask of the homework stations still unfinished (bit n = Station n + 1). */
  private lockedBits(): number {
    const s = this.solid;
    return (s[0] ? 0 : 1) | (s[1] ? 0 : 2) | (s[2] ? 0 : 4) | (s[3] ? 0 : 8) | (s[4] ? 0 : 16);
  }

  terrainHeight(x: number, z: number): number {
    const i = index(x, z);
    if (i < 0 || gateLockedBits(this.span[i], this.lockedBits())) return VOID;
    return this.pockets.has(i) ? VOID : this.floor[i];
  }

  /** Only queried on a one-way leap. Allow open lower ledges, but reject small
   * basins surrounded by cliffs, locked gates or props. Use cardinal steps just
   * like the walker, so a diagonal crack doesn't count as an exit. */
  hasLandingRoom(x: number, z: number): boolean {
    const start = index(x, z);
    if (start < 0 || this.terrainHeight(x, z) === VOID) return false;
    const seen = new Set([start]);
    for (const i of seen) {
      for (let k = 0; k < 4; k++) {
        const n = i + RING[k];
        if (seen.has(n)) continue;
        const h = this.terrainHeight(xAt(n), zAt(n));
        if (h === VOID || Math.abs(h - this.floor[i]) > 1) continue;
        seen.add(n);
        // 64 half-unit cells = 16 square units of connected, reversible footing.
        if (seen.size >= 64) return true;
      }
    }
    return false;
  }

  /** Floor height ignoring every Bridge Gate (seats props on biomes that are still sealed). */
  baseHeight(x: number, z: number): number {
    const i = index(x, z);
    return i < 0 || this.pockets.has(i) ? VOID : this.floor[i];
  }

  /**
   * Wind-barrier probe: the lowest unfinished station (1..5) sealing real ground at (x, z),
   * or 0 when the cell is open or simply empty sky.
   */
  lockedGateAt(x: number, z: number): number {
    const i = index(x, z);
    if (i < 0 || this.floor[i] === VOID) return 0;
    const locked = gateLockedBits(this.span[i], this.lockedBits());
    if (!locked) return 0;
    for (let n = 0; n < 5; n++) if (locked & (1 << n)) return n + 1;
    return 0;
  }

  /** Raw gate mask of a cell (0 = always open). */
  gateMaskAt(x: number, z: number): number {
    const i = index(x, z);
    return i < 0 ? 0 : this.span[i];
  }

  setZones(zones: readonly PlayZone[]): void {
    this.zones = zones;
    this.zoneGrid.clear();
    for (const zone of zones) {
      const x0 = Math.floor((zone.x - zone.r) / ZONE_CELL), x1 = Math.floor((zone.x + zone.r) / ZONE_CELL);
      const z0 = Math.floor((zone.z - zone.r) / ZONE_CELL), z1 = Math.floor((zone.z + zone.r) / ZONE_CELL);
      for (let cx = x0; cx <= x1; cx++) for (let cz = z0; cz <= z1; cz++) {
        const key = (cx + 512) * 1024 + cz + 512;
        const list = this.zoneGrid.get(key);
        if (list) list.push(zone);
        else this.zoneGrid.set(key, [zone]);
      }
    }
  }

  zonesNear(x: number, z: number): readonly PlayZone[] | undefined {
    if (!this.zoneGrid.size) return;
    return this.zoneGrid.get((Math.floor(x / ZONE_CELL) + 512) * 1024 + Math.floor(z / ZONE_CELL) + 512);
  }

  /** Bounding envelope of all currently walkable cells (respects sealed Bridge Gates). */
  getNavigableBounds(includeLockedSpans = false): NavigableBounds {
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    let walkableCells = 0;
    const locked = this.lockedBits();
    for (let i = 0; i < COUNT; i++) {
      if (this.floor[i] === VOID || this.pockets.has(i)) continue;
      if (!includeLockedSpans && gateLockedBits(this.span[i], locked)) continue;
      const x = xAt(i);
      const z = zAt(i);
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (z < minZ) minZ = z;
      if (z > maxZ) maxZ = z;
      walkableCells++;
    }
    if (!walkableCells) {
      return { minX: 0, maxX: 0, minZ: 0, maxZ: 0, spanX: 0, spanZ: 0, walkableCells: 0 };
    }
    return { minX, maxX, minZ, maxZ, spanX: maxX - minX, spanZ: maxZ - minZ, walkableCells };
  }

  height(x: number, z: number, maxTop = Infinity): number {
    const y = this.terrainHeight(x,z);
    if (y === VOID || !this.deck.size) return y;
    const b = this.blockAt(x, z, maxTop);
    return b ? top(b) : y;
  }

  /** Lowest solid underside above the feet. Sample the four corners of the body. */
  ceiling(x: number, z: number, feet: number, radius = RADIUS): number {
    let roof = Infinity;
    if (!this.deck.size) return roof;
    for (const dx of [-radius, radius]) for (const dz of [-radius, radius]) {
      const stack = this.column(x + dx, z + dz);
      if (stack) for (const b of stack) {
        if (top(b) > feet + EPS) roof = Math.min(roof, top(b) - BLOCK_SIZE);
      }
    }
    return roof;
  }

  /** One placed half-unit step, or the island's original one-unit terrain allowance. */
  cross(x: number, z: number, feet: number, airborne = false, body = BODY, radius = RADIUS): number {
    let y = this.height(x, z, feet + (airborne ? 0 : BLOCK_SIZE));
    if (y === VOID || y > feet + 1) return VOID;
    if (!this.deck.size) return y;
    // A step supports her leading foot before the centre enters its cell.
    for (const dx of [-radius, radius]) for (const dz of [-radius, radius]) {
      const b = this.blockAt(x+dx,z+dz,feet + (airborne ? 0 : BLOCK_SIZE));
      if (b) y = Math.max(y,top(b));
    }
    const standing = Math.max(feet,y);
    return this.ceiling(x,z,standing,radius) < standing + body - EPS ? VOID : y;
  }

  pick(ray: Ray, skyMap = false): Vector3 | null {
    const p = new Vector3();
    // The overview camera can be 420 units out, plus the far side of the island.
    for (let d = 0; d < (skyMap ? 640 : 150); d += 0.08) {
      ray.at(d, p);
      if (p.y < -2) break;
      const y = skyMap && this.lockedGateAt(p.x, p.z)
        ? this.baseHeight(p.x, p.z) : this.height(p.x, p.z, p.y + 0.1);
      if (p.y <= y && p.y >= y - 0.14) return p.setY(y);
    }
    return null;
  }

  /** Search on taps only. Cardinal A* keeps paths out of diagonally touching walls while staying instant across 150u+ bridges. */
  route(from: Vector3, goal: Vector3, body = BODY, radius = RADIUS): Vector3[] {
    return this.search(from, goal, body, radius, false);
  }

  skyRoute(from: Vector3, goal: Vector3): SkyRoute | null {
    const path = this.route(from, goal);
    if (path.length) return { path, marker: goal, blockedStationId: null, crown: false };
    if (this.baseHeight(goal.x, goal.z) <= VOID || !this.lockedGateAt(goal.x, goal.z)) return null;

    // Keep every cell on this pass. A compressed straightaway can span multiple locks.
    const full = this.search(from, goal, BODY, RADIUS, true);
    const cut = full.findIndex(p => this.lockedGateAt(p.x, p.z));
    if (cut < 0) return null;
    const barrier = full[cut];
    const id = this.lockedGateAt(barrier.x, barrier.z);
    const crown = this.gateMaskAt(barrier.x, barrier.z) === GATE_ALL ||
      !!this.isCrownBridge?.(barrier.x, barrier.z);
    const site = !crown && this.gateSites.get(id);
    const prefix = full.slice(0, cut);
    // Radial pedestals are offset from the deck. Turn off the safe prefix near
    // the mouth, checking each half-cell of the final approach with locks ON.
    // The Crown and outer links have no adjacent pedestal, so stop at the actual seal.
    if (site && site.pedestal.distanceTo(barrier) < 8) {
      for (let i = Math.max(0, cut - 16); i <= cut; i++) {
        const start = prefix[i - 1] ?? from;
        const approach = this.gateApproach(start, site.stand);
        if (approach) return {
          path: prefix.slice(0, i).concat(approach), marker: site.pedestal, blockedStationId: id, crown,
        };
      }
    }
    return { path: prefix, marker: barrier, blockedStationId: id, crown };
  }

  private gateApproach(start: Vector3, stand: Vector3): Vector3[] | null {
    for (const first of ['x', 'z'] as const) {
      const corner = start.clone();
      corner[first] = stand[first];
      const p = start.clone();
      let clear = true;
      for (const end of [corner, stand]) {
        const n = Math.ceil(p.distanceTo(end) / (STEP / 2));
        for (let i = n; i > 0; i--) {
          const x = p.x + (end.x - p.x) / i, z = p.z + (end.z - p.z) / i;
          const y = this.cross(x, z, p.y);
          if (y === VOID || Math.abs(y - p.y) > 1) { clear = false; break; }
          p.set(x, y, z);
        }
        if (!clear) break;
      }
      if (clear) return [corner, stand];
    }
    return null;
  }

  private search(from: Vector3, goal: Vector3, body: number, radius: number, ignoreLocks: boolean): Vector3[] {
    const start = index(from.x, from.z), end = index(goal.x, goal.z);
    const endHeight = ignoreLocks ? this.baseHeight(goal.x, goal.z) : this.height(goal.x, goal.z);
    if (start < 0 || end < 0 || this.height(from.x, from.z) === VOID || endHeight === VOID) return [];
    const endCol = end % WIDTH, endRow = Math.floor(end / WIDTH);
    const heuristic = (cell: number) =>
      Math.abs((cell % WIDTH) - endCol) + Math.abs(Math.floor(cell / WIDTH) - endRow);
    // A roof and the space below it are different vertices at the same X/Z.
    const cells = [start], levels = [from.y], prev = [-1], gCost = [0];
    const heapNodes = [0], heapF = [heuristic(start)];
    const heapPush = (node: number, f: number) => {
      let idx = heapNodes.length;
      heapNodes.push(node);
      heapF.push(f);
      while (idx > 0) {
        const parent = (idx - 1) >> 1;
        if (heapF[parent] <= f) break;
        heapNodes[idx] = heapNodes[parent];
        heapF[idx] = heapF[parent];
        idx = parent;
      }
      heapNodes[idx] = node;
      heapF[idx] = f;
    };
    const heapPop = (): number => {
      const topNode = heapNodes[0];
      const lastNode = heapNodes.pop()!;
      const lastF = heapF.pop()!;
      if (heapNodes.length > 0) {
        let idx = 0;
        const len = heapNodes.length;
        while (true) {
          const left = idx * 2 + 1;
          const right = left + 1;
          let smallest = idx;
          if (left < len && heapF[left] < lastF) smallest = left;
          if (right < len && heapF[right] < (smallest === idx ? lastF : heapF[left])) smallest = right;
          if (smallest === idx) break;
          heapNodes[idx] = heapNodes[smallest];
          heapF[idx] = heapF[smallest];
          idx = smallest;
        }
        heapNodes[idx] = lastNode;
        heapF[idx] = lastF;
      }
      return topNode;
    };
    const key = (i: number, y: number) => i + COUNT * Math.round(y / STEP);
    const bestG = new Map<number, number>([[key(start, from.y), 0]]);
    while (heapNodes.length > 0) {
      const k = heapPop();
      const i = cells[k], y = levels[k], g = gCost[k];
      if (g > (bestG.get(key(i, y)) ?? Infinity)) continue;
      if (i === end && Math.abs(goal.y - y) < 0.51) {
        const path = [goal.clone()];
        for (let n = k; prev[n] > 0; n = prev[n]) {
          const p = prev[n], cell = cells[p];
          if (ignoreLocks || cells[n] - cell !== cell - cells[prev[p]] || levels[n] !== levels[p]) {
            path.push(new Vector3(xAt(cell), levels[p], zAt(cell)));
          }
        }
        return path.reverse();
      }
      const col = i % WIDTH;
      const nextG = g + 1;
      for (const n of [col > 0 ? i - 1 : -1, col + 1 < WIDTH ? i + 1 : -1, i - WIDTH, i + WIDTH]) {
        if (n < 0 || n >= COUNT) continue;
        const x = xAt(n), z = zAt(n);
        // Keep player-built walls on the ungated terrace solid on both passes.
        const h = ignoreLocks && (!this.deck.size || this.span[n])
          ? this.baseHeight(x, z) : this.cross(x, z, y, false, body, radius);
        if (h === VOID || Math.abs(y - h) > 1) continue;
        const nk = key(n, h);
        if (nextG >= (bestG.get(nk) ?? Infinity)) continue;
        bestG.set(nk, nextG);
        const nodeIdx = cells.length;
        cells.push(n);
        levels.push(h);
        prev.push(k);
        gCost.push(nextG);
        heapPush(nodeIdx, nextG + heuristic(n));
      }
    }
    return [];
  }
}

export function companionTarget(w: Walker): Vector3 {
  const p = w.position;
  // Stand just off the heel on wide ground. Tuck in single-file on narrow spans.
  const s = Math.sin(w.heading), c = Math.cos(w.heading);
  for (const side of [1.65, -1.65, 0.95, -0.95, 0]) {
    const x = p.x - s*0.85 - c*side;
    const z = p.z - c*0.85 + s*side;
    const h = w.map.cross(x,z,p.y,false,0.85,0.11);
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
/** Seconds of glide speed boost a Sky-Ring / Glide Boost Ring grants. */
export const RING_BOOST_SECONDS = 1.3;
/** Threading a ring eases her sink rate to this for a moment (a gentle float, never a climb). */
export const RING_FLOAT = -0.6;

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
  /** Station (1..5) whose Bridge-Gate wind barrier bounced Violet back on this tick, else 0. */
  gateBump = 0;
  /** Playground toys touched on this tick (the engine turns these into chimes, puffs and pet zoomies). */
  readonly events: PlayZone[] = [];
  /** True while she is skating across frosted ice. */
  skating = false;
  /** Seconds of sky-ring glide boost left. */
  boostTime = 0;
  private contact?: PlacedBlock;
  private path: Vector3[] = [];
  private sky?: SkyRoute;
  private hopPhase = 0;
  get skyState(): 'idle' | 'hopping' | 'waiting-at-gate' {
    return !this.sky ? 'idle' : this.sky.path.length ? 'hopping' : 'waiting-at-gate';
  }
  get blockedStationId(): number | null { return this.sky?.blockedStationId ?? null; }
  get skyMarker(): Vector3 | undefined { return this.sky?.marker; }
  get crownGate(): boolean { return !!this.sky?.crown; }
  private wasGliding = false;
  private bouncing = false;
  private aloft = false;
  private bumpTime = 0;
  private bumpX = 0;
  private bumpZ = 0;
  private boostPower = 1;
  private icePower = 1;
  private lastRing = '';
  private zonePrev: string[] = [];
  private zoneNow: string[] = [];
  /** v5.2 wall-slide: which way she is currently slipping round an obstacle (-1 / 0 / +1). */
  private slideSide = 0;
  private slideTime = 0;
  /** True on ticks where the slide-around deflection carried her past a trunk or corner. */
  sliding = false;
  stuck = false;
  private heldSeconds = 0;
  private anchorX = 0;
  private anchorZ = 0;

  interruptInput(): void {
    this.heldSeconds = 0;
  }

  private trackProgress(dt: number, held: boolean, x: number, z: number): void {
    if (!held && !this.stuck) {
      this.interruptInput();
      return;
    }
    if (!this.stuck && !this.heldSeconds) {
      this.anchorX = x;
      this.anchorZ = z;
    }
    const distance = Math.hypot(this.position.x - this.anchorX, this.position.z - this.anchorZ);
    if (this.stuck) {
      if (distance >= 0.4) this.stuck = false;
      return;
    }
    this.heldSeconds = distance < 0.05 ? this.heldSeconds + dt : 0;
    if (this.heldSeconds >= 3 - 1e-9) {
      this.stuck = true;
      this.heldSeconds = 0;
      this.anchorX = this.position.x;
      this.anchorZ = this.position.z;
    }
  }

  /** Current horizontal speed multiplier from ice skating and sky-ring boosts (1 = none). */
  get speedScale(): number {
    return (this.skating ? this.icePower : 1) * (this.boostTime > 0 ? this.boostPower : 1);
  }

  overlaps(block: {x: number; y: number; z: number}): boolean {
    const c = cellCenter(block.x,block.y,block.z);
    const feet = this.position.y + this.lift;
    return Math.abs(c.x-this.position.x) < RADIUS + BLOCK_SIZE/2 &&
      Math.abs(c.z-this.position.z) < RADIUS + BLOCK_SIZE/2 &&
      c.y + BLOCK_SIZE/2 > feet + EPS && c.y - BLOCK_SIZE/2 < feet + BODY;
  }

  relocate(point: Vector3): void {
    this.stop();
    this.position.copy(point);
    this.lift = this.velocity = this.wingOpen = 0;
    this.gliding = this.wasGliding = this.bouncing = this.skating = this.aloft = false;
    this.bumpTime = this.boostTime = 0;
    this.slideSide = this.slideTime = 0;
    this.stuck = this.sliding = this.justLanded = this.landedFromGlide = false;
    this.heldSeconds = this.gateBump = 0;
    this.events.length = 0;
    this.lastRing = '';
    this.zonePrev.length = 0;
    this.contact = undefined;
  }

  /** Height she would stand at after moving her centre to (x, z), or VOID when the move is refused. */
  private probe(x: number, z: number, feet: number): number {
    const p = this.position;
    const terrain = this.map.terrainHeight(x, z);
    // Natural terraces keep the original maximum rise even at the apex of a leap.
    if (terrain === VOID || terrain > p.y + 1) return VOID;
    if (this.map.terrainHeight(p.x, p.z) > terrain + 1 &&
        (!this.lift || !this.map.hasLandingRoom(x, z))) return VOID;
    return this.map.cross(x, z, feet, this.lift > EPS);
  }

  /**
   * v5.2 smooth wall-slide. `axis` is the blocked axis and `sign` her direction along it. Looks a
   * little way to each side for a gap she could step forward through and returns the side (-1 / +1)
   * to drift towards, or 0 when it is a real wall.
   */
  private slideAround(axis: 'x' | 'z', sign: number, lateral: number, feet: number): number {
    const p = this.position;
    const sides = this.slideSide ? [this.slideSide, -this.slideSide] : lateral < 0 ? [-1, 1] : [1, -1];
    let best = 0, bestD = Infinity;
    for (const s of sides) {
      for (let d = 0.25; d <= 2.5; d += 0.25) {
        const lx = axis === 'z' ? p.x + s * d : p.x;
        const lz = axis === 'x' ? p.z + s * d : p.z;
        if (this.probe(lx, lz, feet) === VOID) break;
        const fx = axis === 'x' ? lx + sign * 0.3 : lx;
        const fz = axis === 'z' ? lz + sign * 0.3 : lz;
        if (this.probe(fx, fz, feet) === VOID) continue;
        if (d < bestD) { bestD = d; best = s; }
        break;
      }
      // Keep slipping the way she already started so she never jitters in front of a trunk
      if (best && best === this.slideSide) break;
    }
    return best;
  }

  home(): void {
    const pad = this.spawn.clone();
    pad.y = this.map.height(pad.x, pad.z);
    this.relocate(pad);
    this.heading = Math.PI;
    this.onHome?.();
  }

  unstick(): boolean {
    const p = this.position;
    const feet = p.y + this.lift;
    const floor = this.map.terrainHeight(p.x, p.z);
    if (!Number.isFinite(feet) || !Number.isFinite(floor) || floor === VOID || feet < floor - EPS) {
      this.home();
      return true;
    }
    if (this.map.ceiling(p.x,p.z,feet) < feet + BODY - EPS) {
      this.relocate(new Vector3(TERRACE_CENTER.x, TERRACE_CENTER.y, TERRACE_CENTER.z + 5));
      p.y = this.map.height(p.x,p.z);
      if (this.map.ceiling(p.x,p.z,p.y) < p.y + BODY || p.y === VOID) this.home();
      return true;
    }
    return false;
  }

  constructor(readonly map: WalkMap, readonly spawn: Vector3, private readonly onHome?: () => void) {
    this.position = spawn.clone();
  }

  walkTo(goal: Vector3): boolean {
    this.path = this.map.route(this.position, goal);
    return this.path.length > 0;
  }

  stop(): void {
    this.path = [];
    if (this.sky) {
      this.sky = undefined;
      this.lift = this.hopPhase = 0;
      this.justLanded = false;
    }
    this.moving = false;
  }

  hopTo(goal: Vector3): boolean {
    const route = this.map.skyRoute(this.position, goal);
    if (!route) return false;
    // Preserve the arc on a mid-air redirect, but leave Explore physics behind.
    const phase = this.skyState === 'hopping' ? this.hopPhase : 0;
    this.relocate(this.position);
    this.sky = route;
    this.hopPhase = phase;
    this.lift = HOP_HEIGHT * Math.sin(Math.PI * phase);
    return true;
  }

  /** Spend the entire stride across short A* turns, even at tablet frame rates.
   * The arc is visual only. It never authorizes a jump over a wall or a gate. */
  stepSky(dt: number): void {
    const route = this.sky;
    if (!route) return;
    const p = this.position;
    this.justLanded = false;
    this.moving = false;
    if (!route.path.length) {
      this.hopPhase += dt;
      this.lift = 0.13 * (1 - Math.cos(4 * this.hopPhase));
      this.heading = Math.atan2(route.marker.x - p.x, route.marker.z - p.z);
      return;
    }
    let budget = dt * SKY_SPEED;
    const startX = p.x, startZ = p.z;
    while (budget > EPS && route.path.length) {
      const next = route.path[0];
      const dx = next.x - p.x, dz = next.z - p.z;
      const distance = Math.hypot(dx, dz);
      const travel = Math.min(distance, budget, 0.1);
      const x = distance <= travel ? next.x : p.x + dx * travel / distance;
      const z = distance <= travel ? next.z : p.z + dz * travel / distance;
      const y = this.map.cross(x, z, p.y);
      if (y === VOID || Math.abs(y - p.y) > 1) { this.stop(); return; }
      p.set(x, y, z);
      if (travel === distance) route.path.shift();
      budget -= travel;
    }
    this.moving = route.path.length > 0;
    // Round off the rapid quarter-turns along diagonal bridges.
    if (p.x !== startX || p.z !== startZ) {
      const turn = Math.atan2(p.x - startX, p.z - startZ) - this.heading;
      this.heading += Math.atan2(Math.sin(turn), Math.cos(turn)) * (1 - Math.exp(-dt * 12));
    }
    this.hopPhase += dt / HOP_SECONDS;
    if (this.hopPhase >= 1 || !this.moving) this.justLanded = true;
    this.hopPhase = this.moving ? this.hopPhase % 1 : 0;
    const remaining = route.path.length === 1 ? p.distanceTo(route.path[0]) : Infinity;
    this.lift = HOP_HEIGHT * Math.min(1, remaining / 1.5) * Math.sin(Math.PI * this.hopPhase);
    if (!this.moving) {
      if (route.blockedStationId) this.heading = Math.atan2(route.marker.x - p.x, route.marker.z - p.z);
      else this.sky = undefined;
    }
  }

  jump(): void {
    if (this.unstick()) return;
    if (!this.lift && !this.velocity) this.velocity = 6.8;
  }

  step(dt: number, dx: number, dz: number, glide: boolean, inputDt = dt): PlacedBlock | undefined {
    const p = this.position;
    this.justLanded = false;
    this.landedFromGlide = false;
    this.gateBump = 0;
    this.events.length = 0;
    this.sliding = false;
    if (this.slideTime > 0 && (this.slideTime -= dt) <= 0) this.slideSide = 0;
    if (this.unstick()) return;
    const held = !!(dx || dz), startX = p.x, startZ = p.z;
    // A sealed Bridge Gate's wind barrier gently carries her back the way she came for a moment
    const bumped = this.bumpTime > 0;
    if (bumped) {
      this.bumpTime -= dt;
      this.path = [];
      dx = this.bumpX;
      dz = this.bumpZ;
    }
    if (dx || dz) this.path = [];
    const goal = this.path[0];
    if (goal) {
      dx = goal.x - p.x;
      dz = goal.z - p.z;
    }
    // Latched, so a touchdown is reported exactly once even when the last airborne frame is a hair above the ground
    if (this.lift > 0.02) this.aloft = true;
    const wasAirborne = this.aloft;
    const glideNow = this.bouncing || (glide && this.lift > 0.05 && this.velocity <= 1.2);
    this.gliding = glideNow;
    if (glideNow) this.wasGliding = true;
    const len = Math.hypot(dx, dz);
    const speed = bumped ? 3.4 : (glideNow ? 5.8 : WALK_SPEED) * this.speedScale;
    if (this.boostTime > 0) this.boostTime = Math.max(0, this.boostTime - dt);
    const travel = Math.min(dt * speed, goal ? len : Infinity);
    this.moving = false;
    let feet = p.y + this.lift;
    let ground = this.map.cross(p.x,p.z,feet,this.lift > EPS);
    let gate = 0;
    if (len > 0.001) {
      if (!bumped) this.heading = Math.atan2(dx, dz);
      const steps = Math.ceil(travel / 0.08);
      const stride = travel / steps;
      for (let i = 0; i < steps; i++) {
        let stuck: 'x' | 'z' | '' = '';
        let soft = false;
        let free = false;
        for (const axis of ['x','z'] as const) {
          const delta = (axis === 'x' ? dx : dz) / len * stride;
          if (!delta) continue;
          const x = p.x + (axis === 'x' ? delta : 0);
          const z = p.z + (axis === 'z' ? delta : 0);
          const h = this.probe(x, z, feet);
          if (h === VOID) {
            // Real ground behind a sealed gate (walking, jumping or gliding): the barrier answers
            if (!gate && this.map.terrainHeight(x,z) === VOID) gate = this.map.lockedGateAt(x,z);
            const prop = this.map.obstacleNear(x, z);
            if (!stuck || (prop && !soft) || (prop === soft &&
                Math.abs(delta) > Math.abs((stuck === 'x' ? dx : dz) / len * stride))) {
              stuck = axis;
              soft = prop;
            }
            continue;
          }
          p[axis] += delta;
          ground = h;
          feet = Math.max(feet,h);
          this.moving = true;
          if (Math.abs(delta) > stride * 0.35) free = true;
        }
        // v5.2: X and Z resolve independently above; a near head-on bump into a tree trunk, boulder
        // or snow-bush additionally drifts her sideways round it instead of dead-stopping. Walls,
        // fences, placed blocks and island rims are never slid round: they stay solid stops.
        if (!stuck || !soft || free || goal || bumped || gate) continue;
        const sign = Math.sign(stuck === 'x' ? dx : dz);
        const lateral = (stuck === 'x' ? dz : dx) / len;
        const side = this.slideAround(stuck, sign, lateral, feet);
        if (!side) continue;
        const perp = stuck === 'x' ? 'z' : 'x';
        const amount = side * stride * 0.8;
        const sx = p.x + (perp === 'x' ? amount : 0);
        const sz = p.z + (perp === 'z' ? amount : 0);
        const h = this.probe(sx, sz, feet);
        if (h === VOID) continue;
        p[perp] += amount;
        ground = h;
        feet = Math.max(feet,h);
        this.moving = this.sliding = true;
        this.slideSide = side;
        this.slideTime = 0.3;
      }
    }
    if (goal && (Math.hypot(p.x-goal.x,p.z-goal.z) < 0.005 || !this.moving)) this.path.shift();
    if (gate && !bumped && len > 0.001) {
      this.gateBump = gate;
      this.bumpTime = 0.34;
      this.bumpX = -dx / len;
      this.bumpZ = -dz / len;
      if (!this.lift && !this.velocity) this.velocity = 2.4;
    }
    if (ground === VOID) { this.home(); return; }
    this.trackProgress(inputDt, held, startX, startZ);
    p.y = ground;
    this.lift = Math.max(0,feet-ground);
    const grav = glideNow && this.velocity <= 1.2 ? GLIDE_GRAVITY : NORMAL_GRAVITY;
    this.velocity -= grav * dt;
    if (glideNow && this.velocity < GLIDE_MAX_DESCENT) {
      this.velocity = GLIDE_MAX_DESCENT;
    }
    this.lift = Math.max(0, this.lift + dt * this.velocity);
    const maxLift = Math.max(0,this.map.ceiling(p.x,p.z,feet) - BODY - p.y);
    if (this.lift > maxLift) {
      this.lift = maxLift;
      this.velocity = 0;
    }
    const wingGoal = this.gliding && this.lift > 0.05 ? 1 : 0;
    this.wingOpen += (wingGoal - this.wingOpen) * (1 - Math.exp(-dt * (wingGoal ? 16 : 11)));
    if (this.wingOpen < 0.004 && !wingGoal) this.wingOpen = 0;
    const near = this.map.zonesNear(p.x, p.z);
    if (this.lift > 0) {
      this.skating = false;
      if (near) this.touchRings(near);
      return;
    }
    if (wasAirborne) {
      this.justLanded = true;
      this.landedFromGlide = this.wasGliding;
    }
    this.aloft = false;
    this.gliding = false;
    this.wasGliding = false;
    this.velocity = 0;
    this.bouncing = false;
    this.lastRing = '';
    this.touchGround(near);
    const block = this.map.blockAt(p.x, p.z, p.y);
    if (block?.x === this.contact?.x && block?.y === this.contact?.y &&
        block?.z === this.contact?.z && block?.type === this.contact?.type) return;
    this.contact = block;
    if (block?.type === 'star_bounce') {
      this.velocity = 10;
      this.bouncing = this.gliding = this.wasGliding = true;
    }
    return block;
  }

  /** Floating sky hoops: glide through one for a chime, a little lift and a burst of speed. */
  private touchRings(near: readonly PlayZone[]): void {
    const p = this.position;
    const chest = p.y + this.lift + 0.95;
    for (const zone of near) {
      if (zone.kind !== 'ring' || zone.id === this.lastRing) continue;
      if (Math.hypot(p.x - zone.x, chest - zone.y, p.z - zone.z) > zone.r) continue;
      this.lastRing = zone.id;
      this.boostTime = RING_BOOST_SECONDS;
      this.boostPower = zone.power;
      // A soft cushion of air, not a launch: she keeps tracing the arc the hoops were hung along
      this.velocity = Math.max(this.velocity, RING_FLOAT);
      this.bouncing = this.gliding = this.wasGliding = true;
      this.events.push(zone);
    }
  }

  /** Floor toys under her feet: geysers and bounce pads launch, ice skates, keys and bells chime once per visit. */
  private touchGround(near: readonly PlayZone[] | undefined): void {
    const p = this.position;
    const now = this.zoneNow;
    now.length = 0;
    let ice = 0;
    if (near) for (const zone of near) {
      if (zone.kind === 'ring') continue;
      if (Math.hypot(p.x - zone.x, p.z - zone.z) > zone.r || Math.abs(p.y - zone.y) > 0.9) continue;
      const entered = !this.zonePrev.includes(zone.id);
      if (zone.kind === 'geyser' || zone.kind === 'bounce') {
        // Re-arms on every touchdown: each landing on the pad launches her again
        this.velocity = zone.power;
        this.bouncing = this.gliding = this.wasGliding = true;
        this.events.push(zone);
        continue;
      }
      now.push(zone.id);
      if (zone.kind === 'ice') ice = Math.max(ice, zone.power);
      if (entered) this.events.push(zone);
    }
    this.skating = ice > 0;
    this.icePower = ice || 1;
    this.zoneNow = this.zonePrev;
    this.zonePrev = now;
  }
}
