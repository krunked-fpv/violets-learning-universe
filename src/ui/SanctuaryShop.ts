import { sfx } from '../audio/sfx';
import {
  MAX_DAILY_RING_GEMS, PET_BRIDGE, PRISM_VAULT, SANCTUARY_PETS, SANCTUARY_WONDERS, SHOP_COLLECTIBLES,
  WARDROBE_LABELS, WARDROBE_ORDER, isShopCollectibleId, isShopWearableId, meetsSanctuaryMilestone,
  nextWardrobeUnlock, type ShopCollectibleId, type ShopCollectibleKind, type ShopWearableId,
  type UniverseState, type WardrobeId, type WonderId,
} from '../state/storage';
import { CHAPTER_REGISTRY } from '../weeks/registry';
import type { WeeklyCartridge } from '../weeks/types';
import { icon, petPortrait, type IconName } from './icons';

export const BLOCK_PACK_COST = 25;
export const BLOCK_PACK_AMOUNT = 20;

/** v2.5 Wave B: the Sanctuary is a flat horizontal-tab glass shelf. */
export type ShopTab = 'pets' | 'blocks' | 'crown' | 'goals';
export const SHOP_TABS: readonly { id: ShopTab; label: string; iconName: IconName }[] = [
  { id: 'pets', label: 'Pets', iconName: 'paw' },
  { id: 'blocks', label: 'Blocks', iconName: 'cube' },
  { id: 'crown', label: 'Crown & Decor', iconName: 'crown' },
  // Expanded shop: real Mon–Thu saving goals (shown when the host wires onBuyCollectible)
  { id: 'goals', label: 'Saving Goals', iconName: 'sparkle' },
];

/** Saving Goals sorted cheapest first (15 → 110 Gems). */
export const SAVING_GOALS = [...SHOP_COLLECTIBLES].sort((a, b) => a.cost - b.cost);

/** The one-line savings hint at the top of the Saving Goals panel. */
export const SAVING_GOALS_HINT =
  `Save up Mon–Thu: up to ${MAX_DAILY_RING_GEMS} Gems a day from stations, treasures & the Crown Chest`;

const COLLECTIBLE_ICON: Record<ShopCollectibleId, IconName> = {
  berry_bow: 'heart',
  snowflake_scarf: 'snowflake',
  glow_mushroom_ring: 'sparkle',
  crystal_harp: 'gem',
  frost_mage_hat: 'wizardHat',
  snowflake_windmill: 'snowflake',
  mittens: 'paw',
  aurora_wings: 'wings',
  nova: 'feather',
};

const KIND_LABEL: Record<ShopCollectibleKind, string> = {
  wearable: 'Wearable',
  decor: 'Plaza Decor',
  companion: 'Companion',
};

export interface SanctuaryShopCallbacks {
  cartridge: WeeklyCartridge;
  getState: () => UniverseState;
  onBuyBlockPack: (cost: number, amount: number) => void;
  onUnlockPet: (petId: string, cost: number) => void;
  onSelectActivePet: (petId: string) => void;
  onUnlockDecor: (decorId: string, cost: number) => void;
  onBuyWonder?: (id: WonderId) => void;
  onBuyPrismVault?: () => void;
  /** v2.5 Wave B: wear / take off the claimed Frostcrystal Crown (only offered once the Vault is claimed). */
  onToggleCrown?: () => void;
  /** v3.0 Pillar 3: put on / take off a Wardrobe cosmetic won from a Sky-Crate. */
  onToggleWardrobe?: (id: WardrobeId) => void;
  /**
   * Expanded shop: buy a Saving Goal collectible (host applies `buyShopCollectible`). Providing it
   * also turns on the Saving Goals tab.
   */
  onBuyCollectible?: (id: ShopCollectibleId) => void;
  /** Expanded shop: put on / take off an owned shop wearable (host applies `toggleShopWearable`). */
  onToggleShopWearable?: (id: ShopWearableId) => void;
  /** Which shelf tab opens first (defaults to Pets). */
  initialTab?: ShopTab;
  onClose: () => void;
}

