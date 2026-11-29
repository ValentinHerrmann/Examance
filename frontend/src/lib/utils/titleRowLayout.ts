/** Whether a card title shares its row with nowrap pills (issue #358): beside a one-line title the pills wrap freely; a wrapped title (at most 3 lines) takes pills on no more lines than itself; otherwise both get their own rows. The layout with the fewest rows wins. */

export const MAX_TITLE_LINES = 3;
/** Below this width a title reads as squeezed even if it fits the line rule. */
export const MIN_TITLE_WIDTH = 128;

export type TitleRowPlan = { stacked: true } | { stacked: false; pillWidth: number };

/** Greedy line count of nowrap items placed left to right in `maxWidth`. */
export function packLines(widths: readonly number[], gap: number, maxWidth: number): number {
  let lines = 0;
  let used = 0;
  for (const w of widths) {
    if (lines === 0 || used + gap + w > maxWidth) {
      lines++;
      used = w;
    } else {
      used += gap + w;
    }
  }
  return lines;
}

/** Narrowest whole-pixel width that packs the items into at most `lines` lines. */
export function minPackWidth(widths: readonly number[], gap: number, lines: number): number {
  let lo = Math.ceil(Math.max(0, ...widths));
  let hi = Math.ceil(widths.reduce((sum, w) => sum + w, 0) + gap * Math.max(0, widths.length - 1));
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (packLines(widths, gap, mid) <= lines) hi = mid;
    else lo = mid + 1;
  }
  return hi;
}

export interface TitleRowInput {
  /** Width of the whole row. */
  rowWidth: number;
  /** Width of what follows the pills (actions plus their gap); 0 without actions. */
  sideWidth: number;
  /** Space between the title and the pills. */
  gap: number;
  pillGap: number;
  pillWidths: readonly number[];
  /** The title's natural one-line width. */
  titleWidth: number;
  /** Lines the title takes at a given width. */
  titleLines: (width: number) => number;
}

type Candidate = { rows: number; title: number; plan: TitleRowPlan };

/** Picks the layout with the fewest rows (ties: side by side, then fewer title lines). */
export function planTitleRow({ rowWidth, sideWidth, gap, pillGap, pillWidths, titleWidth, titleLines }: TitleRowInput): TitleRowPlan {
  if (pillWidths.length === 0) return { stacked: false, pillWidth: 0 };
  const widest = Math.max(...pillWidths);
  const candidates: Candidate[] = [];
  // One-line title: the pills take all the room after it and wrap freely.
  const oneLine = Math.ceil(titleWidth) + 1;
  const rest = Math.floor(rowWidth - sideWidth - gap - oneLine);
  if (rest >= widest) candidates.push({ rows: packLines(pillWidths, pillGap, rest), title: 1, plan: { stacked: false, pillWidth: rest } });
  // Wrapped title: at most 3 lines, and the pills on no more lines than the title.
  for (let k = 1; k <= Math.min(MAX_TITLE_LINES, pillWidths.length); k++) {
    const pillWidth = minPackWidth(pillWidths, pillGap, k) + 1;
    const width = rowWidth - pillWidth - sideWidth - gap;
    if (width < MIN_TITLE_WIDTH) continue;
    const title = titleLines(width);
    const pills = packLines(pillWidths, pillGap, pillWidth);
    if (title > MAX_TITLE_LINES || pills > title) continue;
    candidates.push({ rows: Math.max(title, pills), title, plan: { stacked: false, pillWidth } });
  }
  const stackedTitle = titleLines(rowWidth);
  const stacked: Candidate = { rows: stackedTitle + packLines(pillWidths, pillGap, Math.max(widest, rowWidth - sideWidth)), title: stackedTitle, plan: { stacked: true } };
  // The best side-by-side layout (ties: fewer title lines) beats stacking unless stacking needs fewer rows.
  const best = candidates.reduce<Candidate | null>((a, b) => (!a || b.rows < a.rows || (b.rows === a.rows && b.title < a.title) ? b : a), null);
  return best && best.rows <= stacked.rows ? best.plan : stacked.plan;
}

let ctx: CanvasRenderingContext2D | null = null;

/** Width of `text` on one line in `font`. */
export function textWidth(text: string, font: string): number {
  ctx ??= document.createElement("canvas").getContext("2d");
  if (!ctx) return Number.POSITIVE_INFINITY;
  ctx.font = font;
  return ctx.measureText(text.trim().replace(/\s+/g, " ")).width;
}

/** Lines `text` wraps to at `width` in `font` (word wrap; a word wider than the line breaks anywhere, like `wrap-anywhere`). */
export function textLines(text: string, font: string, width: number): number {
  ctx ??= document.createElement("canvas").getContext("2d");
  if (!ctx || width <= 0) return Number.POSITIVE_INFINITY;
  ctx.font = font;
  const space = ctx.measureText(" ").width;
  let lines = 1;
  let used = 0;
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const w = ctx.measureText(word).width;
    if (used > 0 && used + space + w <= width) {
      used += space + w;
      continue;
    }
    if (used > 0) lines++;
    if (w > width) {
      lines += Math.ceil(w / width) - 1;
      used = w % width;
    } else {
      used = w;
    }
  }
  return lines;
}
