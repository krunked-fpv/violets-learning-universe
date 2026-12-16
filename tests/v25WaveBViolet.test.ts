// @ts-expect-error @types/node is not installed; Vitest executes tests under Node
import fs from 'node:fs';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

// Same harness as Pass 5A/5B: the engine boots for real against a stub WebGLRenderer, so the scene
// graph and the honest batch accounting are genuine.
vi.mock('three', async (importOriginal) => {
  const actual = await importOriginal<typeof import('three')>();
  class StubWebGLRenderer {
    public domElement = document.createElement('canvas');
    public shadowMap = { enabled: false, type: 0, needsUpdate: false };
    public outputColorSpace = '';
    public toneMapping = 0;
    public toneMappingExposure = 1;
    private pixelRatio = 1;
    public setPixelRatio(v: number): void {
      this.pixelRatio = v;
    }
    public getPixelRatio(): number {
      return this.pixelRatio;
    }
    public setSize(): void {}
    public render(): void {}
    public dispose(): void {}
    public getContext(): { getExtension: () => null; getParameter: () => string } {
      return { getExtension: () => null, getParameter: () => 'Stub GL' };
    }
  }
  return { ...actual, WebGLRenderer: StubWebGLRenderer };
});

import * as THREE from 'three';
import { showVaultReveal, VAULT_REVEAL_AUTO_CLOSE_MS, VAULT_REVEAL_OPEN_CLASS } from '../src/ui/vaultReveal';
import { CharacterBatch, VIOLET_PALETTE as P } from '../src/world/characterBatch';
import type { Walker } from '../src/world/violetWalk';
import { shouldShowStationPins, VoxelEngine } from '../src/world/voxelEngine';
import type { CharacterBox } from '../src/world/voxelPets';

const UNIT = 0.085;
const MAIN_TS: string = fs.readFileSync('src/main.ts', 'utf8');

interface WorldBox {
  color: number;
  pivot: THREE.Object3D;
  min: THREE.Vector3;
  max: THREE.Vector3;
  center: THREE.Vector3;
  hidden: boolean;
}

function makeBatch() {
  const batch = new CharacterBatch([]);
  const boxes = (batch as unknown as { boxes: CharacterBox[] }).boxes;
  const walker = { position: new THREE.Vector3(0, 0, 0), lift: 0, moving: false, heading: 0, velocity: 0 } as unknown as Walker;
  const world = (): WorldBox[] => {
    const m = new THREE.Matrix4();
    const pos = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    const scl = new THREE.Vector3();
    return boxes.map((b, i) => {
      batch.mesh.getMatrixAt(i, m);
      m.decompose(pos, quat, scl);
      // Express in avatar units for readable assertions (rest pose: only tiny arm tilts)
      const c = pos.clone().divideScalar(UNIT);
      const half = scl.clone().divideScalar(UNIT * 2);
      return {
        color: b.color,
        pivot: b.pivot,
        center: c,
        min: c.clone().sub(half),
        max: c.clone().add(half),
        hidden: scl.lengthSq() === 0,
      };
    });
  };
  return { batch, boxes, walker, world };
}

