/** The closing remark of a submission (issue #361): one line of text one line below the printed score table, written by the teacher or suggested by an AI agent. Pure; shared by the grading view, the graded PDF and the connector. */
import type { OmrPageTemplate } from '#lib/db/schema';
import { translate } from '#lib/i18n';
import { isAgentStroke, isUnconfirmedAgentStroke } from './agentSuggestions';
import type { VectorStroke } from './gradingStore';
import { HAND_ADVANCE, REMARK_MAX, TEXT_LINE_HEIGHT, TEXT_MARK_SIZES } from './strokeGeometry';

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

/** The printed score table (cell, Σ and grade boxes) as page fractions of its page; null when the layout has none. */
function scoreTable(template: readonly OmrPageTemplate[]): { index: number; left: number; right: number; bottom: number } | null {
  for (const [index, page] of template.entries()) {
    const boxes = (page.scoreBoxes ?? []).filter((b) => TABLE_BOXES.has(b.box));
    if (boxes.length === 0) continue;
    const xs = boxes.flatMap((b) => [b.rect[0], b.rect[2]]);
    const ys = boxes.flatMap((b) => [b.rect[1], b.rect[3]]);
    return { index, left: Math.min(...xs) / page.pageWidthPt, right: Math.max(...xs) / page.pageWidthPt, bottom: 1 - Math.min(...ys) / page.pageHeightPt };
  }
  return null;
}

/** Where the remark goes, in stroke pixels of the scan's pages: one line below the score table, left-aligned with it, the font shrunk (not below the small size) to the table's width; without a known table, the bottom margin of page 1. */
export function remarkAnchor(template: readonly OmrPageTemplate[] | null | undefined, pages: readonly { width: number; height: number }[], text: string): RemarkAnchor {
  const chars = Math.max(1, [...text].length);
  const table = template ? scoreTable(template) : null;
  const size = table ? pages[table.index] : undefined;
  if (!table || !size) {
    const first = pages[0] ?? { width: 1190, height: 1684 };
    const room = (1 - 2 * EDGE - 0.04) * first.width;
    const fontPx = Math.max(TEXT_MARK_SIZES.small, Math.min(TEXT_MARK_SIZES.normal, room / (HAND_ADVANCE * chars)));
    return { page: 1, x: round1((EDGE + 0.02) * first.width), y: round1((1 - EDGE) * first.height), fontPx: Math.round(fontPx) };
  }
  const tableWidth = (table.right - table.left) * size.width;
  const fontPx = Math.round(Math.max(TEXT_MARK_SIZES.small, Math.min(TEXT_MARK_SIZES.normal, tableWidth / (HAND_ADVANCE * chars))));
  const width = HAND_ADVANCE * fontPx * chars;
  const x = Math.max(EDGE * size.width, Math.min(table.left * size.width, (1 - EDGE) * size.width - width));
  const y = Math.min((1 - EDGE) * size.height, table.bottom * size.height + TEXT_LINE_HEIGHT * fontPx);
  return { page: table.index + 1, x: round1(x), y: round1(y), fontPx };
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
