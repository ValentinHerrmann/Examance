/** Printed criterion sheets (issue #387, docs/dev/criterion_sheets.md "Print"): each grade one table on its own page, shrunk to fit a page where it can; blank like the teachers' paper ones or filled per student. Texts are sheet Markdown. Labels come in translated; pdf-lib is loaded lazily. No stores. */
import type { PDFPage, RGB } from 'pdf-lib';
import type { RubricCell, RubricContent, RubricGrade, RubricRow, RubricTeamMode } from '#lib/db/schema';
import { A4, CM, embedLabelFonts } from '#lib/pdf/labelKit';
import { drawLines, layoutBlocks, shiftLines, type RichFonts, type RichLine, type RichStyle } from '#lib/pdf/richText';
import { countsRow, DEFAULT_TEAM_MODE, effectiveTeamMode, levelsOf, liveValue, rowMax, rowMaxLevel, rubricMax } from './rubrics';
import { parseInline, parseSheetMarkdown, type MdBlock } from './sheetMarkdown';
import { round2 } from '#lib/utils/decimals';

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
  /** Caption of a level cell above the row's full marks. */
  bonus: string;
  /** Head of a level column. */
  level: (level: number) => string;
  /** The tag of a criterion graded other than the default way. */
  teamMode: (mode: RubricTeamMode) => string;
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

/** Embeds the fonts; the standard ones when absent (tests, no fetch). */
export type RubricPdfFonts = (lib: typeof import('pdf-lib'), pdf: import('pdf-lib').PDFDocument) => Promise<RichFonts>;

const MARGIN = 1 * CM;
const WIDTH = A4.width - 2 * MARGIN;
const ROOM = A4.height - 2 * MARGIN;
/** Body sizes tried in turn until a grade fits one page; the last one flows over pages. */
const SIZES = [8, 7.5, 7, 6.5] as const;
const PAD_X = 3;
const PAD_Y = 2.4;

interface Palette {
  ink: RGB;
  muted: RGB;
  line: RGB;
  head: RGB;
  headInk: RGB;
  band: RGB;
  zebra: RGB;
  empty: RGB;
  tick: RGB;
  white: RGB;
}

interface Ctx {
  lib: typeof import('pdf-lib');
  pdf: import('pdf-lib').PDFDocument;
  fonts: RichFonts;
  c: Palette;
  page: PDFPage;
  y: number;
}

/** One cell's text: blocks of Markdown in one style. */
interface Part {
  md: MdBlock[];
  style: RichStyle;
}

interface CellSpec {
  parts: Part[];
  span?: number;
  align?: 'left' | 'center' | 'right';
  fill?: RGB;
  /** A small boxed tag after the first part (team mode). */
  tag?: string;
}

interface LaidCell {
  x: number;
  width: number;
  lines: RichLine[];
  fill?: RGB;
  tag?: { text: string; x: number; top: number };
}

interface Row {
  cells: LaidCell[];
  /** Content height without padding. */
  content: number;
  height: number;
}

interface Scale {
  size: number;
  small: number;
  tag: number;
}

const scaleOf = (size: number): Scale => ({ size, small: size - 1.3, tag: Math.max(5, size - 2) });

const fmt = (n: number): string => {
  const r = round2(n);
  return r < 0 ? `−${-r}` : String(r);
};

const inline = (text: string): MdBlock[] => [{ kind: 'para', lines: [parseInline(text)], gap: false }];
const plain = (text: string): MdBlock[] => [{ kind: 'para', lines: [[{ text }]], gap: false }];

function newPage(ctx: Ctx): void {
  ctx.page = ctx.pdf.addPage([A4.width, A4.height]);
  ctx.y = A4.height - MARGIN;
}

/** Moves the lines of a cell to its alignment within *inner*. */
function align(lines: RichLine[], inner: number, how: CellSpec['align']): RichLine[] {
  if (!how || how === 'left') return lines;
  return lines.map((l) => {
    const dx = how === 'center' ? (inner - l.width) / 2 : inner - l.width;
    return { ...l, segs: l.segs.map((s) => ({ ...s, x: s.x + dx })) };
  });
}

