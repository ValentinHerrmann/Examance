/** Printed criterion sheets (issue #387): a blank sheet like the teachers' paper ones, or one filled in per student (ticked level, points, comments, result). Labels come in translated; pdf-lib is loaded lazily. No stores. */
import type { PDFFont, PDFPage } from 'pdf-lib';
import type { RubricCell, RubricContent, RubricGrade, RubricRow } from '#lib/db/schema';
import { A4, CM, embedLabelFonts, wrapText, type LabelFonts } from '#lib/pdf/labelKit';
import { countsRow, levelsOf } from './rubrics';

export interface RubricPdfLabels {
  criterion: string;
  description: string;
  factor: string;
  weight: string;
  points: string;
  grade: string;
  total: string;
  finalGrade: string;
  student: string;
  comment: string;
  date: string;
  topic: string;
  /** "{level} BE" for a level column head. */
  level: (level: number) => string;
}

/** One printed sheet: the whole content, or only *gradeIds*; filled when *cells* are given. */
export interface RubricPdfSheet {
  title: string;
  content: RubricContent;
  gradeIds?: readonly string[];
  studentName?: string;
  /** The presentation day as printed and the topic of the slot. */
  date?: string;
  topic?: string;
  /** Per grade id, per row id. */
  cells?: Readonly<Record<string, Readonly<Record<string, RubricCell>>>>;
  /** Per grade id: the total (points) and the grade as printed. */
  results?: Readonly<Record<string, { total?: string; grade?: string }>>;
}

const MARGIN = 1.5 * CM;
const SIZE = 8.5;
const LEADING = SIZE * 1.25;
const PAD = 3;
const WIDTH = A4.width - 2 * MARGIN;

interface Column {
  width: number;
  head: string;
}

interface Ctx {
  lib: typeof import('pdf-lib');
  pdf: import('pdf-lib').PDFDocument;
  fonts: LabelFonts;
  page: PDFPage;
  y: number;
}

const fmt = (n: number): string => String(Math.round(n * 100) / 100);

function newPage(ctx: Ctx): void {
  ctx.page = ctx.pdf.addPage([A4.width, A4.height]);
  ctx.y = A4.height - MARGIN;
}

function ensure(ctx: Ctx, height: number): boolean {
  if (ctx.y - height >= MARGIN) return false;
  newPage(ctx);
  return true;
}

function text(ctx: Ctx, value: string, x: number, size: number, font: PDFFont = ctx.fonts.regular): void {
  ctx.page.drawText(ctx.fonts.safe(value), { x, y: ctx.y - size, size, font });
}

function heading(ctx: Ctx, value: string, size: number): void {
  const lines = wrapText(ctx.fonts.bold, ctx.fonts.safe(value), size, WIDTH);
  ensure(ctx, lines.length * size * 1.3 + 10);
  for (const line of lines) {
    text(ctx, line, MARGIN, size, ctx.fonts.bold);
    ctx.y -= size * 1.3;
  }
  ctx.y -= 4;
}

function columnsFor(content: RubricContent, labels: RubricPdfLabels): Column[] {
  if (content.mode === 'points') {
    const levels = levelsOf(content);
    const first = WIDTH * 0.2;
    const tail = WIDTH * 0.07;
    const each = (WIDTH - first - 2 * tail) / levels.length;
    return [{ width: first, head: labels.criterion }, ...levels.map((l) => ({ width: each, head: labels.level(l) })), { width: tail, head: labels.factor }, { width: tail, head: labels.points }];
  }
  return [
    { width: WIDTH * 0.25, head: labels.criterion },
    { width: WIDTH * 0.57, head: labels.description },
    { width: WIDTH * 0.08, head: labels.weight },
    { width: WIDTH * 0.1, head: labels.grade },
  ];
}

function pointsCells(content: RubricContent, row: RubricRow, cell: RubricCell | undefined): { texts: string[]; ticked: number | null } {
  const factor = row.factor ?? 1;
  const value = cell?.value;
  const levels = levelsOf(content);
  const counted = countsRow(row);
  const points = counted && typeof value === 'number' ? fmt(value * factor) : '';
  if (row.kind === 'comment') {
    // A comment spans the level columns: its text, then its points.
    return { texts: [row.title, [row.description, cell?.text].filter(Boolean).join(' – '), ...levels.slice(1).map(() => ''), counted ? fmt(factor) : '', points], ticked: null };
  }
  const ticked = typeof value === 'number' ? levels.indexOf(value) : -1;
  const title = [row.title, row.description].filter(Boolean).join(': ');
  return { texts: [title, ...levels.map((_, i) => row.levelTexts?.[i] ?? ''), fmt(factor), points], ticked: ticked >= 0 ? ticked + 1 : null };
}

/** The texts of one row's cells and which cell is ticked (a level column). */
function rowCells(content: RubricContent, row: RubricRow, cell: RubricCell | undefined): { texts: string[]; ticked: number | null } {
  const value = cell?.value;
  if (content.mode === 'points') return pointsCells(content, row, cell);
  const desc = [row.description, cell?.text].filter(Boolean).join(' – ');
  const counted = countsRow(row);
  return { texts: [row.title, desc, counted ? fmt(row.weight ?? 1) : '', counted && typeof value === 'number' ? fmt(value) : ''], ticked: null };
}

