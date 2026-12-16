/**
 * Warm Voice Manifest + Offline-Safe Amazon Fire Kids Spoken-Word Audio Engine
 *
 * 1) Checks cartridge.voiceManifest first to play local `<BASE_URL>audio/<weekId>/<slug>.mp3`
 *    via HTML5 <audio> ONLY when listed in the manifest (zero 404 console errors!).
 *    The slug is `opts.clipSlug` (affirmation / sentence clips) when it is in the manifest,
 *    otherwise the single spelling word. Pre-baked neural clips: `scripts/bake-voice.py`.
 *    Clips always play at natural speed (the TTS `rate` option never distorts them). If a clip
 *    cannot start (autoplay block, decode error, stall) it falls back to synthesis cleanly.
 * 2) Cleanly falls back to offline-safe Web Speech API (`window.speechSynthesis`):
 *    (a) 60ms debounce between speechSynthesis.cancel() and speechSynthesis.speak() on Android/Fire OS
 *    (b) Flexible en-US / en_US voice matching without forcing broken voices when getVoices() is empty
 *    (c) Generation-guarded utterance lifecycle + watchdog that always releases OST voice ducking
 *        without firing external network probes (zero ERR_NAME_NOT_RESOLVED / 404 console errors).
 * 3) Failures are never silent: missing synthesis, synthesis errors, start timeouts and thrown
 *    speak() calls are classified, counted in read-only diagnostics, and broadcast to
 *    `onVoiceFailure` subscribers so the UI can tell the child / grown-up the voice did not play.
 */

export interface SpeakOptions {
  /** Speech-synthesis rate (fallback TTS only; manifest clips always play at natural speed) */
  rate?: number;
  /** Speech-synthesis pitch (fallback TTS only) */
  pitch?: number;
  /** Single spelling word hint for manifest clip playback */
  wordHint?: string;
  /**
   * Explicit manifest clip slug (e.g. 'affirmation', 'pause-sentence'). When listed in the
   * cartridge voiceManifest that clip plays instead of TTS; otherwise `text` is spoken as usual.
   */
  clipSlug?: string;
}

export type VoiceSource = 'clip' | 'synthesis';

export type VoiceFailureReason = 'no-synthesis' | 'synthesis-error' | 'start-timeout' | 'speak-threw';

export interface VoiceFailure {
  readonly reason: VoiceFailureReason;
  /** SpeechSynthesisErrorEvent.error code (or a short engine code) */
  readonly errorCode: string;
  readonly text: string;
  readonly at: number;
}

export type VoiceOutcome = 'idle' | 'speaking' | 'spoken' | 'cancelled' | 'failed';

export interface VoiceDiagnostics {
  readonly lastOutcome: VoiceOutcome;
  readonly lastFailureReason: VoiceFailureReason | null;
  readonly lastErrorCode: string;
  readonly failureCount: number;
  readonly spokenCount: number;
  readonly synthesisAvailable: boolean;
  readonly manifestClipCount: number;
  /** Which path the most recent speak() used (null before the first speak) */
  readonly lastSource: VoiceSource | null;
  /** Resolved local clip URL of the most recent clip speak() (null when synthesis was used directly) */
  readonly lastClipUrl: string | null;
  /** Total speak() calls that resolved to a baked manifest clip */
  readonly clipSpeakCount: number;
  /** Total speak() calls routed to Web Speech synthesis (direct or after clip failure) */
  readonly synthesisSpeakCount: number;
  /** All speak() calls that fell back to synthesis (missing manifest clip, unavailable Audio, or failed clip playback) */
  readonly clipFallbackCount: number;
}

/** Error codes Chromium / WebKit raise when WE cancel or replace an utterance — not real failures. */
const BENIGN_SYNTH_ERROR_CODES = new Set(['canceled', 'interrupted']);

/** Calm, spoiler-free copy for a voice failure (never repeats the spelling word itself). */
export function describeVoiceFailure(reason: VoiceFailureReason): string {
  if (reason === 'no-synthesis') {
    return "Spoken words aren't available on this device. A grown-up can read the word aloud.";
  }
  return "The voice didn't play. Tap Hear Again, or a grown-up can read the word aloud.";
}

