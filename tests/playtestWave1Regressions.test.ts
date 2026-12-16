// @ts-expect-error @types/node is not installed; Vitest executes tests under Node
import fs from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sfx } from '../src/audio/sfx';
import { describeVoiceFailure, voiceEngine } from '../src/audio/voiceEngine';
import { mountArena3NumberQuarry } from '../src/arenas/Arena3NumberQuarry';
import { createDefaultState, tryAwardArenaStar, type UniverseState } from '../src/state/storage';
import { applyHubChromeState } from '../src/ui/focusChrome';
import { MAX_VISIBLE_TOASTS, createToastManager } from '../src/ui/toastManager';
import { TopHudController } from '../src/ui/TopHud';
import { CARTRIDGE_2026_12_14 } from '../src/weeks/2026-12-14';
import { Vector3 } from 'three';
import { INTERIOR_ZONES } from '../src/world/frostcrystalIsland';
import { clampCameraToInterior, insideInterior } from '../src/world/livingWorld';
import {
  compute2DSafeLayout,
  type Rect2D,
} from '../src/world/voxelEngine';

const CSS: string = fs.readFileSync('src/styles/main.css', 'utf8');
const ENGINE_SRC: string = fs.readFileSync('src/world/voxelEngine.ts', 'utf8');
const VOICE_SRC: string = fs.readFileSync('src/audio/voiceEngine.ts', 'utf8');

function rectsOverlap(a: Rect2D, b: Rect2D): boolean {
  return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
}

