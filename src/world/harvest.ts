import { Box3, Ray, Vector3 } from 'three';
import { BUILD_GRID_X, type BuildBlockType, type PlacedBlock } from '../state/storage';
import { BLOCK_HEX_MAP, cellCenter, TERRACE_CENTER, BLOCK_SIZE } from './buildTerrace';

export const REGROW_SECONDS = 45;
export const REACH = 4.25;
export type Resource = 'geode' | 'vein' | 'log';
export interface Harvest {
  blocks: readonly BuildBlockType[];
  gems: number;
}

const rewards: Record<Resource, Harvest> = {
  geode: { blocks: ['amethyst', 'rose_glow', 'crystal_glass'], gems: 1 },
  vein: { blocks: ['starlight_gold', 'amethyst', 'amethyst'], gems: 1 },
  log: { blocks: ['snow_pine', 'snow_pine', 'fairy_lantern'], gems: 0 },
};

/** v5.2: decorative props Violet can chop down with her Crystal Pickaxe. */
export type ChopKind = 'tree' | 'rock' | 'bush';
/** Seconds before a chopped tree / rock / snow-bush gently grows back. */
export const CHOP_REGROW_SECONDS = 60;
/** How long a struck-but-standing prop stays "awake" (drawn live so it can wobble) after the last hit. */
export const CHOP_SETTLE_SECONDS = 3.5;

/** Building blocks a prop drops. Never Gems: chopping must not inflate the Phase 2 economy. */
const chopLoot: Record<ChopKind, readonly BuildBlockType[]> = {
  tree: ['snow_pine', 'snow_pine', 'fairy_lantern', 'snow_pine'],
  rock: ['amethyst', 'crystal_glass', 'amethyst', 'rose_glow'],
  bush: ['snow_pine', 'rose_glow', 'snow_pine', 'pink_heart'],
};

export interface ChopSite {
  /** Instance tag shared with the island's static voxels. */
  readonly id: number;
  readonly kind: ChopKind;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  /** Half-width and height of the tap / reticle target. */
  readonly radius: number;
  readonly height: number;
  /** WalkMap raw cells the prop stands on (cleared the moment it breaks). */
  readonly cells: readonly number[];
  /** World-space centres of `cells` (regrow waits until Violet has stepped off them). */
  readonly footprint: readonly { x: number; z: number }[];
  /** Splinter colours (bark + needles, or stone + snow). */
  readonly colors: readonly number[];
}

export interface ChopProp extends ChopSite {
  readonly base: Vector3;
  /** 2 or 3 swings fell it. */
  readonly hitsToBreak: number;
  /** +2..+4 building blocks. */
  readonly loot: Harvest;
  hits: number;
  /** 1 right after a swing, easing to 0: drives the wobble and the hit-flash. */
  flash: number;
  /** Which way the last swing rocked it (-1 / +1). */
  lean: number;
  /** Seconds since the last swing. */
  idle: number;
  /** Seconds left until it regrows (0 = standing). */
  cooldown: number;
  /** 0..1 regrow ease. */
  growth: number;
  /** True while the engine draws it through the shared Meadow pool instead of the static island batch. */
  live: boolean;
}

export interface ChopResult {
  hits: number;
  broke: boolean;
  /** Blocks dropped on the breaking swing (0 otherwise). */
  blocks: number;
}

export interface ResourceNode {
  kind: Resource;
  base: Vector3;
  hits: number;
  flash: number;
  cooldown: number;
  growth: number;
}

interface Shard {
  origin: Vector3;
  velocity: Vector3;
  color: number;
  age: number;
  size: number;
  duration: number;
}

interface Pickup {
  position: Vector3;
  color: number;
  gem: boolean;
}

interface Drop {
  origin: Vector3;
  age: number;
  loot: Harvest;
  pieces: Pickup[];
}

