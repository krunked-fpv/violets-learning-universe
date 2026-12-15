import { sfx } from '../audio/sfx';
import type { UniverseState } from '../state/storage';
import { CHAPTER_REGISTRY } from '../weeks/registry';
import type { WeeklyCartridge } from '../weeks/types';
import { icon, petPortrait, type IconName } from './icons';

export const BLOCK_PACK_COST = 25;
export const BLOCK_PACK_AMOUNT = 20;

export interface SanctuaryShopCallbacks {
  cartridge: WeeklyCartridge;
  getState: () => UniverseState;
  onBuyBlockPack: (cost: number, amount: number) => void;
  onUnlockPet: (petId: string, cost: number) => void;
  onSelectActivePet: (petId: string) => void;
  onUnlockDecor: (decorId: string, cost: number) => void;
  /** v2.5 Wave B: wear / take off the claimed Frostcrystal Crown (only offered once the Vault is claimed). */
  onToggleCrown?: () => void;
  onClose: () => void;
}

const DECOR_ICON_MAP: Record<string, IconName> = {
  lanterns: 'sparkle',
  aurora_arch: 'layers',
  wishing_fountain: 'gem',
  snowman_trio: 'snowflake',
};

export function mountSanctuaryShop(
  container: HTMLElement,
  cb: SanctuaryShopCallbacks,
): void {
  const render = () => {
    const state = cb.getState();
    const canAffordPack = state.gems >= BLOCK_PACK_COST;

    container.innerHTML = `
      <div class="glass-modal shop-modal">
        <div class="modal-header">
          <div>
            <div class="modal-kicker">PERMANENT SANCTUARY</div>
            <h2>Pets, Blocks &amp; Trophies</h2>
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

        <section class="shop-section">
          <div class="section-head">
            <h3>${icon('cube', 17, 'icon-amethyst')} 3D Build Blocks</h3>
            <span class="section-meta tabular-num"><strong>${state.placedBlocks.length}</strong> placed &middot; <strong>${state.blockInventory}</strong> in pouch</span>
          </div>
          <div class="block-pack-banner">
            <div class="block-pack-info">
              <div class="pack-icon-ring">${icon('cube', 24)}</div>
              <div>
                <strong>20-Block Builder Pack</strong>
                <p class="muted-note">Add +${BLOCK_PACK_AMOUNT} luminous crystal blocks to build towers, arches, and gardens on your 3D Terrace.</p>
              </div>
            </div>
            <button
              type="button"
              class="pill-btn ${canAffordPack ? 'primary' : 'disabled-btn'}"
              data-action="buy-block-pack"
              ${canAffordPack ? '' : 'disabled'}
            >
              ${icon('gem', 14)}
              <span>Get +${BLOCK_PACK_AMOUNT} Blocks (${BLOCK_PACK_COST})</span>
            </button>
          </div>
        </section>

        <section class="shop-section">
          <div class="section-head">
            <h3>${icon('paw', 17, 'icon-rose')} Companion Pets</h3>
            <span class="section-meta tabular-num num-mono">${state.unlockedPets.length} / ${cb.cartridge.pets.length}</span>
          </div>
          <div class="shop-grid">
            ${cb.cartridge.pets
              .map((pet) => {
                const owned = state.unlockedPets.includes(pet.id);
                const isBuddy = state.activePetId === pet.id;
                const canAfford = state.gems >= pet.cost;
                return `
                <div class="shop-item-card ${owned ? 'owned' : ''}">
                  <div class="shop-item-top">
                    <span class="shop-emblem pet-emblem" style="--emblem-color:${pet.accentColor};">
                      ${petPortrait(pet.id, 40)}
                    </span>
                    <div>
                      <strong>${pet.name}</strong>
                      <div class="shop-sub">${pet.species}</div>
                    </div>
                  </div>
                  <p class="shop-bio">${pet.bio}</p>
                  <div class="shop-item-foot">
                    ${
                      owned
                        ? `<button type="button" class="pill-btn ${isBuddy ? 'gold' : 'secondary'}" data-buddy="${pet.id}">
                            ${isBuddy ? `${icon('starFilled', 14)} Active Buddy` : 'Set as Buddy'}
                          </button>`
                        : `<button type="button" class="pill-btn ${canAfford ? 'primary' : 'disabled-btn'}" data-buy-pet="${pet.id}" data-cost="${pet.cost}" ${canAfford ? '' : 'disabled'}>
                            ${icon('gem', 14)} Unlock (${pet.cost})
                          </button>`
                    }
                  </div>
                </div>
              `;
              })
              .join('')}
          </div>
        </section>

        <section class="shop-section">
          <div class="section-head">
            <h3>${icon('sparkle', 17, 'icon-gold')} Island Decor</h3>
            <span class="section-meta tabular-num num-mono">${state.unlockedDecor.length} / ${cb.cartridge.decor.length}</span>
          </div>
          <div class="shop-grid">
            ${cb.cartridge.decor
              .map((dec) => {
                const owned = state.unlockedDecor.includes(dec.id);
                const canAfford = state.gems >= dec.cost;
                return `
                <div class="shop-item-card ${owned ? 'owned' : ''}">
                  <div class="shop-item-top">
                    <span class="shop-emblem" style="--emblem-color:#c084fc;">
                      ${icon(DECOR_ICON_MAP[dec.id] ?? 'sparkle', 19)}
                    </span>
                    <div>
                      <strong>${dec.name}</strong>
                      <div class="shop-sub">3D Island Decor</div>
                    </div>
                  </div>
                  <p class="shop-bio">${dec.bio}</p>
                  <div class="shop-item-foot">
                    ${
                      owned
                        ? `<span class="owned-badge">${icon('check', 14)} Placed on Island</span>`
                        : `<button type="button" class="pill-btn ${canAfford ? 'primary' : 'disabled-btn'}" data-buy-decor="${dec.id}" data-cost="${dec.cost}" ${canAfford ? '' : 'disabled'}>
                            ${icon('gem', 14)} Unlock (${dec.cost})
                          </button>`
                    }
                  </div>
                </div>
              `;
              })
              .join('')}
          </div>
        </section>

        <section class="shop-section">
          <div class="section-head">
            <h3>${icon('trophy', 17, 'icon-gold')} Chapter Trophies</h3>
            <span class="section-meta tabular-num"><strong>${state.chapterTrophies.length}</strong> Earned</span>
          </div>
          <div class="trophy-grid">
            ${CHAPTER_REGISTRY.map((ch) => {
              const earned = state.chapterTrophies.includes(ch.rewardTrophyName);
              return `
                <div class="trophy-card ${earned ? 'earned' : 'locked'}">
                  <span class="trophy-icon">${icon(earned ? 'crown' : 'trophy', 20, earned ? 'icon-gold' : 'icon-dim')}</span>
                  <div>
                    <strong>${ch.rewardTrophyName}</strong>
                    <div class="shop-sub">Ch. ${ch.chapterNumber} &middot; ${ch.chapterTitle}</div>
                  </div>
                  <span class="trophy-state">${earned ? 'Earned' : '5 Stars'}</span>
                </div>
              `;
            }).join('')}
          </div>
        </section>
      </div>
    `;

    container.querySelector('[data-action="close"]')?.addEventListener('click', () => {
      sfx.playTap();
      cb.onClose();
    });

    container.querySelector('[data-action="buy-block-pack"]')?.addEventListener('click', () => {
      sfx.playGoldenCrit();
      cb.onBuyBlockPack(BLOCK_PACK_COST, BLOCK_PACK_AMOUNT);
      render();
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
  };

  render();
}
