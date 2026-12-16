// @ts-expect-error @types/node is not installed; Vitest executes tests under Node
import fs from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  resolveClipBaseUrl,
  scoreEnglishVoice,
  selectBestEnglishVoice,
  voiceEngine,
} from '../src/audio/voiceEngine';
import { CARTRIDGE_2026_12_14 } from '../src/weeks/2026-12-14';

const WEEK_ID = '2026-12-14';
const CLIP_DIR = `public/audio/${WEEK_ID}`;
const MAX_TOTAL_BYTES = 2.5 * 1024 * 1024;
const WORDS = ['pause', 'cause', 'sauce', 'haunt', 'straw', 'crawl', 'awful', 'hawk', 'taught', 'caught'];
const ARENA4_WORDS = [
  ...new Set([
    ...CARTRIDGE_2026_12_14.arena4.grammarWords.map((w) => w.word.toLowerCase()),
    ...CARTRIDGE_2026_12_14.arena4.wordPairs.flatMap((p) => [p.left.toLowerCase(), p.right.toLowerCase()]),
  ]),
];
const EXPECTED_SLUGS = ['affirmation', ...WORDS, ...WORDS.map((w) => `${w}-sentence`), ...ARENA4_WORDS];

class FakeUtterance {
  lang = '';
  rate = 1;
  pitch = 1;
  voice: SpeechSynthesisVoice | null = null;
  onstart: (() => void) | null = null;
  onend: (() => void) | null = null;
  onerror: ((ev?: { error?: string }) => void) | null = null;
  constructor(public text: string) {}
}

