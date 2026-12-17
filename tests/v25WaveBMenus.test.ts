// @ts-expect-error @types/node is not installed; Vitest executes tests under Node
import fs from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sfx } from '../src/audio/sfx';
import { createDefaultState, resetAdventure, type UniverseState } from '../src/state/storage';
import { HUB_TABS, mountParentHub, type ParentHubCallbacks, type ParentHubTab } from '../src/ui/ParentHub';
import { BLOCK_PACK_AMOUNT, BLOCK_PACK_COST, mountSanctuaryShop, SHOP_TABS, type ShopTab } from '../src/ui/SanctuaryShop';
import { CARTRIDGE_2026_12_14 as CART } from '../src/weeks/2026-12-14';

const CSS: string = fs
  .readFileSync('src/styles/main.css', 'utf8')
  .replace(/\r\n/g, '\n')
  .replace(/\/\*[\s\S]*?\*\//g, (m: string) => ' '.repeat(m.length));

/** Bodies of every top-level rule whose selector list (one per line or comma) contains `selector`. */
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

function shop(initial: UniverseState, initialTab?: ShopTab) {
  let state = initial;
  const host = document.createElement('div');
  document.body.appendChild(host);
  const calls = {
    buyPack: vi.fn((cost: number, amount: number) => {
      state = { ...state, gems: state.gems - cost, blockInventory: state.blockInventory + amount };
    }),
    unlockPet: vi.fn(),
    selectPet: vi.fn(),
    unlockDecor: vi.fn(),
    toggleCrown: vi.fn(() => {
      state = { ...state, crownEquipped: !state.crownEquipped };
    }),
    close: vi.fn(),
  };
  mountSanctuaryShop(host, {
    cartridge: CART,
    getState: () => state,
    onBuyBlockPack: calls.buyPack,
    onUnlockPet: calls.unlockPet,
    onSelectActivePet: calls.selectPet,
    onUnlockDecor: calls.unlockDecor,
    onToggleCrown: calls.toggleCrown,
    initialTab,
    onClose: calls.close,
  });
  return { host, calls, getState: () => state };
}

function hub(initialTab?: ParentHubTab) {
  const host = document.createElement('div');
  document.body.appendChild(host);
  let state = { ...createDefaultState(), gems: 720, unlockedPets: ['pip', 'mochi'] };
  const cb: ParentHubCallbacks = {
    initialTab,
    cartridge: CART,
    getState: () => state,
    getResolvedTier: () => 'ultra-4k',
    getGpuInfo: () => ({ renderer: 'Test GPU', integrated: false, software: false }),
    onToggleSignOff: () => undefined,
    onChangeQualityTier: () => undefined,
    onChangeEventOverlay: (eventOverlay) => { state = { ...state, eventOverlay }; },
    onToggleSfx: () => undefined,
    getAudioPrefs: () => ({ music: true, sfx: true }),
    onToggleMusic: () => undefined,
    onToggleSfxChannel: () => undefined,
    onClearCoachRadar: () => undefined,
    onResetDaily: () => undefined,
    onFullWeeklyReset: () => undefined,
    onResetAdventure: () => { state = resetAdventure(state); },
    onApplyImportedState: () => undefined,
    onPrintMats: () => undefined,
    onClose: () => undefined,
  };
  const handle = mountParentHub(host, cb);
  return { host, handle, getState: () => state };
}

const tabs = (host: HTMLElement, attr: string) => Array.from(host.querySelectorAll<HTMLButtonElement>(`[role="tab"][${attr}]`));
const selected = (host: HTMLElement, attr: string) => tabs(host, attr).filter((t) => t.getAttribute('aria-selected') === 'true');

describe('v2.5 Wave B — Sanctuary glass shelf (Pets | Blocks | Crown & Decor)', () => {
  beforeEach(() => sfx.setMuted(true));
  afterEach(() => {
    sfx.setMuted(false);
    document.body.innerHTML = '';
  });

  it('renders three horizontal tabs with a linked tabpanel, Pets first, and no description paragraphs', () => {
    const { host } = shop(createDefaultState());
    const t = tabs(host, 'data-shop-tab');
    expect(t.map((b) => b.dataset.shopTab)).toEqual(['pets', 'blocks', 'crown']);
    // v6: the 4th Saving Goals shelf only renders when the host wires onBuyCollectible (not here)
    expect(SHOP_TABS.map((x) => x.label)).toEqual(['Pets', 'Blocks', 'Crown & Decor', 'Saving Goals']);
    expect(t[2].textContent).toContain('Crown & Decor');
    expect(selected(host, 'data-shop-tab').map((b) => b.dataset.shopTab)).toEqual(['pets']);
    expect(t.map((b) => b.tabIndex)).toEqual([0, -1, -1]);
    const panel = host.querySelector('[role="tabpanel"]')!;
    expect(panel.getAttribute('aria-labelledby')).toBe('shop-tab-pets');
    expect(t[0].getAttribute('aria-controls')).toBe(panel.id);

    // Flat: no bio paragraphs, no legacy stacked sections — compact tiles only
    for (const tab of ['pets', 'blocks', 'crown'] as const) {
      const h = shop(createDefaultState(), tab).host;
      expect(h.querySelectorAll('.shop-bio'), tab).toHaveLength(0);
      expect(h.querySelectorAll('.sanctuary-shelf p'), tab).toHaveLength(0);
      expect(h.querySelectorAll('.shop-section'), tab).toHaveLength(0);
      expect(h.querySelectorAll('.shelf-tile').length, tab).toBeGreaterThan(0);
    }
  });

  it('Pets tab keeps every pet action as a compact tile', () => {
    const base = createDefaultState();
    const { host, calls } = shop({ ...base, gems: 999, completedArenas: [1] });
    const tiles = host.querySelectorAll('.pet-shelf .shelf-tile');
    expect(tiles).toHaveLength(CART.pets.length);
    // Bio stays available to assistive tech + hover, but not as a visible paragraph
    const waddles = Array.from(tiles).find((el) => el.querySelector('[data-pet-portrait="waddles"]'))!;
    expect(waddles.querySelector('.sr-only')!.textContent).toContain('rose-pink scarf');
    expect(waddles.getAttribute('title')).toContain('rose-pink scarf');

    const locked = CART.pets.find((p) => !base.unlockedPets.includes(p.id))!;
    host.querySelector<HTMLButtonElement>(`[data-buy-pet="${locked.id}"]`)!.click();
    expect(calls.unlockPet).toHaveBeenCalledWith(locked.id, locked.cost);
    const owned = base.unlockedPets[0];
    if (owned) {
      host.querySelector<HTMLButtonElement>(`[data-buddy="${owned}"]`)!.click();
      expect(calls.selectPet).toHaveBeenCalledWith(owned);
    }
  });

  it('shows every Bridge price and disables all five premium pets on a fresh 1,000-Gem save', () => {
    const { host, calls } = shop({ ...createDefaultState(), gems: 1000 });
    const buttons = Array.from(host.querySelectorAll<HTMLButtonElement>('[data-buy-pet]'));
    expect(buttons).toHaveLength(5);
    expect(buttons.every(btn => btn.disabled)).toBe(true);
    expect(host.querySelector('[data-buy-pet="luna"]')?.textContent).toContain('Unlock Bridge #3 + 850 Gems');
    for (const btn of buttons) btn.click();
    expect(calls.unlockPet).not.toHaveBeenCalled();
  });

  it('remembers the chosen tab across re-renders and supports arrow-key tab moves', () => {
    const { host, calls, getState } = shop({ ...createDefaultState(), gems: 100 });
    tabs(host, 'data-shop-tab')[1].click();
    expect(host.querySelector('[data-shop-panel="blocks"]')).not.toBeNull();
    const before = getState().blockInventory;
    host.querySelector<HTMLButtonElement>('[data-action="buy-block-pack"]')!.click();
    expect(calls.buyPack).toHaveBeenCalledWith(BLOCK_PACK_COST, BLOCK_PACK_AMOUNT);
    // The purchase re-rendered the shelf, yet we are still on Blocks with fresh numbers
    expect(selected(host, 'data-shop-tab').map((b) => b.dataset.shopTab)).toEqual(['blocks']);
    expect(host.querySelector('.blocks-shelf')!.textContent).toContain(String(before + BLOCK_PACK_AMOUNT));

    const blocksTab = host.querySelector<HTMLButtonElement>('[data-shop-tab="blocks"]')!;
    blocksTab.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    expect(selected(host, 'data-shop-tab').map((b) => b.dataset.shopTab)).toEqual(['crown']);
    expect(document.activeElement).toBe(host.querySelector('[data-shop-tab="crown"]'));
    host.querySelector<HTMLButtonElement>('[data-shop-tab="crown"]')!
      .dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    expect(selected(host, 'data-shop-tab').map((b) => b.dataset.shopTab)).toEqual(['pets']);
  });

  it('Crown & Decor: locked teaser before the Vault, a real wear/take-off switch after it', () => {
    const lockedShelf = shop({ ...createDefaultState(), gems: 999 }, 'crown');
    expect(lockedShelf.host.querySelector('[data-role="crown-locked"]')).not.toBeNull();
    expect(lockedShelf.host.querySelector('[data-action="toggle-crown"]')).toBeNull();
    const decor = CART.decor[0];
    lockedShelf.host.querySelector<HTMLButtonElement>(`[data-buy-decor="${decor.id}"]`)!.click();
    expect(lockedShelf.calls.unlockDecor).toHaveBeenCalledWith(decor.id, decor.cost);
    expect(lockedShelf.host.querySelectorAll('.decor-shelf .shelf-tile')).toHaveLength(CART.decor.length);
    expect(lockedShelf.host.querySelectorAll('.trophy-chip').length).toBeGreaterThan(0);

    const claimed = shop({ ...createDefaultState(), vaultClaimed: true, crownEquipped: false }, 'crown');
    const toggle = () => claimed.host.querySelector<HTMLButtonElement>('[data-action="toggle-crown"]')!;
    expect(toggle().getAttribute('role')).toBe('switch');
    expect(toggle().getAttribute('aria-checked')).toBe('false');
    toggle().click();
    expect(claimed.calls.toggleCrown).toHaveBeenCalledTimes(1);
    expect(toggle().getAttribute('aria-checked')).toBe('true');
    expect(claimed.host.querySelector('.crown-badge-tile')!.classList.contains('is-worn')).toBe(true);
    // Still on the Crown & Decor tab after the toggle
    expect(selected(claimed.host, 'data-shop-tab').map((b) => b.dataset.shopTab)).toEqual(['crown']);
  });
});

describe('v2.5 Wave B — Settings & Coach centered tab sheet', () => {
  beforeEach(() => sfx.setMuted(true));
  afterEach(() => {
    sfx.setMuted(false);
    document.body.innerHTML = '';
  });

  it('three tabs (Coach Radar | Print & Timer | System) drive one 2-column tabpanel', () => {
    const { host, handle } = hub();
    expect(tabs(host, 'data-tab').map((b) => b.textContent!.trim())).toEqual(['Coach Radar', 'Print & Timer', 'System']);
    expect(HUB_TABS.map((t) => t.id)).toEqual(['coach', 'print', 'system']);
    const body = () => host.querySelector('.settings-body')!;
    expect(body().getAttribute('role')).toBe('tabpanel');
    expect(body().classList.contains('hub-grid')).toBe(true);
    expect(body().classList.contains('hub-grid-coach')).toBe(true);
    expect(body().getAttribute('aria-labelledby')).toBe('hub-tab-coach');

    // Coach Radar: radar spans both columns, checkmarks + spirit week share the second row
    expect(host.querySelector('.hub-radar-card.hub-span-2 [data-action="clear-radar"]')).not.toBeNull();
    expect(host.querySelectorAll('.hub-signoff-card [data-signoff]')).toHaveLength(4);
    expect(host.querySelector('.hub-spirit-card')).not.toBeNull();

    // Print & Timer: two side-by-side cards with every control
    host.querySelector<HTMLButtonElement>('[data-tab="print"]')!.click();
    expect(body().classList.contains('hub-grid-print')).toBe(true);
    expect(host.querySelector('.hub-print-card [data-action="print-mats"]')).not.toBeNull();
    expect(host.querySelectorAll('.hub-timer-card [data-timer-min]')).toHaveLength(3);
    expect(host.querySelector('[data-action="timer-toggle"]')).not.toBeNull();
    expect(host.querySelector('[data-action="timer-reset"]')).not.toBeNull();

    // System: graphics + transfer/reset on the left, audio on the right
    host.querySelector<HTMLButtonElement>('[data-tab="system"]')!.click();
    expect(body().classList.contains('hub-grid-system')).toBe(true);
    expect(host.querySelectorAll('.hub-gfx-card [data-tier]')).toHaveLength(4);
    expect(host.querySelector('.hub-gfx-card [data-role="gpu-row"]')).not.toBeNull();
    expect(host.querySelector('.hub-audio-card [data-action="toggle-audio"]')).not.toBeNull();
    expect(host.querySelectorAll('.hub-audio-card [data-audio-channel]')).toHaveLength(2);
    for (const action of ['export-json', 'import-json', 'reset-daily', 'full-weekly-reset']) {
      expect(host.querySelector(`.hub-reset-card [data-action="${action}"]`), action).not.toBeNull();
    }
    handle.destroy();
  });

  it('legacy tab ids still land on the right tab, and arrow keys rove between tabs', () => {
    expect(hub('sync').host.querySelector('[data-hub-panel="system"]')).not.toBeNull();
    expect(hub('signoff').host.querySelector('[data-hub-panel="coach"]')).not.toBeNull();
    const { host } = hub('print');
    expect(selected(host, 'data-tab').map((b) => b.dataset.tab)).toEqual(['print']);
    expect(tabs(host, 'data-tab').map((b) => b.tabIndex)).toEqual([-1, 0, -1]);
    host.querySelector<HTMLButtonElement>('[data-tab="print"]')!
      .dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
    expect(selected(host, 'data-tab').map((b) => b.dataset.tab)).toEqual(['coach']);
    expect(document.activeElement).toBe(host.querySelector('[data-tab="coach"]'));
    host.querySelector<HTMLButtonElement>('[data-tab="coach"]')!
      .dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }));
    expect(selected(host, 'data-tab').map((b) => b.dataset.tab)).toEqual(['system']);
  });

  it('changes the chapter overlay and clears the adventure only after a second click', () => {
    const { host, handle, getState } = hub('system');
    const overlay = host.querySelector<HTMLSelectElement>('[data-event-overlay]')!;
    expect(overlay.options).toHaveLength(6);
    overlay.value = 'celebration';
    overlay.dispatchEvent(new Event('change'));
    expect(getState().eventOverlay).toBe('celebration');
    const reset = () => host.querySelector<HTMLButtonElement>('[data-action="reset-adventure"]')!;
    expect(reset().textContent).toContain('Reset Adventure (Fresh Economy)');
    reset().click();
    expect(reset().textContent).toContain('Confirm Reset Adventure');
    expect(getState().gems).toBe(720);
    reset().click();
    expect(getState()).toMatchObject({ gems: 40, unlockedPets: ['pip'] });
    expect(getState().eventOverlay).toBeUndefined();
    handle.destroy();
  });

  it('static helper copy stays one short line (no description paragraphs pushing past 720px)', () => {
    for (const tab of ['coach', 'print', 'system'] as const) {
      const { host } = hub(tab);
      const notes = Array.from(host.querySelectorAll<HTMLElement>('.settings-body .muted-note')).filter(
        (n) => !n.closest('.hub-spirit-card') && !n.closest('[data-role="gpu-row"]'),
      );
      expect(notes.length, tab).toBeGreaterThan(0);
      for (const n of notes) {
        const text = n.textContent!.replace(/\s+/g, ' ').trim();
        expect(text.length, `${tab}: ${text}`).toBeLessThanOrEqual(100);
      }
    }
  });
});

