import { sfx } from '../audio/sfx';
import type { UniverseState } from '../state/storage';
import type { WeeklyCartridge } from '../weeks/types';

export interface SanctuaryShopCallbacks {
  cartridge: WeeklyCartridge;
  getState: () => UniverseState;
  onUnlockPet: (petId: string, cost: number) => void;
  onSelectActivePet: (petId: string) => void;
  onUnlockDecor: (decorId: string, cost: number) => void;
  onClose: () => void;
}

export function mountSanctuaryShop(
  container: HTMLElement,
  cb: SanctuaryShopCallbacks,
): void {
  const render = () => {
    const state = cb.getState();

    container.innerHTML = `
      <div class="modal-card shop-modal">
        <div class="arena-header">
          <div>
            <div class="arena-kicker">PERMANENT VOXEL SANCTUARY SHOP</div>
            <h2>🛍️ Companion Pets &amp; Island Decor</h2>
          </div>
          <div class="shop-header-right">
            <span class="gem-pill-large">💎 ${state.gems} Gems</span>
            <button type="button" class="pill-btn secondary" data-action="close">Close</button>
          </div>
        </div>

        <p class="muted-note">Everything you unlock here appears right away on your 3D Frostcrystal Island and stays unlocked forever across daily resets and new school weeks!</p>

        <section class="shop-section">
          <h3>🐾 3D Voxel Companion Pets (${state.unlockedPets.length} / ${cb.cartridge.pets.length})</h3>
          <div class="shop-grid">
            ${cb.cartridge.pets
              .map((pet) => {
                const owned = state.unlockedPets.includes(pet.id);
                const isBuddy = state.activePetId === pet.id;
                const canAfford = state.gems >= pet.cost;
                return `
                <div class="shop-item-card ${owned ? 'owned' : ''}">
                  <div class="shop-item-top">
                    <span class="shop-emoji" style="background:${pet.accentColor}28;border-color:${pet.accentColor};">${pet.emoji}</span>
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
                            ${isBuddy ? '⭐ Reading Buddy' : 'Set as Reading Buddy'}
                          </button>`
                        : `<button type="button" class="pill-btn ${canAfford ? 'primary' : 'disabled-btn'}" data-buy-pet="${pet.id}" data-cost="${pet.cost}" ${canAfford ? '' : 'disabled'}>
                            💎 Unlock (${pet.cost} Gems)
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
          <h3>✨ 3D Island Decorations (${state.unlockedDecor.length} / ${cb.cartridge.decor.length})</h3>
          <div class="shop-grid">
            ${cb.cartridge.decor
              .map((dec) => {
                const owned = state.unlockedDecor.includes(dec.id);
                const canAfford = state.gems >= dec.cost;
                return `
                <div class="shop-item-card ${owned ? 'owned' : ''}">
                  <div class="shop-item-top">
                    <span class="shop-emoji">${dec.emoji}</span>
                    <div>
                      <strong>${dec.name}</strong>
                      <div class="shop-sub">3D Island Decoration</div>
                    </div>
                  </div>
                  <p class="shop-bio">${dec.bio}</p>
                  <div class="shop-item-foot">
                    ${
                      owned
                        ? `<span class="owned-badge">✅ Placed on 3D Island!</span>`
                        : `<button type="button" class="pill-btn ${canAfford ? 'primary' : 'disabled-btn'}" data-buy-decor="${dec.id}" data-cost="${dec.cost}" ${canAfford ? '' : 'disabled'}>
                            💎 Unlock (${dec.cost} Gems)
                          </button>`
                    }
                  </div>
                </div>
              `;
              })
              .join('')}
          </div>
        </section>
      </div>
    `;

    container.querySelector('[data-action="close"]')?.addEventListener('click', () => {
      sfx.playTap();
      cb.onClose();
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
        sfx.playPetChirp();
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
