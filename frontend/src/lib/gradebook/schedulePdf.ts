/** The printed plan of a presentation or project (issue #387): per day a table of slot number, group or student, members and topic. Labels come in translated; pdf-lib is loaded lazily. No stores. */
import type { PDFFont, PDFPage } from 'pdf-lib';
import { A4, CM, embedLabelFonts, wrapText } from '#lib/pdf/labelKit';

export interface ScheduleDay {
  /** The day as printed, or the "not scheduled" label. */
  heading: string;
  rows: { name: string; members: string; topic: string }[];
}

export interface SchedulePdfLabels {
  number: string;
  name: string;
  members: string;
  topic: string;
}

const MARGIN = 1.5 * CM;
const SIZE = 9;
const LEADING = SIZE * 1.3;
const PAD = 3;
const WIDTH = A4.width - 2 * MARGIN;
const COLUMNS = [0.07, 0.25, 0.38, 0.3].map((f) => f * WIDTH);

/** One PDF: the title, then each day with its slots numbered in plan order. */
export async function renderSchedulePdf(title: string, days: readonly ScheduleDay[], labels: SchedulePdfLabels): Promise<Uint8Array> {
  const lib = await import('pdf-lib');
  const pdf = await lib.PDFDocument.create();
  const fonts = await embedLabelFonts(lib, pdf);
  let page: PDFPage = pdf.addPage([A4.width, A4.height]);
  let y = A4.height - MARGIN;
  const fresh = (height: number) => {
    if (y - height >= MARGIN) return;
    page = pdf.addPage([A4.width, A4.height]);
    y = A4.height - MARGIN;
  };
  const row = (texts: string[], font: PDFFont, fill = false) => {
    const wrapped = texts.map((t, i) => wrapText(font, fonts.safe(t), SIZE, COLUMNS[i] - 2 * PAD));
    const height = Math.max(1, ...wrapped.map((w) => w.length)) * LEADING + 2 * PAD;
    fresh(height);
    let x = MARGIN;
    wrapped.forEach((lines, i) => {
      page.drawRectangle({ x, y: y - height, width: COLUMNS[i], height, borderWidth: 0.5, borderColor: lib.rgb(0.3, 0.3, 0.3), color: fill ? lib.rgb(0.92, 0.92, 0.92) : undefined });
      lines.forEach((line, li) => page.drawText(line, { x: x + PAD, y: y - PAD - SIZE - li * LEADING, size: SIZE, font }));
      x += COLUMNS[i];
    });
    y -= height;
  };
  page.drawText(fonts.safe(title), { x: MARGIN, y: y - 14, size: 14, font: fonts.bold });
  y -= 28;
  let n = 0;
  for (const day of days) {
    fresh(3 * LEADING + 20);
    page.drawText(fonts.safe(day.heading), { x: MARGIN, y: y - 11, size: 11, font: fonts.bold });
    y -= 18;
    row([labels.number, labels.name, labels.members, labels.topic], fonts.bold, true);
    for (const r of day.rows) row([String(++n), r.name, r.members, r.topic], fonts.regular);
    y -= 12;
  }
  return pdf.save();
}
