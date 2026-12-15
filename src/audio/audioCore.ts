/**
 * Shared Web Audio core for the cozy OST + tactile SFX.
 *
 *   OST voices ─► musicDry ─► musicDuckDry ──────────────┐
 *   OST voices ─► musicWet ─► musicDuckWet ─► hall ──────┤
 *   SFX voices ─► sfxBus ────────────────────────────────┤
 *   SFX voices ─► sfxWet ─────────────────────► hall ────┤
 *                                                        ▼
 *                         masterIn ─► DynamicsCompressor ─► ceiling (soft gain cap) ─► speakers
 *
 * - ONE AudioContext, created lazily and only after a real user gesture (zero autoplay warnings).
 * - The top-right Speaker icon is the MASTER mute (persisted in UniverseState.sfxMuted, as before).
 * - Independent Music + SFX channel toggles are a per-device mix preference in localStorage.
 */

export interface AudioMixPrefs {
  music: boolean;
  sfx: boolean;
}

export const AUDIO_PREFS_KEY = 'violets_learning_universe_audio_mix_v1';
export const DEFAULT_AUDIO_PREFS: Readonly<AudioMixPrefs> = Object.freeze({ music: true, sfx: true });

/** Final soft ceiling after the compressor: the mix can never reach full scale, so it never clips. */
export const MASTER_CEILING = 0.78;

export function loadAudioPrefs(): AudioMixPrefs {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(AUDIO_PREFS_KEY) : null;
    if (!raw) return { ...DEFAULT_AUDIO_PREFS };
    const parsed = JSON.parse(raw) as Partial<AudioMixPrefs> | null;
    return {
      music: typeof parsed?.music === 'boolean' ? parsed.music : DEFAULT_AUDIO_PREFS.music,
      sfx: typeof parsed?.sfx === 'boolean' ? parsed.sfx : DEFAULT_AUDIO_PREFS.sfx,
    };
  } catch {
    return { ...DEFAULT_AUDIO_PREFS };
  }
}

export function saveAudioPrefs(prefs: AudioMixPrefs): void {
  try {
    localStorage.setItem(AUDIO_PREFS_KEY, JSON.stringify({ music: prefs.music, sfx: prefs.sfx }));
  } catch {
    // Private mode / quota: the in-memory mix still applies for this session
  }
}

/** Soft, dark stereo hall impulse (decorrelated L/R noise with a smooth exponential tail). */
function buildHallImpulse(ctx: BaseAudioContext, seconds: number): AudioBuffer {
  const rate = ctx.sampleRate;
  const len = Math.max(1, Math.floor(rate * seconds));
  const buf = ctx.createBuffer(2, len, rate);
  for (let ch = 0; ch < 2; ch++) {
    const data = buf.getChannelData(ch);
    let lp = 0;
    for (let i = 0; i < len; i++) {
      const t = i / len;
      // One-pole low-pass on the noise keeps the tail velvet-soft, never hissy
      lp += 0.42 * ((Math.random() * 2 - 1) - lp);
      const preDelay = i < rate * 0.012 ? 0 : 1;
      data[i] = lp * Math.pow(1 - t, 3.2) * preDelay;
    }
  }
  return buf;
}

type Listener = () => void;

export interface AudioBuses {
  readonly ctx: AudioContext;
  readonly dry: GainNode;
  readonly wet: GainNode;
}

class AudioCore {
  private ctx: AudioContext | null = null;
  private masterIn: GainNode | null = null;
  private musicDry: GainNode | null = null;
  private musicWet: GainNode | null = null;
  private musicDuckDry: GainNode | null = null;
  private musicDuckWet: GainNode | null = null;
  private sfxDry: GainNode | null = null;
  private sfxWet: GainNode | null = null;
  private unlocked = false;
  private masterMuted = false;
  private prefs: AudioMixPrefs = loadAudioPrefs();
  private listeners = new Set<Listener>();
  private musicLevel = 0;

  // ---------- mix state ----------

  public setMasterMuted(muted: boolean): void {
    if (this.masterMuted === muted) return;
    this.masterMuted = muted;
    this.applyMasterGain();
    this.emit();
  }

  public isMasterMuted(): boolean {
    return this.masterMuted;
  }

  public getPrefs(): AudioMixPrefs {
    return { ...this.prefs };
  }

  public setPrefs(next: Partial<AudioMixPrefs>): AudioMixPrefs {
    this.prefs = { ...this.prefs, ...next };
    saveAudioPrefs(this.prefs);
    this.emit();
    return this.getPrefs();
  }

  /** Re-read the persisted mix from localStorage. */
  public reloadPrefs(): void {
    this.prefs = loadAudioPrefs();
    this.emit();
  }

  public isSfxAudible(): boolean {
    return !this.masterMuted && this.prefs.sfx;
  }

  public isMusicAudible(): boolean {
    return !this.masterMuted && this.prefs.music;
  }