function layoutCell(ctx: Ctx, spec: CellSpec, x: number, width: number, s: Scale): LaidCell {
  const inner = width - 2 * PAD_X;
  let lines: RichLine[] = [];
  let height = 0;
  let tag: LaidCell['tag'];
  spec.parts.forEach((part, i) => {
    const laid = layoutBlocks(ctx.fonts, part.md, part.style, inner);
    lines = [...lines, ...shiftLines(laid.lines, height)];
    height += laid.height;
    if (i === 0 && spec.tag) {
      const text = ctx.fonts.safe(spec.tag);
      const tagWidth = ctx.fonts.regular.widthOfTextAtSize(text, s.tag) + 4;
      const last = lines.at(-1);
      if (last && last.width + 4 + tagWidth <= inner) tag = { text, x: last.width + 4, top: last.top };
      else {
        tag = { text, x: 0, top: height };
        height += s.size * 1.2;
      }
    }
    if (i < spec.parts.length - 1) height += 1;
  });
  return { x, width, lines: align(lines, inner, spec.align), fill: spec.fill, tag };
}

function layoutRow(ctx: Ctx, widths: readonly number[], specs: readonly CellSpec[], s: Scale): Row {
  const cells: LaidCell[] = [];
  let x = MARGIN;
  let col = 0;
  for (const spec of specs) {
    const span = spec.span ?? 1;
    const width = widths.slice(col, col + span).reduce((a, b) => a + b, 0);
    cells.push(layoutCell(ctx, spec, x, width, s));
    x += width;
    col += span;
  }
  const content = Math.max(s.size * 1.2, ...cells.map((c) => Math.max(c.lines.at(-1)?.bottom ?? 0, c.tag ? c.tag.top + s.size * 1.2 : 0)));
  return { cells, content, height: content + 2 * PAD_Y };
}

/** Where a band of *row* starting at *from* ends so that no line is cut: at most *room* further. */
function cutAt(row: Row, from: number, room: number): number {
  let cut = from + room;
  for (const cell of row.cells) {
    const straddler = cell.lines.find((l) => l.top >= from && l.bottom > from + room);
    if (straddler) cut = Math.min(cut, straddler.top);
  }
  return cut > from ? cut : from + room;
}

/** Draws the lines *from*..*to* of every cell of *row* as one band. */
function paintBand(ctx: Ctx, row: Row, s: Scale, from = 0, to = row.content): void {
  const height = Math.min(to, row.content) - from + 2 * PAD_Y;
  for (const cell of row.cells) {
    ctx.page.drawRectangle({ x: cell.x, y: ctx.y - height, width: cell.width, height, color: cell.fill, borderColor: ctx.c.line, borderWidth: 0.4 });
    drawLines(ctx.lib, ctx.page, cell.lines, cell.x + PAD_X, ctx.y - PAD_Y, from, to);
    const tag = cell.tag;
    if (tag && tag.top >= from && tag.top < to) {
      const w = ctx.fonts.regular.widthOfTextAtSize(tag.text, s.tag) + 4;
      // Centred on the title's letters rather than on its line box.
      const top = ctx.y - PAD_Y - (tag.top - from) - s.size * 0.12;
      ctx.page.drawRectangle({ x: cell.x + PAD_X + tag.x, y: top - s.size * 1.05, width: w, height: s.size * 1.05, borderColor: ctx.c.muted, borderWidth: 0.5 });
      ctx.page.drawText(tag.text, { x: cell.x + PAD_X + tag.x + 2, y: top - s.size * 1.05 + (s.size * 1.05 - s.tag) / 2 + s.tag * 0.22, size: s.tag, font: ctx.fonts.regular, color: ctx.c.muted });
    }
  }
  ctx.y -= height;
}

