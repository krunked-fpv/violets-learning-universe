import { CARTRIDGE_2026_12_14 } from './2026-12-14';
import type { WeeklyCartridge } from './types';

export interface ChapterRegistryEntry {
  weekId: string;
  chapterNumber: number;
  chapterTitle: string;
  dateRange: string;
  themeAccent: string;
  rewardPetId: string;
  rewardTrophyName: string;
  skills: string[];
  status: 'active' | 'coming-soon';
  previewNote?: string;
  cartridge?: WeeklyCartridge;
}

export const CHAPTER_REGISTRY: readonly ChapterRegistryEntry[] = [
  {
    weekId: CARTRIDGE_2026_12_14.weekId,
    chapterNumber: CARTRIDGE_2026_12_14.chapterNumber,
    chapterTitle: CARTRIDGE_2026_12_14.chapterTitle,
    dateRange: CARTRIDGE_2026_12_14.dateRange,
    themeAccent: CARTRIDGE_2026_12_14.themeAccent,
    rewardPetId: CARTRIDGE_2026_12_14.rewardPetId,
    rewardTrophyName: CARTRIDGE_2026_12_14.rewardTrophyName,
    skills: [
      '/aw/ Spelling',
      'Time & Coins',
      '+6 & Expanded Math',
      'Insects & Grammar',
      'Kids Excel & Writing',
    ],
    status: 'active',
    cartridge: CARTRIDGE_2026_12_14,
  },
  {
    weekId: '2027-01-04',
    chapterNumber: 2,
    chapterTitle: 'Starlight Crystal Studio',
    dateRange: 'Jan 4 – Jan 8',
    themeAccent: '#38bdf8',
    rewardPetId: 'sparkle',
    rewardTrophyName: 'Starlight Prism',
    skills: [
      'New Word Patterns',
      'Two-Digit Subtraction',
      'Story Retell & Reading',
      'New Island Blocks',
    ],
    status: 'coming-soon',
    previewNote: 'Unlocks after Winter Break — all your Pets, Gems, and 3D Builds come with you!',
  },
];

export function getPlayableChapters(): ChapterRegistryEntry[] {
  return CHAPTER_REGISTRY.filter((entry) => entry.status === 'active' && Boolean(entry.cartridge));
}

export function getChapterEntry(weekId: string): ChapterRegistryEntry | undefined {
  return CHAPTER_REGISTRY.find((entry) => entry.weekId === weekId);
}
