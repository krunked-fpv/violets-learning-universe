import { CARTRIDGE_2026_12_14 } from './2026-12-14';
import type { WeeklyCartridge } from './types';

export const CARTRIDGES: Record<string, WeeklyCartridge> = {
  [CARTRIDGE_2026_12_14.weekId]: CARTRIDGE_2026_12_14,
};

export const ACTIVE_WEEK_ID = CARTRIDGE_2026_12_14.weekId;

export function getActiveCartridge(weekId = ACTIVE_WEEK_ID): WeeklyCartridge {
  return CARTRIDGES[weekId] ?? CARTRIDGES[ACTIVE_WEEK_ID] ?? CARTRIDGE_2026_12_14;
}