/** A body row below *head*: on a new page (head repeated) when it does not fit, split over pages when it is taller than one. */
function drawBodyRow(ctx: Ctx, head: Row, row: Row, s: Scale, keep = 0): void {
  const pageRoom = ROOM - head.height;
  // A row taller than a page starts where it is if a few lines still fit.
  const needed = row.height <= pageRoom ? Math.min(row.height + keep, pageRoom) : 3 * s.size * 1.2 + 2 * PAD_Y;
  if (ctx.y - needed < MARGIN) {
    newPage(ctx);
    paintBand(ctx, head, s);
  }
  let from = 0;
  for (;;) {
    const cut = cutAt(row, from, ctx.y - MARGIN - 2 * PAD_Y);
    paintBand(ctx, row, s, from, cut);
    if (cut >= row.content) return;
    from = cut;
    newPage(ctx);
    paintBand(ctx, head, s);
  }
}

interface Columns {
  widths: number[];
  head: string[];
}

function columnsFor(content: RubricContent, labels: RubricPdfLabels): Columns {
  if (content.mode === 'points') {
    const levels = levelsOf(content);
    const first = WIDTH * 0.22;
    const factor = WIDTH * 0.055;
    const points = WIDTH * 0.085;
    const each = (WIDTH - first - factor - points) / levels.length;
    return { widths: [first, ...levels.map(() => each), factor, points], head: [labels.criterion, ...levels.map((l) => labels.level(l)), labels.factor, labels.points] };
  }
  return { widths: [WIDTH * 0.25, WIDTH * 0.57, WIDTH * 0.08, WIDTH * 0.1], head: [labels.criterion, labels.description, labels.weight, labels.grade] };
}

interface RowInput {
  content: RubricContent;
  row: RubricRow;
  mode: RubricTeamMode;
  cell: RubricCell | undefined;
  zebra: boolean;
}

/** The criterion cell: title, team-mode tag, description in small muted text (points mode). */
function criterionSpec(ctx: Ctx, input: RowInput, s: Scale, labels: RubricPdfLabels, withDescription: boolean): CellSpec {
  const { row, content } = input;
  const parts: Part[] = [{ md: inline(row.title), style: { size: s.size, color: ctx.c.ink, bold: true } }];
  if (withDescription && row.description) parts.push({ md: parseSheetMarkdown(row.description), style: { size: s.small, color: ctx.c.muted } });
  const tagged = content.showTeamModes !== false && input.mode !== DEFAULT_TEAM_MODE;
  return { parts, tag: tagged ? labels.teamMode(input.mode) : undefined, fill: input.zebra ? ctx.c.zebra : undefined };
}

/** "2 / 3" when filled, "/ 3" to write into when blank; deductions have no maximum. */
function pointsSpec(ctx: Ctx, input: RowInput, s: Scale): CellSpec {
  const { row, content } = input;
  if (!countsRow(row)) return { parts: [], fill: ctx.c.empty };
  const factor = row.factor ?? 1;
  const value = liveValue(input.cell);
  const got = typeof value === 'number' ? fmt(value * factor) : '';
  const max = factor > 0 ? ` / ${fmt(rowMax(content, row))}` : '';
  const parts: Part[] = got
    ? [{ md: plain(`${got}${max}`), style: { size: s.size, color: ctx.c.ink, bold: true } }]
    : [{ md: plain(max.trim()), style: { size: s.size, color: ctx.c.muted } }];
  return { parts, align: 'right', fill: ctx.c.white };
}

