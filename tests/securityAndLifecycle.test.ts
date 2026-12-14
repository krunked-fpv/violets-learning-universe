// @ts-expect-error @types/node is not installed; Vitest executes tests under Node
import fs from 'node:fs';
// @ts-expect-error @types/node is not installed; Vitest executes tests under Node
import os from 'node:os';
// @ts-expect-error @types/node is not installed; Vitest executes tests under Node
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { sfx } from '../src/audio/sfx';
import { mountParentHub } from '../src/ui/ParentHub';
import { mountArena5CozyCabin } from '../src/arenas/Arena5CozyCabin';
import { createDefaultState, tryAwardArenaStar, type UniverseState } from '../src/state/storage';
import { CARTRIDGE_2026_12_14 } from '../src/weeks/2026-12-14';
// @ts-expect-error ESM mjs helper exported for smoke server containment verification
import { isPathInsideRoot, resolveSafeStaticPath } from '../scripts/snap-universe.mjs';

describe('Security & Async Lifecycle Regressions', () => {
  afterEach(() => {
    sfx.setMuted(false);
    vi.restoreAllMocks();
    document.body.innerHTML = '';
  });

  it('ParentHub HTML-escapes Coach Radar text and never creates injected elements', () => {
    const host = document.createElement('div');
    document.body.appendChild(host);

    // Even if an unsanitized state object were somehow passed straight into ParentHub,
    // HTML escaping must neutralize every tag/attribute payload.
    const hostileState: UniverseState = {
      ...createDefaultState(),
      coachRadar: {
        spellingSlips: [
          {
            word: '<img src=x onerror="window.__xss=1">',
            pattern: 'au',
            cVsKSlip: true,
            count: 1,
          },
        ],
        mathFactSlips: [
          {
            prompt: '<svg onload="window.__xss=2">',
            answer: 14,
            count: 1,
          },
        ],
        clockErrors: [
          {
            target: '<script>window.__xss=3</script>',
            type: 'set',
            count: 1,
          },
        ],
        coinOrderSlips: 0,
        coinTotalSlips: 0,
        expandedFormSlips: 0,
      },
    };

    mountParentHub(host, {
      initialTab: 'signoff',
      getState: () => hostileState,
      getResolvedTier: () => 'ultra-4k',
      onToggleSignOff: () => {},
      onChangeQualityTier: () => {},
      onClearCoachRadar: () => {},
      onFullWeeklyReset: () => {},
      onApplyImportedState: () => {},
      onPrintMats: () => {},
      onClose: () => {},
    });

    expect(host.querySelector('img')).toBeNull();
    expect(host.querySelector('svg')).toBeNull();
    expect(host.querySelector('script')).toBeNull();
    expect(host.textContent).toContain('<img src=x onerror="window.__xss=1">');
    expect(host.textContent).toContain('<svg onload="window.__xss=2">');
  });

  it('Arena5 stops late-granted microphone streams when child leaves Stage A or unmounts while pending', async () => {
    sfx.setMuted(true);
    const prevAudioCtx = (window as unknown as { AudioContext?: unknown }).AudioContext;
    const createScenario = () => {
      let state = createDefaultState();
      const host = document.createElement('div');
      document.body.appendChild(host);

      let resolveMic!: (stream: MediaStream) => void;
      const getUserMedia = vi.fn(
        () =>
          new Promise<MediaStream>((resolve) => {
            resolveMic = resolve;
          }),
      );
      Object.defineProperty(navigator, 'mediaDevices', {
        configurable: true,
        value: { getUserMedia },
      });

      const audioCtxCtor = vi.fn();
      (window as unknown as { AudioContext: unknown }).AudioContext = audioCtxCtor;

      const mounted = mountArena5CozyCabin(host, {
        cartridge: CARTRIDGE_2026_12_14,
        getState: () => state,
        updateState: (updater) => {
          state = updater(state);
        },
        awardGems: (amount) => {
          state = { ...state, gems: state.gems + amount };
        },
        completeArena: (idx) => {
          const res = tryAwardArenaStar(
            state,
            idx,
            CARTRIDGE_2026_12_14.spellingWords.map((w) => w.word),
          );
          state = res.state;
          return {
            eligible: res.eligible,
            newlyAwarded: res.newlyAwarded,
            missingStages: res.missingStages,
          };
        },
        completeReadyCheck: () => {},
        updateMosaic: () => {},
        closeArena: () => {},
        openArena: () => {},
        toast: () => {},
      });

      return {
        host,
        mounted,
        resolveMic: (stream: MediaStream) => resolveMic(stream),
        audioCtxCtor,
        getUserMedia,
      };
    };

    // Case 1: Leave Stage A for Stage B while permission is pending
    const s1 = createScenario();
    s1.host.querySelector<HTMLButtonElement>('[data-action="toggle-mic"]')?.click();
    expect(s1.getUserMedia).toHaveBeenCalledTimes(1);

    s1.host.querySelector<HTMLButtonElement>('[data-goto-stage="B"]')?.click();
    expect(s1.host.textContent).toContain('Stage B: 4-Block Opinion');

    const stopTrack1 = vi.fn();
    s1.resolveMic({ getTracks: () => [{ stop: stopTrack1 }] } as unknown as MediaStream);
    await Promise.resolve();
    await Promise.resolve();

    expect(stopTrack1).toHaveBeenCalledTimes(1);
    expect(s1.audioCtxCtor).not.toHaveBeenCalled();
    // Stage B remains mounted (not overwritten by a stale Stage A render)
    expect(s1.host.textContent).toContain('Stage B: 4-Block Opinion');
    s1.mounted.destroy?.();

    // Case 2: Unmount Arena 5 completely while permission is pending
    const s2 = createScenario();
    s2.host.querySelector<HTMLButtonElement>('[data-action="toggle-mic"]')?.click();
    s2.mounted.destroy?.();
    s2.host.innerHTML = '';

    const stopTrack2 = vi.fn();
    s2.resolveMic({ getTracks: () => [{ stop: stopTrack2 }] } as unknown as MediaStream);
    await Promise.resolve();
    await Promise.resolve();

    expect(stopTrack2).toHaveBeenCalledTimes(1);
    expect(s2.audioCtxCtor).not.toHaveBeenCalled();
    expect(s2.host.innerHTML).toBe('');

    // Case 3: Switch A -> B -> back to A while permission is pending (stale token must still stop tracks)
    const s3 = createScenario();
    s3.host.querySelector<HTMLButtonElement>('[data-action="toggle-mic"]')?.click();
    s3.host.querySelector<HTMLButtonElement>('[data-goto-stage="B"]')?.click();
    s3.host.querySelector<HTMLButtonElement>('[data-goto-stage="A"]')?.click();

    const stopTrack3 = vi.fn();
    s3.resolveMic({ getTracks: () => [{ stop: stopTrack3 }] } as unknown as MediaStream);
    await Promise.resolve();
    await Promise.resolve();

    expect(stopTrack3).toHaveBeenCalledTimes(1);
    expect(s3.audioCtxCtor).not.toHaveBeenCalled();
    s3.mounted.destroy?.();

    (window as unknown as { AudioContext?: unknown }).AudioContext = prevAudioCtx;
  });

  it('Arena5 does not award Star 5 when jumping straight to Stage C and hanging mosaic art', () => {
    sfx.setMuted(true);
    let state = createDefaultState();
    const host = document.createElement('div');
    document.body.appendChild(host);
    const closedSpy = vi.fn();

    const mounted = mountArena5CozyCabin(host, {
      cartridge: CARTRIDGE_2026_12_14,
      getState: () => state,
      updateState: (updater) => {
        state = updater(state);
      },
      awardGems: (amount) => {
        state = { ...state, gems: state.gems + amount };
      },
      completeArena: (idx) => {
        const res = tryAwardArenaStar(
          state,
          idx,
          CARTRIDGE_2026_12_14.spellingWords.map((w) => w.word),
        );
        state = res.state;
        return {
          eligible: res.eligible,
          newlyAwarded: res.newlyAwarded,
          missingStages: res.missingStages,
        };
      },
      completeReadyCheck: () => {},
      updateMosaic: () => {},
      closeArena: closedSpy,
      openArena: () => {},
      toast: () => {},
    });

    host.querySelector<HTMLButtonElement>('[data-goto-stage="C"]')?.click();
    host.querySelector<HTMLButtonElement>('[data-action="hang-art"]')?.click();

    expect(state.dailyBoards.arena5.easelDone).toBe(true);
    expect(state.completedArenas).toEqual([]);
    expect(closedSpy).not.toHaveBeenCalled();

    mounted.destroy?.();
  });

  it('snap-universe static resolver blocks directory traversal, malformed encodings, and external files', () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'vlu-static-test-'));
    const distDir = path.join(tmpRoot, 'dist');
    const assetsDir = path.join(distDir, 'assets');
    fs.mkdirSync(assetsDir, { recursive: true });
    fs.writeFileSync(path.join(distDir, 'index.html'), '<html>ok</html>');
    fs.writeFileSync(path.join(assetsDir, 'app.js'), 'console.log(1);');
    fs.writeFileSync(path.join(tmpRoot, 'secret.txt'), 'outside-dist');

    try {
      const okRoot = resolveSafeStaticPath(distDir, '/');
      expect(okRoot.status).toBe(200);
      expect(okRoot.filePath).toBe(fs.realpathSync(path.join(distDir, 'index.html')));

      const okAsset = resolveSafeStaticPath(distDir, '/assets/app.js');
      expect(okAsset.status).toBe(200);
      expect(okAsset.filePath).toBe(fs.realpathSync(path.join(assetsDir, 'app.js')));

      // Path traversal variants must be rejected with 403
      expect(resolveSafeStaticPath(distDir, '/../secret.txt').status).toBe(403);
      expect(resolveSafeStaticPath(distDir, '/%2e%2e/secret.txt').status).toBe(403);
      expect(resolveSafeStaticPath(distDir, '/..%5csecret.txt').status).toBe(403);
      expect(resolveSafeStaticPath(distDir, '/assets/../../secret.txt').status).toBe(403);
      expect(isPathInsideRoot(fs.realpathSync(distDir), path.join(tmpRoot, 'secret.txt'))).toBe(
        false,
      );

      // Malformed percent-encoding and null byte must return 400
      expect(resolveSafeStaticPath(distDir, '/%E0%A4%A').status).toBe(400);
      expect(resolveSafeStaticPath(distDir, '/index.html%00.js').status).toBe(400);
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });
});
