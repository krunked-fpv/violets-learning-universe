import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { sfx } from '../src/audio/sfx';
import {
  MAX_DAILY_RING_GEMS,
  SHOP_COLLECTIBLES,
  buyShopCollectible,
  createDefaultState,
  sanitizeState,
  toggleShopWearable,
  type ShopCollectibleId,
  type ShopWearableId,
  type UniverseState,
} from '../src/state/storage';
import { SAVING_GOALS_HINT, SHOP_TABS, mountSanctuaryShop, type ShopTab } from '../src/ui/SanctuaryShop';
import { CARTRIDGE_2026_12_14 as CART } from '../src/weeks/2026-12-14';
import { CharacterBatch, VIOLET_PALETTE as P, auroraWingColor } from '../src/world/characterBatch';
import type { Walker } from '../src/world/violetWalk';

function shop(initial: UniverseState, opts: { initialTab?: ShopTab; wired?: boolean } = {}) {
  let state = initial;
  const host = document.createElement('div');
  document.body.appendChild(host);
  const calls = {
    buy: vi.fn((id: ShopCollectibleId) => {
      state = buyShopCollectible(state, id);
    }),
    wear: vi.fn((id: ShopWearableId) => {
      state = toggleShopWearable(state, id);
    }),
  };
  const wired = opts.wired ?? true;
  mountSanctuaryShop(host, {
    cartridge: CART,
    getState: () => state,
    onBuyBlockPack: () => undefined,
    onUnlockPet: () => undefined,
    onSelectActivePet: () => undefined,
    onUnlockDecor: () => undefined,
    onBuyCollectible: wired ? calls.buy : undefined,
    onToggleShopWearable: wired ? calls.wear : undefined,
    initialTab: opts.initialTab ?? 'goals',
    onClose: () => undefined,
  });
  return { host, calls, getState: () => state };
}

const tiles = (host: HTMLElement) => Array.from(host.querySelectorAll<HTMLElement>('.goals-shelf > .goals-tile'));