const defaultSites: [Resource, number, number][] = [
  // Five nodes ringing Pip's Yard & Sanctuary outer lawn
  ['geode', TERRACE_CENTER.x - 6.8, TERRACE_CENTER.z + 1.55],
  ['vein', TERRACE_CENTER.x + 8.2, TERRACE_CENTER.z - 4.0],
  ['log', TERRACE_CENTER.x - 8.5, TERRACE_CENTER.z + 4.5],
  ['geode', TERRACE_CENTER.x + 8.2, TERRACE_CENTER.z + 3.5],
  ['log', TERRACE_CENTER.x + 9.5, -7.0],
  // Three glowing canyon geodes & veins on Number-Block Quarry Island
  ['geode', 56.0, -3.5],
  ['vein', 68.5, -2.5],
  ['geode', 67.5, 7.5],
];

export class HarvestField {
  readonly nodes: ResourceNode[] = defaultSites.map(([kind, x, z]) => ({
    kind, base: new Vector3(x, 0, z), hits: 0, flash: 0, cooldown: 0, growth: 1,
  }));
  readonly shards: Shard[] = [];
  readonly drops: Drop[] = [];
  readonly ripples: { origin: Vector3; age: number; star: boolean }[] = [];
  swing = 0;
  /** v5.2 choppable decorative trees, rocks and snow-bushes. */
  readonly props: ChopProp[] = [];
  /** Props that finished their rest this tick: the engine re-blocks their WalkMap cells. */
  readonly regrown: ChopProp[] = [];
  /** Props that settled back into the static batch this tick (wobble over, or fully regrown). */
  readonly settled: ChopProp[] = [];

  setProps(sites: readonly ChopSite[]): void {
    this.props.length = this.regrown.length = this.settled.length = 0;
    for (const site of sites) {
      const pool = chopLoot[site.kind];
      const count = 2 + (site.id % 3);
      this.props.push({
        ...site,
        base: new Vector3(site.x, site.y, site.z),
        hitsToBreak: site.kind === 'tree' ? 3 : 2,
        loot: { blocks: Array.from({ length: count }, (_, i) => pool[(i + site.id) % pool.length]), gems: 0 },
        hits: 0, flash: 0, lean: 1, idle: 0, cooldown: 0, growth: 1, live: false,
      });
    }
  }

  /** Nearest standing prop under the ray (tap in 3P, centre reticle in 1P). */
  pickProp(ray: Ray, maxDistance: number): ChopProp | undefined {
    const box = new Box3(), p = new Vector3();
    let closest: ChopProp | undefined;
    for (const prop of this.props) {
      if (prop.cooldown || prop.growth < 0.6) continue;
      const { x, y, z } = prop.base;
      if (Math.abs(x - ray.origin.x) > maxDistance + 2 || Math.abs(z - ray.origin.z) > maxDistance + 2) continue;
      box.min.set(x - prop.radius, y, z - prop.radius);
      box.max.set(x + prop.radius, y + prop.height, z + prop.radius);
      if (!ray.intersectBox(box, p)) continue;
      const d = p.distanceTo(ray.origin);
      if (d < maxDistance) {
        maxDistance = d;
        closest = prop;
      }
    }
    return closest;
  }

  /** One Crystal-Pickaxe swing. The last one fells the prop and showers its blocks into her pack. */
  strikeProp(prop: ChopProp): ChopResult {
    if (prop.cooldown || prop.growth < 0.6) return { hits: 0, broke: false, blocks: 0 };
    this.swing = 1;
    prop.flash = 1;
    prop.idle = 0;
    prop.live = true;
    prop.lean = -prop.lean;
    const hits = ++prop.hits;
    const broke = hits >= prop.hitsToBreak;
    const origin = prop.base.clone();
    origin.y += Math.min(1.1, prop.height * 0.5);
    this.burst(origin, [...prop.colors], broke);
    if (!broke) return { hits, broke, blocks: 0 };
    prop.cooldown = CHOP_REGROW_SECONDS;
    prop.growth = 0;
    this.ripples.push({ origin: prop.base.clone(), age: 0, star: false });
    this.drops.push({
      origin, age: 0, loot: prop.loot,
      pieces: prop.loot.blocks.map(b => ({ position: origin.clone(), color: BLOCK_HEX_MAP[b], gem: false })),
    });
    return { hits, broke, blocks: prop.loot.blocks.length };
  }

