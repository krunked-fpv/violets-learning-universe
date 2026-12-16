// @ts-expect-error @types/node is not installed; Vitest executes tests under Node
import fs from 'node:fs';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

// Same harness as Pass 5A/5B: the engine boots for real against a stub WebGLRenderer, so the scene
// graph, InstancedMesh counts, particle pool and batch accounting are genuine.
vi.mock('three', async (importOriginal) => {
  const actual = await importOriginal<typeof import('three')>();
  class StubWebGLRenderer {
    public domElement = document.createElement('canvas');
    public shadowMap = { enabled: false, type: 0, needsUpdate: false };
    public outputColorSpace = '';
    public toneMapping = 0;
    public toneMappingExposure = 1;
    private pixelRatio = 1;
    public setPixelRatio(v: number): void {
      this.pixelRatio = v;
    }
    public getPixelRatio(): number {
      return this.pixelRatio;
    }
    public setSize(): void {}
    public render(scene: import('three').Scene): void {
      let batches = 0;
      scene.traverse(o => {
        const drawable = o as import('three').Mesh;
        if (!drawable.material) return;
        for (const m of Array.isArray(drawable.material) ? drawable.material : [drawable.material]) {
          if (m.visible) batches += m.transparent && m.side === actual.DoubleSide && !m.forceSinglePass ? 2 : 1;
        }
      });
      sceneBatches = batches;
    }
    public dispose(): void {}
    public getContext(): { getExtension: () => null; getParameter: () => string } {
      return { getExtension: () => null, getParameter: () => 'Stub GL' };
    }
  }
  return { ...actual, WebGLRenderer: StubWebGLRenderer };
});

import * as THREE from 'three';
import {
  SKY_CRATE_BLOCKS,
  SKY_CRATE_GEMS,
  SANCTUARY_WONDERS,
  SKY_MOODS,
  WARDROBE_ORDER,
  applyFullWeeklyReset,
  applySkyMood,
  createDefaultState,
  loadUniverseState,
  nextWardrobeUnlock,
  sanitizeState,
  saveUniverseState,
  smashSkyCrate,
  toggleSkyMode,
  toggleWardrobe,
  tryAwardArenaStar,
  type SkyMood,
  type UniverseState,
  type WardrobeId,
} from '../src/state/storage';
import { decodeSyncCode, encodeSyncCode } from '../src/state/syncCode';
import { mountParentHub, type ParentHubCallbacks } from '../src/ui/ParentHub';
import { mountSanctuaryShop } from '../src/ui/SanctuaryShop';
import { CARTRIDGE_2026_12_14 as CART } from '../src/weeks/2026-12-14';
import { CharacterBatch, VIOLET_PALETTE } from '../src/world/characterBatch';
import { HarvestField } from '../src/world/harvest';
import { CLOCK_GEAR_SPEED, clockAngles, domeFirefly, forgeBreath, pendulumAngle } from '../src/world/livingWorld';
import { SKY_CRATE_HITS, SkyCrateField, skyCrateSeat } from '../src/world/skyCrates';
import type { Walker } from '../src/world/violetWalk';
import { VoxelEngine } from '../src/world/voxelEngine';
import { PetZoomies, ZOOMIES_SECONDS, type VoxelPetInstance } from '../src/world/voxelPets';

let sceneBatches = 0;

/** The Ultra 4K crowned 5/5 combined count before Pillar 3 (the 80 / 80 budget this pass started from). */
const BASELINE_BATCHES = 80;

const CSS: string = fs
  .readFileSync('src/styles/main.css', 'utf8')
  .replace(/\r\n/g, '\n')
  .replace(/\/\*[\s\S]*?\*\//g, (m: string) => ' '.repeat(m.length));
function ruleBodies(selector: string): string[] {
  const esc = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`(?:^|\\n|,\\s*)${esc}\\s*(?:,[^{]*)?\\{([^{}]*)\\}`, 'g');
  return [...CSS.matchAll(re)].map((m) => m[1]);
}
const declares = (selector: string, prop: string, value: RegExp) =>
  ruleBodies(selector).some((b) => b.split(';').some((d) => {
    const [p, ...v] = d.split(':');
    return p?.trim() === prop && value.test(v.join(':').trim());
  }));

/** A week state where Arena 2 (Clock & Coins) has every stage finished but its Star is not yet awarded. */
function readyForArena2(): UniverseState {
  const base = createDefaultState();
  return {
    ...base,
    completedArenas: [1, 3, 4, 5],
    dailyBoards: { ...base.dailyBoards, arena2: { clockDone: true, coinsDone: true } },
  };
}

