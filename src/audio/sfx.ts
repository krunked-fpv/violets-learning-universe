/**
 * Starter Web Audio Synthesizer SFX Engine
 * (Structured cleanly for Wave 3 sound-design elevation)
 */
class SfxEngine {
  private ctx: AudioContext | null = null;
  private muted = false;

  public setMuted(muted: boolean): void {
    this.muted = muted;
  }

  public isMuted(): boolean {
    return this.muted;
  }

  private getContext(): AudioContext | null {
    if (this.muted || typeof window === 'undefined') return null;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    if (!this.ctx) {
      try {
        this.ctx = new AudioCtx();
      } catch {
        return null;
      }
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private tone(
    freq: number,
    duration: number,
    type: OscillatorType = 'triangle',
    gainPeak = 0.14,
    delay = 0,
    endFreq?: number,
  ): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (endFreq !== undefined) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), now + duration);
    }
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(gainPeak, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  public playTap(): void {
    this.tone(587.33, 0.08, 'sine', 0.09, 0, 740);
  }

  public playSparkle(): void {
    this.tone(783.99, 0.12, 'triangle', 0.11, 0);
    this.tone(1046.5, 0.15, 'triangle', 0.11, 0.06);
    this.tone(1318.5, 0.22, 'sine', 0.1, 0.12);
  }

  public playGoldenCrit(): void {
    this.tone(880, 0.11, 'triangle', 0.13, 0);
    this.tone(1108.7, 0.13, 'triangle', 0.13, 0.06);
    this.tone(1318.5, 0.16, 'triangle', 0.13, 0.12);
    this.tone(1760, 0.28, 'sine', 0.12, 0.18);
  }

  public playRewindWobble(): void {
    this.tone(330, 0.16, 'sine', 0.1, 0, 240);
    this.tone(250, 0.18, 'triangle', 0.08, 0.12, 290);
  }

  public playAnvilForge(): void {
    this.tone(440, 0.18, 'triangle', 0.15, 0, 220);
    this.tone(1174.6, 0.24, 'sine', 0.11, 0.02, 880);
  }

  public playCoinClink(): void {
    this.tone(1567.98, 0.09, 'sine', 0.1, 0);
    this.tone(2093.0, 0.16, 'sine', 0.09, 0.055);
  }

  public playBlockShatter(): void {
    this.tone(340, 0.07, 'square', 0.07, 0, 180);
    this.tone(520, 0.08, 'triangle', 0.09, 0.04, 680);
    this.tone(780, 0.1, 'sine', 0.08, 0.08, 980);
  }

  public playPetChirp(): void {
    this.tone(720, 0.08, 'sine', 0.1, 0, 1080);
    this.tone(960, 0.1, 'sine', 0.1, 0.085, 1340);
  }

  public playBeaconIgnite(): void {
    const notes = [523.25, 659.25, 783.99, 1046.5, 1318.5];
    notes.forEach((n, i) => this.tone(n, 0.28, 'triangle', 0.12, i * 0.075));
  }

  public playStarFanfare(): void {
    const melody = [
      { f: 523.25, d: 0.14, t: 0 },
      { f: 659.25, d: 0.14, t: 0.11 },
      { f: 783.99, d: 0.14, t: 0.22 },
      { f: 1046.5, d: 0.38, t: 0.34 },
      { f: 783.99, d: 0.12, t: 0.56 },
      { f: 1046.5, d: 0.45, t: 0.68 },
    ];
    for (const m of melody) {
      this.tone(m.f, m.d, 'triangle', 0.13, m.t);
    }
  }

  public playFireworkPop(): void {
    this.tone(420, 0.09, 'sine', 0.09, 0, 960);
    this.tone(1240, 0.16, 'triangle', 0.08, 0.08, 620);
  }
}

export const sfx = new SfxEngine();
