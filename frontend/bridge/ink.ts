/** The connector's ink check (issue #361, docs/dev/agent_bridge.md): which new marks touch the student's writing on the rendered scan, and the nearest spot on clear paper. Pure; the pixels come from `raster.ts`. */
import { markBox } from '#lib/grading/strokeGeometry';
import type { VectorStroke } from '#lib/grading/gradingStore';
import { EDGE, PX_PER_MM, type FracRect, type PageLayout } from './layout';
import type { PagePixels } from './marks';
import type { Raster } from './raster';

/** Ink-map pixels per stroke pixel: about 4.25 px per mm, enough for pen strokes. */
export const INK_SCALE = 0.75;
/** Clear paper a mark keeps around itself; an underline sits closer, just below its words. */
const MARGIN_MM = 1;
const LINE_MARGIN_MM = 0.5;
/** Ink pixels under a mark (with its margin) from which it counts as touching the writing; below is scanner noise. */
const MIN_INK = 6;
/** Straight dark runs at least this long are printed rules and box edges, not handwriting. */
const RULE_MM = 12;
/** Ink-map pixels beside a run checked for ink: printed rules are thinner than this, filled writing is not. */
const RULE_THICK = 4;
/** How far the search for a clear spot goes. */
const SEARCH_MM = 15;
/** Room around printed text when it is cleared, after the layout was aligned to the scan. */
const PRINT_PAD_MM = 1;
/** How far the layout is searched around its position for the best fit with the printed text on the scan (a skewed or shifted scan is a few mm off). */
const ALIGN_MM = 4;
/** Half the drawn width of a line or pen mark, in stroke pixels. */
const LINE_HALF_WIDTH = 2;

type Box = { left: number; right: number; top: number; bottom: number };

export interface InkMap {
  width: number;
  height: number;
  mask: Uint8Array;
  /** Summed-area table of the mask, (width + 1) × (height + 1). */
  sum: Uint32Array;
}

/** Handwriting, not paper: dark (pencil included) or clearly coloured; the light grey of answer boxes is neither. */
export function isInk(r: number, g: number, b: number): boolean {
  const lum = 0.299 * r + 0.587 * g + 0.114 * b;
  return lum < 165 || (Math.max(r, g, b) - Math.min(r, g, b) >= 50 && lum < 235);
}

/** Clears every thin horizontal and vertical run of ink at least `run` pixels long; a run with ink `RULE_THICK` pixels to both sides is part of a wider area (writing, a scribble) and stays. */
function dropRules(mask: Uint8Array, width: number, height: number, run: number): void {
  const rules: number[] = [];
  const scan = (count: number, length: number, at: (i: number, j: number) => number) => {
    const inkAt = (i: number, j: number) => i >= 0 && i < count && mask[at(i, j)] === 1;
    const thin = (i: number, from: number, to: number) => {
      let wide = 0;
      for (let k = from; k < to; k++) if (inkAt(i - RULE_THICK, k) || inkAt(i + RULE_THICK, k)) wide++;
      return wide < (to - from) / 2;
    };
    for (let i = 0; i < count; i++) {
      let start = -1;
      for (let j = 0; j <= length; j++) {
        const on = j < length && mask[at(i, j)] === 1;
        if (on && start < 0) start = j;
        if (!on && start >= 0) {
          if (j - start >= run && thin(i, start, j)) for (let k = start; k < j; k++) rules.push(at(i, k));
          start = -1;
        }
      }
    }
  };
  scan(height, width, (y, x) => y * width + x);
  scan(width, height, (x, y) => y * width + x);
  for (const i of rules) mask[i] = 0;
}

function summed(mask: Uint8Array, width: number, height: number): Uint32Array {
  const sum = new Uint32Array((width + 1) * (height + 1));
  for (let y = 0; y < height; y++) {
    let row = 0;
    for (let x = 0; x < width; x++) {
      row += mask[y * width + x];
      sum[(y + 1) * (width + 1) + x + 1] = sum[y * (width + 1) + x + 1] + row;
    }
  }
  return sum;
}

function sumIn(sum: Uint32Array, width: number, height: number, r: Box): number {
  const x0 = Math.max(0, Math.min(width, Math.floor(r.left)));
  const x1 = Math.max(0, Math.min(width, Math.ceil(r.right)));
  const y0 = Math.max(0, Math.min(height, Math.floor(r.top)));
  const y1 = Math.max(0, Math.min(height, Math.ceil(r.bottom)));
  if (x1 <= x0 || y1 <= y0) return 0;
  const w = width + 1;
  return sum[y1 * w + x1] - sum[y0 * w + x1] - sum[y1 * w + x0] + sum[y0 * w + x0];
}