describe('v3.0 Pillar 3 — Sky-Crate, Wardrobe & Sky Mood state (Path A storage + syncCode)', () => {
  it('completing a homework station drops exactly one persisted Sky-Crate for that station', () => {
    const start = readyForArena2();
    expect(start.skyCrates).toEqual([]);
    const award = tryAwardArenaStar(start, 2);
    expect(award.newlyAwarded).toBe(true);
    expect(award.state.skyCrates).toEqual([2]);
    // Asking again never mints a second crate
    const again = tryAwardArenaStar(award.state, 2);
    expect(again.newlyAwarded).toBe(false);
    expect(again.state.skyCrates).toEqual([2]);
    // An unfinished station earns nothing
    expect(tryAwardArenaStar(createDefaultState(), 3).state.skyCrates).toEqual([]);

    // Path A: survives a reload, and an unsmashed crate keeps waiting through a weekly reset
    window.localStorage.clear();
    saveUniverseState(award.state);
    expect(loadUniverseState(award.state.weekId).skyCrates).toEqual([2]);
    expect(applyFullWeeklyReset(award.state).skyCrates).toEqual([2]);
  });

  it('a smash removes the crate, banks Gems + blocks and unlocks the Wardrobe in a fixed order', () => {
    expect(WARDROBE_ORDER).toEqual(['cape', 'hat', 'wings']);
    let state: UniverseState = { ...createDefaultState(), skyCrates: [1, 2, 3, 5] };
    const gems = state.gems;
    const blocks = state.blockInventory;
    const unlocked: (WardrobeId | null)[] = [];
    for (const arena of [3, 1, 5, 2]) {
      expect(nextWardrobeUnlock(state)).toBe(WARDROBE_ORDER[unlocked.length] ?? null);
      const res = smashSkyCrate(state, arena);
      expect(res.smashed).toBe(true);
      expect(res.state.skyCrates).not.toContain(arena);
      unlocked.push(res.unlocked);
      state = res.state;
    }
    // Deterministic: the order is the same whichever station's crate is opened first
    expect(unlocked).toEqual(['cape', 'hat', 'wings', null]);
    expect(state.skyCrates).toEqual([]);
    expect(state.wardrobeUnlocked).toEqual(['cape', 'hat', 'wings']);
    expect(state.wardrobeEquipped).toEqual(['cape', 'hat', 'wings']); // new cosmetics go straight on
    expect(state.gems).toBe(gems + 4 * SKY_CRATE_GEMS);
    expect(state.blockInventory).toBe(blocks + 4 * SKY_CRATE_BLOCKS);

    // Anti-cheat: a crate that is not waiting pays nothing, however often it is "smashed"
    const replay = smashSkyCrate(state, 2);
    expect(replay).toMatchObject({ smashed: false, unlocked: null, gems: 0, blocks: 0 });
    expect(replay.state).toBe(state);
  });

  it('the smash result survives reload and a syncCode round trip', () => {
    const smashed = smashSkyCrate({ ...createDefaultState(), skyCrates: [2, 4], skyMood: 'twilight' }, 2).state;
    window.localStorage.clear();
    saveUniverseState(smashed);
    const reloaded = loadUniverseState(smashed.weekId);
    expect(reloaded).toMatchObject({ skyCrates: [4], wardrobeUnlocked: ['cape'], wardrobeEquipped: ['cape'], skyMood: 'twilight' });

    const decoded = decodeSyncCode(encodeSyncCode(smashed));
    expect(decoded.ok).toBe(true);
    if (!decoded.ok) return;
    expect(decoded.state).toMatchObject({
      skyCrates: [4],
      wardrobeUnlocked: ['cape'],
      wardrobeEquipped: ['cape'],
      skyMood: 'twilight',
      skyMode: 'aurora',
      gems: smashed.gems,
      blockInventory: smashed.blockInventory,
    });
    // A pre-Pillar-3 save simply has none of it
    const legacy = sanitizeState({ ...createDefaultState(), skyCrates: undefined, wardrobeUnlocked: undefined, wardrobeEquipped: undefined, skyMood: undefined });
    expect(legacy).toMatchObject({ skyCrates: [], wardrobeUnlocked: [], wardrobeEquipped: [], skyMood: 'auto' });
  });

  it('sanitizes forged crate / wardrobe / mood values', () => {
    const forged = sanitizeState({
      ...createDefaultState(),
      skyCrates: [0, 6, 2, 2, 'x', 4.5, 5],
      wardrobeUnlocked: ['hat', 'hat', 'crown', 'jetpack'],
      wardrobeEquipped: ['hat', 'wings', 'cape'], // wings + cape were never unlocked
      skyMood: 'golden',
      skyMode: 'aurora', // a pinned Golden Hour always runs on the day base
    });
    expect(forged.skyCrates).toEqual([2, 5]);
    expect(forged.wardrobeUnlocked).toEqual(['hat']);
    expect(forged.wardrobeEquipped).toEqual(['hat']);
    expect(forged.skyMood).toBe('golden');
    expect(forged.skyMode).toBe('day');
    expect(sanitizeState({ ...createDefaultState(), skyMood: 'disco' }).skyMood).toBe('auto');
  });

  it('equip / unequip only touches unlocked cosmetics; Sky Mood pins its base sky; the HUD toggle hands it back to Auto', () => {
    const base: UniverseState = { ...createDefaultState(), wardrobeUnlocked: ['cape', 'wings'], wardrobeEquipped: ['cape'] };
    expect(toggleWardrobe(base, 'hat')).toBe(base); // locked: no change
    expect(toggleWardrobe(base, 'wings').wardrobeEquipped).toEqual(['cape', 'wings']);
    expect(toggleWardrobe(base, 'cape').wardrobeEquipped).toEqual([]);

    expect(SKY_MOODS).toEqual(['auto', 'golden', 'twilight', 'aurora']);
    expect(applySkyMood(base, 'golden')).toMatchObject({ skyMood: 'golden', skyMode: 'day' });
    expect(applySkyMood(base, 'twilight')).toMatchObject({ skyMood: 'twilight', skyMode: 'aurora' });
    expect(applySkyMood(applySkyMood(base, 'golden'), 'aurora')).toMatchObject({ skyMood: 'aurora', skyMode: 'aurora' });
    expect(applySkyMood(applySkyMood(base, 'golden'), 'auto')).toMatchObject({ skyMood: 'auto', skyMode: 'day' });
    expect(toggleSkyMode(applySkyMood(base, 'golden'))).toMatchObject({ skyMood: 'auto', skyMode: 'aurora' });
  });
});

describe('v3.0 Pillar 3 — Sky-Crate field, living-landmark maths & Pip zoomies (pure)', () => {
  it('seats one crate per station on the plaza, drops it in, takes 3 hits and then is gone', () => {
    const seats = [1, 2, 3, 4, 5].map(skyCrateSeat);
    for (const seat of seats) expect(Math.hypot(seat.x - 0, seat.z + 3)).toBeCloseTo(3.85, 2);
    for (let i = 0; i < seats.length; i++) {
      for (let j = i + 1; j < seats.length; j++) {
        expect(Math.hypot(seats[i].x - seats[j].x, seats[i].z - seats[j].z)).toBeGreaterThan(1.5);
      }
    }
    const field = new SkyCrateField();
    field.seat(() => 0.5);
    field.sync([4], false); // reload: already waiting on the ground
    field.sync([4, 2]); // a freshly earned crate arrives from the sky
    expect(field.crates.map(c => [c.arena, c.fall])).toEqual([[4, 0], [2, 1]]);
    const fresh = field.crates[1];
    expect(field.strike(fresh)).toBe(0); // cannot be hit while it is still falling
    let landed = 0;
    for (let i = 0; i < 80; i++) landed += field.advance(0.016).length;
    expect(landed).toBe(1);
    expect(fresh.fall).toBe(0);
    expect(fresh.base.y).toBe(0.5);
    expect(field.nearest(new THREE.Vector3(fresh.base.x + 1, 0, fresh.base.z), 2.3)).toBe(fresh);
    const ray = new THREE.Ray(new THREE.Vector3(fresh.base.x, 3, fresh.base.z + 4), new THREE.Vector3(0, -0.5, -1).normalize());
    expect(field.pick(ray, Infinity)).toBe(fresh);
    expect(SKY_CRATE_HITS).toBe(3);
    expect(field.strike(fresh)).toBe(1);
    expect(fresh.wobble).toBe(1);
    expect(fresh.flash).toBe(1);
    field.advance(0.1);
    expect(fresh.wobble).toBeLessThan(1);
    expect(field.strike(fresh)).toBe(2);
    expect(field.crates).toContain(fresh);
    expect(field.strike(fresh)).toBe(3);
    expect(field.crates.map(c => c.arena)).toEqual([4]); // the other crate keeps waiting
    expect(field.strike(fresh)).toBe(0);
  });

  it('the shatter shower is visual only: loot flies to the pack but is never collected twice', () => {
    const field = new HarvestField();
    const collect = vi.fn();
    field.whack(new THREE.Vector3(0, 1, 0), [0xff6fb5, 0xffd45e], 0);
    expect(field.swing).toBe(1);
    expect(field.shards.length).toBeGreaterThan(0);
    expect(field.drops).toHaveLength(0);
    field.whack(new THREE.Vector3(0, 1, 0), [0xff6fb5, 0xffd45e], 9);
    expect(field.drops).toHaveLength(1);
    expect(field.drops[0].pieces).toHaveLength(9);
    const pack = new THREE.Vector3(3, 1, 0);
    for (let i = 0; i < 60; i++) field.advance(0.016, pack, collect);
    expect(field.drops[0].pieces[0].position.distanceTo(pack)).toBeLessThan(1.5); // magnet-flying home
    for (let i = 0; i < 60; i++) field.advance(0.016, pack, collect);
    expect(field.drops).toHaveLength(0);
    expect(collect).not.toHaveBeenCalled();
  });

  it('Clocktower hands, gear and pendulum, the Forge breath and the dome swirl all move with time', () => {
    expect(clockAngles(0)).toEqual({ hour: 0, minute: 0 });
    expect(clockAngles(900).minute).toBeCloseTo(Math.PI / 2, 6); // quarter past
    expect(clockAngles(3 * 3600).hour).toBeCloseTo(Math.PI / 2, 6); // three o'clock
    expect(clockAngles(15 * 3600).hour).toBeCloseTo(Math.PI / 2, 6); // 12-hour dial
    expect(clockAngles(60).minute - clockAngles(0).minute).toBeCloseTo((2 * Math.PI) / 60, 6);
    expect(CLOCK_GEAR_SPEED).toBeGreaterThan(0);
    // The pendulum really swings both ways (about ±17°) rather than twitching
    const swing = Array.from({ length: 200 }, (_, i) => pendulumAngle(i * 0.016));
    expect(Math.max(...swing)).toBeGreaterThan(0.25);
    expect(Math.min(...swing)).toBeLessThan(-0.25);
    expect(Math.max(...swing)).toBeLessThanOrEqual(0.3);

    const breath = Array.from({ length: 400 }, (_, i) => forgeBreath(i * 0.016));
    expect(Math.min(...breath)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...breath)).toBeLessThanOrEqual(1);
    expect(Math.max(...breath) - Math.min(...breath)).toBeGreaterThan(0.7);

    const center = new THREE.Vector3(16.5, 1.5, 10.5);
    for (let i = 0; i < 16; i++) {
      const a = domeFirefly(i, 2, center, 1.9).clone();
      const b = domeFirefly(i, 3.5, center, 1.9).clone();
      expect(a.distanceTo(b)).toBeGreaterThan(0.05); // swirling, not parked
      for (const p of [a, b]) {
        expect(Math.hypot(p.x - center.x, p.z - center.z)).toBeLessThanOrEqual(1.9 * 0.91);
        expect(p.y).toBeGreaterThan(center.y - 0.4);
        expect(p.y).toBeLessThan(center.y + 1.2);
      }
    }
  });

  it('Pip zoomies run a real hopping circle for a few seconds, then end', () => {
    const root = new THREE.Group();
    const bodyPivot = new THREE.Group();
    root.add(bodyPivot);
    root.position.set(1, 0, 0);
    const pip = { id: 'pip', root, bodyPivot, baseScale: 1, heading: 0 } as unknown as VoxelPetInstance;
    const map = { height: () => 0 } as unknown as Parameters<PetZoomies['step']>[1];
    const zoomies = new PetZoomies();
    const puff = vi.fn();
    expect(zoomies.step(pip, map, 0.016, 0, puff)).toBe(false); // idle until triggered
    zoomies.start({ ...pip, id: 'mochi' } as unknown as VoxelPetInstance); // only Pip gets the zoomies
    expect(zoomies.active).toBe(false);
    zoomies.start(pip, new THREE.Vector3(0, 0, 0));
    expect(zoomies.active).toBe(true);
    let frames = 0;
    let hop = 0;
    const xs: number[] = [];
    const zs: number[] = [];
    while (zoomies.step(pip, map, 0.016, frames * 0.016, puff) && frames < 1000) {
      frames++;
      hop = Math.max(hop, bodyPivot.position.y);
      xs.push(root.position.x);
      zs.push(root.position.z);
      expect(Math.hypot(root.position.x, root.position.z)).toBeLessThan(1.2); // circles the anchor
    }
    expect(frames * 0.016).toBeCloseTo(ZOOMIES_SECONDS, 1);
    expect(zoomies.swept).toBeGreaterThan(Math.PI * 2); // at least one full lap
    expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(1.5);
    expect(Math.max(...zs) - Math.min(...zs)).toBeGreaterThan(1.5);
    expect(hop).toBeGreaterThan(0.25);
    expect(puff.mock.calls.length).toBeGreaterThanOrEqual(5); // sparkle / heart puffs along the way
    expect(zoomies.active).toBe(false);
  });
});

