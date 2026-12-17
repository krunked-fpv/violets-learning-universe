// Self-hosted variable webfonts: Vite bundles the .woff2 files into dist/ (offline-safe, no CDN)
import '@fontsource-variable/plus-jakarta-sans/wght.css';
import '@fontsource-variable/jetbrains-mono/wght.css';
import './styles/main.css';
import { audioCore } from './audio/audioCore';
import { cozyOst } from './audio/cozyOst';
import { sfx } from './audio/sfx';
import { describeVoiceFailure, voiceEngine, type VoiceDiagnostics } from './audio/voiceEngine';
import {
  claimVault,
  alignRestoredState,
  awardHomeworkGems,
  LESSON_OBJECTIVE_GEMS,
  READY_CHECK_GEMS,
  buyPrismVault,
  buySanctuaryPet,
  buySanctuaryWonder,
  collectHarvest,
  switchDeck,
  enterBuilder,
  createEmptyCoachRadar,
  loadUniverseState,
  migrateStateToActiveWeek,
  saveUniverseState,
  resetAdventure,
  getYardStations,
  tryAwardArenaStar,
  applySkyMood,
  nextWardrobeUnlock,
  smashSkyCrate,
  toggleSkyMode,
  toggleWardrobe,
  applyCalendarDayRollover,
  applyStartNewWeek,
  applyStartNextDay,
  availableBiomeTreasures,
  buyShopCollectible,
  canClaimWeeklyTrophy,
  claimBiomeTreasure,
  claimDailyCrownChest,
  claimWeeklyTrophy,
  computeRingBridgeState,
  getLocalDateString,
  resolveWeeklyMonument,
  setWeeklyMonument,
  toggleShopWearable,
  trophyPlaque,
  SHOP_COLLECTIBLES,
  WEEKLY_MONUMENT_MAX_STAGE,
  SKY_MOOD_LABELS,
  SANCTUARY_PETS,
  SANCTUARY_WONDERS,
  PRISM_VAULT,
  WARDROBE_LABELS,
  type QualityTierSetting,
  type RenderDistanceSetting,
  type SignOffDay,
  type SkyMood,
  type UniverseState,
  type WardrobeId,
  type WonderId,
} from './state/storage';
import { ACTIVE_WEEK_ID, getActiveCartridge } from './weeks';
import { CARTRIDGE_2026_12_14 } from './weeks/2026-12-14';
import type { EventOverlay } from './weeks/types';
import {
  BUILD_PALETTE,
  crownLocked,
  clearAllBuildBlocks,
  mineBuildBlock,
  placeBuildBlock,
  reclaimToyOccupiedBlocks,
  undoLastBuildAction,
  type BuildUndoEntry,
} from './world/buildTerrace';
import {
  VoxelEngine,
  chimePitch,
  firstUnfinishedArena,
  type CameraGear,
  type SkyCrateQa,
  type MegaWorldQa,
  type VoxelEngineQaSceneSnapshot,
  type WeeklyRingQa,
  type WeeklyRingView,
} from './world/voxelEngine';
import {
  BLUEPRINT_GEM_BONUS,
  blueprintProgress,
  evaluateBlueprintPlacement,
  getBlueprint,
  resolvePlacementType,
  type BuildPlanId,
} from './world/blueprints';
import { PipBridgeNudge, STATION_NAMES, shouldShowPipNudge } from './ui/PipBridgeNudge';
import { TopHudController } from './ui/TopHud';
import { mountSanctuaryShop } from './ui/SanctuaryShop';
import { mountParentHub, type ParentHubTab } from './ui/ParentHub';
import { showVaultReveal } from './ui/vaultReveal';
import { mountChaptersDrawer } from './ui/ChaptersDrawer';
import { mountQuestDrawer } from './ui/QuestDrawer';
import { renderPrintMats } from './ui/PrintMats';
import { applyHubChromeState, captureFocusSelector, restoreFocusSelector } from './ui/focusChrome';
import { createToastManager } from './ui/toastManager';
import { mountArena0Launchpad } from './arenas/Arena0Launchpad';
import { mountArena1AnvilForge } from './arenas/Arena1AnvilForge';
import { mountArena2ClockMarket } from './arenas/Arena2ClockMarket';
import { mountArena3NumberQuarry } from './arenas/Arena3NumberQuarry';
import { mountArena4InsectDome } from './arenas/Arena4InsectDome';
import { mountArena5CozyCabin } from './arenas/Arena5CozyCabin';
import type { ArenaHostContext, MountedArena } from './arenas/types';

const VOICE_FAILURE_TOAST_THROTTLE_MS = 15_000;

/** v5.2 walk-in interiors: one cozy line per interactive prop (sparkles + a chime, never Gems). */
const INTERIOR_PROP_TOASTS: Readonly<Record<string, string>> = {
  'healing-station': 'The Crystal Healing Station glows. Everyone feels cozy!',
  'prism-loom': 'The Rainbow Prism Loom weaves a ribbon of light!',
  'silly-button': 'Boop! The Silly Lab Button bubbles the banana vat!',
  'lantern-bell': 'The Spirit Lantern Bell rings and the fireflies swirl!',
  'service-bell': 'Ding! Fresh frosted cupcakes at the Candy-Cat Café!',
  'crown-showcase': 'The Frostcrystal Crown shimmers under the aurora!',
};

export interface VioletQaSnapshot {
  readonly gear: CameraGear;
  readonly vaultClaimed: boolean;
  readonly violet: ReturnType<VoxelEngine['getTelemetry']>['violet'];
  readonly petHome: boolean;
  readonly tier: 'ultra-4k' | 'tablet-cozy' | '2d-safe';
  readonly skyMode: 'day' | 'aurora';
  /** v3.0 Pillar 3 — Ghibli Sky Mood, waiting Sky-Crates and the Wearable Wardrobe. */
  readonly skyMood: SkyMood;
  readonly skyCrates: readonly SkyCrateQa[];
  readonly wardrobeUnlocked: readonly WardrobeId[];
  readonly wardrobeEquipped: readonly WardrobeId[];
  readonly nextWardrobeUnlock: WardrobeId | null;
  readonly renderDistance: RenderDistanceSetting;
  readonly totalChunks: number;
  readonly visibleChunks: number;
  readonly cameraFov: number;
  readonly activeArena: number | null;
  readonly focusMode: boolean;
  readonly buildMode: boolean;
  readonly readyCheckDone: boolean;
  readonly gems: number;
  readonly stars: number;
  readonly blockInventory: number;
  readonly placedBlocksCount: number;
  readonly lastActiveDate: string;
  readonly unlockedPets: readonly string[];
  readonly unlockedDecor: readonly string[];
  readonly unlockedWonders: readonly WonderId[];
  readonly eventOverlay: EventOverlay;
  readonly weekId: string;
  readonly instanceCount: number;
  readonly heroCount: number;
  readonly microCount: number;
  readonly batchCount: number;
  readonly audioFallbackReady: boolean;
  /** v6 Weekly Ring: today's any-order unlocks, the Daily Crown Chest, Monument stage + Trophies. */
  readonly weeklyRing: {
    readonly dailyCompletedArenas: readonly number[];
    readonly dailyCrownClaimed: boolean;
    readonly dailyBiomeTreasuresClaimed: readonly number[];
    readonly monumentId: string;
    readonly monumentStage: number;
    readonly weeklyTrophyClaimed: boolean;
    readonly weeklyTrophies: number;
    readonly shopOwned: readonly string[];
    readonly shopWorn: readonly string[];
  };
}

