// @ts-expect-error @types/node is not installed; Vitest executes tests under Node
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  AUTO_SMOOTH_FPS_THRESHOLD,
  AUTO_SMOOTH_MAX_DPR,
  AUTO_SMOOTH_SHADOW_MAP,
  AutoSmoothFpsGuard,
  RenderLoopController,
  UNKNOWN_GPU_NAME,
  classifyGpu,
  cleanGpuRendererName,
  cleanGpuVendorName,
  readGpuStrings,
  type FrameScheduler,
} from '../src/world/voxelEngine';
import { describeGpuTip, mountParentHub } from '../src/ui/ParentHub';
import { createDefaultState } from '../src/state/storage';

const MAIN_TS: string = fs.readFileSync('src/main.ts', 'utf8');
const ENGINE_TS: string = fs.readFileSync('src/world/voxelEngine.ts', 'utf8');

// ---------------------------------------------------------------------------
// GPU renderer strings
// ---------------------------------------------------------------------------
describe('GPU diagnostics: renderer-string cleaning & classification', () => {
  it('strips ANGLE wrapper noise down to the device name', () => {
    expect(
      cleanGpuRendererName('ANGLE (NVIDIA, NVIDIA GeForce RTX 2060 (0x00001F08) Direct3D11 vs_5_0 ps_5_0, D3D11)'),
    ).toBe('NVIDIA GeForce RTX 2060');
    expect(
      cleanGpuRendererName('ANGLE (Intel, Intel(R) UHD Graphics 620 (0x00005917) Direct3D11 vs_5_0 ps_5_0, D3D11)'),
    ).toBe('Intel UHD Graphics 620');
    expect(
      cleanGpuRendererName('ANGLE (AMD, AMD Radeon(TM) Graphics (0x00001638) Direct3D11 vs_5_0 ps_5_0, D3D11)'),
    ).toBe('AMD Radeon Graphics');
    expect(cleanGpuRendererName('ANGLE (Apple, ANGLE Metal Renderer: Apple M2, Unspecified Version)')).toBe('Apple M2');
    expect(cleanGpuRendererName('ANGLE (Intel, Mesa Intel(R) UHD Graphics 620 (KBL GT2), OpenGL 4.6)')).toBe(
      'Intel UHD Graphics 620 (KBL GT2)',
    );
    expect(cleanGpuRendererName('NVIDIA GeForce GTX 1650/PCIe/SSE2')).toBe('NVIDIA GeForce GTX 1650/PCIe/SSE2');
    expect(cleanGpuRendererName('Apple GPU')).toBe('Apple GPU');
    expect(cleanGpuRendererName('')).toBe(UNKNOWN_GPU_NAME);
  });

  it('names software rasterizers plainly', () => {
    expect(
      cleanGpuRendererName(
        'ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)',
      ),
    ).toBe('SwiftShader (software renderer)');
    expect(cleanGpuRendererName('llvmpipe (LLVM 15.0.7, 256 bits)')).toBe('llvmpipe (software renderer)');
  });

  it('classifies software renderers', () => {
    for (const raw of [
      'Google SwiftShader',
      'ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)',
      'llvmpipe (LLVM 15.0.7, 256 bits)',
      'ANGLE (Microsoft, Microsoft Basic Render Driver Direct3D11 vs_5_0 ps_5_0, D3D11)',
    ]) {
      const info = classifyGpu(raw);
      expect(info.software, raw).toBe(true);
      expect(info.integrated, raw).toBe(false);
    }
  });

  it('classifies integrated GPUs and leaves discrete / Apple / mobile alone', () => {
    const integrated = [
      'ANGLE (Intel, Intel(R) UHD Graphics 620 (0x00005917) Direct3D11 vs_5_0 ps_5_0, D3D11)',
      'ANGLE (Intel, Intel(R) Iris(R) Xe Graphics (0x00009A49) Direct3D11 vs_5_0 ps_5_0, D3D11)',
      'Intel(R) HD Graphics 4000',
      'ANGLE (Intel, Intel(R) Arc(TM) Graphics (0x00007D55) Direct3D11 vs_5_0 ps_5_0, D3D11)',
      'ANGLE (AMD, AMD Radeon(TM) Graphics (0x00001638) Direct3D11 vs_5_0 ps_5_0, D3D11)',
      'ANGLE (AMD, AMD Radeon(TM) Vega 8 Graphics (0x000015D8) Direct3D11 vs_5_0 ps_5_0, D3D11)',
      'ANGLE (AMD, AMD Radeon 780M (0x000015BF) Direct3D11 vs_5_0 ps_5_0, D3D11)',
    ];
    for (const raw of integrated) expect(classifyGpu(raw).integrated, raw).toBe(true);

    const fine = [
      'ANGLE (NVIDIA, NVIDIA GeForce RTX 2060 (0x00001F08) Direct3D11 vs_5_0 ps_5_0, D3D11)',
      'ANGLE (AMD, AMD Radeon RX 6700 XT (0x000073DF) Direct3D11 vs_5_0 ps_5_0, D3D11)',
      'ANGLE (AMD, Radeon RX Vega 64 (0x0000687F) Direct3D11 vs_5_0 ps_5_0, D3D11)',
      'ANGLE (Intel, Intel(R) Arc(TM) A770 Graphics (0x000056A0) Direct3D11 vs_5_0 ps_5_0, D3D11)',
      'ANGLE (Apple, ANGLE Metal Renderer: Apple M1, Unspecified Version)',
      'Apple GPU',
      'Mali-G72',
      'Adreno (TM) 640',
      '',
    ];
    for (const raw of fine) {
      const info = classifyGpu(raw);
      expect(info.integrated, raw).toBe(false);
      expect(info.software, raw).toBe(false);
    }
  });

  it('cleans the vendor string', () => {
    expect(cleanGpuVendorName('Google Inc. (NVIDIA)')).toBe('NVIDIA');
    expect(cleanGpuVendorName('', 'ANGLE (Intel, Intel(R) UHD Graphics 620, D3D11)')).toBe('Intel');
    expect(cleanGpuVendorName('Mozilla')).toBe('Mozilla');
  });

  it('reads renderer strings fully guarded (extension missing, throwing, Firefox RENDERER)', () => {
    const withExt = {
      getExtension: (n: string) =>
        n === 'WEBGL_debug_renderer_info' ? { UNMASKED_RENDERER_WEBGL: 0x9246, UNMASKED_VENDOR_WEBGL: 0x9245 } : null,
      getParameter: (p: number) => (p === 0x9246 ? 'ANGLE (NVIDIA, NVIDIA GeForce RTX 2060, D3D11)' : p === 0x9245 ? 'Google Inc. (NVIDIA)' : 'WebKit WebGL'),
    };
    expect(readGpuStrings(withExt)).toEqual({
      renderer: 'ANGLE (NVIDIA, NVIDIA GeForce RTX 2060, D3D11)',
      vendor: 'Google Inc. (NVIDIA)',
    });

    // Firefox: no debug extension, RENDERER exposes the sanitized device directly
    const firefox = {
      getExtension: () => null,
      getParameter: (p: number) => (p === 0x1f01 ? 'NVIDIA GeForce GTX 980, or similar' : p === 0x1f00 ? 'Mozilla' : null),
    };
    expect(readGpuStrings(firefox).renderer).toBe('NVIDIA GeForce GTX 980, or similar');

    // Everything throws -> empty strings, never an exception
    const hostile = {
      getExtension: () => {
        throw new Error('blocked');
      },
      getParameter: () => {
        throw new Error('blocked');
      },
    };
    expect(readGpuStrings(hostile)).toEqual({ renderer: '', vendor: '' });
    expect(readGpuStrings(null)).toEqual({ renderer: '', vendor: '' });
    expect(classifyGpu('', '').renderer).toBe(UNKNOWN_GPU_NAME);
  });
});