/** The shift (ink-map pixels) that puts the most ink into the printed rects: the layout aligned to the scan, which the scan reader measures only on pages with MC boxes. */
function printShift(sum: Uint32Array, width: number, height: number, rects: readonly Box[]): { dx: number; dy: number } {
  const reach = Math.round(ALIGN_MM * PX_PER_MM * INK_SCALE);
  let best = { dx: 0, dy: 0, ink: rects.reduce((n, r) => n + sumIn(sum, width, height, r), 0) };
  for (let dy = -reach; dy <= reach; dy++)
    for (let dx = -reach; dx <= reach; dx++) {
      const ink = rects.reduce((n, r) => n + sumIn(sum, width, height, { left: r.left + dx, right: r.right + dx, top: r.top + dy, bottom: r.bottom + dy }), 0);
      if (ink > best.ink) best = { dx, dy, ink };
    }
  return best;
}

/** The ink of a rendered page: the `clear` rects (printed text, score boxes, corner marks; ink-map pixels) aligned to the printed matter on the scan and emptied, printed rules dropped. */
export function inkMap(raster: Raster, clear: readonly Box[]): InkMap {
  const { width, height, rgba } = raster;
  const mask = new Uint8Array(width * height);
  for (let i = 0; i < mask.length; i++) mask[i] = isInk(rgba[4 * i], rgba[4 * i + 1], rgba[4 * i + 2]) ? 1 : 0;
  const { dx, dy } = clear.length ? printShift(summed(mask, width, height), width, height, clear) : { dx: 0, dy: 0 };
  dropRules(mask, width, height, Math.round(RULE_MM * PX_PER_MM * INK_SCALE));
  const pad = PRINT_PAD_MM * PX_PER_MM * INK_SCALE;
  for (const r of clear) {
    const [x0, x1] = [Math.max(0, Math.floor(r.left + dx - pad)), Math.min(width, Math.ceil(r.right + dx + pad))];
    for (let y = Math.max(0, Math.floor(r.top + dy - pad)); y < Math.min(height, Math.ceil(r.bottom + dy + pad)); y++) mask.fill(0, y * width + x0, y * width + Math.max(x0, x1));
  }
  return { width, height, mask, sum: summed(mask, width, height) };
}

/** The rects of a page's layout to empty before the check, in ink-map pixels: printed text and code, and every obstacle that is not an answer box. */
export function clearRects(layout: PageLayout, page: number, size: PagePixels): Box[] {
  const boxes = layout.fields.filter((f) => f.page === page && f.type === 'box');
  const same = (a: FracRect, b: FracRect) => a.left === b.left && a.right === b.right && a.top === b.top && a.bottom === b.bottom;
  const w = size.width * INK_SCALE;
  const h = size.height * INK_SCALE;
  const rects = [...layout.printed.filter((p) => p.page === page), ...layout.obstacles.filter((o) => o.page === page && !boxes.some((b) => same(b, o)))];
  return rects.map((r) => ({ left: r.left * w, right: r.right * w, top: r.top * h, bottom: r.bottom * h }));
}

/** Ink pixels in a box given in stroke pixels. */
function inkInBox(map: InkMap, box: Box): number {
  return sumIn(map.sum, map.width, map.height, { left: box.left * INK_SCALE, right: box.right * INK_SCALE, top: box.top * INK_SCALE, bottom: box.bottom * INK_SCALE });
}

/** Whether the student wrote within `mm` of a mark: a mark beside writing outside the answer fields (OBE beside extra work) is where it belongs. */
export function writingNear(map: InkMap, stroke: VectorStroke, mm: number): boolean {
  const box = markBox(stroke);
  return !!box && inkInBox(map, grow(box, mm * PX_PER_MM)) >= MIN_INK;
}

/** Ink pixels within `reach` stroke pixels of a polyline. */
function inkNearPath(map: InkMap, points: readonly { x: number; y: number }[], reach: number): number {
  const r = reach * INK_SCALE;
  const pts = points.map((p) => ({ x: p.x * INK_SCALE, y: p.y * INK_SCALE }));
  const segments = pts.length === 1 ? [[pts[0], pts[0]]] : pts.slice(1).map((p, i) => [pts[i], p]);
  const seen = new Set<number>();
  for (const [a, b] of segments) {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len2 = dx * dx + dy * dy;
    for (let y = Math.max(0, Math.floor(Math.min(a.y, b.y) - r)); y < Math.min(map.height, Math.ceil(Math.max(a.y, b.y) + r)); y++) {
      for (let x = Math.max(0, Math.floor(Math.min(a.x, b.x) - r)); x < Math.min(map.width, Math.ceil(Math.max(a.x, b.x) + r)); x++) {
        const i = y * map.width + x;
        if (!map.mask[i] || seen.has(i)) continue;
        const t = len2 ? Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / len2)) : 0;
        if (Math.hypot(x - a.x - t * dx, y - a.y - t * dy) <= r) seen.add(i);
      }
    }
  }
  return seen.size;
}