export interface KrunkedQaSnapshot extends VioletQaSnapshot {
  readonly mode: 'hub' | 'build' | 'arena' | 'modal';
  readonly screen: string;
  readonly godMode: false;
  readonly player: {
    readonly x: number;
    readonly y: number;
    readonly hp: number;
    readonly maxHp: number;
    readonly aim: number;
    readonly level: number;
  };
  readonly activeModal: 'quests' | 'shop' | 'chapters' | 'settings' | null;
  readonly activePetId: string;
  readonly completedArenas: readonly number[];
  readonly completedChapters: readonly string[];
  readonly chapterTrophies: readonly string[];
  readonly streak: number;
  readonly pointLightCount: number;
  readonly patrolVerified: boolean;
  /** v5.2: the canvas holds the mouse (1st person) / which walk-in interior Violet is standing in. */
  readonly pointerLocked: boolean;
  readonly interior: string | null;
  readonly audio: {
    readonly unlocked: boolean;
    readonly hasContext: boolean;
    readonly masterMuted: boolean;
    readonly musicPref: boolean;
    readonly sfxPref: boolean;
    readonly ostDucked: boolean;
    readonly ostDuckReasons: readonly string[];
    readonly ostLevel: number;
    readonly ostScheduling: boolean;
  };
  readonly voice: VoiceDiagnostics;
  readonly coachRadar: {
    readonly spellingSlipCount: number;
    readonly cVsKSlipCount: number;
    readonly mathFactSlipCount: number;
    readonly coinOrderSlips: number;
    readonly coinTotalSlips: number;
    readonly clockErrorCount: number;
    readonly expandedFormSlips: number;
  };
  readonly scene: VoxelEngineQaSceneSnapshot;
  /** Pass 5B Builder's Wing Ghost Blueprints */
  readonly blueprint: {
    readonly plan: BuildPlanId;
    readonly filled: number;
    readonly total: number;
    readonly completed: readonly string[];
    readonly fuelNudge: string | null;
  };
  /** Pass 5B 1-line Pip Bridge-Span nudge above the Hub dock */
  readonly pipNudge: { readonly visible: boolean; readonly text: string; readonly arenaIndex: number | null };
  readonly objectives: readonly string[];
  readonly interactiveButtons: readonly string[];
}

declare global {
  interface Window {
    __VIOLET_QA__?: {
      readonly getState: () => VioletQaSnapshot;
      /** v3.0 Pillar 3 — read-only: the Sky-Crates waiting on the plaza right now. */
      readonly getSkyCrates: () => readonly SkyCrateQa[];
      /**
       * v3.0 Pillar 3 demo hook — one real Crystal-Pickaxe hit on a waiting Sky-Crate (same code
       * path as a player's swing). Returns the hit number, or 0 when no landed crate is waiting.
       * It cannot conjure a crate or a reward: a crate only exists after a station is completed.
       */
      readonly whackSkyCrate: (arena?: number) => number;
      /** v5.0 Phase 1 — read-only: the 60° biome table, Bridge Gates and Cozy Walk camera distances. */
      readonly getWorld: () => MegaWorldQa;
      /** v6 — read-only: Monument, Trophy Walk, Biome Treasures, lit spans + Shore Gates, Shop props. */
      readonly getWeeklyRing: () => WeeklyRingQa;
    };
    __KRUNKED_QA__?: {
      readonly getState: () => KrunkedQaSnapshot;
    };
  }
}

