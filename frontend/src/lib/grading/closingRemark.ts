/** The closing remark of a submission (issue #361): one line of text one line below the printed score table, ending flush with its right edge, written by the teacher or suggested by an AI agent. Pure; shared by the grading view, the graded PDF and the connector. */
import type { OmrPageTemplate } from '#lib/db/schema';
import { translate } from '#lib/i18n';
import { isAgentStroke, isUnconfirmedAgentStroke } from './agentSuggestions';
import type { VectorStroke } from './gradingStore';
import { bubbleBBoxInImage, type Homography } from './omrRegistration';
import { HAND_ADVANCE, REMARK_MAX, TEXT_MARK_SIZES } from './strokeGeometry';

export { REMARK_MAX };

export interface RemarkAnchor {
  page: number;
  x: number;
  y: number;
  fontPx: number;
}

/** Strip along the page edges a remark keeps clear of (page fractions). */
const EDGE = 0.04;
const round1 = (v: number) => Math.round(v * 10) / 10;
const TABLE_BOXES = new Set(['cell', 'sum', 'grade']);
/** Raster scale of stroke pixels (pdf.js scale 2), the scale the score boxes are aligned at. */
const SCAN_SCALE = 2;
/** Baseline below the table's lower edge and the descent below the baseline, in font sizes (the hand font's descenders reach about 0.3). */
const BASELINE = 0.9;
const DESCENT = 0.3;
/** Strip above the page's lower edge the remark keeps clear of, so a scan or print crop never cuts it (page fraction). */
const FOOT = 0.012;
/** The smallest font: the normal text size shrunk by at most a quarter (owner), so the remark stays readable. */
const MIN_PX = Math.ceil(0.75 * TEXT_MARK_SIZES.normal);
/** A score box is its cell's content, `\tabcolsep` (6 pt) inside the printed border on either side. */
const CELL_PAD_PT = 6;

type Box = { left: number; right: number; bottom: number };

/** The printed score table (cell, Σ and grade boxes) in stroke pixels of its page, through the scan's alignment when known; null when the layout has none. */
function scoreTable(
  template: readonly OmrPageTemplate[],
  pages: readonly { width: number; height: number }[],
  align?: (page: number) => Homography | null | undefined
): { page: number; size: { width: number; height: number }; box: Box } | null {
  for (const [index, page] of template.entries()) {
    const boxes = (page.scoreBoxes ?? []).filter((b) => TABLE_BOXES.has(b.box));
    const size = pages[index];
    if (boxes.length === 0 || !size) continue;
    const H = align?.(index + 1);
    const rects = boxes.map(({ rect }) => {
      const cell: [number, number, number, number] = [rect[0] - CELL_PAD_PT, rect[1], rect[2] + CELL_PAD_PT, rect[3]];
      if (H) return bubbleBBoxInImage(H, cell, SCAN_SCALE, page.pageHeightPt);
      const fx = size.width / page.pageWidthPt;
      const fy = size.height / page.pageHeightPt;
      return { minX: cell[0] * fx, maxX: cell[2] * fx, maxY: (page.pageHeightPt - cell[1]) * fy };
    });
    const box = { left: Math.min(...rects.map((r) => r.minX)), right: Math.max(...rects.map((r) => r.maxX)), bottom: Math.max(...rects.map((r) => r.maxY)) };
    return { page: index + 1, size, box };
  }
  return null;
}

/** Where the remark goes, in stroke pixels: `x` is where its text ends (it is drawn right-aligned), flush with the score table's right edge, its baseline one line below the table; the font shrinks to the table's width and to the room left above the page's foot strip, never below `MIN_PX` (three quarters of the normal size); it never moves up into the table. Without a known table, the bottom right of page 1. `align` maps a page to the scan's alignment (the grading view knows it; the connector does not). */
export function remarkAnchor(
  template: readonly OmrPageTemplate[] | null | undefined,
  pages: readonly { width: number; height: number }[],
  text: string,
  align?: (page: number) => Homography | null | undefined
): RemarkAnchor {
  const chars = Math.max(1, [...text].length);
  const table = template ? scoreTable(template, pages, align) : null;
  const fit = (room: number, width: number) => Math.round(Math.max(MIN_PX, Math.min(TEXT_MARK_SIZES.normal, room, width / (HAND_ADVANCE * chars))));
  if (!table) {
    const first = pages[0] ?? { width: 1190, height: 1684 };
    const fontPx = fit(Infinity, (1 - 2 * EDGE) * first.width);
    return { page: 1, x: round1((1 - EDGE) * first.width), y: round1((1 - EDGE) * first.height), fontPx };
  }
  const { size, box } = table;
  const floor = (1 - FOOT) * size.height;
  const fontPx = fit((floor - box.bottom) / (BASELINE + DESCENT), box.right - box.left);
  // Never up into the table: when the room is short even at the smallest font, the foot strip gives way.
  const y = box.bottom + BASELINE * fontPx;
  return { page: table.page, x: round1(box.right), y: round1(y), fontPx };
}

export const isRemark = (s: Pick<VectorStroke, 'tool' | 'remark'>): boolean => s.tool === 'text' && !!s.remark;

export function findRemark<T extends VectorStroke>(strokes: readonly T[]): T | undefined {
  return strokes.find(isRemark);
}

/** The layer with `text` as its remark (the old one replaced; empty text removes it); `by` marks an AI suggestion. Same array when nothing changes. */
export function setRemark(strokes: VectorStroke[], text: string, anchor: RemarkAnchor, by?: { source: 'agent'; id: string }): VectorStroke[] {
  const words = text.replaceAll(/\s+/g, ' ').trim().slice(0, REMARK_MAX);
  const old = findRemark(strokes);
  if (!old && !words) return strokes;
  if (old && old.text === words && isAgentStroke(old) === !!by) return strokes;
  const rest = strokes.filter((s) => !isRemark(s));
  if (!words) return rest;
  const remark: VectorStroke = {
    tool: 'text',
    remark: true,
    text: words,
    fontPx: anchor.fontPx,
    points: [{ x: anchor.x, y: anchor.y }],
    pageNumber: anchor.page,
    color: '#ef4444',
    ...(by ? { source: by.source, id: by.id } : {}),
  };
  return [...rest, remark];
}

/** The teacher confirms an AI remark: it then counts as theirs and leaves the grade page with the PDF (same array when there is none open). */
export function confirmRemark(strokes: VectorStroke[], at: string): VectorStroke[] {
  const open = findRemark(strokes);
  if (!open || !isUnconfirmedAgentStroke(open)) return strokes;
  return strokes.map((s) => (s === open ? { ...s, confirmedAt: at } : s));
}

export const hasOpenAgentRemark = (strokes: readonly VectorStroke[]): boolean => strokes.some((s) => isRemark(s) && isUnconfirmedAgentStroke(s));

/** The graded PDF's gate: an AI remark the teacher has not confirmed must not silently drop out of a released PDF. */
export function assertNoOpenAgentRemark(strokes: readonly VectorStroke[], studentName?: string | null): void {
  if (hasOpenAgentRemark(strokes)) throw new Error(translate('grading.remark.releaseBlocked', { name: studentName ? ` (${studentName})` : '' }));
}
