/** Printed lines of a blank exam sheet (issue #361), from pdf.js text content: where exercise text and code listings sit, so AI marks keep off them. Pure. */
import type { OmrPrintedLine } from '#lib/db/schema';

/** The fields of a pdf.js `TextItem` used here. */
export interface PrintedTextItem {
  str: string;
  /** [a, b, c, d, e, f]: e/f is the baseline start in PDF points. */
  transform: number[];
  width: number;
  height: number;
  fontName: string;
}

/** Items on one baseline closer than this many font heights join one line. */
const JOIN_GAP = 1.5;
/** Baselines this close (points) count as the same line. */
const SAME_BASELINE = 1.5;

type Rect = [number, number, number, number];

/** One rect per run of printed text on a baseline; `code` when the run's font is monospaced (`styles[fontName].fontFamily`). */
export function printedLines(items: readonly PrintedTextItem[], styles: Record<string, { fontFamily?: string }>): OmrPrintedLine[] {
  const boxes = items
    .filter((it) => it.str.trim() !== '' && it.width > 0)
    .map((it) => {
      const size = it.height || Math.hypot(it.transform[2], it.transform[3]) || 10;
      const x = it.transform[4];
      const y = it.transform[5];
      const kind: OmrPrintedLine['kind'] = styles[it.fontName]?.fontFamily === 'monospace' ? 'code' : 'text';
      return { kind, size, baseline: y, rect: [x, y - 0.25 * size, x + it.width, y + 0.85 * size] as Rect };
    })
    .sort((a, b) => b.baseline - a.baseline || a.rect[0] - b.rect[0]);
  const lines: { kind: OmrPrintedLine['kind']; size: number; baseline: number; rect: Rect }[] = [];
  for (const box of boxes) {
    const last = lines.at(-1);
    const joins = last && last.kind === box.kind && Math.abs(last.baseline - box.baseline) <= SAME_BASELINE && box.rect[0] - last.rect[2] <= JOIN_GAP * Math.max(last.size, box.size);
    if (!last || !joins) {
      lines.push({ ...box, rect: [...box.rect] });
      continue;
    }
    last.rect = [Math.min(last.rect[0], box.rect[0]), Math.min(last.rect[1], box.rect[1]), Math.max(last.rect[2], box.rect[2]), Math.max(last.rect[3], box.rect[3])];
    last.size = Math.max(last.size, box.size);
  }
  const round = (v: number) => Math.round(v * 10) / 10;
  return lines.map((l) => ({ kind: l.kind, rect: l.rect.map(round) as Rect }));
}
