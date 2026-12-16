import { Vector3 } from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  claimVault, collectHarvest, createDefaultState, loadUniverseState,
  saveUniverseState, sanitizeState, type PlacedBlock,
} from '../src/state/storage';
import { BLUEPRINTS } from '../src/world/blueprints';
import { cellCenter, placeBuildBlock, mineBuildBlock, TERRACE_CENTER } from '../src/world/buildTerrace';
import { HarvestField, REGROW_SECONDS } from '../src/world/harvest';
import { chimePitch } from '../src/world/voxelEngine';
import { createVoxelPet, PetBedVisit } from '../src/world/voxelPets';
import { Walker, WalkMap } from '../src/world/violetWalk';

const block = (x: number, y = 0, z = 6, type: PlacedBlock['type'] = 'amethyst'): PlacedBlock =>
  ({ x,y,z,type,grid:'meadow' });

function deck(blocks: readonly PlacedBlock[]) {
  const map = new WalkMap(() => 0.25);
  let state = claimVault({...createDefaultState(),completedArenas:[1,2,3,4,5]});
  for (const b of blocks) {
    const result = placeBuildBlock(state,b,[]);
    expect(result.ok).toBe(true);
    state = result.state;
  }
  map.setBlocks(sanitizeState(state).placedBlocks);
  return map;
}

afterEach(() => vi.restoreAllMocks());

describe('Builder’s Meadow', () => {
  it('keeps expanded edges and tower heights across save sanitization', () => {
    const map = deck([block(-6,0,-6),block(17,19,17)]);
    for (const [x,y] of [[-6,0],[17,19]]) {
      const p = cellCenter(x,y,x);
      expect(map.height(p.x,p.z)).toBeCloseTo(p.y+0.25);
    }
    expect(placeBuildBlock(createDefaultState(),block(18),[]).ok).toBe(false);
  });

  it('steps up both treads, stops at a double wall and falls when its support is mined', () => {
    const map = deck([block(5),block(6),block(6,1),block(7,2),block(7,3)]);
    const w = new Walker(map,cellCenter(3,0,6).setY(0.25));
    const heights = new Set<number>();
    for (let i = 0; i < 55; i++) {
      w.step(1/60,1,0,false);
      heights.add(w.position.y);
    }
    expect([...heights]).toEqual([0.25,0.75,1.25]);
    expect(w.position.x).toBeLessThan(cellCenter(7,0,6).x-0.25);
    map.setBlocks([]);
    w.step(1/60,0,0,false);
    expect(w.lift).toBeGreaterThan(0);
    for (let i = 0; i < 48; i++) w.step(1/60,0,0,false);
    expect(w.position.y+w.lift).toBe(0.25);
  });

  it('walks into the house under its skylight and cannot jump through the roof', () => {
    const map = deck(BLUEPRINTS.crystal_pet_house.slots);
    const w = new Walker(map, new Vector3(TERRACE_CENTER.x, 0.25, TERRACE_CENTER.z + 1.55));
    const inside = new Vector3(TERRACE_CENTER.x, 0.25, TERRACE_CENTER.z - 0.25);
    expect(w.walkTo(inside)).toBe(true);
    for (let i=0;i<70;i++) w.step(1/60,0,0,false);
    expect(w.position.distanceTo(inside)).toBeLessThan(0.01);
    w.jump();
    for (let i=0;i<60;i++) {
      w.step(1/60,0,0,false);
      expect(w.position.y+w.lift).toBeLessThan(0.35);
    }
    map.setBlocks([block(5,1,5)]);
    w.jump();
    expect(w.overlaps(block(5,1,5))).toBe(false);
  });

  it('launches from a placed star directly into a sustained glide without holding Space', () => {
    const map = deck([block(6,0,6,'star_bounce')]);
    const w = new Walker(map,cellCenter(5,0,6).setY(0.25));
    for (let i=0;i<8;i++) w.step(0.012,1,0,false);
    expect(w.velocity).toBeGreaterThan(8);
    for (let i=0;i<50;i++) w.step(0.016,0,0,false);
    expect(w.gliding).toBe(true);
    expect(w.wingOpen).toBeGreaterThan(0.98);
    expect(w.lift).toBeGreaterThan(2);
    for (let i=0;i<240;i++) w.step(0.016,0,0,false);
    expect(w.gliding).toBe(false);
    expect(w.lift).toBe(0);
  });

  it('plays one ascending pentatonic note per tile and repeats the same pitch on return', () => {
    const map = deck([5,6,7].map(x => block(x,0,6,'chime_note')));
    const w = new Walker(map,cellCenter(4,0,6).setY(0.25));
    const notes: number[] = [];
    for (const dx of [1,-1]) for (let i=0;i<80;i++) {
      const hit = w.step(0.01,dx,0,false);
      if (hit?.type === 'chime_note') notes.push(chimePitch(hit.x,hit.z));
    }
    expect(notes).toEqual([440,493.88,587.33,587.33,493.88,440]);
    expect(chimePitch(6,7)).toBe(chimePitch(7,6));
  });

  it('routes Pip around a wall, curls up on a placed bed and wakes when it is gone', () => {
    const map = deck([block(5),block(5,1),block(7,0,6,'cozy_pet_bed')]);
    const start = cellCenter(3,0,6).setY(0.25), bed = cellCenter(7,0,6).setY(0.75);
    const pip = createVoxelPet('pip',start,0);
    const visit = new PetBedVisit();
    let detour = 0;
    for (let i=0;i<150;i++) {
      visit.step(pip,map,bed,1/60,i/60);
      detour = Math.max(detour,Math.abs(pip.root.position.z-start.z));
    }
    expect(detour).toBeGreaterThan(0.25);
    expect(pip.root.position.distanceTo(bed)).toBeLessThan(0.01);
    expect(visit.sleeping).toBe(true);
    expect(pip.eyes[0].scale.y).toBeLessThan(0.12);
    visit.step(pip,map,undefined,0.016,3);
    expect(visit.sleeping).toBe(false);
    expect(pip.bodyPivot.scale.y).toBe(1);
  });
});

