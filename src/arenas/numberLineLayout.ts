/**
 * Arena 3 · Open Number Line — collision-proof layout (pure, no DOM).
 *
 * The SVG is laid out in REAL screen pixels (the arena measures the rendered box and passes its
 * width/height here), so every spacing rule below is a literal on-screen distance.
 *
 * 1. Weighted topological spacing: the X gap between two neighbouring visited numbers is weighted by
 *    how far apart they are (a 10-gap = 2.0, a friendly 2..9-gap = 1.4, a 1-gap = 1.0), not by literal
 *    value. A `-10` arc still reads clearly wider/taller, but every `±1` hop gets real breathing room.
 * 2. Safety net: the starting number, every big-hop landing and the current (gold) landing always get
 *    a tick label, held >= MIN_TICK_GAP apart. Crowded interior `±1` tick labels are thinned (the dots
 *    stay), and crowded runs of identical hops collapse into one `8 × (-1)` label. Every text box is
 *    accepted only if it clears every other text box, so no two labels can ever overlap.
 */

export interface NumberLineHop {
  from: number;
  to: number;
  label: string;
}

export interface NlTextBox {
  /** Visible text (exactly what the `<text>` element holds). */
  text: string;
  kind: 'tick' | 'current' | 'arc';
  x: number;
  /** Baseline y. */
  y: number;
  fontSize: number;
  /** Estimated box (left, right, top, bottom) in px. */
  box: [number, number, number, number];
}

export interface NlArc {
  x1: number;
  x2: number;
  /** Quadratic control-point y (the drawn peak sits halfway between the axis and this). */
  ctrlY: number;
  kind: 'ten' | 'friendly' | 'one';
}

export interface NlPoint {
  value: number;
  x: number;
  isStart: boolean;
  isCurrent: boolean;
}

export interface NumberLineLayout {
  width: number;
  height: number;
  axisY: number;
  points: NlPoint[];
  arcs: NlArc[];
  /** Every label to draw, in paint order (the current landing is always last). */
  texts: NlTextBox[];
  /** Pill behind the current landing number. */
  currentPill: { x: number; y: number; w: number; h: number } | null;
}

/** Minimum center-to-center distance between two neighbouring tick numbers. */
export const MIN_TICK_GAP = 34;
/** Minimum center-to-center distance between two arc labels sharing a row. */
export const MIN_ARC_GAP = 26;
/** Minimum clear space between the edges of any two text boxes on the same row. */
export const MIN_EDGE_GAP = 8;
/** A `±1` hop never gets wider than this (keeps short paths compact and centred). */
export const MAX_UNIT_PX = 56;

/** Weight of the X gap between two neighbouring visited numbers. */
export function gapWeight(diff: number): number {
  const d = Math.abs(diff);
  if (d >= 10) return 2;
  if (d >= 2) return 1.4;
  return 1;
}

/** Conservative width estimate for bold UI digits / `×` / `()` at `fontSize`. */
export function estimateTextWidth(text: string, fontSize: number): number {
  let w = 0;
  for (const ch of text) {
    if (ch === ' ') w += 0.3;
    else if (ch === '(' || ch === ')') w += 0.4;
    else if (ch === '-' || ch === '+' || ch === '×') w += 0.62;
    else w += 0.64;
  }
  return w * fontSize;
}

const hopKind = (h: NumberLineHop): NlArc['kind'] => {
  const d = Math.abs(h.to - h.from);
  return d >= 10 ? 'ten' : d >= 2 ? 'friendly' : 'one';
};

const boxOf = (text: string, x: number, y: number, fontSize: number, padX = 0): NlTextBox['box'] => {
  const w = estimateTextWidth(text, fontSize) + padX * 2;
  return [x - w / 2, x + w / 2, y - fontSize * 0.78, y + fontSize * 0.24];
};

const vOverlap = (a: NlTextBox['box'], b: NlTextBox['box']) => a[2] < b[3] + 2 && b[2] < a[3] + 2;

/** True when two boxes on overlapping rows are closer than the edge gap or the center rule. */
function collides(a: NlTextBox['box'], b: NlTextBox['box'], minCenter: number): boolean {
  if (!vOverlap(a, b)) return false;
  const ca = (a[0] + a[1]) / 2;
  const cb = (b[0] + b[1]) / 2;
  const edgeGap = Math.max(a[0], b[0]) - Math.min(a[1], b[1]);
  return edgeGap < MIN_EDGE_GAP || Math.abs(ca - cb) < minCenter;
}

