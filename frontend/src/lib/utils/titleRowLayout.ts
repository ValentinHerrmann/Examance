/** Whether a card title shares its row with nowrap pills (issue #358): the title wraps to at most 3 lines and the pills to no more lines than the title, else both get their own rows. */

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
  /** Gap between the title and the pills, and between pills. */
  gap: number;
  pillGap: number;
  pillWidths: readonly number[];
  /** Lines the title takes at a given width. */
  titleLines: (width: number) => number;
}

/** Picks the side-by-side split with the fewest rows (ties: fewer title lines), or stacks when none keeps the rules. */
export function planTitleRow({ rowWidth, sideWidth, gap, pillGap, pillWidths, titleLines }: TitleRowInput): TitleRowPlan {
  if (pillWidths.length === 0) return { stacked: false, pillWidth: 0 };
  let best: { rows: number; title: number; pillWidth: number } | null = null;
  for (let k = 1; k <= Math.min(MAX_TITLE_LINES, pillWidths.length); k++) {
    const pillWidth = minPackWidth(pillWidths, pillGap, k) + 1;
    const titleWidth = rowWidth - pillWidth - sideWidth - gap;
    if (titleWidth < MIN_TITLE_WIDTH) continue;
    const title = titleLines(titleWidth);
    const pills = packLines(pillWidths, pillGap, pillWidth);
    if (title > MAX_TITLE_LINES || pills > title) continue;
    const rows = Math.max(title, pills);
    if (!best || rows < best.rows || (rows === best.rows && title < best.title)) best = { rows, title, pillWidth };
  }
  return best ? { stacked: false, pillWidth: best.pillWidth } : { stacked: true };
}

let ctx: CanvasRenderingContext2D | null = null;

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
