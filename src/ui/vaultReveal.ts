/**
 * v2.5 Wave B — "Mystery Vault unlocked!" reveal card.
 * While it is on screen the Station Pins step aside (onOpenChange → engine.setVaultRevealOpen), plus a
 * CSS belt-and-braces class on the host. Every close path (button, auto-timer, programmatic) runs the
 * SAME idempotent close(), so the pins always come back exactly once and the timer never leaks.
 */
export const VAULT_REVEAL_AUTO_CLOSE_MS = 6500;
export const VAULT_REVEAL_OPEN_CLASS = 'vault-reveal-open';

export interface VaultRevealOptions {
  onOpenChange: (open: boolean) => void;
  onTryBlocks: () => void;
  autoCloseMs?: number;
}

export interface VaultRevealHandle {
  readonly el: HTMLElement;
  isOpen(): boolean;
  close(): void;
}

export function showVaultReveal(host: HTMLElement, opts: VaultRevealOptions): VaultRevealHandle {
  const reveal = document.createElement('section');
  reveal.className = 'vault-reveal glass-capsule';
  reveal.setAttribute('role', 'status');
  reveal.innerHTML = `<strong>Mystery Vault unlocked!</strong>
        <span>Frostcrystal Crown equipped · Aurora Festival</span>
        <span>Rainbow Prism · Star-Bounce Pad · Chime Note Block</span>
        <button type="button" class="hotbar-done-btn">Try my blocks</button>`;

  let open = true;
  let timer: number | null = null;

  const close = () => {
    if (!open) return;
    open = false;
    if (timer !== null) {
      window.clearTimeout(timer);
      timer = null;
    }
    reveal.remove();
    host.classList.remove(VAULT_REVEAL_OPEN_CLASS);
    opts.onOpenChange(false);
  };

  reveal.querySelector('button')!.addEventListener('click', () => {
    close();
    opts.onTryBlocks();
  });

  host.appendChild(reveal);
  host.classList.add(VAULT_REVEAL_OPEN_CLASS);
  opts.onOpenChange(true);
  timer = window.setTimeout(close, opts.autoCloseMs ?? VAULT_REVEAL_AUTO_CLOSE_MS);

  return { el: reveal, isOpen: () => open, close };
}
