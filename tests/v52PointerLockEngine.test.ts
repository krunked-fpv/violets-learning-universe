import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { INTERIOR_ZONES, type FrostcrystalIslandSpec } from '../src/world/frostcrystalIsland';
import { CHOP_REGROW_SECONDS, type ChopProp, type Harvest } from '../src/world/harvest';
import { INTERIOR_PROP_REACH, insideInterior, type InteriorZone } from '../src/world/livingWorld';
import { TopHudController } from '../src/ui/TopHud';
import { createDefaultState } from '../src/state/storage';
import { CARTRIDGE_2026_12_14 } from '../src/weeks/2026-12-14';
import type { VoxelPetInstance } from '../src/world/voxelPets';
import type { Walker } from '../src/world/violetWalk';

let sceneBatches = 0;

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
    public render(scene: import('three').Scene): void {
      let batches = 0;
      scene.traverse((o) => {
        const drawable = o as import('three').Mesh;
        if (!drawable.material) return;
        for (const m of Array.isArray(drawable.material) ? drawable.material : [drawable.material]) {
          if (m.visible) batches += m.transparent && m.side === actual.DoubleSide && !m.forceSinglePass ? 2 : 1;
        }
      });
      sceneBatches = batches;
    }
    public dispose(): void {}
    public getContext(): { getExtension: () => null; getParameter: () => string } {
      return { getExtension: () => null, getParameter: () => 'Stub GL' };
    }
  }
  return { ...actual, WebGLRenderer: StubWebGLRenderer };
});

import * as THREE from 'three';
import {
  EXPLORE_3P_MIN_DISTANCE,
  POINTER_LOCK_PITCH,
  POINTER_LOCK_SPIKE,
  POINTER_LOCK_YAW,
  VoxelEngine,
  pointerLookDelta,
} from '../src/world/voxelEngine';

vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);

const VOID_Y = -100;
const MOSAIC = '0'.repeat(256);
type Island = FrostcrystalIslandSpec;

describe('v5.2 — pointerLookDelta (raw mouse look + spike guard)', () => {
  it('steers yaw / pitch from movementX / movementY and ignores any single-event spike above 250px', () => {
    expect(POINTER_LOCK_SPIKE).toBe(250);
    expect(pointerLookDelta(40, -20)).toEqual({ yaw: -40 * POINTER_LOCK_YAW, pitch: -20 * POINTER_LOCK_PITCH });
    expect(pointerLookDelta(250, -250)).not.toBeNull(); // exactly on the limit still counts
    expect(pointerLookDelta(251, 0)).toBeNull();
    expect(pointerLookDelta(-251, 0)).toBeNull();
    expect(pointerLookDelta(3, 251)).toBeNull();
    expect(pointerLookDelta(3, -4000)).toBeNull();
    expect(pointerLookDelta(0, 0)).toBeNull();
    expect(pointerLookDelta(Number.NaN, 4)).toBeNull();
    expect(pointerLookDelta(4, Number.POSITIVE_INFINITY)).toBeNull();
  });
});

