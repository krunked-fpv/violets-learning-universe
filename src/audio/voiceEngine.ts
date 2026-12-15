/**
 * Warm Voice Manifest + 3-Part Amazon Fire Kids Spoken-Word Audio Engine
 *
 * 1) Checks cartridge.voiceManifest first to play local `./audio/<weekId>/<slug>.mp3`
 *    via HTML5 <audio> ONLY when listed in the manifest (zero 404 console errors!).
 * 2) Cleanly falls back to the 3-part Fire-safe chain:
 *    (a) 60ms debounce between speechSynthesis.cancel() and speechSynthesis.speak() on Android/Fire OS
 *    (b) Flexible en-US / en_US voice matching without forcing broken voices when getVoices() is empty
 *    (c) 300ms onstart watchdog + immediate Fire/Silk fallback streaming dictionary pronunciation MP3s
 */

export interface SpeakOptions {
  rate?: number;
  pitch?: number;
  /** Single spelling word hint for manifest clip / dictionary MP3 playback */
  wordHint?: string;
}

class VoiceEngine {
  private sharedAudio: HTMLAudioElement | null = null;
  private dictionaryCache = new Map<string, string>();
  private debounceTimer: number | null = null;
  private watchdogTimer: number | null = null;
  private cachedVoices: SpeechSynthesisVoice[] = [];
  private audioFallbackReady = false;
  private activeWeekId = '';
  private voiceManifest = new Set<string>();

  constructor() {
    if (typeof window !== 'undefined' && typeof Audio !== 'undefined') {
      try {
        this.sharedAudio = new Audio();
        this.sharedAudio.preload = 'auto';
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
    if (this.debounceTimer !== null) {
      window.clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
    if (this.watchdogTimer !== null) {
      window.clearTimeout(this.watchdogTimer);
      this.watchdogTimer = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Ignore
      }
    }
    if (this.sharedAudio && !this.sharedAudio.paused) {
      try {
        this.sharedAudio.pause();
        this.sharedAudio.currentTime = 0;
      } catch {
        // Ignore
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

  private playUrl(url: string): Promise<boolean> {
    return new Promise((resolve) => {
      if (!this.sharedAudio) {
        resolve(false);
        return;
      }
      const audio = this.sharedAudio;
      let settled = false;
      const finish = (ok: boolean) => {
        if (settled) return;
        settled = true;
        audio.onended = null;
        audio.onerror = null;
        audio.onplaying = null;
        resolve(ok);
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

  private async playDictionaryWord(word: string): Promise<boolean> {
    if (!this.sharedAudio) return false;
    const lower = word.toLowerCase();
    const gstaticUrl = `https://ssl.gstatic.com/dictionary/static/sounds/20200429/${encodeURIComponent(lower)}--_us_1.mp3`;

    const cached = this.dictionaryCache.get(lower);
    if (cached) {
      const ok = await this.playUrl(cached);
      if (ok) return true;
    }

    if (await this.playUrl(gstaticUrl)) {
      this.dictionaryCache.set(lower, gstaticUrl);
      return true;
    }

    try {
      const res = await fetch(
        `https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(lower)}`,
      );
      if (res.ok) {
        const data = (await res.json()) as Array<{
          phonetics?: Array<{ audio?: string }>;
        }>;
        const audioUrl = data?.[0]?.phonetics?.find((p) => p.audio && p.audio.length > 0)?.audio;
        if (audioUrl) {
          const normalized = audioUrl.startsWith('//') ? `https:${audioUrl}` : audioUrl;
          if (await this.playUrl(normalized)) {
            this.dictionaryCache.set(lower, normalized);
            return true;
          }
        }
      }
    } catch {
      // Network unavailable or offline mode
    }

    return false;
  }

  public speak(text: string, opts: SpeakOptions = {}): void {
    if (typeof window === 'undefined' || !text.trim()) return;
    this.stop();

    const singleWord = this.extractSingleWord(text, opts.wordHint);

    // 1) Local cartridge voiceManifest check (plays ONLY when listed — zero 404 console errors)
    if (singleWord && this.sharedAudio) {
      const localUrl = this.getLocalClipUrl(singleWord);
      if (localUrl) {
        void this.playUrl(localUrl).then((played) => {
          if (!played) {
            this.speakFallbackChain(text, opts, singleWord);
          }
        });
        return;
      }
    }

    this.speakFallbackChain(text, opts, singleWord);
  }

  private speakFallbackChain(text: string, opts: SpeakOptions, singleWord: string | null): void {
    // Immediate Fire/Silk dictionary MP3 channel for single spelling words
    if (singleWord && this.isFireOrSilk() && this.sharedAudio) {
      void this.playDictionaryWord(singleWord).then((played) => {
        if (!played) {
          this.speakViaSynthesis(text, opts, null);
        }
      });
      return;
    }

    this.speakViaSynthesis(text, opts, singleWord);
  }

  private speakViaSynthesis(
    text: string,
    opts: SpeakOptions,
    fallbackWord: string | null,
  ): void {
    const hasSynth =
      typeof window !== 'undefined' &&
      'speechSynthesis' in window &&
      typeof SpeechSynthesisUtterance !== 'undefined';

    if (!hasSynth) {
      if (fallbackWord) {
        void this.playDictionaryWord(fallbackWord);
      }
      return;
    }

    const doSpeak = () => {
      try {
        const utter = new SpeechSynthesisUtterance(text);
        utter.lang = 'en-US';
        utter.rate = opts.rate ?? 0.92;
        utter.pitch = opts.pitch ?? 1.05;
        const voice = this.pickEnglishVoice();
        if (voice) {
          utter.voice = voice;
        }

        let started = false;
        utter.onstart = () => {
          started = true;
          if (this.watchdogTimer !== null) {
            window.clearTimeout(this.watchdogTimer);
            this.watchdogTimer = null;
          }
        };
        utter.onerror = () => {
          if (!started && fallbackWord) {
            void this.playDictionaryWord(fallbackWord);
          }
        };

        if (fallbackWord) {
          this.watchdogTimer = window.setTimeout(() => {
            this.watchdogTimer = null;
            if (!started) {
              try {
                window.speechSynthesis.cancel();
              } catch {
                // Ignore
              }
              void this.playDictionaryWord(fallbackWord);
            }
          }, 300);
        }

        window.speechSynthesis.speak(utter);
      } catch {
        if (fallbackWord) {
          void this.playDictionaryWord(fallbackWord);
        }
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
