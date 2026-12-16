/**
 * Pass 5B — the calm, clickable 1-line Pip Bridge-Span nudge that floats just above the Hub dock.
 * It always points at the very next unfinished station (the same station the Golden Beacon marks),
 * and steps aside in Build Mode, Focus Arenas, Drawers and 1st person.
 */
import { icon, petPortrait } from './icons';

/** Station names exactly as Pip says them (arena 1..5 = bridge span #1..#5). */
export const STATION_NAMES: Readonly<Record<number, string>> = {
  1: 'Spelling Forge',
  2: 'Clock & Coin Market',
  3: 'Number Quarry',
  4: 'Insect Dome',
  5: 'Cozy Cabin',
};

export interface PipBridgeNudgeModel {
  /** Full sentence Pip says (without the "Pip:" prefix and quotes). */
  readonly line: string;
  /** Station the nudge opens, or null at 5/5. */
  readonly arenaIndex: number | null;
  readonly builtCount: number;
}

/** First unfinished station 1..5 in order (null once all five Stars are earned). */
function nextStation(completed: readonly number[]): number | null {
  for (let i = 1; i <= 5; i++) if (!completed.includes(i)) return i;
  return null;
}

export function pipBridgeNudge(completedArenas: readonly number[]): PipBridgeNudgeModel {
  const builtCount = [1, 2, 3, 4, 5].filter((i) => completedArenas.includes(i)).length;
  const next = nextStation(completedArenas);
  if (next === null) {
    return {
      line: 'All 5 Bridge Spans glowing! Your Crown Vault & 30+ Min Creative Time are unlocked!',
      arenaIndex: null,
      builtCount,
    };
  }
  return {
    line: `Bridge Span #${next} is waiting! Tap ${STATION_NAMES[next]} to wake it up (+25 blocks).`,
    arenaIndex: next,
    builtCount,
  };
}

/** The nudge only floats over the calm Hub. */
export function shouldShowPipNudge(s: {
  buildMode: boolean;
  focusMode: boolean;
  overlayOpen: boolean;
  /** 1st person, a swoop or a bridge cinematic: the camera (and the centre of the screen) is busy. */
  cameraBusy: boolean;
}): boolean {
  return !s.buildMode && !s.focusMode && !s.overlayOpen && !s.cameraBusy;
}

function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/**
 * One persistent <button>; every update patches its text/attributes in place (zero blink).
 */
export class PipBridgeNudge {
  public readonly el: HTMLButtonElement;
  private readonly textEl: HTMLElement;
  private readonly iconEl: HTMLElement;
  private model: PipBridgeNudgeModel = pipBridgeNudge([]);

  constructor(host: HTMLElement, onActivate: (model: PipBridgeNudgeModel) => void) {
    const el = document.createElement('button');
    el.type = 'button';
    el.id = 'pip-bridge-nudge';
    el.className = 'pip-bridge-nudge';
    el.dataset.action = 'pip-bridge-nudge';
    el.innerHTML = `
      <span class="pbn-face" aria-hidden="true">${petPortrait('pip', 22)}</span>
      <span class="pbn-text"></span>
      <span class="pbn-go" aria-hidden="true"></span>
    `;
    this.textEl = el.querySelector<HTMLElement>('.pbn-text')!;
    this.iconEl = el.querySelector<HTMLElement>('.pbn-go')!;
    el.addEventListener('click', (e) => {
      e.stopPropagation();
      onActivate(this.model);
    });
    host.appendChild(el);
    this.el = el;
  }

  public update(completedArenas: readonly number[], visible: boolean): void {
    const m = pipBridgeNudge(completedArenas);
    this.model = m;
    const html = `<strong>Pip:</strong> &ldquo;${escapeHtml(m.line)}&rdquo;`;
    if (this.textEl.innerHTML !== html) this.textEl.innerHTML = html;
    const iconHtml = m.arenaIndex === null ? icon('crown', 15, 'icon-gold') : icon('chevronRight', 15);
    if (this.iconEl.dataset.kind !== (m.arenaIndex === null ? 'crown' : 'go')) {
      this.iconEl.innerHTML = iconHtml;
      this.iconEl.dataset.kind = m.arenaIndex === null ? 'crown' : 'go';
    }
    const label = m.arenaIndex === null ? `Pip says: ${m.line}` : `Pip says: ${m.line} Opens ${STATION_NAMES[m.arenaIndex]}.`;
    if (this.el.getAttribute('aria-label') !== label) this.el.setAttribute('aria-label', label);
    this.el.title = m.line;
    this.el.classList.toggle('is-complete', m.arenaIndex === null);
    this.el.dataset.span = m.arenaIndex === null ? 'done' : String(m.arenaIndex);
    if (this.el.hidden === visible) this.el.hidden = !visible;
  }

  public getModel(): PipBridgeNudgeModel {
    return this.model;
  }

  public dispose(): void {
    this.el.remove();
  }
}
