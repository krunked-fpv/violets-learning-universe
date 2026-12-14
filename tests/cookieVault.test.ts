import { beforeEach, describe, expect, it } from 'vitest';
import indexHtml from '../index.html?raw';
import {
  MAX_CHUNK_ENCODED,
  STORAGE_KEY,
  chunkEncodedString,
  getFamilyPulseCookie,
  healLocalStorageFromCookies,
  readStateFromCookies,
  saveStateToCookies,
  stripHeavyFields,
} from '../src/state/cookieVault';
import { createDefaultState } from '../src/state/storage';

function clearAllCookies() {
  const parts = document.cookie.split(';');
  for (const part of parts) {
    const eq = part.indexOf('=');
    const name = (eq > -1 ? part.slice(0, eq) : part).trim();
    if (!name) continue;
    document.cookie = `${name}=; max-age=0; path=/`;
    document.cookie = `${name}=; max-age=0; path=${window.location.pathname}`;
  }
}

describe('Shadow-Cookie Auto-Healer Vault', () => {
  beforeEach(() => {
    localStorage.clear();
    clearAllCookies();
    delete window.__KRUNKED_COOKIE_VAULT__;
  });

  it('strips heavy data:image URLs and caps every URL-encoded cookie chunk <= 3.2 KB', () => {
    const heavy = {
      ...createDefaultState(),
      canvasDataUrl: 'data:image/png;base64,' + 'A'.repeat(25000),
      nested: {
        previewDataUrl: 'data:image/webp;base64,' + 'B'.repeat(12000),
        keepMe: 'sparkle',
      },
    };
    const stripped = stripHeavyFields(heavy) as Record<string, unknown>;
    expect(stripped.canvasDataUrl).toBeUndefined();
    expect((stripped.nested as Record<string, unknown>).previewDataUrl).toBeUndefined();
    expect((stripped.nested as Record<string, unknown>).keepMe).toBe('sparkle');

    const longEncoded = encodeURIComponent(JSON.stringify({ pad: '✨'.repeat(900) }));
    const chunks = chunkEncodedString(longEncoded);
    expect(chunks.length).toBeGreaterThan(1);
    for (const chunk of chunks) {
      expect(chunk.length).toBeLessThanOrEqual(MAX_CHUNK_ENCODED);
    }
    expect(decodeURIComponent(chunks.join(''))).toBe(decodeURIComponent(longEncoded));
  });

  it('round-trips compact state through chunked cookies and self-heals after localStorage eviction', () => {
    const state = {
      ...createDefaultState(),
      gems: 275,
      streak: 4,
      readyCheckDone: true,
      completedArenas: [1, 2, 3],
      unlockedPets: ['pip', 'mochi', 'luna'],
      unlockedDecor: ['lanterns', 'aurora_arch'],
      signOffs: { Mon: true, Tue: true, Wed: false, Thu: false },
    };

    expect(saveStateToCookies(state)).toBe(true);
    const pulse = getFamilyPulseCookie();
    expect(pulse).not.toBeNull();
    expect(pulse?.g).toBe(275);
    expect(pulse?.s).toBe(3);
    expect(pulse?.r).toBe(true);

    // Simulate Amazon Fire OS / Safari evicting localStorage!
    localStorage.clear();
    expect(localStorage.getItem(STORAGE_KEY)).toBeNull();

    const healed = healLocalStorageFromCookies();
    expect(healed.healed).toBe(true);
    expect(healed.state?.gems).toBe(275);
    expect(healed.state?.completedArenas).toEqual([1, 2, 3]);
    expect(healed.state?.unlockedPets).toEqual(['pip', 'mochi', 'luna']);

    const restoredRaw = localStorage.getItem(STORAGE_KEY);
    expect(restoredRaw).not.toBeNull();
    expect(JSON.parse(restoredRaw!).gems).toBe(275);
    expect(readStateFromCookies()?.gems).toBe(275);
  });

  it('ships inline <script id="krunked-cookie-vault-v1"> inside index.html <head> before app boot', () => {
    const html = indexHtml;
    const vaultPos = html.indexOf('<script id="krunked-cookie-vault-v1">');
    const headClosePos = html.indexOf('</head>');
    const appBootPos = html.indexOf('src="/src/main.ts"');

    expect(vaultPos).toBeGreaterThan(-1);
    expect(vaultPos).toBeLessThan(headClosePos);
    expect(vaultPos).toBeLessThan(appBootPos);

    // Extract & execute inline script cleanly in jsdom
    const match = html.match(/<script id="krunked-cookie-vault-v1">([\s\S]*?)<\/script>/);
    expect(match).not.toBeNull();
    new Function(match![1])();
    expect(window.__KRUNKED_COOKIE_VAULT__).toBeDefined();
    expect(window.__KRUNKED_COOKIE_VAULT__?.version).toBe(1);
  });
});
