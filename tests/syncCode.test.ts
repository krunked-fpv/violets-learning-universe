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
      sfxMuted: true,
      mosaicPixels: '2'.repeat(256),
      dailyBoards: {
        arena1: {
          soundboardTapped: ['pause', 'cause', 'caught'],
          sorterDone: true,
          forgeDone: false,
        },
        arena2: { clockDone: true, coinsDone: false },
        arena3: { flashcardsDone: true, expandedDone: true, numberLineDone: false },
        arena4: { grammarDone: false, insectDone: true, movementDone: true },
        arena5: { readingDone: true, writingDone: false, easelDone: true },
      },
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
    expect(decoded.state.sfxMuted).toBe(true);
    expect(decoded.state.mosaicPixels).toBe('2'.repeat(256));
    expect(decoded.state.dailyBoards).toEqual(state.dailyBoards);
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
    expect(importStateJson('[]').ok).toBe(false);
  });

  it('strips malicious or malformed Coach Radar entries on JSON and Sync Code import', () => {
    const crafted = {
      ...createDefaultState(),
      gems: 120,
      coachRadar: {
        spellingSlips: [
          { word: '<img src=x onerror=alert(1)>', pattern: 'au', cVsKSlip: false, count: 1 },
          { word: 'cause', pattern: 'au', cVsKSlip: true, count: 2 },
        ],
        mathFactSlips: [
          { prompt: '<script>evil()</script>', answer: 9, count: 1 },
          { prompt: '7 + 6', answer: 13, count: 1 },
        ],
        clockErrors: [
          { target: '<svg onload=alert(1)>', type: 'read', count: 1 },
          { target: '4:15', type: 'read', count: 1 },
        ],
        coinOrderSlips: 1,
        coinTotalSlips: 0,
        expandedFormSlips: 2,
      },
    };

    const jsonRes = importStateJson(JSON.stringify(crafted));
    expect(jsonRes.ok).toBe(true);
    if (jsonRes.ok) {
      expect(jsonRes.state.coachRadar.spellingSlips).toHaveLength(1);
      expect(jsonRes.state.coachRadar.spellingSlips[0].word).toBe('cause');
      expect(jsonRes.state.coachRadar.mathFactSlips).toHaveLength(1);
      expect(jsonRes.state.coachRadar.clockErrors).toHaveLength(1);
    }

    const syncCode = encodeSyncCode(crafted as UniverseState);
    const syncRes = decodeSyncCode(syncCode);
    expect(syncRes.ok).toBe(true);
    if (syncRes.ok) {
      expect(syncRes.state.coachRadar.spellingSlips).toHaveLength(1);
      expect(syncRes.state.coachRadar.spellingSlips[0].word).toBe('cause');
      expect(syncRes.state.coachRadar.mathFactSlips).toHaveLength(1);
      expect(syncRes.state.coachRadar.clockErrors).toHaveLength(1);
    }
  });
});
