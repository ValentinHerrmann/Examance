import type { VectorStroke } from '#lib/grading/gradingStore';
import { drawCheckmark, drawMissingSymbol } from '#lib/grading/omrOverlay';
import { isUnconfirmedAgentStroke } from '#lib/grading/agentSuggestions';

const INK = '#ef4444';
/** Unconfirmed AI marks (issue #361): orange like the red ink's neighbour, so they read as marks but not as the teacher's. Scans are white paper in both themes, so no dark variant. */
const AI_INK = '#f97316';
const AI_DASH = [10, 7];

function line(ctx: CanvasRenderingContext2D, x1: number, y1: number, x2: number, y2: number) {
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
}

function label(ctx: CanvasRenderingContext2D, font: string, text: string, x: number, y: number) {
  ctx.font = font;
  ctx.fillText(text, x, y);
}

function inkStyle(ctx: CanvasRenderingContext2D, color = INK, width = 4) {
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
export function drawStrokes(ctx: CanvasRenderingContext2D, strokes: VectorStroke[], page: number, color = INK, width = 4): void {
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

function drawStroke(ctx: CanvasRenderingContext2D, stroke: VectorStroke): void {
  const pts = stroke.points;
  const p = pts[0];
  switch (stroke.tool) {
    case 'pen':
      ctx.beginPath();
      if (p) ctx.moveTo(p.x, p.y);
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
    case 'minus_full':
      label(ctx, 'bold 26px sans-serif', '-1BE', p.x, p.y);
      break;
    case 'minus_half':
      label(ctx, 'bold 26px sans-serif', '-0,5BE', p.x, p.y);
      break;
    case 'minus_quarter':
      label(ctx, 'bold 26px sans-serif', '-0,25BE', p.x, p.y);
      break;
    case 'wrong':
    case 'cross':
      label(ctx, 'bold italic 30px serif', 'f', p.x, p.y);
      break;
    case 'missing':
      drawMissingSymbol(ctx, p.x, p.y);
      break;
    case 'wf':
      label(ctx, 'bold 24px sans-serif', 'WF', p.x, p.y);
      break;
    case 'ff':
      label(ctx, 'bold 24px sans-serif', 'FF', p.x, p.y);
      break;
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
