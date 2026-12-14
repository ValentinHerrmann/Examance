import type { VectorStroke } from '#lib/grading/gradingStore';
import { drawCheckmark, drawMissingSymbol } from '#lib/grading/omrOverlay';
import { isUnconfirmedAgentStroke } from '#lib/grading/agentSuggestions';
import { LABEL_STAMPS, strokeLines, TEXT_LINE_HEIGHT, TEXT_MARK_FONT, TEXT_MARK_SIZES } from '#lib/grading/strokeGeometry';

/** The part of a 2D canvas context the stroke shapes use, so a PDF writer can stand in for a canvas (the connector's preview, issue #361). */
export type StrokeContext = Pick<
  CanvasRenderingContext2D,
  'beginPath' | 'moveTo' | 'lineTo' | 'stroke' | 'fillText' | 'font' | 'textAlign' | 'strokeStyle' | 'fillStyle' | 'lineWidth' | 'lineCap' | 'lineJoin' | 'setLineDash'
>;

const INK = '#ef4444';
/** Unconfirmed AI marks (issue #361): orange like the red ink's neighbour, so they read as marks but not as the teacher's. Scans are white paper in both themes, so no dark variant. */
const AI_INK = '#f97316';
const AI_DASH = [10, 7];

function line(ctx: StrokeContext, x1: number, y1: number, x2: number, y2: number) {
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
}

function label(ctx: StrokeContext, font: string, text: string, x: number, y: number) {
  ctx.font = font;
  ctx.fillText(text, x, y);
}

function inkStyle(ctx: StrokeContext, color = INK, width = 4) {
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = width;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
}

/** Draws only the points of a pen stroke from index `from` on, so a live stroke costs one segment per frame instead of a page redraw. */
export function drawPenSegment(ctx: CanvasRenderingContext2D, points: readonly { x: number; y: number }[], from: number): void {
  if (points.length === 0) return;
  inkStyle(ctx);
  const start = Math.max(0, from - 1);
  ctx.beginPath();
  ctx.moveTo(points[start].x, points[start].y);
  if (points.length === 1) ctx.lineTo(points[0].x, points[0].y);
  for (let i = start + 1; i < points.length; i++) ctx.lineTo(points[i].x, points[i].y);
  ctx.stroke();
}

/** Draws the persisted annotation strokes of one page in canvas pixel space. The single renderer for the grading overlay and the graded-PDF export, so both look identical. */
export function drawStrokes(ctx: StrokeContext, strokes: VectorStroke[], page: number, color = INK, width = 4): void {
  for (const stroke of strokes) {
    if ((stroke.pageNumber ?? 1) !== page) continue;
    // A glow keeps its own colour; otherwise an unconfirmed AI mark is orange, pen and line dashed.
    const ai = color === INK && isUnconfirmedAgentStroke(stroke);
    inkStyle(ctx, ai ? AI_INK : color, width);
    ctx.setLineDash(ai && (stroke.tool === 'pen' || stroke.tool === 'line') ? AI_DASH : []);
    drawStroke(ctx, stroke);
  }
  ctx.setLineDash([]);
}

function drawStroke(ctx: StrokeContext, stroke: VectorStroke): void {
  // A stroke without points (a damaged or agent-written layer) draws nothing instead of breaking the whole page.
  const pts = Array.isArray(stroke.points) ? stroke.points : [];
  const p = pts[0];
  if (!p) return;
  switch (stroke.tool) {
    case 'pen':
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
      ctx.stroke();
      break;
    case 'line':
      if (pts.length >= 2) line(ctx, p.x, p.y, pts[1].x, pts[1].y);
      break;
    case 'check_full':
    case 'check':
      drawCheckmark(ctx, p.x, p.y);
      break;
    case 'check_half':
      drawCheckmark(ctx, p.x, p.y);
      line(ctx, p.x + 1, p.y - 12, p.x + 11, p.y - 2);
      break;
    case 'check_quarter':
      drawCheckmark(ctx, p.x, p.y);
      line(ctx, p.x - 2, p.y - 13, p.x + 8, p.y - 3);
      line(ctx, p.x + 5, p.y - 13, p.x + 15, p.y - 3);
      break;
    case 'missing':
      drawMissingSymbol(ctx, p.x, p.y);
      break;
    case 'text': {
      const px = stroke.fontPx ?? TEXT_MARK_SIZES.normal;
      // A closing remark's point is where its text ends: it sits flush with the score table's right edge.
      ctx.textAlign = stroke.remark ? 'right' : 'left';
      strokeLines(stroke).forEach((text, i) => label(ctx, `${TEXT_MARK_FONT.style} ${px}px ${TEXT_MARK_FONT.family}`, text, p.x, p.y + i * TEXT_LINE_HEIGHT * px));
      ctx.textAlign = 'left';
      break;
    }
    default: {
      const stamp = LABEL_STAMPS[stroke.tool];
      if (stamp) label(ctx, `${stamp.style} ${stamp.px}px ${stamp.family}`, stamp.text, p.x, p.y);
    }
  }
}

/** Marks about to vanish (scratch-out, issue #330): the same shapes in `color`, thicker and with a soft halo. */
export function drawGlow(ctx: CanvasRenderingContext2D, strokes: VectorStroke[], page: number, color: string): void {
  ctx.save();
  ctx.shadowColor = color;
  ctx.shadowBlur = 18;
  drawStrokes(ctx, strokes, page, color, 7);
  ctx.restore();
}

/** The active tool as a faint shadow under the hovering pen or mouse (issue #394): the stamp, a caret where text starts, a dot for pen and line, the eraser's reach as a circle. */
export function drawMarkGhost(ctx: CanvasRenderingContext2D, stroke: VectorStroke, page: number, eraserRadius: number): void {
  const p = stroke.points[0];
  if (!p) return;
  ctx.save();
  ctx.globalAlpha = 0.35;
  if (stroke.tool === 'pen' || stroke.tool === 'line') {
    ctx.globalAlpha = 0.6;
    ctx.fillStyle = stroke.color;
    ctx.beginPath();
    ctx.arc(p.x, p.y, 4, 0, 2 * Math.PI);
    ctx.fill();
  } else if (stroke.tool === 'eraser') {
    inkStyle(ctx, '#64748b', 2);
    ctx.beginPath();
    ctx.arc(p.x, p.y, eraserRadius, 0, 2 * Math.PI);
    ctx.stroke();
  } else if (stroke.tool === 'text') {
    const px = stroke.fontPx ?? TEXT_MARK_SIZES.normal;
    inkStyle(ctx, INK, 2);
    line(ctx, p.x, p.y - 0.78 * px, p.x, p.y + 0.22 * px);
  } else {
    drawStrokes(ctx, [stroke], page);
  }
  ctx.restore();
}
