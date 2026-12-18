import type { OmrDetectionParams } from './omrSettings';
import { baseBubbleState, doubtReasons, provisionalFor, solidOutcome, type OmrBubbleClassification, type PixelBox } from './omrShape';

// The v2 detector (fill ratio inside the inset box, ring fill, cell fills); v4 in omrShape.ts is the default, v2 stays as the cross-check the worker runs beside it.

// ---------------------------------------------------------------------------------------------
// v2
// ---------------------------------------------------------------------------------------------

export interface OmrV2Features {
  minCellFill: number;
  cellEvenness: number;
  ringFill: number;
  spillExcess?: number;
  inkContrast: number;
}

/** Integer rect of `bbox` shrunk by `inset` of its size on each side, clamped. */
function insetRect(bbox: PixelBox, inset: number, width: number, height: number) {
  const ix = (bbox.maxX - bbox.minX) * inset;
  const iy = (bbox.maxY - bbox.minY) * inset;
  return {
    x0: Math.max(0, Math.round(bbox.minX + ix)),
    x1: Math.min(width, Math.round(bbox.maxX - ix)),
    y0: Math.max(0, Math.round(bbox.minY + iy)),
    y1: Math.min(height, Math.round(bbox.maxY - iy)),
  };
}

/** Dark share of `dark` over `[x0, x1) × [y0, y1)`. */
function darkFraction(dark: Uint8Array, width: number, x0: number, x1: number, y0: number, y1: number): number {
  let d = 0;
  let n = 0;
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      n++;
      if (dark[y * width + x]) d++;
    }
  }
  return n > 0 ? d / n : 0;
}

/** v2: dark fraction inside the inset box on the global-Otsu `dark` map. */
export function sampleFillRatio(
  dark: Uint8Array,
  width: number,
  height: number,
  bbox: PixelBox,
  inset: number
): number {
  const { x0, x1, y0, y1 } = insetRect(bbox, inset, width, height);
  return darkFraction(dark, width, x0, x1, y0, y1);
}

/** v2: dark fraction of each cell of a 3×3 grid over the inset box, row-major. */
export function cellFills(
  dark: Uint8Array,
  width: number,
  height: number,
  bbox: PixelBox,
  inset: number
): number[] {
  const { x0, x1, y0, y1 } = insetRect(bbox, inset, width, height);
  const fills: number[] = [];
  for (let cy = 0; cy < 3; cy++) {
    const ya = y0 + Math.round(((y1 - y0) * cy) / 3);
    const yb = y0 + Math.round(((y1 - y0) * (cy + 1)) / 3);
    for (let cx = 0; cx < 3; cx++) {
      const xa = x0 + Math.round(((x1 - x0) * cx) / 3);
      const xb = x0 + Math.round(((x1 - x0) * (cx + 1)) / 3);
      fills.push(darkFraction(dark, width, xa, xb, ya, yb));
    }
  }
  return fills;
}

/** v2: dark fraction of the band +10 %…+`ringFraction` around the box, redo zone excluded. */
export function ringFill(
  dark: Uint8Array,
  width: number,
  height: number,
  bbox: PixelBox,
  ringFraction: number,
  exclude?: PixelBox
): number {
  const w = bbox.maxX - bbox.minX;
  const h = bbox.maxY - bbox.minY;
  const outer = insetRect(bbox, -ringFraction, width, height);
  const hole = { x0: bbox.minX - w * 0.1, x1: bbox.maxX + w * 0.1, y0: bbox.minY - h * 0.1, y1: bbox.maxY + h * 0.1 };
  let n = 0;
  let d = 0;
  for (let y = outer.y0; y < outer.y1; y++) {
    for (let x = outer.x0; x < outer.x1; x++) {
      if (x >= hole.x0 && x < hole.x1 && y >= hole.y0 && y < hole.y1) continue;
      if (exclude && x >= exclude.minX && x < exclude.maxX && y >= exclude.minY && y < exclude.maxY) continue;
      n++;
      if (dark[y * width + x]) d++;
    }
  }
  return n > 0 ? d / n : 0;
}

/** v2: ink darkness in the inset box between the Otsu threshold (0) and print black (1). */
export function inkContrast(
  { gray, dark, width, height }: { gray: Uint8ClampedArray; dark: Uint8Array; width: number; height: number },
  bbox: PixelBox,
  inset: number,
  threshold: number,
  blackRef: number
): number {
  const { x0, x1, y0, y1 } = insetRect(bbox, inset, width, height);
  let n = 0;
  let sum = 0;
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const i = y * width + x;
      if (dark[i]) {
        n++;
        sum += gray[i];
      }
    }
  }
  const span = threshold - blackRef;
  if (n === 0 || span <= 0) return 1;
  return Math.max(0, Math.min(1, (threshold - sum / n) / span));
}

/** v2 decision: fill-ratio base plus solid/spill/faint; ambiguous reads provisionally by fill. */
export function classifyV2(
  input: { fill: number; redoRatio: number | undefined; features?: OmrV2Features },
  p: OmrDetectionParams
): OmrBubbleClassification {
  const { fill, redoRatio } = input;
  const base = baseBubbleState(fill, redoRatio, p);
  const fillCloser = fill >= (p.ambiguousLow + p.markedHigh) / 2;
  const f = input.features;
  const plain = (): OmrBubbleClassification =>
    base === 'ambiguous' ? { state: base, reasons: [], provisional: fillCloser } : { state: base, reasons: [] };

  if (!p.shapeAnalysis || !f || base === 'blank' || base === 'undone' || base === 'redone') return plain();

  if (fill >= p.solidFillMin && f.minCellFill >= p.solidCellMin && f.cellEvenness >= p.solidEvennessMin) {
    return solidOutcome(redoRatio, p);
  }
  if (base !== 'marked') return plain();

  const reasons = doubtReasons(f, p);
  if (reasons.length === 0) return plain();
  return { state: 'ambiguous', reasons, provisional: provisionalFor(reasons, f.inkContrast, p) };
}