describe('v2.5 Wave B — menu layout CSS contract (zero scroll @1280x720 is measured by Gate-Watch)', () => {
  it('Settings sheet is centered with a 2-column grid; the old 52px scroll pad is gone', () => {
    expect(declares('.overlay-backdrop.is-sheet', 'justify-content', /^center$/)).toBe(true);
    expect(declares('.overlay-backdrop.is-sheet', 'align-items', /^center$/)).toBe(true);
    expect(declares('.overlay-backdrop.is-sheet .overlay-panel', 'max-width', /^960px$/)).toBe(true);
    expect(declares('.overlay-backdrop.is-sheet .overlay-panel', 'height', /^auto$/)).toBe(true);
    expect(declares('.settings-body.hub-grid', 'grid-template-columns', /^repeat\(2, minmax\(0, 1fr\)\)$/)).toBe(true);
    expect(declares('.settings-body.hub-grid', 'padding', /^0 2px 2px 0$/)).toBe(true);
    expect(declares('.settings-sheet.hub-tab-sheet', 'height', /^auto$/)).toBe(true);
  });

  it('Sanctuary shelf uses a 3-tab strip and 3/4-column tile grids that may shrink', () => {
    expect(declares('.shelf-tabs', 'grid-template-columns', /^repeat\(3, minmax\(0, 1fr\)\)$/)).toBe(true);
    expect(declares('.shelf-grid', 'grid-template-columns', /^repeat\(3, minmax\(0, 1fr\)\)$/)).toBe(true);
    expect(declares('.decor-shelf', 'grid-template-columns', /^repeat\(4, minmax\(0, 1fr\)\)$/)).toBe(true);
    expect(declares('.shelf-tile', 'min-width', /^0$/)).toBe(true);
    // Shelf tabs reuse the 48px .seg-tab hit target; the crown switch is a full hit target too
    expect(declares('.crown-toggle', 'min-height', /^var\(--hit\)$/)).toBe(true);
  });
});