function pointsRowSpecs(ctx: Ctx, input: RowInput, s: Scale, labels: RubricPdfLabels): CellSpec[] {
  const { row, content, cell } = input;
  const levels = levelsOf(content);
  const value = liveValue(cell);
  const counted = countsRow(row);
  const factorSpec: CellSpec = { parts: counted ? [{ md: plain(fmt(row.factor ?? 1)), style: { size: s.size, color: ctx.c.ink } }] : [], align: 'center', fill: input.zebra ? ctx.c.zebra : undefined };
  if (row.kind === 'comment') {
    const parts: Part[] = [];
    if (row.description) parts.push({ md: parseSheetMarkdown(row.description), style: { size: s.small, color: ctx.c.muted, italic: !cell?.text } });
    if (cell?.text) parts.push({ md: parseSheetMarkdown(cell.text), style: { size: s.size, color: ctx.c.ink } });
    if (!parts.length) parts.push({ md: plain(labels.comment), style: { size: s.small, color: ctx.c.muted, italic: true } });
    return [criterionSpec(ctx, input, s, labels, false), { parts, span: levels.length, fill: input.zebra ? ctx.c.zebra : undefined }, factorSpec, pointsSpec(ctx, input, s)];
  }
  const full = rowMaxLevel(content, row);
  const levelSpecs = levels.map((level, i): CellSpec => {
    const text = row.levelTexts?.[i]?.trim() ?? '';
    const ticked = value === level;
    const parts: Part[] = [];
    if (text && level > full && !/^bonus/i.test(text)) parts.push({ md: plain(labels.bonus), style: { size: s.small, color: ctx.c.muted, italic: true } });
    if (text) parts.push({ md: parseSheetMarkdown(text), style: { size: s.size, color: ctx.c.ink, bold: ticked } });
    let fill = input.zebra ? ctx.c.zebra : undefined;
    if (level > full && !text) fill = ctx.c.empty;
    if (ticked) fill = ctx.c.tick;
    return { parts, fill };
  });
  return [criterionSpec(ctx, input, s, labels, true), ...levelSpecs, factorSpec, pointsSpec(ctx, input, s)];
}

function gradesRowSpecs(ctx: Ctx, input: RowInput, s: Scale, labels: RubricPdfLabels): CellSpec[] {
  const { row, cell } = input;
  const counted = countsRow(row);
  const value = liveValue(cell);
  const fill = input.zebra ? ctx.c.zebra : undefined;
  const parts: Part[] = [];
  if (row.description) parts.push({ md: parseSheetMarkdown(row.description), style: { size: s.size, color: row.kind === 'comment' ? ctx.c.muted : ctx.c.ink } });
  if (cell?.text) parts.push({ md: parseSheetMarkdown(cell.text), style: { size: s.size, color: ctx.c.ink } });
  return [
    criterionSpec(ctx, input, s, labels, false),
    { parts, fill },
    { parts: counted ? [{ md: plain(fmt(row.weight ?? 1)), style: { size: s.size, color: ctx.c.ink } }] : [], align: 'center', fill },
    counted
      ? { parts: typeof value === 'number' ? [{ md: plain(fmt(value)), style: { size: s.size, color: ctx.c.ink, bold: true } }] : [], align: 'right', fill: ctx.c.white }
      : { parts: [], fill: ctx.c.empty },
  ];
}

interface Header {
  title: RichLine[];
  titleHeight: number;
  name: string;
  plan: RichLine[];
  grade: RichLine[];
  intro: RichLine[];
  height: number;
}

const NAME_WIDTH = 6 * CM;

function layoutHeader(ctx: Ctx, sheet: RubricPdfSheet, grade: RubricGrade, labels: RubricPdfLabels, intro: boolean, s: Scale): Header {
  const { fonts, c } = ctx;
  const title = layoutBlocks(fonts, inline(sheet.title), { size: 13, color: c.ink, bold: true }, WIDTH - NAME_WIDTH - 12);
  const planText = [sheet.date && `${labels.date} ${sheet.date}`, sheet.topic && `${labels.topic} ${sheet.topic}`].filter(Boolean).join('      ');
  const plan = planText ? layoutBlocks(fonts, plain(planText), { size: 8.5, color: c.ink }, WIDTH) : { lines: [], height: 0 };
  const gradeTitle = layoutBlocks(fonts, inline(grade.title), { size: 11, color: c.ink, bold: true }, WIDTH);
  const introText = intro && sheet.content.intro ? layoutBlocks(fonts, parseSheetMarkdown(sheet.content.intro), { size: s.small + 0.3, color: c.muted }, WIDTH) : { lines: [], height: 0 };
  const height = title.height + 4 + (plan.height ? plan.height + 2 : 0) + 3 + gradeTitle.height + (introText.height ? introText.height + 3 : 0) + 5;
  return { title: title.lines, titleHeight: title.height, name: sheet.studentName ?? '', plan: plan.lines, grade: gradeTitle.lines, intro: introText.lines, height };
}

