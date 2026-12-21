/** Prints the grading review (objections and replies, issue #226) into graded PDFs: short note under the score box, side or bottom strip, summary page and the full thread as `review.txt`, each its own option. */

import type { PDFDocument, PDFFont, PDFPage } from 'pdf-lib';
import type { GradingReviewItem } from '#lib/db/schema';
import { findScoreBox, SCORE_BOX_SCAN_SCALE, type ScoreBoxContext } from '#lib/grading/scoreBoxes';
import { pdfRectToNormalized, type Homography } from '#lib/grading/omrRegistration';
import { formatPoints } from '#lib/utils/decimals';
import { translate } from '#lib/i18n';
import { drawScissorLine, fitText, wrapText, type PdfLib } from '#lib/pdf/labelKit';
import { makeSafeText } from '#lib/pdf/safeText';

/** Which strip is added around the scan; side and bottom exclude each other. */
export type ReviewStrip = 'none' | 'side' | 'bottom';

/** What of the review is printed; the parts combine freely, except that there is at most one strip. */
export interface ReviewPrintOptions {
  short: boolean;
  strip: ReviewStrip;
  summary: boolean;
  attach: boolean;
}

/** Nothing ticked: prints nothing. */
export const NO_REVIEW_PRINT: ReviewPrintOptions = { short: false, strip: 'none', summary: false, attach: false };

export const anyReviewPrint = (o: ReviewPrintOptions): boolean => o.short || o.strip !== 'none' || o.summary || o.attach;

export type ReviewOptionKey = 'short' | 'side' | 'bottom' | 'summary' | 'attach';

/** Switches one option; ticking a strip unticks the other one, unticking it leaves no strip. */
export function toggleReviewOption(o: ReviewPrintOptions, key: ReviewOptionKey, on: boolean): ReviewPrintOptions {
  if (key === 'side' || key === 'bottom') {
    if (on) return { ...o, strip: key };
    return o.strip === key ? { ...o, strip: 'none' } : o;
  }
  return { ...o, [key]: on };
}

export interface ReviewPrint {
  items: GradingReviewItem[];
  options: ReviewPrintOptions;
}

/** What the PDF re-sealed for the student carries: the chosen parts, but never an attachment (students view the PDF without attachments). */
export const shareReviewOptions = (o: ReviewPrintOptions): ReviewPrintOptions => ({ ...o, attach: false });

export const REVIEW_ATTACHMENT_NAME = 'review.txt';
/** Width of the added margin strip (55 mm). */
export const STRIP_WIDTH_PT = (55 * 72) / 25.4;
/** Height of the added bottom strip (40 mm). */
export const BOTTOM_STRIP_HEIGHT_PT = (40 * 72) / 25.4;

const INK: [number, number, number] = [0.8, 0.1, 0.1];
const STRIP_PAD = 4;
const A4: [number, number] = [595.28, 841.89];

/** Only items the student objected to are printed. */
export const printableItems = (items: readonly GradingReviewItem[]): GradingReviewItem[] => items.filter((i) => i.objection.trim() !== '');

export interface ReviewLabels {
  review: string;
  points: string;
  objection: string;
  reply: string;
  truncated: string;
  title: string;
  /** "{count} more, see summary": the strip's marker for items that did not fit; `{count}` is filled in when drawn. */
  more: string;
}

/** PDF output follows the interface language here, as the teacher prints for their own use; the cut-off marker points to the attachment only when there is one. */
export function reviewLabels(attached = true): ReviewLabels {
  return {
    review: translate('export.review.pdf.review'),
    points: translate('export.review.pdf.points'),
    objection: translate('export.review.pdf.objection'),
    reply: translate('export.review.pdf.reply'),
    truncated: translate(attached ? 'export.review.pdf.truncated' : 'export.review.pdf.truncatedNoAttachment'),
    title: translate('export.review.pdf.title'),
    more: translate('export.review.pdf.more'),
  };
}