describe('v3.0 Pillar 3 — Wearable Wardrobe inside the shared character batch', () => {
  const walker = (over: Partial<Record<string, unknown>> = {}): Walker =>
    ({ position: new THREE.Vector3(0, 0, 0), lift: 0, heading: 0, moving: false, gliding: false, wingOpen: 0, velocity: 0, ...over }) as unknown as Walker;
  const boxesOf = (batch: CharacterBatch) => (batch as unknown as { boxes: { color: number }[] }).boxes;
  const m = new THREE.Matrix4();
  const shownCount = (batch: CharacterBatch, colors: readonly number[]): number =>
    boxesOf(batch).reduce((n, b, i) => {
      if (!colors.includes(b.color)) return n;
      batch.mesh.getMatrixAt(i, m);
      return n + (m.elements[0] !== 0 || m.elements[5] !== 0 ? 1 : 0);
    }, 0);
  const P = VIOLET_PALETTE;
  const CAPE: readonly number[] = [P.capeRoyal, P.capeDeep];
  const HAT: readonly number[] = [P.hatLavender, P.hatDeep, P.hatStar];

  it('adds cape + hat as boxes of the one shared mesh (no new mesh, no new material)', () => {
    const batch = new CharacterBatch([]);
    expect(batch.mesh.name).toBe('violet-and-companions');
    expect(batch.mesh.count).toBe(boxesOf(batch).length);
    expect(batch.firstPersonMesh.material).toBe(batch.mesh.material);
    const violet = boxesOf(batch).slice(0, batch.violetBoxCount);
    expect(violet.filter(b => CAPE.includes(b.color))).toHaveLength(5); // mantle + two lined panels
    expect(violet.filter(b => HAT.includes(b.color))).toHaveLength(9); // brim, cone tiers, star tip
    expect(violet.filter(b => b.color === P.capeGold)).toHaveLength(3); // clasp, hem, hat band
    // Wardrobe colours are new hexes: her base outfit keeps its exact palette
    for (const hex of [...CAPE, ...HAT, P.capeGold, P.capeStar]) {
      expect([P.top, P.sparkle, P.crownBand, P.crownPoint, P.bowLavender, P.sneaker, P.hair]).not.toContain(hex);
    }
  });

  it('shows a cosmetic only while it is worn, and never on her own body in first person', () => {
    const batch = new CharacterBatch([]);
    const w = walker();
    batch.update(w, 0, false, false, false, false);
    expect(shownCount(batch, CAPE)).toBe(0);
    expect(shownCount(batch, HAT)).toBe(0);
    expect(batch.wardrobeShown).toEqual({ crown: false, cape: false, hat: false, wings: false });
    expect(batch.wingsMesh.visible).toBe(false); // glide-only wings stay folded away, as before

    batch.setWardrobe({ cape: true });
    batch.update(w, 0.1, false, false, false, false);
    expect(shownCount(batch, CAPE)).toBe(5);
    expect(shownCount(batch, HAT)).toBe(0);
    batch.setWardrobe({ hat: true });
    batch.update(w, 0.2, false, true, false, false);
    expect(shownCount(batch, CAPE)).toBe(5);
    expect(shownCount(batch, HAT)).toBe(9);
    expect(batch.wardrobeShown).toEqual({ crown: true, cape: true, hat: true, wings: false });

    batch.update(w, 0.3, true, true, false, false); // first person
    expect(shownCount(batch, CAPE)).toBe(0);
    expect(shownCount(batch, HAT)).toBe(0);
    expect(batch.wardrobeShown).toMatchObject({ crown: false, cape: false, hat: false });

    batch.setWardrobe({ cape: false, hat: false });
    batch.update(w, 0.4, false, false, false, false);
    expect(shownCount(batch, CAPE)).toBe(0);
    expect(shownCount(batch, HAT)).toBe(0);
  });

  it('the Starlight Cape trails behind a walk and billows higher on a jump', () => {
    const batch = new CharacterBatch([]);
    batch.setWardrobe({ cape: true });
    // Star-gold boxes in build order: collar clasp, cape hem, hat band
    const golds = boxesOf(batch).map((b, i) => (b.color === P.capeGold ? i : -1)).filter(i => i >= 0);
    expect(golds).toHaveLength(3);
    const hemIndex = golds[1];
    const hemBack = (w: Walker, t0: number): number => {
      let z = 0;
      for (let i = 0; i < 40; i++) {
        batch.update(w, t0 + i * 0.016, false, false, false, false);
        batch.mesh.getMatrixAt(hemIndex, m);
        z += m.elements[14];
      }
      return z / 40; // averaged over the flap
    };
    const idle = hemBack(walker(), 0);
    const walking = hemBack(walker({ moving: true }), 1);
    const jumping = hemBack(walker({ lift: 0.9, velocity: 2 }), 2);
    // Heading 0 faces +z, so "behind her" is -z
    expect(walking).toBeLessThan(idle - 0.08);
    expect(jumping).toBeLessThan(walking - 0.05);
  });

  it('Crystal Wings are always worn (folded, shimmering), flare wider on a glide, and frame the view in 1P', () => {
    const span = (batch: CharacterBatch): number => {
      let max = 0;
      for (let i = 0; i < batch.wingsMesh.count; i++) {
        batch.wingsMesh.getMatrixAt(i, m);
        max = Math.max(max, Math.abs(m.elements[12]));
      }
      return max;
    };
    const plain = new CharacterBatch([]);
    plain.update(walker({ wingOpen: 1, gliding: true, lift: 2 }), 0, false, false, false, false);
    const glideSpan = span(plain);
    expect(plain.wingsMesh.visible).toBe(true);

    const worn = new CharacterBatch([]);
    worn.setWardrobe({ wings: true });
    worn.update(walker(), 0, false, false, false, false);
    expect(worn.wingsMesh.visible).toBe(true); // standing on the ground, wings still on her back
    expect(worn.wingsMesh.count).toBe(22);
    expect(worn.wardrobeShown.wings).toBe(true);
    const restSpan = span(worn);
    expect(restSpan).toBeGreaterThan(0.2);
    const c0 = new THREE.Color();
    const c1 = new THREE.Color();
    worn.wingsMesh.getColorAt(3, c0);
    worn.update(walker(), 0.6, false, false, false, false);
    worn.wingsMesh.getColorAt(3, c1);
    expect(c0.equals(c1)).toBe(false); // shimmer

    worn.update(walker({ wingOpen: 1, gliding: true, lift: 2 }), 0, false, false, false, false);
    const flareSpan = span(worn);
    expect(flareSpan).toBeGreaterThan(restSpan * 1.3);
    expect(flareSpan).toBeGreaterThan(glideSpan * 1.05); // wider than the plain glide wings

    // First person: subtle wingtips at the edge of view (much smaller than the 3P wings)
    worn.update(walker(), 1, true, false, false, false);
    expect(worn.wingsMesh.visible).toBe(true);
    worn.wingsMesh.getMatrixAt(0, m);
    const tip = new THREE.Vector3().setFromMatrixScale(m).length();
    worn.update(walker(), 1, false, false, false, false);
    worn.wingsMesh.getMatrixAt(0, m);
    expect(tip).toBeLessThan(new THREE.Vector3().setFromMatrixScale(m).length() * 0.5);

    worn.setWardrobe({ wings: false });
    worn.update(walker(), 2, false, false, false, false);
    expect(worn.wingsMesh.visible).toBe(false);
  });
});