const WARDROBE_ICON: Record<WardrobeId, IconName> = { cape: 'cape', hat: 'wizardHat', wings: 'wings' };
const WARDROBE_TINT: Record<WardrobeId, string> = { cape: '#a78bfa', hat: '#c4b5fd', wings: '#f472b6' };

const DECOR_ICON_MAP: Record<string, IconName> = {
  lanterns: 'sparkle',
  aurora_arch: 'layers',
  wishing_fountain: 'gem',
  snowman_trio: 'snowflake',
};

function escapeAttr(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function priceLabel(cost: number, bridge: number, citadel: boolean, eligible: boolean): string {
  if (eligible) return `${cost.toLocaleString('en-US')} Gems`;
  const milestone = citadel ? 'Unlock North Crown Citadel (5/5)' : `Unlock Bridge #${bridge}`;
  return `${milestone} + ${cost.toLocaleString('en-US')} Gems`;
}

/**
 * Sanctuary Shelf — Pets | Blocks | Crown & Decor.
 * Compact icon tiles (no description paragraphs: each bio rides along as a tooltip + screen-reader
 * text), every original action kept (data-buy-pet / data-buddy / data-buy-decor / buy-block-pack),
 * the chosen tab survives every re-render, and Left/Right arrows move between tabs.
 */
export function mountSanctuaryShop(
  container: HTMLElement,
  cb: SanctuaryShopCallbacks,
): void {
  // Saving Goals only appears once the host wires the purchase callback (older hosts keep 3 tabs)
  const tabs = SHOP_TABS.filter((t) => t.id !== 'goals' || Boolean(cb.onBuyCollectible));
  let activeTab: ShopTab = tabs.some((t) => t.id === cb.initialTab) ? (cb.initialTab as ShopTab) : 'pets';
  let showingWonders = false;

  const renderPets = (state: UniverseState): string => `
    <div class="shelf-grid pet-shelf">
      ${SANCTUARY_PETS
        .map((pet) => {
          const owned = state.unlockedPets.includes(pet.id);
          const isBuddy = state.activePetId === pet.id;
          const bridge = PET_BRIDGE[pet.id];
          const citadel = pet.id === 'sparkle';
          const eligible = meetsSanctuaryMilestone(state, bridge, citadel);
          const canBuy = eligible && state.gems >= pet.cost;
          return `
          <div class="shelf-tile shop-item-card ${owned ? 'owned' : ''} ${isBuddy ? 'is-buddy' : ''}" title="${escapeAttr(pet.bio)}">
            <span class="shop-emblem pet-emblem" style="--emblem-color:${pet.accentColor};">
              ${petPortrait(pet.id, 40)}
            </span>
            <span class="shelf-tile-text">
              <strong>${pet.name}</strong>
              <small class="shop-sub">${pet.species}</small>
            </span>
            <span class="sr-only">${pet.bio}</span>
            ${
              owned
                ? `<button type="button" class="pill-btn shelf-tile-btn ${isBuddy ? 'gold' : 'secondary'}" data-buddy="${pet.id}" aria-pressed="${isBuddy}">
                    ${isBuddy ? `${icon('starFilled', 14)} Buddy` : 'Set as Buddy'}
                  </button>`
                : `<button type="button" class="pill-btn shelf-tile-btn milestone-price ${canBuy ? 'primary' : 'disabled-btn'}" data-buy-pet="${pet.id}" data-cost="${pet.cost}" ${canBuy ? '' : 'disabled'}>
                    ${icon(eligible ? 'gem' : 'lock', 14)} <span>${priceLabel(pet.cost, bridge, citadel, eligible)}</span>
                  </button>`
            }
          </div>
        `;
        })
        .join('')}
    </div>
  `;

  const renderBlocks = (state: UniverseState): string => {
    const canAffordPack = state.gems >= BLOCK_PACK_COST;
    return `
      <div class="shelf-grid blocks-shelf">
        <div class="shelf-tile shelf-stat-tile">
          <span class="shop-emblem" style="--emblem-color:#fbbf24;">${icon('cube', 22)}</span>
          <span class="shelf-tile-text">
            <strong class="tabular-num">${state.blockInventory}</strong>
            <small class="shop-sub">In your pouch</small>
          </span>
        </div>
        <div class="shelf-tile shelf-stat-tile">
          <span class="shop-emblem" style="--emblem-color:#c084fc;">${icon('layers', 22)}</span>
          <span class="shelf-tile-text">
            <strong class="tabular-num">${state.placedBlocks.length}</strong>
            <small class="shop-sub">Placed on the Terrace</small>
          </span>
        </div>
        <div class="shelf-tile block-pack-tile ${canAffordPack ? '' : 'is-locked'}">
          <span class="shop-emblem pack-icon-ring" style="--emblem-color:#f472b6;">${icon('cube', 22)}</span>
          <span class="shelf-tile-text">
            <strong>+${BLOCK_PACK_AMOUNT} Builder Pack</strong>
            <small class="shop-sub">Luminous crystal blocks</small>
          </span>
          <button type="button" class="pill-btn shelf-tile-btn ${canAffordPack ? 'primary' : 'disabled-btn'}" data-action="buy-block-pack" ${canAffordPack ? '' : 'disabled'}>
            ${icon('gem', 14)} <span>${BLOCK_PACK_COST}</span>
          </button>
        </div>
        ${cb.onBuyPrismVault ? `
        <div class="shelf-tile block-pack-tile">
          <span class="shop-emblem" style="--emblem-color:#82ffef;">${icon('gem', 22)}</span>
          <span class="shelf-tile-text">
            <strong>${PRISM_VAULT.name}</strong>
            <small class="shop-sub">+${PRISM_VAULT.blocks} Rare Blocks · Repeatable</small>
            <small class="shop-sub">${state.prismBlocks} in pouch · Gold or Glass</small>
          </span>
          <button type="button" class="pill-btn shelf-tile-btn ${state.gems >= PRISM_VAULT.cost ? 'primary' : 'disabled-btn'}" data-action="buy-prism-vault" ${state.gems >= PRISM_VAULT.cost ? '' : 'disabled'}>
            ${icon('gem', 14)} ${PRISM_VAULT.cost} Gems
          </button>
        </div>` : ''}
      </div>
    `;
  };

  const renderCrownAndDecor = (state: UniverseState): string => {
    const switcher = cb.onBuyWonder ? `
      <div class="crown-shelf-switch" role="group" aria-label="Crown and Decor shelves">
        <button type="button" class="pill-btn secondary" data-shelf="collection" aria-pressed="${!showingWonders}">Collection</button>
        <button type="button" class="pill-btn secondary" data-shelf="wonders" aria-pressed="${showingWonders}">Sanctuary Wonders</button>
      </div>` : '';
    if (showingWonders) return `
      ${switcher}
      <div class="shelf-grid wonder-shelf">
        ${SANCTUARY_WONDERS.map(wonder => {
          const owned = state.unlockedWonders.includes(wonder.id);
          const eligible = meetsSanctuaryMilestone(state, wonder.bridge, wonder.citadel);
          const canBuy = eligible && state.gems >= wonder.cost;
          return `<div class="shelf-tile">
            <span class="shop-emblem" style="--emblem-color:#fde68a;">${icon('sparkle', 20)}</span>
            <span class="shelf-tile-text"><strong>${wonder.name}</strong></span>
            ${owned ? `<span class="owned-badge">${icon('check', 14)} Active</span>` :
              `<button type="button" class="pill-btn shelf-tile-btn milestone-price ${canBuy ? 'primary' : 'disabled-btn'}" data-buy-wonder="${wonder.id}" ${canBuy ? '' : 'disabled'}>
                ${icon(eligible ? 'gem' : 'lock', 14)} <span>${priceLabel(wonder.cost, wonder.bridge, wonder.citadel, eligible)}</span>
              </button>`}
          </div>`;
        }).join('')}
      </div>`;
    const claimed = Boolean(state.vaultClaimed);
    const wearing = claimed && Boolean(state.crownEquipped);
    const crownTile = claimed
      ? `
        <div class="shelf-tile crown-badge-tile ${wearing ? 'is-worn' : ''}">
          <span class="shop-emblem crown-emblem" style="--emblem-color:#fde68a;">${icon('crown', 24, 'icon-gold')}</span>
          <span class="shelf-tile-text">
            <strong>Frostcrystal Crown</strong>
            <small class="shop-sub">${wearing ? 'Violet is wearing it' : 'Resting in the Vault'}</small>
          </span>
          <button type="button" class="crown-toggle" role="switch" aria-checked="${wearing}" aria-label="Wear the Frostcrystal Crown" data-action="toggle-crown">
            <span class="toggle-switch ${wearing ? 'is-on' : ''}" aria-hidden="true"><span class="toggle-knob"></span></span>
            <span>${wearing ? 'Wearing' : 'Wear it'}</span>
          </button>
        </div>
      `
      : `
        <div class="shelf-tile crown-badge-tile is-locked" data-role="crown-locked">
          <span class="shop-emblem crown-emblem" style="--emblem-color:#94a3b8;">${icon('lock', 20)}</span>
          <span class="shelf-tile-text">
            <strong>Frostcrystal Crown</strong>
            <small class="shop-sub">Light all 5 Stations &amp; open the Mystery Vault</small>
          </span>
        </div>
      `;

    // v3.0 Pillar 3 Wearable Wardrobe: one compact switch tile per Sky-Crate cosmetic. Locked ones
    // tease how to earn them; the very next prize is called out so the order is never a surprise.
    const nextPrize = nextWardrobeUnlock(state);
    const wardrobeTiles = WARDROBE_ORDER.map((id) => {
      const label = WARDROBE_LABELS[id];
      if (!state.wardrobeUnlocked.includes(id)) {
        return `
        <div class="shelf-tile wardrobe-tile is-locked" data-role="wardrobe-locked" data-wardrobe-tile="${id}">
          <span class="shop-emblem" style="--emblem-color:#94a3b8;">${icon('lock', 17)}</span>
          <span class="shelf-tile-text">
            <strong>${label}</strong>
            <small class="shop-sub">${id === nextPrize ? 'Next Sky-Crate prize' : 'Sky-Crate prize'}</small>
          </span>
        </div>`;
      }
      const worn = state.wardrobeEquipped.includes(id);
      return `
        <div class="shelf-tile wardrobe-tile ${worn ? 'is-worn' : ''}" data-wardrobe-tile="${id}">
          <span class="shop-emblem" style="--emblem-color:${WARDROBE_TINT[id]};">${icon(WARDROBE_ICON[id], 19)}</span>
          <span class="shelf-tile-text">
            <strong>${label}</strong>
            <small class="shop-sub">${worn ? 'Wearing' : 'In the wardrobe'}</small>
          </span>
          <button type="button" class="wardrobe-toggle" role="switch" aria-checked="${worn}" aria-label="Wear the ${label}" data-wardrobe="${id}">
            <span class="toggle-switch ${worn ? 'is-on' : ''}" aria-hidden="true"><span class="toggle-knob"></span></span>
          </button>
        </div>`;
    }).join('');

    const decorTiles = cb.cartridge.decor
      .map((dec) => {
        const owned = state.unlockedDecor.includes(dec.id);
        const canAfford = state.gems >= dec.cost;
        return `
        <div class="shelf-tile shop-item-card decor-tile ${owned ? 'owned' : ''}" title="${escapeAttr(dec.bio)}">
          <span class="shop-emblem" style="--emblem-color:#c084fc;">
            ${icon(DECOR_ICON_MAP[dec.id] ?? 'sparkle', 19)}
          </span>
          <span class="shelf-tile-text">
            <strong>${dec.name}</strong>
          </span>
          <span class="sr-only">${dec.bio}</span>
          ${
            owned
              ? `<span class="owned-badge">${icon('check', 14)} Placed</span>`
              : `<button type="button" class="pill-btn shelf-tile-btn ${canAfford ? 'primary' : 'disabled-btn'}" data-buy-decor="${dec.id}" data-cost="${dec.cost}" ${canAfford ? '' : 'disabled'}>
                  ${icon('gem', 14)} ${dec.cost}
                </button>`
          }
        </div>
      `;
      })
      .join('');

    const trophies = CHAPTER_REGISTRY.map((ch) => {
      const earned = state.chapterTrophies.includes(ch.rewardTrophyName);
      return `
        <span class="trophy-chip ${earned ? 'earned' : 'locked'}" title="Ch. ${ch.chapterNumber} &middot; ${escapeAttr(ch.chapterTitle)}">
          ${icon(earned ? 'crown' : 'trophy', 15, earned ? 'icon-gold' : 'icon-dim')}
          <span>${ch.rewardTrophyName}</span>
          <small>${earned ? 'Earned' : '5 Stars'}</small>
        </span>
      `;
    }).join('');

    return `
      ${switcher}
      ${crownTile}
      <div class="shelf-grid wardrobe-shelf" role="group" aria-label="Violet's wardrobe">${wardrobeTiles}</div>
      <div class="shelf-subhead">
        <span>${icon('sparkle', 14, 'icon-gold')} Island Decor</span>
        <span class="tabular-num">${state.unlockedDecor.length} / ${cb.cartridge.decor.length}</span>
      </div>
      <div class="shelf-grid decor-shelf">${decorTiles}</div>
      <div class="shelf-subhead">
        <span>${icon('trophy', 14, 'icon-gold')} Chapter Trophies</span>
        <span class="tabular-num">${state.chapterTrophies.length} Earned</span>
      </div>
      <div class="trophy-chip-row">${trophies}</div>
    `;
  };

  // Expanded shop: a flat 3×3 grid of every Saving Goal, cheapest first (zero-scroll at 1280×720)
  const renderGoals = (state: UniverseState): string => {
    const owned = state.shopOwned ?? [];
    const worn = state.shopWorn ?? [];
    const tiles = SAVING_GOALS.map((item) => {
      const has = owned.includes(item.id);
      const sub = item.kind === 'companion' && 'species' in item ? item.species : KIND_LABEL[item.kind];
      let action: string;
      if (!has) {
        const canBuy = state.gems >= item.cost;
        action = `<button type="button" class="pill-btn goals-buy-btn ${canBuy ? 'primary' : 'disabled-btn'}" data-buy-collectible="${item.id}" data-cost="${item.cost}" aria-label="Buy ${escapeAttr(item.name)} for ${item.cost} Gems" ${canBuy ? '' : 'disabled'}>
            ${icon('gem', 14)} <span class="tabular-num">${item.cost}</span>
          </button>`;
      } else if (isShopWearableId(item.id)) {
        const on = worn.includes(item.id);
        action = `<button type="button" class="wardrobe-toggle" role="switch" aria-checked="${on}" aria-label="Wear the ${escapeAttr(item.name)}" data-shop-wear="${item.id}">
            <span class="toggle-switch ${on ? 'is-on' : ''}" aria-hidden="true"><span class="toggle-knob"></span></span>
          </button>`;
      } else {
        action = `<span class="owned-badge">${icon('check', 14)} ${item.kind === 'decor' ? 'On the Plaza' : 'Companion'}</span>`;
      }
      const isWorn = has && isShopWearableId(item.id) && worn.includes(item.id);
      return `
        <div class="shelf-tile goals-tile ${has ? 'owned' : ''} ${isWorn ? 'is-worn' : ''}" data-collectible-tile="${item.id}" data-kind="${item.kind}" title="${escapeAttr(item.bio)}">
          <span class="shop-emblem" style="--emblem-color:${item.tint};">${icon(COLLECTIBLE_ICON[item.id], 18)}</span>
          <span class="shelf-tile-text">
            <strong>${item.name}</strong>
            <small class="shop-sub">${sub}</small>
          </span>
          <span class="sr-only">${item.bio}</span>
          ${action}
        </div>`;
    }).join('');
    return `
      <div class="goals-hint">${icon('calendar', 14, 'icon-gold')} <span>${SAVING_GOALS_HINT.replace(/&/g, '&amp;')}</span></div>
      <div class="shelf-grid goals-shelf" role="group" aria-label="Saving goals">${tiles}</div>
    `;
  };

  const tabCount = (tab: ShopTab, state: UniverseState): string => {
    if (tab === 'pets') return `${state.unlockedPets.length}/${SANCTUARY_PETS.length}`;
    if (tab === 'blocks') return `${state.blockInventory}`;
    if (tab === 'goals') return `${(state.shopOwned ?? []).length}/${SHOP_COLLECTIBLES.length}`;
    return `${state.unlockedDecor.length}/${cb.cartridge.decor.length}`;
  };

  const renderPanel = (state: UniverseState): string => {
    if (activeTab === 'pets') return renderPets(state);
    if (activeTab === 'blocks') return renderBlocks(state);
    if (activeTab === 'goals') return renderGoals(state);
    return renderCrownAndDecor(state);
  };

  const render = (focusTab = false) => {
    const state = cb.getState();

    container.innerHTML = `
      <div class="glass-modal shop-modal sanctuary-shelf" data-shop-active="${activeTab}">
        <div class="modal-header">
          <div>
            <div class="modal-kicker">PERMANENT SANCTUARY</div>
            <h2>Sanctuary Shelf</h2>
          </div>
          <div class="modal-header-right">
            <span class="glass-stat-pill">
              ${icon('gem', 15, 'icon-amethyst')}
              <span class="tabular-num num-mono">${state.gems}</span>
            </span>
            <span class="glass-stat-pill">
              ${icon('cube', 15, 'icon-gold')}
              <span class="tabular-num"><strong>${state.blockInventory}</strong> Blocks</span>
            </span>
            <button type="button" class="glass-icon-close" data-action="close" aria-label="Close">
              ${icon('close', 18)}
            </button>
          </div>
        </div>

        <div class="shelf-tabs ${tabs.length > 3 ? 'has-goals' : ''}" role="tablist" aria-label="Sanctuary shelf">
          ${tabs.map((t) => {
            const on = t.id === activeTab;
            return `
            <button type="button" class="seg-tab shelf-tab ${on ? 'active' : ''}" role="tab" id="shop-tab-${t.id}" data-shop-tab="${t.id}" aria-selected="${on}" aria-controls="shop-panel-${t.id}" tabindex="${on ? '0' : '-1'}">
              ${icon(t.iconName, 16)}
              <span>${t.label.replace('&', '&amp;')}</span>
              <span class="shelf-tab-count tabular-num">${tabCount(t.id, state)}</span>
            </button>
          `;
          }).join('')}
        </div>

        <section class="shelf-panel" role="tabpanel" id="shop-panel-${activeTab}" aria-labelledby="shop-tab-${activeTab}" data-shop-panel="${activeTab}">
          ${renderPanel(state)}
        </section>
      </div>
    `;

    container.querySelector('[data-action="close"]')?.addEventListener('click', () => {
      sfx.playTap();
      cb.onClose();
    });

    const selectTab = (next: ShopTab) => {
      if (next === activeTab) return;
      activeTab = next;
      sfx.playTap();
      render(true);
    };

    container.querySelectorAll<HTMLButtonElement>('[data-shop-tab]').forEach((btn) => {
      btn.addEventListener('click', () => selectTab(btn.dataset.shopTab as ShopTab));
      btn.addEventListener('keydown', (e: KeyboardEvent) => {
        if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft' && e.key !== 'Home' && e.key !== 'End') return;
        e.preventDefault();
        const idx = tabs.findIndex((t) => t.id === activeTab);
        const n = tabs.length;
        const nextIdx =
          e.key === 'Home' ? 0 : e.key === 'End' ? n - 1 : (idx + (e.key === 'ArrowRight' ? 1 : -1) + n) % n;
        selectTab(tabs[nextIdx].id);
      });
    });

    container.querySelector('[data-action="buy-block-pack"]')?.addEventListener('click', () => {
      sfx.playGoldenCrit();
      cb.onBuyBlockPack(BLOCK_PACK_COST, BLOCK_PACK_AMOUNT);
      render();
    });

    container.querySelector('[data-action="buy-prism-vault"]')?.addEventListener('click', () => {
      sfx.playGoldenCrit();
      cb.onBuyPrismVault?.();
      render();
    });

    container.querySelectorAll<HTMLButtonElement>('[data-shelf]').forEach(btn => {
      btn.addEventListener('click', () => {
        showingWonders = btn.dataset.shelf === 'wonders';
        sfx.playTap();
        render();
        container.querySelector<HTMLButtonElement>(`[data-shelf="${btn.dataset.shelf}"]`)?.focus();
      });
    });

    container.querySelectorAll<HTMLButtonElement>('[data-buy-wonder]').forEach(btn => {
      btn.addEventListener('click', () => {
        cb.onBuyWonder?.(btn.dataset.buyWonder as WonderId);
        sfx.playStarFanfare();
        render();
      });
    });

    container.querySelectorAll<HTMLButtonElement>('[data-buy-pet]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const petId = btn.dataset.buyPet!;
        const cost = Number(btn.dataset.cost);
        sfx.playStarFanfare();
        cb.onUnlockPet(petId, cost);
        render();
      });
    });

    container.querySelectorAll<HTMLButtonElement>('[data-buddy]').forEach((btn) => {
      btn.addEventListener('click', () => {
        sfx.playPetChirp(btn.dataset.buddy);
        cb.onSelectActivePet(btn.dataset.buddy!);
        render();
      });
    });

    container.querySelectorAll<HTMLButtonElement>('[data-buy-decor]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const decorId = btn.dataset.buyDecor!;
        const cost = Number(btn.dataset.cost);
        sfx.playStarFanfare();
        cb.onUnlockDecor(decorId, cost);
        render();
      });
    });

    container.querySelector('[data-action="toggle-crown"]')?.addEventListener('click', () => {
      if (!cb.getState().vaultClaimed) return;
      sfx.playSparkle();
      cb.onToggleCrown?.();
      render();
    });

    container.querySelectorAll<HTMLButtonElement>('[data-wardrobe]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.wardrobe as WardrobeId;
        if (!cb.getState().wardrobeUnlocked.includes(id)) return;
        sfx.playSparkle();
        cb.onToggleWardrobe?.(id);
        render();
        container.querySelector<HTMLButtonElement>(`[data-wardrobe="${id}"]`)?.focus();
      });
    });

    container.querySelectorAll<HTMLButtonElement>('[data-buy-collectible]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.buyCollectible;
        if (!isShopCollectibleId(id)) return;
        const item = SHOP_COLLECTIBLES.find((i) => i.id === id)!;
        const now = cb.getState();
        if ((now.shopOwned ?? []).includes(id) || now.gems < item.cost) return;
        sfx.playStarFanfare();
        cb.onBuyCollectible?.(id);
        render();
        container.querySelector<HTMLButtonElement>(`[data-shop-wear="${id}"]`)?.focus();
      });
    });

    container.querySelectorAll<HTMLButtonElement>('[data-shop-wear]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.shopWear;
        if (!isShopWearableId(id) || !(cb.getState().shopOwned ?? []).includes(id)) return;
        sfx.playSparkle();
        cb.onToggleShopWearable?.(id);
        render();
        container.querySelector<HTMLButtonElement>(`[data-shop-wear="${id}"]`)?.focus();
      });
    });

    if (focusTab) container.querySelector<HTMLButtonElement>(`[data-shop-tab="${activeTab}"]`)?.focus();
  };

  render();
}