const isPath = (s: VectorStroke) => s.tool === 'line' || s.tool === 'pen';
const grow = (b: Box, by: number): Box => ({ left: b.left - by, right: b.right + by, top: b.top - by, bottom: b.bottom + by });
const shift = (b: Box, dx: number, dy: number): Box => ({ left: b.left + dx, right: b.right + dx, top: b.top + dy, bottom: b.bottom + dy });

/** Offsets (stroke pixels) to try, nearest first: any direction for stamps and text, only up and down for lines (an underline stays under its words). */
function offsets(vertical: boolean): { dx: number; dy: number }[] {
  const step = PX_PER_MM;
  const n = SEARCH_MM;
  const out: { dx: number; dy: number }[] = [];
  for (let j = -n; j <= n; j++) for (let i = vertical ? 0 : -n; i <= (vertical ? 0 : n); i++) if (i || j) out.push({ dx: i * step, dy: j * step });
  const near = (a: { dx: number; dy: number }, b: { dx: number; dy: number }) => Math.hypot(a.dx, a.dy) - Math.hypot(b.dx, b.dy);
  // A line tries every spot below first: above its words it would no longer underline them.
  return vertical ? [...out.filter((o) => o.dy > 0).sort(near), ...out.filter((o) => o.dy < 0).sort(near)] : out.sort(near);
}

export interface InkWarning {
  mark_index: number;
  overlaps: 'writing';
  /** The new anchor (stamps, text) or the new points (line, pen), as page fractions. */
  suggestion?: { x: number; y: number } | { points: { x: number; y: number }[] };
}

const round3 = (v: number) => Math.round(v * 1000) / 1000;

/** Warnings for new marks that touch the writing on their page's ink map, each with the nearest clear spot off printed text; `strokes[i]` is mark i. */
export function inkWarnings(strokes: readonly VectorStroke[], pages: readonly PagePixels[], maps: ReadonlyMap<number, InkMap>, layout: PageLayout): InkWarning[] {
  const margin = MARGIN_MM * PX_PER_MM;
  const warnings: InkWarning[] = [];
  strokes.forEach((stroke, index) => {
    const page = stroke.pageNumber ?? 1;
    const map = maps.get(page);
    const size = pages[page - 1];
    const box = markBox(stroke);
    if (!map || !size || !box || stroke.remark) return;
    const ink = (dx: number, dy: number) =>
      isPath(stroke) ? inkNearPath(map, stroke.points.map((p) => ({ x: p.x + dx, y: p.y + dy })), LINE_HALF_WIDTH + LINE_MARGIN_MM * PX_PER_MM) : inkInBox(map, shift(grow(box, margin), dx, dy));
    if (ink(0, 0) < MIN_INK) return;
    const px = (r: FracRect): Box => ({ left: r.left * size.width, right: r.right * size.width, top: r.top * size.height, bottom: r.bottom * size.height });
    const answerBoxes = layout.fields.filter((f) => f.page === page && f.type === 'box');
    const isAnswerBox = (o: FracRect) => answerBoxes.some((f) => f.left === o.left && f.right === o.right && f.top === o.top && f.bottom === o.bottom);
    // Printed text, score and MC boxes, corner marks and the other new marks; an answer box is where marks belong.
    const blocked = [
      ...layout.obstacles.filter((o) => o.page === page && !isAnswerBox(o)).map(px),
      ...strokes.flatMap((s, i) => (i !== index && (s.pageNumber ?? 1) === page ? [markBox(s)] : [])).filter((b): b is Box => !!b),
    ];
    const fits = (b: Box) =>
      b.left >= EDGE * size.width && b.right <= (1 - EDGE) * size.width && b.top >= EDGE * size.height && b.bottom <= (1 - EDGE) * size.height && !blocked.some((p) => b.left < p.right && p.left < b.right && b.top < p.bottom && p.top < b.bottom);
    const spot = offsets(isPath(stroke)).find(({ dx, dy }) => fits(shift(box, dx, dy)) && ink(dx, dy) < MIN_INK);
    const frac = (p: { x: number; y: number }) => ({ x: round3(p.x / size.width), y: round3(p.y / size.height) });
    const moved = spot && stroke.points.map((p) => frac({ x: p.x + spot.dx, y: p.y + spot.dy }));
    warnings.push({ mark_index: index, overlaps: 'writing', ...(moved ? { suggestion: isPath(stroke) ? { points: moved } : moved[0] } : {}) });
  });
  return warnings;
}
