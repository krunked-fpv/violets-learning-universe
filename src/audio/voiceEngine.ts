/**
 * Warm Voice Manifest + Offline-Safe Amazon Fire Kids Spoken-Word Audio Engine
 *
 * 1) Checks cartridge.voiceManifest first to play local `./audio/<weekId>/<slug>.mp3`
 *    via HTML5 <audio> ONLY when listed in the manifest (zero 404 console errors!).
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
  rate?: number;
  pitch?: number;
  /** Single spelling word hint for manifest clip playback */
  wordHint?: string;
}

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
    return `./audio/${encodeURIComponent(this.activeWeekId)}/${encodeURIComponent(clean)}.mp3`;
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
    const norm = (lang: string) => lang.replace('_', '-').toLowerCase();
    const exactUs = this.cachedVoices.find(
      (v) => norm(v.lang) === 'en-us' && /google|samantha|aria|jenny|natural|zira/i.test(v.name),
    );
    if (exactUs) return exactUs;
    const anyUs = this.cachedVoices.find((v) => norm(v.lang) === 'en-us');
    if (anyUs) return anyUs;
    const anyEn = this.cachedVoices.find((v) => norm(v.lang).startsWith('en'));
    return anyEn ?? null;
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
      const finish = (ok: boolean) => {
        if (settled) return;
        settled = true;
        audio.onended = null;
        audio.onerror = null;
        audio.onplaying = null;
        if (!ok && this.activeAudioGen === gen) {
          this.activeAudioGen = 0;
        }
        resolve(ok && gen === this.speakGen);
      };
      audio.onerror = () => finish(false);
      audio.onplaying = () => finish(true);
      try {
        audio.src = url;
        const p = audio.play();
        if (p && typeof p.then === 'function') {
          p.then(() => finish(true)).catch(() => finish(false));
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

    const singleWord = this.extractSingleWord(text, opts.wordHint);

    // 1) Local cartridge voiceManifest check (plays ONLY when listed — zero 404 console errors)
    if (singleWord && this.sharedAudio) {
      const localUrl = this.getLocalClipUrl(singleWord);
      if (localUrl) {
        void this.playUrl(localUrl, gen).then((played) => {
          if (gen !== this.speakGen) return;
          if (!played) {
            this.speakViaSynthesis(text, opts, gen);
          }
        });
        return;
      }
    }

    // 2) Offline-safe Web Speech synthesis (never fires external network fetches)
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
