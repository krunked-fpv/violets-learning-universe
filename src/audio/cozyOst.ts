/**
 * Adaptive Procedural Cozy Winter OST — C418-style sparse music-box & felt-piano score
 * (pure Web Audio API, zero audio files).
 *
 *  - Daylight Snow-Sun:  warm felt-piano + mellow Rhodes voicings  Fmaj7 -> Cmaj9 -> Dm9 -> Bbmaj7,
 *                        sparse breathing celesta notes and a gentle high shimmer.
 *  - Starlight Aurora:   deeper velvet pad + music-box arpeggio in soft D Lydian.
 *  - Never repetitive:   every chord re-rolls its strum, velocities, restrikes and a random-walk melody;
 *                        rhythm motifs are remembered for one cycle and then mutate.
 *  - Ducking:            smoothly whispers down to ~22% inside Focus Arenas and while the voice engine
 *                        speaks a word / sentence, then swells gently back up on the Island Hub.
 *  - Lazy:               nothing is created before the first user gesture; scheduling pauses whenever the
 *                        music is inaudible (muted, Music toggle off, tab hidden) to save battery.
 */
import { audioCore, type AudioBuses } from './audioCore';

export type OstMode = 'day' | 'aurora';
export type OstDuckReason = 'focus' | 'voice';

/** Full Island-Hub OST level (into the duck stage, before compressor + ceiling). */
export const OST_BASE_LEVEL = 0.36;
/** Whisper ratio while ducked (Focus Arenas + spoken words). */
export const OST_DUCK_RATIO = 0.22;

export interface OstLevelInputs {
  masterMuted: boolean;
  musicEnabled: boolean;
  ducked: boolean;
  hidden?: boolean;
}

/** Pure mix rule (unit-tested): 0 when inaudible, 22% of base when ducked, else the full base level. */
export function computeOstLevel(i: OstLevelInputs): number {
  if (i.masterMuted || !i.musicEnabled || i.hidden) return 0;
  return i.ducked ? OST_BASE_LEVEL * OST_DUCK_RATIO : OST_BASE_LEVEL;
}

interface ChordSpec {
  readonly name: string;
  readonly bass: number;
  readonly voicing: readonly number[];
  /** Melody pool (celesta / music box), ascending MIDI */
  readonly melody: readonly number[];
}

/** Warm F major: Fmaj7 -> Cmaj9 -> Dm9 -> Bbmaj7 */
export const DAY_PROGRESSION: readonly ChordSpec[] = [
  { name: 'Fmaj7', bass: 41, voicing: [53, 57, 60, 64], melody: [72, 74, 76, 77, 79, 81, 84] },
  { name: 'Cmaj9', bass: 36, voicing: [48, 55, 59, 62, 64], melody: [71, 72, 74, 76, 79, 83, 84] },
  { name: 'Dm9', bass: 38, voicing: [50, 53, 57, 60, 64], melody: [69, 72, 74, 76, 77, 81, 84] },
  { name: 'Bbmaj7', bass: 34, voicing: [46, 53, 57, 62], melody: [70, 72, 74, 77, 79, 81, 82] },
];

/** Soft D Lydian: Dmaj9 -> E/D -> C#m7 -> Bm9 */
export const AURORA_PROGRESSION: readonly ChordSpec[] = [
  { name: 'Dmaj9', bass: 38, voicing: [50, 57, 61, 64, 66], melody: [74, 76, 78, 80, 81, 85, 86] },
  { name: 'E/D', bass: 38, voicing: [52, 56, 59, 64, 68], melody: [71, 76, 78, 80, 83, 85, 86] },
  { name: 'C#m7', bass: 37, voicing: [49, 56, 59, 64], melody: [73, 76, 78, 80, 81, 83, 85] },
  { name: 'Bm9', bass: 35, voicing: [47, 54, 57, 61, 62], melody: [71, 73, 74, 78, 81, 83, 85] },
];

const MODE_TEMPO: Readonly<Record<OstMode, { bpm: number; beats: number }>> = {
  day: { bpm: 66, beats: 8 },
  aurora: { bpm: 58, beats: 8 },
};

