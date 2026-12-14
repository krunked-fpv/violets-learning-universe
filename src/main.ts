import './styles/main.css';
import { sfx } from './audio/sfx';
import { voiceEngine } from './audio/voiceEngine';
import {
  applyFullWeeklyReset,
  applyResetDaily,
  createEmptyCoachRadar,
  loadUniverseState,
  migrateStateToActiveWeek,
  saveUniverseState,
  tryAwardArenaStar,
  type QualityTierSetting,
  type SignOffDay,
  type UniverseState,
} from './state/storage';
import { ACTIVE_WEEK_ID, getActiveCartridge } from './weeks';
import { VoxelEngine } from './world/voxelEngine';
import { TopHudController } from './ui/TopHud';
import { mountSanctuaryShop } from './ui/SanctuaryShop';
import { mountParentHub, type ParentHubTab } from './ui/ParentHub';
import { renderPrintMats } from './ui/PrintMats';
import { mountArena0Launchpad } from './arenas/Arena0Launchpad';
import { mountArena1AnvilForge } from './arenas/Arena1AnvilForge';
import { mountArena2ClockMarket } from './arenas/Arena2ClockMarket';
import { mountArena3NumberQuarry } from './arenas/Arena3NumberQuarry';
import { mountArena4InsectDome } from './arenas/Arena4InsectDome';
import { mountArena5CozyCabin } from './arenas/Arena5CozyCabin';
import type { ArenaHostContext, MountedArena } from './arenas/types';

export interface VioletQaSnapshot {
  readonly tier: 'ultra-4k' | 'tablet-cozy' | '2d-safe';
  readonly skyMode: 'day' | 'aurora';
  readonly activeArena: number | null;
  readonly readyCheckDone: boolean;
  readonly gems: number;
  readonly stars: number;
  readonly unlockedPets: readonly string[];
  readonly unlockedDecor: readonly string[];
  readonly instanceCount: number;
  readonly heroCount: number;
  readonly microCount: number;
  readonly batchCount: number;
  readonly audioFallbackReady: boolean;
}

declare global {
  interface Window {
    __VIOLET_QA__?: {
      readonly getState: () => VioletQaSnapshot;
    };
  }
}

