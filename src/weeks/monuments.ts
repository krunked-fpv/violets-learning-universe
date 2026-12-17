import type { MonumentId, WeeklyMonumentDef } from './types';

/**
 * Weekly Monument library (data only — the voxel sculpts live in world/weeklyMonuments.ts).
 * A cartridge names one of these as its default; the Parent Hub switcher can preview any of them.
 */
export const MONUMENT_LIBRARY: Readonly<Record<MonumentId, WeeklyMonumentDef>> = {
  'frostcrystal-heart-tree': {
    monumentId: 'frostcrystal-heart-tree',
    name: 'Frostcrystal Heart-Tree',
    teaser: 'A glowing crystal seed waits on the plinth. What will it grow into?',
    stageLabels: [
      'Crystal Seed',
      'Amethyst Roots',
      'Frosted Branches',
      'Lavender-Ice Canopy',
      'Thursday Finale · Aurora Heart-Tree',
    ],
    trophyName: 'Frostcrystal Heart-Tree',
    plazaMood: {
      label: 'Prismatic Aurora',
      glow: 0xc084fc,
      sparkles: [0xf0abfc, 0x7dd3fc, 0xfde68a, 0xf472b6, 0xa7f3d0],
    },
  },
  'glitter-snowman': {
    monumentId: 'glitter-snowman',
    name: 'Giant Glitter Snowman',
    teaser: 'A snow shovel and two coal buttons... someone is about to be built!',
    stageLabels: [
      'Shovel & Coal Clue',
      'Packed Snowball Base',
      'Torso & Berry Scarf',
      'Smiling Head & Twig Arms',
      'Thursday Finale · Top-Hat Glitter Snowman',
    ],
    trophyName: 'Giant Glitter Snowman',
    plazaMood: {
      label: 'Snow-Sparkle Glow',
      glow: 0x93c5fd,
      sparkles: [0xffffff, 0xdbeafe, 0xc4b5fd, 0xf9a8d4, 0xfde68a],
    },
  },
};

export const DEFAULT_MONUMENT_ID: MonumentId = 'frostcrystal-heart-tree';

export function getMonumentDef(id: MonumentId): WeeklyMonumentDef {
  return MONUMENT_LIBRARY[id] ?? MONUMENT_LIBRARY[DEFAULT_MONUMENT_ID];
}