describe('v3.0 Pillar 3 — menus: Wardrobe tiles (Sanctuary) and Sky Mood (Settings → System)', () => {
  it('Crown & Decor lists the three Sky-Crate cosmetics: locked teasers, then accessible wear switches', () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    let state: UniverseState = { ...createDefaultState(), wardrobeUnlocked: ['cape'], wardrobeEquipped: [] };
    const toggled: WardrobeId[] = [];
    mountSanctuaryShop(host, {
      cartridge: CART,
      getState: () => state,
      onBuyBlockPack: () => undefined,
      onUnlockPet: () => undefined,
      onSelectActivePet: () => undefined,
      onUnlockDecor: () => undefined,
      onToggleWardrobe: (id) => {
        toggled.push(id);
        state = toggleWardrobe(state, id);
      },
      initialTab: 'crown',
      onClose: () => undefined,
    });
    const tiles = () => Array.from(host.querySelectorAll<HTMLElement>('.wardrobe-shelf > .wardrobe-tile'));
    expect(tiles().map(t => t.dataset.wardrobeTile)).toEqual(['cape', 'hat', 'wings']);
    expect(tiles().map(t => t.querySelector('strong')?.textContent)).toEqual(['Starlight Cape', 'Star-Wizard Hat', 'Crystal Wings']);
    expect(host.querySelectorAll('[data-role="wardrobe-locked"]')).toHaveLength(2);
    expect(tiles()[1].textContent).toContain('Next Sky-Crate prize');
    expect(tiles()[2].querySelector('[data-wardrobe]')).toBeNull(); // locked cosmetics cannot be worn
    // The Vault crown tile + decor shelf are untouched
    expect(host.querySelector('.crown-badge-tile')).not.toBeNull();
    expect(host.querySelectorAll('.decor-shelf .shelf-tile')).toHaveLength(CART.decor.length);

    const sw = () => host.querySelector<HTMLButtonElement>('[data-wardrobe="cape"]')!;
    expect(sw().getAttribute('role')).toBe('switch');
    expect(sw().getAttribute('aria-checked')).toBe('false');
    expect(sw().getAttribute('aria-label')).toBe('Wear the Starlight Cape');
    sw().click();
    expect(toggled).toEqual(['cape']);
    expect(sw().getAttribute('aria-checked')).toBe('true');
    expect(tiles()[0].classList.contains('is-worn')).toBe(true);
    sw().click();
    expect(sw().getAttribute('aria-checked')).toBe('false');
    expect(state.wardrobeEquipped).toEqual([]);
    host.remove();

    // Zero-scroll contract: one 3-column row of compact tiles with a full-size tap target
    expect(declares('.shelf-grid', 'grid-template-columns', /^repeat\(3, minmax\(0, 1fr\)\)$/)).toBe(true);
    expect(declares('.wardrobe-tile', 'grid-template-columns', /^auto minmax\(0, 1fr\) auto$/)).toBe(true);
    expect(declares('.wardrobe-toggle', 'min-height', /^var\(--hit\)$/)).toBe(true);
    expect(declares('.wardrobe-toggle', 'min-width', /^var\(--hit\)$/)).toBe(true);
  });

  it('Settings → System offers the four Sky Moods without adding a grid row (zero-scroll layout kept)', () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    let state = createDefaultState();
    const picked: SkyMood[] = [];
    const cb: ParentHubCallbacks = {
      initialTab: 'system',
      cartridge: CART,
      getState: () => state,
      getResolvedTier: () => 'ultra-4k',
      getGpuInfo: () => ({ renderer: 'Test GPU', integrated: false, software: false }),
      onToggleSignOff: () => undefined,
      onChangeQualityTier: () => undefined,
      onChangeSkyMood: (mood) => {
        picked.push(mood);
        state = applySkyMood(state, mood);
      },
      onToggleSfx: () => undefined,
      getAudioPrefs: () => ({ music: true, sfx: true }),
      onToggleMusic: () => undefined,
      onToggleSfxChannel: () => undefined,
      onClearCoachRadar: () => undefined,
      onResetDaily: () => undefined,
      onFullWeeklyReset: () => undefined,
      onApplyImportedState: () => undefined,
      onPrintMats: () => undefined,
      onClose: () => undefined,
    };
    const handle = mountParentHub(host, cb);
    const buttons = () => Array.from(host.querySelectorAll<HTMLButtonElement>('.hub-sky-card [data-sky-mood]'));
    expect(buttons().map(b => b.dataset.skyMood)).toEqual(['auto', 'golden', 'twilight', 'aurora']);
    expect(buttons().map(b => b.textContent?.trim())).toEqual(['Auto · Progress', 'Golden Hour', 'Cozy Twilight', 'Aurora']);
    expect(buttons().map(b => b.getAttribute('aria-pressed'))).toEqual(['true', 'false', 'false', 'false']);
    buttons()[2].click();
    expect(picked).toEqual(['twilight']);
    expect(state).toMatchObject({ skyMood: 'twilight', skyMode: 'aurora' });
    expect(buttons().map(b => b.getAttribute('aria-pressed'))).toEqual(['false', 'false', 'true', 'false']);
    buttons()[1].click();
    expect(state).toMatchObject({ skyMood: 'golden', skyMode: 'day' });

    // Layout: the System grid still has exactly its three areas. Sky Mood shares the Audio column,
    // which spans both rows and is the shorter column, so the sheet height does not grow.
    const grid = host.querySelector('.hub-grid-system')!;
    expect(Array.from(grid.children).map(c => c.className.split(' ').find(n => n.startsWith('hub-')))).toEqual([
      'hub-gfx-card', 'hub-side-col', 'hub-reset-card',
    ]);
    expect(Array.from(host.querySelector('.hub-side-col')!.children).map(c => c.classList.contains('hub-audio-card') || c.classList.contains('hub-sky-card'))).toEqual([true, true]);
    for (const note of host.querySelectorAll('.hub-sky-card .muted-note')) expect((note.textContent ?? '').trim().length).toBeLessThanOrEqual(100);
    expect(declares('.hub-side-col', 'grid-area', /^audio$/)).toBe(true);
    expect(declares('.sky-mood-row', 'grid-template-columns', /^repeat\(2, minmax\(0, 1fr\)\)$/)).toBe(true);
    expect(declares('.hub-grid-system .tier-btn-row .pill-btn', 'min-height', /^38px$/)).toBe(true);
    handle.destroy();
    host.remove();
  });
});