function bootUniverse(): void {
  const appEl = document.getElementById('app');
  const printRoot = document.getElementById('print-root');
  if (!appEl) return;

  let state: UniverseState = loadUniverseState(ACTIVE_WEEK_ID, undefined, true);
  let cartridge = getActiveCartridge(state.weekId);
  voiceEngine.setCartridgeManifest(cartridge.weekId, cartridge.voiceManifest);
  sfx.setMuted(state.sfxMuted);
  cozyOst.setMode(state.skyMode === 'aurora' ? 'aurora' : 'day');

  // Web Audio may only start after a real gesture: unlock lazily on the very first tap / key press
  const unlockAudio = () => {
    window.removeEventListener('pointerdown', unlockAudio, true);
    window.removeEventListener('keydown', unlockAudio, true);
    audioCore.unlock();
    cozyOst.start();
  };
  window.addEventListener('pointerdown', unlockAudio, true);
  window.addEventListener('keydown', unlockAudio, true);
  // Every spoken spelling word / sentence whispers the OST down, then lets it swell back
  voiceEngine.onSpeakingChange((speaking) => cozyOst.setDuck('voice', speaking));

  appEl.innerHTML = `
    <main class="universe-stage">
      <div id="world-canvas-host" class="world-canvas-host"></div>
      <header id="top-hud" class="top-hud"></header>
      <div id="crown-banner-host" class="crown-banner-host" hidden></div>
      <nav id="landmark-dock" class="floating-dock island-dock" aria-label="Sanctuary Dock"></nav>
    </main>
    <div id="overlay-backdrop" class="overlay-backdrop" hidden>
      <div id="overlay-panel" class="overlay-panel"></div>
    </div>
    <div id="toast-host" class="toast-host" aria-live="polite"></div>
  `;

  const topBarEl = document.getElementById('top-hud')!;
  const bannerEl = document.getElementById('crown-banner-host')!;
  const canvasHostEl = document.getElementById('world-canvas-host')!;
  const dockEl = document.getElementById('landmark-dock')!;
  const overlayBackdrop = document.getElementById('overlay-backdrop')!;
  const overlayPanel = document.getElementById('overlay-panel')!;
  const toastHost = document.getElementById('toast-host')!;

  if (printRoot) {
    renderPrintMats(printRoot, cartridge);
  }

  let activeArena: number | null = null;
  let mountedArena: MountedArena | null = null;
  let mountedModalCleanup: (() => void) | null = null;
  let activeModal: 'quests' | 'shop' | 'chapters' | 'settings' | null = null;

  // Minecraft 2.0 Build Mode state — fresh boot lands directly in grounded 3P Explore beside Pip
  let buildMode = false;
  let gear: CameraGear = 'explore-3p';
  let selectedBuildSlot = 0;
  let buildTool: 'place' | 'mine' = 'place';
  let buildUndoStack: BuildUndoEntry[] = [];
  let pendingIslandBlocksToast = 0;
  // Arena Stars earned since the last visit to the Hub: each one plays its bridge lock-in exactly once
  let pendingStarCelebrations: number[] = [];

  const toastManager = createToastManager(toastHost);
  const toast = (message: string, tone: 'sparkle' | 'warn' | 'gold' = 'sparkle') => {
    toastManager.show(message, tone);
  };
  // A voice that did not play is surfaced (never silent), throttled so rapid word taps stay calm
  let lastVoiceFailureToastAt = Number.NEGATIVE_INFINITY;
  voiceEngine.onVoiceFailure((failure) => {
    if (failure.at - lastVoiceFailureToastAt < VOICE_FAILURE_TOAST_THROTTLE_MS) return;
    lastVoiceFailureToastAt = failure.at;
    toast(describeVoiceFailure(failure.reason), 'warn');
  });

  // Keyboard focus hand-off: remember which Hub control opened an overlay so focus returns to it
  let returnFocus: { root: HTMLElement; selector: string } | null = null;

  const rememberOpener = () => {
    // (the canvas host carries the floating Station Pins)
    for (const root of [topBarEl, dockEl, canvasHostEl]) {
      const selector = captureFocusSelector(root);
      if (selector) {
        returnFocus = { root, selector };
        return;
      }
    }
  };

  const focusOverlayPanel = () => {
    // The panel itself (never a button) takes focus, so Enter / Space can't trigger a stray action
    overlayPanel.tabIndex = -1;
    overlayPanel.focus({ preventScroll: true });
  };

  const stageEl = appEl.querySelector<HTMLElement>('.universe-stage')!;
  // Pass 5B: calm 1-line Pip nudge above the dock, pointing at the next unfinished bridge span
  const pipNudge = new PipBridgeNudge(stageEl, (model) => {
    if (model.arenaIndex !== null) {
      sfx.playTap();
      openArena(model.arenaIndex);
    } else {
      revealVault();
    }
  });
  const refreshPipNudge = () => {
    pipNudge.update(
      // v6 Weekly Ring: Pip points at a bridge still frosted TODAY (any order is fine)
      state.dailyCompletedArenas,
      shouldShowPipNudge({
        buildMode,
        focusMode: activeArena !== null,
        overlayOpen: activeArena !== null || activeModal !== null,
        cameraBusy: (gear !== 'gods-eye' && gear !== 'explore-3p') || engine.inFlight,
      }),
    );
  };

  const setFocusUiMode = (inFocus: boolean, overlayOpen: boolean = inFocus, sheetOpen = false) => {
    applyHubChromeState(appEl, [topBarEl, dockEl, bannerEl, pipNudge.el], { focus: inFocus, overlayOpen });
    appEl.classList.toggle('sheet-open', sheetOpen);
    engine.setFocusMode(inFocus);
    // Smart render-pause: behind any glass overlay the island freezes on one clean backdrop frame
    // (after any focusLandmark glide lands); it resumes live the moment the overlay closes
    engine.setOverlayPaused(overlayOpen);
    // 1-on-1 Focus Arenas: the OST cross-fades down to a whisper, then swells back on the Hub
    cozyOst.setDuck('focus', inFocus);
    refreshPipNudge();
  };

  /** Current Ghost Blueprint progress (null in Free Build). */
  const currentBlueprintProgress = () => blueprintProgress(state.buildPlan, state.placedBlocks);

  /** Out of blocks with a blueprint unfinished: a warm homework-fuel nudge toward the next station. */
  const currentFuelNudge = (): { text: string; arenaIndex: number | null } | null => {
    const bp = getBlueprint(state.buildPlan);
    const progress = currentBlueprintProgress();
    if (!bp || !progress || progress.complete || state.blockInventory > 0) return null;
    const next = firstUnfinishedArena(state.completedArenas);
    return next === null
      ? { text: `Need more blocks for ${bp.label}? Open the Sanctuary for a 20-Block Pack!`, arenaIndex: null }
      : { text: `Need more blocks for ${bp.label}? Beat ${STATION_NAMES[next]} for +25 blocks!`, arenaIndex: next };
  };

  const toggleMasterAudio = () => {
    const nextMute = !state.sfxMuted;
    commitState({ ...state, sfxMuted: nextMute });
    if (!nextMute) sfx.playTap();
  };

  const worldRewards = () => ({
    activePetId: state.activePetId,
    vaultClaimed: state.vaultClaimed,
    crownEquipped: state.crownEquipped,
    petHome: currentBlueprintProgress()?.complete ?? false,
    skyCrates: state.skyCrates,
    wardrobe: state.wardrobeEquipped,
    yardStations: getYardStations(state),
    wonders: state.unlockedWonders,
    eventOverlay: state.eventOverlay ?? cartridge.eventOverlay ?? 'classic',
    ring: weeklyRingView(),
    shopOwned: state.shopOwned,
    shopWorn: state.shopWorn,
  });

  /** v6 Weekly Ring view for the 3D world (all derived from the persisted state). */
  const weeklyRingView = (): WeeklyRingView => {
    const def = resolveWeeklyMonument(state);
    const stage = Math.max(0, Math.min(WEEKLY_MONUMENT_MAX_STAGE, state.weeklyMonumentStage));
    return {
      dailyCompletedArenas: state.dailyCompletedArenas,
      treasures: availableBiomeTreasures(state),
      crownChestReady: computeRingBridgeState(state.dailyCompletedArenas, state.dailyCrownClaimed).crownChestReady,
      monumentId: def.monumentId,
      monumentName: def.name,
      monumentStage: stage,
      stageLabel: stage === 0 ? def.teaser : def.stageLabels[stage],
      trophyClaimable: canClaimWeeklyTrophy(state),
      trophies: state.weeklyTrophies.map((t) => ({ monumentId: t.monumentId, plaque: trophyPlaque(t) })),
    };
  };

  /** Bridges, the Citadel Vault and the Golden Beacon follow TODAY's any-order clears. */
  const todaysArenas = () => state.dailyCompletedArenas;

  const revealVault = () => {
    const claimed = claimVault(state);
    if (!claimed.vaultClaimed) return;
    if (claimed !== state) {
      commitState(claimed);
      sfx.playCrownFinale();
      engine.triggerFireworks();
      // Station Pins hide while the reveal card is up and return on every close path (button or timer)
      showVaultReveal(stageEl, {
        onOpenChange: (open) => engine.setVaultRevealOpen(open),
        onTryBlocks: () => {
          if (!buildMode) toggleBuildMode();
        },
      });
    } else {
      sfx.playSparkle();
      toast('Frostcrystal Crown equipped · Your three Crown blocks are ready!', 'gold');
    }
  };

  const commitState = (next: UniverseState) => {
    state = saveUniverseState(next);
    if (crownLocked(selectedBuildSlot,state.vaultClaimed)) {
      selectedBuildSlot = 0;
      engine.setBuildTool(buildTool,selectedBuildSlot);
    }
    sfx.setMuted(state.sfxMuted);
    engine.syncProgress({
      ...worldRewards(),
      completedArenas: todaysArenas(),
      unlockedPets: state.unlockedPets,
      unlockedDecor: state.unlockedDecor,
      readyCheckDone: state.readyCheckDone,
      mosaicPixels: state.mosaicPixels,
      placedBlocks: state.placedBlocks,
    });
    // v6 Weekly Ring: today's Inner Spokes, the Citadel Vault (5/5 today), dormant/awakened stations,
    // Station Pins + Golden Beacon all follow the stations cleared TODAY, in any order
    engine.syncProgression(todaysArenas(), firstUnfinishedArena(todaysArenas()));
    engine.setBuildBlueprint(getBlueprint(state.buildPlan)?.slots ?? []);
    hud.render();
    refreshPipNudge();
  };

  const closeOverlay = (celebrateReturn = false) => {
    mountedArena?.destroy?.();
    mountedArena = null;
    mountedModalCleanup?.();
    mountedModalCleanup = null;
    activeArena = null;
    activeModal = null;
    overlayPanel.innerHTML = '';
    overlayBackdrop.hidden = true;
    overlayBackdrop.classList.remove('is-sheet', 'is-focus');
    setFocusUiMode(false);
    hud.render();
    if (returnFocus) {
      restoreFocusSelector(returnFocus.root, returnFocus.selector);
      returnFocus = null;
    }
    const earnedStars = pendingStarCelebrations;
    pendingStarCelebrations = [];
    if (earnedStars.length > 0) {
      // setFocusUiMode(false) above already resumed live rendering, so the lock-in animates on a live Hub:
      // camera glides to the bridge, a Star Shard snaps each new span solid, then it returns to the hero view
      for (const arenaIdx of earnedStars) engine.celebrateStarUnlock(arenaIdx);
    } else if (celebrateReturn) {
      engine.returnToHubView();
      engine.triggerFireworks();
      sfx.playFireworkPop();
    }
    if (pendingIslandBlocksToast > 0) {
      const gained = pendingIslandBlocksToast;
      pendingIslandBlocksToast = 0;
      toast(`+${gained} Blocks earned! Press B to build in the Meadow.`, 'gold');
    }
  };

  const exitBuildModeIfActive = () => {
    if (!buildMode) return;
    buildMode = false;
    engine.setBuildMode(false);
    refreshPipNudge();
  };

  const toggleBuildMode = () => {
    if (activeArena !== null || activeModal !== null) {
      closeOverlay(false);
    }
    if (engine.inFlight) return;
    buildMode = !buildMode;
    if (buildMode) {
      const next = enterBuilder(state);
      if (next !== state) { buildUndoStack = []; commitState(next); }
    }
    engine.setBuildMode(buildMode);
    hud.render();
    refreshPipNudge();
  };

  const openArena = (arenaIndex: number) => {
    if (engine.inFlight) return;
    rememberOpener();
    exitBuildModeIfActive();
    if (activeArena !== null || activeModal !== null) closeOverlay();
    sfx.playGlideIn();
    engine.focusLandmark(arenaIndex, () => mountArena(arenaIndex));
  };

  const mountArena = (arenaIndex: number) => {
    exitBuildModeIfActive();
    mountedArena?.destroy?.();
    mountedArena = null;
    mountedModalCleanup?.();
    mountedModalCleanup = null;
    activeModal = null;
    activeArena = arenaIndex;
    overlayPanel.innerHTML = '';
    overlayBackdrop.hidden = false;
    overlayBackdrop.classList.remove('is-sheet');
    overlayBackdrop.classList.add('is-focus');
    setFocusUiMode(true);

    const hostCtx: ArenaHostContext = {
      cartridge,
      getState: () => state,
      updateState: (updater) => commitState(updater(state)),
      awardGems: (_amount, reason, objective = reason) => {
        // v6 scarce economy: lesson objectives are still celebrated once per cartridge, but Gems
        // only come from the daily ring (station clears, Biome Treasures, the Daily Crown Chest)
        const next = awardHomeworkGems(state, LESSON_OBJECTIVE_GEMS, `arena-${arenaIndex}/${objective}`);
        if (next === state) return;
        commitState(next);
        toast(LESSON_OBJECTIVE_GEMS > 0 ? `+${LESSON_OBJECTIVE_GEMS} Gems — ${reason}` : `★ ${reason}`, 'sparkle');
      },
      awardBlocks: (amount, _reason) => {
        commitState({ ...state, blockInventory: state.blockInventory + amount });
        pendingIslandBlocksToast += amount;
      },
      toggleSfx: () => toggleMasterAudio(),
      completeReadyCheck: () => {
        const next = awardHomeworkGems(state, READY_CHECK_GEMS, 'arena-0/ready-check');
        if (next !== state) {
          toast(READY_CHECK_GEMS > 0 ? `+${READY_CHECK_GEMS} Gems · Ready Check` : 'Ready Check done! Clear any station to light its bridges.', 'gold');
        }
        commitState({ ...next, readyCheckDone: true });
        // Let the launchpad finish its input handler before unmounting.
        queueMicrotask(() => {
          if (activeArena !== 0) return;
          closeOverlay();
          sfx.playAuroraSwell();
          engine.igniteBeacon(() => {
            stageEl.classList.remove('flying');
            openArena(firstUnfinishedArena(todaysArenas()) ?? 1);
          });
          stageEl.classList.toggle('flying', engine.inFlight);
          refreshPipNudge();
        });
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
        engine.regrowResources();
        if (res.newlyAwarded) {
          const gemsEarned = res.state.gems - state.gems;
          pendingIslandBlocksToast += res.state.blockInventory - state.blockInventory;
          commitState(reclaimToyOccupiedBlocks(res.state));
          pendingStarCelebrations.push(idx);
          engine.triggerFireworks();
          if (gemsEarned > 0) toast(`+${gemsEarned} Gems · Station ${idx} cleared today!`, 'sparkle');
          if (res.state.dailyCompletedArenas.length >= 5) {
            sfx.playCrownFinale();
            toast('All 5 bridges glow today! North Crown Citadel is open — go open the Daily Crown Chest!', 'gold');
          } else {
            sfx.playStarFanfare();
            toast(`Island ${idx}'s bridges are glowing! A Biome Treasure is waiting there today.`, 'gold');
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
    focusOverlayPanel();
  };

  const openModalShell = (kind: 'quests' | 'shop' | 'chapters' | 'settings') => {
    rememberOpener();
    exitBuildModeIfActive();
    mountedArena?.destroy?.();
    mountedArena = null;
    mountedModalCleanup?.();
    mountedModalCleanup = null;
    activeArena = null;
    activeModal = kind;
    setFocusUiMode(false, true, kind === 'settings');
    overlayPanel.innerHTML = '';
    overlayBackdrop.hidden = false;
    overlayBackdrop.classList.remove('is-focus');
    overlayBackdrop.classList.toggle('is-sheet', kind === 'settings');
    focusOverlayPanel();
  };

  const openQuests = () => {
    openModalShell('quests');
    mountQuestDrawer(overlayPanel, {
      cartridge,
      getState: () => state,
      onSelectArena: (idx) => openArena(idx),
      onClose: () => closeOverlay(false),
    });
  };

  const openShop = () => {
    openModalShell('shop');
    mountSanctuaryShop(overlayPanel, {
      cartridge: CARTRIDGE_2026_12_14,
      getState: () => state,
      onBuyBlockPack: (cost, amount) => {
        if (state.gems < cost) return;
        commitState({
          ...state,
          gems: state.gems - cost,
          blockInventory: state.blockInventory + amount,
        });
        toast(`+${amount} Build Blocks added to your Terrace!`, 'gold');
      },
      onUnlockPet: (petId) => {
        const next = buySanctuaryPet(state, petId);
        if (next === state) return;
        commitState(next);
        engine.triggerFireworks();
        const spec = SANCTUARY_PETS.find((p) => p.id === petId);
        toast(`${spec?.name ?? petId} moved onto your 3D Island!`, 'gold');
      },
      onSelectActivePet: (petId) => {
        if (!state.unlockedPets.includes(petId)) return;
        commitState({ ...state, activePetId: petId });
        const spec = SANCTUARY_PETS.find((p) => p.id === petId);
        toast(`${spec?.name ?? petId} is now your active companion.`, 'sparkle');
      },
      onUnlockDecor: (decorId, cost) => {
        if (state.gems < cost || state.unlockedDecor.includes(decorId)) return;
        commitState({
          ...state,
          gems: state.gems - cost,
          unlockedDecor: [...state.unlockedDecor, decorId],
        });
        engine.triggerFireworks();
        const spec = CARTRIDGE_2026_12_14.decor.find((d) => d.id === decorId);
        toast(`${spec?.name ?? decorId} placed on your 3D Island!`, 'gold');
      },
      onBuyWonder: (id) => {
        const next = buySanctuaryWonder(state, id);
        if (next === state) return;
        commitState(next);
        toast(`${SANCTUARY_WONDERS.find(w => w.id === id)?.name} unlocked!`, 'gold');
      },
      onBuyPrismVault: () => {
        const next = buyPrismVault(state);
        if (next === state) return;
        commitState(next);
        toast(`+${PRISM_VAULT.blocks} Rare Blocks from the Grand Prism Vault!`, 'gold');
      },
      onToggleCrown: () => {
        if (!state.vaultClaimed) return;
        const wearing = !state.crownEquipped;
        commitState({ ...state, crownEquipped: wearing });
        toast(wearing ? 'Frostcrystal Crown on — sparkle on, Violet!' : 'Crown resting safely in the Vault.', 'sparkle');
      },
      onToggleWardrobe: (id: WardrobeId) => {
        const next = toggleWardrobe(state, id);
        if (next === state) return;
        commitState(next);
        const wearing = next.wardrobeEquipped.includes(id);
        toast(`${WARDROBE_LABELS[id]} ${wearing ? 'on — looking magical, Violet!' : 'tucked away in the wardrobe.'}`, 'sparkle');
      },
      // v6 expanded Sanctuary Shop: Mon–Thu saving goals (wearables, plaza decor, companions)
      onBuyCollectible: (id) => {
        const next = buyShopCollectible(state, id);
        if (next === state) return;
        commitState(next);
        engine.triggerFireworks();
        const item = SHOP_COLLECTIBLES.find((i) => i.id === id);
        const where = item?.kind === 'wearable' ? 'Violet is wearing it!' : item?.kind === 'companion' ? 'waiting by the plaza pet pads!' : 'placed on the Sanctuary lawn!';
        toast(`${item?.name ?? id} — ${where}`, 'gold');
      },
      onToggleShopWearable: (id) => {
        const next = toggleShopWearable(state, id);
        if (next === state) return;
        commitState(next);
        const item = SHOP_COLLECTIBLES.find((i) => i.id === id);
        toast(`${item?.name ?? id} ${next.shopWorn.includes(id) ? 'on — looking magical, Violet!' : 'tucked away.'}`, 'sparkle');
      },
      onClose: () => closeOverlay(false),
    });
  };

  const openChapters = () => {
    openModalShell('chapters');
    mountChaptersDrawer(overlayPanel, {
      getState: () => state,
      onSelectChapter: (weekId) => {
        cartridge = getActiveCartridge(weekId);
        voiceEngine.setCartridgeManifest(cartridge.weekId, cartridge.voiceManifest);
        if (printRoot) renderPrintMats(printRoot, cartridge);
        if (state.weekId !== cartridge.weekId) {
          commitState(migrateStateToActiveWeek(state, cartridge.weekId));
        } else {
          hud.render();
        }
        toast(`Chapter ${cartridge.chapterNumber}: ${cartridge.chapterTitle} active.`, 'gold');
      },
      onClose: () => closeOverlay(false),
    });
  };

  const openSettings = (initialTab: ParentHubTab = 'coach') => {
    openModalShell('settings');
    const handle = mountParentHub(overlayPanel, {
      initialTab,
      cartridge,
      getState: () => state,
      getResolvedTier: () => engine.getTelemetry().tier,
      getGpuInfo: () => engine.getGpuInfo(),
      onToggleSignOff: (day: SignOffDay) => {
        commitState({
          ...state,
          signOffs: { ...state.signOffs, [day]: !state.signOffs[day] },
        });
      },
      onChangeQualityTier: (tier: QualityTierSetting) => {
        commitState({ ...state, qualityTier: tier });
        engine.setQualityTier(tier);
        toast(`Graphics tier: ${engine.getTelemetry().tier}`, 'sparkle');
      },
      onChangeRenderDistance: (distance: RenderDistanceSetting) => {
        commitState({ ...state, renderDistance: distance });
        engine.setRenderDistance(distance);
        const label = distance === 4 ? 'Near · 4×' : distance === 8 ? 'Mid · 8×' : 'Far · 16×';
        toast(`Explore view distance: ${label}`, 'sparkle');
      },
      onChangeSkyMood: (mood: SkyMood) => {
        commitState(applySkyMood(state, mood));
        engine.setSkyMood(mood);
        cozyOst.setMode(state.skyMode === 'aurora' ? 'aurora' : 'day');
        toast(`Sky Mood: ${SKY_MOOD_LABELS[mood]}`, 'sparkle');
      },
      onChangeEventOverlay: (eventOverlay) => {
        commitState({ ...state, eventOverlay });
      },
      onToggleSfx: () => toggleMasterAudio(),
      getAudioPrefs: () => audioCore.getPrefs(),
      onToggleMusic: () => {
        const next = audioCore.setPrefs({ music: !audioCore.getPrefs().music });
        toast(next.music ? 'Cozy music on.' : 'Music off — sound effects stay on.', 'sparkle');
      },
      onToggleSfxChannel: () => {
        const next = audioCore.setPrefs({ sfx: !audioCore.getPrefs().sfx });
        if (next.sfx) sfx.playTap();
      },
      onClearCoachRadar: () => {
        commitState({ ...state, coachRadar: createEmptyCoachRadar() });
        toast('Coach Radar cleared.', 'sparkle');
      },
      onResetDaily: () => {
        // `Start Next Day (Re-Lock Bridges)`: re-frosts the ring + respawns Biome Treasures
        commitState(applyStartNextDay(state));
        toast('New day! Bridges re-frosted & Biome Treasures respawned (Monument, Gems & Trophies kept).', 'gold');
      },
      onFullWeeklyReset: () => {
        // `Start New Week (Reset Monument Board)`
        commitState(applyStartNewWeek(state, cartridge.weekId));
        toast('New week! Monument plinth re-planted (Trophies, Gems, Pets & Builds kept safe).', 'gold');
      },
      getMonumentChoice: () => state.weeklyMonumentId,
      onSelectMonument: (id) => {
        commitState(setWeeklyMonument(state, id));
        toast(`Weekly Monument: ${resolveWeeklyMonument(state).name}`, 'sparkle');
      },
      onResetAdventure: () => {
        buildUndoStack = [];
        pendingStarCelebrations.length = 0;
        pendingIslandBlocksToast = 0;
        engine.clearAdventureEffects();
        commitState(resetAdventure(state));
        toast('Fresh adventure started with Pip and 40 Gems.', 'gold');
      },
      onApplyImportedState: (next) => {
        // Same rules as a boot: an older backup is rolled to today (bridges re-frosted, unopened
        // Crown Chest gone) before it touches the world, then lined up with the active cartridge
        const aligned = alignRestoredState(next, cartridge.weekId);
        commitState(aligned);
        engine.setSkyMood(aligned.skyMood);
        engine.setSkyMode(aligned.skyMode);
        cozyOst.setMode(aligned.skyMode === 'aurora' ? 'aurora' : 'day');
        engine.setQualityTier(aligned.qualityTier);
        engine.setRenderDistance(aligned.renderDistance);
        toast('Sanctuary backup restored cleanly.', 'gold');
      },
      onPrintMats: () => {
        if (printRoot) renderPrintMats(printRoot, cartridge);
        window.print();
      },
      onClose: () => closeOverlay(false),
    });
    mountedModalCleanup = () => handle.destroy();
  };

  overlayBackdrop.addEventListener('click', (e) => {
    if (e.target === overlayBackdrop && activeModal !== null) {
      closeOverlay(false);
    }
  });

  // Escape dismisses the calm drawers (Quests, Sanctuary, Chapters, Settings).
  // Arena Focus Studios keep their own Escape behaviour and only close via [<- Sanctuary].
  window.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || activeModal === null || e.defaultPrevented) return;
    e.preventDefault();
    closeOverlay(false);
  });

  // Boot adaptive 3-tier VoxelEngine with integrated Builder’s Meadow
  const engine = new VoxelEngine(
    canvasHostEl,
    {
      onHome: () => sfx.playHomeWarp(),
      onGateWait: () => sfx.playGateWait(),
      onStuck: stuck => hud.setStuck(stuck),
      onGear: (next) => {
        gear = next;
        stageEl.classList.toggle('flying', engine.inFlight || next.startsWith('swoop'));
        hud.render();
        refreshPipNudge();
      },
      onFootstep: (type,hz) => type === 'star_bounce' ? sfx.playSoftBoing() : sfx.playChimeNote(hz),
      onPickaxe: hit => sfx.playPickaxe(hit),
      // v3.0 Pillar 3 — Sky-Crates: every hit chimes; the shatter banks the reward in one commit
      onCrateHit: hit => sfx.playSkyCrate(hit),
      onSmashCrate: (arena) => {
        const result = smashSkyCrate(state, arena);
        if (!result.smashed) return;
        commitState(result.state);
        if (result.unlocked) {
          sfx.playWardrobeUnlock();
          toast(`Unlocked: ${WARDROBE_LABELS[result.unlocked]}!`, 'gold');
        }
        toast(`Sky-Crate smashed  ·  ${result.gems ? `+${result.gems} Gems  ·  ` : ''}+${result.blocks} Blocks`, 'sparkle');
      },
      onHearth: () => sfx.playHearth(),
      onCollect: ({ blocks, gems }) => {
        const next = collectHarvest(state, blocks, gems);
        const payout = next.gems - state.gems;
        commitState(next);
        toast(`+${blocks.length} Blocks${payout ? '  ·  +' + payout + ' Gems' : ''}`, 'gold');
      },
      onGlideStart: () => sfx.playCrystalGlideStart(),
      onGlideLand: () => sfx.playSoftLanding(),
      // v5.0 Phase 1 — biome toys chime as Violet plays on them; a sealed Bridge Gate answers softly
      onPlayground: (kind, _zoneId, note) => {
        if (kind === 'ring') sfx.playSkyRingHarp(note);
        else if (kind === 'piano') sfx.playBananaPiano(note);
        else if (kind === 'geyser') sfx.playGeyserWhoosh(true);
        else if (kind === 'bounce') sfx.playBouncePad(note);
        else if (kind === 'ice') sfx.playIceSkate();
        else if (kind === 'bell') {
          sfx.playParadeBell();
          toast('Pet Zoomie Parade! Everybody hop!', 'sparkle');
        } else sfx.playFireflyCatch();
      },
      onGateBump: (station, biomeName) => {
        sfx.playWindBarrier();
        toast(`A frost gate guards ${biomeName} today. Clear Station ${station} (any order!) to open its bridges.`, 'sparkle');
      },
      // v6 Weekly Ring — Biome Treasures, the Monument plinth, Trophy Walk pedestals, Shop companions
      onClaimBiomeTreasure: (island) => {
        const res = claimBiomeTreasure(state, island);
        if (!res.claimed) return;
        commitState(res.state);
        sfx.playSparkle();
        toast(res.gems ? `Biome Treasure!  ·  +${res.gems} Gems  ·  +${res.blocks} Blocks` : 'Biome Treasure sparkles! (Already collected today)', 'gold');
      },
      onTapMonument: () => {
        const res = claimWeeklyTrophy(state, getLocalDateString());
        const def = resolveWeeklyMonument(state);
        if (res.claimed && res.trophy) {
          commitState(res.state);
          sfx.playCrownFinale();
          engine.triggerFireworks();
          toast(`Weekly Trophy earned! ${trophyPlaque(res.trophy)}`, 'gold');
          return;
        }
        sfx.playSparkle();
        const stage = state.weeklyMonumentStage;
        toast(stage >= WEEKLY_MONUMENT_MAX_STAGE
          ? `${def.name} · Thursday Finale complete!`
          : `${def.name} · ${stage}/4 Day Charges · Open the Daily Crown Chest on Island #6 to grow it!`, 'sparkle');
      },
      onTapTrophy: (_index, plaque) => {
        sfx.playSparkle();
        toast(plaque, 'gold');
      },
      onTapCompanion: (id) => {
        sfx.playPetChirp();
        const item = SHOP_COLLECTIBLES.find((i) => i.id === id);
        toast(`${item?.name ?? id} did a happy cheer-bounce!`, 'sparkle');
      },
      onSelectLandmark: (arenaIdx) => openArena(arenaIdx),
      onTapPet: (petId, petName) => {
        sfx.playPetChirp(petId);
        toast(`${petName} chirped happily and did a snow-hop!`, 'sparkle');
      },
      // v5.2 — choppable decor: a rising wood-chop per swing (the "+N Blocks" toast rides onCollect)
      onChop: (kind, hit, broke) => sfx.playChop(kind, hit, broke),
      // v5.2 — walk-in interiors: a soft door chime + the room's name, then each prop's own voice
      onInterior: (zone) => {
        if (!zone) return;
        sfx.playDoorChime();
        toast(zone.name, 'sparkle');
      },
      onInteriorProp: (propId, _zoneId, label) => {
        sfx.playInteriorProp(propId);
        toast(INTERIOR_PROP_TOASTS[propId] ?? label, 'sparkle');
      },
      onPlayToy: (kind) => {
        if (kind === 'fountain') sfx.playFountainSplash();
        else if (kind === 'snowmen') sfx.playSnowmanHatTip();
        else if (kind === 'cocoa') sfx.playCocoaBubble();
        else if (kind === 'mailbox') sfx.playMailboxDing();
      },
      onBridgeSpanLockIn: (_arenaIdx, builtCount) => {
        sfx.playBeaconIgnite(); // rising five-note chime as the span snaps solid
        toast(
          builtCount >= 5
            ? 'Bridge complete! The Crown Vault is open!'
            : `Bridge span locked in! ${builtCount} of 5 built.`,
          'gold',
        );
      },
      onVaultOpened: () => sfx.playSparkle(),
      onTapVault: (unlocked, builtCount) => {
        if (unlocked) {
          // v6: 5/5 today opens Island #6's Daily Crown Chest (+1 Weekly Monument Day Charge)
          const chest = claimDailyCrownChest(state);
          if (chest.claimed) {
            commitState(chest.state);
            engine.triggerFireworks();
            const name = resolveWeeklyMonument(state).name;
            toast(`Daily Crown Chest!${chest.gems ? `  ·  +${chest.gems} Gems` : ''}  ·  ${name} Day ${chest.stage}/4`, 'gold');
            if (chest.finale) toast(`Thursday Finale! The ${name} is blazing — claim this week's Trophy at the plinth!`, 'gold');
            if (state.vaultClaimed) return; // the permanent Crown is already Violet's: no extra reveal
          }
          revealVault();
        } else {
          sfx.playTap();
          const left = 5 - builtCount;
          toast(`Earn ${left} more Star${left === 1 ? '' : 's'} to finish the bridge and open the Crown Vault.`, 'sparkle');
        }
      },
      onToggleBuildMode: () => toggleBuildMode(),
      onBuildSelectSlot: (slotIndex) => {
        if (!BUILD_PALETTE[slotIndex] || crownLocked(slotIndex,state.vaultClaimed)) return;
        selectedBuildSlot = slotIndex;
        buildTool = 'place';
        engine.setBuildTool('place',slotIndex);
        sfx.playTap();
        hud.render();
      },
      onBuildPlace: (pos) => {
        const spec = BUILD_PALETTE[selectedBuildSlot] ?? BUILD_PALETTE[0];
        // Ghost Blueprint snap: a block placed into a glowing slot adopts the blueprint's colour
        const { type } = resolvePlacementType(state.buildPlan, pos, spec.id);
        const res = placeBuildBlock(state, { ...pos, type, grid: 'meadow' }, buildUndoStack);
        if (!res.ok) {
          sfx.playRewindShield();
          const fuel = currentFuelNudge();
          if (fuel) toast(fuel.text, 'sparkle');
          else if (res.reason) toast(res.reason, 'warn');
          return;
        }
        buildUndoStack = res.undoStack;
        if (type === 'chime_note') sfx.playChimeNote(chimePitch(pos.x,pos.z));
        else sfx.playBlockPlace(type);
        const outcome = evaluateBlueprintPlacement(
          state.buildPlan,
          state.placedBlocks,
          res.state.placedBlocks,
          pos,
          state.blueprintsCompleted,
        );
        let next = res.state;
        const bp = getBlueprint(state.buildPlan);
        if (outcome.awardBonus && bp) {
          next = {
            ...next,
            gems: next.gems + BLUEPRINT_GEM_BONUS,
            blueprintsCompleted: [...next.blueprintsCompleted, bp.id],
          };
        }
        commitState(next);
        if (outcome.snapped) {
          const p = outcome.progress;
          sfx.playBlueprintSnap(p ? p.filled / p.total : 0);
          engine.celebrateBuildSnap(pos, outcome.justCompleted);
        }
        if (outcome.justCompleted && bp) {
          sfx.playBlueprintComplete();
          toast(
            outcome.awardBonus
              ? `${bp.label} complete! +${BLUEPRINT_GEM_BONUS} Gem Builder Bonus & a new badge!`
              : `${bp.label} built again — beautiful!`,
            'gold',
          );
        }
      },
      onBuildMine: (pos) => {
        const res = mineBuildBlock(state, pos, buildUndoStack);
        if (!res.ok) return;
        buildUndoStack = res.undoStack;
        sfx.playBlockMine();
        commitState(res.state);
      },
      onBuildUndo: () => {
        const res = undoLastBuildAction(state, buildUndoStack);
        if (!res.ok) return;
        buildUndoStack = res.undoStack;
        sfx.playBlockUndo();
        commitState(res.state);
      },
    },
    {
      ...worldRewards(),
      qualityTier: state.qualityTier,
      renderDistance: state.renderDistance,
      skyMode: state.skyMode,
      skyMood: state.skyMood,
      completedArenas: todaysArenas(),
      unlockedPets: state.unlockedPets,
      unlockedDecor: state.unlockedDecor,
      readyCheckDone: state.readyCheckDone,
      mosaicPixels: state.mosaicPixels,
      placedBlocks: state.placedBlocks,
    },
  );
  gear = engine.getTelemetry().gear;

  // Boot flattened visionOS Floating Glass HUD & 4-Action Dock / Build Hotbar
  const hud = new TopHudController(
    { topBarEl, dockEl, bannerEl },
    {
      getCartridge: () => cartridge,
      getState: () => state,
      getGear: () => engine.getTelemetry().tier === '2d-safe' ? null : gear,
      onHome: () => engine.warpHome(),
      onExplore: () => engine.toggleExplore(),
      onPerspective: () => engine.togglePerspective(),
      getBuildState: () => ({
        active: buildMode,
        selectedSlot: selectedBuildSlot,
        tool: buildTool,
        canUndo: buildUndoStack.length > 0,
        placedCount: state.placedBlocks.length,
        plan: state.buildPlan,
        planProgress: currentBlueprintProgress(),
        completedPlans: state.blueprintsCompleted,
        fuelNudge: currentFuelNudge(),
      }),
      onToggleSky: () => {
        // Flipping Day / Aurora by hand releases any pinned Sky Mood back to Auto · Progress
        const nextSky = state.skyMode === 'aurora' ? 'day' : 'aurora';
        commitState(toggleSkyMode(state));
        engine.setSkyMood('auto');
        engine.setSkyMode(nextSky);
        cozyOst.setMode(nextSky === 'aurora' ? 'aurora' : 'day');
      },
      onToggleSfx: () => toggleMasterAudio(),
      onOpenQuests: () => openQuests(),
      onToggleBuild: () => toggleBuildMode(),
      onSelectBuildSlot: (slotIndex) => {
        selectedBuildSlot = slotIndex;
        buildTool = 'place';
        engine.setBuildTool('place',slotIndex);
        hud.render();
      },
      onSetBuildTool: (tool) => {
        buildTool = tool;
        engine.setBuildTool(tool);
        hud.render();
      },
      onUndoBuild: () => {
        const res = undoLastBuildAction(state, buildUndoStack);
        if (!res.ok) return;
        buildUndoStack = res.undoStack;
        sfx.playBlockUndo();
        commitState(res.state);
      },
      onSelectBuildPlan: (plan) => {
        if (plan === state.buildPlan) return;
        buildUndoStack = [];
        commitState(switchDeck(state, plan));
        const bp = getBlueprint(plan);
        if (bp) {
          const p = currentBlueprintProgress();
          toast(`${bp.label}: fill the glowing ghost blocks (${p?.filled ?? 0} / ${p?.total ?? bp.slots.length}).`, 'sparkle');
        }
      },
      onFuelNudge: () => {
        const fuel = currentFuelNudge();
        if (!fuel) return;
        if (fuel.arenaIndex !== null) openArena(fuel.arenaIndex);
        else openShop();
      },
      onClearBuild: () => {
        const res = clearAllBuildBlocks(state, buildUndoStack);
        if (!res.ok) return;
        buildUndoStack = res.undoStack;
        sfx.playBlockMine();
        commitState(res.state);
        toast('Meadow cleared — all blocks refunded!', 'gold');
      },
      onOpenShop: () => openShop(),
      onOpenChapters: () => openChapters(),
      onOpenSettings: () => openSettings('coach'),
    },
  );

  engine.setBuildBlueprint(getBlueprint(state.buildPlan)?.slots ?? []);
  refreshPipNudge();

  const readVioletSnapshot = (): VioletQaSnapshot => {
    const tel = engine.getTelemetry();
    return Object.freeze({
      gear: tel.gear,
      violet: tel.violet,
      vaultClaimed: state.vaultClaimed,
      petHome: tel.petHome,
      tier: tel.tier,
      skyMode: tel.skyMode,
      skyMood: state.skyMood,
      skyCrates: Object.freeze(engine.getSkyCrates()),
      wardrobeUnlocked: Object.freeze([...state.wardrobeUnlocked]),
      wardrobeEquipped: Object.freeze([...state.wardrobeEquipped]),
      nextWardrobeUnlock: nextWardrobeUnlock(state),
      renderDistance: tel.renderDistance,
      totalChunks: tel.totalChunks,
      visibleChunks: tel.visibleChunks,
      cameraFov: tel.cameraFov,
      activeArena,
      focusMode: activeArena !== null,
      buildMode,
      readyCheckDone: state.readyCheckDone,
      gems: state.gems,
      stars: state.completedArenas.length,
      blockInventory: state.blockInventory,
      placedBlocksCount: state.placedBlocks.length,
      lastActiveDate: state.lastActiveDate,
      unlockedPets: Object.freeze([...state.unlockedPets]),
      unlockedDecor: Object.freeze([...state.unlockedDecor]),
      unlockedWonders: Object.freeze([...state.unlockedWonders]),
      eventOverlay: state.eventOverlay ?? cartridge.eventOverlay ?? 'classic',
      weekId: state.weekId,
      instanceCount: tel.instanceCount,
      heroCount: tel.heroCount,
      microCount: tel.microCount,
      batchCount: tel.batchCount,
      audioFallbackReady: voiceEngine.isAudioFallbackReady(),
      weeklyRing: Object.freeze({
        dailyCompletedArenas: Object.freeze([...state.dailyCompletedArenas]),
        dailyCrownClaimed: state.dailyCrownClaimed,
        dailyBiomeTreasuresClaimed: Object.freeze([...state.dailyBiomeTreasuresClaimed]),
        monumentId: resolveWeeklyMonument(state).monumentId,
        monumentStage: state.weeklyMonumentStage,
        weeklyTrophyClaimed: state.weeklyTrophyClaimed,
        weeklyTrophies: state.weeklyTrophies.length,
        shopOwned: Object.freeze([...state.shopOwned]),
        shopWorn: Object.freeze([...state.shopWorn]),
      }),
    });
  };

  // v6 Weekly Ring auto-rollover: a tab left open overnight re-frosts the bridges on the next visit
  const rollIntoToday = () => {
    if (document.visibilityState === 'hidden') return;
    const today = getLocalDateString();
    if (state.lastActiveDate !== today) commitState(applyCalendarDayRollover(state, today));
  };
  document.addEventListener('visibilitychange', rollIntoToday);
  window.addEventListener('focus', rollIntoToday);

  // QA telemetry hooks are read-only (NO cheat methods). v3.0 Pillar 3 adds one demo action,
  // `whackSkyCrate`: a single real pickaxe swing at a crate that is already waiting. It runs the
  // player's own code path and cannot mint a crate, a Gem or a cosmetic — a station must still be
  // completed to earn the crate, and it still takes every hit to break it.
  window.__VIOLET_QA__ = Object.freeze({
    getState: readVioletSnapshot,
    getSkyCrates: () => Object.freeze(engine.getSkyCrates()),
    whackSkyCrate: (arena?: number) => engine.whackSkyCrate(arena),
    getWorld: () => Object.freeze(engine.getMegaWorldQa()),
    getWeeklyRing: () => Object.freeze(engine.getWeeklyRingQa()),
  });

  window.__KRUNKED_QA__ = Object.freeze({
    getState: (): KrunkedQaSnapshot => {
      const base = readVioletSnapshot();
      const tel = engine.getTelemetry();
      const scene = engine.getQaSceneSnapshot();
      const mode: KrunkedQaSnapshot['mode'] =
        activeArena !== null ? 'arena' : activeModal !== null ? 'modal' : buildMode ? 'build' : 'hub';
      const screen =
        activeArena !== null
          ? `arena-${activeArena}`
          : activeModal !== null
            ? activeModal
            : buildMode
              ? 'build'
              : 'hub';
      const prefs = audioCore.getPrefs();
      const buttons = Array.from(document.querySelectorAll<HTMLButtonElement>('button:not([disabled])'))
        .filter((b) => b.offsetParent !== null)
        .slice(0, 32)
        .map((b) => b.dataset.action || b.dataset.focusStep || b.textContent?.trim().slice(0, 24) || 'btn');
      const remainingArenas = [1, 2, 3, 4, 5].filter((i) => !state.completedArenas.includes(i));
      return Object.freeze({
        ...base,
        mode,
        screen,
        godMode: false as const,
        player: Object.freeze({
          x: scene.camera.x,
          y: scene.camera.z,
          hp: 100,
          maxHp: 100,
          aim: 0,
          level: state.completedArenas.length,
        }),
        activeModal,
        activePetId: state.activePetId,
        completedArenas: Object.freeze([...state.completedArenas]),
        completedChapters: Object.freeze([...state.completedChapters]),
        chapterTrophies: Object.freeze([...state.chapterTrophies]),
        streak: state.streak,
        pointLightCount: tel.pointLightCount,
        patrolVerified: tel.patrolVerified,
        pointerLocked: tel.pointerLocked,
        interior: tel.interior,
        audio: Object.freeze({
          unlocked: audioCore.isUnlocked(),
          hasContext: audioCore.hasContext(),
          masterMuted: audioCore.isMasterMuted(),
          musicPref: prefs.music,
          sfxPref: prefs.sfx,
          ostDucked: cozyOst.isDucked(),
          ostDuckReasons: Object.freeze(cozyOst.getDuckReasons()),
          ostLevel: audioCore.getMusicLevel(),
          ostScheduling: cozyOst.isScheduling(),
        }),
        voice: voiceEngine.getDiagnostics(),
        coachRadar: Object.freeze({
          spellingSlipCount: state.coachRadar.spellingSlips.reduce((s, r) => s + r.count, 0),
          cVsKSlipCount: state.coachRadar.spellingSlips.filter((r) => r.cVsKSlip).length,
          mathFactSlipCount: state.coachRadar.mathFactSlips.reduce((s, r) => s + r.count, 0),
          coinOrderSlips: state.coachRadar.coinOrderSlips,
          coinTotalSlips: state.coachRadar.coinTotalSlips,
          clockErrorCount: state.coachRadar.clockErrors.reduce((s, r) => s + r.count, 0),
          expandedFormSlips: state.coachRadar.expandedFormSlips,
        }),
        scene,
        blueprint: Object.freeze({
          plan: state.buildPlan,
          filled: currentBlueprintProgress()?.filled ?? 0,
          total: currentBlueprintProgress()?.total ?? 0,
          completed: Object.freeze([...state.blueprintsCompleted]),
          fuelNudge: currentFuelNudge()?.text ?? null,
        }),
        pipNudge: Object.freeze({
          visible: !pipNudge.el.hidden,
          text: pipNudge.el.textContent?.replace(/\s+/g, ' ').trim() ?? '',
          arenaIndex: pipNudge.getModel().arenaIndex,
        }),
        objectives: Object.freeze(
          remainingArenas.length === 0
            ? ['Frostcrystal Crown Ignited']
            : remainingArenas.map((i) => `Earn Arena ${i} Star`),
        ),
        interactiveButtons: Object.freeze(buttons),
      });
    },
  });
}

bootUniverse();
