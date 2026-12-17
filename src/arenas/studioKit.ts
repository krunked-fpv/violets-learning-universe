/**
 * Studio Kit — zero-blink rendering + calm pacing helpers shared by every Arena Focus Studio.
 *
 * 1. `patchHtml(root, html)` morphs `root`'s children toward `html` IN PLACE: existing nodes are kept
 *    and only changed attributes / text are touched, so a click never tears down the glass card,
 *    never re-triggers entrance keyframes, never loses keyboard focus and never jolts the layout.
 *    - `data-pk="…"` gives a node an identity: a different value means "this is a new thing" (e.g. the
 *      next spelling word), so it is replaced and its calm glide-in animation plays exactly once.
 *    - `data-mount="…"` marks a foreign island (e.g. a Touch Keypad) whose children are never touched.
 * 2. `createStudio(root)` bundles the patcher with delegated listeners (bound ONCE per arena open, so
 *    re-renders never stack duplicate handlers and EVERY matching button — including a second
 *    `data-action="close"` CTA — is live), tracked timers, and a transition-beat input lock.
 */

import { icon } from '../ui/icons';

const PATCH_KEY_ATTR = 'data-pk';
const MOUNT_ATTR = 'data-mount';

function identityOf(el: Element): string {
  const pk = el.getAttribute(PATCH_KEY_ATTR);
  if (pk !== null) return `${el.nodeName}#${pk}`;
  const mount = el.getAttribute(MOUNT_ATTR);
  if (mount !== null) return `${el.nodeName}@${mount}`;
  const firstClass = (el.getAttribute('class') ?? '').trim().split(/\s+/)[0] ?? '';
  return `${el.nodeName}.${firstClass}`;
}

function isCompatible(oldNode: Node, newNode: Node): boolean {
  if (oldNode.nodeType !== newNode.nodeType) return false;
  if (oldNode.nodeType !== Node.ELEMENT_NODE) return true;
  return identityOf(oldNode as Element) === identityOf(newNode as Element);
}

function syncAttributes(oldEl: Element, newEl: Element): void {
  for (const attr of Array.from(oldEl.attributes)) {
    if (!newEl.hasAttribute(attr.name)) oldEl.removeAttribute(attr.name);
  }
  for (const attr of Array.from(newEl.attributes)) {
    if (oldEl.getAttribute(attr.name) !== attr.value) oldEl.setAttribute(attr.name, attr.value);
  }
}

function patchElement(oldEl: Element, newEl: Element): void {
  if (oldEl instanceof HTMLInputElement && newEl instanceof HTMLInputElement) {
    const prevValueAttr = oldEl.getAttribute('value');
    syncAttributes(oldEl, newEl);
    oldEl.checked = newEl.hasAttribute('checked');
    const nextValueAttr = newEl.getAttribute('value');
    if (nextValueAttr !== prevValueAttr) oldEl.value = nextValueAttr ?? '';
    return;
  }

  syncAttributes(oldEl, newEl);

  const oldMount = oldEl.getAttribute(MOUNT_ATTR);
  if (oldMount !== null && oldMount === newEl.getAttribute(MOUNT_ATTR)) {
    // Foreign island (keypad etc.): its owner manages the children
    return;
  }

  patchChildren(oldEl, newEl);

  if (oldEl instanceof HTMLTextAreaElement) {
    const nextText = newEl.textContent ?? '';
    if (oldEl.value !== nextText && oldEl.ownerDocument.activeElement !== oldEl) {
      oldEl.value = nextText;
    }
  } else if (oldEl instanceof HTMLSelectElement) {
    const options = Array.from(newEl.querySelectorAll('option'));
    const wanted = options.findIndex((o) => o.hasAttribute('selected'));
    const nextIdx = wanted >= 0 ? wanted : 0;
    if (oldEl.selectedIndex !== nextIdx) oldEl.selectedIndex = nextIdx;
  }
}