describe('Sanctuary Shop — Saving Goals tab', () => {
  beforeEach(() => sfx.setMuted(true));
  afterEach(() => {
    sfx.setMuted(false);
    document.body.innerHTML = '';
  });

  it('adds a 4th "Saving Goals" tab with an owned/total count, keeping the original three first', () => {
    expect(SHOP_TABS.map((t) => t.id)).toEqual(['pets', 'blocks', 'crown', 'goals']);
    expect(SHOP_TABS[3].label).toBe('Saving Goals');
    const { host } = shop({ ...createDefaultState(), gems: 0 });
    const tabEls = Array.from(host.querySelectorAll<HTMLButtonElement>('[role="tab"][data-shop-tab]'));
    expect(tabEls.map((b) => b.dataset.shopTab)).toEqual(['pets', 'blocks', 'crown', 'goals']);
    expect(host.querySelector('.shelf-tabs')!.classList.contains('has-goals')).toBe(true);
    const goals = host.querySelector<HTMLButtonElement>('[data-shop-tab="goals"]')!;
    expect(goals.getAttribute('aria-selected')).toBe('true');
    expect(goals.querySelector('.shelf-tab-count')!.textContent).toBe(`0/${SHOP_COLLECTIBLES.length}`);
    expect(host.querySelector('[data-shop-panel="goals"]')!.getAttribute('aria-labelledby')).toBe('shop-tab-goals');
    // Arrow keys wrap across all four tabs
    goals.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    expect(host.querySelector('[data-shop-tab="pets"]')!.getAttribute('aria-selected')).toBe('true');
    host.querySelector('[data-shop-tab="pets"]')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }));
    expect(host.querySelector('[data-shop-tab="goals"]')!.getAttribute('aria-selected')).toBe('true');
  });

  it('hosts that do not wire onBuyCollectible keep the original 3-tab shelf', () => {
    const { host } = shop(createDefaultState(), { wired: false });
    const tabEls = Array.from(host.querySelectorAll<HTMLButtonElement>('[data-shop-tab]'));
    expect(tabEls.map((b) => b.dataset.shopTab)).toEqual(['pets', 'blocks', 'crown']);
    expect(host.querySelector('[data-shop-panel="pets"]')).not.toBeNull(); // initialTab 'goals' falls back
    expect(host.querySelector('.shelf-tabs')!.classList.contains('has-goals')).toBe(false);
  });

  it('shows all 9 collectibles cheapest first (15..110) with a one-line savings hint', () => {
    const { host } = shop({ ...createDefaultState(), gems: 0 });
    const t = tiles(host);
    expect(t).toHaveLength(9);
    const prices = t.map((el) => Number(el.querySelector<HTMLButtonElement>('[data-buy-collectible]')!.dataset.cost));
    expect(prices).toEqual([15, 25, 30, 40, 45, 60, 75, 90, 110]);
    expect(t.map((el) => el.dataset.collectibleTile)).toEqual([
      'berry_bow', 'snowflake_scarf', 'glow_mushroom_ring', 'crystal_harp', 'frost_mage_hat',
      'snowflake_windmill', 'mittens', 'aurora_wings', 'nova',
    ]);
    // Name, tinted emblem and a sub-line (kind, or species for companions)
    expect(t[0].querySelector('strong')!.textContent).toBe('Berry-Pink Bow');
    expect(t[0].querySelector<HTMLElement>('.shop-emblem')!.getAttribute('style')).toContain('#f472b6');
    expect(t[0].querySelector('.shop-sub')!.textContent).toBe('Wearable');
    expect(t[2].querySelector('.shop-sub')!.textContent).toBe('Plaza Decor');
    expect(t[6].querySelector('.shop-sub')!.textContent).toBe('Starlight Kitten');
    expect(t[8].querySelector('.shop-sub')!.textContent).toBe('Mini Pegasus');
    expect(t[8].querySelector('[data-buy-collectible="nova"]')!.textContent).toContain('110');

    const hint = host.querySelector('.goals-hint')!;
    expect(MAX_DAILY_RING_GEMS).toBe(33);
    expect(hint.textContent).toContain('up to 33 Gems a day');
    expect(SAVING_GOALS_HINT.length).toBeLessThanOrEqual(100);
    // Flat: no paragraphs inside the shelf
    expect(host.querySelectorAll('.sanctuary-shelf p')).toHaveLength(0);
  });

  it('disables buy buttons the player cannot afford yet', () => {
    const { host, calls } = shop({ ...createDefaultState(), gems: 40 });
    const btns = Array.from(host.querySelectorAll<HTMLButtonElement>('[data-buy-collectible]'));
    const disabled = btns.filter((b) => b.disabled).map((b) => b.dataset.buyCollectible);
    expect(disabled).toEqual(['frost_mage_hat', 'snowflake_windmill', 'mittens', 'aurora_wings', 'nova']);
    host.querySelector<HTMLButtonElement>('[data-buy-collectible="nova"]')!.click();
    expect(calls.buy).not.toHaveBeenCalled();
  });

  it('clicking a buy button calls onBuyCollectible with the id and re-renders as owned', () => {
    const { host, calls, getState } = shop({ ...createDefaultState(), gems: 200 });
    host.querySelector<HTMLButtonElement>('[data-buy-collectible="crystal_harp"]')!.click();
    expect(calls.buy).toHaveBeenCalledExactlyOnceWith('crystal_harp');
    expect(getState().gems).toBe(160);
    expect(host.querySelector('[data-buy-collectible="crystal_harp"]')).toBeNull();
    const harp = host.querySelector<HTMLElement>('[data-collectible-tile="crystal_harp"]')!;
    expect(harp.querySelector('.owned-badge')!.textContent).toContain('On the Plaza');
    expect(host.querySelector('[data-shop-tab="goals"] .shelf-tab-count')!.textContent).toBe('1/9');
    // Still on Saving Goals after the purchase
    expect(host.querySelector('[data-shop-tab="goals"]')!.getAttribute('aria-selected')).toBe('true');

    host.querySelector<HTMLButtonElement>('[data-buy-collectible="berry_bow"]')!.click();
    expect(calls.buy).toHaveBeenLastCalledWith('berry_bow');
    const sw = () => host.querySelector<HTMLButtonElement>('[data-shop-wear="berry_bow"]')!;
    expect(sw().getAttribute('role')).toBe('switch');
    expect(sw().getAttribute('aria-checked')).toBe('true'); // bought wearables go straight on
    expect(document.activeElement).toBe(sw());
    sw().click();
    expect(calls.wear).toHaveBeenCalledExactlyOnceWith('berry_bow');
    expect(sw().getAttribute('aria-checked')).toBe('false');
    expect(getState().shopWorn).toEqual([]);
  });
});