  private advanceProps(dt: number, feet?: { x: number; z: number }): void {
    this.regrown.length = this.settled.length = 0;
    for (const prop of this.props) {
      prop.flash = Math.max(0, prop.flash - dt * 2.6);
      if (prop.cooldown > 0) {
        prop.cooldown = Math.max(0, prop.cooldown - dt);
        if (prop.cooldown) continue;
        // Never grow a trunk back around her ankles: wait until she has stepped off its cells
        if (feet && prop.footprint.some(c => Math.abs(c.x - feet.x) < 1.05 && Math.abs(c.z - feet.z) < 1.05)) {
          prop.cooldown = 0.5;
          continue;
        }
        prop.hits = 0;
        prop.idle = 0;
        prop.live = true;
        this.regrown.push(prop);
        continue;
      }
      if (prop.growth < 1) {
        prop.growth = Math.min(1, prop.growth + dt * 1.1);
        continue;
      }
      if (!prop.live) continue;
      prop.idle += dt;
      if (prop.idle >= CHOP_SETTLE_SECONDS || (!prop.hits && !prop.flash)) {
        prop.hits = 0;
        prop.live = false;
        this.settled.push(prop);
      }
    }
  }

  /** Find the nearest dry ledge at each archipelago site, driven by IslandSpec anchors. */
  seat(
    height: (x: number, z: number) => number,
    anchorSites?: readonly { x: number; z: number; kind: Resource }[],
  ): void {
    const src: [Resource, number, number][] = anchorSites?.length
      ? anchorSites.map((s) => [s.kind, s.x, s.z])
      : defaultSites;
    if (this.nodes.length !== src.length) {
      this.nodes.length = 0;
      for (const [kind, x, z] of src) {
        this.nodes.push({ kind, base: new Vector3(x, 0, z), hits: 0, flash: 0, cooldown: 0, growth: 1 });
      }
    }
    this.nodes.forEach((node, i) => {
      const [kind, x, z] = src[i];
      node.kind = kind;
      for (let r = 0; r <= 2.5; r += 0.25) {
        for (let k = 0; k < 12; k++) {
          const a = (k * Math.PI) / 6;
          const px = x + Math.cos(a) * r;
          const pz = z + Math.sin(a) * r;
          const radius = node.kind === 'log' ? 0.65 : 0.7;
          if (Math.max(Math.abs(px - TERRACE_CENTER.x), Math.abs(pz - TERRACE_CENTER.z)) <
              (BUILD_GRID_X * BLOCK_SIZE) / 2 + radius + 0.2) continue;
          const y = height(px, pz);
          if (y < -100) continue;
          node.base.set(px, y, pz);
          return;
        }
      }
      node.base.set(x, Math.max(0, height(x, z)), z);
    });
  }

  pick(ray: Ray, maxDistance: number): ResourceNode | undefined {
    const box = new Box3(), p = new Vector3();
    let closest: ResourceNode | undefined;
    for (const node of this.nodes) {
      if (node.cooldown || node.growth < 0.5) continue;
      const { x,y,z } = node.base;
      const r = node.kind === 'log' ? 0.45 : 0.66;
      box.min.set(x-r,y,z-r);
      box.max.set(x+r,y+1.6,z+r);
      if (!ray.intersectBox(box,p)) continue;
      const d = p.distanceTo(ray.origin);
      if (d < maxDistance) {
        maxDistance = d;
        closest = node;
      }
    }
    return closest;
  }

  strike(node: ResourceNode): number {
    if (node.cooldown || node.growth < 0.5) return 0;
    this.swing = 1;
    node.flash = 1;
    const hits = ++node.hits;
    const origin = node.base.clone();
    origin.y += 0.85;
    const loot = rewards[node.kind];
    this.burst(origin, loot.blocks.map(b => BLOCK_HEX_MAP[b]), hits === 3);
    if (hits === 3) {
      node.cooldown = REGROW_SECONDS;
      node.growth = 0;
      const pieces = loot.blocks.map(b => ({ position: origin.clone(), color: BLOCK_HEX_MAP[b], gem: false }));
      if (loot.gems) pieces.push({ position: origin.clone(), color: 0x4bffdd, gem: true });
      this.drops.push({ origin, age: 0, loot, pieces });
    }
    return hits;
  }

  mine(block: PlacedBlock): void {
    this.swing = 1;
    this.burst(cellCenter(block.x,block.y,block.z), [BLOCK_HEX_MAP[block.type]], true);
  }