describe('v2.5 Wave B — Voxel Violet chibi facelift (characterBatch.ts)', () => {
  it('stays ONE instanced mesh (0 new draw calls) with every Violet box + hearth + pet eyes as instances', () => {
    const { batch, boxes } = makeBatch();
    expect(batch.mesh).toBeInstanceOf(THREE.InstancedMesh);
    expect(batch.mesh.name).toBe('violet-and-companions');
    expect(batch.mesh.count).toBe(boxes.length);
    expect(Array.isArray(batch.mesh.material)).toBe(false);
    expect(batch.mesh.material.transparent).toBe(false);
    // Violet herself + the 4-box hearth (no pets passed here)
    expect(boxes.length).toBe(batch.violetBoxCount + 4);
    expect(batch.violetBoxCount).toBeGreaterThanOrEqual(70);
  });

  it('wears the full chibi look: layered blonde bangs, back hair, bow, sparkly eyes, cheeks, smile, pink top, gingham, sneakers', () => {
    const { boxes, batch } = makeBatch();
    const violet = boxes.slice(0, batch.violetBoxCount);
    const count = (color: number) => violet.filter((b) => b.color === color).length;
    expect(count(P.hair)).toBeGreaterThanOrEqual(7); // cap + back + fringe + 3 bang locks + side curtains
    expect(count(P.hairHi)).toBe(2); // bang highlights
    expect(count(P.hairShade)).toBeGreaterThanOrEqual(3); // back layer + front locks
    expect(count(P.bowLavender)).toBe(4);
    expect(count(P.bowPink)).toBeGreaterThanOrEqual(5);
    expect(count(P.eye)).toBe(2);
    expect(count(P.iris)).toBe(2);
    // Two glints per eye (white is shared with the sneaker laces, so count only head-pivot boxes)
    expect(violet.filter((b) => b.color === P.sparkle && b.pivot === batch.root)).toHaveLength(4);
    expect(count(P.lace)).toBe(6);
    expect(count(P.blush)).toBe(2);
    expect(count(P.mouth)).toBe(3); // smile: center + upturned corners
    expect(count(P.top)).toBe(3); // torso + two puffy sleeves
    expect(count(P.pants)).toBe(2);
    expect(count(P.gingham)).toBe(6); // per leg: 1 vertical + 2 horizontal bands
    expect(count(P.ginghamCross)).toBe(4);
    expect(count(P.sneaker)).toBe(2);
    expect(count(P.sole)).toBe(2);
    expect(count(P.sneakerToe)).toBe(2);
  });

  it('rest pose geometry: separated legs, arms clear of the torso, feet on the ground, snug crown', () => {
    const { batch, walker, world } = makeBatch();
    batch.update(walker, 0, false, true, false, false);
    const w = world();
    const root = batch.root;

    const pants = w.filter((b) => b.color === P.pants).sort((a, b) => a.center.x - b.center.x);
    expect(pants).toHaveLength(2);
    expect(pants[0].max.x).toBeLessThan(pants[1].min.x); // a real gap between the legs

    const torso = w.find((b) => b.color === P.top && b.pivot === root)!;
    const sleeves = w.filter((b) => b.color === P.top && b.pivot !== root);
    expect(sleeves).toHaveLength(2);
    for (const s of sleeves) expect(Math.abs(s.center.x) - (s.max.x - s.min.x) / 2).toBeGreaterThan(torso.max.x);

    const soles = w.filter((b) => b.color === P.sole);
    for (const s of soles) expect(s.min.y).toBeCloseTo(0, 5);

    const head = w.find((b) => b.color === P.skin && b.pivot === root)!;
    const cap = w.filter((b) => b.color === P.hair).reduce((a, b) => (b.max.y > a.max.y ? b : a));
    const band = w.find((b) => b.color === P.crownBand)!;
    // Chibi proportions: the head is taller than the torso
    expect(head.max.y - head.min.y).toBeGreaterThan(torso.max.y - torso.min.y);
    // Snug: the band overlaps the hair cap a little (never floating, never sunk into the face)
    expect(band.min.y).toBeLessThan(cap.max.y);
    expect(band.min.y).toBeGreaterThan(cap.max.y - 0.5);
    expect(band.min.y).toBeGreaterThan(head.max.y);
    expect(band.max.x - band.min.x).toBeLessThanOrEqual(cap.max.x - cap.min.x);

    // Eyes sit below the bangs and are big (>= 2x2.5 units)
    const eyes = w.filter((b) => b.color === P.eye);
    for (const e of eyes) {
      expect(e.max.x - e.min.x).toBeGreaterThanOrEqual(2);
      expect(e.max.y - e.min.y).toBeGreaterThanOrEqual(2.5);
      expect(e.min.y).toBeGreaterThan(head.min.y);
    }
  });

  it('crown hides when not crowned, everything hides in first person, and the limbs swing in opposition', () => {
    const { batch, walker, world } = makeBatch();
    const crownColors = new Set<number>([P.crownBand, P.crownPoint, P.crownGem, P.crownHeartGem]);
    batch.update(walker, 0, false, false, false, false);
    const crown = world().filter((b) => crownColors.has(b.color));
    expect(crown.length).toBeGreaterThanOrEqual(10);
    expect(crown.every((b) => b.hidden)).toBe(true);
    expect(world().find((b) => b.color === P.hair)!.hidden).toBe(false);

    batch.update(walker, 0, true, true, false, false);
    expect(world().slice(0, batch.violetBoxCount).every((b) => b.hidden)).toBe(true);

    (walker as unknown as { moving: boolean }).moving = true;
    batch.update(walker, 0.1, false, true, false, false);
    const soles = world().filter((b) => b.color === P.sole).sort((a, b) => a.center.x - b.center.x);
    // One foot swings forward while the other swings back
    expect(Math.sign(soles[0].center.z - 0.5)).not.toBe(Math.sign(soles[1].center.z - 0.5));
  });
});