/** "3 -> 4 P." ("->" because the arrow is not in WinAnsi); empty when no points are known. */
export function pointsText(item: GradingReviewItem, labels: ReviewLabels): string {
  const { pointsBefore: b, pointsAfter: a } = item;
  if (b != null && a != null) return `${formatPoints(b)} -> ${formatPoints(a)} ${labels.points}`;
  const one = a ?? b;
  return one == null ? '' : `${formatPoints(one)} ${labels.points}`;
}

export function shortText(item: GradingReviewItem, labels: ReviewLabels): string {
  const pts = pointsText(item, labels);
  return pts ? `${labels.review}: ${pts}` : labels.review;
}

/** The full thread as plain text, attached whatever got cut short on paper. */
export function reviewAttachmentText(items: readonly GradingReviewItem[], labels: ReviewLabels): string {
  const blocks = items.map((item) => {
    const pts = pointsText(item, labels);
    const head = pts ? `${item.label} (${pts})` : item.label;
    return [head, `${labels.objection}: ${item.objection.trim()}`, ...(item.reply.trim() ? [`${labels.reply}: ${item.reply.trim()}`] : [])].join('\n');
  });
  return `${labels.title}\n\n${blocks.join('\n\n')}\n`;
}

type Measure = Pick<PDFFont, 'widthOfTextAtSize'>;

export interface PlacedBlock {
  lines: string[];
  /** Top edge of the first line (PDF y, up). */
  top: number;
}

export interface BlockLayout {
  size: number;
  blocks: PlacedBlock[];
  fits: boolean;
}

function itemLines(font: Measure, item: GradingReviewItem, labels: ReviewLabels, size: number, width: number): string[] {
  const pts = pointsText(item, labels);
  const head = pts ? `${item.label}: ${pts}` : item.label;
  const wrap = (text: string) => wrapText(font as PDFFont, text, size, width);
  return [...wrap(head), ...wrap(`${labels.objection}: ${item.objection}`), ...(item.reply.trim() ? wrap(`${labels.reply}: ${item.reply}`) : [])];
}

/** Cuts *lines* to *cap* lines, the last one ending in the "full text attached" marker. */
function truncateLines(font: Measure, lines: string[], cap: number, labels: ReviewLabels, size: number, width: number): string[] {
  if (lines.length <= cap) return lines;
  const kept = lines.slice(0, cap);
  let last = kept[cap - 1];
  while (last && font.widthOfTextAtSize(`${last} ${labels.truncated}`, size) > width) last = last.slice(0, -1);
  kept[cap - 1] = `${last.trimEnd()} ${labels.truncated}`.trim();
  return kept;
}

/** Stacks the items top down (each at its wanted top where free, else below the previous), shrinking the font through *sizes* and finally truncating; `tops[i]` null = right below the previous. */
export function layoutBlocks(
  font: Measure,
  items: readonly GradingReviewItem[],
  labels: ReviewLabels,
  o: { width: number; pageTop: number; bottom: number; sizes: number[]; tops: (number | null)[] }
): BlockLayout {
  const order = items.map((_, i) => i).sort((a, b) => (o.tops[b] ?? -Infinity) - (o.tops[a] ?? -Infinity) || a - b);
  const stack = (size: number, cap: number): BlockLayout => {
    const lineH = size * 1.2;
    let cursor = o.pageTop;
    const blocks: PlacedBlock[] = [];
    for (const i of order) {
      const all = itemLines(font, items[i], labels, size, o.width);
      const lines = cap < 0 ? all : truncateLines(font, all, cap, labels, size, o.width);
      const top = Math.min(o.tops[i] ?? cursor, cursor);
      blocks.push({ lines, top });
      cursor = top - lines.length * lineH - size * 0.8;
    }
    return { size, blocks, fits: blocks.every((b) => b.top - b.lines.length * lineH >= o.bottom) };
  };
  for (const size of o.sizes) {
    const layout = stack(size, -1);
    if (layout.fits) return layout;
  }
  const size = o.sizes.at(-1) ?? 6;
  const longest = Math.max(1, ...items.map((item) => itemLines(font, item, labels, size, o.width).length));
  let last = stack(size, 1);
  for (let cap = longest - 1; cap >= 1; cap--) {
    const layout = stack(size, cap);
    if (layout.fits) {
      last = layout;
      break;
    }
  }
  return last;
}