function bootUniverse(): void {
  const appEl = document.getElementById('app');
  const printRoot = document.getElementById('print-root');
  if (!appEl) return;

  const cartridge = getActiveCartridge(ACTIVE_WEEK_ID);
  let state: UniverseState = loadUniverseState(cartridge.weekId);
  if (state.weekId !== cartridge.weekId) {
    state = saveUniverseState(migrateStateToActiveWeek(state, cartridge.weekId));
  }
  sfx.setMuted(state.sfxMuted);

  appEl.innerHTML = `
    <header id="top-hud" class="top-hud"></header>
    <div id="crown-banner-host" class="crown-banner-host" hidden></div>
    <main class="universe-stage">
      <div id="world-canvas-host" class="world-canvas-host"></div>
      <div id="spirit-pill-host" class="spirit-pill-host"></div>
      <div id="island-hint" class="island-hint">✨ Drag to spin island • Tap a crystal spire, pet, or dock pill below!</div>
      <nav id="landmark-dock" class="landmark-dock" aria-label="Island Landmarks"></nav>
    </main>
    <div id="overlay-backdrop" class="overlay-backdrop" hidden>
      <div id="overlay-panel" class="overlay-panel"></div>
    </div>
    <div id="toast-host" class="toast-host" aria-live="polite"></div>
  `;

  const topBarEl = document.getElementById('top-hud')!;
  const bannerEl = document.getElementById('crown-banner-host')!;
  const canvasHostEl = document.getElementById('world-canvas-host')!;
  const spiritPillEl = document.getElementById('spirit-pill-host')!;
  const dockEl = document.getElementById('landmark-dock')!;
  const overlayBackdrop = document.getElementById('overlay-backdrop')!;
  const overlayPanel = document.getElementById('overlay-panel')!;
  const toastHost = document.getElementById('toast-host')!;

  if (printRoot) {
    renderPrintMats(printRoot, cartridge);
  }

  let activeArena: number | null = null;
  let mountedArena: MountedArena | null = null;
  let activeModal: 'shop' | 'parent' | null = null;

  const toast = (message: string, tone: 'sparkle' | 'warn' | 'gold' = 'sparkle') => {
    const el = document.createElement('div');
    el.className = `toast-item tone-${tone}`;
    el.textContent = message;
    toastHost.appendChild(el);
    window.setTimeout(() => {
      el.classList.add('fade-out');
      window.setTimeout(() => el.remove(), 320);
    }, 3200);
  };

  const commitState = (next: UniverseState) => {
    state = saveUniverseState(next);
    sfx.setMuted(state.sfxMuted);
    engine.syncProgress({
      completedArenas: state.completedArenas,
      unlockedPets: state.unlockedPets,
      unlockedDecor: state.unlockedDecor,
      readyCheckDone: state.readyCheckDone,
      mosaicPixels: state.mosaicPixels,
    });
    hud.render();
  };

  const closeOverlay = (celebrateReturn = false) => {
    mountedArena?.destroy?.();
    mountedArena = null;
    activeArena = null;
    activeModal = null;
    overlayPanel.innerHTML = '';
    overlayBackdrop.hidden = true;
    hud.render();
    if (celebrateReturn) {
      engine.resetCameraView();
      engine.triggerFireworks();
      sfx.playFireworkPop();
    }
  };

  const openArena = (arenaIndex: number) => {
    mountedArena?.destroy?.();
    mountedArena = null;
    activeModal = null;
    activeArena = arenaIndex;
    overlayPanel.innerHTML = '';
    overlayBackdrop.hidden = false;
    engine.focusLandmark(arenaIndex);

    const hostCtx: ArenaHostContext = {
      cartridge,
      getState: () => state,
      updateState: (updater) => commitState(updater(state)),
      awardGems: (amount, reason) => {
        commitState({ ...state, gems: state.gems + amount });
        toast(`+${amount} 💎 ${reason}`, 'sparkle');
      },
      completeReadyCheck: () => {
        const bonus = state.readyCheckDone ? 0 : 50;
        commitState({
          ...state,
          readyCheckDone: true,
          gems: state.gems + bonus,
        });
        engine.triggerFireworks();
      },
      completeArena: (idx) => {
        const requiredWords = cartridge.spellingWords.map((w) => w.word);
        const res = tryAwardArenaStar(state, idx, requiredWords);
        if (!res.eligible) {
          return {
            eligible: false,
            newlyAwarded: false,
            missingStages: res.missingStages,
          };
        }
        if (res.newlyAwarded) {
          commitState(res.state);
          sfx.playStarFanfare();
          engine.triggerFireworks();
          if (res.state.completedArenas.length >= 5) {
            toast('👑 FROSTCRYSTAL CROWN IGNITED! 30+ Min Free Creative Time Unlocked!', 'gold');
          }
        }
        return {
          eligible: true,
          newlyAwarded: res.newlyAwarded,
          missingStages: [],
        };
      },
      updateMosaic: (pixels) => {
        engine.updateMosaic(pixels);
      },
      closeArena: () => closeOverlay(true),
      openArena: (nextIdx) => openArena(nextIdx),
      toast,
    };

    switch (arenaIndex) {
      case 0:
        mountedArena = mountArena0Launchpad(overlayPanel, hostCtx);
        break;
      case 1:
        mountedArena = mountArena1AnvilForge(overlayPanel, hostCtx);
        break;
      case 2:
        mountedArena = mountArena2ClockMarket(overlayPanel, hostCtx);
        break;
      case 3:
        mountedArena = mountArena3NumberQuarry(overlayPanel, hostCtx);
        break;
      case 4:
        mountedArena = mountArena4InsectDome(overlayPanel, hostCtx);
        break;
      case 5:
        mountedArena = mountArena5CozyCabin(overlayPanel, hostCtx);
        break;
    }

    hud.render();
  };

  const openShop = () => {
    mountedArena?.destroy?.();
    mountedArena = null;
    activeArena = null;
    activeModal = 'shop';
    overlayPanel.innerHTML = '';
    overlayBackdrop.hidden = false;

    mountSanctuaryShop(overlayPanel, {
      cartridge,
      getState: () => state,
      onUnlockPet: (petId, cost) => {
        if (state.gems < cost || state.unlockedPets.includes(petId)) return;
        commitState({
          ...state,
          gems: state.gems - cost,
          unlockedPets: [...state.unlockedPets, petId],
          activePetId: petId,
        });
        engine.triggerFireworks();
        const spec = cartridge.pets.find((p) => p.id === petId);
        toast(`🐾 ${spec?.name ?? petId} moved onto your 3D Island!`, 'gold');
      },
      onSelectActivePet: (petId) => {
        commitState({ ...state, activePetId: petId });
        const spec = cartridge.pets.find((p) => p.id === petId);
        toast(`⭐ ${spec?.name ?? petId} is now your Reading Buddy!`, 'sparkle');
      },
      onUnlockDecor: (decorId, cost) => {
        if (state.gems < cost || state.unlockedDecor.includes(decorId)) return;
        commitState({
          ...state,
          gems: state.gems - cost,
          unlockedDecor: [...state.unlockedDecor, decorId],
        });
        engine.triggerFireworks();
        const spec = cartridge.decor.find((d) => d.id === decorId);
        toast(`✨ ${spec?.name ?? decorId} placed on your 3D Island!`, 'gold');
      },
      onClose: () => closeOverlay(false),
    });
  };

  const openParentHub = (initialTab: ParentHubTab) => {
    mountedArena?.destroy?.();
    mountedArena = null;
    activeArena = null;
    activeModal = 'parent';
    overlayPanel.innerHTML = '';
    overlayBackdrop.hidden = false;

    mountParentHub(overlayPanel, {
      initialTab,
      getState: () => state,
      getResolvedTier: () => engine.getTelemetry().tier,
      onToggleSignOff: (day: SignOffDay) => {
        commitState({
          ...state,
          signOffs: { ...state.signOffs, [day]: !state.signOffs[day] },
        });
      },
      onChangeQualityTier: (tier: QualityTierSetting) => {
        commitState({ ...state, qualityTier: tier });
        engine.setQualityTier(tier);
        toast(`🖥️ Quality Tier updated: ${engine.getTelemetry().tier}`, 'sparkle');
      },
      onClearCoachRadar: () => {
        commitState({ ...state, coachRadar: createEmptyCoachRadar() });
        toast('🎯 Coach Radar cleared for a fresh evening!', 'sparkle');
      },
      onFullWeeklyReset: () => {
        commitState(applyFullWeeklyReset(state, cartridge.weekId));
        toast('🔄 Weekly stars & sign-offs reset (Gems, Pets, Decor & Mosaic kept safe!)', 'gold');
      },
      onApplyImportedState: (next) => {
        const aligned =
          next.weekId === cartridge.weekId
            ? next
            : migrateStateToActiveWeek(next, cartridge.weekId);
        commitState(aligned);
        engine.setSkyMode(aligned.skyMode);
        engine.setQualityTier(aligned.qualityTier);
        toast(
          next.weekId === cartridge.weekId
            ? '✨ Device sync complete!'
            : '✨ Sanctuary synced and updated for this week!',
          'gold',
        );
      },
      onPrintMats: () => {
        if (printRoot) renderPrintMats(printRoot, cartridge);
        window.print();
      },
      onClose: () => closeOverlay(false),
    });
  };

  // Click outside modal backdrop closes Shop/Parent Hub cleanly
  overlayBackdrop.addEventListener('click', (e) => {
    if (e.target === overlayBackdrop && activeModal !== null) {
      closeOverlay(false);
    }
  });

  // Boot adaptive 3-tier VoxelEngine
  const engine = new VoxelEngine(
    canvasHostEl,
    {
      onSelectLandmark: (arenaIdx) => openArena(arenaIdx),
      onTapPet: (_petId, petName) => {
        sfx.playPetChirp();
        toast(`🐾 ${petName} chirped happily and did a snow-hop!`, 'sparkle');
      },
    },
    {
      qualityTier: state.qualityTier,
      skyMode: state.skyMode,
      completedArenas: state.completedArenas,
      unlockedPets: state.unlockedPets,
      unlockedDecor: state.unlockedDecor,
      readyCheckDone: state.readyCheckDone,
      mosaicPixels: state.mosaicPixels,
    },
  );

  // Boot sticky compact Top HUD + Spirit Week Pill + Crystal Dock
  const hud = new TopHudController(
    { topBarEl, dockEl, spiritPillEl, bannerEl },
    {
      cartridge,
      getState: () => state,
      getActiveArena: () => activeArena,
      onToggleSky: () => {
        const nextSky = state.skyMode === 'aurora' ? 'day' : 'aurora';
        commitState({ ...state, skyMode: nextSky });
        engine.setSkyMode(nextSky);
      },
      onToggleSfx: () => {
        const nextMute = !state.sfxMuted;
        commitState({ ...state, sfxMuted: nextMute });
        if (!nextMute) sfx.playTap();
      },
      onResetDaily: () => {
        commitState(applyResetDaily(state));
        toast('🔄 Fresh Daily Boards Ready! Permanent Gems, Pets, Decor, Stars & Sign-Offs Kept Safe!', 'gold');
      },
      onOpenShop: () => openShop(),
      onOpenParentHub: (tab) => openParentHub(tab),
      onSelectArena: (idx) => openArena(idx),
      onResetCamera: () => engine.resetCameraView(),
    },
  );

  // Strictly read-only QA telemetry hook (NO mutation or cheat methods)
  window.__VIOLET_QA__ = Object.freeze({
    getState: (): VioletQaSnapshot => {
      const tel = engine.getTelemetry();
      return Object.freeze({
        tier: tel.tier,
        skyMode: tel.skyMode,
        activeArena,
        readyCheckDone: state.readyCheckDone,
        gems: state.gems,
        stars: state.completedArenas.length,
        unlockedPets: Object.freeze([...state.unlockedPets]),
        unlockedDecor: Object.freeze([...state.unlockedDecor]),
        instanceCount: tel.instanceCount,
        heroCount: tel.heroCount,
        microCount: tel.microCount,
        batchCount: tel.batchCount,
        audioFallbackReady: voiceEngine.isAudioFallbackReady(),
      });
    },
  });
}

bootUniverse();