  /**
   * v3.0 Pillar 3 — a pickaxe whack on a Sky-Crate. Swings the pickaxe and throws sparkle shards;
   * the final hit also showers `pieces` loot voxels that magnet-fly to Violet's pack. The shower is
   * visual only (its loot is empty): the reward was already banked when the crate broke, so the
   * `collect` callback never double-pays.
   */
  whack(origin: Vector3, colors: readonly number[], pieces = 0): void {
    this.swing = 1;
    this.burst(origin, [...colors], pieces > 0);
    if (!pieces) return;
    this.ripples.push({ origin: origin.clone(), age: 0, star: true });
    this.drops.push({
      origin: origin.clone(),
      age: 0,
      loot: { blocks: [], gems: 0 },
      pieces: Array.from({ length: pieces }, (_, i) => ({
        position: origin.clone(),
        color: i % 3 === 0 ? 0x4bffdd : colors[i % colors.length],
        gem: i % 3 === 0,
      })),
    });
  }

  private burst(origin: Vector3, colors: number[], shatter: boolean): void {
    const count = shatter ? 36 : 13;
    for (let i = 0; i < count; i++) {
      const angle = i * 2.4;
      const speed = 1.6 + (i % 7) * 0.39;
      this.shards.push({
        origin: shatter ? origin : origin.clone().add(new Vector3(Math.cos(angle)*0.54,0.18,Math.sin(angle)*0.54)),
        age: 0, color: i % 4 ? colors[i % colors.length] : 0xfff3b3,
        size: (shatter ? 0.105 : 0.059) * (0.65 + i % 5 * 0.18),
        duration: (shatter ? 0.67 : 0.38) + (i % 4)*0.042,
        velocity: new Vector3(Math.cos(angle)*speed, 1.1 + (i % 8)*0.58, Math.sin(angle)*speed),
      });
    }
    if (this.shards.length > 240) this.shards.splice(0,this.shards.length-240);
  }

  regrow(): void {
    for (const node of this.nodes) {
      if (node.cooldown) {
        node.cooldown = node.hits = 0;
        node.flash = 1;
      }
    }
    // Chopped props come back on the next tick (still waiting for Violet to step off them)
    for (const prop of this.props) if (prop.cooldown) prop.cooldown = 0.001;
  }

  advance(dt: number, pack: Vector3, collect: (loot: Harvest) => void, feet?: { x: number; z: number }): void {
    this.swing = Math.max(0,this.swing - dt / 0.34);
    this.advanceProps(dt, feet);
    for (const n of this.nodes) {
      n.flash = Math.max(0,n.flash - dt*3.6);
      if (n.cooldown > 0) {
        n.cooldown = Math.max(0,n.cooldown-dt);
        if (!n.cooldown) {
          n.hits = 0;
          n.flash = 1;
        }
      } else n.growth = Math.min(1,n.growth + dt*1.45);
    }
    for (let i = this.ripples.length-1; i >= 0; i--)
      if ((this.ripples[i].age += dt) > 0.86) this.ripples.splice(i,1);
    for (let i = this.shards.length-1; i >= 0; i--) {
      const shard = this.shards[i];
      if ((shard.age += dt) > shard.duration) this.shards.splice(i,1);
    }
    for (let i = this.drops.length-1; i >= 0; i--) {
      const drop = this.drops[i];
      drop.age += dt;
      drop.pieces.forEach(({ position }, j) => {
        const t = Math.max(0,drop.age - j*0.045);
        const u = Math.min(1,t / 0.48);
        const a = j*2.4;
        position.copy(drop.origin);
        position.x += Math.cos(a)*u*1.06;
        position.z += Math.sin(a)*u*1.06;
        position.y += u * (3.4 - 3*u) + 0.22*Math.sin(a)*u;
        position.lerp(pack, Math.pow(Math.max(0,Math.min(1,(t-0.48)/0.46)),2));
      });
      if (drop.age >= 0.94 + (drop.pieces.length-1)*0.045) {
        this.drops.splice(i,1);
        if (drop.loot.blocks.length || drop.loot.gems) collect(drop.loot);
      }
    }
  }
}
