/** Pure geometry of the grading marks (issue #361): the text stamps' fonts and the extent each mark covers in stroke pixels, shared by the renderer and the connector's overlap check. No DOM. */
import type { ToolType, VectorStroke } from './gradingStore';

export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** Stamps drawn as text: font style, size in pixels, family and the text. */
export const LABEL_STAMPS: Partial<Record<ToolType, { style: string; px: number; family: string; text: string }>> = {
  minus_full: { style: 'bold', px: 26, family: 'sans-serif', text: '-1BE' },
  minus_half: { style: 'bold', px: 26, family: 'sans-serif', text: '-0,5BE' },
  minus_quarter: { style: 'bold', px: 26, family: 'sans-serif', text: '-0,25BE' },
  wrong: { style: 'bold italic', px: 30, family: 'serif', text: 'f' },
  cross: { style: 'bold italic', px: 30, family: 'serif', text: 'f' },
  wf: { style: 'bold', px: 24, family: 'sans-serif', text: 'WF' },
  ff: { style: 'bold', px: 24, family: 'sans-serif', text: 'FF' },
};

/** A text mark's font: handwriting (Patrick Hand, `markFont.ts`), so a written correction reads as the teacher's, not as a machine's output. */
export const TEXT_MARK_FONT = { style: 'normal', face: 'Examance Hand', family: '"Examance Hand", cursive' } as const;
/** The teacher's three text sizes in stroke pixels (an A4 page is 1684 px high: about 0.014, 0.018 and 0.024 of it). */
export const TEXT_MARK_SIZES = { small: 24, normal: 30, large: 40 } as const;
export const TEXT_MARK_MAX = 40;

/** Average advance of a glyph per pixel of font size, for the stamps' bold fonts and the narrower handwriting; estimates, since no font metrics exist outside a canvas. */
const ADVANCE = 0.62;
const HAND_ADVANCE = 0.5;
/** Half the ink line width, added around every shape. */
const PAD = 2;

/** Extent of the glyph shapes around the anchor, from `omrOverlay.ts` at size 30. */
const SHAPES: Partial<Record<ToolType, Box>> = {
  check_full: { left: -14, top: -18, right: 16, bottom: 10 },
  check: { left: -14, top: -18, right: 16, bottom: 10 },
  check_half: { left: -14, top: -18, right: 16, bottom: 10 },
  check_quarter: { left: -14, top: -18, right: 16, bottom: 10 },
  missing: { left: -15, top: -18, right: 15, bottom: 4 },
};

/** Box of text starting at x on baseline y. */
function textBox(x: number, y: number, px: number, text: string, advance = ADVANCE): Box {
  return { left: x, top: y - 0.78 * px, right: x + advance * px * [...text].length, bottom: y + 0.22 * px };
}

const pad = (b: Box): Box => ({ left: b.left - PAD, top: b.top - PAD, right: b.right + PAD, bottom: b.bottom + PAD });

/** The area a stroke covers in stroke pixels; null for a stroke without points. */
export function markBox(stroke: Pick<VectorStroke, 'tool' | 'points' | 'text' | 'fontPx'>): Box | null {
  const p = stroke.points[0];
  if (!p) return null;
  if (stroke.tool === 'text') return pad(textBox(p.x, p.y, stroke.fontPx ?? TEXT_MARK_SIZES.normal, stroke.text ?? '', HAND_ADVANCE));
  const label = LABEL_STAMPS[stroke.tool];
  if (label) return pad(textBox(p.x, p.y, label.px, label.text));
  const shape = SHAPES[stroke.tool];
  if (shape) return pad({ left: p.x + shape.left, top: p.y + shape.top, right: p.x + shape.right, bottom: p.y + shape.bottom });
  const xs = stroke.points.map((q) => q.x);
  const ys = stroke.points.map((q) => q.y);
  return pad({ left: Math.min(...xs), top: Math.min(...ys), right: Math.max(...xs), bottom: Math.max(...ys) });
}