/** A strip's layout: the blocks drawn in full and how many items were left out, with the marker line naming them (issue #473). */
export interface StripLayout {
  layout: BlockLayout;
  /** Blocks that fit in full; the rest are left out, never drawn cut off at the bottom. */
  shown: PlacedBlock[];
  omitted: number;
  marker: string | null;
}

const fitsAbove = (block: PlacedBlock, size: number, bottom: number) => block.top - block.lines.length * size * 1.2 >= bottom;

/** Lays the items out like `layoutBlocks`; when they do not all fit, one line at the bottom is kept for "N more, see summary". */
export function stripLayout(font: Measure, items: readonly GradingReviewItem[], labels: ReviewLabels, o: Parameters<typeof layoutBlocks>[3]): StripLayout {
  const first = layoutBlocks(font, items, labels, o);
  if (first.fits) return { layout: first, shown: first.blocks, omitted: 0, marker: null };
  const size = o.sizes.at(-1) ?? 6;
  const layout = layoutBlocks(font, items, labels, { ...o, bottom: o.bottom + size * 1.2 });
  const shown = layout.blocks.filter((b) => fitsAbove(b, layout.size, o.bottom + size * 1.2));
  const omitted = layout.blocks.length - shown.length;
  return { layout, shown, omitted, marker: omitted > 0 ? labels.more.replace('{count}', String(omitted)) : null };
}

/** Draws *strip* from *x* down to *bottom*, the marker on the bottom line; returns how many items it left out. */
function drawStripLayout(lib: PdfLib, page: PDFPage, font: PDFFont, strip: StripLayout, x: number, bottom: number, width: number): number {
  const { layout } = strip;
  const lineH = layout.size * 1.2;
  for (const block of strip.shown) {
    block.lines.forEach((text, i) => page.drawText(text, { x, y: block.top - layout.size - i * lineH, size: layout.size, font, color: lib.rgb(...INK) }));
  }
  if (strip.marker) page.drawText(fitText(font, strip.marker, layout.size, width), { x, y: bottom, size: layout.size, font, color: lib.rgb(...INK) });
  return strip.omitted;
}