// ---------------------------------------------------------------------------
// Auto-smooth FPS guard
// ---------------------------------------------------------------------------
function feed(guard: AutoSmoothFpsGuard, from: number, to: number, frameMs: number, eligible = true): { step: number; at: number }[] {
  const hits: { step: number; at: number }[] = [];
  for (let t = from; t <= to; t += frameMs) {
    const step = guard.sample(t, eligible);
    if (step) hits.push({ step, at: t });
  }
  return hits;
}

describe('Auto-smooth FPS guard', () => {
  it('uses the documented thresholds', () => {
    expect(AUTO_SMOOTH_FPS_THRESHOLD).toBe(28);
    expect(AUTO_SMOOTH_SHADOW_MAP).toBe(1024);
    expect(AUTO_SMOOTH_MAX_DPR).toBe(1.25);
  });

  it('never triggers at a healthy 60 fps', () => {
    const g = new AutoSmoothFpsGuard();
    expect(feed(g, 0, 30_000, 1000 / 60)).toEqual([]);
    expect(g.getStep()).toBe(0);
  });

  it('sustained < 28 fps for 3 s triggers step 1, then another sustained window triggers step 2', () => {
    const g = new AutoSmoothFpsGuard();
    // 20 fps
    expect(feed(g, 0, 2_900, 50)).toEqual([]);
    const first = feed(g, 2_950, 3_400, 50);
    expect(first).toHaveLength(1);
    expect(first[0].step).toBe(1);
    expect(g.getStep()).toBe(1);

    // Step 2 needs its own fresh sustained window (not immediately after step 1)
    const firstAt = first[0].at;
    expect(feed(g, firstAt + 50, firstAt + 2_900, 50)).toEqual([]);
    const second = feed(g, firstAt + 2_950, firstAt + 4_000, 50);
    expect(second).toHaveLength(1);
    expect(second[0].step).toBe(2);
    // Nothing further after the final fallback
    expect(feed(g, firstAt + 4_050, firstAt + 20_000, 50)).toEqual([]);
  });

  it('brief dips (hitches, short slow stretches) do not trigger', () => {
    const g = new AutoSmoothFpsGuard();
    let t = 0;
    for (let cycle = 0; cycle < 12; cycle++) {
      // 1.5 s smooth at 60 fps, then a 0.9 s slow patch at 12 fps
      for (const end = t + 1_500; t < end; t += 1000 / 60) expect(g.sample(t, true)).toBe(0);
      for (const end = t + 900; t < end; t += 1000 / 12) expect(g.sample(t, true)).toBe(0);
    }
    // A single 700 ms hitch in a smooth stream
    for (const end = t + 2_000; t < end; t += 1000 / 60) expect(g.sample(t, true)).toBe(0);
    t += 700;
    for (const end = t + 4_000; t < end; t += 1000 / 60) expect(g.sample(t, true)).toBe(0);
    expect(g.getStep()).toBe(0);
  });

  it('paused / overlay / hidden time never counts as low fps', () => {
    const g = new AutoSmoothFpsGuard();
    // 2 s slow on the Hub, 10 s of slow frames while paused, 2 s slow again: never 3 s continuous
    expect(feed(g, 0, 2_000, 50)).toEqual([]);
    expect(feed(g, 2_050, 12_000, 50, false)).toEqual([]);
    expect(feed(g, 12_050, 14_000, 50)).toEqual([]);
    expect(g.getStep()).toBe(0);

    // A long rAF gap (paused loop / hidden tab) is a discontinuity, not a 0.1 fps frame
    const h = new AutoSmoothFpsGuard();
    expect(feed(h, 0, 2_000, 50)).toEqual([]);
    expect(h.sample(30_000, true)).toBe(0);
    expect(feed(h, 30_050, 32_000, 50)).toEqual([]);
    expect(h.getStep()).toBe(0);
  });

  it('reset() starts over from step 0', () => {
    const g = new AutoSmoothFpsGuard();
    feed(g, 0, 3_500, 50);
    expect(g.getStep()).toBe(1);
    g.reset();
    expect(g.getStep()).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// Smart render-pause controller
// ---------------------------------------------------------------------------
class FakeScheduler implements FrameScheduler {
  public time = 0;
  private nextId = 1;
  public queue = new Map<number, (now: number) => void>();
  request(cb: (now: number) => void): number {
    const id = this.nextId++;
    this.queue.set(id, cb);
    return id;
  }
  cancel(id: number): void {
    this.queue.delete(id);
  }
  now(): number {
    return this.time;
  }
  /** Advance one display frame and run every pending rAF callback. */
  step(ms = 16): number {
    this.time += ms;
    const pending = [...this.queue.values()];
    this.queue.clear();
    for (const cb of pending) cb(this.time);
    return pending.length;
  }
  get pending(): number {
    return this.queue.size;
  }
}

function makeLoop(opts: { settling?: () => boolean; maxSettleMs?: number } = {}) {
  const sched = new FakeScheduler();
  const dts: number[] = [];
  const loop = new RenderLoopController((dt) => dts.push(dt), {
    scheduler: sched,
    isSettling: opts.settling,
    maxSettleMs: opts.maxSettleMs,
  });
  return { sched, dts, loop };
}

describe('Smart render-pause behind glass overlays', () => {
  it('runs a live loop, then renders ONE backdrop frame and stops scheduling rAF while paused', () => {
    const { sched, dts, loop } = makeLoop();
    loop.start();
    for (let i = 0; i < 5; i++) sched.step();
    expect(dts).toHaveLength(5);
    expect(sched.pending).toBe(1);

    loop.setPaused(true);
    expect(loop.isPaused()).toBe(true);
    sched.step(); // the clean backdrop frame
    expect(dts).toHaveLength(6);
    expect(sched.pending).toBe(0);
    expect(loop.isScheduled()).toBe(false);

    // A long time behind the overlay: zero frames, zero rAF
    for (let i = 0; i < 100; i++) sched.step();
    expect(dts).toHaveLength(6);
  });

  it('resumes immediately on close with a re-based clock (no animation jump)', () => {
    const { sched, dts, loop } = makeLoop();
    loop.start();
    sched.step();
    loop.setPaused(true);
    sched.step();
    sched.time += 60_000; // a minute in the arena
    loop.setPaused(false);
    expect(loop.isScheduled()).toBe(true);
    sched.step(16);
    expect(dts[dts.length - 1]).toBeCloseTo(0.016, 5);
    sched.step(16);
    expect(sched.pending).toBe(1);
  });

  it('lets an in-flight camera glide land (bounded) before freezing the backdrop', () => {
    let glideFrames = 10;
    const { sched, dts, loop } = makeLoop({ settling: () => glideFrames > 0 });
    loop.start();
    sched.step();
    loop.setPaused(true);
    for (let i = 0; i < 30; i++) {
      sched.step();
      glideFrames--;
    }
    // Ran while the glide was settling, then exactly one landed frame, then stopped
    expect(dts.length).toBeGreaterThanOrEqual(10);
    expect(dts.length).toBeLessThanOrEqual(13);
    expect(sched.pending).toBe(0);

    // A glide that never lands is cut off at the settle bound
    const never = makeLoop({ settling: () => true, maxSettleMs: 500 });
    never.loop.start();
    never.loop.setPaused(true);
    for (let i = 0; i < 200; i++) never.sched.step(16);
    expect(never.dts.length).toBeGreaterThan(20);
    expect(never.dts.length).toBeLessThanOrEqual(34);
    expect(never.sched.pending).toBe(0);
  });

  it('paints a single fresh still frame on request (resize) while paused, and none while live', () => {
    const { sched, dts, loop } = makeLoop();
    loop.start();
    sched.step();
    loop.requestFrame(); // live: no-op (no double schedule)
    expect(sched.pending).toBe(1);
    loop.setPaused(true);
    sched.step();
    const frozen = dts.length;
    loop.requestFrame();
    loop.requestFrame(); // coalesced
    expect(sched.pending).toBe(1);
    sched.step();
    expect(dts.length).toBe(frozen + 1);
    expect(dts[dts.length - 1]).toBe(0.016);
    sched.step();
    expect(dts.length).toBe(frozen + 1);
    expect(sched.pending).toBe(0);
  });

  it('a restart inside a frame (tier reboot) and stop() never double-schedule', () => {
    const sched = new FakeScheduler();
    let reboot = false;
    // eslint-disable-next-line prefer-const
    let loop: RenderLoopController;
    loop = new RenderLoopController(
      () => {
        if (reboot) {
          reboot = false;
          loop.start();
        }
      },
      { scheduler: sched },
    );
    loop.start();
    sched.step();
    reboot = true;
    sched.step();
    expect(sched.pending).toBe(1);
    // A reboot while paused still paints one frame of the new tier, then freezes
    loop.setPaused(true);
    loop.start();
    sched.step();
    expect(sched.pending).toBe(0);
    loop.setPaused(false);
    loop.stop();
    expect(sched.pending).toBe(0);
    loop.setPaused(true);
    loop.setPaused(false);
    expect(sched.pending).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// Wiring (source-level, like the other regression suites)
// ---------------------------------------------------------------------------
describe('Engine & main.ts wiring', () => {
  it('setFocusUiMode pauses/resumes the engine on every overlay open/close', () => {
    const fn = MAIN_TS.slice(MAIN_TS.indexOf('const setFocusUiMode'), MAIN_TS.indexOf('const toggleMasterAudio'));
    expect(fn).toContain('engine.setOverlayPaused(overlayOpen)');
  });

  it('Settings receives the GPU diagnostics', () => {
    const fn = MAIN_TS.slice(MAIN_TS.indexOf('const openSettings'), MAIN_TS.indexOf('overlayBackdrop.addEventListener'));
    expect(fn).toMatch(/getGpuInfo:\s*\(\)\s*=>\s*engine\.getGpuInfo\(\)/);
  });

  it('engine requests the high-performance GPU and routes rAF through the pause controller', () => {
    const rendererCtor = ENGINE_TS.slice(ENGINE_TS.indexOf('new THREE.WebGLRenderer('));
    expect(rendererCtor.slice(0, rendererCtor.indexOf('});'))).toContain("powerPreference: 'high-performance'");
    expect(ENGINE_TS.includes("powerPreference: 'low-power'")).toBe(false);
    expect(ENGINE_TS.includes("? 'high-performance' : 'low-power'")).toBe(false);
    // Only the controller (and its browser scheduler) touches requestAnimationFrame
    expect(ENGINE_TS.match(/requestAnimationFrame\(/g)).toHaveLength(1);
    const resize = ENGINE_TS.slice(ENGINE_TS.indexOf('private handleResize'), ENGINE_TS.indexOf('private handleResize') + 1500);
    expect(resize).toContain('this.loop.requestFrame()');
    expect(ENGINE_TS).toContain('public setOverlayPaused(paused: boolean)');
    expect(ENGINE_TS).toContain('public isRenderPaused(): boolean');
    expect(ENGINE_TS).toContain('public getGpuInfo(): GpuInfo');
  });
});

// ---------------------------------------------------------------------------
// Settings -> System row
// ---------------------------------------------------------------------------
describe('Settings -> System: Active GPU row', () => {
  const mount = (gpu: { renderer: string; integrated: boolean; software: boolean } | null) => {
    const host = document.createElement('div');
    const state = createDefaultState();
    mountParentHub(host, {
      initialTab: 'system',
      getState: () => state,
      getResolvedTier: () => 'ultra-4k',
      getGpuInfo: () => gpu,
      onToggleSignOff: () => undefined,
      onChangeQualityTier: () => undefined,
      onClearCoachRadar: () => undefined,
      onFullWeeklyReset: () => undefined,
      onApplyImportedState: () => undefined,
      onPrintMats: () => undefined,
      onClose: () => undefined,
    });
    return host;
  };

  it('shows the clean GPU name without nagging on a discrete GPU', () => {
    const host = mount(classifyGpu('ANGLE (NVIDIA, NVIDIA GeForce RTX 2060 (0x00001F08) Direct3D11 vs_5_0 ps_5_0, D3D11)'));
    const row = host.querySelector('[data-role="gpu-row"]');
    expect(row?.textContent).toContain('Active GPU:');
    expect(row?.textContent).toContain('NVIDIA GeForce RTX 2060');
    expect(row?.textContent).not.toContain('0x0000');
    expect(host.querySelector('[data-role="gpu-tip"]')).toBeNull();
  });

  it('adds one friendly tip for integrated or software GPUs', () => {
    const host = mount(classifyGpu('ANGLE (Intel, Intel(R) UHD Graphics 620 (0x00005917) Direct3D11 vs_5_0 ps_5_0, D3D11)'));
    expect(host.querySelector('[data-role="gpu-tip"]')?.textContent).toMatch(/High performance/);
    expect(describeGpuTip({ renderer: 'x', integrated: true, software: false }, 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)')).toMatch(
      /Settings → System → Display → Graphics/,
    );
    expect(describeGpuTip({ renderer: 'x', integrated: false, software: true }, '')).toMatch(/graphics acceleration/i);
    expect(describeGpuTip({ renderer: 'x', integrated: false, software: false }, '')).toBeNull();
  });

  it('hides the row when no GPU info is available', () => {
    const host = mount(null);
    expect(host.querySelector('[data-role="gpu-row"]')).toBeNull();
  });
});