function drawHeader(ctx: Ctx, header: Header, labels: RubricPdfLabels): void {
  const { lib, page, fonts, c } = ctx;
  const top = ctx.y;
  drawLines(lib, page, header.title, MARGIN, top);
  // "Name: ____" right, on the first title line.
  const baseline = top - 13;
  const label = fonts.safe(labels.student);
  const lineStart = A4.width - MARGIN - NAME_WIDTH + fonts.regular.widthOfTextAtSize(`${label} `, 10);
  page.drawText(label, { x: A4.width - MARGIN - NAME_WIDTH, y: baseline, size: 10, font: fonts.regular, color: c.ink });
  if (header.name) page.drawText(fonts.safe(header.name), { x: lineStart, y: baseline, size: 10, font: fonts.bold, color: c.ink });
  else page.drawLine({ start: { x: lineStart, y: baseline - 1.5 }, end: { x: A4.width - MARGIN, y: baseline - 1.5 }, thickness: 0.5, color: c.ink });
  let y = top - header.titleHeight - 4;
  if (header.plan.length) {
    drawLines(lib, page, header.plan, MARGIN, y);
    y -= (header.plan.at(-1)?.bottom ?? 0) + 2;
  }
  y -= 3;
  drawLines(lib, page, header.grade, MARGIN, y);
  y -= header.grade.at(-1)?.bottom ?? 0;
  if (header.intro.length) {
    y -= 3;
    drawLines(lib, page, header.intro, MARGIN, y);
    y -= header.intro.at(-1)?.bottom ?? 0;
  }
  ctx.y = y - 5;
}

interface GradePlan {
  s: Scale;
  header: Header;
  head: Row;
  sections: { band: Row | null; rows: Row[] }[];
  sum: Row;
  height: number;
}

function planGrade(ctx: Ctx, sheet: RubricPdfSheet, grade: RubricGrade, labels: RubricPdfLabels, intro: boolean, size: number): GradePlan {
  const s = scaleOf(size);
  const { content } = sheet;
  const { c } = ctx;
  const cols = columnsFor(content, labels);
  const head = layoutRow(ctx, cols.widths, cols.head.map((h, i) => ({ parts: [{ md: plain(h), style: { size: s.size, color: c.headInk, bold: true } }], fill: c.head, align: i === 0 ? 'left' : 'center' })), s);
  const cells = sheet.cells?.[grade.id];
  const sections = grade.sections.map((section) => {
    const band = section.title.trim() ? layoutRow(ctx, cols.widths, [{ parts: [{ md: inline(section.title), style: { size: s.size, color: c.ink, bold: true } }], span: cols.widths.length, fill: c.band }], s) : null;
    const rows = section.rows.map((row, i) => {
      const input: RowInput = { content, row, mode: effectiveTeamMode(section, row), cell: cells?.[row.id], zebra: i % 2 === 1 };
      return layoutRow(ctx, cols.widths, content.mode === 'points' ? pointsRowSpecs(ctx, input, s, labels) : gradesRowSpecs(ctx, input, s, labels), s);
    });
    return { band, rows };
  });
  const result = sheet.results?.[grade.id];
  const sumText = content.mode === 'points' ? `${result?.total ?? ''} / ${fmt(rubricMax(content, grade.id))}`.trim() : (result?.grade ?? '');
  const sum = layoutRow(
    ctx,
    cols.widths,
    [
      { parts: [{ md: plain(content.mode === 'points' ? labels.total : labels.finalGrade), style: { size: s.size, color: c.ink, bold: true } }], span: cols.widths.length - 1, align: 'right', fill: c.band },
      { parts: [{ md: plain(sumText), style: { size: s.size, color: c.ink, bold: true } }], align: 'right', fill: c.white },
    ],
    s
  );
  const header = layoutHeader(ctx, sheet, grade, labels, intro, s);
  const body = sections.reduce((h, sec) => h + (sec.band?.height ?? 0) + sec.rows.reduce((a, r) => a + r.height, 0), 0);
  const height = header.height + head.height + body + sum.height + (content.mode === 'points' ? 24 : 0);
  return { s, header, head, sections, sum, height };
}

