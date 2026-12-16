// @ts-expect-error @types/node is not installed; Vitest executes tests under Node
import fs from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sfx } from '../src/audio/sfx';
import { createTouchKeypad } from '../src/ui/TouchKeypad';

const CSS: string = fs
  .readFileSync('src/styles/main.css', 'utf8')
  .replace(/\r\n/g, '\n')
  .replace(/\/\*[\s\S]*?\*\//g, (m: string) => ' '.repeat(m.length));

const INDEX_HTML: string = fs.readFileSync('index.html', 'utf8');

/** Extracts the full inner body of every `@media <query> { ... }` block matching `query`. */
function mediaBlocks(query: string): string[] {
  const out: string[] = [];
  const needle = `@media ${query}`;
  let idx = 0;
  while ((idx = CSS.indexOf(needle, idx)) !== -1) {
    const open = CSS.indexOf('{', idx);
    if (open === -1) break;
    let depth = 1;
    let i = open + 1;
    while (i < CSS.length && depth > 0) {
      if (CSS[i] === '{') depth++;
      else if (CSS[i] === '}') depth--;
      i++;
    }
    out.push(CSS.slice(open + 1, i - 1));
    idx = i;
  }
  return out;
}

/** Extracts declaration bodies inside `scope` whose selector list contains `selector`. */
function ruleBodiesIn(scope: string, selector: string): string[] {
  const bodies: string[] = [];
  for (const match of scope.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const selectors = match[1]
      .split(',')
      .map((s) => s.replace(/\s+/g, ' ').trim());
    if (selectors.includes(selector)) bodies.push(match[2]);
  }
  return bodies;
}

const declaresIn = (scope: string, selector: string, prop: string, value: RegExp): boolean =>
  ruleBodiesIn(scope, selector).some((body) =>
    body.split(';').some((decl) => {
      const [p, ...v] = decl.split(':');
      return p?.trim() === prop && value.test(v.join(':').trim());
    }),
  );

describe('v3.0 #17 — Mobile Portrait, Short-Landscape & Fire Kids Tablet Responsive Contract', () => {
  beforeEach(() => sfx.setMuted(true));
  afterEach(() => {
    sfx.setMuted(false);
    document.body.innerHTML = '';
  });

  it('enables safe-area insets in index.html and locks equations to single-line nowrap', () => {
    expect(INDEX_HTML).toMatch(/viewport-fit=cover/);
    expect(declaresIn(CSS, '.fact-equation', 'white-space', /^nowrap$/)).toBe(true);
    expect(declaresIn(CSS, '.expanded-equation-banner', 'white-space', /^nowrap$/)).toBe(true);
  });

  it('Portrait phone (@media max-width: 520px) locks zero-clip Focus Bar, nowrap clamped equations, safe-area HUD, and 6-col Build slots', () => {
    const blocks = mediaBlocks('(max-width: 520px)');
    expect(blocks.length).toBeGreaterThanOrEqual(1);
    const portrait = blocks.join('\n');

    // Zero right-edge Pip clipping in Arena Focus Bar
    expect(declaresIn(portrait, '.overlay-backdrop.is-focus .focus-bar', 'grid-template-columns', /^auto minmax\(0, 1fr\) auto$/)).toBe(true);
    expect(declaresIn(portrait, '.focus-bar .focus-center', 'min-width', /^0$/)).toBe(true);
    expect(declaresIn(portrait, '.focus-bar .focus-back-btn', 'min-height', /^44px$/)).toBe(true);
    expect(declaresIn(portrait, '.focus-bar .focus-icon-btn', 'width', /^44px$/)).toBe(true);
    expect(declaresIn(portrait, '.focus-bar .focus-pet-badge', 'min-height', /^44px$/)).toBe(true);

    // Single-line clamped math equations
    expect(declaresIn(portrait, '.overlay-backdrop.is-focus .quarry-workstation .fact-equation', 'white-space', /^nowrap$/)).toBe(true);
    expect(declaresIn(portrait, '.overlay-backdrop.is-focus .quarry-workstation .fact-equation', 'font-size', /^clamp\(/)).toBe(true);
    expect(declaresIn(portrait, '.overlay-backdrop.is-focus .expanded-equation-banner', 'white-space', /^nowrap$/)).toBe(true);

    // Safe-area HUD + non-overflowing bottom dock + 6x2 touch Build slots
    expect(portrait).toContain('env(safe-area-inset-top)');
    expect(portrait).toContain('env(safe-area-inset-bottom)');
    expect(declaresIn(portrait, '.island-dock .dock-action', 'min-width', /^0$/)).toBe(true);
    expect(declaresIn(portrait, '.build-hotbar .hotbar-slots', 'grid-template-columns', /^repeat\(6, minmax\(0, 1fr\)\)$/)).toBe(true);
    expect(declaresIn(portrait, '.build-hotbar .hotbar-slot', 'min-height', /^48px$/)).toBe(true);

    // Locked Crown slots explicitly pinned under .crown-lock (row 2, cols 2..4) so auto-placement never spills to a 3rd row
    expect(declaresIn(portrait, '.build-hotbar .locked-slot:nth-child(8)', 'grid-area', /^2 \/ 2$/)).toBe(true);
    expect(declaresIn(portrait, '.build-hotbar .locked-slot:nth-child(9)', 'grid-area', /^2 \/ 3$/)).toBe(true);
    expect(declaresIn(portrait, '.build-hotbar .locked-slot:nth-child(10)', 'grid-area', /^2 \/ 4$/)).toBe(true);
    expect(declaresIn(portrait, '.build-hotbar .crown-lock', 'grid-column', /^2 \/ 5$/)).toBe(true);
    expect(declaresIn(portrait, '.build-hotbar .crown-lock', 'grid-row', /^2$/)).toBe(true);
  });

  it('Short-landscape (@media max-height: 500px and min-width: 560px) collapses header to single row and splits Arenas 1-5 side-by-side', () => {
    const blocks = mediaBlocks('(max-height: 500px) and (min-width: 560px)');
    expect(blocks.length).toBeGreaterThanOrEqual(1);
    const landscape = blocks.join('\n');

    // Slim horizontal Focus Bar & suppressed subtitle blurbs (while keeping target & Arena 4 word-sort prompts visible)
    expect(declaresIn(landscape, '.focus-bar .focus-center', 'flex-direction', /^row$/)).toBe(true);
    expect(declaresIn(landscape, '.overlay-backdrop.is-focus .studio-head p', 'display', /^none$/)).toBe(true);
    expect(declaresIn(landscape, '.overlay-backdrop.is-focus .studio-head p.target-callout', 'display', /^block$/)).toBe(true);
    expect(declaresIn(landscape, '.overlay-backdrop.is-focus .word-sort-card .studio-head p', 'display', /^block$/)).toBe(true);

    // Touch targets meet >= 40px bar across Focus Bar, Ask Pip, Crystal Tool, and Arena 5 Reading controls
    expect(declaresIn(landscape, '.focus-bar .focus-back-btn', 'min-height', /^40px$/)).toBe(true);
    expect(declaresIn(landscape, '.focus-bar .focus-icon-btn', 'height', /^40px$/)).toBe(true);
    expect(declaresIn(landscape, '.focus-bar .focus-pet-badge', 'min-height', /^40px$/)).toBe(true);
    expect(declaresIn(landscape, '.overlay-backdrop.is-focus .ask-pip-pill', 'min-height', /^40px$/)).toBe(true);
    expect(declaresIn(landscape, '.overlay-backdrop.is-focus .crystal-tool-btn', 'min-height', /^40px$/)).toBe(true);
    expect(declaresIn(landscape, '.overlay-backdrop.is-focus .reading-head .passage-tabs .pill-btn', 'min-height', /^40px$/)).toBe(true);
    expect(declaresIn(landscape, '.overlay-backdrop.is-focus .reading-pet-bar .pill-btn', 'min-height', /^40px$/)).toBe(true);
    expect(declaresIn(landscape, '.overlay-backdrop.is-focus .comp-choice-btn', 'min-height', /^40px$/)).toBe(true);

    // Side-by-side Touch Keypad (classic 3x4 grid + display/submit column)
    expect(declaresIn(landscape, '.overlay-backdrop.is-focus .touch-keypad', 'display', /^grid$/)).toBe(true);
    expect(declaresIn(landscape, '.overlay-backdrop.is-focus .touch-keypad .keypad-grid', 'grid-column', /^1$/)).toBe(true);
    expect(declaresIn(landscape, '.overlay-backdrop.is-focus .touch-keypad .keypad-submit-row', 'grid-column', /^2$/)).toBe(true);

    // True 2-column side-by-side layouts across Arenas 1-5
    expect(declaresIn(landscape, '.overlay-backdrop.is-focus .workstation-grid', 'grid-template-columns', /minmax/)).toBe(true);
    expect(declaresIn(landscape, '.overlay-backdrop.is-focus .clock-split', 'grid-template-columns', /minmax/)).toBe(true);
    expect(declaresIn(landscape, '.overlay-backdrop.is-focus .coin-layout', 'grid-template-columns', /minmax/)).toBe(true);
    expect(declaresIn(landscape, '.overlay-backdrop.is-focus .blind-audio-box', 'display', /^grid$/)).toBe(true);
    expect(declaresIn(landscape, '.overlay-backdrop.is-focus .reading-split', 'grid-template-columns', /minmax/)).toBe(true);
    expect(declaresIn(landscape, '.overlay-backdrop.is-focus .writing-split', 'grid-template-columns', /minmax/)).toBe(true);

    // Single-row HUD travel gear + compact Build Hotbar
    expect(declaresIn(landscape, '.travel-gear', 'position', /^static$/)).toBe(true);
    expect(declaresIn(landscape, '.floating-dock.build-hotbar', 'display', /^grid$/)).toBe(true);
  });

  it('Amazon Fire Kids tablet (1024x600) has a dedicated landscape-guarded media block that never hits 1280x720 desktop or short portrait phones', () => {
    // Unguarded query must not exist (would catch 375x550-630 / 360x640 / 320x568 short portrait phones)
    expect(mediaBlocks('(max-width: 1060px) and (max-height: 640px) and (min-height: 501px)')).toHaveLength(0);

    const blocks = mediaBlocks(
      '(min-width: 761px) and (max-width: 1060px) and (max-height: 640px) and (min-height: 501px) and (orientation: landscape)',
    );
    expect(blocks.length).toBeGreaterThanOrEqual(1);
    const tablet = blocks.join('\n');

    expect(declaresIn(tablet, '.floating-dock.build-hotbar', 'display', /^grid$/)).toBe(true);
    expect(declaresIn(tablet, '.overlay-backdrop.is-focus .workstation-grid', 'grid-template-columns', /minmax\(248px, 280px\)/)).toBe(true);
    expect(declaresIn(tablet, '.overlay-backdrop.is-focus .clock-split .analog-clock-svg', 'width', /^186px$/)).toBe(true);
    expect(declaresIn(tablet, '.overlay-backdrop.is-focus .quarry-workstation .fact-equation', 'white-space', /^nowrap$/)).toBe(true);
  });

  it('TouchKeypad omits any redundant colon button even when autoColon/allowColon is enabled and keeps 0-9 + full-width Check', () => {
    const onSum = vi.fn();
    const mathPad = createTouchKeypad({ label: 'Type the Sum', onSubmit: onSum });
    document.body.appendChild(mathPad.element);
    expect(mathPad.element.classList.contains('touch-keypad')).toBe(true);
    expect(mathPad.element.querySelector('[data-key=":"]')).toBeNull();
    expect(mathPad.element.querySelector('.kp-colon')).toBeNull();
    expect(mathPad.element.querySelectorAll('.kp-btn')).toHaveLength(12);
    expect(mathPad.element.querySelector('.kp-submit-btn')).not.toBeNull();
    mathPad.destroy();

    const onTime = vi.fn();
    const clockPad = createTouchKeypad({ label: 'Type Time (H:MM)', allowColon: true, autoColon: true, onSubmit: onTime });
    document.body.appendChild(clockPad.element);
    expect(clockPad.element.classList.contains('touch-keypad')).toBe(true);
    expect(clockPad.element.querySelector('[data-key=":"]')).toBeNull();
    expect(clockPad.element.querySelector('.kp-colon')).toBeNull();
    expect(clockPad.element.querySelectorAll('.kp-btn')).toHaveLength(12);
    expect(clockPad.element.querySelector('.kp-submit-btn')).not.toBeNull();
    // Typing 930 on keypad auto-formats to 9:30 and physical keyboard ':' still works gracefully
    for (const d of ['9', '3', '0']) {
      clockPad.element.querySelector<HTMLButtonElement>(`[data-key="${d}"]`)!.click();
    }
    expect(clockPad.getValue()).toBe('9:30');
    clockPad.clear();
    for (const k of ['9', ':', '3', '0']) {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }));
    }
    expect(clockPad.getValue()).toBe('9:30');
    clockPad.destroy();
  });
});
