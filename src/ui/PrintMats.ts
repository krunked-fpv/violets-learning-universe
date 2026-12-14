import type { WeeklyCartridge } from '../weeks/types';

function blankClockSvg(label: string): string {
  let nums = '';
  for (let h = 1; h <= 12; h++) {
    const rad = ((h * 30 - 90) * Math.PI) / 180;
    const x = 60 + Math.cos(rad) * 42;
    const y = 60 + Math.sin(rad) * 42 + 4;
    nums += `<text x="${x}" y="${y}" text-anchor="middle" font-size="10" font-weight="700" fill="#111">${h}</text>`;
  }
  return `
    <div class="print-clock-cell">
      <svg viewBox="0 0 120 120" width="96" height="96">
        <circle cx="60" cy="60" r="54" fill="#fff" stroke="#111" stroke-width="2" />
        ${nums}
        <circle cx="60" cy="60" r="2.5" fill="#111" />
      </svg>
      <div class="print-clock-label">${label}</div>
    </div>
  `;
}

export function renderPrintMats(target: HTMLElement, cartridge: WeeklyCartridge): void {
  const auWords = cartridge.spellingWords.filter((w) => w.pattern === 'au');
  const awWords = cartridge.spellingWords.filter((w) => w.pattern === 'aw');
  const aughWords = cartridge.spellingWords.filter((w) => w.pattern === 'augh');

  target.innerHTML = `
    <div class="print-sheet">
      <header class="print-header">
        <div>
          <h1>Violet's Learning Universe — Weekly Practice Mat</h1>
          <p>${cartridge.title} (${cartridge.weekId}) • Focus: ${cartridge.selFocus.word} — "${cartridge.selFocus.definition}"</p>
        </div>
        <div class="print-affirmation">"${cartridge.affirmation}"</div>
      </header>

      <section class="print-section">
        <h2>1. /aw/ Spelling Boxes (au • aw • augh) — ★ = C-Starter Rule</h2>
        <div class="print-spelling-cols">
          <div class="print-spell-col">
            <h3>AU Team</h3>
            ${auWords
              .map(
                (w) =>
                  `<div class="print-spell-row"><span>${w.word}${w.cStarterSpotlight ? ' ★' : ''}</span><span class="write-line"></span></div>`,
              )
              .join('')}
          </div>
          <div class="print-spell-col">
            <h3>AW Team</h3>
            ${awWords
              .map(
                (w) =>
                  `<div class="print-spell-row"><span>${w.word}${w.cStarterSpotlight ? ' ★' : ''}</span><span class="write-line"></span></div>`,
              )
              .join('')}
          </div>
          <div class="print-spell-col">
            <h3>AUGH Team</h3>
            ${aughWords
              .map(
                (w) =>
                  `<div class="print-spell-row"><span>${w.word}${w.cStarterSpotlight ? ' ★' : ''}</span><span class="write-line"></span></div>`,
              )
              .join('')}
          </div>
        </div>
      </section>

      <section class="print-section">
        <h2>2. Analog Clock Practice (Draw the Short Hour Hand &amp; Long Minute Hand)</h2>
        <div class="print-clocks-row">
          ${cartridge.arena2.setClocks
            .map((c) => blankClockSvg(`${c.targetHour}:${String(c.targetMinute).padStart(2, '0')}`))
            .join('')}
        </div>
      </section>

      <section class="print-section">
        <h2>3. Coin-Counting Grid (Largest Coin First: Q = 25¢, D = 10¢, N = 5¢, P = 1¢)</h2>
        <table class="print-table">
          <thead>
            <tr>
              <th>Target Price</th>
              <th>Quarters (25¢)</th>
              <th>Dimes (10¢)</th>
              <th>Nickels (5¢)</th>
              <th>Pennies (1¢)</th>
              <th>Skip-Count Check</th>
            </tr>
          </thead>
          <tbody>
            ${cartridge.arena2.coinChallenges
              .map(
                (c) => `
              <tr>
                <td><strong>${c.targetCents}¢</strong></td>
                <td></td><td></td><td></td><td></td><td></td>
              </tr>
            `,
              )
              .join('')}
          </tbody>
        </table>
      </section>

      <section class="print-section">
        <h2>4. Expanded-Form Scratch Boxes (Split Tens + Ones, Bundle 10 Ones → 1 Ten!)</h2>
        <div class="print-expanded-grid">
          ${cartridge.arena3.expandedProblems
            .map(
              (p) => `
            <div class="print-exp-box">
              <div class="print-exp-title">${p.a} + ${p.b}</div>
              <div>${p.a} = _____ + _____</div>
              <div>${p.b} = _____ + _____</div>
              <div>Tens + Ones = ________</div>
            </div>
          `,
            )
            .join('')}
        </div>
      </section>

      <section class="print-section">
        <h2>5. Open Number Lines (Draw Your Friendly-Ten Hops!)</h2>
        <div class="print-nl-stack">
          ${cartridge.arena3.storyProblems
            .map(
              (s) => `
            <div class="print-nl-item">
              <div class="print-nl-label">${s.title}: Start at ${s.startValue}</div>
              <div class="print-nl-line"></div>
            </div>
          `,
            )
            .join('')}
        </div>
      </section>

      <section class="print-section">
        <h2>6. Monday–Thursday Coach Sign-Off</h2>
        <table class="print-table">
          <thead>
            <tr>
              <th>Monday</th>
              <th>Tuesday</th>
              <th>Wednesday</th>
              <th>Thursday</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td class="sign-cell">☐ Initials: ______</td>
              <td class="sign-cell">☐ Initials: ______</td>
              <td class="sign-cell">☐ Initials: ______</td>
              <td class="sign-cell">☐ Initials: ______</td>
            </tr>
          </tbody>
        </table>
      </section>
    </div>
  `;
}