function patchNode(oldNode: Node, newNode: Node): void {
  if (oldNode.nodeType === Node.ELEMENT_NODE) {
    patchElement(oldNode as Element, newNode as Element);
  } else if (oldNode.nodeValue !== newNode.nodeValue) {
    oldNode.nodeValue = newNode.nodeValue;
  }
}

/** Reconciles `oldParent`'s children with `newParent`'s children (new nodes are moved in). */
export function patchChildren(oldParent: Node, newParent: Node): void {
  let oldChild: ChildNode | null = oldParent.firstChild;
  let newChild: ChildNode | null = newParent.firstChild;

  while (newChild) {
    const nextNew: ChildNode | null = newChild.nextSibling;

    if (!oldChild) {
      oldParent.appendChild(newChild);
      newChild = nextNew;
      continue;
    }

    if (isCompatible(oldChild, newChild)) {
      patchNode(oldChild, newChild);
      oldChild = oldChild.nextSibling;
      newChild = nextNew;
      continue;
    }

    if (newChild.nodeType === Node.ELEMENT_NODE) {
      // Look ahead: a conditional chunk may have been removed before the matching element
      let scan: ChildNode | null = oldChild.nextSibling;
      while (scan && !isCompatible(scan, newChild)) scan = scan.nextSibling;
      if (scan) {
        while (oldChild && oldChild !== scan) {
          const stale: ChildNode = oldChild;
          oldChild = oldChild.nextSibling;
          stale.remove();
        }
        patchNode(scan, newChild);
        oldChild = scan.nextSibling;
        newChild = nextNew;
        continue;
      }
    }

    // Nothing reusable: insert the fresh node in place
    oldParent.insertBefore(newChild, oldChild);
    newChild = nextNew;
  }

  while (oldChild) {
    const stale: ChildNode = oldChild;
    oldChild = oldChild.nextSibling;
    stale.remove();
  }
}

/** Morphs `root`'s children toward `html` without tearing down unchanged nodes. */
export function patchHtml(root: Element, html: string): void {
  const tpl = root.ownerDocument.createElement('template');
  tpl.innerHTML = html;
  patchChildren(root, tpl.content);
}

/** Restarts a one-shot CSS animation class (e.g. a wobble on a repeated slip). */
export function replayClass(el: Element | null, cls: string): void {
  if (!el) return;
  el.classList.remove(cls);
  void (el as HTMLElement).offsetWidth;
  el.classList.add(cls);
}

/** Calm guided transition beats (ms): solved prompt settles, then the next one glides in. */
export const BEAT_MS = {
  /** Champion Check step settle before the next step lights up */
  settle: 350,
  /** Gentle slip pause so a wrong tap can't be machine-gunned */
  slip: 450,
  /** Solved prompt -> next prompt (Arenas 1C–5) */
  advance: 720,
  /** Ore Sorter crystal-forge transition */
  forge: 800,
} as const;

export interface BeatLock {
  /** True while a transition beat is running (all answer input is ignored). */
  readonly busy: boolean;
  /**
   * Starts a beat: locks input for `ms`, then runs `onSettle`. Returns false (and does nothing)
   * if a beat is already running — callers use that as their anti-mash guard.
   */
  run: (ms: number, onSettle?: () => void) => boolean;
  /** Cancels a running beat without settling. */
  cancel: () => void;
}

export interface StudioKit {
  readonly root: HTMLElement;
  readonly beat: BeatLock;
  patch: (html: string) => void;
  /** Delegated listener (bound once; survives every re-render). */
  on: <E extends Event = Event>(
    type: string,
    selector: string,
    handler: (el: HTMLElement, ev: E) => void,
  ) => void;
  /** Tracked timeout, cleared automatically on destroy. */
  later: (fn: () => void, ms: number) => number;
  clearTimers: () => void;
  destroy: () => void;
}

