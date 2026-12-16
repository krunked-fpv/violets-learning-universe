import type { WeeklyCartridge } from '../weeks/types';
import type { UniverseState } from '../state/storage';

export interface CompleteArenaResult {
  eligible: boolean;
  newlyAwarded: boolean;
  missingStages: string[];
}

export interface ArenaHostContext {
  cartridge: WeeklyCartridge;
  getState: () => UniverseState;
  updateState: (updater: (prev: UniverseState) => UniverseState) => void;
  awardGems: (amount: number, reason: string, objective?: string) => void;
  awardBlocks: (amount: number, reason: string) => void;
  toggleSfx: () => void;
  completeArena: (arenaIndex: number) => CompleteArenaResult;
  completeReadyCheck: () => void;
  updateMosaic: (pixels: string) => void;
  closeArena: () => void;
  openArena: (arenaIndex: number) => void;
  toast: (message: string, tone?: 'sparkle' | 'warn' | 'gold') => void;
}

export interface MountedArena {
  destroy?: () => void;
}
