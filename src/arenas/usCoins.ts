/**
 * Realistic layered US coins (inline SVG) for the Arena 2 Coin Checkout.
 *
 * True relative US diameters (quarter 24.26mm > nickel 21.21mm > penny 19.05mm > dime 17.91mm),
 * scaled so the biggest picker coin is 68px. Each coin is a self-contained SVG (its own gradient ids),
 * so any number of copies can sit in the tray with zero id collisions:
 *   rim gradient -> reeded (quarter, dime) or smooth thick rim (nickel, penny) -> metallic radial face
 *   -> faint embossed profile medallion -> crisp embossed value mark -> soft specular sheen.
 */

export type CoinId = 'Q' | 'D' | 'N' | 'P';

export interface CoinDef {
  id: CoinId;
  key: 'quarter' | 'dime' | 'nickel' | 'penny';
  label: string;
  value: number;
  /** Picker diameter in px (true relative US sizes). */
  size: number;
  /** Diameter of the same coin inside the "Your coins" tray. */
  mini: number;
}

/** Biggest value first (the order Violet pays in). */
export const COIN_DEFS: readonly CoinDef[] = [
  { id: 'Q', key: 'quarter', label: 'Quarter', value: 25, size: 68, mini: 46 },
  { id: 'D', key: 'dime', label: 'Dime', value: 10, size: 46, mini: 31 },
  { id: 'N', key: 'nickel', label: 'Nickel', value: 5, size: 60, mini: 41 },
  { id: 'P', key: 'penny', label: 'Penny', value: 1, size: 54, mini: 37 },
];

export function coinDef(id: CoinId): CoinDef {
  return COIN_DEFS.find((c) => c.id === id)!;
}

interface CoinMetal {
  faceHi: string;
  faceMid: string;
  faceLo: string;
  rimHi: string;
  rimLo: string;
  edge: string;
  ink: string;
  glint: string;
  reeded: boolean;
  /** Face radius (a smaller face = a thicker smooth rim). */
  face: number;
}

/** Brushed silver (quarter), bright silver (dime), warm nickel-silver (nickel), copper-bronze (penny). */
export const COIN_METALS: Record<CoinDef['key'], CoinMetal> = {
  quarter: {
    faceHi: '#f8fafc',
    faceMid: '#c5cdd8',
    faceLo: '#7b8595',
    rimHi: '#e6eaf0',
    rimLo: '#59616e',
    edge: '#3f4652',
    ink: '#29303a',
    glint: '#ffffff',
    reeded: true,
    face: 42.5,
  },
  dime: {
    faceHi: '#ffffff',
    faceMid: '#dde3ea',
    faceLo: '#96a1b0',
    rimHi: '#f4f7fa',
    rimLo: '#677283',
    edge: '#47505d',
    ink: '#28303a',
    glint: '#ffffff',
    reeded: true,
    face: 42.5,
  },
  nickel: {
    faceHi: '#f2f0ea',
    faceMid: '#c3bdb1',
    faceLo: '#857f73',
    rimHi: '#dcd6ca',
    rimLo: '#5f594f',
    edge: '#4a453d',
    ink: '#2f2b25',
    glint: '#fffdf7',
    reeded: false,
    face: 40,
  },
  penny: {
    faceHi: '#f7c6a0',
    faceMid: '#c4744a',
    faceLo: '#874322',
    rimHi: '#e29e72',
    rimLo: '#6a3115',
    edge: '#4e230e',
    ink: '#3a1a09',
    glint: '#ffe0c8',
    reeded: false,
    face: 41,
  },
};

/** Left-facing profile bust (classic US coin medallion), drawn in the 100x100 coin box. */
const BUST_PATH =
  'M58 58 C63 50 64 38 59 30 C55 23 46 22 42 27 C40 30 40 33 39 35 L35.5 39 L39 40.5 L38.6 43 L39.8 44.2 L39.6 46.5 C40 49 42.5 50.5 45 50.5 L45.5 56 C40 58 34 61 31 67 L69 67 C67 62 63 59 58 58 Z';

/**
 * One realistic US coin. `uid` must be unique per coin on screen (it namespaces the gradient ids).
 * `size` is the rendered diameter in px.
 */
export function usCoinSvg(id: CoinId, size: number, uid: string): string {
  const def = coinDef(id);
  const m = COIN_METALS[def.key];
  const u = `vc-${uid}`;
  const reeding = m.reeded
    ? `<circle cx="50" cy="50" r="46.6" fill="none" stroke="${m.edge}" stroke-width="3.6" stroke-dasharray="1.15 1.05" opacity="0.62" />`
    : `<circle cx="50" cy="50" r="${(49 + m.face) / 2}" fill="none" stroke="${m.rimHi}" stroke-width="0.9" opacity="0.55" />`;
  return `<svg class="us-coin us-coin-${def.key}" data-coin="${def.id}" viewBox="0 0 100 100" width="${size}" height="${size}" aria-hidden="true" focusable="false"><defs><radialGradient id="${u}-f" cx="0.36" cy="0.3" r="0.78"><stop offset="0" stop-color="${m.faceHi}" /><stop offset="0.48" stop-color="${m.faceMid}" /><stop offset="1" stop-color="${m.faceLo}" /></radialGradient><linearGradient id="${u}-r" x1="0.15" y1="0.05" x2="0.85" y2="0.95"><stop offset="0" stop-color="${m.rimHi}" /><stop offset="1" stop-color="${m.rimLo}" /></linearGradient></defs><circle cx="50" cy="50" r="49.2" fill="url(#${u}-r)" stroke="${m.edge}" stroke-width="0.8" />${reeding}<circle cx="50" cy="50" r="${m.face}" fill="url(#${u}-f)" stroke="${m.rimLo}" stroke-width="1.1" /><circle cx="50" cy="50" r="${m.face - 4.5}" fill="none" stroke="${m.ink}" stroke-width="0.7" stroke-dasharray="0.6 1.9" opacity="0.32" /><g class="us-coin-bust" transform="translate(50 37) scale(0.66) translate(-50 -45)"><path d="${BUST_PATH}" fill="${m.glint}" opacity="0.42" transform="translate(-1.1 -1.1)" /><path d="${BUST_PATH}" fill="${m.ink}" opacity="0.2" /></g><text x="50" y="81.4" text-anchor="middle" font-size="25" font-weight="800" letter-spacing="-0.6" fill="${m.glint}" opacity="0.6">${def.value}¢</text><text class="us-coin-mark" x="50" y="80.4" text-anchor="middle" font-size="25" font-weight="800" letter-spacing="-0.6" fill="${m.ink}">${def.value}¢</text><ellipse cx="37" cy="29" rx="21" ry="10" fill="#ffffff" opacity="0.2" transform="rotate(-32 37 29)" /></svg>`;
}