const SYNTH_START_WATCHDOG_MS = 450;
/** A local clip that has not started by now (stalled decode / blocked autoplay) falls back to TTS. */
const CLIP_START_WATCHDOG_MS = 2500;

/**
 * Base path for bundled clips. Vite's BASE_URL ('./' with this repo's config, or '/<repo>/' for a
 * GitHub Pages subpath build); a bare '/' or missing value stays page-relative ('./') so both root
 * ('/') and GitHub Pages subpaths ('/violets-learning-universe/') resolve clips with HTTP 200.
 */
export function resolveClipBaseUrl(envBase?: unknown): string {
  let base = './';
  if (typeof envBase === 'string') {
    const trimmed = envBase.trim();
    if (trimmed && trimmed !== '/') base = trimmed;
  }
  return base.endsWith('/') ? base : `${base}/`;
}

function clipBaseUrl(): string {
  try {
    return resolveClipBaseUrl(import.meta.env?.BASE_URL);
  } catch {
    return './';
  }
}

const ROBOTIC_VOICE_RE =
  /\b(microsoft\s+(david|zira|mark|hazel|george|susan)|espeak|festival)\b/i;
const NATURAL_NEURAL_RE = /\b(natural|neural)\b/i;
const PREFERRED_NEURAL_NAMES_RE = /\b(ava|aria|jenny|emma|ana|michelle)\b/i;
const GOOGLE_US_RE = /google\s+us\s+english/i;
const WARM_SYSTEM_RE = /\b(samantha|siri|zoe|nicky|karen|moira)\b/i;

/**
 * Ranks available Web Speech voices for fallback TTS so warm Neural/Natural and Google US English
 * voices always beat robotic Windows SAPI5 voices (Microsoft David / Zira) regardless of list order.
 * Returns -1 for non-English voices.
 */
export function scoreEnglishVoice(voice: Pick<SpeechSynthesisVoice, 'name' | 'lang'>): number {
  const lang = (voice.lang || '').replace('_', '-').toLowerCase();
  if (!lang.startsWith('en')) return -1;
  const name = voice.name || '';
  const isUs = lang === 'en-us';

  if (ROBOTIC_VOICE_RE.test(name)) {
    // Explicit last resort only when no natural/neural or modern system voice exists
    return isUs ? (/zira/i.test(name) ? 12 : 10) : 5;
  }

  let score = isUs ? 100 : 70;
  if (NATURAL_NEURAL_RE.test(name)) {
    score += 120;
    if (PREFERRED_NEURAL_NAMES_RE.test(name)) score += 30;
  } else if (GOOGLE_US_RE.test(name)) {
    score += 110;
  } else if (/google/i.test(name)) {
    score += 85;
  } else if (PREFERRED_NEURAL_NAMES_RE.test(name)) {
    score += 75;
  } else if (WARM_SYSTEM_RE.test(name)) {
    score += 65;
  }
  return score;
}

/** Selects the highest-ranked English voice from a speechSynthesis voice list. */
export function selectBestEnglishVoice(
  voices: readonly SpeechSynthesisVoice[],
): SpeechSynthesisVoice | null {
  let best: SpeechSynthesisVoice | null = null;
  let bestScore = -1;
  for (const voice of voices) {
    const score = scoreEnglishVoice(voice);
    if (score > bestScore) {
      bestScore = score;
      best = voice;
    }
  }
  return best;
}