describe('v2.5 Wave B — Station Pins hide while the "Mystery Vault unlocked!" card is visible', () => {
  afterEach(() => {
    vi.useRealTimers();
    document.body.innerHTML = '';
  });

  it('shouldShowStationPins: the reveal card is one more Hub-only gate (optional, backwards compatible)', () => {
    const hub = { tier: 'ultra-4k' as const, focusMode: false, buildMode: false, overlayOpen: false, cutawayOpen: false, celebrating: false };
    expect(shouldShowStationPins(hub)).toBe(true);
    expect(shouldShowStationPins({ ...hub, revealOpen: false })).toBe(true);
    expect(shouldShowStationPins({ ...hub, revealOpen: true })).toBe(false);
  });

  it('showVaultReveal: open → pins hidden; the button closes once, runs Try-my-blocks, and the timer never double-fires', () => {
    vi.useFakeTimers();
    const stage = document.createElement('main');
    document.body.appendChild(stage);
    const onOpenChange = vi.fn();
    const onTryBlocks = vi.fn();
    const handle = showVaultReveal(stage, { onOpenChange, onTryBlocks });
    expect(onOpenChange).toHaveBeenNthCalledWith(1, true);
    expect(stage.classList.contains(VAULT_REVEAL_OPEN_CLASS)).toBe(true);
    expect(stage.querySelector('.vault-reveal')!.textContent).toContain('Mystery Vault unlocked!');
    expect(handle.isOpen()).toBe(true);

    stage.querySelector<HTMLButtonElement>('.vault-reveal button')!.click();
    expect(onTryBlocks).toHaveBeenCalledTimes(1);
    expect(onOpenChange).toHaveBeenNthCalledWith(2, false);
    expect(stage.querySelector('.vault-reveal')).toBeNull();
    expect(stage.classList.contains(VAULT_REVEAL_OPEN_CLASS)).toBe(false);
    vi.advanceTimersByTime(VAULT_REVEAL_AUTO_CLOSE_MS + 100);
    handle.close();
    expect(onOpenChange).toHaveBeenCalledTimes(2);
  });

  it('showVaultReveal: the 6.5s auto-close path also brings the pins back exactly once', () => {
    vi.useFakeTimers();
    const stage = document.createElement('main');
    document.body.appendChild(stage);
    const onOpenChange = vi.fn();
    showVaultReveal(stage, { onOpenChange, onTryBlocks: () => undefined });
    vi.advanceTimersByTime(VAULT_REVEAL_AUTO_CLOSE_MS - 1);
    expect(stage.querySelector('.vault-reveal')).not.toBeNull();
    vi.advanceTimersByTime(1);
    expect(stage.querySelector('.vault-reveal')).toBeNull();
    expect(onOpenChange.mock.calls).toEqual([[true], [false]]);
  });

  it('main.ts routes revealVault through showVaultReveal → engine.setVaultRevealOpen (no stray remove() timers)', () => {
    const fn = MAIN_TS.slice(MAIN_TS.indexOf('const revealVault'), MAIN_TS.indexOf('const commitState'));
    expect(fn).toContain('showVaultReveal(stageEl');
    expect(fn).toMatch(/onOpenChange:\s*\(open\)\s*=>\s*engine\.setVaultRevealOpen\(open\)/);
    expect(fn).not.toContain('reveal.remove()');
    expect(fn).not.toContain('setTimeout');
  });
});