describe('v5.2 — live engine: 1st-person pointer lock, choppable trees, six walk-in interiors, <= 80 batches', () => {
  let host: HTMLDivElement;
  let hudButton: HTMLButtonElement;
  let engine: VoxelEngine;
  let hud: TopHudController | undefined;
  const chime = vi.fn();
  let clockMs = 1000;
  let rafQueue: FrameRequestCallback[] = [];
  let lockElement: Element | null = null;
  let refuseLock = false;
  const requestLock = vi.fn();
  const exitLock = vi.fn();
  const chops: { kind: string; hit: number; broke: boolean; blocks: number }[] = [];
  const collected: Harvest[] = [];
  const rooms: (string | null)[] = [];
  const propsUsed: { prop: string; zone: string; label: string }[] = [];
  const selected: number[] = [];

  interface Priv {
    walker: Walker;
    pets: VoxelPetInstance[];
    updateWalk(dt: number, nowMs: number): void;
    island: Island;
    zoom: number;
    yaw: number;
    pitch: number;
    camera: THREE.PerspectiveCamera;
    scene: THREE.Scene;
    renderer: { domElement: HTMLCanvasElement };
    harvest: { props: ChopProp[]; swing: number };
  }
  const priv = (): Priv => engine as unknown as Priv;
  const canvas = (): HTMLCanvasElement => priv().renderer.domElement;
  const look = () => engine.getQaSceneSnapshot().exploration;

  const step = (frames: number, dtMs = 16): void => {
    for (let f = 0; f < frames; f++) {
      clockMs += dtMs;
      const batch = rafQueue;
      rafQueue = [];
      for (const cb of batch) cb(clockMs);
    }
  };
  const key = (k: string): void => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key: k }));
    window.dispatchEvent(new KeyboardEvent('keyup', { key: k }));
  };
  const pointer = (type: 'pointerdown' | 'pointermove' | 'pointerup', x = 640, y = 360, pointerType?: string, target: Element = canvas()): void => {
    const e = new MouseEvent(type, { clientX: x, clientY: y, button: 0, bubbles: true, cancelable: true });
    Object.defineProperty(e, 'pointerId', { value: 1 });
    if (pointerType) Object.defineProperty(e, 'pointerType', { value: pointerType });
    target.dispatchEvent(e);
  };
  const click = (x = 640, y = 360, pointerType?: string): void => {
    pointer('pointerdown', x, y, pointerType);
    pointer('pointerup', x, y, pointerType);
  };
  /** A raw `mousemove` as the browser delivers it while the pointer is locked. */
  const mouseLook = (dx: number, dy: number, buttons = 0): void => {
    const e = new MouseEvent('mousemove', { buttons, bubbles: true });
    Object.defineProperty(e, 'movementX', { value: dx });
    Object.defineProperty(e, 'movementY', { value: dy });
    document.dispatchEvent(e);
  };
  /** What pressing Esc does in a real browser: the lock drops and `pointerlockchange` fires. */
  const pressEscape = (): void => {
    lockElement = null;
    document.dispatchEvent(new Event('pointerlockchange'));
  };
  const sync = (done: number[], crowned = false, activePetId = 'pip'): void => {
    engine.syncProgress({
      completedArenas: done,
      activePetId,
      unlockedPets: crowned ? ['pip', 'mochi', 'luna', 'waddles', 'clover', 'sparkle'] : ['pip'],
      unlockedDecor: crowned ? ['lanterns', 'aurora_arch', 'wishing_fountain', 'snowman_trio'] : [],
      readyCheckDone: true,
      mosaicPixels: MOSAIC,
      placedBlocks: [],
      vaultClaimed: crowned,
      crownEquipped: crowned,
      skyCrates: done,
      wardrobe: crowned ? ['cape', 'hat', 'wings'] : [],
    });
  };
  const refreshMatrices = (): void => {
    priv().scene.updateMatrixWorld(true); // what a real WebGLRenderer.render() does every frame
    priv().camera.updateMatrixWorld(true);
  };
  /** A decorative prop in the Sanctuary with open ground round it and nothing else to swing at nearby. */
  const openProp = (kind: ChopProp['kind'], skip: readonly number[] = []): ChopProp => {
    const map = priv().island.walkMap;
    const found = priv().harvest.props.find((c) =>
      c.kind === kind && !skip.includes(c.id) && c.cells.length > 0 && Math.hypot(c.x, c.z) < 28 && Math.hypot(c.x, c.z) > 9 &&
      [[0, 2], [0, 2.5], [0, -2], [2, 0], [-2, 0], [1.5, 1.5], [-1.5, -1.5]].every(([dx, dz]) => map.height(c.x + dx, c.z + dz) > VOID_Y) &&
      priv().harvest.props.every((o) => o === c || Math.hypot(o.x - c.x, o.z - c.z) > 3.2));
    if (!found) throw new Error(`no open ${kind} in the Sanctuary`);
    return found;
  };
  /** Stands Violet 2u south of a prop, facing it dead level. */
  const faceProp = (prop: ChopProp): void => {
    const p = priv();
    const spot = new THREE.Vector3(prop.x, p.island.walkMap.height(prop.x, prop.z + 2), prop.z + 2);
    p.walker.relocate(spot);
    p.yaw = 0; // looking toward -Z
    p.pitch = 0;
    step(4);
    refreshMatrices();
  };

  beforeAll(() => {
    vi.stubGlobal('performance', { now: () => clockMs });
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
      rafQueue.push(cb);
      return rafQueue.length;
    });
    vi.stubGlobal('cancelAnimationFrame', () => {});

    host = document.createElement('div');
    Object.defineProperty(host, 'clientWidth', { configurable: true, value: 1280 });
    Object.defineProperty(host, 'clientHeight', { configurable: true, value: 720 });
    document.body.appendChild(host);
    hudButton = document.createElement('button');
    hudButton.className = 'dock-action';
    document.body.appendChild(hudButton);

    engine = new VoxelEngine(
      host,
      {
        onGear: () => hud?.render(),
        onHome: chime,
        onStuck: stuck => hud?.setStuck(stuck),
        onSelectLandmark: (arenaIndex) => {
          selected.push(arenaIndex);
        },
        onTapPet: () => {},
        onChop: (kind, hit, broke, blocks) => {
          chops.push({ kind, hit, broke, blocks });
        },
        onCollect: (loot) => {
          collected.push(loot);
        },
        onInterior: (zone) => {
          rooms.push(zone ? zone.id : null);
        },
        onInteriorProp: (prop, zone, label) => {
          propsUsed.push({ prop, zone, label });
        },
      },
      {
        qualityTier: 'ultra-4k',
        renderDistance: 16,
        skyMode: 'day',
        completedArenas: [],
        unlockedPets: ['pip'],
        unlockedDecor: [],
        readyCheckDone: false,
        mosaicPixels: MOSAIC,
        placedBlocks: [],
      },
    );
    step(4);

    // A browser-faithful Pointer Lock API on top of jsdom (which has none)
    Object.defineProperty(document, 'pointerLockElement', { configurable: true, get: () => lockElement });
    requestLock.mockImplementation(() => {
      if (refuseLock) return Promise.reject(new Error('NotAllowedError'));
      lockElement = canvas();
      document.dispatchEvent(new Event('pointerlockchange'));
      return Promise.resolve();
    });
    exitLock.mockImplementation(() => {
      if (!lockElement) return;
      lockElement = null;
      document.dispatchEvent(new Event('pointerlockchange'));
    });
    (canvas() as unknown as { requestPointerLock: () => Promise<void> }).requestPointerLock = requestLock;
    (document as unknown as { exitPointerLock: () => void }).exitPointerLock = exitLock;
    vi.spyOn(canvas(), 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 1280, 720));
  }, 120_000);

  afterAll(() => {
    engine.dispose();
    host.remove();
    hudButton.remove();
    delete (document as unknown as { pointerLockElement?: unknown }).pointerLockElement;
    delete (document as unknown as { exitPointerLock?: unknown }).exitPointerLock;
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('has zero Peek Inside / Close Roof controls: no pill, no `C` roof shortcut, no cutaway gear', () => {
    expect(engine.getTelemetry().gear).toBe('explore-3p');
    expect(host.querySelector('.peek-cabin-pill, [data-action="peek-cabin"]')).toBeNull();
    expect(document.body.textContent ?? '').not.toMatch(/Peek Inside|Close Roof/);
    expect('toggleCabinCutaway' in engine).toBe(false);
    expect('cabinCutaway' in priv().island).toBe(false);
    const before = priv().camera.position.clone();
    key('c');
    step(30);
    expect(engine.getTelemetry().gear).toBe('explore-3p');
    expect(priv().camera.position.distanceTo(before)).toBeLessThan(0.05);
    expect(document.body.textContent ?? '').not.toMatch(/Peek Inside|Close Roof/);
    // The reticle and the look hint exist as plain DOM (0 extra 3D batches) and stay hidden in 3rd person
    expect(host.querySelectorAll('.fpv-reticle')).toHaveLength(1);
    expect(host.querySelectorAll('.fpv-look-hint')).toHaveLength(1);
    expect(look()).toMatchObject({ pointerLocked: false, reticle: false, lookHint: false });
    expect(look().interiors).toEqual(INTERIOR_ZONES.map((z) => z.id));
  });

  it('V enters explore-1p and requests pointer lock; raw mousemove (buttons 0) steers, spikes are ignored', () => {
    const p = priv();
    const batches3p = engine.getTelemetry().batchCount;
    key('v');
    step(4);
    expect(engine.getTelemetry().gear).toBe('explore-1p');
    expect(requestLock).toHaveBeenCalledTimes(1);
    expect(requestLock.mock.instances[0]).toBe(canvas());
    expect(engine.isPointerLocked()).toBe(true);
    expect(engine.getTelemetry().pointerLocked).toBe(true);
    expect(look()).toMatchObject({ pointerLocked: true, reticle: true, lookHint: false });
    const reticle = host.querySelector<HTMLElement>('.fpv-reticle')!;
    expect(reticle.hidden).toBe(false);
    expect(reticle.getAttribute('aria-hidden')).toBe('true');

    // No click-hold: a plain mouse move turns her head
    p.yaw = 0.4;
    p.pitch = 0.1;
    mouseLook(40, -20);
    expect(p.yaw).toBeCloseTo(0.4 - 40 * POINTER_LOCK_YAW, 10);
    expect(p.pitch).toBeCloseTo(0.1 - 20 * POINTER_LOCK_PITCH, 10);
    mouseLook(-100, 60);
    expect(p.yaw).toBeCloseTo(0.4 + 60 * POINTER_LOCK_YAW, 10);
    expect(p.pitch).toBeCloseTo(0.1 + 40 * POINTER_LOCK_PITCH, 10);

    // Spike guard: one wild event (browser warp, focus glitch) never whips the camera round
    const yaw = p.yaw;
    const pitch = p.pitch;
    for (const [dx, dy] of [[251, 0], [-900, 3], [4, 251], [0, -1200], [3000, 3000]]) mouseLook(dx, dy);
    expect(p.yaw).toBe(yaw);
    expect(p.pitch).toBe(pitch);
    // A held button is a drag, not a look
    mouseLook(30, 30, 1);
    expect(p.yaw).toBe(yaw);
    expect(p.pitch).toBe(pitch);
    // Pitch stays inside the same limits as the drag look
    for (let i = 0; i < 40; i++) mouseLook(0, 240);
    expect(p.pitch).toBeCloseTo(1.32, 10);
    for (let i = 0; i < 60; i++) mouseLook(0, -240);
    expect(p.pitch).toBeCloseTo(-0.85, 10);
    p.pitch = 0;

    // The crosshair is DOM: the 1st-person view costs no extra draw batch for it
    step(4);
    expect(engine.getTelemetry().batchCount).toBe(sceneBatches);
    expect(engine.getTelemetry().batchCount).toBeLessThanOrEqual(Math.max(80, batches3p));

    // Mouse look does nothing once she is back in 3rd person
    key('v');
    step(4);
    expect(engine.getTelemetry().gear).toBe('explore-3p');
    const yaw3p = p.yaw;
    mouseLook(40, 40);
    expect(p.yaw).toBe(yaw3p);
  });

  it('calls exitPointerLock() on V, on M (Sky-Map), on any overlay / Arena focus and on Build overview', () => {
    const lockIn1p = (): void => {
      if (engine.getTelemetry().gear !== 'explore-1p') key('v');
      else click();
      step(4);
      expect(engine.getTelemetry().gear).toBe('explore-1p');
      expect(engine.isPointerLocked()).toBe(true);
      exitLock.mockClear();
    };
    const released = (why: string): void => {
      expect(exitLock, why).toHaveBeenCalledTimes(1);
      expect(engine.isPointerLocked(), why).toBe(false);
      expect(document.pointerLockElement, why).toBeNull();
      expect(look().reticle, why).toBe(false);
    };

    // V -> explore-3p
    lockIn1p();
    key('v');
    step(4);
    released('V to 3rd person');
    expect(engine.getTelemetry().gear).toBe('explore-3p');
    expect(look().lookHint).toBe(false);

    // M -> Sky-Map
    lockIn1p();
    key('m');
    released('M to Sky-Map');
    step(90);
    expect(engine.getTelemetry().gear).toBe('gods-eye');
    key('m');
    step(90);
    expect(engine.getTelemetry().gear).toBe('explore-3p');

    // Any overlay (Sanctuary, Chapters, Settings, modal): the cursor is free before the glass lands
    lockIn1p();
    engine.setOverlayPaused(true);
    released('overlay opened');
    expect(look().lookHint).toBe(false);
    // ...and nothing can re-lock it or steer the view from underneath the overlay
    requestLock.mockClear();
    click();
    mouseLook(50, 50);
    expect(requestLock).not.toHaveBeenCalled();
    engine.setOverlayPaused(false);
    step(4);
    expect(engine.getTelemetry().gear).toBe('explore-1p');
    expect(look()).toMatchObject({ pointerLocked: false, reticle: false, lookHint: true });

    // An Arena Focus Studio
    lockIn1p();
    engine.setFocusMode(true);
    released('arena focus');
    expect(look().lookHint).toBe(false);
    engine.setFocusMode(false);

    // Build overview
    lockIn1p();
    engine.setBuildMode(true);
    released('build overview');
    step(90);
    expect(engine.getTelemetry().gear).toBe('build');
    engine.setBuildMode(false);
    step(120);
    if (engine.getTelemetry().gear !== 'explore-3p') {
      key('m');
      step(120);
    }
    expect(engine.getTelemetry().gear).toBe('explore-3p');
    expect(engine.isPointerLocked()).toBe(false);
  });

  it('unlocked 1st person: HUD clicks never steal the lock; a click on the world re-locks and is swallowed', () => {
    const p = priv();
    const tree = openProp('tree');
    key('v');
    step(4);
    expect(engine.isPointerLocked()).toBe(true);
    faceProp(tree);

    // Esc hands the cursor back; the desktop hint pill appears and the reticle goes
    pressEscape();
    expect(engine.isPointerLocked()).toBe(false);
    expect(engine.getTelemetry().gear).toBe('explore-1p');
    const hint = host.querySelector<HTMLElement>('.fpv-look-hint')!;
    expect(hint.hidden).toBe(false);
    expect(hint.textContent).toBe('Click world to look · Esc for cursor');
    expect(look()).toMatchObject({ pointerLocked: false, reticle: false, lookHint: true });
    // Unlocked mouse moves do not steer
    const yaw = p.yaw;
    mouseLook(40, 0);
    expect(p.yaw).toBe(yaw);

    // Clicking a HUD dock button works directly and does not grab the mouse
    requestLock.mockClear();
    let hudClicks = 0;
    hudButton.addEventListener('click', () => hudClicks++);
    pointer('pointerdown', 40, 700, 'mouse', hudButton);
    pointer('pointerup', 40, 700, 'mouse', hudButton);
    hudButton.click();
    expect(hudClicks).toBe(1);
    expect(requestLock).not.toHaveBeenCalled();
    expect(engine.isPointerLocked()).toBe(false);

    // Clicking the 3D world re-acquires the lock, and that one click does nothing else:
    // no swing at the tree dead ahead, no tap-to-walk, no station opened
    chops.length = 0;
    selected.length = 0;
    const at = p.walker.position.clone();
    refreshMatrices();
    click();
    expect(requestLock).toHaveBeenCalledTimes(1);
    expect(engine.isPointerLocked()).toBe(true);
    expect(look()).toMatchObject({ pointerLocked: true, reticle: true, lookHint: false });
    expect(chops).toEqual([]);
    expect(selected).toEqual([]);
    expect(p.harvest.swing).toBe(0);
    step(20);
    expect(p.walker.position.distanceTo(at)).toBeLessThan(1e-6);
    expect(tree.hits).toBe(0);

    // The very next click is a real one: it lands at the centre reticle, wherever the hidden cursor is
    refreshMatrices();
    click(37, 19);
    expect(chops).toEqual([{ kind: 'tree', hit: 1, broke: false, blocks: 0 }]);
    expect(tree.hits).toBe(1);
    key('v');
    step(60 * 5); // back in 3rd person; the wobble settles and the tree returns to the static batch
    expect(tree.live).toBe(false);
    expect(tree.hits).toBe(0);
  });

  it('a browser that refuses the lock keeps click-drag look and taps (rejected promises are ignored)', async () => {
    const p = priv();
    const settle = async (): Promise<void> => {
      for (let i = 0; i < 4; i++) await Promise.resolve();
      clockMs += 1000;
    };
    p.walker.relocate(p.island.anchors.spawn.clone());
    refuseLock = true;
    try {
      requestLock.mockClear();
      key('v');
      step(4);
      await settle();
      expect(engine.getTelemetry().gear).toBe('explore-1p');
      expect(requestLock).toHaveBeenCalledTimes(1);
      expect(engine.isPointerLocked()).toBe(false);
      expect(look()).toMatchObject({ pointerLocked: false, reticle: false });

      // The same press that asked for the lock is already a working click-drag look
      p.yaw = 0;
      p.pitch = 0;
      pointer('pointerdown', 600, 300);
      expect(requestLock).toHaveBeenCalledTimes(2);
      pointer('pointermove', 660, 320);
      expect(p.yaw).toBeCloseTo(-60 * 0.007, 10);
      expect(p.pitch).toBeCloseTo(20 * 0.004, 10);
      await settle();
      pointer('pointerup', 660, 320);
      expect(engine.isPointerLocked()).toBe(false);

      // After three refusals in a row the world stops asking and the "click to look" pill goes away
      click();
      await settle();
      expect(requestLock).toHaveBeenCalledTimes(3);
      expect(look().lookHint).toBe(false);
      click();
      click();
      expect(requestLock).toHaveBeenCalledTimes(3);
      p.yaw = 0;
      pointer('pointerdown', 600, 300);
      pointer('pointermove', 700, 300);
      pointer('pointerup', 700, 300);
      expect(p.yaw).toBeCloseTo(-100 * 0.007, 10);
    } finally {
      refuseLock = false;
    }
    // `V` always tries again; the first success brings the full pointer-lock flow back
    p.walker.stop();
    key('v');
    step(4);
    expect(engine.getTelemetry().gear).toBe('explore-3p');
    key('v');
    step(4);
    expect(engine.isPointerLocked()).toBe(true);
    pressEscape();
    expect(look()).toMatchObject({ pointerLocked: false, lookHint: true });
    key('v');
    step(4);
    expect(engine.getTelemetry().gear).toBe('explore-3p');
  });

  it('never requests pointer lock for touch: touch-drag look and the touch HUD toggle stay intact', () => {
    const p = priv();
    requestLock.mockClear();
    p.walker.relocate(p.island.anchors.spawn.clone()); // open lawn: nothing to chop under a stray tap
    step(4);
    // A finger taps the HUD view toggle: 1st person, but no lock and no desktop hint
    pointer('pointerdown', 40, 700, 'touch', hudButton);
    engine.togglePerspective();
    step(4);
    expect(engine.getTelemetry().gear).toBe('explore-1p');
    expect(requestLock).not.toHaveBeenCalled();
    expect(engine.isPointerLocked()).toBe(false);
    expect(look()).toMatchObject({ pointerLocked: false, reticle: false, lookHint: false });

    // Touch-drag on the world steers exactly as before, and still never asks for the lock
    p.yaw = 0;
    p.pitch = 0;
    pointer('pointerdown', 600, 300, 'touch');
    pointer('pointermove', 700, 340, 'touch');
    expect(p.yaw).toBeCloseTo(-100 * 0.007, 10);
    expect(p.pitch).toBeCloseTo(40 * 0.004, 10);
    pointer('pointerup', 700, 340, 'touch');
    click(640, 360, 'touch');
    expect(requestLock).not.toHaveBeenCalled();
    expect(engine.isPointerLocked()).toBe(false);

    // The same canvas with a mouse does lock
    p.walker.stop();
    click(640, 360, 'mouse');
    expect(requestLock).toHaveBeenCalledTimes(1);
    expect(engine.isPointerLocked()).toBe(true);
    key('v');
    step(4);
    expect(engine.getTelemetry().gear).toBe('explore-3p');
    p.walker.stop();
  });

  it('a fresh zoom-in at the closest chase distance steps into 1st person (and scrolling out steps back)', () => {
    const p = priv();
    const wheel = (deltaY: number, times: number): void => {
      for (let i = 0; i < times; i++) canvas().dispatchEvent(new WheelEvent('wheel', { deltaY, cancelable: true }));
    };
    requestLock.mockClear();
    exitLock.mockClear();
    step(30);
    // One long scroll burst only ever zooms: it stops at the closest chase view
    wheel(-120, 160);
    expect(p.zoom).toBe(EXPLORE_3P_MIN_DISTANCE);
    expect(engine.getTelemetry().gear).toBe('explore-3p');
    expect(requestLock).not.toHaveBeenCalled();
    // A new scroll-in gesture from there is the zoom-in entry to 1st person (a user gesture: it locks)
    step(30);
    wheel(-120, 3);
    expect(engine.getTelemetry().gear).toBe('explore-1p');
    expect(requestLock).toHaveBeenCalledTimes(1);
    expect(engine.isPointerLocked()).toBe(true);
    // Scrolling back out returns to the chase camera and frees the mouse
    step(30);
    wheel(120, 1);
    expect(engine.getTelemetry().gear).toBe('explore-3p');
    expect(exitLock).toHaveBeenCalledTimes(1);
    expect(engine.isPointerLocked()).toBe(false);
    wheel(120, 12);
    step(30);
  });

  it('chops a tree at the reticle in 3 swings: wobble, +2..+4 blocks (0 Gems), WalkMap cleared at once, regrows off her feet', () => {
    const p = priv();
    const map = p.island.walkMap;
    const tree = openProp('tree');
    step(60 * 5); // any earlier wobble has settled
    expect(tree).toMatchObject({ hits: 0, live: false, cooldown: 0, growth: 1 });
    const blockedBefore = map.height(tree.x, tree.z);
    expect(blockedBefore, 'the standing trunk blocks its cell').toBeLessThan(VOID_Y);
    expect(look().choppables).toBe(p.island.choppables.length);
    expect(look().chopped).toBe(0);

    key('v');
    step(4);
    expect(engine.isPointerLocked()).toBe(true);
    faceProp(tree);
    chops.length = 0;
    collected.length = 0;
    const batches = engine.getTelemetry().batchCount;
    const prompt = host.querySelector<HTMLButtonElement>('.walk-prompt')!;
    step(2);
    expect(prompt.hidden).toBe(false);
    expect(prompt.textContent).toBe('Snow Pine   ◇◇◇');

    // Swing 1: the tree leaves the static batch and wobbles in the shared Meadow pool
    refreshMatrices();
    click();
    expect(chops).toEqual([{ kind: 'tree', hit: 1, broke: false, blocks: 0 }]);
    expect(tree.live).toBe(true);
    expect(tree.flash).toBe(1);
    expect(p.harvest.swing).toBe(1);
    expect(p.island.setChoppableHidden(tree.id, true), 'already hidden in the static batch').toBe(false);
    expect(map.height(tree.x, tree.z), 'still standing: still solid').toBeLessThan(VOID_Y);
    step(8);
    expect(tree.flash).toBeLessThan(1);
    expect(tree.flash).toBeGreaterThan(0);
    expect(prompt.textContent).toBe('Snow Pine   ◆◇◇');
    expect(engine.getTelemetry().batchCount, 'wobble + splinters ride existing pools').toBe(batches);

    // Swing 2 (E works too), swing 3 fells it
    refreshMatrices();
    key('e');
    expect(chops).toHaveLength(2);
    expect(chops[1]).toEqual({ kind: 'tree', hit: 2, broke: false, blocks: 0 });
    step(8);
    refreshMatrices();
    click();
    expect(chops).toHaveLength(3);
    expect(chops[2].broke).toBe(true);
    expect(chops[2].hit).toBe(3);
    expect(chops[2].blocks).toBeGreaterThanOrEqual(2);
    expect(chops[2].blocks).toBeLessThanOrEqual(4);
    // Collision is gone the very same frame: she can walk straight through where the trunk was
    expect(map.height(tree.x, tree.z)).toBeGreaterThan(VOID_Y);
    expect(map.obstacleAt(tree.x, tree.z)).toBe(false);
    expect(look().chopped).toBe(1);
    expect(tree.cooldown).toBe(CHOP_REGROW_SECONDS);

    // A stump cannot be chopped again
    step(4);
    refreshMatrices();
    click();
    expect(chops).toHaveLength(3);

    // The drop flies into her pack: building blocks only, never Gems
    step(200);
    expect(collected).toHaveLength(1);
    expect(collected[0].blocks).toHaveLength(chops[2].blocks);
    expect(collected[0].gems).toBe(0);
    expect(engine.getTelemetry().batchCount).toBe(batches);

    // She walks through the stump cell with W
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'w' }));
    step(100);
    window.dispatchEvent(new KeyboardEvent('keyup', { key: 'w' }));
    expect(p.walker.position.z, 'walked through the chopped trunk').toBeLessThan(tree.z - 0.5);
    expect(Math.abs(p.walker.position.x - tree.x)).toBeLessThan(0.3);

    // ~60s later it wants to regrow, but never around her ankles
    p.walker.stop();
    p.walker.relocate(new THREE.Vector3(tree.x, map.height(tree.x, tree.z), tree.z));
    tree.cooldown = 0.05;
    step(60);
    expect(tree.cooldown, 'waits while she stands on the trunk cell').toBeGreaterThan(0);
    expect(map.height(tree.x, tree.z)).toBeGreaterThan(VOID_Y);
    expect(look().chopped).toBe(1);

    // She steps away: it grows back, blocks its cells again and returns to the static batch
    p.walker.relocate(new THREE.Vector3(tree.x, map.height(tree.x, tree.z + 2.5), tree.z + 2.5));
    step(50);
    expect(tree.cooldown).toBe(0);
    expect(map.height(tree.x, tree.z), 'collision restored').toBeLessThan(VOID_Y);
    expect(map.obstacleAt(tree.x, tree.z)).toBe(true);
    step(120);
    expect(tree.growth).toBe(1);
    expect(tree.live).toBe(false);
    expect(look().chopped).toBe(0);
    expect(p.island.setChoppableHidden(tree.id, true), 'visible in the static batch again').toBe(true);
    expect(p.island.setChoppableHidden(tree.id, false)).toBe(true);
    expect(engine.getTelemetry().batchCount).toBe(batches);

    key('v');
    step(4);
    expect(engine.getTelemetry().gear).toBe('explore-3p');
  }, 30_000);

  it('3rd person: a tap on a snow-bush or boulder chops it in 2 hits; out of reach or indoors nothing is chopped', () => {
    const p = priv();
    const map = p.island.walkMap;
    const tapProp = (prop: ChopProp): void => {
      refreshMatrices();
      const v = new THREE.Vector3(prop.x, prop.y + Math.min(0.5, prop.height * 0.5), prop.z).project(p.camera);
      click(((v.x + 1) / 2) * 1280, ((1 - v.y) / 2) * 720);
    };
    for (const kind of ['bush', 'rock'] as const) {
      if (!p.harvest.props.some((c) => c.kind === kind && Math.hypot(c.x, c.z) < 28)) continue;
      let prop: ChopProp;
      try {
        prop = openProp(kind);
      } catch {
        continue; // this LOD keeps none of this kind in open Sanctuary ground
      }
      expect(prop.hitsToBreak).toBe(2);
      p.walker.relocate(new THREE.Vector3(prop.x, map.height(prop.x, prop.z + 2), prop.z + 2));
      p.yaw = Math.PI; // chase camera north of her, looking back south across the prop
      p.yaw = 0;
      p.pitch = 0.25;
      p.zoom = 5;
      step(90);
      chops.length = 0;
      tapProp(prop);
      expect(chops, `${kind}: first tap`).toEqual([{ kind, hit: 1, broke: false, blocks: 0 }]);
      step(10);
      tapProp(prop);
      expect(chops).toHaveLength(2);
      expect(chops[1].broke).toBe(true);
      expect(chops[1].blocks).toBeGreaterThanOrEqual(2);
      expect(chops[1].blocks).toBeLessThanOrEqual(4);
      for (const cell of prop.footprint) expect(map.obstacleAt(cell.x, cell.z)).toBe(false);
      step(200);
    }

    // Out of reach: a tap on a far tree walks toward it, it never chops from across the lawn
    const far = openProp('tree');
    p.walker.relocate(new THREE.Vector3(far.x, map.height(far.x, far.z + 2), far.z + 2));
    step(4);
    const away = [[0, 7], [7, 0], [-7, 0], [0, -7], [5, 5], [-5, 5]]
      .map(([dx, dz]) => new THREE.Vector3(far.x + dx, map.height(far.x + dx, far.z + dz), far.z + dz))
      .find((v) => v.y > VOID_Y)!;
    p.walker.relocate(away);
    const dir = new THREE.Vector3(far.x - away.x, 0, far.z - away.z).normalize();
    p.yaw = Math.atan2(-dir.x, -dir.z);
    step(90);
    chops.length = 0;
    tapProp(far);
    expect(chops).toEqual([]);
    expect(far.hits).toBe(0);
    p.walker.stop();
    p.zoom = 6.96;
    step(30);
  }, 30_000);

  it('crowned 5/5: all six interiors pull the 3P camera inside, 1P walks straight in, and every prop triggers', () => {
    const p = priv();
    const map = p.island.walkMap;
    sync([1, 2, 3, 4, 5], true);
    p.walker.relocate(p.island.anchors.spawn.clone());
    step(260); // let any lock-in flourish, zoomies and crate drops settle
    expect(engine.getTelemetry().gear).toBe('explore-3p');
    const prompt = host.querySelector<HTMLButtonElement>('.walk-prompt')!;
    const at = (x: number, z: number): THREE.Vector3 => new THREE.Vector3(x, map.height(x, z), z);
    const report: string[] = [];

    for (const zone of INTERIOR_ZONES as readonly InteriorZone[]) {
      const cx = (zone.minX + zone.maxX) / 2;
      const cz = (zone.minZ + zone.maxZ) / 2;
      const outside = at(zone.door.x + zone.door.nx * 3, zone.door.z + zone.door.nz * 3);
      expect(outside.y, `${zone.id}: open doorstep at 5/5`).toBeGreaterThan(VOID_Y);
      const inside = at(zone.prop.x + Math.sign(cx - zone.prop.x) * 1.5, zone.prop.z + Math.sign(cz - zone.prop.z) * 1.5);
      expect(inside.y, `${zone.id}: floor by the prop`).toBeCloseTo(zone.floorY, 6);
      // Real route from the doorstep through the open doorway
      p.walker.relocate(outside);
      expect(p.walker.walkTo(inside), `${zone.id}: route in`).toBe(true);
      p.walker.stop();

      // Outside: no room, the chase camera is free
      p.yaw = Math.atan2(zone.door.nx, zone.door.nz); // camera trailing outside the door, looking in
      p.zoom = 6.96;
      rooms.length = 0;
      step(90);
      expect(look().interior).toBeNull();
      expect(look().interiorBlend).toBe(0);
      expect(insideInterior(zone, p.camera.position)).toBe(false);

      // Step inside: the camera eases in (no snap) and ends up inside the room box
      p.walker.relocate(inside);
      step(1);
      expect(look().interior).toBe(zone.id);
      expect(rooms).toEqual([zone.id]);
      expect(look().interiorBlend, `${zone.id}: eases in`).toBeGreaterThan(0);
      expect(look().interiorBlend).toBeLessThan(1);
      for (const yaw of [p.yaw, p.yaw + 1.7, p.yaw + 3.3, p.yaw - 1.1]) {
        p.yaw = yaw;
        step(90);
        expect(look().interiorBlend, `${zone.id}: pull-in holds at full strength`).toBe(1);
        expect(insideInterior(zone, p.camera.position, 0.02), `${zone.id}: 3P camera inside @yaw ${yaw.toFixed(2)}`).toBe(true);
        expect(p.camera.position.y, `${zone.id}: under the ceiling`).toBeLessThan(zone.ceilY);
        expect(zone.ceilY - zone.floorY, `${zone.id}: >= 4.0u clearance`).toBeGreaterThanOrEqual(4.0);
      }

      // E on the room's interactive prop
      expect(Math.hypot(inside.x - zone.prop.x, inside.z - zone.prop.z)).toBeLessThan(INTERIOR_PROP_REACH);
      expect(prompt.hidden).toBe(false);
      expect(prompt.textContent).toBe(`E  ·  ${zone.prop.label}`);
      propsUsed.length = 0;
      key('e');
      expect(propsUsed).toEqual([{ prop: zone.prop.id, zone: zone.id, label: zone.prop.label }]);
      key('e');
      expect(propsUsed, 'debounced').toHaveLength(1);

      // A tap on the prop itself triggers it too
      const dir = new THREE.Vector3(zone.prop.x - inside.x, 0, zone.prop.z - inside.z).normalize();
      p.yaw = Math.atan2(-dir.x, -dir.z);
      p.zoom = EXPLORE_3P_MIN_DISTANCE;
      step(90);
      refreshMatrices();
      const v = new THREE.Vector3(zone.prop.x, zone.prop.y, zone.prop.z).project(p.camera);
      expect(Math.abs(v.x), `${zone.id}: prop on screen`).toBeLessThan(1);
      expect(Math.abs(v.y)).toBeLessThan(1);
      click(((v.x + 1) / 2) * 1280, ((1 - v.y) / 2) * 720);
      expect(propsUsed, `${zone.id}: tap on ${zone.prop.id}`).toHaveLength(2);
      expect(propsUsed[1].prop).toBe(zone.prop.id);
      p.walker.stop();

      // 1st person: the camera is simply her eyes, inside the room, with no pull-in applied
      key('v');
      step(4);
      expect(engine.getTelemetry().gear).toBe('explore-1p');
      expect(engine.getTelemetry().interior).toBe(zone.id);
      expect(Math.hypot(p.camera.position.x - p.walker.position.x, p.camera.position.z - p.walker.position.z), `${zone.id}: 1P no jump`).toBeLessThan(0.05);
      expect(insideInterior(zone, p.camera.position)).toBe(true);
      // Locked reticle click on the prop
      p.yaw = Math.atan2(-dir.x, -dir.z);
      p.pitch = Math.atan2(p.camera.position.y - zone.prop.y, Math.hypot(zone.prop.x - inside.x, zone.prop.z - inside.z));
      step(40);
      refreshMatrices();
      click(11, 13);
      expect(propsUsed, `${zone.id}: reticle click`).toHaveLength(3);
      const batches1p = engine.getTelemetry().batchCount;
      expect(batches1p).toBe(sceneBatches);
      expect(batches1p).toBeLessThanOrEqual(80);
      p.pitch = 0.22;
      key('v');
      step(4);

      // Step back out: the room lets go and the camera eases out again
      rooms.length = 0;
      p.yaw = Math.atan2(zone.door.nx, zone.door.nz);
      p.zoom = 6.96;
      p.walker.relocate(outside);
      step(1);
      expect(look().interior).toBeNull();
      expect(rooms).toEqual([null]);
      expect(look().interiorBlend, `${zone.id}: eases out`).toBeGreaterThan(0);
      expect(look().interiorBlend).toBeLessThan(1);
      step(90);
      expect(look().interiorBlend).toBe(0);
      report.push(`${zone.id}=${batches1p}`);
    }
    expect(engine.isPointerLocked()).toBe(false);
    console.info(`[v5.2 Interiors live] 1P batches inside each room: ${report.join(' | ')}`);
  }, 60_000);

  it('holds <= 80 combined draw batches at crowned 5/5 Ultra 4K with all interiors, a wobbling + a felled tree and the 1P viewmodel', () => {
    const p = priv();
    p.walker.relocate(p.island.anchors.spawn.clone());
    step(120);
    const idle = engine.getTelemetry();
    expect(idle.tier).toBe('ultra-4k');
    expect(idle.gear).toBe('explore-3p');
    expect(engine.getMegaWorldQa().biomes.every((b) => b.open)).toBe(true);

    // One tree felled (stump drawn), another mid-wobble, both through the shared Meadow pool
    const felled = openProp('tree');
    const wobbling = openProp('tree', [felled.id]);
    key('v');
    step(4);
    faceProp(felled);
    for (let i = 0; i < 3; i++) {
      refreshMatrices();
      click();
      step(6);
    }
    expect(felled.cooldown).toBeGreaterThan(0);
    faceProp(wobbling);
    refreshMatrices();
    click();
    step(3);
    expect(wobbling.live).toBe(true);
    expect(look().chopped).toBe(1);

    const t1p = engine.getTelemetry();
    expect(t1p.gear).toBe('explore-1p');
    expect(t1p.pointerLocked).toBe(true);
    expect(t1p.batchCount).toBe(sceneBatches);
    expect(t1p.batchCount).toBeLessThanOrEqual(80);

    key('v');
    step(6);
    const t3p = engine.getTelemetry();
    expect(t3p.gear).toBe('explore-3p');
    expect(t3p.visibleChunks).toBe(t3p.totalChunks);
    expect(t3p.batchCount).toBe(sceneBatches);
    expect(t3p.batchCount).toBeLessThanOrEqual(80);
    expect(t3p.batchCount, 'chopping adds no draw batch').toBe(idle.batchCount);

    key('m');
    step(90);
    const sky = engine.getTelemetry();
    expect(sky.gear).toBe('gods-eye');
    expect(sky.batchCount).toBe(sceneBatches);
    expect(sky.batchCount).toBeLessThanOrEqual(80);
    key('m');
    step(90);

    console.info(
      `[v5.2 Batches] Crowned 5/5 Ultra 4K: explore-3p=${t3p.batchCount} | explore-1p=${t1p.batchCount} | Sky-Map=${sky.batchCount} (ceiling <= 80) | ` +
        `instances=${t3p.instanceCount} | choppables=${look().choppables}`,
    );
  }, 30_000);

  describe('Home in the crowned Ultra scene', () => {
    const topBarEl = document.createElement('header');
    const home = () => topBarEl.querySelector<HTMLButtonElement>('[data-action="home"]')!;
    const hint = () => topBarEl.querySelector<HTMLElement>('.home-stuck-hint')!;
    const mochi = () => priv().pets.find(p => p.id === 'mochi')!;

    beforeAll(() => {
      document.body.appendChild(topBarEl);
      sync([1, 2, 3, 4, 5], true, 'mochi');
      hud = new TopHudController({
        topBarEl, dockEl: document.createElement('div'), bannerEl: document.createElement('div'),
      }, {
        getCartridge: () => CARTRIDGE_2026_12_14,
        getState: () => createDefaultState(),
        getGear: () => engine.getTelemetry().gear,
        getBuildState: () => ({
          active: engine.isBuildMode(), selectedSlot: 0, tool: 'place', canUndo: false, placedCount: 0,
        }),
        onHome: () => engine.warpHome(),
        onToggleSky: vi.fn(), onToggleSfx: vi.fn(), onOpenQuests: vi.fn(), onToggleBuild: vi.fn(),
        onSelectBuildSlot: vi.fn(), onSetBuildTool: vi.fn(), onUndoBuild: vi.fn(), onClearBuild: vi.fn(),
        onOpenShop: vi.fn(), onOpenChapters: vi.fn(), onOpenSettings: vi.fn(),
      });
      step(3);
    });

    afterAll(() => {
      hud?.destroy();
      topBarEl.remove();
    });

    const checkLanding = () => {
      const { walker: w, island } = priv();
      const pad = island.anchors.spawn;
      const y = w.map.height(pad.x, pad.z);
      expect(y).toBeGreaterThan(VOID_Y);
      expect(w.position.toArray()).toEqual([pad.x, y, pad.z]);
      expect(w.heading).toBe(Math.PI);
      expect(w).toMatchObject({ velocity: 0, lift: 0, wingOpen: 0, gliding: false, moving: false,
        justLanded: false, landedFromGlide: false, boostTime: 0, skating: false, stuck: false });
      const pet = mochi().root.position;
      expect(pet.y).toBe(w.map.height(pet.x, pet.z));
      expect(Math.abs(pet.x - w.position.x)).toBeGreaterThan(1.5);
      expect(pet.distanceTo(w.position)).toBeLessThan(2);
      // The unlocked garden lanterns must never obscure the Home chase camera.
      for (let d = 0; d <= 7; d += 0.25) expect(w.map.obstacleNear(pad.x, pad.z + d)).toBe(false);
      expect(engine.getTelemetry()).toMatchObject({ gear: 'explore-3p', pointerLocked: false });
      expect(priv().yaw).toBe(0);
      expect(priv().camera.position.z).toBeGreaterThan(pad.z);
      expect(hint().hidden).toBe(true);
    };

    it.each(['button', 'H'])('%s releases lock, cancels flight and click route, and seats Mochi beside Violet', trigger => {
      const { walker: w, island } = priv();
      const before = sceneBatches;
      pointer('pointerdown', 100, 100, 'mouse', hudButton);
      key('v');
      expect(lockElement).toBe(canvas());
      expect(home().title).toBe('Stuck? Warp to Sanctuary Plaza (H)');
      expect(home().getAttribute('aria-label')).toBe(home().title);
      w.relocate(island.anchors.spawn.clone().add(new THREE.Vector3(1, 0, 0)));
      mochi().root.position.copy(w.position);
      expect(w.walkTo(island.anchors.spawn)).toBe(true);
      Object.assign(w, { velocity: -1, lift: 2, wingOpen: 1, gliding: true, boostTime: 1, skating: true });
      exitLock.mockClear();
      chime.mockClear();
      if (trigger === 'button') home().click();
      else key('H');
      expect(exitLock).toHaveBeenCalledOnce();
      expect(chime).toHaveBeenCalledOnce();
      checkLanding();
      step(10);
      checkLanding();
      expect(sceneBatches).toBe(before);
      expect(sceneBatches).toBeLessThanOrEqual(80);
    });

    it.each(['button', 'H'])('Sky-Map %s cancels the hop and brings Mochi back to the plaza', trigger => {
      const { walker: w, island } = priv();
      engine.resetCameraView();
      step(70);
      expect(engine.getTelemetry().gear).toBe('gods-eye');
      expect(home().hidden).toBe(false);
      expect(home().closest('[hidden]')).toBeNull();
      const gate = island.playground.pedestals[2];
      const deck = gate.bridgeStart.clone().lerp(gate.bridgeEnd, 0.5);
      deck.y = w.map.height(deck.x, deck.z);
      expect(w.hopTo(deck)).toBe(true);
      step(60);
      expect(w.skyState).toBe('hopping');
      expect(w.position.distanceTo(w.spawn)).toBeGreaterThan(4);
      chime.mockClear();
      if (trigger === 'button') home().click();
      else key('H');
      step(15);
      expect(chime).toHaveBeenCalledOnce();
      expect(w.skyState).toBe('idle');
      expect(w.position).toEqual(w.spawn);
      expect(w.heading).toBe(Math.PI);
      expect(w.lift).toBe(0);
      expect(mochi().root.position.distanceTo(w.spawn)).toBeLessThan(2);
      expect(engine.getTelemetry().gear).toBe('gods-eye');
      engine.toggleExplore();
      step(70);
      checkLanding();
    });

    it('leaves typing, Focus Arenas and modal overlays alone', () => {
      chime.mockClear();
      for (const tag of ['input', 'textarea']) {
        const field = document.createElement(tag);
        document.body.appendChild(field);
        field.focus();
        const event = new KeyboardEvent('keydown', { key: 'h', bubbles: true, cancelable: true });
        field.dispatchEvent(event);
        expect(event.defaultPrevented).toBe(false);
        key('h');
        field.remove();
      }
      engine.setFocusMode(true);
      key('h');
      engine.setFocusMode(false);
      const backdrop = document.createElement('div');
      backdrop.id = 'overlay-backdrop';
      document.body.appendChild(backdrop);
      key('h');
      backdrop.remove();
      engine.setOverlayPaused(true);
      key('h');
      home().click();
      engine.setOverlayPaused(false);
      expect(chime).not.toHaveBeenCalled();
    });

    it('cancels the Build overview camera glide and retains the build tools', () => {
      engine.setBuildMode(true);
      expect(home()).toBeTruthy();
      home().click();
      step(60);
      checkLanding();
      expect(engine.isBuildMode()).toBe(true);
      engine.setBuildMode(false);
    });

    it('recovers below the terrain and outside the map without a false landing or stale pet route', () => {
      const w = priv().walker;
      chime.mockClear();
      w.position.y -= 0.2;
      step(2);
      checkLanding();
      w.position.set(400, -500, 400);
      step(2);
      checkLanding();
      expect(chime).toHaveBeenCalledTimes(2);
    });

    it('pulses at 3s of held wall input, survives a HUD refresh and clears on Home', () => {
      const p = priv(), w = p.walker;
      const zone = INTERIOR_ZONES[4];
      const x = zone.minX + 2, z = zone.minZ - 3;
      w.relocate(new THREE.Vector3(x, w.map.height(x, z), z));
      p.yaw = 0;
      for (let i = 0; i < 60; i++) w.step(1 / 60, 0, 1, false);
      step(1);
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown' }));
      step(29, 100);
      expect(hint().hidden).toBe(true);
      step(1, 100);
      expect(home().classList.contains('home-stuck-pulse')).toBe(true);
      hud!.render();
      expect(hint().hidden).toBe(false);
      expect(hint().textContent).toBe('Stuck? Tap Home!');
      home().click();
      step(2);
      checkLanding();
      expect(home().classList.contains('home-stuck-pulse')).toBe(false);
      window.dispatchEvent(new KeyboardEvent('keyup', { key: 'ArrowDown' }));
    });

    it('walks and jumps through stationary Mochi along a narrow wall without collision', () => {
      const p = priv(), w = p.walker;
      // Park the real active pet on the approach to the pine/bush corner.
      const x = 24.75, z = -2.8;
      w.relocate(new THREE.Vector3(x - 1, w.map.height(x - 1, z), z));
      expect(w.map.height(x, z - 0.5)).toBeLessThan(VOID_Y);
      mochi().root.position.set(x, w.position.y, z);
      p.yaw = 0;
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'd' }));
      // Run the engine's walk tick alone so pet follow cannot move Mochi out of the way.
      for (let i = 0; i < 13; i++) p.updateWalk(1 / 60, clockMs += 1000 / 60);
      expect(w.position.distanceTo(mochi().root.position)).toBeLessThan(0.02);
      w.jump();
      for (let i = 0; i < 15; i++) p.updateWalk(1 / 60, clockMs += 1000 / 60);
      window.dispatchEvent(new KeyboardEvent('keyup', { key: 'd' }));
      expect(w.position.x).toBeGreaterThan(x + 1);
      expect(w.lift).toBeGreaterThan(1);
      home().click();
    });
  });
});