describe('Sanctuary Shop — storage integration (buyShopCollectible / toggleShopWearable)', () => {
  beforeEach(() => sfx.setMuted(true));
  afterEach(() => {
    sfx.setMuted(false);
    document.body.innerHTML = '';
  });

  it('deducts the cost exactly once, auto-equips wearables, toggles them, and survives sanitize', () => {
    let s: UniverseState = { ...createDefaultState(), gems: 300 };
    s = buyShopCollectible(s, 'snowflake_scarf');
    expect(s.gems).toBe(275);
    expect(s.shopOwned).toEqual(['snowflake_scarf']);
    expect(s.shopWorn).toEqual(['snowflake_scarf']);
    const again = buyShopCollectible(s, 'snowflake_scarf');
    expect(again).toBe(s); // never charged twice
    expect(again.gems).toBe(275);

    s = buyShopCollectible(s, 'glow_mushroom_ring');
    expect(s.gems).toBe(245);
    expect(s.shopWorn).toEqual(['snowflake_scarf']); // decor is not worn
    s = buyShopCollectible(s, 'aurora_wings');
    expect(s.gems).toBe(155);
    expect(s.shopWorn).toEqual(['snowflake_scarf', 'aurora_wings']);

    expect(toggleShopWearable(s, 'berry_bow')).toBe(s); // not owned: no change
    s = toggleShopWearable(s, 'snowflake_scarf');
    expect(s.shopWorn).toEqual(['aurora_wings']);
    s = toggleShopWearable(s, 'snowflake_scarf');
    expect(s.shopWorn).toEqual(['snowflake_scarf', 'aurora_wings']);

    const poor = { ...createDefaultState(), gems: 10 };
    expect(buyShopCollectible(poor, 'berry_bow')).toBe(poor);

    const round = sanitizeState(JSON.parse(JSON.stringify(s)));
    expect(round.shopOwned).toEqual(s.shopOwned);
    expect(round.shopWorn).toEqual(s.shopWorn);
    expect(round.gems).toBe(155);
  });

  it('an owned wearable renders a switch; owned decor + companion render badges', () => {
    let s: UniverseState = { ...createDefaultState(), gems: 500 };
    for (const id of ['frost_mage_hat', 'snowflake_windmill', 'mittens'] as const) s = buyShopCollectible(s, id);
    s = toggleShopWearable(s, 'frost_mage_hat'); // taken off again
    const { host } = shop(sanitizeState(JSON.parse(JSON.stringify(s))));
    const hat = host.querySelector<HTMLElement>('[data-collectible-tile="frost_mage_hat"]')!;
    const sw = hat.querySelector<HTMLButtonElement>('[data-shop-wear="frost_mage_hat"]')!;
    expect(sw.getAttribute('role')).toBe('switch');
    expect(sw.getAttribute('aria-checked')).toBe('false');
    expect(sw.getAttribute('aria-label')).toBe('Wear the Frost Mage Hat');
    expect(hat.querySelector('[data-buy-collectible]')).toBeNull();
    expect(host.querySelector('[data-collectible-tile="snowflake_windmill"] .owned-badge')!.textContent).toContain('On the Plaza');
    expect(host.querySelector('[data-collectible-tile="mittens"] .owned-badge')!.textContent).toContain('Companion');
    expect(host.querySelector('[data-collectible-tile="mittens"] [data-shop-wear]')).toBeNull();
    expect(host.querySelector('[data-shop-tab="goals"] .shelf-tab-count')!.textContent).toBe('3/9');
  });
});

