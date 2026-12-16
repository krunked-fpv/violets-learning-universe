// @ts-expect-error @types/node is not installed; Vitest executes tests under Node
import fs from 'node:fs';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { sfx } from '../src/audio/sfx';
import { createDefaultState } from '../src/state/storage';
import { TopHudController, type TopHudCallbacks } from '../src/ui/TopHud';
import {
  applyHubChromeState,
  captureFocusSelector,
  restoreFocusSelector,
} from '../src/ui/focusChrome';
import { CARTRIDGE_2026_12_14 } from '../src/weeks/2026-12-14';

// Read from disk (Vitest runs from the project root): stylesheet imports are stubbed under test,
// so `?raw` would not see the real file.
const CSS: string = fs.readFileSync('src/styles/main.css', 'utf8');

/** Raw source of every UI-chrome module (Hub shell, drawers, Focus Studios). */
const CHROME_SOURCES: Record<string, string> = {
  ...import.meta.glob<string>('../src/main.ts', { query: '?raw', import: 'default', eager: true }),
  ...import.meta.glob<string>('../src/ui/*.ts', { query: '?raw', import: 'default', eager: true }),
  ...import.meta.glob<string>('../src/arenas/*.ts', { query: '?raw', import: 'default', eager: true }),
};

/** Raw source of every weekly cartridge module (data + schema). */
const WEEK_SOURCES: Record<string, string> = import.meta.glob<string>('../src/weeks/*.ts', {
  query: '?raw',
  import: 'default',
  eager: true,
});

/** Bodies of every CSS rule whose selector list contains `selector` exactly (in source order). */
function ruleBodies(selector: string): string[] {
  const bodies: string[] = [];
  for (const match of CSS.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const selectors = match[1]
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .split(',')
      .map((s) => s.trim());
    if (selectors.includes(selector)) bodies.push(match[2]);
  }
  if (bodies.length === 0) throw new Error(`No CSS rule found for ${selector}`);
  return bodies;
}

/** Body of the first CSS rule whose selector list contains `selector` exactly. */
function ruleBody(selector: string): string {
  return ruleBodies(selector)[0];
}

function cssToken(name: string): string {
  const match = new RegExp(`${name}:\\s*([^;]+);`).exec(CSS);
  if (!match) throw new Error(`Missing design token ${name}`);
  return match[1].trim();
}

type Rgb = [number, number, number];

function hexToRgb(hex: string): Rgb {
  const h = hex.replace('#', '');
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)) as Rgb;
}

function parseRgba(value: string): { rgb: Rgb; alpha: number } {
  const parts = /rgba?\(([^)]+)\)/.exec(value)?.[1].split(',').map((p) => Number(p.trim()));
  if (!parts || parts.length < 3) throw new Error(`Not an rgb(a) colour: ${value}`);
  return { rgb: [parts[0], parts[1], parts[2]], alpha: parts[3] ?? 1 };
}

function composite(top: { rgb: Rgb; alpha: number }, under: Rgb): Rgb {
  return top.rgb.map((c, i) => c * top.alpha + under[i] * (1 - top.alpha)) as Rgb;
}

