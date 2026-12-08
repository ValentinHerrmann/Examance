/** A seating plan as a self-contained SVG for export (docs/dev/participation.md "Export"): title, board, tables drawn as one outline per table, a name per seat. Pure (no DOM), white background, literal colours, only `rect`, `line` and `text`, so `svgToPng`/`svgToPdf` in `chartExport.ts` take it as is. The drawing hugs its content: no padding beyond half a stroke. */
import type { SeatingPlan } from '#lib/db/schema';
import { seatLabels } from '#lib/utils/studentQr';
import { cellKey, outerEdges, tableIndex, usedCells, type Edge, type SeatNames, type Seats } from './seating';

/** Width of *text* at font *size* (px); the export passes the embedded font's metrics (`pdf/unicodeFont.ts`), tests an estimate. */
export type Measure = (text: string, size: number) => number;

export interface SeatingSvgOptions {
  title: string;
  subtitle?: string;
  /** The board's caption ("Tafel"). */
  front: string;
  measure?: Measure;
  /** Nicknames by student id, shown instead of the name. */
  seatNames?: SeatNames;
}

const SEAT_W = 96;
/** Seats widen for the longest first label up to this, then labels shrink and shorten. */
const MAX_SEAT_W = 192;
const LABEL_PAD = 8;
const SEAT_H = 56;
const STROKE = 2;
const NAME_SIZE = 13;
const MIN_NAME_SIZE = 8;
const TITLE_SIZE = 22;
const SUBTITLE_SIZE = 14;
const BOARD_H = 28;
const GAP = 12;
const INK = '#171717';
const MUTED = '#525252';
const TABLE_FILL = '#f5f5f5';
const BOARD_FILL = '#e5e5e5';
const DIVIDER = '#d4d4d4';

/** Helvetica averages about 0.55 em per character; good enough where nothing can measure. */
export const estimateWidth: Measure = (text, size) => text.length * size * 0.55;

const escapeXml = (text: string): string =>
  text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');

/** The first of *labels* (longest first) that fits *width* at the largest size down to *min*, each label tried at full size before the next; else the last cut with an ellipsis at *min*. */
export function fitLabel(labels: string | readonly string[], width: number, size: number, min: number, measure: Measure): { text: string; size: number } {
  const all = typeof labels === 'string' ? [labels] : labels;
  for (const label of all) if (measure(label, size) <= width) return { text: label, size };
  const text = all[all.length - 1] ?? '';
  for (let s = size; s >= min; s--) if (measure(text, s) <= width) return { text, size: s };
  let cut = text;
  while (cut.length > 1 && measure(`${cut}…`, min) > width) cut = cut.slice(0, -1);
  return { text: cut.length < text.length ? `${cut}…` : cut, size: min };
}

function textEl(x: number, y: number, size: number, fill: string, text: string, bold = false): string {
  return `<text x="${x}" y="${y}" font-size="${size}"${bold ? ' font-weight="700"' : ''} fill="${fill}" text-anchor="middle">${escapeXml(text)}</text>`;
}

/** One table cell: fill, a faint divider to a seat of the same table (end and bottom, so each is drawn once), the table's outline and the name. */
function seatParts(x: number, top: number, w: number, outer: readonly Edge[], labels: readonly string[] | undefined, measure: Measure): string[] {
  const edges = { top: [x, top, x + w, top], bottom: [x, top + SEAT_H, x + w, top + SEAT_H], start: [x, top, x, top + SEAT_H], end: [x + w, top, x + w, top + SEAT_H] } as const;
  const line = (edge: Edge, stroke: string, width: number) => {
    const [x1, y1, x2, y2] = edges[edge];
    return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${stroke}" stroke-width="${width}" stroke-linecap="round"/>`;
  };
  const parts = [`<rect x="${x}" y="${top}" width="${w}" height="${SEAT_H}" fill="${TABLE_FILL}"/>`];
  for (const edge of (['end', 'bottom'] as const).filter((e) => !outer.includes(e))) parts.push(line(edge, DIVIDER, 1));
  for (const edge of outer) parts.push(line(edge, MUTED, STROKE));
  if (labels?.length) {
    const fit = fitLabel(labels, w - LABEL_PAD, NAME_SIZE, MIN_NAME_SIZE, measure);
    parts.push(textEl(x + w / 2, top + SEAT_H / 2 + fit.size * 0.35, fit.size, INK, fit.text, true));
  }
  return parts;
}

