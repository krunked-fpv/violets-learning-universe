/**
 * Apple SF-Symbols-inspired Inline SVG Icon System
 * Uniform 1.75px stroke, rounded caps & joins, zero raw OS emoji chrome.
 */

export type IconName =
  | 'gem'
  | 'star'
  | 'starFilled'
  | 'sun'
  | 'moon'
  | 'settings'
  | 'play'
  | 'pause'
  | 'cube'
  | 'paw'
  | 'layers'
  | 'volume'
  | 'volumeOff'
  | 'back'
  | 'check'
  | 'lock'
  | 'sparkle'
  | 'clock'
  | 'anvil'
  | 'pickaxe'
  | 'bug'
  | 'book'
  | 'undo'
  | 'trash'
  | 'print'
  | 'shield'
  | 'mic'
  | 'palette'
  | 'coins'
  | 'download'
  | 'upload'
  | 'close'
  | 'chevronRight'
  | 'trophy'
  | 'heart'
  | 'snowflake'
  | 'crown'
  | 'refresh'
  | 'home'
  | 'eye'
  | 'hammer'
  | 'compass'
  | 'feather'
  | 'calendar'
  | 'flame'
  | 'backpack'
  | 'monitor'
  | 'delete';

const PATHS: Record<IconName, string> = {
  gem: '<path d="M6 3h12l4 6-10 12L2 9l4-6z"/><path d="M2 9h20"/><path d="M12 21L8.5 9 10 3"/><path d="M12 21l3.5-12L14 3"/>',
  star: '<path d="M12 2.75l2.85 5.78 6.38.93-4.62 4.5 1.09 6.36L12 17.32l-5.7 3 1.09-6.36-4.62-4.5 6.38-.93L12 2.75z"/>',
  starFilled:
    '<path fill="currentColor" d="M12 2.75l2.85 5.78 6.38.93-4.62 4.5 1.09 6.36L12 17.32l-5.7 3 1.09-6.36-4.62-4.5 6.38-.93L12 2.75z"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2.2M12 19.3v2.2M4.93 4.93l1.56 1.56M17.51 17.51l1.56 1.56M2.5 12h2.2M19.3 12h2.2M4.93 19.07l1.56-1.56M17.51 6.49l1.56-1.56"/>',
  moon: '<path d="M20.2 14.4A8.5 8.5 0 0 1 9.6 3.8a8.5 8.5 0 1 0 10.6 10.6z"/>',
  settings:
    '<circle cx="12" cy="12" r="3.1"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.08a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.08a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>',
  play: '<polygon points="6.5 4.5 19.5 12 6.5 19.5 6.5 4.5"/>',
  pause: '<rect x="6" y="4.5" width="4" height="15" rx="1"/><rect x="14" y="4.5" width="4" height="15" rx="1"/>',
  cube: '<path d="M12 2.75l8.25 4.75v9L12 21.25 3.75 16.5v-9L12 2.75z"/><path d="M12 12l8.25-4.5"/><path d="M12 12v9.25"/><path d="M12 12L3.75 7.5"/>',
  paw: '<circle cx="6.5" cy="9.5" r="2"/><circle cx="10.2" cy="6.2" r="2"/><circle cx="14.2" cy="6.2" r="2"/><circle cx="17.8" cy="9.5" r="2"/><path d="M12 11.8c-3.1 0-5.4 2.4-5.4 4.8 0 1.8 1.4 3 3.2 2.7 1.4-.2 3-.2 4.4 0 1.8.3 3.2-.9 3.2-2.7 0-2.4-2.3-4.8-5.4-4.8z"/>',
  layers: '<polygon points="12 3 21 7.75 12 12.5 3 7.75 12 3"/><polyline points="3 12.25 12 17 21 12.25"/><polyline points="3 16.75 12 21.5 21 16.75"/>',
  volume: '<polygon points="11 5 6 9 2.5 9 2.5 15 6 15 11 19 11 5"/><path d="M15.2 8.8a4.8 4.8 0 0 1 0 6.4"/><path d="M18.3 5.7a9.2 9.2 0 0 1 0 12.6"/>',
  volumeOff: '<polygon points="11 5 6 9 2.5 9 2.5 15 6 15 11 19 11 5"/><line x1="21.5" y1="9" x2="15.5" y2="15"/><line x1="15.5" y1="9" x2="21.5" y2="15"/>',
  back: '<path d="M15.5 5.5L9 12l6.5 6.5"/>',
  check: '<polyline points="4.5 12.5 9.5 17.5 19.5 6.5"/>',
  lock: '<rect x="5" y="11" width="14" height="10" rx="2.5"/><path d="M8 11V7.5a4 4 0 0 1 8 0V11"/>',
  sparkle: '<path d="M12 2.5l1.9 5.6 5.6 1.9-5.6 1.9L12 17.5l-1.9-5.6L4.5 10l5.6-1.9L12 2.5z"/><path d="M18.5 16.5l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8.8-2.2z"/>',
  clock: '<circle cx="12" cy="12" r="9"/><polyline points="12 7 12 12 15.5 14"/>',
  anvil: '<path d="M3 8h18v2.5c0 2-1.8 3.5-4 3.5h-1.5l1.5 5H7l1.5-5H7c-2.2 0-4-1.5-4-3.5V8z"/><path d="M5 19h14"/>',
  pickaxe: '<path d="M14.5 5.5L19 10"/><path d="M5 19l9.5-9.5"/><path d="M8.5 4.5c4.2-.8 8.3 1.2 10.8 4.8l-2.8 1.5c-1.8-2.4-4.5-3.9-7.5-3.9l-.5-2.4z"/>',
  bug: '<path d="M8 6.5a4 4 0 0 1 8 0"/><rect x="7" y="8" width="10" height="11" rx="5"/><path d="M12 8v11"/><path d="M3 10.5h4M17 10.5h4M2.5 14.5h4.5M17 14.5h4.5M4 18.5l3-1.5M20 18.5l-3-1.5"/><path d="M9.5 4.5L7.5 2.5M14.5 4.5l2-2"/>',
  book: '<path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v17H6.5A2.5 2.5 0 0 0 4 22V5.5z"/><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/>',
  undo: '<path d="M9 14L4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>',
  trash: '<polyline points="3.5 6 5.5 6 20.5 6"/><path d="M18.5 6l-.8 13a2 2 0 0 1-2 1.9H8.3a2 2 0 0 1-2-1.9L5.5 6"/><path d="M9.5 6V4a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1v2"/>',
  print: '<polyline points="6 9 6 3.5 18 3.5 18 9"/><path d="M6 17H4.5A2 2 0 0 1 2.5 15v-4a2 2 0 0 1 2-2h15a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2H18"/><rect x="6" y="13.5" width="12" height="7" rx="1"/>',
  shield: '<path d="M12 2.75l7.5 3.25v5.5c0 5-3.2 8.75-7.5 10-4.3-1.25-7.5-5-7.5-10V6L12 2.75z"/>',
  mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0"/><line x1="12" y1="18" x2="12" y2="21.5"/><line x1="8.5" y1="21.5" x2="15.5" y2="21.5"/>',
  palette: '<circle cx="12" cy="12" r="9"/><circle cx="9" cy="9.5" r="1.1"/><circle cx="14.5" cy="8.5" r="1.1"/><circle cx="16.5" cy="13" r="1.1"/><circle cx="10.5" cy="15.5" r="1.3"/>',
  coins: '<circle cx="9.5" cy="10.5" r="5.5"/><path d="M14.7 13.3a5.5 5.5 0 1 0-1.4 1.4"/><path d="M9.5 8v5"/>',
  download: '<path d="M12 3.5v11.5"/><polyline points="7.5 11 12 15.5 16.5 11"/><path d="M4 17.5v1.5a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-1.5"/>',
  upload: '<path d="M12 15.5V4"/><polyline points="7.5 8.5 12 4 16.5 8.5"/><path d="M4 17.5v1.5a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-1.5"/>',
  close: '<line x1="6" y1="6" x2="18" y2="18"/><line x1="18" y1="6" x2="6" y2="18"/>',
  chevronRight: '<path d="M9 5.5l6.5 6.5L9 18.5"/>',
  trophy: '<path d="M8 4h8v5a4 4 0 0 1-8 0V4z"/><path d="M8 6H4.5a2 2 0 0 0 0 4H7"/><path d="M16 6h3.5a2 2 0 0 1 0 4H17"/><path d="M12 13v4"/><path d="M8 20h8"/><path d="M9.5 17h5"/>',
  heart: '<path d="M12 20.5l-1.35-1.23C5.8 14.9 3 12.3 3 9.1 3 6.5 5 4.5 7.5 4.5c1.5 0 2.95.72 3.85 1.85h1.3C13.55 5.22 15 4.5 16.5 4.5 19 4.5 21 6.5 21 9.1c0 3.2-2.8 5.8-7.65 10.17L12 20.5z"/>',
  snowflake: '<line x1="12" y1="3" x2="12" y2="21"/><line x1="4.2" y1="7.5" x2="19.8" y2="16.5"/><line x1="19.8" y1="7.5" x2="4.2" y2="16.5"/><polyline points="9.5 5 12 7.5 14.5 5"/><polyline points="9.5 19 12 16.5 14.5 19"/>',
  crown: '<path d="M3.5 17.5L5 7.5l4.5 4 2.5-5 2.5 5 4.5-4 1.5 10h-17z"/><line x1="4" y1="20.5" x2="20" y2="20.5"/>',
  refresh: '<path d="M20 12a8 8 0 1 1-2.34-5.66L20 8.5"/><polyline points="20 4 20 8.5 15.5 8.5"/>',
  home: '<path d="M3.5 10.5L12 3.5l8.5 7"/><path d="M6 9.5V19.5a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1V9.5"/>',
  eye: '<path d="M2.5 12s3.5-6.5 9.5-6.5 9.5 6.5 9.5 6.5-3.5 6.5-9.5 6.5S2.5 12 2.5 12z"/><circle cx="12" cy="12" r="2.75"/>',
  hammer: '<path d="M14.5 4.5l5 5-2.5 2.5-5-5 2.5-2.5z"/><path d="M13 8L4.5 16.5a1.8 1.8 0 0 0 2.5 2.5L15.5 10.5"/>',
  compass: '<circle cx="12" cy="12" r="9"/><polygon points="15.5 8.5 13.8 13.8 8.5 15.5 10.2 10.2 15.5 8.5"/>',
  feather: '<path d="M19.5 4.5c-4.5 0-9.2 3-11.8 7.6L5 19l6.9-2.7c4.6-2.6 7.6-7.3 7.6-11.8z"/><path d="M5 19l9.5-9.5"/>',
  calendar: '<rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><line x1="3.5" y1="10" x2="20.5" y2="10"/><line x1="8" y1="3" x2="8" y2="6.5"/><line x1="16" y1="3" x2="16" y2="6.5"/>',
  flame: '<path d="M12 2.5c2.2 3.2 5.5 5.4 5.5 10a5.5 5.5 0 1 1-11 0c0-2.5 1.1-4.8 2.6-6.5.2 1.8 1.1 2.8 1.9 3.2-.2-2.6.2-4.8 1-6.7z"/>',
  backpack: '<path d="M7 8a5 5 0 0 1 10 0"/><rect x="4.5" y="7.5" width="15" height="13" rx="3"/><path d="M8.5 13.5h7"/><path d="M9.5 7.5V5.5a2.5 2.5 0 0 1 5 0v2"/>',
  monitor: '<rect x="3" y="4" width="18" height="12.5" rx="2"/><line x1="8.5" y1="20" x2="15.5" y2="20"/><line x1="12" y1="16.5" x2="12" y2="20"/>',
  delete: '<path d="M21 6H9.2L3.5 12l5.7 6H21a1.5 1.5 0 0 0 1.5-1.5v-9A1.5 1.5 0 0 0 21 6z"/><line x1="12.5" y1="9.5" x2="17.5" y2="14.5"/><line x1="17.5" y1="9.5" x2="12.5" y2="14.5"/>',
};

export function icon(name: IconName, size = 18, className = ''): string {
  const cls = className ? `svg-icon ${className}` : 'svg-icon';
  return `<svg class="${cls}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${PATHS[name]}</svg>`;
}