function luminance([r, g, b]: Rgb): number {
  const lin = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

function contrast(a: Rgb, b: Rgb): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** Colour stops of the first linear-gradient(...) in a declaration block or token value. */
function hexStops(value: string): Rgb[] {
  const gradient = /linear-gradient\(([^)]*)\)/.exec(value)?.[1] ?? '';
  return (gradient.match(/#[0-9a-fA-F]{6}/g) ?? []).map(hexToRgb);
}

const WHITE: Rgb = [255, 255, 255];

function makeHud(overrides: Partial<TopHudCallbacks> = {}, buildActive = false) {
  const topBarEl = document.createElement('header');
  const dockEl = document.createElement('nav');
  const bannerEl = document.createElement('div');
  document.body.append(topBarEl, dockEl, bannerEl);
  const state = createDefaultState();
  const hud = new TopHudController(
    { topBarEl, dockEl, bannerEl },
    {
      getCartridge: () => CARTRIDGE_2026_12_14,
      getState: () => state,
      getBuildState: () => ({
        active: buildActive,
        selectedSlot: 2,
        tool: 'place',
        canUndo: true,
        placedCount: 3,
      }),
      onToggleSky: () => {},
      onToggleSfx: () => {},
      onOpenQuests: () => {},
      onToggleBuild: () => {},
      onSelectBuildSlot: () => {},
      onSetBuildTool: () => {},
      onUndoBuild: () => {},
      onClearBuild: () => {},
      onOpenShop: () => {},
      onOpenChapters: () => {},
      onOpenSettings: () => {},
      ...overrides,
    },
  );
  return { hud, topBarEl, dockEl, bannerEl };
}

describe('Liquid Glass craft — Focus Mode collapse, ergonomics & contrast contract', () => {
  beforeEach(() => {
    localStorage.clear();
    sfx.setMuted(true);
  });

  afterEach(() => {
    sfx.setMuted(false);
    document.body.innerHTML = '';
  });

  it('Focus Mode collapses the whole Hub chrome and makes it unreachable by keyboard', () => {
    const appEl = document.createElement('div');
    const top = document.createElement('header');
    const dock = document.createElement('nav');
    const crown = document.createElement('div');
    appEl.append(top, dock, crown);
    document.body.append(appEl);
    const chrome = [top, dock, crown];

    // Opening an Arena: Hub chrome is hidden, inert, and removed from the accessibility tree
    applyHubChromeState(appEl, chrome, { focus: true, overlayOpen: true });
    expect(appEl.classList.contains('focus-mode')).toBe(true);
    for (const el of chrome) {
      expect(el.hasAttribute('inert')).toBe(true);
      expect(el.getAttribute('aria-hidden')).toBe('true');
    }

    // A calm drawer (Quests / Sanctuary / Chapters / Settings): chrome stays visible but inert
    applyHubChromeState(appEl, chrome, { focus: false, overlayOpen: true });
    expect(appEl.classList.contains('focus-mode')).toBe(false);
    for (const el of chrome) {
      expect(el.hasAttribute('inert')).toBe(true);
      expect(el.hasAttribute('aria-hidden')).toBe(false);
    }

    // Back on the island: everything is live again
    applyHubChromeState(appEl, chrome, { focus: false, overlayOpen: false });
    for (const el of chrome) {
      expect(el.hasAttribute('inert')).toBe(false);
      expect(el.hasAttribute('aria-hidden')).toBe(false);
    }
  });

  it('Focus Mode stylesheet hides top bar, dock and crown pill without knocking the dock off-centre', () => {
    const collapse = ruleBody('.focus-mode .top-hud');
    expect(ruleBody('.focus-mode .crown-banner-host')).toBe(collapse);
    expect(collapse).toMatch(/opacity:\s*0/);
    expect(collapse).toMatch(/visibility:\s*hidden/);
    expect(collapse).toMatch(/pointer-events:\s*none/);
    // The dock is centred with translateX(-50%); the collapse must keep that offset
    const dockRules = [...CSS.matchAll(/\.focus-mode \.floating-dock\s*\{([^{}]*)\}/g)].map((m) => m[1]);
    expect(dockRules.some((body) => /transform:\s*translateX\(-50%\)/.test(body))).toBe(true);
  });

  it('keeps keyboard focus on the same Hub control across HUD re-renders', () => {
    const { hud, topBarEl, dockEl } = makeHud();

    topBarEl.querySelector<HTMLButtonElement>('[data-action="toggle-sky"]')!.focus();
    expect(captureFocusSelector(topBarEl)).toBe('[data-action="toggle-sky"]');
    hud.render();
    expect((document.activeElement as HTMLElement | null)?.dataset.action).toBe('toggle-sky');

    dockEl.querySelector<HTMLButtonElement>('[data-action="open-shop"]')!.focus();
    hud.render();
    expect((document.activeElement as HTMLElement | null)?.dataset.action).toBe('open-shop');

    // Nothing focused inside the root -> nothing captured, nothing stolen
    (document.activeElement as HTMLElement | null)?.blur();
    expect(captureFocusSelector(dockEl)).toBeNull();
    expect(restoreFocusSelector(dockEl, null)).toBe(false);
    expect(restoreFocusSelector(dockEl, '[data-action="does-not-exist"]')).toBe(false);
    hud.destroy();
  });

  it('Build Hotbar exposes a real radio palette, pressed tool state and labelled icon buttons', () => {
    const { hud, dockEl } = makeHud({}, true);

    const slots = Array.from(dockEl.querySelectorAll<HTMLElement>('.hotbar-slot'));
    expect(slots).toHaveLength(7);
    expect(slots.every((s) => s.getAttribute('role') === 'radio')).toBe(true);
    expect(slots.filter((s) => s.getAttribute('aria-checked') === 'true')).toHaveLength(1);
    expect(slots[2].getAttribute('aria-checked')).toBe('true');
    expect(slots.every((s) => (s.getAttribute('aria-label') ?? '').length > 0)).toBe(true);

    expect(dockEl.querySelector('[data-build-tool="place"]')?.getAttribute('aria-pressed')).toBe('true');
    expect(dockEl.querySelector('[data-build-tool="mine"]')?.getAttribute('aria-pressed')).toBe('false');
    expect(dockEl.querySelector('[data-build-action="undo"]')?.getAttribute('aria-label')).toBeTruthy();
    expect(dockEl.querySelector('[data-build-action="clear"]')?.getAttribute('aria-label')).toBeTruthy();
    hud.destroy();
  });

  it('every tappable control is sized from the 48px --hit token', () => {
    expect(cssToken('--hit')).toBe('48px');

    const sized = [
      '.capsule-icon-btn',
      '.glass-icon-close',
      '.focus-step-dot',
      '.focus-icon-btn',
      '.focus-back-btn',
      '.seg-btn',
      '.seg-tab',
      '.pill-btn',
      '.hotbar-util-btn',
      '.hop-btn',
      '.comp-choice-btn',
      '.check-chip',
      '.swatch-btn',
      '.placed-coin',
      '.toggle-chip',
    ];
    // v5.2: the Peek Inside pill is gone; the 1st-person reticle and look hint are never tap targets
    expect(CSS).not.toMatch(/peek-cabin-pill/);
    for (const selector of ['.fpv-reticle', '.fpv-look-hint']) {
      expect(ruleBodies(selector).some((body) => /pointer-events:\s*none/.test(body)), selector).toBe(true);
    }
    for (const selector of sized) {
      const usesHit = ruleBodies(selector).some((body) => /(?:min-height|height):\s*var\(--hit\)/.test(body));
      expect(usesHit, selector).toBe(true);
    }

    // Controls with explicit pixel heights must still clear 48px everywhere (including media overrides)
    const explicit = ['.dock-action', '.kp-btn', '.kp-submit-btn', '.qwerty-key', '.hotbar-slot', '.big-btn'];
    for (const selector of explicit) {
      const escaped = selector.replace('.', '\\.');
      const bodies = [...CSS.matchAll(new RegExp(`(?:^|[},\\s])${escaped}\\s*\\{([^{}]*)\\}`, 'g'))].map((m) => m[1]);
      const heights = bodies.flatMap((body) =>
        [...body.matchAll(/min-height:\s*(\d+)px/g)].map((m) => Number(m[1])),
      );
      expect(heights.length, selector).toBeGreaterThan(0);
      expect(Math.min(...heights), selector).toBeGreaterThanOrEqual(48);
    }

    // The HUD capsules themselves never drop below the hit size on tablets
    const hudHeights = [...CSS.matchAll(/--hud-h:\s*(\d+)px/g)].map((m) => Number(m[1]));
    expect(hudHeights.length).toBeGreaterThan(0);
    expect(Math.min(...hudHeights)).toBeGreaterThanOrEqual(48);
  });

  it('labels hold WCAG AA (>= 4.5:1) on luminous buttons and frosted glass, even over a bright sky', () => {
    // White labels across every stop of the luminous gradients
    const gradients: Array<[string, string]> = [
      ['--primary-gradient', cssToken('--primary-gradient')],
      ['.pat-au', ruleBody('.pat-au')],
      ['.pat-aw', ruleBody('.pat-aw')],
      ['.pat-augh', ruleBody('.pat-augh')],
      ['.ten-pillar.col-amethyst', ruleBody('.ten-pillar.col-amethyst')],
      ['.ten-pillar.col-rose', ruleBody('.ten-pillar.col-rose')],
    ];
    for (const [name, value] of gradients) {
      const stops = hexStops(value);
      expect(stops.length, name).toBeGreaterThanOrEqual(2);
      for (const stop of stops) {
        expect(contrast(WHITE, stop), name).toBeGreaterThanOrEqual(4.5);
      }
    }
    for (const selector of ['.dock-action.dock-primary', '.hotbar-done-btn', '.arm-dot.active', '.crystal-pad.holding']) {
      const usesPrimary = ruleBodies(selector).some((body) => body.includes('var(--primary-gradient)'));
      expect(usesPrimary, selector).toBe(true);
    }

    // Floating capsules sit directly on the 3D sky: worst case is pure white snow behind the glass
    const capsule = composite(parseRgba(cssToken('--glass-capsule-bg')), WHITE);
    expect(contrast(hexToRgb(cssToken('--text-primary')), capsule)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(hexToRgb(cssToken('--text-secondary')), capsule)).toBeGreaterThanOrEqual(4.5);
    expect(ruleBody('.slot-key')).toContain('var(--text-secondary)');

    // Modals sit on the dimmed backdrop: worst case is white snow behind the backdrop tint
    const backdropTint = parseRgba(/background:\s*(rgba\([^)]+\))/.exec(ruleBody('.overlay-backdrop'))![1]);
    const modal = composite(parseRgba(cssToken('--glass-bg')), composite(backdropTint, WHITE));
    for (const token of ['--text-primary', '--text-secondary', '--text-muted', '--amethyst-bright', '--gold']) {
      expect(contrast(hexToRgb(cssToken(token)), modal), token).toBeGreaterThanOrEqual(4.5);
    }
    expect(ruleBody('.keypad-placeholder')).toContain('var(--text-muted)');
  });

  it('ships keyboard focus rings, reduced-motion calm and a no-blur fallback', () => {
    expect(ruleBody(':focus-visible')).toMatch(/outline:\s*2px solid var\(--focus-ring\)/);
    expect(CSS).toMatch(/@media \(prefers-reduced-motion: reduce\)/);
    expect(CSS).toMatch(/@supports not \(\(backdrop-filter: blur\(1px\)\)/);
    // Pass 3: self-hosted Plus Jakarta Sans leads the stack (no Segoe UI / Consolas fallback anywhere)
    expect(cssToken('--font-sans')).toMatch(/^"Plus Jakarta Sans Variable"/);
    expect(cssToken('--font-mono')).toMatch(/^"JetBrains Mono Variable"/);
    expect(CSS).not.toMatch(/Segoe UI|Consolas/);
  });

  it('UI chrome source contains zero raw OS emoji', () => {
    const files = Object.entries(CHROME_SOURCES);
    expect(files.length).toBeGreaterThan(10);
    for (const [file, source] of files) {
      expect(source.length, file).toBeGreaterThan(0);
      expect(/[\u{1F000}-\u{1FAFF}\u{FE0F}]/u.test(source), file).toBe(false);
    }
  });

  it('v2.5 Wave B: weekly cartridges (src/weeks/) carry zero raw OS emoji and no legacy emoji fields', () => {
    const files = Object.entries(WEEK_SOURCES);
    expect(files.length).toBeGreaterThanOrEqual(4);
    // Pictographs + Misc Symbols / Dingbats (☕ ⛲ ⛄ ⚽ ✨ …) + variation selector / ZWJ
    const EMOJI = /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{FE0F}\u{200D}]/u;
    for (const [file, source] of files) {
      expect(source.length, file).toBeGreaterThan(0);
      expect(EMOJI.test(source), file).toBe(false);
      // Unused legacy `emoji` / `itemEmoji` / `sportEmoji` properties are gone from types and data
      expect(/\b(emoji|itemEmoji|sportEmoji)\s*[?]?:/.test(source), file).toBe(false);
    }
  });
});