const LOOKAHEAD_S = 0.6;
const TICK_MS = 200;

const mtof = (m: number): number => 440 * Math.pow(2, (m - 69) / 12);

class CozyOst {
  private mode: OstMode = 'day';
  private pendingMode: OstMode | null = null;
  private ducks = new Set<OstDuckReason>();
  private hidden = false;
  private timer: ReturnType<typeof setInterval> | null = null;
  private nextChordTime = 0;
  private chordIndex = 0;
  private cycle = 0;
  private melodyIdx = 3;
  private rhythmMemory: number[][] = [];
  private everStarted = false;
  private rng: () => number = Math.random;

  constructor() {
    // First unlock swells in slowly (~5s to full); later mix changes glide in under half a second
    audioCore.subscribe(() => this.refresh(this.everStarted ? 0.4 : 1.8));
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', () => {
        this.hidden = document.visibilityState === 'hidden';
        this.refresh(this.hidden ? 0.25 : 1.2);
      });
    }
  }

  /** Swap the Daylight / Aurora score. Lands musically on the next chord boundary. */
  public setMode(mode: OstMode): void {
    if (mode === this.mode && this.pendingMode === null) return;
    if (!this.timer) {
      this.mode = mode;
      this.pendingMode = null;
      this.chordIndex = 0;
      return;
    }
    this.pendingMode = mode;
  }

  public getMode(): OstMode {
    return this.pendingMode ?? this.mode;
  }

  /** Duck (or release) the score for one reason; it stays ducked while ANY reason is active. */
  public setDuck(reason: OstDuckReason, active: boolean): void {
    const had = this.ducks.has(reason);
    if (active === had) return;
    if (active) this.ducks.add(reason);
    else this.ducks.delete(reason);
    // Duck down quickly (~0.25s) so words are clear; swell back up slowly and gently (~1s)
    this.refresh(active ? 0.12 : 0.55);
  }

  public isDucked(): boolean {
    return this.ducks.size > 0;
  }

  public getDuckReasons(): OstDuckReason[] {
    return [...this.ducks];
  }

  /** The level the OST is gliding toward right now. */
  public getTargetLevel(): number {
    return computeOstLevel({
      masterMuted: audioCore.isMasterMuted(),
      musicEnabled: audioCore.getPrefs().music,
      ducked: this.isDucked(),
      hidden: this.hidden,
    });
  }

  public isScheduling(): boolean {
    return this.timer !== null;
  }

  /** Call after the first user gesture (audioCore.unlock()). Safe to call repeatedly. */
  public start(): void {
    this.refresh(this.everStarted ? 0.5 : 1.8);
  }

  /** Test hook: deterministic randomness. */
  public setRandomSource(rng: () => number): void {
    this.rng = rng;
  }

  private refresh(timeConstant: number): void {
    const level = this.getTargetLevel();
    audioCore.setMusicLevel(level, timeConstant);
    if (level > 0 && audioCore.isUnlocked()) {
      this.ensureScheduler();
    } else if (level === 0) {
      this.stopScheduler();
    }
  }

  private ensureScheduler(): void {
    if (this.timer) return;
    const ctx = audioCore.getContext();
    if (!ctx) return;
    this.everStarted = true;
    this.nextChordTime = ctx.currentTime + 0.12;
    this.timer = setInterval(() => this.tick(), TICK_MS);
    this.tick();
  }

  private stopScheduler(): void {
    if (!this.timer) return;
    clearInterval(this.timer);
    this.timer = null;
    // Begin the next phrase fresh on resume (already-scheduled notes fade out under the gain glide)
    this.chordIndex = 0;
  }

  private tick(): void {
    const buses = audioCore.musicBuses();
    if (!buses) return;
    const now = buses.ctx.currentTime;
    // Recover gracefully from a throttled background tab instead of bursting a backlog of chords
    if (this.nextChordTime < now - 0.25) this.nextChordTime = now + 0.08;
    while (this.nextChordTime < now + LOOKAHEAD_S) {
      if (this.pendingMode && this.pendingMode !== this.mode) {
        this.mode = this.pendingMode;
        this.chordIndex = 0;
        this.rhythmMemory = [];
      }
      this.pendingMode = null;
      const prog = this.mode === 'day' ? DAY_PROGRESSION : AURORA_PROGRESSION;
      const chord = prog[this.chordIndex % prog.length];
      const { bpm, beats } = MODE_TEMPO[this.mode];
      const beat = 60 / bpm;
      const dur = beat * beats;
      if (this.mode === 'day') this.scheduleDayChord(buses, chord, this.nextChordTime, beat, beats);
      else this.scheduleAuroraChord(buses, chord, this.nextChordTime, beat, beats);
      this.nextChordTime += dur;
      this.chordIndex++;
      if (this.chordIndex % prog.length === 0) this.cycle++;
    }
  }

  // ---------------------------------------------------------------------------
  // Arrangement
  // ---------------------------------------------------------------------------

  /** One rhythm per chord slot, remembered for one cycle then mutated (familiar, never a loop). */
  private rhythmFor(slot: number, steps: number, density: number): number[] {
    const remembered = this.rhythmMemory[slot];
    if (remembered && this.cycle % 2 === 1) {
      return remembered.filter(() => this.rng() > 0.2);
    }
    const hits: number[] = [];
    for (let s = 1; s < steps; s++) {
      const onBeat = s % 2 === 0;
      if (this.rng() < (onBeat ? density : density * 0.35)) hits.push(s);
      if (hits.length >= 5) break;
    }
    this.rhythmMemory[slot] = hits;
    return hits;
  }

  /** Gentle random walk with a preference for small steps and an occasional breath. */
  private nextMelodyNote(pool: readonly number[]): number {
    const r = this.rng();
    const step = r < 0.34 ? -1 : r < 0.68 ? 1 : r < 0.8 ? -2 : r < 0.92 ? 2 : 0;
    this.melodyIdx = Math.max(0, Math.min(pool.length - 1, this.melodyIdx + step));
    return pool[this.melodyIdx];
  }

  private scheduleDayChord(b: AudioBuses, chord: ChordSpec, t: number, beat: number, beats: number): void {
    const dur = beat * beats;
    this.bass(b, t, chord.bass, 0.085, dur * 0.85);
    // Rolled felt-piano strum, re-voiced every time
    chord.voicing.forEach((m, i) => {
      const vel = 0.5 + this.rng() * 0.2 - i * 0.03;
      this.feltPiano(b, t + 0.03 + i * (0.028 + this.rng() * 0.02), m, vel, dur * 0.72);
    });
    // Mellow Rhodes warmth doubling the top two voices
    for (const m of chord.voicing.slice(-2)) this.rhodes(b, t + 0.05, m, 0.42, dur * 0.6);
    // Soft restrike on beat 5 (sometimes) so the harmony breathes
    if (this.rng() < 0.55) {
      const restrike = chord.voicing.slice(1);
      restrike.forEach((m, i) => this.feltPiano(b, t + beat * 4 + i * 0.035, m, 0.3 + this.rng() * 0.08, dur * 0.4));
    }
    // Sparse breathing celesta (half-beat grid)
    const slot = this.chordIndex % 4;
    for (const s of this.rhythmFor(slot, beats * 2, 0.26)) {
      this.celesta(b, t + s * (beat / 2), this.nextMelodyNote(chord.melody), 0.75 + this.rng() * 0.25);
    }
    // Gentle high shimmer, now and then
    if (this.rng() < 0.3) {
      const top = chord.melody[chord.melody.length - 1];
      this.shimmer(b, t + beat * 2, [top, top + 7], dur * 0.7);
    }
  }

  private scheduleAuroraChord(b: AudioBuses, chord: ChordSpec, t: number, beat: number, beats: number): void {
    const dur = beat * beats;
    this.bass(b, t, chord.bass, 0.075, dur * 0.95);
    // Velvet pad overlaps into the next chord for a seamless cross-fade
    for (const m of chord.voicing) this.pad(b, t, m, dur + 0.6);
    // Music-box arpeggio: up then down the pool, with breaths
    const steps = beats * 2;
    const up = this.rng() < 0.5;
    for (let s = 0; s < steps; s++) {
      if (this.rng() < 0.38) continue;
      const pos = s % (chord.melody.length * 2 - 2);
      const idx = pos < chord.melody.length ? pos : chord.melody.length * 2 - 2 - pos;
      const note = chord.melody[up ? idx : chord.melody.length - 1 - idx];
      this.musicBox(b, t + s * (beat / 2) + (this.rng() - 0.5) * 0.015, note, 0.65 + this.rng() * 0.3);
    }
    if (this.rng() < 0.4) this.lowBell(b, t + beat * 4, chord.bass + 36);
  }

  // ---------------------------------------------------------------------------
  // Voices (all soft-attack-safe, low-passed, routed dry + hall send)
  // ---------------------------------------------------------------------------

  private out(b: AudioBuses, node: AudioNode, wet: number): void {
    node.connect(b.dry);
    const send = b.ctx.createGain();
    send.gain.value = wet;
    node.connect(send);
    send.connect(b.wet);
  }

  private feltPiano(b: AudioBuses, t: number, midi: number, vel: number, dur: number): void {
    const { ctx } = b;
    const f = mtof(midi);
    const amp = ctx.createGain();
    amp.gain.setValueAtTime(0.0001, t);
    amp.gain.exponentialRampToValueAtTime(0.1 * vel, t + 0.008);
    amp.gain.setTargetAtTime(0.0001, t + 0.01, dur / 5.5);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.Q.value = 0.4;
    // Felt hammers: bright for a moment, then darkening into a warm hum
    lp.frequency.setValueAtTime(900 + vel * 1500 + f * 0.6, t);
    lp.frequency.setTargetAtTime(420 + f * 0.5, t + 0.02, 0.5);
    const partials: [OscillatorType, number, number][] = [
      ['triangle', 1, 1],
      ['sine', 2, 0.16],
      ['sine', 1.0025, 0.3],
    ];
    for (const [type, ratio, gain] of partials) {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = type;
      osc.frequency.value = f * ratio;
      g.gain.value = gain;
      osc.connect(g);
      g.connect(lp);
      osc.start(t);
      osc.stop(t + dur + 0.1);
    }
    lp.connect(amp);
    this.out(b, amp, 0.32);
  }

  private rhodes(b: AudioBuses, t: number, midi: number, vel: number, dur: number): void {
    const { ctx } = b;
    const f = mtof(midi);
    const carrier = ctx.createOscillator();
    const mod = ctx.createOscillator();
    const modGain = ctx.createGain();
    carrier.frequency.value = f;
    mod.frequency.value = f;
    // Tine bark at the attack that mellows into a pure bell-sine
    modGain.gain.setValueAtTime(f * 1.1, t);
    modGain.gain.setTargetAtTime(f * 0.08, t, 0.22);
    mod.connect(modGain);
    modGain.connect(carrier.frequency);
    const amp = ctx.createGain();
    amp.gain.setValueAtTime(0.0001, t);
    amp.gain.exponentialRampToValueAtTime(0.04 * vel, t + 0.012);
    amp.gain.setTargetAtTime(0.0001, t + 0.015, dur / 5);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 2200;
    carrier.connect(amp);
    amp.connect(lp);
    this.out(b, lp, 0.38);
    for (const o of [carrier, mod]) {
      o.start(t);
      o.stop(t + dur + 0.1);
    }
  }

  private celesta(b: AudioBuses, t: number, midi: number, vel: number): void {
    const { ctx } = b;
    const f = mtof(midi);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 3600;
    const parts: [number, number, number][] = [
      [1, 0.042, 0.42],
      [2, 0.008, 0.18],
      [4, 0.004, 0.06],
    ];
    for (const [ratio, peak, tc] of parts) {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.frequency.value = f * ratio;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(peak * vel, t + 0.004);
      g.gain.setTargetAtTime(0.0001, t + 0.006, tc);
      osc.connect(g);
      g.connect(lp);
      osc.start(t);
      osc.stop(t + tc * 6 + 0.1);
    }
    this.out(b, lp, 0.6);
  }

  private musicBox(b: AudioBuses, t: number, midi: number, vel: number): void {
    const { ctx } = b;
    const f = mtof(midi);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 3400;
    const parts: [number, number, number][] = [
      [1, 0.034, 0.5],
      [3, 0.004, 0.1],
    ];
    for (const [ratio, peak, tc] of parts) {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.frequency.value = f * ratio;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(peak * vel, t + 0.003);
      g.gain.setTargetAtTime(0.0001, t + 0.005, tc);
      osc.connect(g);
      g.connect(lp);
      osc.start(t);
      osc.stop(t + tc * 6 + 0.1);
    }
    this.out(b, lp, 0.65);
  }

  private pad(b: AudioBuses, t: number, midi: number, dur: number): void {
    const { ctx } = b;
    const f = mtof(midi);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 820;
    lp.Q.value = 0.3;
    const amp = ctx.createGain();
    const attack = 2.2;
    amp.gain.setValueAtTime(0.0001, t);
    amp.gain.linearRampToValueAtTime(0.026, t + attack);
    amp.gain.setValueAtTime(0.026, t + Math.max(attack, dur - 1.6));
    amp.gain.linearRampToValueAtTime(0.0001, t + dur + 1.4);
    for (const detune of [-7, 7]) {
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.value = f;
      osc.detune.value = detune;
      osc.connect(lp);
      osc.start(t);
      osc.stop(t + dur + 1.5);
    }
    lp.connect(amp);
    this.out(b, amp, 0.55);
  }

  private bass(b: AudioBuses, t: number, midi: number, peak: number, dur: number): void {
    const { ctx } = b;
    const f = mtof(midi);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 360;
    const amp = ctx.createGain();
    amp.gain.setValueAtTime(0.0001, t);
    amp.gain.exponentialRampToValueAtTime(peak, t + 0.03);
    amp.gain.setTargetAtTime(0.0001, t + 0.04, dur / 4.5);
    for (const [type, gain] of [['sine', 1], ['triangle', 0.22]] as [OscillatorType, number][]) {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = type;
      osc.frequency.value = f;
      g.gain.value = gain;
      osc.connect(g);
      g.connect(lp);
      osc.start(t);
      osc.stop(t + dur + 0.2);
    }
    lp.connect(amp);
    this.out(b, amp, 0.18);
  }

  private shimmer(b: AudioBuses, t: number, notes: readonly number[], dur: number): void {
    const { ctx } = b;
    for (const m of notes) {
      const osc = ctx.createOscillator();
      const amp = ctx.createGain();
      osc.frequency.value = mtof(Math.min(m, 91));
      amp.gain.setValueAtTime(0.0001, t);
      amp.gain.linearRampToValueAtTime(0.008, t + dur * 0.4);
      amp.gain.linearRampToValueAtTime(0.0001, t + dur);
      osc.connect(amp);
      // Shimmer lives almost entirely in the hall: a halo, never a whistle
      const send = ctx.createGain();
      send.gain.value = 1;
      amp.connect(send);
      send.connect(b.wet);
      osc.start(t);
      osc.stop(t + dur + 0.05);
    }
  }

  private lowBell(b: AudioBuses, t: number, midi: number): void {
    const { ctx } = b;
    const f = mtof(midi);
    for (const [ratio, peak, tc] of [[1, 0.03, 0.9], [2.76, 0.008, 0.4]] as [number, number, number][]) {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.frequency.value = f * ratio;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(peak, t + 0.005);
      g.gain.setTargetAtTime(0.0001, t + 0.01, tc);
      osc.connect(g);
      this.out(b, g, 0.7);
      osc.start(t);
      osc.stop(t + tc * 6 + 0.1);
    }
  }
}

export const cozyOst = new CozyOst();