describe('Pre-baked neural voice clips (2026-12-14)', () => {
  const win = window as unknown as Record<string, unknown>;
  let hadSynth = false;
  let prevSynth: unknown;
  let prevUtter: unknown;
  let fakeSynth: { speaking: boolean; getVoices: () => never[]; cancel: ReturnType<typeof vi.fn>; speak: ReturnType<typeof vi.fn> };
  let fetchSpy: ReturnType<typeof vi.fn>;
  let playedSrcs: string[];
  let lastEl: HTMLMediaElement | null;
  let playImpl: (el: HTMLMediaElement) => Promise<void>;

  beforeEach(() => {
    vi.useFakeTimers();
    hadSynth = 'speechSynthesis' in win;
    prevSynth = win.speechSynthesis;
    prevUtter = win.SpeechSynthesisUtterance;
    fakeSynth = { speaking: false, getVoices: () => [], cancel: vi.fn(), speak: vi.fn() };
    win.speechSynthesis = fakeSynth;
    win.SpeechSynthesisUtterance = FakeUtterance;

    fetchSpy = vi.fn(() => {
      throw new Error('Unexpected network fetch in voiceEngine');
    });
    vi.stubGlobal('fetch', fetchSpy);

    playedSrcs = [];
    lastEl = null;
    playImpl = () => Promise.resolve();
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(function (this: HTMLMediaElement) {
      playedSrcs.push(this.src);
      lastEl = this;
      return playImpl(this);
    });
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => undefined);

    voiceEngine.setCartridgeManifest(WEEK_ID, CARTRIDGE_2026_12_14.voiceManifest);
  });

  afterEach(() => {
    voiceEngine.stop();
    voiceEngine.setCartridgeManifest(WEEK_ID, []);
    if (hadSynth) win.speechSynthesis = prevSynth;
    else delete win.speechSynthesis;
    win.SpeechSynthesisUtterance = prevUtter;
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('registers all 44 slugs (affirmation + 10 words + 10 sentences + 23 Arena 4 words) in the cartridge voiceManifest', () => {
    expect(ARENA4_WORDS).toHaveLength(23);
    expect(CARTRIDGE_2026_12_14.voiceManifest).toHaveLength(44);
    expect([...CARTRIDGE_2026_12_14.voiceManifest].sort()).toEqual([...EXPECTED_SLUGS].sort());
    expect(CARTRIDGE_2026_12_14.spellingWords.map((w) => w.word)).toEqual(WORDS);
  });

  it('resolves base URLs cleanly for root (/) and GitHub Pages subpath (/violets-learning-universe/)', () => {
    expect(resolveClipBaseUrl(undefined)).toBe('./');
    expect(resolveClipBaseUrl('/')).toBe('./');
    expect(resolveClipBaseUrl('./')).toBe('./');
    expect(resolveClipBaseUrl('/violets-learning-universe/')).toBe('/violets-learning-universe/');
    expect(resolveClipBaseUrl('/violets-learning-universe')).toBe('/violets-learning-universe/');

    const clipPath = voiceEngine.getLocalClipUrl('snowflake')!;
    expect(clipPath).toBe(`./audio/${WEEK_ID}/snowflake.mp3`);
    expect(new URL(clipPath, 'https://example.github.io/').pathname).toBe(`/audio/${WEEK_ID}/snowflake.mp3`);
    expect(new URL(clipPath, 'https://example.github.io/violets-learning-universe/').pathname).toBe(
      `/violets-learning-universe/audio/${WEEK_ID}/snowflake.mp3`,
    );
  });

  it('ranks Neural/Natural and Google US voices above robotic Windows SAPI David/Zira regardless of order', () => {
    const mk = (name: string, lang = 'en-US') => ({ name, lang }) as SpeechSynthesisVoice;
    const david = mk('Microsoft David - English (United States)');
    const zira = mk('Microsoft Zira - English (United States)');
    const googleUs = mk('Google US English');
    const ariaNatural = mk('Microsoft Aria Online (Natural) - English (United States)');
    const avaNatural = mk('Microsoft Ava Online (Natural) - English (United States)');
    const jennyNatural = mk('Microsoft Jenny Online (Natural) - English (United States)');
    const samantha = mk('Samantha');
    const french = mk('Microsoft Denise Online (Natural) - French (France)', 'fr-FR');

    // Non-English excluded
    expect(scoreEnglishVoice(french)).toBe(-1);

    // When David & Zira appear FIRST (typical Windows Chrome/Edge order), Neural / Google US always wins
    expect(selectBestEnglishVoice([david, zira, googleUs])?.name).toBe('Google US English');
    expect(selectBestEnglishVoice([david, zira, googleUs, ariaNatural])?.name).toBe(ariaNatural.name);
    expect(selectBestEnglishVoice([david, zira, samantha, avaNatural])?.name).toBe(avaNatural.name);
    expect(selectBestEnglishVoice([david, zira, jennyNatural])?.name).toBe(jennyNatural.name);
    expect(selectBestEnglishVoice([david, zira, samantha])?.name).toBe('Samantha');

    // Verified end-to-end through voiceEngine.speak() fallback path
    fakeSynth.getVoices = () => [david, zira, googleUs, ariaNatural] as unknown as never[];
    voiceEngine.speak('Pip gives a tiny hint!');
    expect(fakeSynth.speak).toHaveBeenCalledTimes(1);
    const utter = fakeSynth.speak.mock.calls[0][0] as FakeUtterance;
    expect(utter.voice?.name).toBe(ariaNatural.name);

    // If ONLY David/Zira exist on a stripped-down PC, gracefully falls back rather than failing
    expect(selectBestEnglishVoice([david, zira])?.name).toBe(zira.name);
    expect(selectBestEnglishVoice([david])?.name).toBe(david.name);
  });

  it('ships every manifest clip on disk as an MP3 under budget, with no stray files', () => {
    let total = 0;
    for (const slug of CARTRIDGE_2026_12_14.voiceManifest) {
      const path = `${CLIP_DIR}/${slug}.mp3`;
      expect(fs.existsSync(path), `missing clip ${path}`).toBe(true);
      const bytes: Uint8Array = fs.readFileSync(path);
      expect(bytes.length).toBeGreaterThan(2000);
      // MPEG audio frame sync (0xFFE) or an ID3 tag header
      const isMp3 = (bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0) || String.fromCharCode(bytes[0], bytes[1], bytes[2]) === 'ID3';
      expect(isMp3, `${slug}.mp3 is not an MP3`).toBe(true);
      total += bytes.length;
    }
    expect(total).toBeLessThan(MAX_TOTAL_BYTES);
    const onDisk: string[] = fs.readdirSync(CLIP_DIR);
    expect(onDisk.sort()).toEqual(CARTRIDGE_2026_12_14.voiceManifest.map((s) => `${s}.mp3`).sort());
  });

  it('plays the local word clip for speak(word, {wordHint}) with zero fetch and zero TTS', async () => {
    expect(voiceEngine.getLocalClipUrl('pause')).toBe(`./audio/${WEEK_ID}/pause.mp3`);
    const transitions: boolean[] = [];
    const off = voiceEngine.onSpeakingChange((on) => transitions.push(on));

    voiceEngine.speak('pause', { wordHint: 'pause', rate: 0.85 });
    await vi.advanceTimersByTimeAsync(0);

    expect(playedSrcs).toHaveLength(1);
    expect(new URL(playedSrcs[0]).pathname).toBe(`/audio/${WEEK_ID}/pause.mp3`);
    expect(new URL(playedSrcs[0]).origin).toBe(window.location.origin);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(fakeSynth.speak).not.toHaveBeenCalled();
    expect(voiceEngine.isSpeaking()).toBe(true);
    expect(voiceEngine.getDiagnostics().lastSource).toBe('clip');

    // Ending the clip releases the OST duck and counts as spoken
    const spokenBefore = voiceEngine.getDiagnostics().spokenCount;
    expect(lastEl).not.toBeNull();
    expect(lastEl!.playbackRate).toBe(1); // TTS rate never time-stretches a clip
    lastEl!.dispatchEvent(new Event('ended'));
    expect(voiceEngine.isSpeaking()).toBe(false);
    expect(transitions).toEqual([true, false]);
    expect(voiceEngine.getDiagnostics()).toMatchObject({ lastOutcome: 'spoken', spokenCount: spokenBefore + 1 });
    off();
  });

  it('stop() during a clip releases the duck and marks it cancelled', async () => {
    voiceEngine.speak('straw', { wordHint: 'straw' });
    await vi.advanceTimersByTimeAsync(0);
    expect(voiceEngine.isSpeaking()).toBe(true);
    voiceEngine.stop();
    expect(voiceEngine.isSpeaking()).toBe(false);
    expect(voiceEngine.getDiagnostics().lastOutcome).toBe('cancelled');
    expect(fakeSynth.speak).not.toHaveBeenCalled();
  });

  it('plays the sentence clip for speak(text, {clipSlug}) with zero fetch and zero TTS', async () => {
    const pause = CARTRIDGE_2026_12_14.spellingWords.find((w) => w.word === 'pause')!;
    const text = pause.sentenceClue.replace('_____', pause.word);

    voiceEngine.speak(text, { clipSlug: 'pause-sentence', rate: 0.9 });
    await vi.advanceTimersByTimeAsync(0);

    expect(playedSrcs).toHaveLength(1);
    expect(new URL(playedSrcs[0]).pathname).toBe(`/audio/${WEEK_ID}/pause-sentence.mp3`);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(fakeSynth.speak).not.toHaveBeenCalled();

    // Affirmation clip too
    voiceEngine.speak(CARTRIDGE_2026_12_14.affirmation, { clipSlug: 'affirmation', rate: 0.9 });
    await vi.advanceTimersByTimeAsync(0);
    expect(new URL(playedSrcs[1]).pathname).toBe(`/audio/${WEEK_ID}/affirmation.mp3`);
    expect(fakeSynth.speak).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('falls back to TTS for unknown clip slugs and when play() rejects, with no uncaught errors', async () => {
    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown) => unhandled.push(reason);
    const proc = (globalThis as unknown as { process: { on: (e: string, f: (r: unknown) => void) => void; off: (e: string, f: (r: unknown) => void) => void } }).process;
    proc.on('unhandledRejection', onUnhandled);
    try {
      // Unknown slug -> plain TTS of the text, no audio element play
      voiceEngine.speak('A brand new sentence.', { clipSlug: 'not-a-clip' });
      expect(playedSrcs).toHaveLength(0);
      expect(fakeSynth.speak).toHaveBeenCalledTimes(1);
      expect((fakeSynth.speak.mock.calls[0][0] as FakeUtterance).text).toBe('A brand new sentence.');

      // Autoplay / decode rejection -> clean TTS fallback for the same text
      playImpl = () => Promise.reject(new DOMException('blocked', 'NotAllowedError'));
      const before = voiceEngine.getDiagnostics().clipFallbackCount;
      voiceEngine.speak('Press pause on the music.', { clipSlug: 'pause-sentence' });
      await vi.advanceTimersByTimeAsync(0);
      expect(playedSrcs).toHaveLength(1);
      expect(fakeSynth.speak).toHaveBeenCalledTimes(2);
      expect((fakeSynth.speak.mock.calls[1][0] as FakeUtterance).text).toBe('Press pause on the music.');
      expect(voiceEngine.getDiagnostics()).toMatchObject({ lastSource: 'synthesis', clipFallbackCount: before + 1 });

      // A clip that never starts (stalled) also falls back after the watchdog
      playImpl = () => new Promise<void>(() => undefined);
      voiceEngine.speak('hawk', { wordHint: 'hawk' });
      await vi.advanceTimersByTimeAsync(3000);
      expect(fakeSynth.speak).toHaveBeenCalledTimes(3);
      expect(fetchSpy).not.toHaveBeenCalled();
      await Promise.resolve();
      expect(unhandled).toEqual([]);
    } finally {
      proc.off('unhandledRejection', onUnhandled);
    }
  });
});