export function layoutNumberLine(
  startVal: number,
  hops: readonly NumberLineHop[],
  widthPx: number,
  heightPx: number,
): NumberLineLayout {
  const W = Math.max(200, Math.round(widthPx));
  const H = Math.max(80, Math.round(heightPx));
  const roomy = H >= 104;
  const tickFont = roomy ? 14 : 12;
  const curFont = tickFont + 2;
  const arcFont = roomy ? 13 : 11;

  // Vertical rhythm (all px): tick numbers under the axis, `±1` labels in a low row, big hops above.
  const tickBaseline = H - 9;
  const axisY = tickBaseline - curFont - 9;
  const oneBaseline = axisY - (roomy ? 22 : 19);
  const onePeak = axisY - (roomy ? 13 : 11);
  const bigBaseline = Math.max(arcFont + 5, oneBaseline - arcFont - (roomy ? 22 : 10));
  const tenPeak = bigBaseline + 8;
  const friendlyPeak = Math.round((tenPeak + onePeak) / 2);
  const peakOf = { ten: tenPeak, friendly: friendlyPeak, one: onePeak } as const;

  const current = hops.length ? hops[hops.length - 1].to : startVal;
  const values = Array.from(new Set([startVal, ...hops.flatMap((h) => [h.from, h.to])])).sort((a, b) => a - b);
  const bigLandings = new Set(hops.filter((h) => hopKind(h) !== 'one').map((h) => h.to));

  // ---- Weighted X positions ----
  const curLabelW = estimateTextWidth(String(current), curFont) + 14;
  const pad = Math.max(30, curLabelW / 2 + 6);
  const avail = W - pad * 2;
  const xs = new Map<number, number>();
  if (values.length === 1) {
    xs.set(values[0], W / 2);
  } else {
    const weights = values.slice(1).map((v, i) => gapWeight(v - values[i]));
    const total = weights.reduce((a, b) => a + b, 0);
    const unit = Math.min(MAX_UNIT_PX, avail / total);
    const gaps = weights.map((w) => w * unit);

    // Safety net: mandatory labels (start / big landings / current) never sit closer than they need.
    const mandatoryIdx = values
      .map((v, i) => (v === startVal || v === current || bigLandings.has(v) ? i : -1))
      .filter((i) => i >= 0);
    const need = (v: number) =>
      v === current ? curLabelW : estimateTextWidth(String(v), tickFont);
    for (let iter = 0; iter < 40; iter++) {
      let changed = false;
      const tight = new Set<number>();
      for (let k = 1; k < mandatoryIdx.length; k++) {
        const a = mandatoryIdx[k - 1];
        const b = mandatoryIdx[k];
        const required = Math.max(MIN_TICK_GAP, (need(values[a]) + need(values[b])) / 2 + MIN_EDGE_GAP) + 0.5;
        let span = 0;
        for (let g = a; g < b; g++) span += gaps[g];
        if (span < required) {
          const f = required / span;
          for (let g = a; g < b; g++) gaps[g] *= f;
          changed = true;
        }
        if (span <= required * 1.01) for (let g = a; g < b; g++) tight.add(g);
      }
      const sum = gaps.reduce((s, g) => s + g, 0);
      if (sum > avail + 0.01) {
        // Squeeze the gaps that are NOT holding two mandatory labels apart first; all of them only if needed.
        const excess = sum - avail;
        const free = gaps.reduce((s, g, i) => s + (tight.has(i) ? 0 : g), 0);
        if (free > excess * 1.05) {
          const f = (free - excess) / free;
          for (let g = 0; g < gaps.length; g++) if (!tight.has(g)) gaps[g] *= f;
        } else {
          const f = avail / sum;
          for (let g = 0; g < gaps.length; g++) gaps[g] *= f;
        }
        changed = true;
      }
      if (!changed) break;
    }
    const used = gaps.reduce((s, g) => s + g, 0);
    let x = pad + Math.max(0, (avail - used) / 2);
    values.forEach((v, i) => {
      if (i > 0) x += gaps[i - 1];
      xs.set(v, x);
    });
  }
  const X = (v: number) => xs.get(v) ?? W / 2;

  const points: NlPoint[] = values.map((v) => ({
    value: v,
    x: X(v),
    isStart: v === startVal,
    isCurrent: v === current,
  }));

  // ---- Arcs ----
  const arcs: NlArc[] = hops.map((h) => {
    const kind = hopKind(h);
    return { x1: X(h.from), x2: X(h.to), ctrlY: 2 * peakOf[kind] - axisY, kind };
  });

  const accepted: { box: NlTextBox['box']; minCenter: number }[] = [];
  const fits = (box: NlTextBox['box'], minCenter: number) =>
    box[0] >= 1 &&
    box[1] <= W - 1 &&
    accepted.every((a) => !collides(a.box, box, Math.max(minCenter, a.minCenter)));
  const take = (t: NlTextBox, minCenter: number) => {
    accepted.push({ box: t.box, minCenter });
    return t;
  };

  // ---- Tick labels: current first, then start, big landings, then thinned interior `±1` numbers ----
  const tickTexts: NlTextBox[] = [];
  const curX = X(current);
  const curBox = boxOf(String(current), curX, tickBaseline, curFont, 7);
  const currentText = take(
    { text: String(current), kind: 'current', x: curX, y: tickBaseline, fontSize: curFont, box: curBox },
    MIN_TICK_GAP,
  );
  const tryTick = (v: number) => {
    if (v === current) return;
    const x = X(v);
    const box = boxOf(String(v), x, tickBaseline, tickFont);
    if (fits(box, MIN_TICK_GAP)) {
      tickTexts.push(take({ text: String(v), kind: 'tick', x, y: tickBaseline, fontSize: tickFont, box }, MIN_TICK_GAP));
    }
  };
  tryTick(startVal);
  for (const h of hops) if (bigLandings.has(h.to)) tryTick(h.to);
  const labelled = new Set([current, ...tickTexts.map((t) => Number(t.text))]);
  for (const v of values) if (!labelled.has(v)) tryTick(v);
  tickTexts.sort((a, b) => a.x - b.x);

  // ---- Arc labels: runs of identical hops; crowded runs collapse into one `n × (d)` label ----
  const arcTexts: NlTextBox[] = [];
  const rowsFor = (kind: NlArc['kind']) =>
    kind === 'one' ? [oneBaseline, oneBaseline - arcFont - 5] : [bigBaseline, bigBaseline + arcFont + 5];
  const placeArc = (text: string, x: number, kind: NlArc['kind']): boolean => {
    for (const y of rowsFor(kind)) {
      const box = boxOf(text, x, y, arcFont);
      if (fits(box, MIN_ARC_GAP)) {
        arcTexts.push(take({ text, kind: 'arc', x, y, fontSize: arcFont, box }, MIN_ARC_GAP));
        return true;
      }
    }
    return false;
  };
  const runs: NumberLineHop[][] = [];
  for (const h of hops) {
    const last = runs[runs.length - 1];
    if (last && last[0].to - last[0].from === h.to - h.from && last[last.length - 1].to === h.from) last.push(h);
    else runs.push([h]);
  }
  // Big hops claim their rows first, then the small-hop runs.
  const ordered = [...runs].sort((a, b) => Number(hopKind(a[0]) === 'one') - Number(hopKind(b[0]) === 'one'));
  for (const run of ordered) {
    const kind = hopKind(run[0]);
    const label = run[0].label;
    const mids = run.map((h) => (X(h.from) + X(h.to)) / 2);
    const w = estimateTextWidth(label, arcFont);
    const selfFits =
      run.length === 1 ||
      mids.every((m, i) => i === 0 || Math.abs(m - mids[i - 1]) >= Math.max(MIN_ARC_GAP, w + MIN_EDGE_GAP));
    if (selfFits) {
      const snapshot = arcTexts.length;
      const acc = accepted.length;
      const all = mids.every((m) => placeArc(label, m, kind));
      if (all || run.length === 1) continue;
      // Some individual label was blocked: undo the partial run and summarise it instead.
      arcTexts.length = snapshot;
      accepted.length = acc;
    }
    const x1 = X(run[0].from);
    const x2 = X(run[run.length - 1].to);
    const summary = `${run.length} × (${label})`;
    const sw = estimateTextWidth(summary, arcFont);
    const cx = Math.min(W - sw / 2 - 2, Math.max(sw / 2 + 2, (x1 + x2) / 2));
    placeArc(summary, cx, kind);
  }

  const halfPillH = curFont * 0.5 + 5;
  return {
    width: W,
    height: H,
    axisY,
    points,
    arcs,
    texts: [...arcTexts, ...tickTexts, currentText],
    currentPill: {
      x: curX - curLabelW / 2,
      y: tickBaseline - curFont * 0.36 - halfPillH,
      w: curLabelW,
      h: halfPillH * 2,
    },
  };
}