export interface PlacedItem {
  item: GradingReviewItem;
  /** Score box on the output page in PDF points (y up). */
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** Where each printable item's score box lies on scan page *page* (1-based); items without a box are left out (the attachment still has them). */
export function placeReviewItems(
  boxes: ScoreBoxContext,
  page: number,
  items: readonly GradingReviewItem[],
  H: Homography | null,
  raster: { w: number; h: number },
  pageSize: { w: number; h: number }
): PlacedItem[] {
  const template = boxes.pages[page - 1];
  if (!template) return [];
  const placed: PlacedItem[] = [];
  for (const item of items) {
    const found = findScoreBox(boxes, item.key);
    if (found?.page !== page) continue;
    if (H) {
      const [nx0, ny0, nx1, ny1] = pdfRectToNormalized(H, found.box.rect, SCORE_BOX_SCAN_SCALE, template.pageHeightPt, raster.w, raster.h);
      placed.push({ item, x0: nx0 * pageSize.w, x1: nx1 * pageSize.w, y1: pageSize.h - ny0 * pageSize.h, y0: pageSize.h - ny1 * pageSize.h });
    } else {
      const [x0, y0, x1, y1] = found.box.rect;
      const sx = pageSize.w / template.pageWidthPt;
      const sy = pageSize.h / template.pageHeightPt;
      placed.push({ item, x0: x0 * sx, x1: x1 * sx, y0: y0 * sy, y1: y1 * sy });
    }
  }
  return placed;
}

const SHORT_SIZE = 7;
const NO_OFFSET = { x: 0, y: 0 } as const;

/** "Einsicht: 3 -> 4 P." right under each score box; vector text, the scan stays uncovered. *offset* is where the scan sits on the page (a strip may push it). */
export function drawShortNotes(lib: PdfLib, page: PDFPage, font: PDFFont, placed: readonly PlacedItem[], labels: ReviewLabels, offset: { x: number; y: number } = NO_OFFSET): void {
  const safe = makeSafeText(font);
  const pageW = page.getSize().width;
  for (const p of placed) {
    const x = p.x0 + offset.x;
    const text = fitText(font, safe(shortText(p.item, labels)), SHORT_SIZE, Math.max(pageW - x - 4, 20));
    page.drawText(text, { x, y: p.y0 + offset.y - SHORT_SIZE - 1, size: SHORT_SIZE, font, color: lib.rgb(...INK) });
  }
}

/** Items and labels made printable with the font's character set (`makeSafeText`). */
function sanitized(font: PDFFont, items: readonly GradingReviewItem[], labels: ReviewLabels) {
  const safe = makeSafeText(font);
  return {
    items: items.map((item) => ({ ...item, objection: safe(item.objection), reply: safe(item.reply), label: safe(item.label) })),
    labels: Object.fromEntries(Object.entries(labels).map(([k, v]) => [k, safe(v)])) as unknown as ReviewLabels,
  };
}

/** Constant German on purpose: PDF exam output is German by rule, so it is no i18n key. */
export const REVIEW_STRIP_CAPTION = 'Ergänzung: Einsicht – nicht Teil der Arbeit';
const CAPTION_SIZE = 6.5;
const CAPTION_GRAY = 0.3;
const STRIP_BACKGROUND_GRAY = 0.93;
const EDGE_GRAY = 0.35;
const EDGE_THICKNESS = 0.6;

export interface StripFrame {
  /** The strip rectangle (PDF y, up). */
  rect: { x: number; y: number; width: number; height: number };
  /** The dashed line along the paper edge, drawn inside the strip so the scan stays uncovered. */
  edge: { from: { x: number; y: number }; to: { x: number; y: number } };
}

/** Where the strip lies on the page and its paper-edge line; null when the page has no strip. */
export function stripFrame(geom: StripGeometry): StripFrame | null {
  const inset = EDGE_THICKNESS / 2;
  if (geom.sideX !== null) {
    const leftStrip = geom.sideX === 0;
    const x = leftStrip ? STRIP_WIDTH_PT - inset : geom.sideX + inset;
    return { rect: { x: geom.sideX, y: 0, width: STRIP_WIDTH_PT, height: geom.height }, edge: { from: { x, y: 0 }, to: { x, y: geom.height } } };
  }
  if (!geom.bottom) return null;
  const y = BOTTOM_STRIP_HEIGHT_PT - inset;
  return { rect: { x: 0, y: 0, width: geom.width, height: BOTTOM_STRIP_HEIGHT_PT }, edge: { from: { x: 0, y }, to: { x: geom.width, y } } };
}

/** Room the caption of *lines* lines takes below the strip's top padding, including a gap to the first block. */
export const captionHeight = (lines: number): number => lines * CAPTION_SIZE * 1.2 + STRIP_PAD;

/** Grey strip background, dashed edge with scissors and the caption wrapped to *box.width* at *box.top*; returns the room the caption takes. */
function drawStripFrame(lib: PdfLib, page: PDFPage, font: PDFFont, frame: StripFrame, box: { x: number; top: number; width: number }): number {
  const { rect } = frame;
  const gray = (g: number) => lib.rgb(g, g, g);
  page.drawRectangle({ ...rect, color: gray(STRIP_BACKGROUND_GRAY) });
  drawScissorLine(lib, page, frame.edge, { gray: EDGE_GRAY, thickness: EDGE_THICKNESS });
  const lines = wrapText(font, makeSafeText(font)(REVIEW_STRIP_CAPTION), CAPTION_SIZE, box.width);
  lines.forEach((text, i) => page.drawText(text, { x: box.x, y: box.top - CAPTION_SIZE - i * CAPTION_SIZE * 1.2, size: CAPTION_SIZE, font, color: gray(CAPTION_GRAY) }));
  return captionHeight(lines.length);
}

/** Fills the 55 mm strip on the outer side with the items level with their score boxes, below the caption; returns how many items did not fit. */
export function drawStrip(lib: PdfLib, page: PDFPage, font: PDFFont, placed: readonly PlacedItem[], labels: ReviewLabels, geom: StripGeometry): number {
  const { height } = page.getSize();
  const margin = 24;
  const frame = stripFrame(geom);
  if (!frame) return 0;
  const width = STRIP_WIDTH_PT - 2 * STRIP_PAD;
  const caption = drawStripFrame(lib, page, font, frame, { x: frame.rect.x + STRIP_PAD, top: height - STRIP_PAD, width });
  const clean = sanitized(font, placed.map((p) => p.item), labels);
  const strip = stripLayout(font, clean.items, clean.labels, {
    width,
    pageTop: Math.min(height - margin, height - STRIP_PAD - caption),
    bottom: margin,
    sizes: [8, 7, 6.5, 6],
    tops: placed.map((p) => p.y1),
  });
  return drawStripLayout(lib, page, font, strip, frame.rect.x + STRIP_PAD, margin, width);
}

const COLUMN_GAP = 6;
const COLUMN_MIN = 90;
const COLUMN_MAX = 200;

export interface StripColumn {
  x: number;
  w: number;
  /** Index range into the items (sorted by x). */
  from: number;
  to: number;
}

/** Splits items at the ascending x positions *xs* into columns of the bottom strip: each starts under its first item's x where that leaves room for the rest, and none overlap. */
export function bottomColumns(xs: readonly number[], width: number): StripColumn[] {
  const n = xs.length;
  if (n === 0) return [];
  const usable = width - 2 * STRIP_PAD;
  const fit = Math.floor((usable + COLUMN_GAP) / (COLUMN_MIN + COLUMN_GAP));
  const cols = Math.min(n, Math.max(1, fit));
  const w = Math.min(COLUMN_MAX, (usable - COLUMN_GAP * (cols - 1)) / cols);
  const per = Math.ceil(n / cols);
  const count = Math.ceil(n / per);
  const out: StripColumn[] = [];
  let free = STRIP_PAD;
  for (let g = 0; g < count; g++) {
    const from = g * per;
    const left = count - g;
    const upper = width - STRIP_PAD - left * w - (left - 1) * COLUMN_GAP;
    const x = Math.min(Math.max(xs[from], free), upper);
    out.push({ x, w, from, to: Math.min(n, from + per) });
    free = x + w + COLUMN_GAP;
  }
  return out;
}

/** Fills the bottom strip (`BOTTOM_STRIP_HEIGHT_PT` high, from y = 0) below its caption with the items side by side in reading order, each under its score box's x where it fits; returns how many items did not fit. */
export function drawBottomStrip(lib: PdfLib, page: PDFPage, font: PDFFont, placed: readonly PlacedItem[], labels: ReviewLabels, geom: StripGeometry): number {
  const { width } = page.getSize();
  const frame = stripFrame(geom);
  if (!frame) return 0;
  const caption = drawStripFrame(lib, page, font, frame, { x: STRIP_PAD, top: BOTTOM_STRIP_HEIGHT_PT - STRIP_PAD, width: width - 2 * STRIP_PAD });
  const sorted = [...placed].sort((a, b) => a.x0 - b.x0 || b.y1 - a.y1);
  const clean = sanitized(font, sorted.map((p) => p.item), labels);
  let omitted = 0;
  for (const col of bottomColumns(sorted.map((p) => p.x0), width)) {
    const items = clean.items.slice(col.from, col.to);
    const strip = stripLayout(font, items, clean.labels, {
      width: col.w,
      pageTop: BOTTOM_STRIP_HEIGHT_PT - STRIP_PAD - caption,
      bottom: STRIP_PAD,
      sizes: [7, 6.5, 6, 5.5],
      tops: items.map(() => null),
    });
    omitted += drawStripLayout(lib, page, font, strip, col.x, STRIP_PAD, col.w);
  }
  return omitted;
}

export interface StripGeometry {
  width: number;
  height: number;
  /** Where the scan's lower left corner sits on the page. */
  imageX: number;
  imageY: number;
  /** Left edge of the side strip, or null when there is none. */
  sideX: number | null;
  bottom: boolean;
}

/** Page size and scan position for a scan of *w* x *h* pt on scan page *page*: a strip is added only when *hasItems*; the side strip sits on the outer side (right on odd pages, left on even ones), the scan itself is never moved or scaled. */
export function stripGeometry(strip: ReviewStrip, hasItems: boolean, page: number, w: number, h: number): StripGeometry {
  if (!hasItems || strip === 'none') return { width: w, height: h, imageX: 0, imageY: 0, sideX: null, bottom: false };
  if (strip === 'bottom') return { width: w, height: h + BOTTOM_STRIP_HEIGHT_PT, imageX: 0, imageY: BOTTOM_STRIP_HEIGHT_PT, sideX: null, bottom: true };
  const left = page % 2 === 0;
  return { width: w + STRIP_WIDTH_PT, height: h, imageX: left ? STRIP_WIDTH_PT : 0, imageY: 0, sideX: left ? 0 : w, bottom: false };
}

/** Splits the summary into pages: each takes the items that fit in full at the smallest size (at least one, which may then be cut), laid out like `layoutBlocks`, so no item is dropped (#473). */
export function summaryLayouts(font: Measure, items: readonly GradingReviewItem[], labels: ReviewLabels, o: Omit<Parameters<typeof layoutBlocks>[3], 'tops'>): BlockLayout[] {
  const size = o.sizes.at(-1) ?? 6;
  const pages: BlockLayout[] = [];
  let rest = items;
  // At least one page, even without items (the title page of the summary option).
  do {
    let cursor = o.pageTop;
    let n = 0;
    for (const item of rest) {
      const bottom = cursor - itemLines(font, item, labels, size, o.width).length * size * 1.2;
      if (n > 0 && bottom < o.bottom) break;
      cursor = bottom - size * 0.8;
      n++;
    }
    const part = rest.slice(0, n);
    pages.push(layoutBlocks(font, part, labels, { ...o, tops: part.map(() => null) }));
    rest = rest.slice(n);
  } while (rest.length);
  return pages;
}

/** Appends A4 pages listing every item, continued on further pages when needed; long threads shrink, then are cut with a pointer to the attachment. */
export function appendSummaryPage(lib: PdfLib, doc: PDFDocument, font: PDFFont, items: readonly GradingReviewItem[], labels: ReviewLabels): void {
  const margin = 40;
  const clean = sanitized(font, items, labels);
  const layouts = summaryLayouts(font, clean.items, clean.labels, { width: A4[0] - 2 * margin, pageTop: A4[1] - margin - 30, bottom: margin, sizes: [10, 9, 8, 7, 6] });
  for (const layout of layouts) {
    const page = doc.addPage(A4);
    page.drawText(clean.labels.title, { x: margin, y: A4[1] - margin - 12, size: 12, font, color: lib.rgb(...INK) });
    drawBlocks(lib, page, font, layout, margin, margin);
  }
}

function drawBlocks(lib: PdfLib, page: PDFPage, font: PDFFont, layout: BlockLayout, x: number, bottom: number): void {
  const lineH = layout.size * 1.2;
  for (const block of layout.blocks) {
    block.lines.forEach((text, i) => {
      const y = block.top - layout.size - i * lineH;
      if (y < bottom) return;
      page.drawText(text, { x, y, size: layout.size, font, color: lib.rgb(...INK) });
    });
  }
}

/** The parts of the review that follow the scan pages: the summary page and the full-thread attachment, each when chosen; the summary also when a strip left *omitted* items out (its marker points there). */
export async function finishReview(lib: PdfLib, doc: PDFDocument, font: PDFFont, items: readonly GradingReviewItem[], options: ReviewPrintOptions, omitted = 0): Promise<void> {
  const labels = reviewLabels(options.attach);
  if (options.summary || omitted > 0) appendSummaryPage(lib, doc, font, items, labels);
  if (options.attach) await doc.attach(new TextEncoder().encode(reviewAttachmentText(items, labels)), REVIEW_ATTACHMENT_NAME, { mimeType: 'text/plain' });
}
