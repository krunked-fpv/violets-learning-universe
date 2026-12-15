import { CARTRIDGE_2026_12_14 } from './2026-12-14';
import { CHAPTER_REGISTRY, getChapterEntry, getPlayableChapters, type ChapterRegistryEntry } from './registry';
import type { WeeklyCartridge } from './types';

export { CHAPTER_REGISTRY, getChapterEntry, getPlayableChapters, type ChapterRegistryEntry };

export const CARTRIDGES: Record<string, WeeklyCartridge> = Object.fromEntries(
  CHAPTER_REGISTRY.filter((e): e is ChapterRegistryEntry & { cartridge: WeeklyCartridge } =>
    Boolean(e.cartridge),
  ).map((e) => [e.weekId, e.cartridge]),
);

export const ACTIVE_WEEK_ID = CARTRIDGE_2026_12_14.weekId;

export function getActiveCartridge(weekId = ACTIVE_WEEK_ID): WeeklyCartridge {
  return CARTRIDGES[weekId] ?? CARTRIDGES[ACTIVE_WEEK_ID] ?? CARTRIDGE_2026_12_14;
}