class VoiceEngine {
  private sharedAudio: HTMLAudioElement | null = null;
  private debounceTimer: number | null = null;
  private watchdogTimer: number | null = null;
  private cachedVoices: SpeechSynthesisVoice[] = [];
  private audioFallbackReady = false;
  private activeWeekId = '';
  private voiceManifest = new Set<string>();
  private speakGen = 0;
  private activeAudioGen = 0;
  private activeUtterance: SpeechSynthesisUtterance | null = null;
  // Speaking-state broadcast (drives the cozy OST voice-ducking)
  private speakingListeners = new Set<(speaking: boolean) => void>();
  private speaking = false;
  private speakingSafetyTimer: number | null = null;
  private speakingSince = 0;
  // Observable failure handling (never silently swallow a voice that did not play)
  private failureListeners = new Set<(failure: VoiceFailure) => void>();
  private lastOutcome: VoiceOutcome = 'idle';
  private lastFailureReason: VoiceFailureReason | null = null;
  private lastErrorCode = '';
  private failureCount = 0;
  private spokenCount = 0;
  private lastSource: VoiceSource | null = null;
  private lastClipUrl: string | null = null;
  private clipSpeakCount = 0;
  private synthesisSpeakCount = 0;
  private clipFallbackCount = 0;

  constructor() {
    if (typeof window !== 'undefined' && typeof Audio !== 'undefined') {
      try {
        this.sharedAudio = new Audio();
        this.sharedAudio.preload = 'auto';
        this.sharedAudio.addEventListener?.('ended', () => {
          if (this.activeAudioGen === this.speakGen) {
            this.markSpoken();
            this.setSpeaking(false);
          }
        });
        this.audioFallbackReady = true;
      } catch {
        this.sharedAudio = null;
        this.audioFallbackReady = false;
      }
    }
    this.refreshVoices();
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.addEventListener?.('voiceschanged', () => {
          this.refreshVoices();
        });
      } catch {
        // Ignore older Silk / WebView implementations
      }
    }
  }

  public setCartridgeManifest(weekId: string, manifest: readonly string[]): void {
    this.activeWeekId = weekId;
    this.voiceManifest = new Set(
      manifest.map((slug) => slug.trim().toLowerCase()).filter((s) => /^[a-z0-9_-]+$/.test(s)),
    );
  }

  public hasManifestClip(slug: string): boolean {
    return this.voiceManifest.has(slug.trim().toLowerCase());
  }

  public getLocalClipUrl(slug: string): string | null {
    const clean = slug.trim().toLowerCase();
    if (!this.activeWeekId || !this.voiceManifest.has(clean)) return null;
    return `${clipBaseUrl()}audio/${encodeURIComponent(this.activeWeekId)}/${encodeURIComponent(clean)}.mp3`;
  }

  /** Local clip URL speak() would play for this text + options, or null when it would use TTS. */
  public resolveClipUrl(text: string, opts: SpeakOptions = {}): string | null {
    if (opts.clipSlug) {
      const explicit = this.getLocalClipUrl(opts.clipSlug);
      if (explicit) return explicit;
    }
    const singleWord = this.extractSingleWord(text, opts.wordHint);
    return singleWord ? this.getLocalClipUrl(singleWord) : null;
  }

  public isAudioFallbackReady(): boolean {
    return this.audioFallbackReady;
  }

  /** Subscribe to speaking start/stop (used to duck the OST under every spoken word). */
  public onSpeakingChange(fn: (speaking: boolean) => void): () => void {
    this.speakingListeners.add(fn);
    return () => {
      this.speakingListeners.delete(fn);
    };
  }

  public isSpeaking(): boolean {
    return this.speaking;
  }

  /** Subscribe to voice failures (missing synthesis, synthesis errors, start timeouts). */
  public onVoiceFailure(fn: (failure: VoiceFailure) => void): () => void {
    this.failureListeners.add(fn);
    return () => {
      this.failureListeners.delete(fn);
    };
  }

  /** Read-only snapshot for QA telemetry and the Settings drawer. */
  public getDiagnostics(): VoiceDiagnostics {
    return Object.freeze({
      lastOutcome: this.lastOutcome,
      lastFailureReason: this.lastFailureReason,
      lastErrorCode: this.lastErrorCode,
      failureCount: this.failureCount,
      spokenCount: this.spokenCount,
      synthesisAvailable: this.hasSynthesis(),
      manifestClipCount: this.voiceManifest.size,
      lastSource: this.lastSource,
      lastClipUrl: this.lastClipUrl,
      clipSpeakCount: this.clipSpeakCount,
      synthesisSpeakCount: this.synthesisSpeakCount,
      clipFallbackCount: this.clipFallbackCount,
    });
  }

  private markSpoken(): void {
    this.spokenCount++;
    this.lastOutcome = 'spoken';
  }

  /**
   * Records + broadcasts a failure. Callers release speaking state BEFORE calling this so a
   * throwing listener surfaces as a real (observable) error without leaving the OST ducked.
   */
  private reportFailure(reason: VoiceFailureReason, errorCode: string, text: string): void {
    this.failureCount++;
    this.lastOutcome = 'failed';
    this.lastFailureReason = reason;
    this.lastErrorCode = errorCode;
    const failure: VoiceFailure = Object.freeze({ reason, errorCode, text, at: Date.now() });
    for (const fn of [...this.failureListeners]) {
      fn(failure);
    }
  }

  private setSpeaking(on: boolean, text = ''): void {
    if (this.speakingSafetyTimer !== null && typeof window !== 'undefined') {
      window.clearTimeout(this.speakingSafetyTimer);
      this.speakingSafetyTimer = null;
    }
    if (on) {
      this.speakingSince = Date.now();
      // Generous estimate of the utterance length; the safety net re-arms while audio is still playing
      this.armSpeakingSafety(Math.min(12000, 1600 + text.length * 90));
    }
    if (this.speaking === on) return;
    this.speaking = on;
    for (const fn of this.speakingListeners) {
      try {
        fn(on);
      } catch {
        // Never let a listener break speech
      }
    }
  }

  /** Safety release so the OST can never stay stuck at a whisper if a browser drops onend. */
  private armSpeakingSafety(ms: number): void {
    if (typeof window === 'undefined') return;
    this.speakingSafetyTimer = window.setTimeout(() => {
      this.speakingSafetyTimer = null;
      let stillTalking = false;
      try {
        stillTalking =
          ('speechSynthesis' in window && window.speechSynthesis.speaking) ||
          Boolean(this.sharedAudio && !this.sharedAudio.paused && !this.sharedAudio.ended);
      } catch {
        stillTalking = false;
      }
      if (stillTalking && Date.now() - this.speakingSince < 20000) {
        this.armSpeakingSafety(1000);
        return;
      }
      this.setSpeaking(false);
    }, ms);
  }

  public isAndroidOrFire(): boolean {
    if (typeof navigator === 'undefined') return false;
    const ua = navigator.userAgent || '';
    return /Silk|KF[A-Z0-9]+|Fire OS|Android/i.test(ua);
  }

  public isFireOrSilk(): boolean {
    if (typeof navigator === 'undefined') return false;
    const ua = navigator.userAgent || '';
    return /Silk|KF[A-Z0-9]+|Fire OS/i.test(ua);
  }

  private hasSynthesis(): boolean {
    return (
      typeof window !== 'undefined' &&
      'speechSynthesis' in window &&
      typeof SpeechSynthesisUtterance !== 'undefined'
    );
  }

  private refreshVoices(): void {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    try {
      const voices = window.speechSynthesis.getVoices?.() ?? [];
      if (voices.length > 0) {
        this.cachedVoices = voices;
      }
    } catch {
      // Ignore
    }
  }

  private pickEnglishVoice(): SpeechSynthesisVoice | null {
    this.refreshVoices();
    if (this.cachedVoices.length === 0) return null;
    return selectBestEnglishVoice(this.cachedVoices);
  }

  public stop(): void {
    this.haltPlayback();
    if (this.lastOutcome === 'speaking') this.lastOutcome = 'cancelled';
    this.setSpeaking(false);
  }

  private clearActiveUtterance(): void {
    if (this.activeUtterance) {
      this.activeUtterance.onstart = null;
      this.activeUtterance.onend = null;
      this.activeUtterance.onerror = null;
      this.activeUtterance = null;
    }
  }

  private haltPlayback(): void {
    // Advance generation before cancelling so stale async callbacks / events become no-ops
    this.speakGen++;
    this.activeAudioGen = 0;
    if (this.debounceTimer !== null) {
      window.clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
    if (this.watchdogTimer !== null) {
      window.clearTimeout(this.watchdogTimer);
      this.watchdogTimer = null;
    }
    this.clearActiveUtterance();
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Ignore
      }
    }
    if (this.sharedAudio) {
      this.sharedAudio.onended = null;
      this.sharedAudio.onerror = null;
      this.sharedAudio.onplaying = null;
      if (!this.sharedAudio.paused) {
        try {
          this.sharedAudio.pause();
          this.sharedAudio.currentTime = 0;
        } catch {
          // Ignore
        }
      }
    }
  }

  private extractSingleWord(text: string, wordHint?: string): string | null {
    if (wordHint && /^[a-z]+$/i.test(wordHint.trim())) {
      return wordHint.trim().toLowerCase();
    }
    const clean = text.trim().replace(/[^a-zA-Z\s]/g, '');
    if (/^[a-zA-Z]+$/.test(clean)) {
      return clean.toLowerCase();
    }
    return null;
  }

  private playUrl(url: string, gen: number): Promise<boolean> {
    return new Promise((resolve) => {
      if (!this.sharedAudio || gen !== this.speakGen) {
        resolve(false);
        return;
      }
      const audio = this.sharedAudio;
      this.activeAudioGen = gen;
      let settled = false;
      let startTimer: number | null = null;
      // Only the CURRENT clip may touch the shared element: a stale play() rejection (AbortError
      // after we replaced the src) must never clear handlers or pause the newer clip.
      const owns = () => gen === this.speakGen && this.activeAudioGen === gen;
      const finish = (ok: boolean) => {
        if (settled) return;
        settled = true;
        if (startTimer !== null) {
          window.clearTimeout(startTimer);
          startTimer = null;
        }
        if (owns()) {
          audio.onplaying = null;
          if (ok) {
            // A decode / network error AFTER the clip started: release the duck, never re-speak
            audio.onerror = () => {
              audio.onerror = null;
              if (!owns()) return;
              this.activeAudioGen = 0;
              this.lastOutcome = 'cancelled';
              this.setSpeaking(false);
            };
          } else {
            audio.onerror = null;
            this.activeAudioGen = 0;
            try {
              // Make sure a late-starting clip can't talk over the TTS fallback
              audio.pause();
            } catch {
              // Ignore
            }
          }
        }
        resolve(ok && gen === this.speakGen);
      };
      audio.onerror = () => finish(false);
      audio.onplaying = () => finish(true);
      startTimer = window.setTimeout(() => {
        startTimer = null;
        let playing = false;
        try {
          playing = !audio.paused && audio.currentTime > 0;
        } catch {
          playing = false;
        }
        finish(playing);
      }, CLIP_START_WATCHDOG_MS);
      try {
        // Clips are pre-baked at a warm, slightly slowed pace: never time-stretch them
        audio.playbackRate = 1;
        audio.src = url;
        const p = audio.play();
        if (p && typeof p.then === 'function') {
          p.then(
            () => finish(true),
            () => finish(false),
          );
        }
      } catch {
        finish(false);
      }
    });
  }

  public speak(text: string, opts: SpeakOptions = {}): void {
    if (typeof window === 'undefined' || !text.trim()) return;
    // Halt any previous clip without releasing the duck (no swell-then-duck flicker between words)
    this.haltPlayback();
    const gen = this.speakGen;
    this.lastOutcome = 'speaking';
    this.setSpeaking(true, text);

    // 1) Local cartridge voiceManifest check (plays ONLY when listed — zero 404 console errors).
    //    Explicit clipSlug (affirmation / sentence clips) wins, then the single spelling word.
    const localUrl = this.sharedAudio ? this.resolveClipUrl(text, opts) : null;
    if (localUrl) {
      this.clipSpeakCount++;
      this.lastClipUrl = localUrl;
      this.lastSource = 'clip';
      void this.playUrl(localUrl, gen).then((played) => {
        if (gen !== this.speakGen) return;
        if (!played) {
          this.clipFallbackCount++;
          this.synthesisSpeakCount++;
          this.lastSource = 'synthesis';
          this.speakViaSynthesis(text, opts, gen);
        }
      });
      return;
    }

    // 2) Offline-safe Web Speech synthesis (never fires external network fetches).
    //    Count direct synthesis in both clipFallbackCount and synthesisSpeakCount so missing-clip
    //    or unavailable-Audio paths can never silently masquerade as zero fallbacks.
    this.clipFallbackCount++;
    this.synthesisSpeakCount++;
    this.lastClipUrl = null;
    this.lastSource = 'synthesis';
    this.speakViaSynthesis(text, opts, gen);
  }

  private speakViaSynthesis(text: string, opts: SpeakOptions, gen: number): void {
    if (gen !== this.speakGen) return;
    if (!this.hasSynthesis()) {
      this.setSpeaking(false);
      this.reportFailure('no-synthesis', 'speech-synthesis-unsupported', text);
      return;
    }

    const doSpeak = () => {
      if (gen !== this.speakGen) return;
      try {
        const utter = new SpeechSynthesisUtterance(text);
        utter.lang = 'en-US';
        utter.rate = opts.rate ?? 0.92;
        utter.pitch = opts.pitch ?? 1.05;
        const voice = this.pickEnglishVoice();
        if (voice) {
          utter.voice = voice;
        }
        this.activeUtterance = utter;

        let started = false;
        const clearWatchdog = () => {
          if (this.watchdogTimer !== null) {
            window.clearTimeout(this.watchdogTimer);
            this.watchdogTimer = null;
          }
        };

        utter.onstart = () => {
          if (gen !== this.speakGen) return;
          started = true;
          clearWatchdog();
        };
        utter.onend = () => {
          if (gen !== this.speakGen) return;
          clearWatchdog();
          this.clearActiveUtterance();
          this.markSpoken();
          this.setSpeaking(false);
        };
        utter.onerror = (event?: { error?: string }) => {
          if (gen !== this.speakGen) return;
          clearWatchdog();
          this.clearActiveUtterance();
          this.setSpeaking(false);
          const code = typeof event?.error === 'string' && event.error ? event.error : 'unknown';
          if (BENIGN_SYNTH_ERROR_CODES.has(code)) {
            this.lastOutcome = 'cancelled';
            return;
          }
          this.reportFailure('synthesis-error', code, text);
        };

        // Headless / voiceless browsers may never fire onstart: release OST ducking AND report it
        this.watchdogTimer = window.setTimeout(() => {
          this.watchdogTimer = null;
          if (gen !== this.speakGen || started) return;
          let audiblyPending = false;
          try {
            audiblyPending = window.speechSynthesis.speaking;
          } catch {
            audiblyPending = false;
          }
          if (audiblyPending) {
            // Engine is talking but dropped onstart: keep the duck; onend / the speaking safety
            // net (re-arms while speechSynthesis.speaking) releases it when speech finishes.
            started = true;
            return;
          }
          this.clearActiveUtterance();
          try {
            window.speechSynthesis.cancel();
          } catch {
            // cancel() on a dead engine has nothing left to stop
          }
          this.setSpeaking(false);
          this.reportFailure('start-timeout', 'onstart-timeout', text);
        }, SYNTH_START_WATCHDOG_MS);

        window.speechSynthesis.speak(utter);
      } catch (err) {
        if (gen !== this.speakGen) return;
        // Disarm the start watchdog so a thrown speak() is reported exactly once
        if (this.watchdogTimer !== null) {
          window.clearTimeout(this.watchdogTimer);
          this.watchdogTimer = null;
        }
        this.clearActiveUtterance();
        this.setSpeaking(false);
        const code = err instanceof Error && err.name ? err.name : 'speak-threw';
        this.reportFailure('speak-threw', code, text);
      }
    };

    if (this.isAndroidOrFire()) {
      this.debounceTimer = window.setTimeout(() => {
        this.debounceTimer = null;
        doSpeak();
      }, 60);
    } else {
      doSpeak();
    }
  }
}

export const voiceEngine = new VoiceEngine();