export function createStudio(root: HTMLElement): StudioKit {
  const listeners: Array<{ type: string; fn: EventListener }> = [];
  const timers = new Set<number>();
  let beatTimer: number | null = null;
  let busy = false;
  let destroyed = false;

  const setBusyAttr = (on: boolean) => {
    if (on) {
      root.setAttribute('data-beat', 'busy');
      root.setAttribute('aria-busy', 'true');
    } else {
      root.removeAttribute('data-beat');
      root.removeAttribute('aria-busy');
    }
  };

  const later = (fn: () => void, ms: number): number => {
    const id = window.setTimeout(() => {
      timers.delete(id);
      if (!destroyed) fn();
    }, ms);
    timers.add(id);
    return id;
  };

  const beat: BeatLock = {
    get busy() {
      return busy;
    },
    run(ms, onSettle) {
      if (busy || destroyed) return false;
      busy = true;
      setBusyAttr(true);
      beatTimer = window.setTimeout(() => {
        beatTimer = null;
        busy = false;
        setBusyAttr(false);
        if (!destroyed) onSettle?.();
      }, ms);
      return true;
    },
    cancel() {
      if (beatTimer !== null) window.clearTimeout(beatTimer);
      beatTimer = null;
      busy = false;
      setBusyAttr(false);
    },
  };

  const kit: StudioKit = {
    root,
    beat,
    patch: (html) => {
      if (!destroyed) patchHtml(root, html);
    },
    on: (type, selector, handler) => {
      const fn: EventListener = (ev) => {
        const target = ev.target;
        if (!(target instanceof Element)) return;
        const el = target.closest<HTMLElement>(selector);
        if (!el || !root.contains(el)) return;
        if ((el as HTMLButtonElement).disabled) return;
        handler(el, ev as never);
      };
      root.addEventListener(type, fn);
      listeners.push({ type, fn });
    },
    later,
    clearTimers: () => {
      timers.forEach((id) => window.clearTimeout(id));
      timers.clear();
    },
    destroy: () => {
      destroyed = true;
      beat.cancel();
      kit.clearTimers();
      for (const { type, fn } of listeners) root.removeEventListener(type, fn);
      listeners.length = 0;
    },
  };
  return kit;
}

export interface KeypadSlotController<T extends { element: HTMLElement; destroy: () => void }> {
  /** Ensures the keypad for `key` lives inside `mountSelector`; recreates only when the key changes. */
  sync: (mountSelector: string, key: string | null, factory: () => T) => T | null;
  current: () => T | null;
  destroy: () => void;
}

/** Keeps one foreign keypad alive across in-place re-renders (no remount = no blink). */
export function createKeypadSlot<T extends { element: HTMLElement; destroy: () => void }>(
  root: HTMLElement,
): KeypadSlotController<T> {
  let ctrl: T | null = null;
  let ctrlKey: string | null = null;

  const destroy = () => {
    ctrl?.destroy();
    ctrl?.element.remove();
    ctrl = null;
    ctrlKey = null;
  };

  return {
    sync: (mountSelector, key, factory) => {
      const mount = key === null ? null : root.querySelector<HTMLElement>(mountSelector);
      if (!mount || key === null) {
        destroy();
        return null;
      }
      if (ctrl && ctrlKey === key && mount.contains(ctrl.element)) return ctrl;
      destroy();
      ctrl = factory();
      ctrlKey = key;
      mount.replaceChildren(ctrl.element);
      return ctrl;
    },
    current: () => ctrl,
    destroy,
  };
}

