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
  question: { style: 'bold', px: 30, family: 'sans-serif', text: '?' },
};

/** A text mark's font: handwriting (Patrick Hand, `markFont.ts`), so a written correction reads as the teacher's, not as a machine's output. */
export const TEXT_MARK_FONT = { style: 'normal', face: 'Examance Hand', family: '"Examance Hand", cursive' } as const;
/** The teacher's three text sizes in stroke pixels (an A4 page is 1684 px high: about 0.014, 0.018 and 0.024 of it). */
export const TEXT_MARK_SIZES = { small: 24, normal: 30, large: 40 } as const;
/** Characters per line of a text mark and its most lines (the closing remark is always one line of `REMARK_MAX`). */
export const TEXT_MARK_MAX = 40;
export const TEXT_MARK_LINES = 3;
export const REMARK_MAX = 80;
/** Baseline distance of a text mark's lines per pixel of font size. */
export const TEXT_LINE_HEIGHT = 1.2;

/** Average advance of a glyph per pixel of font size, for the stamps' bold fonts and the narrower handwriting; estimates, since no font metrics exist outside a canvas. */
const ADVANCE = 0.62;
export const HAND_ADVANCE = 0.5;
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

/** A text mark's lines: its own line breaks, then words wrapped at `max` characters (longer words cut); blank lines dropped. The caller checks the count against `TEXT_MARK_LINES`. */
export function markLines(text: string, max = TEXT_MARK_MAX): string[] {
  return text.split('\n').flatMap((paragraph) => wrapParagraph(paragraph, max));
}

/** A word cut into pieces of at most `max` characters. */
function chunks(word: string, max: number): string[] {
  const out: string[] = [];
  for (let i = 0; i < word.length; i += max) out.push(word.slice(i, i + max));
  return out;
}

/** One paragraph's words, wrapped at `max` characters, longer words cut. */
function wrapParagraph(paragraph: string, max: number): string[] {
  const lines: string[] = [];
  let current = '';
  const pieces = paragraph.split(' ').filter(Boolean).flatMap((word) => chunks(word, max));
  for (const piece of pieces) {
    if (current && current.length + 1 + piece.length <= max) current += ` ${piece}`;
    else {
      if (current) lines.push(current);
      current = piece;
    }
  }
  if (current) lines.push(current);
  return lines;
}

/** The lines a text stroke draws: the closing remark as its one line, any other text mark wrapped; capped like the teacher's input, since an agent-written layer is not (#462). */
export function strokeLines(stroke: Pick<VectorStroke, 'text' | 'remark'>): string[] {
  const text = String(stroke.text ?? '');
  return stroke.remark ? [text.slice(0, REMARK_MAX)] : markLines(text).slice(0, TEXT_MARK_LINES);
}

/** A text mark's font size, within the teacher's largest size. */
export function markFontPx(stroke: Pick<VectorStroke, 'fontPx'>): number {
  const px = stroke.fontPx;
  return typeof px === 'number' && Number.isFinite(px) && px > 0 ? Math.min(px, TEXT_MARK_SIZES.large) : TEXT_MARK_SIZES.normal;
}

/** A decrypted annotation layer; strokes without points (a damaged or agent-written layer) are dropped, so one bad stroke never breaks a page (#462). @throws when the layer is not a list of strokes. */
export function parseStrokeLayer(bytes: Uint8Array): VectorStroke[] {
  const raw: unknown = JSON.parse(new TextDecoder().decode(bytes));
  if (!Array.isArray(raw)) throw new Error('Annotation layer is not a list of strokes');
  return raw.filter((st): st is VectorStroke => Array.isArray(st?.points) && st.points.length > 0);
}

/** Box of text starting at x on baseline y. */
function textBox(x: number, y: number, px: number, text: string, advance = ADVANCE): Box {
  return { left: x, top: y - 0.78 * px, right: x + advance * px * [...text].length, bottom: y + 0.22 * px };
}

const pad = (b: Box): Box => ({ left: b.left - PAD, top: b.top - PAD, right: b.right + PAD, bottom: b.bottom + PAD });

/** The area a stroke covers in stroke pixels; null for a stroke without points. */
export function markBox(stroke: Pick<VectorStroke, 'tool' | 'points' | 'text' | 'fontPx' | 'remark'>): Box | null {
  const p = stroke.points[0];
  if (!p) return null;
  if (stroke.tool === 'text') {
    const px = markFontPx(stroke);
    const lines = strokeLines(stroke);
    const widest = lines.reduce((a, b) => (b.length > a.length ? b : a), '');
    const box = textBox(p.x, p.y, px, widest, HAND_ADVANCE);
    // A closing remark ends at its point (drawn right-aligned).
    if (stroke.remark) Object.assign(box, { left: 2 * p.x - box.right, right: p.x });
    return pad({ ...box, bottom: box.bottom + Math.max(0, lines.length - 1) * TEXT_LINE_HEIGHT * px });
  }
  const label = LABEL_STAMPS[stroke.tool];
  if (label) return pad(textBox(p.x, p.y, label.px, label.text));
  const shape = SHAPES[stroke.tool];
  if (shape) return pad({ left: p.x + shape.left, top: p.y + shape.top, right: p.x + shape.right, bottom: p.y + shape.bottom });
  const xs = stroke.points.map((q) => q.x);
  const ys = stroke.points.map((q) => q.y);
  return pad({ left: Math.min(...xs), top: Math.min(...ys), right: Math.max(...xs), bottom: Math.max(...ys) });
}