function drawGrade(ctx: Ctx, plan: GradePlan, sheet: RubricPdfSheet, gradeId: string, labels: RubricPdfLabels): void {
  const { s } = plan;
  drawHeader(ctx, plan.header, labels);
  paintBand(ctx, plan.head, s);
  for (const section of plan.sections) {
    // A section title stays with its first row.
    if (section.band) drawBodyRow(ctx, plan.head, section.band, s, Math.min(section.rows[0]?.height ?? 0, 3 * s.size * 1.2 + 2 * PAD_Y));
    for (const row of section.rows) drawBodyRow(ctx, plan.head, row, s);
  }
  drawBodyRow(ctx, plan.head, plan.sum, s);
  if (sheet.content.mode !== 'points') return;
  const grade = sheet.results?.[gradeId]?.grade;
  const label = ctx.fonts.safe(`${labels.finalGrade} ${grade ?? ''}`);
  const size = 10.5;
  const lineW = grade ? 0 : 1.6 * CM;
  const x = A4.width - MARGIN - lineW - ctx.fonts.bold.widthOfTextAtSize(label, size);
  if (ctx.y - 20 < MARGIN) newPage(ctx);
  const y = ctx.y - 16;
  ctx.page.drawText(label, { x, y, size, font: ctx.fonts.bold, color: ctx.c.ink });
  if (lineW) ctx.page.drawLine({ start: { x: A4.width - MARGIN - lineW, y: y - 1.5 }, end: { x: A4.width - MARGIN, y: y - 1.5 }, thickness: 0.5, color: ctx.c.ink });
  ctx.y = y - 6;
}

function paletteOf(lib: typeof import('pdf-lib')): Palette {
  const grey = (v: number) => lib.rgb(v, v, v);
  return {
    ink: grey(0.1),
    muted: grey(0.4),
    line: grey(0.6),
    head: lib.rgb(0.27, 0.31, 0.37),
    headInk: grey(1),
    band: lib.rgb(0.86, 0.885, 0.915),
    zebra: lib.rgb(0.955, 0.962, 0.972),
    empty: grey(0.86),
    tick: lib.rgb(0.76, 0.85, 0.97),
    white: grey(1),
  };
}

/** One PDF; each grade of each sheet starts a page, the intro only on a sheet's first. */
export async function renderRubricPdf(sheets: readonly RubricPdfSheet[], labels: RubricPdfLabels, loadFonts?: RubricPdfFonts): Promise<Uint8Array> {
  const lib = await import('pdf-lib');
  const pdf = await lib.PDFDocument.create();
  const fonts = loadFonts ? await loadFonts(lib, pdf) : await embedLabelFonts(lib, pdf);
  const ctx: Ctx = { lib, pdf, fonts, c: paletteOf(lib), page: undefined as unknown as PDFPage, y: 0 };
  for (const sheet of sheets) {
    const grades = sheet.content.grades.filter((g) => !sheet.gradeIds || sheet.gradeIds.includes(g.id));
    grades.forEach((grade, gi) => {
      let plan = planGrade(ctx, sheet, grade, labels, gi === 0, SIZES[0]);
      for (const size of SIZES.slice(1)) {
        if (plan.height <= ROOM) break;
        plan = planGrade(ctx, sheet, grade, labels, gi === 0, size);
      }
      newPage(ctx);
      drawGrade(ctx, plan, sheet, grade.id, labels);
    });
  }
  return pdf.save();
}
