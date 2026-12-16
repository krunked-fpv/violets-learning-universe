// @ts-expect-error @types/node is not installed; Vitest executes tests under Node
import fs from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AUDIO_PREFS_KEY, MASTER_CEILING, audioCore, loadAudioPrefs } from '../src/audio/audioCore';
import {
  AURORA_PROGRESSION,
  DAY_PROGRESSION,
  OST_BASE_LEVEL,
  OST_DUCK_RATIO,
  computeOstLevel,
  cozyOst,
} from '../src/audio/cozyOst';
import { PET_CHIRP_BASE_HZ, coinPitchForCents, sfx } from '../src/audio/sfx';
import { voiceEngine } from '../src/audio/voiceEngine';
import { createDefaultState } from '../src/state/storage';
import { PET_PORTRAITS, hasPetPortrait, petPortrait } from '../src/ui/icons';
import { mountSanctuaryShop } from '../src/ui/SanctuaryShop';
import { renderFocusBar } from '../src/ui/FocusBar';
import { CARTRIDGE_2026_12_14 } from '../src/weeks/2026-12-14';
import type { ArenaHostContext } from '../src/arenas/types';

const CSS: string = fs.readFileSync('src/styles/main.css', 'utf8');
const MAIN_TS: string = fs.readFileSync('src/main.ts', 'utf8');
const PKG = JSON.parse(fs.readFileSync('package.json', 'utf8')) as { dependencies: Record<string, string> };

// ---------------------------------------------------------------------------
// Minimal recording fake of the Web Audio API (jsdom has none)
// ---------------------------------------------------------------------------
interface Recorded {
  oscTypes: string[];
  gainPeaks: number[];
  compressors: number;
  ceilings: number[];
  targets: { node: FakeGain; value: number }[];
  nodes: number;
}
const rec: Recorded = { oscTypes: [], gainPeaks: [], compressors: 0, ceilings: [], targets: [], nodes: 0 };

class FakeParam {
  constructor(
    public value = 0,
    private owner: FakeGain | null = null,
    private isGain = false,
  ) {}
  setValueAtTime(v: number) {
    this.value = v;
    return this;
  }
  exponentialRampToValueAtTime(v: number) {
    if (this.isGain) rec.gainPeaks.push(v);
    this.value = v;
    return this;
  }
  linearRampToValueAtTime(v: number) {
    if (this.isGain) rec.gainPeaks.push(v);
    this.value = v;
    return this;
  }
  setTargetAtTime(v: number) {
    if (this.owner) rec.targets.push({ node: this.owner, value: v });
    this.value = v;
    return this;
  }
  cancelScheduledValues() {
    return this;
  }
}
class FakeNode {
  outputs: unknown[] = [];
  constructor() {
    rec.nodes++;
  }
  connect(n: unknown) {
    this.outputs.push(n);
    return n;
  }
  disconnect() {}
}
class FakeGain extends FakeNode {
  gain: FakeParam;
  constructor() {
    super();
    this.gain = new FakeParam(1, this, true);
  }
}
class FakeOsc extends FakeNode {
  private t: OscillatorType = 'sine';
  frequency = new FakeParam(440);
  detune = new FakeParam(0);
  get type() {
    return this.t;
  }
  set type(v: OscillatorType) {
    this.t = v;
  }
  start() {
    rec.oscTypes.push(this.t);
  }
  stop() {}
}
class FakeFilter extends FakeNode {
  type = 'lowpass';
  frequency = new FakeParam(350);
  Q = new FakeParam(1);
}
class FakeCompressor extends FakeNode {
  threshold = new FakeParam(-24);
  knee = new FakeParam(30);
  ratio = new FakeParam(12);
  attack = new FakeParam(0.003);
  release = new FakeParam(0.25);
  constructor() {
    super();
    rec.compressors++;
  }
}
class FakeContext {
  currentTime = 0;
  sampleRate = 4000;
  state = 'running';
  destination = new FakeNode();
  createGain() {
    return new FakeGain();
  }
  createOscillator() {
    return new FakeOsc();
  }
  createBiquadFilter() {
    return new FakeFilter();
  }
  createDynamicsCompressor() {
    return new FakeCompressor();
  }
  createConvolver() {
    return Object.assign(new FakeNode(), { buffer: null as unknown });
  }
  createBufferSource() {
    return Object.assign(new FakeNode(), { buffer: null as unknown, start() {}, stop() {} });
  }
  createBuffer(channels: number, length: number, sampleRate: number) {
    const data = Array.from({ length: channels }, () => new Float32Array(length));
    return { sampleRate, length, numberOfChannels: channels, getChannelData: (c: number) => data[c] };
  }
  resume() {
    return Promise.resolve();
  }
}