function drawRow(ctx: Ctx, columns: Column[], texts: string[], opts: { bold?: boolean; ticked?: number | null; spanFrom?: number; spanTo?: number }): void {
  const font = opts.bold ? ctx.fonts.bold : ctx.fonts.regular;
  // A span merges columns spanFrom..spanTo into one cell (comment rows).
  const cells: { x: number; width: number; text: string; index: number }[] = [];
  let x = MARGIN;
  for (let i = 0; i < columns.length; i++) {
    const inSpan = opts.spanFrom !== undefined && opts.spanTo !== undefined && i > opts.spanFrom && i <= opts.spanTo;
    if (inSpan) {
      cells[cells.length - 1].width += columns[i].width;
    } else {
      cells.push({ x, width: columns[i].width, text: texts[i] ?? '', index: i });
    }
    x += columns[i].width;
  }
  const wrapped = cells.map((c) => wrapText(font, ctx.fonts.safe(c.text), SIZE, c.width - 2 * PAD));
  const height = Math.max(1, ...wrapped.map((w) => w.length)) * LEADING + 2 * PAD;
  for (const [i, c] of cells.entries()) {
    const tick = opts.ticked === c.index;
    ctx.page.drawRectangle({ x: c.x, y: ctx.y - height, width: c.width, height, borderWidth: 0.5, borderColor: ctx.lib.rgb(0.3, 0.3, 0.3), color: tick ? ctx.lib.rgb(0.85, 0.85, 0.85) : undefined });
    wrapped[i].forEach((line, li) => {
      ctx.page.drawText(line, { x: c.x + PAD, y: ctx.y - PAD - SIZE - li * LEADING, size: SIZE, font: tick ? ctx.fonts.bold : font });
    });
  }
  ctx.y -= height;
}

function drawGrade(ctx: Ctx, sheet: RubricPdfSheet, grade: RubricGrade, labels: RubricPdfLabels): void {
  const { content } = sheet;
  const columns = columnsFor(content, labels);
  const heads = columns.map((c) => c.head);
  heading(ctx, grade.title, 12);
  const cells = sheet.cells?.[grade.id];
  for (const section of grade.sections) {
    heading(ctx, section.title, 10);
    drawRow(ctx, columns, heads, { bold: true });
    for (const row of section.rows) {
      const { texts, ticked } = rowCells(content, row, cells?.[row.id]);
      const span = row.kind === 'comment' ? { spanFrom: 1, spanTo: columns.length - 3 } : {};
      const estimate = LEADING * 3 + 2 * PAD;
      if (ensure(ctx, estimate)) drawRow(ctx, columns, heads, { bold: true });
      drawRow(ctx, columns, texts, { ticked, ...span });
    }
    ctx.y -= 8;
  }
  const result = sheet.results?.[grade.id];
  ensure(ctx, 24);
  const line = content.mode === 'points' ? `${labels.total} ${result?.total ?? '_____'}      ${labels.finalGrade} ${result?.grade ?? '_____'}` : `${labels.finalGrade} ${result?.grade ?? '_____'}`;
  text(ctx, line, A4.width - MARGIN - ctx.fonts.bold.widthOfTextAtSize(ctx.fonts.safe(line), 11), 11, ctx.fonts.bold);
  ctx.y -= 24;
}

/** One PDF with every sheet starting on a new page. */
export async function renderRubricPdf(sheets: readonly RubricPdfSheet[], labels: RubricPdfLabels): Promise<Uint8Array> {
  const lib = await import('pdf-lib');
  const pdf = await lib.PDFDocument.create();
  const fonts = await embedLabelFonts(lib, pdf);
  const ctx: Ctx = { lib, pdf, fonts, page: undefined as unknown as PDFPage, y: 0 };
  for (const sheet of sheets) {
    newPage(ctx);
    heading(ctx, sheet.title, 14);
    if (sheet.studentName !== undefined) {
      text(ctx, `${labels.student} ${sheet.studentName}`, MARGIN, 11);
      ctx.y -= 18;
    }
    const plan = [sheet.date && `${labels.date} ${sheet.date}`, sheet.topic && `${labels.topic} ${sheet.topic}`].filter(Boolean).join('      ');
    if (plan) {
      text(ctx, plan, MARGIN, 10);
      ctx.y -= 16;
    }
    if (sheet.content.intro) {
      for (const line of wrapText(fonts.regular, fonts.safe(sheet.content.intro), SIZE, WIDTH)) {
        ensure(ctx, LEADING);
        text(ctx, line, MARGIN, SIZE);
        ctx.y -= LEADING;
      }
      ctx.y -= 8;
    }
    const grades = sheet.content.grades.filter((g) => !sheet.gradeIds || sheet.gradeIds.includes(g.id));
    for (const grade of grades) drawGrade(ctx, sheet, grade, labels);
  }
  return pdf.save();
}
