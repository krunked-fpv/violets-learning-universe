/**
 * Chunky, Zero-Harshness Tactile SFX (pure Web Audio, zero audio files)
 *
 * Every cue is built from soft sines/triangles, damped bell partials and filtered noise, routed
 * through the shared audio core (master DynamicsCompressor + soft gain ceiling => never clips).
 * Design rules: no raw square/saw waves, nothing above ~2.6 kHz fundamental, a slip is a playful
 * rubber boing (never a buzzer), and a success always resolves on a warm major interval.
 */
import { audioCore } from './audioCore';
import type { PetId } from '../world/voxelPets';
import type { BuildBlockType } from '../state/storage';

interface ToneOpts {
  type?: OscillatorType;
  peak?: number;
  delay?: number;
  endFreq?: number;
  attack?: number;
  /** Low-pass cutoff (Hz) for extra warmth */
  lowpass?: number;
  /** 0..1 reverb send */
  wet?: number;
  /** Vibrato depth (Hz) and rate (Hz) */
  vibrato?: { depth: number; rate: number };
}

interface NoiseOpts {
  peak?: number;
  delay?: number;
  filter?: BiquadFilterType;
  freq?: number;
  endFreq?: number;
  q?: number;
  attack?: number;
  wet?: number;
}

/** Bell partial: [frequency ratio, relative gain, relative decay] */
type Partial3 = readonly [number, number, number];

const BELL_PARTIALS: readonly Partial3[] = [
  [1, 1, 1],
  [2.76, 0.32, 0.5],
  [5.4, 0.12, 0.28],
];

/** Mellow, slightly inharmonic anvil/bell partials (struck metal, but rounded). */
const ANVIL_PARTIALS: readonly Partial3[] = [
  [1, 1, 1],
  [2.32, 0.42, 0.62],
  [4.25, 0.18, 0.36],
  [6.1, 0.07, 0.22],
];

const XYLO_PARTIALS: readonly Partial3[] = [
  [1, 1, 1],
  [3.93, 0.16, 0.22],
];

const COIN_PARTIALS: readonly Partial3[] = [
  [1, 1, 1],
  [2.42, 0.34, 0.6],
  [3.87, 0.12, 0.35],
];

/** Cents value -> coin "clink" pitch: bigger coins ring lower and richer, like real change. */
export function coinPitchForCents(cents: number): number {
  if (cents >= 25) return 1396.9; // quarter: F6 — big, round
  if (cents >= 10) return 2093.0; // dime: C7 — small, bright
  if (cents >= 5) return 1661.2; // nickel: G#6 — chunky
  return 1760.0; // penny: A6 — soft copper (played damped)
}

/** Per-pet chirp voice. Pitch-distinct so each buddy is recognisable with eyes closed. */
export const PET_CHIRP_BASE_HZ: Readonly<Record<PetId, number>> = {
  pip: 880, // fox yip
  mochi: 560, // bubbly axolotl squeak
  luna: 392, // soft hoot
  waddles: 523.25, // little penguin honk-squeak
  clover: 1318.5, // tiny bunny squeaks
  sparkle: 698.5, // dragon trill + shimmer
};

class SfxEngine {
  private noiseBuffer: AudioBuffer | null = null;

  /** Master mute (the top-right Speaker icon). Kept for every existing caller. */
  public setMuted(muted: boolean): void {
    audioCore.setMasterMuted(muted);
  }

  public isMuted(): boolean {
    return audioCore.isMasterMuted();
  }

  /** True when SFX would actually be heard (master on AND the SFX channel on). */
  public isAudible(): boolean {
    return audioCore.isSfxAudible();
  }

  private buses() {
    if (!audioCore.isSfxAudible()) return null;
    return audioCore.sfxBuses();
  }

  private connectOut(node: AudioNode, wet: number, b: { dry: GainNode; wet: GainNode; ctx: AudioContext }): void {
    node.connect(b.dry);
    if (wet > 0) {
      const send = b.ctx.createGain();
      send.gain.value = wet;
      node.connect(send);
      send.connect(b.wet);
    }
  }