const ARC_COLOR: Record<NlArc['kind'], string> = { ten: '#c084fc', friendly: '#f9a8d4', one: '#f472b6' };
const ARC_WIDTH: Record<NlArc['kind'], number> = { ten: 4, friendly: 3.5, one: 3 };

/** Renders the layout as an SVG whose viewBox equals its on-screen pixel box (1 unit = 1 px). */
export function renderNumberLineSvg(layout: NumberLineLayout): string {
  const { width: W, height: H, axisY } = layout;
  const start = layout.points.find((p) => p.isStart)?.value;
  const now = layout.points.find((p) => p.isCurrent)?.value;
  const arcs = layout.arcs
    .map(
      (a) =>
        `<path d="M ${a.x1.toFixed(1)} ${axisY} Q ${((a.x1 + a.x2) / 2).toFixed(1)} ${a.ctrlY} ${a.x2.toFixed(1)} ${axisY}" fill="none" stroke="${ARC_COLOR[a.kind]}" stroke-width="${ARC_WIDTH[a.kind]}" stroke-linecap="round" data-arc="${a.kind}" />`,
    )
    .join('');
  const dots = layout.points
    .filter((p) => !p.isCurrent)
    .map(
      (p) =>
        `<circle cx="${p.x.toFixed(1)}" cy="${axisY}" r="${p.isStart ? 5 : 3.5}" fill="${p.isStart ? '#e9d5ff' : '#a855f7'}" />`,
    )
    .join('');
  const cur = layout.points.find((p) => p.isCurrent);
  const curMark = cur
    ? `<line x1="${cur.x.toFixed(1)}" y1="${axisY - 9}" x2="${cur.x.toFixed(1)}" y2="${axisY + 9}" stroke="#fbbf24" stroke-width="4" stroke-linecap="round" /><circle cx="${cur.x.toFixed(1)}" cy="${axisY}" r="6.5" fill="#fbbf24" />`
    : '';
  const pill = layout.currentPill
    ? `<rect class="nl-current-pill" x="${layout.currentPill.x.toFixed(1)}" y="${layout.currentPill.y.toFixed(1)}" width="${layout.currentPill.w.toFixed(1)}" height="${layout.currentPill.h.toFixed(1)}" rx="${(layout.currentPill.h / 2).toFixed(1)}" fill="rgba(14,9,34,0.92)" stroke="#fbbf24" stroke-width="1.5" />`
    : '';
  const texts = layout.texts
    .map((t) => {
      const cls = t.kind === 'current' ? 'nl-current' : t.kind === 'arc' ? 'nl-arc-label' : 'nl-tick-label';
      const fill = t.kind === 'current' ? '#fde68a' : t.kind === 'arc' ? '#fbcfe8' : '#f8f7ff';
      const weight = t.kind === 'current' ? 900 : 800;
      const text = `<text class="${cls}" x="${t.x.toFixed(1)}" y="${t.y.toFixed(1)}" text-anchor="middle" font-size="${t.fontSize}" font-weight="${weight}" fill="${fill}">${t.text}</text>`;
      return t.kind === 'current' ? `${pill}${text}` : text;
    })
    .join('');
  return `
    <svg class="number-line-svg" viewBox="0 0 ${W} ${H}" width="100%" height="${H}" preserveAspectRatio="xMidYMid meet" role="img" aria-label="Number line: started on ${start}, now on ${now}">
      <line x1="10" y1="${axisY}" x2="${W - 10}" y2="${axisY}" stroke="rgba(216,180,254,0.6)" stroke-width="3" stroke-linecap="round" />
      <polygon points="4,${axisY} 15,${axisY - 6} 15,${axisY + 6}" fill="rgba(216,180,254,0.6)" />
      <polygon points="${W - 4},${axisY} ${W - 15},${axisY - 6} ${W - 15},${axisY + 6}" fill="rgba(216,180,254,0.6)" />
      ${arcs}
      ${dots}
      ${curMark}
      ${texts}
    </svg>
  `;
}