/** FNV-1a 32-bit hash: turns a stable text seed (e.g. `weekId:lastActiveDate`) into a shuffle seed. */
export function hashSeed(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * v2.5 Wave B: a deterministic practice deck that never runs "straight down the source list".
 * Seeded Fisher–Yates with the no-3-in-a-row guard (`shuffleNoTriples`), re-rolled with a salted
 * seed until neither the item order nor the category/label sequence matches the source order.
 * (When every item shares one group, only the item order has to differ.)
 */
export function shuffleDeck<T>(items: readonly T[], groupOf: (item: T) => string, seedText: string): T[] {
  if (items.length < 2) return [...items];
  const sourceGroups = items.map(groupOf).join('\u0001');
  const singleGroup = new Set(items.map(groupOf)).size === 1;
  const base = hashSeed(seedText);
  let fallback: T[] | null = null;
  for (let salt = 0; salt < 32; salt++) {
    const out = shuffleNoTriples(items, groupOf, (base + Math.imul(salt, 0x9e3779b1)) >>> 0);
    const sameItems = out.every((item, i) => item === items[i]);
    const sameGroups = out.map(groupOf).join('\u0001') === sourceGroups;
    if (!sameItems && (singleGroup || !sameGroups)) return out;
    fallback ??= out;
  }
  // Practically unreachable: rotate by one so the deck still never matches the source order
  const out = fallback ?? [...items];
  return out.every((item, i) => item === items[i]) ? [...out.slice(1), out[0]] : out;
}

/** Delegated-click selector for every "Hear <word>" speaker pill. */
export const HEAR_WORD_SELECTOR = '[data-hear-word]';

/**
 * v2.5 Wave B "Tap to Hear" speaker pill. Pair with `kit.on('click', HEAR_WORD_SELECTOR, ...)`
 * and `voiceEngine.speak(word, { wordHint: word })` (baked manifest MP3 first, clean TTS fallback).
 * `word` must be plain cartridge text (letters / spaces / hyphens / apostrophes only).
 */
export function hearWordPill(word: string, extraClass = ''): string {
  const safe = word.replace(/[^A-Za-z' -]/g, '');
  const cls = extraClass ? `hear-word-pill ${extraClass}` : 'hear-word-pill';
  return `<button type="button" class="${cls}" data-hear-word="${safe}" aria-label="Hear the word ${safe}">${icon('volume', 15)}<span>Hear &ldquo;${safe}&rdquo;</span></button>`;
}

/**
 * v2.5 Wave B: segmented deck progress bar shared by the word / clock / creature decks.
 * The first `done` pips glow gold; the next one softly pulses while it is the live card.
 * `countHtml` overrides the right-hand count (e.g. to keep "Mastered: n / 10" copy).
 */
export function deckTrack(
  label: string,
  done: number,
  total: number,
  opts: { current?: boolean; countHtml?: string } = {},
): string {
  const filled = Math.max(0, Math.min(total, done));
  const pips = Array.from({ length: total }, (_, i) => {
    const cls = i < filled ? 'is-done' : i === filled && opts.current !== false ? 'is-current' : '';
    return `<span class="deck-pip ${cls}"></span>`;
  }).join('');
  return `
    <div class="deck-track" role="progressbar" aria-label="${label} progress" aria-valuemin="0" aria-valuemax="${total}" aria-valuenow="${filled}">
      <span class="deck-track-label">${label}</span>
      <span class="deck-track-pips">${pips}</span>
      <span class="deck-track-count tabular-num">${opts.countHtml ?? `${filled}/${total}`}</span>
    </div>
  `;
}

/**
 * Flat 3-Zone Card Grammar — the live answer box inside the huge foreground question
 * (`56 + 27 = [ ? ]`). The Touch Keypad mirrors every key press into it (`mirrorLiveAnswer`),
 * and `locked` freezes it (e.g. the solved answer) so typing can never overwrite it.
 * `chars` reserves a fixed width so typing never nudges the equation sideways (zero shift).
 */
export function liveAnswerSlot(
  value: string,
  opts: { placeholder?: string; chars?: number; locked?: boolean; extraClass?: string } = {},
): string {
  const placeholder = opts.placeholder ?? '?';
  const chars = opts.chars ?? Math.max(2, placeholder.length);
  const cls = ['math-hero-answer', value ? '' : 'is-empty', opts.extraClass ?? ''].filter(Boolean).join(' ');
  return `<span class="${cls}" data-role="live-answer" data-placeholder="${placeholder}"${opts.locked ? ' data-locked="true"' : ''} style="--slot-ch:${chars}" aria-live="polite">${value || placeholder}</span>`;
}

/** Wraps a short story sentence's numbers in <strong> so the key numbers pop (plain text input only). */
export function boldNumbers(text: string): string {
  return text.replace(/\b(\d+(?::\d{2})?)\b/g, '<strong>$1</strong>');
}

/**
 * Story lead-up highlight: wraps each key number — with its unit when it has one (`4:15`, `30 minutes`,
 * `25 lanterns`) — in a gold pill so the premise reads at a glance. Plain story text only (no HTML in,
 * except the `<mark class="pip-clue-word">` produced by the AM/PM clue marker, which holds no digits).
 */
export function highlightStoryNumbers(text: string): string {
  return text.replace(
    /\b(\d+(?::\d{2})?(?:\s+(?:minutes?|hours?|cents?)\b)?)/g,
    '<strong class="story-num">$1</strong>',
  );
}

/**
 * Centered lead-up premise that sits directly above the hero question (Time Story, AM/PM, Coin Checkout,
 * Story Problems). Empty input renders nothing.
 */
export function storyLead(html: string, extraClass = ''): string {
  if (!html) return '';
  const cls = extraClass ? `story-lead ${extraClass}` : 'story-lead';
  return `<p class="${cls}" data-role="story-lead">${html}</p>`;
}

/** Splits a word problem into its story and the final question sentence (`How many …?`). */
export function splitStoryQuestion(story: string): { body: string; question: string } {
  const m = /^(.*?[.!])\s+([^.!?]*\?)\s*$/.exec(story.trim());
  if (!m) return { body: '', question: story.trim() };
  return { body: m[1].trim(), question: m[2].trim() };
}

/** v2.5 Wave B: CSS-only celebration particles — they burst while the parent carries `.is-solved`. */
export function solveBurst(extraClass = ''): string {
  const cls = extraClass ? `solve-burst ${extraClass}` : 'solve-burst';
  return `<span class="${cls}" aria-hidden="true">${'<i></i>'.repeat(8)}</span>`;
}

/**
 * Deterministic Fisher–Yates shuffle (seeded mulberry32) with a "no 3-in-a-row" guard:
 * no three consecutive items may share `groupOf(item)`. Falls back to a greedy repair pass.
 */
export function shuffleNoTriples<T>(items: readonly T[], groupOf: (item: T) => string, seed = 1): T[] {
  let s = seed >>> 0 || 1;
  const rand = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  const hasTriple = (arr: readonly T[]) =>
    arr.some(
      (_, i) =>
        i >= 2 && groupOf(arr[i]) === groupOf(arr[i - 1]) && groupOf(arr[i]) === groupOf(arr[i - 2]),
    );
  const sortedRunCount = (arr: readonly T[]) =>
    arr.reduce((acc, item, i) => acc + (i > 0 && groupOf(item) === groupOf(arr[i - 1]) ? 1 : 0), 0);

  for (let attempt = 0; attempt < 64; attempt++) {
    const out = [...items];
    for (let i = out.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [out[i], out[j]] = [out[j], out[i]];
    }
    // Reject triples, and reject decks that still read "straight across" (too many same-team neighbours)
    if (!hasTriple(out) && sortedRunCount(out) <= Math.ceil(out.length / 4)) return out;
  }

  // Greedy repair: always pick a remaining item that does not form a triple
  const pool = [...items];
  const out: T[] = [];
  while (pool.length) {
    const idx = pool.findIndex((cand) => {
      const n = out.length;
      return !(n >= 2 && groupOf(out[n - 1]) === groupOf(cand) && groupOf(out[n - 2]) === groupOf(cand));
    });
    out.push(...pool.splice(idx >= 0 ? idx : 0, 1));
  }
  return out;
}