  public subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  }

  private emit(): void {
    for (const fn of this.listeners) {
      try {
        fn();
      } catch {
        // A faulty listener must never break audio state
      }
    }
  }

  // ---------- context lifecycle ----------

  /** Called from the first pointerdown / keydown: the only moment we are allowed to start audio. */
  public unlock(): void {
    this.unlocked = true;
    const ctx = this.getContext();
    if (ctx && ctx.state === 'suspended') ctx.resume().catch(() => {});
    this.emit();
  }

  public isUnlocked(): boolean {
    return this.unlocked;
  }

  public hasContext(): boolean {
    return this.ctx !== null;
  }

  private hasUserActivation(): boolean {
    if (this.unlocked) return true;
    if (typeof navigator === 'undefined') return false;
    const ua = (navigator as Navigator & { userActivation?: { hasBeenActive?: boolean } }).userActivation;
    return Boolean(ua?.hasBeenActive);
  }

  /** The shared context, or null before a user gesture / where Web Audio is unavailable (jsdom). */
  public getContext(): AudioContext | null {
    if (this.ctx) {
      if (this.ctx.state === 'suspended' && this.hasUserActivation()) {
        this.ctx.resume().catch(() => {});
      }
      return this.ctx;
    }
    if (typeof window === 'undefined' || !this.hasUserActivation()) return null;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    try {
      this.ctx = new AudioCtx({ latencyHint: 'interactive' });
      this.buildGraph(this.ctx);
    } catch {
      this.ctx = null;
      return null;
    }
    return this.ctx;
  }

  private buildGraph(ctx: AudioContext): void {
    const masterIn = ctx.createGain();
    masterIn.gain.value = this.masterMuted ? 0 : 1;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16;
    comp.knee.value = 14;
    comp.ratio.value = 4;
    comp.attack.value = 0.004;
    comp.release.value = 0.22;
    const ceiling = ctx.createGain();
    ceiling.gain.value = MASTER_CEILING;
    masterIn.connect(comp);
    comp.connect(ceiling);
    ceiling.connect(ctx.destination);

    const hall = ctx.createConvolver();
    hall.buffer = buildHallImpulse(ctx, 2.8);
    const hallTone = ctx.createBiquadFilter();
    hallTone.type = 'lowpass';
    hallTone.frequency.value = 4200;
    hall.connect(hallTone);
    hallTone.connect(masterIn);

    const musicDry = ctx.createGain();
    const musicWet = ctx.createGain();
    const musicDuckDry = ctx.createGain();
    const musicDuckWet = ctx.createGain();
    // Always start silent and swell in: the very first note can never pop
    musicDuckDry.gain.value = 0;
    musicDuckWet.gain.value = 0;
    if (this.musicLevel > 0) {
      musicDuckDry.gain.setTargetAtTime(this.musicLevel, ctx.currentTime, 1.8);
      musicDuckWet.gain.setTargetAtTime(this.musicLevel, ctx.currentTime, 1.8);
    }
    musicDry.connect(musicDuckDry);
    musicDuckDry.connect(masterIn);
    musicWet.connect(musicDuckWet);
    musicDuckWet.connect(hall);

    const sfxDry = ctx.createGain();
    const sfxWet = ctx.createGain();
    sfxWet.gain.value = 0.55;
    sfxDry.connect(masterIn);
    sfxWet.connect(hall);

    this.masterIn = masterIn;
    this.musicDry = musicDry;
    this.musicWet = musicWet;
    this.musicDuckDry = musicDuckDry;
    this.musicDuckWet = musicDuckWet;
    this.sfxDry = sfxDry;
    this.sfxWet = sfxWet;
  }

  private applyMasterGain(): void {
    if (!this.ctx || !this.masterIn) return;
    const now = this.ctx.currentTime;
    this.masterIn.gain.cancelScheduledValues(now);
    this.masterIn.gain.setTargetAtTime(this.masterMuted ? 0 : 1, now, 0.05);
  }

  /**
   * Smoothly glides the whole OST (dry + its reverb tail) to `level`.
   * `timeConstant` ~0.35s gives a gentle cross-fade; it never jumps or clicks.
   */
  public setMusicLevel(level: number, timeConstant = 0.35): void {
    this.musicLevel = Math.max(0, Math.min(1, level));
    if (!this.ctx || !this.musicDuckDry || !this.musicDuckWet) return;
    const now = this.ctx.currentTime;
    for (const node of [this.musicDuckDry, this.musicDuckWet]) {
      node.gain.cancelScheduledValues(now);
      node.gain.setValueAtTime(node.gain.value, now);
      node.gain.setTargetAtTime(this.musicLevel, now, timeConstant);
    }
  }

  public getMusicLevel(): number {
    return this.musicLevel;
  }

  public musicBuses(): AudioBuses | null {
    const ctx = this.getContext();
    if (!ctx || !this.musicDry || !this.musicWet) return null;
    return { ctx, dry: this.musicDry, wet: this.musicWet };
  }

  public sfxBuses(): AudioBuses | null {
    const ctx = this.getContext();
    if (!ctx || !this.sfxDry || !this.sfxWet) return null;
    return { ctx, dry: this.sfxDry, wet: this.sfxWet };
  }
}

export const audioCore = new AudioCore();