describe('v2.5 Wave B — real engine: pins step aside for the Vault reveal; batch budget holds', () => {
  let host: HTMLDivElement;
  let engine: VoxelEngine;
  let clock = 1000;
  let rafQueue: ((now: number) => void)[] = [];
  const step = (frames: number, ms = 16): void => {
    for (let i = 0; i < frames; i++) {
      clock += ms;
      const due = rafQueue;
      rafQueue = [];
      for (const cb of due) cb(clock);
    }
  };
  const fake2d = (canvas: HTMLCanvasElement): unknown => {
    const fn = (): unknown => proxy;
    const proxy: unknown = new Proxy(fn, {
      get: (_t, key) => (key === 'canvas' ? canvas : key === 'width' ? 10 : key === 'data' ? new Uint8ClampedArray(4) : proxy),
      set: () => true,
      apply: () => proxy,
    });
    return proxy;
  };

  beforeAll(() => {
    vi.stubGlobal('requestAnimationFrame', (cb: (now: number) => void) => {
      rafQueue.push(cb);
      return rafQueue.length;
    });
    vi.stubGlobal('cancelAnimationFrame', () => {
      rafQueue = [];
    });
    vi.spyOn(performance, 'now').mockImplementation(() => clock);
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement, kind: string) {
      return (kind === '2d' ? fake2d(this) : null) as never;
    });
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1280 });
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 720 });
    document.body.innerHTML = '';
    host = document.createElement('div');
    document.body.appendChild(host);
    engine = new VoxelEngine(
      host,
      { onSelectLandmark: () => undefined, onTapPet: () => undefined },
      {
        qualityTier: 'ultra-4k',
        skyMode: 'aurora',
        completedArenas: [1, 2, 3, 4, 5],
        unlockedPets: ['pip', 'mochi', 'luna', 'waddles', 'clover', 'sparkle'],
        unlockedDecor: ['lanterns', 'aurora_arch', 'wishing_fountain', 'snowman_trio'],
        readyCheckDone: true,
        mosaicPixels: '',
        vaultClaimed: true,
        crownEquipped: true,
      },
    );
    engine.syncProgression([1, 2, 3, 4, 5], null);
    step(60);
  }, 120_000);

  afterAll(() => {
    engine.dispose();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('boots the crowned 5/5 Ultra scene with the chibi Violet at <= 80 combined draw batches', () => {
    const t = engine.getTelemetry();
    expect(t.tier).toBe('ultra-4k');
    expect(t.batchCount).toBeLessThanOrEqual(80);
    const characters = (engine as unknown as { characters?: CharacterBatch }).characters;
    expect(characters?.mesh.name).toBe('violet-and-companions');
    expect(characters?.mesh.parent).not.toBeNull();
    // Truthful number for the Wave B closeout packet
    console.info(`[v2.5 Wave B] Ultra 4K crowned 5/5 combined batchCount = ${t.batchCount}`);
  });

  it('setVaultRevealOpen hides the pin layer immediately and restores it on close (idempotent)', () => {
    // Grounded boot starts in explore-3p; switch to Sky-Map where Station Pins are active
    engine.resetCameraView();
    const layer = host.querySelector<HTMLElement>('.station-pin-layer');
    expect(layer).not.toBeNull();
    const hidden = (): boolean => engine.getProgressionSnapshot().pinsHidden && Boolean(layer?.hidden);
    expect(hidden()).toBe(false);
    engine.setVaultRevealOpen(true);
    expect(engine.isVaultRevealOpen()).toBe(true);
    expect(hidden()).toBe(true);
    engine.setVaultRevealOpen(true);
    expect(hidden()).toBe(true);
    engine.setVaultRevealOpen(false);
    expect(hidden()).toBe(false);
    // Other gates still win while the card is down
    engine.setVaultRevealOpen(true);
    engine.setOverlayPaused(true);
    engine.setVaultRevealOpen(false);
    expect(hidden()).toBe(true);
    engine.setOverlayPaused(false);
    expect(hidden()).toBe(false);
  });
});