describe('v3.0 Pillar 3 — real engine: crate drop → smash → unlock, live Wardrobe, Sky Mood, living landmarks, <= 80 batches', () => {
  const crateHit = vi.fn();
  const smashCb = vi.fn();
  const collect = vi.fn();
  const tapPet = vi.fn();
  let host: HTMLDivElement;
  let engine: VoxelEngine;
  let state: UniverseState;
  let clock = 1000;
  let rafQueue: ((now: number) => void)[] = [];

  const step = (frames: number, ms = 16): void => {
    for (let i = 0; i < frames; i++) {
      clock += ms;
      const due = rafQueue;
      rafQueue = [];
      for (const cb of due) cb(clock);
    }
  };
  const fake2d = (canvas: HTMLCanvasElement): unknown => {
    const fn = (): unknown => proxy;
    const proxy: unknown = new Proxy(fn, {
      get: (_t, key) => (key === 'canvas' ? canvas : key === 'width' ? 10 : key === 'data' ? new Uint8ClampedArray(4) : proxy),
      set: () => true,
      apply: () => proxy,
    });
    return proxy;
  };
  /** Exactly what main.ts hands the engine on every commit. */
  const world = (s: UniverseState) => ({
    completedArenas: s.completedArenas,
    unlockedPets: s.unlockedPets,
    unlockedDecor: s.unlockedDecor,
    readyCheckDone: s.readyCheckDone,
    mosaicPixels: '',
    placedBlocks: s.placedBlocks,
    activePetId: s.activePetId,
    vaultClaimed: s.vaultClaimed,
    crownEquipped: s.crownEquipped,
    skyCrates: s.skyCrates,
    wardrobe: s.wardrobeEquipped,
    eventOverlay: s.eventOverlay,
    wonders: s.unlockedWonders,
  });
  const commit = (next: UniverseState): void => {
    state = saveUniverseState(next);
    engine.syncProgress(world(state));
  };
  const key = (k: string, type = 'keydown') => window.dispatchEvent(new KeyboardEvent(type, { key: k }));
  const priv = () => engine as unknown as {
    walker: { position: THREE.Vector3; heading: number };
    scene: THREE.Scene;
    island: {
      clockHands: { minutePivot: THREE.Group; hourPivot: THREE.Group };
      lights: { light: THREE.PointLight }[];
      anchors: { plaza: THREE.Vector3 };
      fx: { fireflyCenter: THREE.Vector3 };
    };
    particles: { kind?: string }[];
    particleMesh: THREE.InstancedMesh;
    hearts: unknown[];
    stars: unknown[];
    sunbeamMesh: THREE.Mesh;
    auroraMesh: THREE.Mesh;
    starPoints: THREE.Points;
    skyUniforms: { uHorizon: { value: THREE.Color } };
    rimLight: THREE.DirectionalLight;
    forgeLight: THREE.PointLight;
    characters: CharacterBatch;
  };
  const scene = () => engine.getQaSceneSnapshot();

  beforeAll(() => {
    vi.stubGlobal('requestAnimationFrame', (cb: (now: number) => void) => {
      rafQueue.push(cb);
      return rafQueue.length;
    });
    vi.stubGlobal('cancelAnimationFrame', () => {
      rafQueue = [];
    });
    vi.spyOn(performance, 'now').mockImplementation(() => clock);
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement, kind: string) {
      return (kind === '2d' ? fake2d(this) : null) as never;
    });
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1280 });
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 720 });
    window.localStorage.clear();
    document.body.innerHTML = '';
    host = document.createElement('div');
    document.body.appendChild(host);
    // A returning player: 4 Stars, Vault not yet earned, and one crate (station 4) left unsmashed last time
    state = {
      ...readyForArena2(),
      unlockedPets: ['pip', 'mochi', 'luna', 'waddles', 'clover', 'sparkle'],
      unlockedDecor: ['lanterns', 'aurora_arch', 'wishing_fountain', 'snowman_trio'],
      readyCheckDone: true,
      skyCrates: [4],
    };
    engine = new VoxelEngine(
      host,
      {
        onSelectLandmark: () => undefined,
        onTapPet: tapPet,
        onCollect: collect,
        onCrateHit: crateHit,
        // main.ts: bank the reward + unlock in one commit, then re-sync the world
        onSmashCrate: (arena) => {
          smashCb(arena);
          const res = smashSkyCrate(state, arena);
          if (res.smashed) commit(res.state);
        },
      },
      { qualityTier: 'ultra-4k', skyMode: 'aurora', skyMood: state.skyMood, ...world(state) },
    );
    step(4);
  }, 120_000);

  afterAll(() => {
    engine.dispose();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('reclaims draw batches before adding anything: hearts, stars and clock hands no longer own a batch', () => {
    const names: string[] = [];
    priv().scene.traverse(o => names.push(o.name));
    expect(names).not.toContain('emote-hearts');
    expect(names).not.toContain('emote-stars');
    expect(names).toContain('voxel-particles');
    const dial = priv().scene.getObjectByName('frost-clock-dial')!;
    const dialMeshes: string[] = [];
    dial.traverse(o => { if ((o as THREE.Mesh).isMesh) dialMeshes.push(o.name); });
    expect(dialMeshes).toEqual(['clock-pips']); // the two hand meshes (+ their two materials) are gone
    const beam = priv().scene.getObjectByName('beacon-beam') as THREE.Mesh;
    expect((beam.material as THREE.Material).forceSinglePass).toBe(true);
    const t = engine.getTelemetry();
    expect(t.batchCount).toBe(sceneBatches);
    expect(t.batchCount).toBeLessThanOrEqual(BASELINE_BATCHES - 4);
  });

  it('a crate left unsmashed is waiting on the plaza after a reload', () => {
    const crates = engine.getSkyCrates();
    expect(crates).toHaveLength(1);
    expect(crates[0]).toMatchObject({ arena: 4, hits: 0, hitsToSmash: 3, landed: true });
    const plaza = priv().island.anchors.plaza;
    expect(Math.hypot(crates[0].x - plaza.x, crates[0].z - plaza.z)).toBeCloseTo(3.85, 1); // central plaza ring
    expect(crates[0].y).toBeGreaterThan(-5);
    expect(crates[0].y).toBeLessThan(3);
    expect(scene().skyCrates).toEqual(crates);
  });

  it('completing a station spawns a persisted Sky-Crate that drops onto the plaza under its beam', () => {
    const lights = priv().scene.getObjectByName('meadow-glow-and-target-face') as THREE.InstancedMesh;
    step(2);
    const glowsBefore = lights.count;
    const award = tryAwardArenaStar(state, 2);
    expect(award.newlyAwarded).toBe(true);
    commit(award.state);
    expect(loadUniverseState(state.weekId).skyCrates).toEqual([2, 4]); // persisted in Path A storage

    const fresh = () => engine.getSkyCrates().find(c => c.arena === 2)!;
    expect(fresh()).toMatchObject({ arena: 2, landed: false, hits: 0 });
    step(2);
    expect(lights.count).toBe(glowsBefore + 3); // its golden sky-beam + glow: 3 more quads in the shared glow pool
    expect(engine.whackSkyCrate(2)).toBe(0); // still in the air: nothing to hit yet
    crateHit.mockClear();
    step(70);
    expect(fresh().landed).toBe(true);
    expect(crateHit).toHaveBeenCalledWith(0, 2); // touchdown thump
    const plaza = priv().island.anchors.plaza;
    expect(Math.hypot(fresh().x - plaza.x, fresh().z - plaza.z)).toBeCloseTo(3.85, 1);
    expect(engine.getTelemetry().batchCount).toBe(sceneBatches);
    expect(sceneBatches).toBeLessThanOrEqual(BASELINE_BATCHES - 4); // two crates + beams: still 0 new batches
  });

  it('Violet whacks it with the pickaxe in 3P and 1P: wobble, sparkles, then shatter → Gems, blocks and the Starlight Cape', () => {
    const canvas = host.querySelector('canvas')!;
    vi.spyOn(canvas, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 1280, 720));
    // Grounded boot already puts Violet in explore-3p beside Pip
    expect(engine.getTelemetry().gear).toBe('explore-3p');
    const target = engine.getSkyCrates().find(c => c.arena === 2)!;
    priv().walker.position.set(target.x + 0.3, target.y, target.z + 1.3); // walk up to it
    step(4);
    const prompt = host.querySelector<HTMLElement>('.walk-prompt')!;
    expect(prompt.hidden).toBe(false);
    expect(prompt.textContent).toBe('Sky-Crate   ◇◇◇');

    const gems = state.gems;
    const blocks = state.blockInventory;
    crateHit.mockClear();
    key('e'); // 3rd-person whack
    step(3);
    expect(engine.getSkyCrates().find(c => c.arena === 2)!.hits).toBe(1);
    expect(crateHit).toHaveBeenLastCalledWith(1, 2);
    expect(prompt.textContent).toBe('Sky-Crate   ◆◇◇');
    expect(scene().meadow!.swing).toBeGreaterThan(0); // the pickaxe really swung
    expect(scene().meadow!.shards).toBeGreaterThan(0); // sparkle shards
    expect(scene().emotes.stars).toBeGreaterThan(0); // sparkle flash
    expect(state.gems).toBe(gems); // nothing is paid before the crate breaks

    key('v');
    step(6);
    expect(engine.getTelemetry().gear).toBe('explore-1p');
    const click = (): void => {
      canvas.dispatchEvent(new MouseEvent('pointerdown', { clientX: 640, clientY: 360, button: 0 }));
      canvas.dispatchEvent(new MouseEvent('pointerup', { clientX: 640, clientY: 360, button: 0 }));
    };
    click(); // 1st-person whack
    step(3);
    expect(engine.getSkyCrates().find(c => c.arena === 2)!.hits).toBe(2);
    expect(smashCb).not.toHaveBeenCalled();
    click();
    step(2);

    // Shatter: crate gone, reward banked once, next Wardrobe cosmetic unlocked + worn, all persisted
    expect(crateHit.mock.calls.map(c => c[0])).toEqual([1, 2, 3]); // rising chime-crunch, then the shatter
    expect(smashCb).toHaveBeenCalledExactlyOnceWith(2);
    expect(engine.getSkyCrates().map(c => c.arena)).toEqual([4]); // the other crate keeps waiting
    expect(state.gems).toBe(gems + SKY_CRATE_GEMS);
    expect(state.blockInventory).toBe(blocks + SKY_CRATE_BLOCKS);
    expect(state.wardrobeUnlocked).toEqual(['cape']);
    expect(state.wardrobeEquipped).toEqual(['cape']);
    expect(scene().meadow!.pickups).toBe(9); // magnet-flying loot shower
    expect(priv().particles.filter(p => p.kind === 'crate-confetti').length).toBeGreaterThan(40); // confetti-voxel burst
    expect(scene().living!.pipZoomies).toBe(true); // Pip celebrates

    const reloaded = loadUniverseState(state.weekId);
    expect(reloaded).toMatchObject({ skyCrates: [4], wardrobeUnlocked: ['cape'], wardrobeEquipped: ['cape'], gems: state.gems });
    const synced = decodeSyncCode(encodeSyncCode(state));
    expect(synced.ok && synced.state).toMatchObject({ skyCrates: [4], wardrobeUnlocked: ['cape'], wardrobeEquipped: ['cape'] });

    step(120); // the shower flies home — and is never paid a second time
    expect(scene().meadow!.pickups).toBe(0);
    expect(collect).not.toHaveBeenCalled();
    expect(engine.whackSkyCrate(2)).toBe(0); // QA hook cannot re-open a smashed crate
    expect(state.gems).toBe(gems + SKY_CRATE_GEMS);
    expect(engine.getTelemetry().batchCount).toBe(sceneBatches);
    expect(sceneBatches).toBeLessThanOrEqual(BASELINE_BATCHES - 4);
  });

  it('Pip zoomies: a crate smash or an E-pet sends him circling, then he settles beside Violet', () => {
    step(200); // the smash zoomies run out
    expect(scene().living!.pipZoomies).toBe(false);
    const beside = (): number => {
      const pip = scene().pets.find(p => p.id === 'pip')!;
      const v = engine.getTelemetry().violet!;
      return Math.hypot(pip.worldX - v.x, pip.worldZ - v.z);
    };
    expect(beside()).toBeLessThan(2.2);

    const prompt = host.querySelector<HTMLElement>('.walk-prompt')!;
    expect(prompt.textContent).toBe('E  ·  Pet Pip');
    tapPet.mockClear();
    key('e');
    expect(tapPet).toHaveBeenCalledWith('pip', expect.any(String));
    step(1);
    expect(scene().living!.pipZoomies).toBe(true);
    const xs: number[] = [];
    const zs: number[] = [];
    let hearts = 0;
    for (let i = 0; i < 150 && scene().living!.pipZoomies; i++) {
      step(1);
      const pip = scene().pets.find(p => p.id === 'pip')!;
      xs.push(pip.worldX);
      zs.push(pip.worldZ);
      hearts = Math.max(hearts, scene().emotes.hearts + scene().emotes.stars);
    }
    expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(1.2); // a real circle around Violet
    expect(Math.max(...zs) - Math.min(...zs)).toBeGreaterThan(1.2);
    expect(hearts).toBeGreaterThan(0); // heart / sparkle puffs
    step(220);
    expect(scene().living!.pipZoomies).toBe(false);
    expect(beside()).toBeLessThan(2.2);
  });

  it('equip / unequip in the Sanctuary changes what Violet is wearing in the live 3D scene', () => {
    key('v');
    step(6);
    expect(engine.getTelemetry().gear).toBe('explore-3p');
    const P = VIOLET_PALETTE;
    const m = new THREE.Matrix4();
    const drawn = (colors: readonly number[]): number => {
      const batch = priv().characters;
      return (batch as unknown as { boxes: { color: number }[] }).boxes.reduce((n, b, i) => {
        if (!colors.includes(b.color)) return n;
        batch.mesh.getMatrixAt(i, m);
        return n + (m.elements[0] !== 0 || m.elements[5] !== 0 ? 1 : 0);
      }, 0);
    };
    expect(scene().wardrobe).toEqual({ crown: false, cape: true, hat: false, wings: false }); // cape from the crate
    expect(drawn([P.capeRoyal])).toBeGreaterThan(0);

    // Two more crates' worth of prizes, taken off, so the shelf has all three switches
    commit({ ...state, wardrobeUnlocked: ['cape', 'hat', 'wings'], wardrobeEquipped: ['cape'] });
    const shop = document.createElement('div');
    document.body.appendChild(shop);
    mountSanctuaryShop(shop, {
      cartridge: CART,
      getState: () => state,
      onBuyBlockPack: () => undefined,
      onUnlockPet: () => undefined,
      onSelectActivePet: () => undefined,
      onUnlockDecor: () => undefined,
      onToggleWardrobe: (id) => commit(toggleWardrobe(state, id)),
      initialTab: 'crown',
      onClose: () => undefined,
    });
    const flip = (id: WardrobeId): void => {
      shop.querySelector<HTMLButtonElement>(`[data-wardrobe="${id}"]`)!.click();
      step(2);
    };
    const before = engine.getTelemetry().batchCount;

    flip('hat');
    expect(scene().wardrobe).toMatchObject({ cape: true, hat: true });
    expect(drawn([P.hatLavender, P.hatStar])).toBeGreaterThan(0);
    flip('cape');
    expect(scene().wardrobe).toMatchObject({ cape: false, hat: true });
    expect(drawn([P.capeRoyal, P.capeDeep])).toBe(0);
    flip('wings');
    const wings = priv().scene.getObjectByName('violet-crystal-wings') as THREE.InstancedMesh;
    expect(scene().wardrobe!.wings).toBe(true);
    expect(wings.visible).toBe(true); // on her back while she is standing on the ground
    expect(wings.count).toBe(22);
    flip('wings');
    expect(wings.visible).toBe(false);
    flip('hat');
    expect(drawn([P.hatLavender, P.hatDeep, P.hatStar])).toBe(0);
    expect(scene().wardrobe).toEqual({ crown: false, cape: false, hat: false, wings: false });
    expect(loadUniverseState(state.weekId).wardrobeEquipped).toEqual([]); // persisted

    flip('cape');
    flip('hat');
    flip('wings');
    expect(scene().wardrobe).toEqual({ crown: false, cape: true, hat: true, wings: true });
    expect(loadUniverseState(state.weekId).wardrobeEquipped).toEqual(['cape', 'hat', 'wings']);
    expect(engine.getTelemetry().batchCount).toBe(before); // the whole Wardrobe: 0 extra batches
    shop.remove();
  });

  it('Sky Mood regrades the sky: golden-hour rim light + god-rays, cozy twilight, aurora shafts; Auto follows progress', () => {
    const beams = () => (priv().sunbeamMesh.material as THREE.ShaderMaterial).uniforms;
    const atmosphere = () => scene().atmosphere!;
    // Auto on the night base at 5/5: the aurora now sheds soft mint light shafts
    expect(engine.getSkyMood()).toBe('auto');
    expect(atmosphere()).toMatchObject({ skyMood: 'auto', grade: 'aurora', shafts: true });
    const fullAuroraShafts = atmosphere().shaftOpacity;

    engine.setSkyMood('golden');
    expect(engine.getTelemetry().skyMode).toBe('day');
    expect(atmosphere()).toMatchObject({ skyMood: 'golden', grade: 'golden', shafts: true, shaftOpacity: 0.3, caustics: 0.85 });
    expect((beams().uColor.value as THREE.Color).getHex()).toBe(0xffc56e);
    expect(priv().rimLight.color.getHex()).toBe(0xffa25e); // golden-hour rim light
    expect(priv().rimLight.intensity).toBeGreaterThan(1);
    expect(priv().auroraMesh.visible).toBe(false);
    expect(priv().starPoints.visible).toBe(false);
    const goldenRim = priv().rimLight.intensity;

    engine.setSkyMood('twilight');
    expect(engine.getTelemetry().skyMode).toBe('aurora');
    expect(atmosphere()).toMatchObject({ grade: 'twilight', shafts: true, shaftOpacity: 0.1 });
    expect(priv().starPoints.visible).toBe(true); // first stars
    expect(priv().auroraMesh.visible).toBe(false); // no curtains at dusk
    expect(priv().rimLight.intensity).toBeLessThan(goldenRim);

    engine.setSkyMood('aurora');
    expect(atmosphere()).toMatchObject({ grade: 'aurora', shafts: true, shaftOpacity: fullAuroraShafts });
    expect(priv().auroraMesh.visible).toBe(true);
    expect((beams().uColor.value as THREE.Color).getHex()).toBe(0x8ff2e0); // aurora light shafts

    // Snowfall keeps falling and drifts sideways (zero new batches: same Points)
    const snow = (priv().scene.getObjectByName('snow-sparkles') as THREE.Points).geometry.getAttribute('position');
    const x0 = snow.getX(7);
    const y0 = snow.getY(7);
    step(30);
    expect(snow.getY(7)).not.toBe(y0);
    expect(snow.getX(7)).not.toBe(x0);

    // The HUD Day / Aurora toggle releases a pinned mood back to Auto
    engine.setSkyMood('golden');
    engine.setSkyMode('aurora');
    expect(engine.getSkyMood()).toBe('auto');
    expect(atmosphere().grade).toBe('aurora');

    // Auto · Progress: no Stars → the opening aurora sky has no shafts; every Star deepens them
    engine.syncProgression([], 1);
    expect(atmosphere()).toMatchObject({ shafts: false, shaftOpacity: 0 });
    engine.syncProgression([1, 2], 3);
    const two = atmosphere().shaftOpacity;
    expect(two).toBeGreaterThan(0);
    engine.syncProgression([1, 2, 3, 4, 5], null);
    expect(atmosphere().shaftOpacity).toBeGreaterThan(two);
    engine.setSkyMode('day');
    expect(atmosphere()).toMatchObject({ grade: 'day', shafts: true });
    expect(atmosphere().shaftOpacity).toBeGreaterThan(0.15); // brighter than the 0-Star daytime beams
    engine.setSkyMode('aurora');
    step(2);
    expect(engine.getTelemetry().batchCount).toBe(sceneBatches);
  });

  it('living landmarks: the clock hands turn with dt, the gear and pendulum move, the Forge breathes, fireflies swirl', () => {
    const a = scene().living!;
    const hands = priv().island.clockHands;
    expect(hands.minutePivot.rotation.z).toBeCloseTo(-a.minuteAngle, 6);
    expect(hands.hourPivot.rotation.z).toBeCloseTo(-a.hourAngle, 6);
    const voxels = priv().scene.getObjectByName('meadow-crystals-furniture-and-loot') as THREE.InstancedMesh;
    expect(voxels.count).toBeGreaterThan(14); // hands, gear train and pendulum are drawn in the shared pool

    const glow: number[] = [];
    const light: number[] = [];
    let embers = 0;
    const frames = 300;
    for (let i = 0; i < frames; i++) {
      step(1);
      const l = scene().living!;
      glow.push(l.forgeGlow);
      light.push(priv().forgeLight.intensity);
      embers = Math.max(embers, l.forgeEmbers);
    }
    const b = scene().living!;
    const seconds = (b.clockSeconds - a.clockSeconds + 86400) % 86400;
    expect(seconds).toBeCloseTo(frames * 0.016, 1); // the tower keeps time on the frame clock
    const turn = (to: number, from: number): number => (to - from + Math.PI * 2) % (Math.PI * 2);
    expect(turn(b.minuteAngle, a.minuteAngle)).toBeCloseTo((seconds / 3600) * Math.PI * 2, 6);
    expect(turn(b.hourAngle, a.hourAngle)).toBeCloseTo((seconds / 43200) * Math.PI * 2, 6);
    expect(turn(b.minuteAngle, a.minuteAngle)).toBeGreaterThan(0);
    expect(hands.minutePivot.rotation.z).toBeCloseTo(-b.minuteAngle, 6);
    expect(turn(b.gearAngle, a.gearAngle)).toBeCloseTo(seconds * CLOCK_GEAR_SPEED, 3);
    expect(b.pendulum).not.toBe(a.pendulum);

    expect(Math.max(...glow) - Math.min(...glow)).toBeGreaterThan(0.6); // the hearth breathes
    expect(Math.max(...light) / Math.min(...light)).toBeGreaterThan(1.3); // and its light with it
    expect(embers).toBeGreaterThan(5); // ember sparks rising from the chimney

    // Snow-Dome fireflies + emotes ride the tail of the one particle mesh
    expect(b.fireflies).toBe(16);
    const mesh = priv().particleMesh;
    expect(mesh.name).toBe('voxel-particles');
    expect(mesh.count).toBeGreaterThanOrEqual(priv().particles.length + 32);
    const firefly = new THREE.Matrix4();
    const at = new THREE.Vector3();
    mesh.getMatrixAt(mesh.count - 2, firefly);
    const p0 = at.setFromMatrixPosition(firefly).clone();
    step(20);
    mesh.getMatrixAt(mesh.count - 2, firefly);
    const p1 = at.setFromMatrixPosition(firefly).clone();
    const domeCenter = priv().island.fx.fireflyCenter;
    expect(Math.hypot(p1.x - domeCenter.x, p1.z - domeCenter.z)).toBeLessThan(1.9); // inside the dome
    expect(p0.distanceTo(p1)).toBeGreaterThan(0.02); // and moving
  });

  it('keeps the crowned 5/5 Ultra showcase within 80 batches with Wonders and every overlay', () => {
    commit({
      ...state,
      completedArenas: [1, 2, 3, 4, 5],
      vaultClaimed: true,
      crownEquipped: true,
      skyCrates: [1, 2, 3, 4, 5],
      wardrobeUnlocked: ['cape', 'hat', 'wings'],
      wardrobeEquipped: ['cape', 'hat', 'wings'],
      placedBlocks: [
        { x: 3, y: 0, z: 10, type: 'crackling_hearth' }, { x: 6, y: 0, z: 10, type: 'cozy_pet_bed' },
        { x: 9, y: 0, z: 10, type: 'star_bounce' }, { x: 9, y: 0, z: 9, type: 'chime_note' },
        { x: 4, y: 0, z: 4, type: 'rainbow_prism' },
      ],
    });
    step(90);
    expect(engine.getSkyCrates()).toHaveLength(5);
    expect(engine.getSkyCrates().every(c => c.landed)).toBe(true);
    expect(engine.getTelemetry().violet?.crowned).toBe(true);
    expect(scene().wardrobe).toEqual({ crown: true, cape: true, hat: true, wings: true });
    const baseBatches = engine.getTelemetry().batchCount;
    const clearHorizon = priv().skyUniforms.uHorizon.value.clone();
    commit({ ...state, unlockedWonders: SANCTUARY_WONDERS.map(w => w.id) });
    for (const eventOverlay of ['holiday', 'winter', 'spring', 'celebration'] as const) {
      commit({ ...state, eventOverlay });
      step(4);
      expect(priv().skyUniforms.uHorizon.value.equals(clearHorizon)).toBe(false);
      expect(engine.getTelemetry().batchCount).toBe(baseBatches);
    }

    const counts: Record<string, number> = {};
    for (const mood of SKY_MOODS) {
      engine.setSkyMood(mood);
      engine.whackSkyCrate(1); // a crate mid-smash: wobble, flash, shards
      step(8);
      const t = engine.getTelemetry();
      expect(t.tier).toBe('ultra-4k');
      expect(t.batchCount).toBe(sceneBatches); // the QA number is the real scene count
      expect(t.batchCount).toBeLessThanOrEqual(80); // HARD ceiling
      expect(t.batchCount).toBeLessThanOrEqual(BASELINE_BATCHES - 4); // and the reclaim is locked in
      counts[mood] = t.batchCount;
    }
    // First person (viewmodel + wingtips) with a crate shattering in front of her
    key('v');
    step(6);
    expect(engine.getTelemetry().gear).toBe('explore-1p');
    engine.whackSkyCrate(3);
    engine.whackSkyCrate(3);
    engine.whackSkyCrate(3);
    step(4);
    expect(engine.getSkyCrates().map(c => c.arena)).not.toContain(3);
    const firstPerson = engine.getTelemetry().batchCount;
    expect(firstPerson).toBe(sceneBatches);
    expect(firstPerson).toBeLessThanOrEqual(BASELINE_BATCHES - 4);
    console.info(
      `[v5.0] Ultra 4K crowned 5/5 + Sky-Crates + full Wardrobe + Wonders + Celebration: batchCount = ${firstPerson} ` +
        `(was ${BASELINE_BATCHES}; ${BASELINE_BATCHES - firstPerson} reclaimed) | per mood ${JSON.stringify(counts)}`,
    );

    // Tablet Cozy carries the same Pillar 3 world inside the same ceiling
    engine.setQualityTier('tablet-cozy');
    step(30);
    const cozy = engine.getTelemetry();
    expect(cozy.tier).toBe('tablet-cozy');
    expect(cozy.batchCount).toBe(sceneBatches);
    expect(cozy.batchCount).toBeLessThanOrEqual(80);
    expect(engine.getSkyCrates().length).toBeGreaterThan(0); // waiting crates survive a tier switch
  });
});