describe('Crystal Pickaxe', () => {
  it('shatters only on hit three, attracts loot into a moving pack, saves once and regrows', () => {
    const field = new HarvestField(), n = field.nodes[0];
    expect(n.kind).toBe('geode');
    const initial = createDefaultState();
    const collect = vi.fn(loot => saveUniverseState(collectHarvest(initial,loot.blocks,loot.gems)));
    const pack = new Vector3(1,1,20);
    for (const i of [1,2]) {
      expect(field.strike(n)).toBe(i);
      expect(field.shards.length).toBeGreaterThan(0);
      expect(field.drops).toHaveLength(0);
      field.advance(0.7,pack,collect);
    }
    expect(field.strike(n)).toBe(3);
    expect(field.strike(n)).toBe(0);
    expect(field.shards.length).toBeGreaterThan(24);
    const pieces = field.drops[0].pieces;
    expect(pieces).toHaveLength(4);
    field.advance(0.45,pack,collect);
    const d = pieces[0].position.distanceTo(pack);
    field.advance(0.4,pack,collect);
    expect(pieces[0].position.distanceTo(pack)).toBeLessThan(d/2);
    expect(collect).not.toHaveBeenCalled();
    pack.x++;
    field.advance(0.3,pack,collect);
    expect(pieces.every(p => p.position.distanceTo(pack) < 0.001)).toBe(true);
    expect(collect).toHaveBeenCalledOnce();
    expect(loadUniverseState()).toMatchObject({blockInventory: initial.blockInventory+3, gems: initial.gems+1});
    field.advance(REGROW_SECONDS-1.2,pack,collect);
    expect(n.cooldown).toBeGreaterThan(0);
    field.advance(0.1,pack,collect);
    field.advance(0.72,pack,collect);
    expect(n).toMatchObject({cooldown:0,hits:0,growth:1});
    for (let i=0;i<3;i++) field.strike(n);
    field.regrow();
    expect(n.cooldown).toBe(0);
    field.advance(0.72,pack,collect);
    expect(field.strike(n)).toBe(1);
  });

  it('returns a placed hearth with the same pickaxe and debris, without minting resource loot', () => {
    const initial = createDefaultState(), b = block(3,0,0,'crackling_hearth');
    const placed = placeBuildBlock(initial,b,[]);
    const field = new HarvestField();
    field.mine(placed.state.placedBlocks[0]);
    expect(field.swing).toBe(1);
    expect(field.shards.length).toBeGreaterThan(0);
    expect(field.drops).toHaveLength(0);
    expect(mineBuildBlock(placed.state,b,placed.undoStack).state.blockInventory).toBe(initial.blockInventory);
  });
});