/** The plan with *seats* (today's, see `effectiveSeats`) and the students' *names* by id. */
export function seatingSvg(plan: Pick<SeatingPlan, 'cols' | 'rows' | 'front' | 'cells'>, seats: Seats, names: ReadonlyMap<string, string>, options: SeatingSvgOptions): string {
  const measure = options.measure ?? estimateWidth;
  const used = usedCells(plan);
  const tables = tableIndex(plan.cells);
  const rows = used.cols ? used.cells.length / used.cols : 0;
  const c0 = used.cells[0]?.c ?? 0;
  const r0 = used.cells[0]?.r ?? 0;
  const classmates = [...names.values()];
  const labelsOf = (id: string | undefined) => (id && names.has(id) ? seatLabels(names.get(id)!, classmates, options.seatNames?.[id]) : undefined);
  const placed = used.cells.flatMap(({ c, r }) => {
    const key = cellKey(c, r);
    return tables.has(key) ? [{ c, r, labels: labelsOf(seats[key]) }] : [];
  });
  const widest = Math.max(0, ...placed.map((p) => (p.labels ? measure(p.labels[0], NAME_SIZE) + LABEL_PAD : 0)));
  const seatW = Math.ceil(Math.min(MAX_SEAT_W, Math.max(SEAT_W, widest)));
  const gridW = used.cols * seatW;
  const gridH = rows * SEAT_H;
  const titleW = measure(options.title, TITLE_SIZE);
  const subtitleW = options.subtitle ? measure(options.subtitle, SUBTITLE_SIZE) : 0;
  const width = Math.ceil(Math.max(gridW + STROKE, titleW, subtitleW));
  const mid = width / 2;
  const parts: string[] = [];

  let y = TITLE_SIZE;
  parts.push(textEl(mid, y - 4, TITLE_SIZE, INK, options.title, true));
  if (options.subtitle) {
    y += SUBTITLE_SIZE + 6;
    parts.push(textEl(mid, y - 3, SUBTITLE_SIZE, MUTED, options.subtitle));
  }
  y += GAP;

  const board = (top: number) => {
    parts.push(`<rect x="${(width - gridW) / 2}" y="${top}" width="${gridW}" height="${BOARD_H}" fill="${BOARD_FILL}"/>`);
    parts.push(textEl(mid, top + BOARD_H / 2 + 4, 12, MUTED, options.front));
  };
  if (plan.front === 'top') {
    board(y);
    y += BOARD_H + GAP;
  }

  const x0 = (width - gridW) / 2;
  const y0 = y + STROKE / 2;
  for (const { c, r, labels } of placed) {
    parts.push(...seatParts(x0 + (c - c0) * seatW, y0 + (r - r0) * SEAT_H, seatW, outerEdges(tables, c, r), labels, measure));
  }
  y = y0 + gridH + STROKE / 2;

  if (plan.front === 'bottom') {
    y += GAP;
    board(y);
    y += BOARD_H;
  }
  const height = Math.ceil(y);
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" font-family="Liberation Sans, Arial, Helvetica, sans-serif">`,
    `<title>${escapeXml(options.title)}</title>`,
    `<rect x="0" y="0" width="${width}" height="${height}" fill="#ffffff"/>`,
    ...parts,
    '</svg>',
  ].join('\n');
}

/** Landscape for a drawing wider than tall, else portrait. */
export function recommendedOrientation(svg: string): 'portrait' | 'landscape' {
  const [, , w, h] = /viewBox="([^"]+)"/.exec(svg)?.[1].split(' ').map(Number) ?? [];
  return w > h ? 'landscape' : 'portrait';
}