  private tone(freq: number, duration: number, opts: ToneOpts = {}): void {
    const b = this.buses();
    if (!b) return;
    const { ctx } = b;
    const now = ctx.currentTime + (opts.delay ?? 0);
    const peak = Math.min(0.2, opts.peak ?? 0.1);
    const attack = opts.attack ?? 0.008;
    const osc = ctx.createOscillator();
    const amp = ctx.createGain();
    osc.type = opts.type ?? 'sine';
    osc.frequency.setValueAtTime(freq, now);
    if (opts.endFreq !== undefined) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(30, opts.endFreq), now + duration);
    }
    let vib: OscillatorNode | null = null;
    if (opts.vibrato) {
      vib = ctx.createOscillator();
      const vibGain = ctx.createGain();
      vib.frequency.value = opts.vibrato.rate;
      vibGain.gain.value = opts.vibrato.depth;
      vib.connect(vibGain);
      vibGain.connect(osc.frequency);
      vib.start(now);
      vib.stop(now + duration + 0.05);
    }
    amp.gain.setValueAtTime(0.0001, now);
    amp.gain.exponentialRampToValueAtTime(peak, now + attack);
    amp.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(amp);
    let out: AudioNode = amp;
    if (opts.lowpass) {
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = opts.lowpass;
      lp.Q.value = 0.5;
      amp.connect(lp);
      out = lp;
    }
    this.connectOut(out, opts.wet ?? 0.18, b);
    osc.start(now);
    osc.stop(now + duration + 0.05);
  }

  /** Struck bell / tine / bar: a fundamental plus damped partials, each with its own decay. */
  private bell(freq: number, duration: number, peak: number, delay = 0, partials: readonly Partial3[] = BELL_PARTIALS, wet = 0.3): void {
    for (const [ratio, gain, decay] of partials) {
      const f = freq * ratio;
      if (f > 9000) continue;
      this.tone(f, Math.max(0.06, duration * decay), {
        peak: peak * gain,
        delay,
        attack: 0.003,
        wet,
      });
    }
  }

  private getNoise(ctx: AudioContext): AudioBuffer {
    if (this.noiseBuffer && this.noiseBuffer.sampleRate === ctx.sampleRate) return this.noiseBuffer;
    const len = Math.floor(ctx.sampleRate * 1.2);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    this.noiseBuffer = buf;
    return buf;
  }

  private noise(duration: number, opts: NoiseOpts = {}): void {
    const b = this.buses();
    if (!b) return;
    const { ctx } = b;
    const now = ctx.currentTime + (opts.delay ?? 0);
    const src = ctx.createBufferSource();
    src.buffer = this.getNoise(ctx);
    const filter = ctx.createBiquadFilter();
    filter.type = opts.filter ?? 'bandpass';
    filter.frequency.setValueAtTime(opts.freq ?? 1200, now);
    if (opts.endFreq !== undefined) {
      filter.frequency.exponentialRampToValueAtTime(Math.max(40, opts.endFreq), now + duration);
    }
    filter.Q.value = opts.q ?? 0.9;
    const amp = ctx.createGain();
    const peak = Math.min(0.16, opts.peak ?? 0.05);
    amp.gain.setValueAtTime(0.0001, now);
    amp.gain.exponentialRampToValueAtTime(peak, now + (opts.attack ?? 0.004));
    amp.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    src.connect(filter);
    filter.connect(amp);
    this.connectOut(amp, opts.wet ?? 0.12, b);
    const offset = Math.random() * 0.5;
    src.start(now, offset, duration + 0.05);
  }

  /** The chunky, satisfying body every block shares (a soft felt "thock"). */
  private thock(delay = 0, pitch = 150): void {
    this.tone(pitch, 0.11, { peak: 0.15, delay, endFreq: pitch * 0.58, attack: 0.002, lowpass: 900, wet: 0.08 });
    this.noise(0.045, { peak: 0.05, delay, filter: 'lowpass', freq: 700, wet: 0.05 });
  }

  // =========================================================================
  // UI basics
  // =========================================================================

  public playTap(): void {
    this.tone(640, 0.07, { peak: 0.07, endFreq: 860, wet: 0.1 });
    this.noise(0.012, { peak: 0.018, filter: 'bandpass', freq: 3000, q: 2, wet: 0 });
  }

  public playHomeWarp(): void {
    [783.99, 1046.5, 1568].forEach((hz, i) =>
      this.bell(hz, 0.65, 0.032, i * 0.075, XYLO_PARTIALS, 0.48));
  }

  public playGateWait(): void {
    this.bell(659.25, 0.42, 0.027, 0, XYLO_PARTIALS, 0.4);
    this.bell(987.77, 0.7, 0.022, 0.17, XYLO_PARTIALS, 0.46);
  }

  public playSparkle(): void {
    const notes = [1046.5, 1318.5, 1568.0];
    notes.forEach((n, i) => this.bell(n, 0.55, 0.06, i * 0.06));
  }

  // =========================================================================
  // Minecraft Build Terrace
  // =========================================================================

  /** Warm pitch-tailored placement voice per block material. */
  public playBlockPlace(type: BuildBlockType | string = 'amethyst'): void {
    switch (type) {
      case 'amethyst':
        // Crystalline ring over the chunky body
        this.thock(0, 160);
        this.bell(1046.5, 0.9, 0.07, 0.02);
        this.bell(1568.0, 0.6, 0.035, 0.05);
        break;
      case 'rose_glow':
        this.thock(0, 150);
        this.bell(880, 0.75, 0.065, 0.02);
        break;
      case 'snow_pine':
        // Timber: a warm hollow wooden knock
        this.tone(210, 0.09, { type: 'triangle', peak: 0.14, endFreq: 150, attack: 0.002, lowpass: 1400, wet: 0.08 });
        this.noise(0.04, { peak: 0.06, filter: 'bandpass', freq: 950, q: 3, wet: 0.05 });
        this.tone(440, 0.06, { peak: 0.05, delay: 0.012, endFreq: 380, lowpass: 1800, wet: 0.06 });
        break;
      case 'starlight_gold':
        // Bright gold clink
        this.thock(0, 170);
        this.bell(1568.0, 0.45, 0.07, 0.015, COIN_PARTIALS);
        this.bell(2093.0, 0.35, 0.04, 0.06, COIN_PARTIALS);
        break;
      case 'crystal_glass':
        this.thock(0, 165);
        this.bell(1318.5, 0.55, 0.06, 0.015, [[1, 1, 1], [3.9, 0.14, 0.3]]);
        break;
      case 'fairy_lantern':
        // Lantern: a soft little chime pair
        this.thock(0, 140);
        this.bell(784.0, 1.1, 0.05, 0.03);
        this.bell(1174.7, 1.0, 0.04, 0.1);
        break;
      case 'pink_heart':
        this.thock(0, 150);
        this.tone(520, 0.16, { peak: 0.07, endFreq: 790, attack: 0.02, wet: 0.2 });
        this.bell(1046.5, 0.5, 0.035, 0.08);
        break;
      default:
        this.thock(0, 150);
        this.bell(987.8, 0.6, 0.05, 0.02);
    }
  }

  /**
   * ASMR Blueprint Snap: layered on top of the block's own placement voice when it lands on a
   * glowing hologram slot — a soft magnetic click, then a sparkling harmonic fifth that rises
   * a little with every slot filled (progress 0..1).
   */
  public playBlueprintSnap(progress = 0): void {
    const lift = Math.pow(2, Math.round(Math.max(0, Math.min(1, progress)) * 5) / 12);
    this.noise(0.018, { peak: 0.03, delay: 0.04, filter: 'bandpass', freq: 2600, q: 5, wet: 0.05 });
    this.bell(783.99 * lift, 0.9, 0.045, 0.06, XYLO_PARTIALS, 0.42);
    this.bell(1174.7 * lift, 0.8, 0.032, 0.1, BELL_PARTIALS, 0.48);
    this.noise(0.28, { peak: 0.012, filter: 'highpass', freq: 5600, attack: 0.05, wet: 0.5, delay: 0.1 });
  }

  /** Blueprint Complete: a joyful sparkle fanfare (shorter + softer than an Arena Star). */
  public playBlueprintComplete(): void {
    const run = [783.99, 987.77, 1174.7, 1568.0, 1975.5];
    run.forEach((n, i) => this.bell(n, 0.9, 0.05, i * 0.07, BELL_PARTIALS, 0.45));
    for (const n of [392.0, 493.88, 587.33]) {
      this.tone(n, 1.2, { type: 'triangle', peak: 0.03, delay: 0.32, attack: 0.08, lowpass: 1600, wet: 0.4 });
    }
    this.noise(0.6, { peak: 0.016, filter: 'highpass', freq: 5200, attack: 0.1, wet: 0.55, delay: 0.3 });
  }

  /** "Ask Pip": a tiny two-note kalimba whisper that climbs one step per clue rung. */
  public playPipWhisper(level = 1): void {
    const base = [659.25, 739.99, 830.61][Math.max(0, Math.min(2, level - 1))];
    this.bell(base, 0.7, 0.045, 0, XYLO_PARTIALS, 0.4);
    this.bell(base * 1.5, 0.6, 0.03, 0.09, XYLO_PARTIALS, 0.45);
  }

  /** Crisp crumble-pop when a block is mined. */
  public playBlockMine(): void {
    for (let i = 0; i < 3; i++) {
      this.noise(0.09, { peak: 0.06 - i * 0.012, delay: i * 0.028, filter: 'lowpass', freq: 2600 - i * 500, endFreq: 500, wet: 0.08 });
    }
    this.tone(180, 0.08, { peak: 0.1, endFreq: 110, lowpass: 800, wet: 0.05 });
    this.tone(360, 0.06, { peak: 0.06, delay: 0.09, endFreq: 560, wet: 0.12 });
  }

  /** Soft reverse-whoosh for undo. */
  public playBlockUndo(): void {
    this.noise(0.24, { peak: 0.045, filter: 'bandpass', freq: 1900, endFreq: 480, q: 1.2, attack: 0.08, wet: 0.2 });
    this.tone(523.25, 0.2, { peak: 0.05, endFreq: 392, attack: 0.04, wet: 0.2 });
  }

  // =========================================================================
  // Living world & pets
  // =========================================================================

  /** Six tiny, pitch-distinct buddy voices (falls back to a generic chirp). */
  public playPetChirp(petId?: PetId | string): void {
    switch (petId) {
      case 'pip':
        this.tone(880, 0.07, { peak: 0.08, endFreq: 1320, wet: 0.15 });
        this.tone(1100, 0.09, { peak: 0.07, delay: 0.085, endFreq: 1480, wet: 0.15 });
        break;
      case 'mochi':
        this.tone(560, 0.1, { peak: 0.08, endFreq: 840, attack: 0.015, wet: 0.2 });
        this.tone(660, 0.12, { peak: 0.07, delay: 0.11, endFreq: 960, attack: 0.015, wet: 0.2 });
        break;
      case 'luna':
        this.tone(392, 0.24, { peak: 0.09, endFreq: 370, attack: 0.07, lowpass: 1200, wet: 0.3 });
        this.tone(349.2, 0.32, { peak: 0.08, delay: 0.28, endFreq: 330, attack: 0.08, lowpass: 1200, wet: 0.3 });
        break;
      case 'waddles':
        this.tone(523.25, 0.12, { type: 'triangle', peak: 0.08, endFreq: 690, lowpass: 1500, wet: 0.12 });
        this.tone(690, 0.1, { type: 'triangle', peak: 0.06, delay: 0.13, endFreq: 600, lowpass: 1500, wet: 0.12 });
        break;
      case 'clover':
        for (let i = 0; i < 3; i++) {
          this.tone(1318.5 + i * 90, 0.05, { peak: 0.055, delay: i * 0.06, endFreq: 1760 + i * 90, wet: 0.12 });
        }
        break;
      case 'sparkle':
        this.tone(698.5, 0.16, { peak: 0.08, endFreq: 1396.9, vibrato: { depth: 40, rate: 18 }, wet: 0.2 });
        this.bell(1760, 0.5, 0.035, 0.14);
        break;
      default:
        this.tone(720, 0.08, { peak: 0.08, endFreq: 1080, wet: 0.15 });
        this.tone(960, 0.1, { peak: 0.08, delay: 0.085, endFreq: 1340, wet: 0.15 });
    }
  }

  /** Wishing Fountain: a sparkling water-harp glissando over a soft splash. */
  public playFountainSplash(): void {
    this.noise(0.45, { peak: 0.05, filter: 'highpass', freq: 1400, attack: 0.01, wet: 0.35 });
    const harp = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5, 1174.7, 1318.5];
    harp.forEach((n, i) => {
      this.tone(n, 0.7, { type: 'triangle', peak: 0.045, delay: 0.04 + i * 0.045, attack: 0.003, lowpass: 3200, wet: 0.45 });
    });
  }

  /** Snowman Hat Tip: a playful two-bar xylophone + rubbery boing. */
  public playSnowmanHatTip(): void {
    this.bell(783.99, 0.35, 0.08, 0, XYLO_PARTIALS, 0.2);
    this.bell(1046.5, 0.4, 0.08, 0.1, XYLO_PARTIALS, 0.2);
    this.tone(262, 0.42, { peak: 0.08, delay: 0.2, endFreq: 392, attack: 0.01, vibrato: { depth: 26, rate: 11 }, lowpass: 1400, wet: 0.15 });
  }

  /** Cocoa cart: little warm bubble blips. */
  public playCocoaBubble(): void {
    for (let i = 0; i < 4; i++) {
      const f = 300 + Math.random() * 160;
      this.tone(f, 0.08, { peak: 0.05, delay: i * 0.09 + Math.random() * 0.03, endFreq: f * 1.8, attack: 0.01, wet: 0.2 });
    }
  }

  /** Mailbox: a small brass ding. */
  public playMailboxDing(): void {
    this.bell(1174.7, 0.7, 0.06);
    this.bell(1568.0, 0.6, 0.04, 0.09);
  }

  // =========================================================================
  // Learning arenas (encouraging, anti-stress)
  // =========================================================================

  /** Resonant bell-anvil ping on forging a spelling word. */
  public playAnvilStrike(): void {
    this.tone(150, 0.12, { peak: 0.14, endFreq: 70, attack: 0.002, lowpass: 700, wet: 0.05 });
    this.noise(0.018, { peak: 0.05, filter: 'bandpass', freq: 3000, q: 1.5, wet: 0.1 });
    this.bell(1318.5, 1.4, 0.085, 0.004, ANVIL_PARTIALS, 0.4);
  }

  /** @deprecated alias kept for older call sites — prefer playAnvilStrike(). */
  public playAnvilForge(): void {
    this.playAnvilStrike();
  }

  /** Shimmering ascending arpeggio for calm, un-rushed accuracy. */
  public playGoldenCrit(): void {
    const notes = [659.25, 880.0, 1108.7, 1318.5, 1760.0];
    notes.forEach((n, i) => this.bell(n, i === notes.length - 1 ? 1.1 : 0.55, 0.06, i * 0.055));
  }

  /** Gentle, playful rubber-boing wobble on a slip. NEVER a harsh buzzer. */
  public playRewindShield(): void {
    this.tone(330, 0.46, { peak: 0.085, endFreq: 262, attack: 0.02, vibrato: { depth: 34, rate: 9 }, lowpass: 1200, wet: 0.18 });
    this.tone(196, 0.3, { type: 'triangle', peak: 0.04, delay: 0.05, endFreq: 220, attack: 0.03, lowpass: 700, wet: 0.1 });
  }

  /** @deprecated alias kept for older call sites — prefer playRewindShield(). */
  public playRewindWobble(): void {
    this.playRewindShield();
  }

  /** Satisfying crystalline crunch when splitting a 2-digit number into Tens & Ones. */
  public playBlockShatter(): void {
    this.tone(210, 0.09, { peak: 0.12, endFreq: 120, attack: 0.002, lowpass: 900, wet: 0.05 });
    this.noise(0.14, { peak: 0.06, filter: 'highpass', freq: 2200, attack: 0.002, wet: 0.2 });
    const glints = [1760, 2093, 1975.5, 2349.3];
    glints.forEach((g, i) => this.bell(g, 0.3, 0.025, 0.02 + i * 0.03 + Math.random() * 0.015, XYLO_PARTIALS, 0.35));
  }

  /** Triumphant harmonic power-up chime on bundling 10 Ones -> 1 Ten. */
  public playBundleTen(): void {
    this.noise(0.32, { peak: 0.03, filter: 'bandpass', freq: 500, endFreq: 2600, q: 1.1, attack: 0.15, wet: 0.25 });
    const run = [523.25, 659.25, 783.99, 1046.5];
    run.forEach((n, i) => this.bell(n, 0.5, 0.06, 0.06 + i * 0.05));
    for (const n of [523.25, 783.99, 1318.5]) this.bell(n, 1.3, 0.045, 0.3);
  }

  /** Metallic coin clink, pitch scaled by coin value (quarter / dime / nickel / penny). */
  public playCoinClink(cents = 10): void {
    const f = coinPitchForCents(cents);
    const penny = cents < 5;
    const dur = penny ? 0.22 : 0.4;
    this.bell(f, dur, penny ? 0.05 : 0.065, 0, COIN_PARTIALS, 0.18);
    this.bell(f * 1.06, dur * 0.7, penny ? 0.025 : 0.035, 0.055, COIN_PARTIALS, 0.18);
  }

  /** Crisp wooden clockwork tick-tock on a 5-minute turn. */
  public playClockTick(): void {
    this.noise(0.014, { peak: 0.05, filter: 'bandpass', freq: 2400, q: 4, wet: 0.05 });
    this.tone(1250, 0.03, { type: 'triangle', peak: 0.045, endFreq: 950, attack: 0.001, lowpass: 2600, wet: 0.08 });
    this.noise(0.014, { peak: 0.035, delay: 0.11, filter: 'bandpass', freq: 1700, q: 4, wet: 0.05 });
    this.tone(930, 0.035, { type: 'triangle', peak: 0.035, delay: 0.11, endFreq: 760, attack: 0.001, lowpass: 2200, wet: 0.08 });
  }

  public playChimeNote(hz = 523.25): void {
    this.bell(hz, 1.05, 0.047, 0, XYLO_PARTIALS, 0.45);
  }

  public playPickaxe(hit: number): void {
    const hz = [523.25,659.25,783.99][hit-1];
    this.thock(0, hz / 3.6);
    this.noise(0.11, { peak: 0.075, filter: 'bandpass', freq: 2950, endFreq: 600, q: 1, wet: 0.12 });
    this.bell(hz,0.43,0.06,0.025);
    if (hit === 3) {
      this.playBlockMine();
      [1046.5,1318.5,1568,2093].forEach((f,i) => this.bell(f,0.77,0.045,0.075+i*0.067));
    }
  }

  /**
   * v3.0 Pillar 3 — Sky-Crate. `hit` 0 is the crate touching down on the plaza (soft thump +
   * sparkle); 1 and 2 are the rising chime-crunch of a cracking parcel; 3 is the shatter: a
   * splintering crunch under a bright ascending fanfare.
   */
  public playSkyCrate(hit: number): void {
    if (hit <= 0) {
      this.thock(0, 96);
      this.noise(0.16, { peak: 0.05, filter: 'lowpass', freq: 900, endFreq: 220, wet: 0.1 });
      [1318.5, 1760].forEach((f, i) => this.bell(f, 0.5, 0.035, 0.06 + i * 0.07));
      return;
    }
    const step = Math.min(3, hit);
    const hz = [587.33, 739.99, 880][step - 1];
    this.thock(0, 118 + step * 22);
    // The crunch: a short bright crackle that opens up a little more with every hit
    this.noise(0.09 + step * 0.03, { peak: 0.07 + step * 0.012, filter: 'bandpass', freq: 2400 + step * 500, endFreq: 520, q: 0.9, wet: 0.12 });
    this.bell(hz, 0.5, 0.062, 0.02);
    this.bell(hz * 1.5, 0.42, 0.034, 0.07);
    if (step === 3) {
      this.playBlockMine();
      this.noise(0.34, { delay: 0.03, peak: 0.06, filter: 'highpass', freq: 3200, wet: 0.2 });
      [880, 1108.73, 1318.5, 1760, 2217.46].forEach((f, i) => this.bell(f, 0.9, 0.05, 0.08 + i * 0.062));
    }
  }

  /** A new Wardrobe cosmetic unlocked: a warm three-note sparkle rise. */
  public playWardrobeUnlock(): void {
    [783.99, 1046.5, 1318.5, 1568].forEach((f, i) => this.bell(f, 1.0, 0.05, 0.34 + i * 0.09, XYLO_PARTIALS, 0.45));
  }

  public playHearth(): void {
    this.noise(0.52,{ peak: 0.018, filter: 'lowpass', freq: 580, wet: 0.04 });
    for (const delay of [0,0.16,0.19]) this.noise(0.032,{
      delay, peak: 0.022, filter: 'bandpass', freq: 940+Math.random()*1800, q: 2, wet: 0.05,
    });
  }

  public playAuroraSwell(): void {
    [196, 293.66, 392, 493.88, 587.33].forEach((freq,i) =>
      this.tone(freq, 1.5 - i * 0.1, { attack: 0.32, peak: 0.038, wet: 0.5, delay: i*0.1 }));
  }

  public playBeaconIgnite(): void {
    const notes = [523.25, 659.25, 783.99, 1046.5, 1318.5];
    notes.forEach((n, i) => this.bell(n, 0.8, 0.055, i * 0.075));
  }

  /** Rich, warm harmonic victory fanfare (Arena Star). */
  public playStarFanfare(): void {
    const brass = (f: number, d: number, t: number, peak = 0.07) => {
      this.tone(f, d, { type: 'triangle', peak, delay: t, attack: 0.025, lowpass: 2400, wet: 0.3 });
      this.tone(f * 2, d * 0.8, { peak: peak * 0.25, delay: t, attack: 0.03, lowpass: 3000, wet: 0.3 });
    };
    brass(523.25, 0.18, 0);
    brass(659.25, 0.18, 0.12);
    brass(783.99, 0.2, 0.24);
    brass(1046.5, 0.9, 0.38, 0.08);
    // Warm C major pad underneath the held top note
    for (const n of [261.63, 329.63, 392.0]) {
      this.tone(n, 1.1, { type: 'triangle', peak: 0.035, delay: 0.38, attack: 0.08, lowpass: 1500, wet: 0.35 });
    }
    this.bell(1568.0, 0.9, 0.04, 0.62);
    this.bell(2093.0, 0.8, 0.028, 0.72);
  }

  /** The 5/5 Frostcrystal Crown: a bigger, glowing finale with a falling-star cascade. */
  public playCrownFinale(): void {
    const climb = [349.23, 440.0, 523.25, 698.46, 880.0, 1046.5, 1396.9];
    climb.forEach((n, i) => {
      this.tone(n, 0.3, { type: 'triangle', peak: 0.06, delay: i * 0.07, attack: 0.02, lowpass: 2600, wet: 0.35 });
    });
    const t = climb.length * 0.07 + 0.05;
    // F major add9 bloom
    for (const n of [174.61, 349.23, 440.0, 523.25, 783.99]) {
      this.tone(n, 2.2, { type: 'triangle', peak: 0.035, delay: t, attack: 0.12, lowpass: 1800, wet: 0.45 });
    }
    this.bell(1396.9, 1.6, 0.06, t);
    // Falling-star cascade
    const fall = [2093.0, 1760.0, 1568.0, 1396.9, 1174.7, 1046.5];
    fall.forEach((n, i) => this.bell(n, 0.7, 0.035, t + 0.35 + i * 0.11, BELL_PARTIALS, 0.5));
  }

  // =========================================================================
  // Guided ASMR flow cues (Pass 4): calm, tactile, never rushed
  // =========================================================================

  /** Warm kalimba/celesta tine for Champion Check steps: C5 -> E5 -> G5 ascending triad. */
  public playChampionStep(stepIdx: number): void {
    const triad = [523.25, 659.25, 783.99];
    const f = triad[Math.max(0, Math.min(triad.length - 1, stepIdx))];
    this.bell(f, 1.2, 0.07, 0, XYLO_PARTIALS, 0.38);
    // Soft celesta octave shimmer a breath later
    this.bell(f * 2, 0.7, 0.022, 0.045, BELL_PARTIALS, 0.45);
    if (stepIdx >= triad.length - 1) {
      // Completed triad: let the whole C major chord bloom gently
      for (const n of triad) this.bell(n, 1.6, 0.03, 0.32, XYLO_PARTIALS, 0.5);
    }
  }

  /** Soft felt "un-tick" when a Champion step is unchecked. */
  public playSoftUntick(): void {
    this.tone(392, 0.16, { type: 'triangle', peak: 0.045, endFreq: 330, attack: 0.01, lowpass: 1100, wet: 0.15 });
  }

  /** Gentle wooden tap for the Shoulder -> Elbow -> Wrist arm-tap wave (pitch rises per joint). */
  public playWoodTap(jointIdx = 0): void {
    const pitch = [520, 620, 740][Math.max(0, Math.min(2, jointIdx))];
    this.tone(pitch, 0.06, { type: 'triangle', peak: 0.06, endFreq: pitch * 0.82, attack: 0.001, lowpass: 2000, wet: 0.12 });
    this.noise(0.02, { peak: 0.03, filter: 'bandpass', freq: pitch * 3, q: 3, wet: 0.06 });
  }

  /** Crystal-forge success: glowing hopper hum + resonant chime + sparkle dust. */
  public playCrystalForge(): void {
    this.tone(261.63, 0.5, { type: 'triangle', peak: 0.04, attack: 0.06, lowpass: 900, wet: 0.3 });
    this.bell(1046.5, 1.3, 0.07, 0.03, BELL_PARTIALS, 0.45);
    this.bell(1568.0, 1.0, 0.04, 0.12, BELL_PARTIALS, 0.5);
    this.noise(0.5, { peak: 0.018, filter: 'highpass', freq: 5200, attack: 0.08, wet: 0.5, delay: 0.05 });
  }

  /** A softer rubber boing for a wrong bin (gentler than the Rewind Shield). */
  public playSoftBoing(): void {
    this.tone(294, 0.38, { peak: 0.06, endFreq: 247, attack: 0.02, vibrato: { depth: 22, rate: 8 }, lowpass: 1000, wet: 0.16 });
  }

  /** Airy glide-in whisper as the next card floats into place. */
  public playGlideIn(): void {
    this.noise(0.32, { peak: 0.014, filter: 'bandpass', freq: 700, endFreq: 2200, q: 0.8, attack: 0.12, wet: 0.35 });
    this.bell(1318.5, 0.45, 0.018, 0.16, XYLO_PARTIALS, 0.45);
  }

  public playFireworkPop(): void {
    this.noise(0.05, { peak: 0.05, filter: 'lowpass', freq: 1400, wet: 0.2 });
    this.tone(420, 0.09, { peak: 0.07, endFreq: 960, wet: 0.2 });
    this.bell(1318.5, 0.5, 0.035, 0.08);
  }

  /** Soft shimmering wind chime when Violet unfolds her Crystal Wings in mid-air. */
  public playCrystalGlideStart(): void {
    this.noise(0.45, { peak: 0.022, filter: 'bandpass', freq: 1100, endFreq: 2400, q: 1.1, attack: 0.06, wet: 0.45 });
    const chime = [1046.5, 1318.5, 1568.0, 2093.0];
    chime.forEach((n, i) => this.bell(n, 0.65, 0.032, i * 0.045, XYLO_PARTIALS, 0.48));
  }

  /** Gentle snow-puff + celesta touch when touching down from a Crystal-Wing glide. */
  public playSoftLanding(): void {
    this.noise(0.14, { peak: 0.035, filter: 'lowpass', freq: 950, endFreq: 340, attack: 0.008, wet: 0.16 });
    this.tone(240, 0.09, { type: 'triangle', peak: 0.05, endFreq: 165, attack: 0.005, lowpass: 800, wet: 0.12 });
    this.bell(880, 0.35, 0.02, 0.02, XYLO_PARTIALS, 0.3);
  }

  // =========================================================================
  // v5.0 Phase 1 — hex-star playground toys + Bridge Gates
  // =========================================================================

  /** Pegasus Sky-Ring: a harp pluck one step higher for every hoop threaded in a row. */
  public playSkyRingHarp(step = 0): void {
    const hz = playgroundPitch(step);
    this.bell(hz, 1.1, 0.055, 0, XYLO_PARTIALS, 0.5);
    this.bell(hz * 2, 0.7, 0.022, 0.05, XYLO_PARTIALS, 0.55);
    this.noise(0.22, { peak: 0.014, filter: 'bandpass', freq: 1800, endFreq: 3600, q: 1, attack: 0.04, wet: 0.45 });
  }

  /** Banana-Piano Speedway key: a warm, round piano-ish note that climbs along the eight keys. */
  public playBananaPiano(step = 0): void {
    const hz = playgroundPitch(step) / 2;
    this.tone(hz, 0.55, { type: 'triangle', peak: 0.075, attack: 0.004, lowpass: 2400, wet: 0.25 });
    this.bell(hz * 2, 0.6, 0.03, 0.004, XYLO_PARTIALS, 0.35);
  }

  /** Spark Geyser / Updraft Wind Geyser: a rising whoosh with a bright crackle on top. */
  public playGeyserWhoosh(spark = false): void {
    this.noise(0.55, { peak: 0.05, filter: 'bandpass', freq: 500, endFreq: 3200, q: 0.8, attack: 0.05, wet: 0.3 });
    this.tone(220, 0.4, { peak: 0.05, endFreq: 880, attack: 0.03, lowpass: 1800, wet: 0.2 });
    if (spark) [1568, 2093, 2637].forEach((f, i) => this.bell(f, 0.3, 0.03, 0.05 + i * 0.05));
  }

  /** Star-Bounce launch pad / Cupcake Trampoline: a springy boing that steps up along a chain. */
  public playBouncePad(step = 0): void {
    const hz = 262 * Math.pow(1.122, Math.max(0, Math.min(7, step)));
    this.tone(hz, 0.34, { peak: 0.065, endFreq: hz * 1.9, attack: 0.012, vibrato: { depth: 16, rate: 9 }, lowpass: 1600, wet: 0.18 });
    this.bell(hz * 4, 0.4, 0.022, 0.06, XYLO_PARTIALS, 0.4);
  }

  /** Gliding onto the Frozen Pond or an Ice-Slide: a glassy blade shimmer. */
  public playIceSkate(): void {
    this.noise(0.4, { peak: 0.03, filter: 'highpass', freq: 4200, attack: 0.03, wet: 0.4 });
    [1760, 2349.32].forEach((f, i) => this.bell(f, 0.5, 0.022, i * 0.07, BELL_PARTIALS, 0.5));
  }

  /** Pet Zoomie Parade Bell: a bright ding-dong and a tumbling parade flourish. */
  public playParadeBell(): void {
    this.bell(1046.5, 1.4, 0.08, 0, BELL_PARTIALS, 0.45);
    this.bell(783.99, 1.5, 0.07, 0.22, BELL_PARTIALS, 0.45);
    [1318.51, 1568, 1760, 2093].forEach((f, i) => this.bell(f, 0.5, 0.032, 0.5 + i * 0.07, XYLO_PARTIALS, 0.45));
  }

  /** A sealed Bridge Gate's wind barrier: a soft pillow of air, never a harsh buzzer. */
  public playWindBarrier(): void {
    this.noise(0.42, { peak: 0.04, filter: 'bandpass', freq: 900, endFreq: 380, q: 0.7, attack: 0.05, wet: 0.35 });
    this.tone(196, 0.3, { peak: 0.04, endFreq: 147, attack: 0.03, lowpass: 700, wet: 0.2 });
  }

  /**
   * v5.2 — Crystal Pickaxe on a decorative pine / boulder / snow-bush. Each swing steps the chop up
   * a pentatonic note (wood thunks, stone clinks, snow puffs); the felling swing adds a soft
   * splintering crunch and a short rising sparkle. Never harsh, never a buzzer.
   */
  public playChop(kind: 'tree' | 'rock' | 'bush', hit: number, broke: boolean): void {
    const hz = playgroundPitch(Math.max(0, hit - 1) * 2 + (kind === 'rock' ? 2 : 0));
    if (kind === 'tree') {
      this.thock(0, hz / 3.2);
      this.noise(0.09, { peak: 0.07, filter: 'bandpass', freq: 1500 + hit * 260, endFreq: 520, q: 1.4, wet: 0.1 });
      this.tone(hz / 2, 0.16, { type: 'triangle', peak: 0.06, endFreq: hz / 2.6, attack: 0.003, lowpass: 1400, wet: 0.12 });
    } else if (kind === 'rock') {
      this.thock(0, hz / 4);
      this.noise(0.08, { peak: 0.06, filter: 'bandpass', freq: 3200, endFreq: 900, q: 1.2, wet: 0.14 });
      this.bell(hz, 0.34, 0.05, 0.02);
    } else {
      this.noise(0.16, { peak: 0.06, filter: 'lowpass', freq: 1700, endFreq: 420, attack: 0.01, wet: 0.14 });
      this.tone(hz / 2, 0.12, { peak: 0.04, endFreq: hz / 3, lowpass: 900, wet: 0.1 });
    }
    if (!broke) return;
    for (let i = 0; i < 6; i++) {
      this.noise(0.02 + Math.random() * 0.03, {
        peak: 0.03 + Math.random() * 0.03,
        delay: 0.03 + i * 0.035 + Math.random() * 0.02,
        filter: 'highpass',
        freq: kind === 'bush' ? 2600 : 1500 + Math.random() * 1400,
        wet: 0.15,
      });
    }
    this.thock(0.09, kind === 'tree' ? 96 : 120);
    [hz, hz * 1.25, hz * 1.5, hz * 2].forEach((f, i) => this.bell(f, 0.6, 0.04, 0.12 + i * 0.06, XYLO_PARTIALS, 0.4));
  }

  /** Stepping through a walk-in interior's doorway: two soft, warm welcome notes. */
  public playDoorChime(): void {
    this.bell(783.99, 0.7, 0.035, 0, XYLO_PARTIALS, 0.4);
    this.bell(1046.5, 0.9, 0.032, 0.11, XYLO_PARTIALS, 0.45);
  }

  /** v5.2 — each walk-in interior's interactive prop has its own little voice. */
  public playInteriorProp(propId: string): void {
    switch (propId) {
      case 'healing-station':
        // Poké-Peak Center: the classic rising "all better" chime
        [659.25, 659.25, 783.99, 1046.5, 1318.51].forEach((f, i) => this.bell(f, 0.5, 0.045, i * 0.11, XYLO_PARTIALS, 0.4));
        this.tone(1318.51, 0.9, { peak: 0.025, delay: 0.5, vibrato: { rate: 6, depth: 7 }, wet: 0.5 });
        break;
      case 'prism-loom':
        // Sky Cottage: a pastel harp run up the rainbow
        [523.25, 587.33, 659.25, 783.99, 880, 1046.5, 1174.66].forEach((f, i) => this.bell(f, 0.8, 0.032, i * 0.06, BELL_PARTIALS, 0.55));
        this.noise(0.7, { peak: 0.012, filter: 'highpass', freq: 5200, attack: 0.2, wet: 0.5 });
        break;
      case 'silly-button':
        // Banana Lab: a boop, then the vat blurps
        this.tone(330, 0.12, { type: 'triangle', peak: 0.09, endFreq: 660, wet: 0.1 });
        this.tone(660, 0.1, { type: 'triangle', peak: 0.07, delay: 0.1, endFreq: 440, wet: 0.1 });
        for (let i = 0; i < 6; i++) {
          const f = 260 + Math.random() * 420;
          this.tone(f, 0.09, { peak: 0.05, delay: 0.24 + i * 0.085, endFreq: f * 1.9, attack: 0.004, lowpass: 1800, wet: 0.2 });
        }
        break;
      case 'lantern-bell':
        // Spirit Hollow: one deep, slow bell with a firefly shimmer on top
        this.bell(392, 2.2, 0.07, 0, BELL_PARTIALS, 0.6);
        this.bell(587.33, 1.8, 0.03, 0.18, BELL_PARTIALS, 0.6);
        [1568, 1975.53, 2349.32].forEach((f, i) => this.bell(f, 0.4, 0.018, 0.5 + i * 0.13, XYLO_PARTIALS, 0.55));
        break;
      case 'service-bell':
        // Candy-Cat Café: a bright counter ding-ding
        this.bell(1567.98, 0.9, 0.07, 0, BELL_PARTIALS, 0.35);
        this.bell(1567.98, 1.1, 0.06, 0.16, BELL_PARTIALS, 0.35);
        this.bell(2093, 0.6, 0.025, 0.34, XYLO_PARTIALS, 0.45);
        break;
      default:
        // Aurora Throne Hall: a regal crown shimmer
        [523.25, 783.99, 1046.5, 1568].forEach((f, i) => this.bell(f, 1.3, 0.04, i * 0.09, BELL_PARTIALS, 0.6));
        this.noise(1.1, { peak: 0.014, filter: 'highpass', freq: 6000, attack: 0.3, delay: 0.2, wet: 0.6 });
    }
  }

  /** A firefly / soot-sprite swarm caught in the Spirit Forest: a tiny twinkling scatter. */
  public playFireflyCatch(): void {
    [1568, 1975.53, 2349.32, 2793.83].forEach((f, i) => this.bell(f, 0.4, 0.026, i * 0.05, XYLO_PARTIALS, 0.5));
  }
}

/** Rising major-pentatonic steps shared by the Sky-Rings and the Banana-Piano (step 0 = C5). */
export const PLAYGROUND_SCALE: readonly number[] = [523.25, 587.33, 659.25, 783.99, 880, 1046.5, 1174.66, 1318.51];
export function playgroundPitch(step: number): number {
  const i = Math.max(0, Math.floor(step));
  return PLAYGROUND_SCALE[i % PLAYGROUND_SCALE.length] * Math.pow(2, Math.floor(i / PLAYGROUND_SCALE.length));
}

export const sfx = new SfxEngine();