function cartridgePet(id: string) {
  return CARTRIDGE_2026_12_14.pets.find((p) => p.id === id)!;
}

describe('Pass 3 — Apple typography (self-hosted, zero faux italics)', () => {
  it('bundles Plus Jakarta Sans + JetBrains Mono locally and leads both stacks with them', () => {
    expect(PKG.dependencies['@fontsource-variable/plus-jakarta-sans']).toBeTruthy();
    expect(PKG.dependencies['@fontsource-variable/jetbrains-mono']).toBeTruthy();
    expect(MAIN_TS).toMatch(/import '@fontsource-variable\/plus-jakarta-sans\/wght\.css'/);
    expect(MAIN_TS).toMatch(/import '@fontsource-variable\/jetbrains-mono\/wght\.css'/);
    expect(CSS).toMatch(/--font-sans:\s*"Plus Jakarta Sans Variable"/);
    expect(CSS).toMatch(/--font-mono:\s*"JetBrains Mono Variable"/);
    expect(CSS).not.toMatch(/Segoe UI|Consolas/);
  });

  it('has zero italic declarations and neutralises <em>/<i> to upright weight', () => {
    expect(CSS).not.toMatch(/font-style:\s*italic/);
    expect(CSS).toMatch(/em,\s*i,\s*cite,\s*address,\s*dfn\s*\{\s*font-style:\s*normal;/);
    expect(CSS).toMatch(/--tracking-display:\s*-0\.025em/);
    expect(CSS).toMatch(/--ink-primary:\s*rgba\(255, 255, 255, 0\.95\)/);
    expect(CSS).toMatch(/--ink-secondary:\s*rgba\(226, 224, 255, 0\.76\)/);
    expect(CSS).toMatch(/\.tabular-num\s*\{[^}]*font-variant-numeric:\s*tabular-nums/);
  });
});

describe('Pass 3 — custom voxel pet portraits', () => {
  it('ships a well-formed 16x16 voxel map for every cartridge pet', () => {
    for (const pet of CARTRIDGE_2026_12_14.pets) {
      expect(hasPetPortrait(pet.id), pet.id).toBe(true);
      const spec = PET_PORTRAITS[pet.id as keyof typeof PET_PORTRAITS];
      expect(spec.rows).toHaveLength(16);
      for (const row of spec.rows) {
        expect(row, `${pet.id} row`).toHaveLength(16);
        for (const ch of row) {
          if (ch !== '.') expect(spec.palette[ch], `${pet.id} palette '${ch}'`).toMatch(/^#[0-9a-f]{6}$/i);
        }
      }
    }
  });

  it('every portrait is visually distinct (no copy-pasted glyph)', () => {
    const bodies = CARTRIDGE_2026_12_14.pets.map((p) => petPortrait(p.id, 32).replace(/data-pet-portrait="[^"]+"/, ''));
    expect(new Set(bodies).size).toBe(CARTRIDGE_2026_12_14.pets.length);
  });

  it('renders crisp inline SVG and falls back to the paw glyph for unknown pets', () => {
    const svg = petPortrait('waddles', 40);
    expect(svg).toMatch(/^<svg class="pet-portrait" data-pet-portrait="waddles" width="40" height="40" viewBox="0 0 32 32" shape-rendering="crispEdges"/);
    expect(svg).toContain('fill="#ff6fa8"'); // rose-pink scarf + beanie, same hex as the 3D model
    expect(svg).not.toMatch(/[\u{1F000}-\u{1FAFF}]/u);
    expect(hasPetPortrait('unicorn')).toBe(false);
    expect(petPortrait('unicorn')).toContain('class="svg-icon"');
  });

  it('Sanctuary pet cards show six distinct portraits and Waddles wears his scarf & beanie', () => {
    const host = document.createElement('div');
    const state = createDefaultState();
    mountSanctuaryShop(host, {
      cartridge: CARTRIDGE_2026_12_14,
      getState: () => state,
      onBuyBlockPack: () => {},
      onUnlockPet: () => {},
      onSelectActivePet: () => {},
      onUnlockDecor: () => {},
      onClose: () => {},
    });
    const ids = [...host.querySelectorAll('.pet-emblem [data-pet-portrait]')].map((el) => el.getAttribute('data-pet-portrait'));
    expect(ids).toEqual(['pip', 'mochi', 'waddles', 'luna', 'clover', 'sparkle']);
    const bio = cartridgePet('waddles').bio;
    expect(bio).toMatch(/rose-pink scarf/);
    expect(bio).toMatch(/beanie/);
    expect(bio).not.toMatch(/bow tie|rose-gold/i);
    expect(host.textContent).toContain('rose-pink scarf');
  });

  it('Focus Bar active-buddy badge shows the active pet portrait', () => {
    const state = { ...createDefaultState(), activePetId: 'luna' };
    const ctx = { cartridge: CARTRIDGE_2026_12_14, getState: () => state } as unknown as ArenaHostContext;
    const html = renderFocusBar({ title: 'Test', ctx });
    expect(html).toContain('data-pet-portrait="luna"');
  });
});

describe('Pass 3 — cozy OST mix, ducking & mute', () => {
  const originalCtx = (window as unknown as { AudioContext?: unknown }).AudioContext;

  beforeAll(() => {
    localStorage.removeItem(AUDIO_PREFS_KEY);
    audioCore.reloadPrefs();
    (window as unknown as { AudioContext: unknown }).AudioContext = FakeContext;
    audioCore.unlock();
    cozyOst.start();
  });

  afterAll(() => {
    (window as unknown as { AudioContext?: unknown }).AudioContext = originalCtx;
    cozyOst.setDuck('focus', false);
    cozyOst.setDuck('voice', false);
    audioCore.setMasterMuted(true); // stops the scheduler interval for the rest of the run
    localStorage.removeItem(AUDIO_PREFS_KEY);
  });

  beforeEach(() => {
    audioCore.setMasterMuted(false);
    audioCore.setPrefs({ music: true, sfx: true });
    cozyOst.setDuck('focus', false);
    cozyOst.setDuck('voice', false);
  });

  it('pure mix rule: full on the Hub, ~22% whisper when ducked, silent when muted / off / hidden', () => {
    expect(OST_DUCK_RATIO).toBeCloseTo(0.22, 5);
    expect(computeOstLevel({ masterMuted: false, musicEnabled: true, ducked: false })).toBe(OST_BASE_LEVEL);
    expect(computeOstLevel({ masterMuted: false, musicEnabled: true, ducked: true })).toBeCloseTo(OST_BASE_LEVEL * 0.22, 6);
    expect(computeOstLevel({ masterMuted: true, musicEnabled: true, ducked: false })).toBe(0);
    expect(computeOstLevel({ masterMuted: false, musicEnabled: false, ducked: false })).toBe(0);
    expect(computeOstLevel({ masterMuted: false, musicEnabled: true, ducked: false, hidden: true })).toBe(0);
  });

  it('builds a never-clipping master chain: DynamicsCompressor + soft ceiling < 1', () => {
    expect(audioCore.hasContext()).toBe(true);
    expect(rec.compressors).toBe(1);
    expect(MASTER_CEILING).toBeLessThan(1);
    expect(cozyOst.isScheduling()).toBe(true);
    expect(rec.oscTypes.length).toBeGreaterThan(5); // the first chord is already scheduled
  });

  it('Focus Arenas + spoken words duck the OST (overlapping reasons) and it swells back on the Hub', () => {
    expect(cozyOst.getTargetLevel()).toBe(OST_BASE_LEVEL);
    cozyOst.setDuck('focus', true);
    expect(cozyOst.getTargetLevel()).toBeCloseTo(OST_BASE_LEVEL * OST_DUCK_RATIO, 6);
    expect(audioCore.getMusicLevel()).toBeCloseTo(OST_BASE_LEVEL * OST_DUCK_RATIO, 6);
    expect(rec.targets.at(-1)!.value).toBeCloseTo(OST_BASE_LEVEL * OST_DUCK_RATIO, 6);

    cozyOst.setDuck('voice', true);
    cozyOst.setDuck('focus', false);
    expect(cozyOst.isDucked()).toBe(true); // still speaking
    cozyOst.setDuck('voice', false);
    expect(cozyOst.isDucked()).toBe(false);
    expect(audioCore.getMusicLevel()).toBe(OST_BASE_LEVEL);
  });

  it('voiceEngine.speak() raises and then releases the voice duck', () => {
    const events: boolean[] = [];
    const off = voiceEngine.onSpeakingChange((on) => {
      events.push(on);
      cozyOst.setDuck('voice', on);
    });
    voiceEngine.speak('Hello there, friend!');
    off();
    // jsdom has no speechSynthesis, so the engine must release the duck instead of sticking at 22%
    expect(events).toEqual([true, false]);
    expect(cozyOst.isDucked()).toBe(false);
    expect(voiceEngine.isSpeaking()).toBe(false);
  });

  it('master mute, Music toggle and SFX toggle are independent and persisted', () => {
    sfx.setMuted(true);
    expect(audioCore.getMusicLevel()).toBe(0);
    expect(cozyOst.isScheduling()).toBe(false);
    expect(sfx.isAudible()).toBe(false);
    sfx.setMuted(false);
    expect(cozyOst.isScheduling()).toBe(true);

    audioCore.setPrefs({ music: false });
    expect(audioCore.getMusicLevel()).toBe(0);
    expect(sfx.isAudible()).toBe(true);
    expect(JSON.parse(localStorage.getItem(AUDIO_PREFS_KEY)!)).toEqual({ music: false, sfx: true });

    audioCore.setPrefs({ music: true, sfx: false });
    expect(sfx.isAudible()).toBe(false);
    expect(audioCore.getMusicLevel()).toBe(OST_BASE_LEVEL);
    expect(loadAudioPrefs()).toEqual({ music: true, sfx: false });
  });

  it('every SFX cue plays through the shared bus with soft waveforms and gentle peaks', () => {
    rec.oscTypes.length = 0;
    rec.gainPeaks.length = 0;
    const cues: (() => void)[] = [
      () => sfx.playTap(),
      () => sfx.playSparkle(),
      ...['amethyst', 'rose_glow', 'snow_pine', 'starlight_gold', 'crystal_glass', 'fairy_lantern', 'pink_heart'].map(
        (t) => () => sfx.playBlockPlace(t),
      ),
      () => sfx.playBlockMine(),
      () => sfx.playBlockUndo(),
      ...Object.keys(PET_CHIRP_BASE_HZ).map((id) => () => sfx.playPetChirp(id)),
      // v5.2: the cabin-roof slide is gone; chopping, the interior door chime and the six room props replace it
      ...(['tree', 'rock', 'bush'] as const).flatMap((kind) => [
        () => sfx.playChop(kind, 1, false),
        () => sfx.playChop(kind, 2, false),
        () => sfx.playChop(kind, 3, true),
      ]),
      () => sfx.playDoorChime(),
      ...['healing-station', 'prism-loom', 'silly-button', 'lantern-bell', 'service-bell', 'crown-showcase'].map(
        (id) => () => sfx.playInteriorProp(id),
      ),
      () => sfx.playFountainSplash(),
      () => sfx.playSnowmanHatTip(),
      () => sfx.playAnvilStrike(),
      () => sfx.playGoldenCrit(),
      () => sfx.playBlockShatter(),
      () => sfx.playBundleTen(),
      ...[1, 5, 10, 25].map((c) => () => sfx.playCoinClink(c)),
      () => sfx.playClockTick(),
      () => sfx.playRewindShield(),
      () => sfx.playStarFanfare(),
      () => sfx.playCrownFinale(),
    ];
    for (const cue of cues) expect(cue).not.toThrow();
    expect(rec.oscTypes.length).toBeGreaterThan(cues.length);
    // Zero harshness: never a raw square or saw buzzer
    expect(rec.oscTypes.filter((t) => t === 'square' || t === 'sawtooth')).toEqual([]);
    expect(Math.max(...rec.gainPeaks)).toBeLessThanOrEqual(0.2);
  });

  it('SFX are silent (zero nodes) when the SFX channel is off', () => {
    audioCore.setPrefs({ sfx: false });
    rec.oscTypes.length = 0;
    sfx.playStarFanfare();
    sfx.playBlockPlace('amethyst');
    expect(rec.oscTypes).toEqual([]);
  });

  it('pet chirps are pitch-distinct and coin clinks scale with coin value', () => {
    expect(new Set(Object.values(PET_CHIRP_BASE_HZ)).size).toBe(6);
    expect(coinPitchForCents(25)).toBeLessThan(coinPitchForCents(5));
    expect(coinPitchForCents(5)).toBeLessThan(coinPitchForCents(10));
  });

  it('score uses the specified progressions', () => {
    expect(DAY_PROGRESSION.map((c) => c.name)).toEqual(['Fmaj7', 'Cmaj9', 'Dm9', 'Bbmaj7']);
    expect(AURORA_PROGRESSION).toHaveLength(4);
    for (const chord of [...DAY_PROGRESSION, ...AURORA_PROGRESSION]) {
      // Never shrill: melody stays at or below D6 (MIDI 86, ~1175 Hz)
      expect(Math.max(...chord.melody)).toBeLessThanOrEqual(86);
    }
  });
});