describe('Voxel Violet — Sanctuary Shop wearables ride the existing character batches', () => {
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
  const instancedMeshes = (batch: CharacterBatch): THREE.InstancedMesh[] => {
    const found = new Set<THREE.InstancedMesh>();
    for (const v of Object.values(batch)) if (v instanceof THREE.InstancedMesh) found.add(v);
    batch.root.traverse((o) => { if (o instanceof THREE.InstancedMesh) found.add(o); });
    return [...found];
  };
  const visibleBatches = (batch: CharacterBatch): number => instancedMeshes(batch).filter((x) => x.visible && x.count > 0).length;
  const BOW: readonly number[] = [P.berryBow, P.berryBowDeep, P.berryBowHi];
  const SCARF: readonly number[] = [P.scarfIce, P.scarfDeep, P.scarfFlake];
  const MAGE: readonly number[] = [P.mageBlue, P.mageDeep, P.mageBand, P.mageCrystal, P.mageCrystalCore];
  const STAR_HAT: readonly number[] = [P.hatLavender, P.hatDeep, P.hatStar];

  it('the new parts are hidden boxes of the one shared mesh; legacy callers keep the old shape', () => {
    const batch = new CharacterBatch([]);
    const violet = boxesOf(batch).slice(0, batch.violetBoxCount);
    expect(violet.filter((b) => BOW.includes(b.color)).length).toBeGreaterThanOrEqual(5);
    expect(violet.filter((b) => SCARF.includes(b.color)).length).toBeGreaterThanOrEqual(5);
    expect(violet.filter((b) => MAGE.includes(b.color)).length).toBeGreaterThanOrEqual(8);
    expect(batch.mesh.count).toBe(boxesOf(batch).length);
    // New hexes never collide with her base outfit or the Sky-Crate wardrobe
    const base: number[] = [P.top, P.sparkle, P.bowPink, P.bowLavender, P.hair, P.capeGold, P.capeRoyal, P.hatLavender, P.hatDeep, P.hatStar, P.crownGem];
    for (const hex of [...BOW, ...SCARF, ...MAGE]) expect(base).not.toContain(hex);

    batch.setWardrobe({ cape: true, hat: false, wings: false }); // existing main.ts call shape
    expect(batch.wardrobe).toEqual({ cape: true, hat: false, wings: false, bow: false, scarf: false, mageHat: false, auroraWings: false });
    batch.update(walker(), 0, false, false, false, false);
    expect(batch.wardrobeShown).toEqual({ crown: false, cape: true, hat: false, wings: false });
    expect(shownCount(batch, [...BOW, ...SCARF, ...MAGE])).toBe(0);
  });

  it('bow, scarf, mage hat + aurora wings show in wardrobeShown with zero new meshes or batches', () => {
    const classic = new CharacterBatch([]);
    classic.setWardrobe({ wings: true });
    classic.update(walker(), 0.5, false, false, false, false);

    const batch = new CharacterBatch([]);
    batch.update(walker(), 0, false, false, false, false);
    const meshesBefore = instancedMeshes(batch);
    const capacityBefore = meshesBefore.map((x) => x.instanceMatrix.count);
    const countBefore = batch.mesh.count;
    expect(meshesBefore).toHaveLength(3); // avatar + 1st-person body + wings

    batch.setWardrobe({ bow: true, scarf: true, mageHat: true, auroraWings: true });
    batch.update(walker(), 0.5, false, false, false, false);
    expect(batch.wardrobeShown).toMatchObject({ bow: true, scarf: true, mageHat: true, auroraWings: true, wings: true });
    expect(shownCount(batch, BOW)).toBeGreaterThanOrEqual(5);
    expect(shownCount(batch, SCARF)).toBeGreaterThanOrEqual(5);
    expect(shownCount(batch, MAGE)).toBeGreaterThanOrEqual(8);

    const meshesAfter = instancedMeshes(batch);
    expect(meshesAfter).toEqual(meshesBefore); // the very same mesh objects
    expect(meshesAfter.map((x) => x.instanceMatrix.count)).toEqual(capacityBefore);
    expect(batch.mesh.count).toBe(countBefore);
    // Aurora Wings reuse the Crystal Wings batch: same visible draw batches as the Sky-Crate wings
    expect(visibleBatches(batch)).toBe(visibleBatches(classic));
    expect(batch.wingsMesh.count).toBe(22);
  });

  it('the Frost Mage Hat replaces the Star-Wizard Hat while both are on', () => {
    const batch = new CharacterBatch([]);
    batch.setWardrobe({ hat: true, mageHat: true });
    batch.update(walker(), 0, false, true, false, false);
    expect(shownCount(batch, STAR_HAT)).toBe(0);
    expect(shownCount(batch, MAGE)).toBeGreaterThan(0);
    expect(batch.wardrobeShown).toMatchObject({ hat: false, mageHat: true, crown: true });
    batch.setWardrobe({ mageHat: false });
    batch.update(walker(), 0.1, false, true, false, false);
    expect(shownCount(batch, STAR_HAT)).toBe(9);
    expect(shownCount(batch, MAGE)).toBe(0);
    expect(batch.wardrobeShown.hat).toBe(true);
    expect('mageHat' in batch.wardrobeShown).toBe(false);
  });

  it('Aurora Wings cycle a teal/green/violet/pink gradient and hand the plain colours back', () => {
    const c = new THREE.Color();
    expect(auroraWingColor(0, c).getHex()).toBe(P.auroraTeal);
    expect(auroraWingColor(0.25, c).getHex()).toBe(P.auroraGreen);
    expect(auroraWingColor(0.5, c).getHex()).toBe(P.auroraViolet);
    expect(auroraWingColor(0.75, c).getHex()).toBe(P.auroraPink);
    expect(auroraWingColor(1, c).getHex()).toBe(P.auroraTeal);

    const batch = new CharacterBatch([]);
    batch.setWardrobe({ auroraWings: true });
    batch.update(walker(), 0, false, false, false, false);
    expect(batch.wingsMesh.visible).toBe(true); // forced on like the Sky-Crate wings
    const c0 = new THREE.Color();
    const c1 = new THREE.Color();
    batch.wingsMesh.getColorAt(3, c0);
    batch.update(walker(), 3, false, false, false, false);
    batch.wingsMesh.getColorAt(3, c1);
    expect(c0.equals(c1)).toBe(false); // drifting with t
    // An aurora tint is cool/green-ish, never the plain wing tip hex
    expect(c1.getHex()).not.toBe((batch as unknown as { wingBoxes: { color: number }[] }).wingBoxes[3].color);

    // First person: none of the body wearables on her own body
    batch.setWardrobe({ bow: true, scarf: true, mageHat: true });
    batch.update(walker(), 4, true, false, false, false);
    expect(shownCount(batch, [...BOW, ...SCARF, ...MAGE])).toBe(0);
    expect(batch.wardrobeShown).toMatchObject({ cape: false, hat: false });
    expect(batch.wardrobeShown.bow).toBeUndefined();

    batch.setWardrobe({ auroraWings: false, bow: false, scarf: false, mageHat: false });
    batch.update(walker(), 5, false, false, false, false);
    expect(batch.wingsMesh.visible).toBe(false);
    expect(batch.wardrobeShown).toEqual({ crown: false, cape: false, hat: false, wings: false });
    const wingBoxes = (batch as unknown as { wingBoxes: { color: number }[] }).wingBoxes;
    batch.wingsMesh.getColorAt(3, c0);
    expect(c0.getHex()).toBe(wingBoxes[3].color); // plain sculpted colours restored for glides
  });
});
