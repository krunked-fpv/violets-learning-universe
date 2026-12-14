import { describe, expect, it } from 'vitest';
import { createDefaultState, logSpellingSlip, type UniverseState } from '../src/state/storage';
import {
  decodeSyncCode,
  encodeSyncCode,
  exportStateJson,
  importStateJson,
} from '../src/state/syncCode';

describe('Compact Checksummed Sync Code & JSON Import/Export', () => {
  it('round-trips full UniverseState cleanly through base64url Sync Code', () => {
    let state: UniverseState = {
      ...createDefaultState(),
      gems: 425,
      streak: 5,
      readyCheckDone: true,
      completedArenas: [1, 3, 5],
      unlockedPets: ['pip', 'mochi', 'clover'],
      activePetId: 'clover',
      unlockedDecor: ['lanterns', 'aurora_arch'],
      signOffs: { Mon: true, Tue: false, Wed: true, Thu: false },
      skyMode: 'day',
      qualityTier: 'tablet-cozy',
      mosaicPixels: '2'.repeat(256),
    };
    state = logSpellingSlip(state, 'caught', 'augh', true);

    const code = encodeSyncCode(state);
    expect(code.startsWith('VLU1.')).toBe(true);
    expect(code.split('.')).toHaveLength(3);

    const decoded = decodeSyncCode(code);
    expect(decoded.ok).toBe(true);
    if (!decoded.ok) return;

    expect(decoded.state.gems).toBe(425);
    expect(decoded.state.completedArenas).toEqual([1, 3, 5]);
    expect(decoded.state.unlockedPets).toEqual(['pip', 'mochi', 'clover']);
    expect(decoded.state.activePetId).toBe('clover');
    expect(decoded.state.unlockedDecor).toEqual(['lanterns', 'aurora_arch']);
    expect(decoded.state.signOffs).toEqual({ Mon: true, Tue: false, Wed: true, Thu: false });
    expect(decoded.state.skyMode).toBe('day');
    expect(decoded.state.qualityTier).toBe('tablet-cozy');
    expect(decoded.state.mosaicPixels).toBe('2'.repeat(256));
    expect(decoded.state.coachRadar.spellingSlips[0]?.cVsKSlip).toBe(true);
  });

  it('rejects corrupted checksums, altered payloads, and malformed prefixes', () => {
    const code = encodeSyncCode(createDefaultState());
    const [prefix, checksum, payload] = code.split('.');

    // Corrupt checksum
    const badChecksum = (checksum[0] === 'a' ? 'b' : 'a') + checksum.slice(1);
    const res1 = decodeSyncCode(`${prefix}.${badChecksum}.${payload}`);
    expect(res1.ok).toBe(false);

    // Corrupt payload
    const badPayload = (payload[0] === 'A' ? 'B' : 'A') + payload.slice(1);
    const res2 = decodeSyncCode(`${prefix}.${checksum}.${badPayload}`);
    expect(res2.ok).toBe(false);

    // Malformed prefix
    const res3 = decodeSyncCode('INVALID_CODE');
    expect(res3.ok).toBe(false);
  });

  it('round-trips JSON export/import and rejects malformed JSON', () => {
    const orig = { ...createDefaultState(), gems: 199, completedArenas: [2, 4] };
    const json = exportStateJson(orig);
    const parsed = importStateJson(json);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.state.gems).toBe(199);
      expect(parsed.state.completedArenas).toEqual([2, 4]);
    }
    expect(importStateJson('{broken').ok).toBe(false);
  });
});
