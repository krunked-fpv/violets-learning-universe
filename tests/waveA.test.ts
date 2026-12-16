import { Vector3 } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { applyCalendarDayRollover, claimVault, createDefaultState, CROWN_BLOCKS, enterBuilder,
  sanitizeState, switchDeck, type PlacedBlock } from '../src/state/storage';
import { decodeSyncCode, encodeSyncCode } from '../src/state/syncCode';
import { buildFrostcrystalIsland } from '../src/world/frostcrystalIsland';
import { BuildTerrace3D, cellCenter, placeBuildBlock, TERRACE_CENTER } from '../src/world/buildTerrace';
import { Walker, WalkMap } from '../src/world/violetWalk';

vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);

describe('Wave A movement', () => {
  for (const lod of ['ultra','cozy'] as const) it(lod + ' walks real stairs, solid spans and the lantern bridge', () => {
    const island = buildFrostcrystalIsland('', { lod });
    const map = island.walkMap;
    const spawn = island.anchors.spawn.clone();
    const vault = new Vector3(island.anchors.vault.x, island.anchors.vault.y, island.anchors.vault.z + 2.5);
    const deck = new Vector3(TERRACE_CENTER.x, TERRACE_CENTER.y, TERRACE_CENTER.z);
    // v5.0 hex-star: the Station 1 shore is the far landing of the NE (+60°) homework bridge
    const forgeBridge = island.anchors.bridges.find(b => b.toIsland === 'anvil-forge')!;
    const forgeShore = new Vector3(forgeBridge.end.x, map.baseHeight(forgeBridge.end.x, forgeBridge.end.z), forgeBridge.end.z);
    expect(forgeShore.y).toBeGreaterThan(-100);
    expect(map.height(spawn.x, spawn.z)).toBe(spawn.y);
    const walker = new Walker(map, spawn);
    // Bridge Gates: nothing beyond the Sanctuary is walkable until its station is done
    expect(walker.walkTo(forgeShore)).toBe(false);
    map.solid = [true,true,false,true,true];
    expect(walker.walkTo(vault)).toBe(false);
    map.solid.fill(true);
    for (const target of [vault, deck, forgeShore]) {
      expect(walker.walkTo(target)).toBe(true);
      let lowest = Infinity;
      for (let i = 0; i < 3200; i++) {
        walker.step(1/60,0,0,false);
        const {x,z} = walker.position;
        lowest = Math.min(lowest, map.height(x,z));
      }
      expect(lowest).toBeGreaterThan(-1);
      expect(walker.position.distanceTo(target)).toBeLessThan(0.01);
    }
    island.dispose();
  });

  it('converges on a tap and slides along the rim without crossing a wall or entering the void', () => {
    const map = new WalkMap((x,z) => Math.abs(x) >= 4 || Math.abs(z) >= 4 || (x > 0 && z < 1) ? -999 : 0);
    const w = new Walker(map,new Vector3(-2,0,0));
    for (let i=0;i<100;i++) w.step(0.05,1,0,false);
    expect(w.position.x).toBeLessThan(0);
    const goal = new Vector3(2,0,2);
    expect(w.walkTo(goal)).toBe(true);
    for (let i=0;i<200;i++) w.step(0.016,0,0,false);
    expect(w.position.distanceTo(goal)).toBeLessThan(0.01);
    for (let i=0;i<120;i++) w.step(0.05,1,1,false);
    expect(w.position.x).toBeLessThan(4);
    expect(w.position.z).toBeLessThan(4);
    expect(w.position.y).toBe(0);
  });

  it('chimes once per contact and launches on the bounce pad', () => {
    const map = new WalkMap(() => 0.25);
    map.setBlocks([{x:6,y:0,z:6,type:'chime_note'}, {x:7,y:0,z:6,type:'star_bounce'}]);
    const start = cellCenter(5, 0, 6);
    const w = new Walker(map, new Vector3(start.x + 0.05, 0.25, start.z));
    const hits: string[] = [];
    for (let i=0;i<20;i++) {
      const hit = w.step(0.01,1,0,false);
      if (hit) hits.push(hit.type);
    }
    expect(hits).toEqual(['chime_note','star_bounce']);
    expect(w.velocity).toBeGreaterThan(8);
    expect(w.lift).toBeGreaterThan(0);
  });

  it('draws hover edges and the deck grid through one LineSegments', () => {
    const terrace = new BuildTerrace3D(true);
    terrace.setBuildMode(true);
    const lines = terrace.group.children.filter(o => o.type === 'LineSegments');
    expect(lines).toHaveLength(1);
    expect(terrace.drawCalls).toBe(3);
    terrace.setHoveredHit({ kind:'place', x:3, y:0, z:3 });
    terrace.update(0.016,0);
    expect((lines[0] as import('three').LineSegments).geometry.drawRange.count).toBe(2*13*2+24);
    terrace.dispose();
  });
});

describe('Wave A permanent rewards', () => {
  const prism: PlacedBlock = {x:1,y:0,z:1,type:'rainbow_prism'};

  it('requires five different stars, equips once and survives rollover and sync', () => {
    const locked = {...createDefaultState(),completedArenas:[1,2,3,4,4]};
    expect(claimVault(locked)).toBe(locked);
    expect(placeBuildBlock(locked,prism,[]).ok).toBe(false);
    expect(sanitizeState({...locked,placedBlocks:[prism]}).placedBlocks).toEqual([]);
    const claimed = claimVault({...locked,completedArenas:[1,2,3,4,5]});
    expect(claimVault(claimed)).toBe(claimed);
    const built = placeBuildBlock(claimed,prism,[]);
    expect(built.ok).toBe(true);
    const next = applyCalendarDayRollover(sanitizeState(built.state),'2030-02-02');
    const decoded = decodeSyncCode(encodeSyncCode(next));
    expect(decoded.ok && decoded.state).toMatchObject({
      vaultClaimed:true, crownEquipped:true, unlockedCrownBlocks:CROWN_BLOCKS, placedBlocks:[prism],
    });
  });

  it('defaults to the first unearned plan and saves each deck without minting inventory', () => {
    const initial = enterBuilder(createDefaultState());
    expect(initial.buildPlan).toBe('snow_fort');
    const placed = placeBuildBlock(initial,{...prism,type:'amethyst'},[]).state;
    const free = switchDeck(placed,'free');
    expect(free.placedBlocks).toEqual([]);
    const next = applyCalendarDayRollover(sanitizeState(free),'2030-02-02');
    expect(enterBuilder(next).placedBlocks).toEqual(placed.placedBlocks);
    expect(enterBuilder(next).blockInventory).toBe(initial.blockInventory-1);
    expect(enterBuilder({...next,blueprintsCompleted:['snow_fort']}).buildPlan).toBe('crystal_pet_house');
    expect(enterBuilder({...next,blueprintsCompleted:['snow_fort','crystal_pet_house']}).buildPlan).toBe('rainbow_heart_arch');
  });
});