describe('Playtest Wave 1 Regressions — Zero Console Errors, Bounded Toasts, Viewport Clamps & 2D Safe Geometry', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    localStorage.clear();
    sfx.setMuted(true);
    voiceEngine.setCartridgeManifest('2026-12-14', []);
    voiceEngine.stop();
  });

  afterEach(() => {
    voiceEngine.stop();
    sfx.setMuted(false);
    vi.useRealTimers();
    vi.restoreAllMocks();
    document.body.innerHTML = '';
  });

  it('voiceEngine makes zero external dictionary fetches and guards stale cancel/onerror races', () => {
    // Hard contract: offline-safe self-hosted audio never embeds third-party dictionary endpoints
    expect(VOICE_SRC).not.toMatch(/ssl\.gstatic\.com|dictionaryapi\.dev/);

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(() => {
      throw new Error('Unexpected external network fetch in voiceEngine');
    });

    class FakeUtterance {
      lang = '';
      rate = 1;
      pitch = 1;
      voice: SpeechSynthesisVoice | null = null;
      onstart: (() => void) | null = null;
      onend: (() => void) | null = null;
      onerror: (() => void) | null = null;
      constructor(public text: string) {}
    }

    const spoken: FakeUtterance[] = [];
    const prevSynth = (window as unknown as { speechSynthesis?: unknown }).speechSynthesis;
    const prevUtter = (window as unknown as { SpeechSynthesisUtterance?: unknown }).SpeechSynthesisUtterance;

    const fakeSynth = {
      speaking: false,
      getVoices: () => [],
      cancel: vi.fn(() => {
        // Simulate Chromium firing onerror on a previously queued utterance when cancel() runs
        const prev = spoken[spoken.length - 1];
        if (prev && prev.onerror) prev.onerror();
      }),
      speak: vi.fn((u: FakeUtterance) => {
        spoken.push(u);
      }),
    };

    (window as unknown as { speechSynthesis: unknown }).speechSynthesis = fakeSynth;
    (window as unknown as { SpeechSynthesisUtterance: unknown }).SpeechSynthesisUtterance = FakeUtterance;

    try {
      const speakingTransitions: boolean[] = [];
      const off = voiceEngine.onSpeakingChange((on) => speakingTransitions.push(on));

      // Rapidly tap all 10 Arena 1 spelling words (reproduces the 84 ERR_NAME_NOT_RESOLVED storm)
      for (const item of CARTRIDGE_2026_12_14.spellingWords) {
        voiceEngine.speak(item.word, { wordHint: item.word, rate: 0.85 });
      }
      expect(spoken).toHaveLength(10);
      expect(voiceEngine.isSpeaking()).toBe(true);
      // Stale utterance firing onerror late must NOT end the active word's ducking
      spoken[0].onerror?.();
      expect(voiceEngine.isSpeaking()).toBe(true);

      // Watchdog releases speaking state cleanly when headless browser never fires onstart
      vi.advanceTimersByTime(600);
      expect(voiceEngine.isSpeaking()).toBe(false);
      expect(fetchSpy).not.toHaveBeenCalled();
      expect(speakingTransitions).toEqual([true, false]);

      // Normal onstart -> onend flow keeps ducking active until speech completes
      voiceEngine.speak('cause', { wordHint: 'cause' });
      const activeUtter = spoken[spoken.length - 1];
      activeUtter.onstart?.();
      vi.advanceTimersByTime(800);
      expect(voiceEngine.isSpeaking()).toBe(true);
      activeUtter.onend?.();
      expect(voiceEngine.isSpeaking()).toBe(false);
      expect(fetchSpy).not.toHaveBeenCalled();

      off();
    } finally {
      (window as unknown as { speechSynthesis?: unknown }).speechSynthesis = prevSynth;
      (window as unknown as { SpeechSynthesisUtterance?: unknown }).SpeechSynthesisUtterance = prevUtter;
    }
  });

  it('voiceEngine never fails silently: timeouts, synthesis errors and missing synthesis are reported', () => {
    class FakeUtterance {
      lang = '';
      rate = 1;
      pitch = 1;
      voice: SpeechSynthesisVoice | null = null;
      onstart: (() => void) | null = null;
      onend: (() => void) | null = null;
      onerror: ((ev?: { error?: string }) => void) | null = null;
      constructor(public text: string) {}
    }
    const spoken: FakeUtterance[] = [];
    const fakeSynth = {
      speaking: false,
      getVoices: () => [],
      cancel: vi.fn(),
      speak: vi.fn((u: FakeUtterance) => {
        spoken.push(u);
      }),
    };
    const win = window as unknown as Record<string, unknown>;
    const hadSynth = 'speechSynthesis' in win;
    const prevSynth = win.speechSynthesis;
    const prevUtter = win.SpeechSynthesisUtterance;
    win.speechSynthesis = fakeSynth;
    win.SpeechSynthesisUtterance = FakeUtterance;

    const failures: Array<{ reason: string; errorCode: string; text: string }> = [];
    const off = voiceEngine.onVoiceFailure((f) => failures.push(f));
    const base = voiceEngine.getDiagnostics();

    try {
      // (1) Headless engine never fires onstart -> duck released AND failure reported exactly once
      voiceEngine.speak('cause', { wordHint: 'cause', rate: 0.85 });
      expect(voiceEngine.isSpeaking()).toBe(true);
      vi.advanceTimersByTime(600);
      expect(voiceEngine.isSpeaking()).toBe(false);
      expect(failures).toEqual([expect.objectContaining({ reason: 'start-timeout', text: 'cause' })]);
      expect(voiceEngine.getDiagnostics()).toMatchObject({
        lastOutcome: 'failed',
        lastFailureReason: 'start-timeout',
        failureCount: base.failureCount + 1,
      });

      // (2) Real synthesis error code is surfaced with its code
      voiceEngine.speak('sauce', { wordHint: 'sauce' });
      spoken[spoken.length - 1].onerror?.({ error: 'synthesis-failed' });
      expect(voiceEngine.isSpeaking()).toBe(false);
      expect(failures[1]).toMatchObject({ reason: 'synthesis-error', errorCode: 'synthesis-failed' });
      vi.advanceTimersByTime(600);
      expect(failures).toHaveLength(2); // watchdog disarmed: no duplicate report

      // (3) Our own interruption is benign and NOT reported as a failure
      voiceEngine.speak('haunt', { wordHint: 'haunt' });
      spoken[spoken.length - 1].onerror?.({ error: 'interrupted' });
      expect(failures).toHaveLength(2);
      expect(voiceEngine.getDiagnostics().lastOutcome).toBe('cancelled');

      // (4) Successful speech counts as spoken, with no failure
      voiceEngine.speak('straw', { wordHint: 'straw' });
      const ok = spoken[spoken.length - 1];
      ok.onstart?.();
      vi.advanceTimersByTime(600);
      ok.onend?.();
      expect(failures).toHaveLength(2);
      expect(voiceEngine.getDiagnostics()).toMatchObject({
        lastOutcome: 'spoken',
        spokenCount: base.spokenCount + 1,
      });

      // (5) Engine audibly speaking but onstart dropped: keep duck, no false failure
      fakeSynth.speaking = true;
      voiceEngine.speak('crawl', { wordHint: 'crawl' });
      vi.advanceTimersByTime(600);
      expect(voiceEngine.isSpeaking()).toBe(true);
      expect(failures).toHaveLength(2);
      spoken[spoken.length - 1].onend?.();
      expect(voiceEngine.isSpeaking()).toBe(false);
      fakeSynth.speaking = false;

      // (6) No speech synthesis at all -> explicit 'no-synthesis' failure, duck released
      delete win.speechSynthesis;
      voiceEngine.speak('hawk', { wordHint: 'hawk' });
      expect(voiceEngine.isSpeaking()).toBe(false);
      expect(failures[2]).toMatchObject({ reason: 'no-synthesis' });
      expect(voiceEngine.getDiagnostics().synthesisAvailable).toBe(false);

      // Failure copy is calm and spoiler-free (never repeats the spelling word)
      for (const reason of ['no-synthesis', 'synthesis-error', 'start-timeout', 'speak-threw'] as const) {
        const msg = describeVoiceFailure(reason);
        expect(msg.length).toBeGreaterThan(10);
        for (const item of CARTRIDGE_2026_12_14.spellingWords) {
          expect(msg.toLowerCase()).not.toMatch(new RegExp(`\\b${item.word}\\b`));
        }
        expect(msg).not.toMatch(/[\u{1F000}-\u{1FAFF}\u{FE0F}]/u);
      }
    } finally {
      off();
      if (hadSynth) win.speechSynthesis = prevSynth;
      else delete win.speechSynthesis;
      win.SpeechSynthesisUtterance = prevUtter;
    }
  });

  it('ToastManager strictly caps concurrent toasts and coalesces rapid Arena sparkle bursts', () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const mgr = createToastManager(host, { durationMs: 2600, fadeMs: 300 });

    // Rapid 10-word burst in Arena 1 Ore Sorter coalesces into 1 calm live sparkle pill
    for (let i = 1; i <= 10; i++) {
      mgr.show(`+15 Gems — Golden Crit: word${i}`, 'sparkle');
      expect(host.children.length).toBeLessThanOrEqual(MAX_VISIBLE_TOASTS);
    }
    expect(host.children.length).toBe(1);
    expect(host.textContent).toContain('word10');

    // Gold milestone pairs cleanly with at most MAX_VISIBLE_TOASTS (never 3-5 stacked)
    mgr.show('Frostcrystal Crown Ignited! 30+ Min Free Creative Time Unlocked!', 'gold');
    mgr.show('Arena 5 Star & +25 Bonus Blocks earned!', 'gold');
    mgr.show('Extra milestone toast', 'gold');
    expect(host.children.length).toBe(MAX_VISIBLE_TOASTS);
    expect(mgr.getCount()).toBe(MAX_VISIBLE_TOASTS);

    // Auto-fade clears all toasts cleanly without leaks
    vi.advanceTimersByTime(3100);
    expect(host.children.length).toBe(0);
    expect(mgr.getCount()).toBe(0);

    // Overlay / sheet chrome state places toast host at bottom-center / bottom-left away from top-right badges
    const appEl = document.createElement('div');
    appEl.id = 'app';
    const top = document.createElement('header');
    applyHubChromeState(appEl, [top], { focus: true, overlayOpen: true });
    expect(appEl.classList.contains('overlay-open')).toBe(true);
    applyHubChromeState(appEl, [top], { focus: false, overlayOpen: false });
    expect(appEl.classList.contains('overlay-open')).toBe(false);

    expect(CSS).toMatch(/#app\.overlay-open \.toast-host\s*\{[^}]*top:\s*auto;[^}]*bottom:\s*14px;/s);
    expect(CSS).toMatch(/#app\.sheet-open \.toast-host\s*\{[^}]*top:\s*auto;[^}]*right:\s*auto;[^}]*left:\s*16px;/s);
  });

  it('v5.2 walk-in interiors replace Peek Inside: the 3P camera clamps inside every room, and no Peek pill is left to clip', () => {
    // The old floating pill had to be clamped into the viewport; the rooms instead clamp the chase
    // camera into the room box, for every boom direction and every zoom distance
    expect(INTERIOR_ZONES).toHaveLength(6);
    const probes: Array<[number, number]> = [
      [-0.92, 0.05], // boom swung hard left, almost level
      [-0.84, 0.92], // left and steeply above
      [0.94, -0.2], // right and slightly below the head
      [0.0, 0.0], // dead level, straight behind
    ];
    for (const zone of INTERIOR_ZONES) {
      // Violet standing just inside the doorway: the tightest spot for a chase camera
      const head = new Vector3(zone.door.x - zone.door.nx * 0.6, zone.floorY + 1.6, zone.door.z - zone.door.nz * 0.6);
      for (const [swing, pitch] of probes) {
        for (const dist of [2.5, 7, 13.2]) {
          const yaw = swing * Math.PI;
          const free = new Vector3(
            head.x + Math.sin(yaw) * Math.cos(pitch) * dist,
            head.y + Math.sin(pitch) * dist,
            head.z + Math.cos(yaw) * Math.cos(pitch) * dist,
          );
          const cam = clampCameraToInterior(zone, head, free);
          expect(insideInterior(zone, cam), `${zone.id} (${swing},${pitch}) @${dist}`).toBe(true);
          expect(cam.x, `${zone.id} left wall`).toBeGreaterThanOrEqual(zone.minX + 0.4 - 1e-9);
          expect(cam.x, `${zone.id} right wall`).toBeLessThanOrEqual(zone.maxX - 0.4 + 1e-9);
          expect(cam.z, `${zone.id} back wall`).toBeGreaterThanOrEqual(zone.minZ + 0.4 - 1e-9);
          expect(cam.z, `${zone.id} front wall`).toBeLessThanOrEqual(zone.maxZ - 0.4 + 1e-9);
          expect(cam.y, `${zone.id} roof`).toBeLessThanOrEqual(zone.ceilY - 0.3 + 1e-9);
          expect(cam.y, `${zone.id} floor`).toBeGreaterThanOrEqual(zone.floorY + 0.45 - 1e-9);
        }
      }
    }

    // The Peek Inside / Close Roof pill, its CSS and its clamp helper are gone for good
    expect(CSS).not.toMatch(/peek-cabin-pill/);
    expect(ENGINE_SRC).not.toMatch(/Peek Inside|Close Roof|computePeekPillPosition|toggleCabinCutaway|peek-cabin/);
    // The 1st-person reticle and look hint that replace it can never swallow a tap
    expect(CSS).toMatch(/\.fpv-reticle\s*\{[^}]*pointer-events:\s*none/);
    expect(CSS).toMatch(/\.fpv-look-hint\s*\{[^}]*pointer-events:\s*none/);
  });

  it('compute2DSafeLayout guarantees zero overlaps between landmarks, labels, easel, all 6 pets and crown', () => {
    const viewports: Array<[number, number]> = [
      [1440, 900],
      [1024, 600],
      [600, 1024],
    ];
    const hopScenarios = [
      [0, 0, 0, 0, 0, 0],
      [100, 100, 100, 100, 100, 100], // Peak hop (clamped by layout)
      [0, 100, 0, 100, 0, 100],
    ];

    for (const [w, h] of viewports) {
      for (const petCount of [1, 6]) {
        for (const hops of hopScenarios) {
          const layout = compute2DSafeLayout(w, h, petCount, 0, hops);
          const boxes: Array<{ name: string; rect: Rect2D }> = [
            { name: 'easel', rect: layout.easelFrameRect },
            { name: 'crown', rect: layout.crownRect },
            ...layout.landmarks.map((lm) => ({ name: `circle-${lm.label}`, rect: lm.circleRect })),
            ...layout.landmarks.map((lm) => ({ name: `label-${lm.label}`, rect: lm.labelRect })),
            ...layout.pets.map((p) => ({ name: `pet-${p.index}`, rect: p.rect })),
          ];

          for (const box of boxes) {
            expect(box.rect.left, `${w}x${h} ${box.name} left`).toBeGreaterThanOrEqual(0);
            expect(box.rect.right, `${w}x${h} ${box.name} right`).toBeLessThanOrEqual(w);
            expect(box.rect.top, `${w}x${h} ${box.name} top`).toBeGreaterThanOrEqual(0);
            expect(box.rect.bottom, `${w}x${h} ${box.name} bottom`).toBeLessThanOrEqual(h);
          }

          for (let i = 0; i < boxes.length; i++) {
            for (let j = i + 1; j < boxes.length; j++) {
              const overlap = rectsOverlap(boxes[i].rect, boxes[j].rect);
              expect(
                overlap,
                `${w}x${h} (${petCount} pets) overlap between ${boxes[i].name} and ${boxes[j].name}`,
              ).toBe(false);
            }
          }
        }
      }
    }
  });

  it('Arena 3 Make-10 Bridge does not spoil the final sum and TopHud 5/5 banner displays 30+ Min Free Creative Time', () => {
    // 1) Arena 3 Make-10 Bridge zero-spoiler copy on deliberate miss
    let state: UniverseState = createDefaultState();
    const host = document.createElement('div');
    document.body.appendChild(host);
    const mounted = mountArena3NumberQuarry(host, {
      cartridge: CARTRIDGE_2026_12_14,
      getState: () => state,
      updateState: (updater) => {
        state = updater(state);
      },
      awardGems: (amount) => {
        state = { ...state, gems: state.gems + amount };
      },
      awardBlocks: (amount) => {
        state = { ...state, blockInventory: state.blockInventory + amount };
      },
      toggleSfx: () => {},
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

    // Pass 4: each solved card holds a calm guided beat (input locked) before the next glides in
    vi.useFakeTimers();
    const submitNumber = (digits: string) => {
      for (const ch of digits) {
        host.querySelector<HTMLButtonElement>(`[data-key="${ch}"]`)?.click();
      }
      host.querySelector<HTMLButtonElement>('[data-key="submit"]')?.click();
      vi.advanceTimersByTime(900);
    };

    // v2.5 Wave B: the +6 deck is shuffled, so read each card off the screen. Answer cleanly until the
    // first card where a Make-10 Bridge applies (sum > 10, the small addend can fill the big one's ten),
    // then miss it on purpose: the bridge must coach the move WITHOUT printing the final sum.
    const readCard = () => {
      const m = /(\d+)\s*\+\s*(\d+)/.exec(host.querySelector('.fact-equation')?.textContent ?? '');
      return { a: Number(m![1]), b: Number(m![2]) };
    };
    let bridged: { a: number; b: number } | null = null;
    for (let guard = 0; guard < CARTRIDGE_2026_12_14.arena3.flashcards.length && !bridged; guard++) {
      const { a, b } = readCard();
      const big = Math.max(a, b);
      const small = Math.min(a, b);
      const need = 10 - big;
      if (a + b > 10 && need > 0 && small >= need) bridged = { a, b };
      else submitNumber(String(a + b));
    }
    expect(bridged, 'the deck holds at least one Make-10 Bridge card').not.toBeNull();
    const { a, b } = bridged!;
    const sum = a + b;
    const need = 10 - Math.max(a, b);
    const rem = Math.min(a, b) - need;
    submitNumber(String(sum - 2));

    const title = host.querySelector('.make-ten-title')?.textContent ?? '';
    expect(title).toContain(`Make-10 Bridge: Move ${need} to make 10`);
    expect(title).toContain(`10 + ${rem} = ?`);
    expect(title).not.toContain(`= ${sum}`);
    mounted.destroy?.();
    vi.useRealTimers();

    // 2) TopHud 5/5 Frostcrystal Crown banner displays 30+ Min Free Creative Time
    const appEl = document.createElement('div');
    appEl.id = 'app';
    const topBarEl = document.createElement('header');
    const dockEl = document.createElement('nav');
    const bannerEl = document.createElement('div');
    appEl.append(topBarEl, dockEl, bannerEl);
    document.body.appendChild(appEl);

    const fiveStarState: UniverseState = {
      ...createDefaultState(),
      completedArenas: [1, 2, 3, 4, 5],
    };
    const hud = new TopHudController(
      { topBarEl, dockEl, bannerEl },
      {
        getCartridge: () => CARTRIDGE_2026_12_14,
        getState: () => fiveStarState,
        getBuildState: () => ({
          active: false,
          selectedSlot: 0,
          tool: 'place',
          canUndo: false,
          placedCount: 0,
        }),
        onToggleSky: () => {},
        onToggleSfx: () => {},
        onOpenQuests: () => {},
        onToggleBuild: () => {},
        onSelectBuildSlot: () => {},
        onSetBuildTool: () => {},
        onUndoBuild: () => {},
        onClearBuild: () => {},
        onOpenShop: () => {},
        onOpenChapters: () => {},
        onOpenSettings: () => {},
      },
    );

    expect(bannerEl.hidden).toBe(false);
    expect(bannerEl.textContent).toContain('Frostcrystal Crown Ignited');
    expect(bannerEl.textContent).toContain('30+ Min Free Creative Time Unlocked');
    expect(appEl.classList.contains('has-crown-banner')).toBe(true);
    hud.destroy();
  });
});
