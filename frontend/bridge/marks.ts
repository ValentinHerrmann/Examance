/** Pure geometry and layer rules of the agent's marks (issue #361, docs/dev/agent_bridge.md): page fractions to the viewer's stroke pixels, the exercise areas of a pinned print layout as page fractions, and which marks an agent write may replace. */
import { enlargedPageFactor } from '#lib/scan/scanViewport';
import { buildExerciseRegions, pageAndTop } from '#lib/grading/exerciseRegions';
import { isUnconfirmedAgentStroke } from '#lib/grading/agentSuggestions';
import type { OmrTemplatePayload } from '#lib/db/schema';
import type { ToolType, VectorStroke } from '#lib/grading/gradingStore';

/** Stroke pixels per A4 point: the grading viewer and the graded PDF render scans at pdf.js scale 2. */
const RENDER_SCALE = 2;

export const STAMP_TOOLS = ['check_full', 'check_half', 'check_quarter', 'minus_full', 'minus_half', 'minus_quarter', 'wrong', 'missing', 'wf', 'ff'] as const;
export const LINE_TOOLS = ['pen', 'line'] as const;

/** A text mark's height as a page fraction: bounds and default. */
export const TEXT_SIZE = { min: 0.01, max: 0.04, default: 0.018 } as const;

export interface PagePixels {
  width: number;
  height: number;
}

/** A scan page's size in stroke pixels, as `scanViewport` renders it: rotation applied, an upright A3 page at A4 geometry. */
export function pagePixels(widthPt: number, heightPt: number, rotation = 0): PagePixels {
  const turned = Math.abs(rotation) % 180 === 90;
  const w = turned ? heightPt : widthPt;
  const h = turned ? widthPt : heightPt;
  const scale = RENDER_SCALE * enlargedPageFactor(w, h);
  return { width: w * scale, height: h * scale };
}

export type Mark =
  | { tool: (typeof STAMP_TOOLS)[number]; page: number; x: number; y: number }
  | { tool: 'text'; page: number; x: number; y: number; text: string; size?: number }
  | { tool: (typeof LINE_TOOLS)[number]; page: number; points: { x: number; y: number }[] };

const round1 = (v: number) => Math.round(v * 10) / 10;
const round3 = (v: number) => Math.round(v * 1000) / 1000;

export interface MarkTarget {
  exerciseId: string;
  partLabel?: string;
}

/** The agent's marks as strokes on its target, unconfirmed; throws for a page the scan does not have. */
export function marksToStrokes(marks: readonly Mark[], pages: readonly PagePixels[], target: MarkTarget, newId: () => string): VectorStroke[] {
  return marks.map((mark) => {
    const size = pages[mark.page - 1];
    if (!size) throw new Error(`page ${mark.page}: the scan has ${pages.length} page(s)`);
    const px = (p: { x: number; y: number }) => ({ x: round1(p.x * size.width), y: round1(p.y * size.height) });
    const points = 'points' in mark ? mark.points.map(px) : [px(mark)];
    if (mark.tool === 'line' && points.length !== 2) throw new Error('a line has exactly two points');
    return {
      tool: mark.tool as ToolType,
      points,
      color: '#ef4444',
      ...(mark.tool === 'text' ? { text: mark.text, fontPx: round1((mark.size ?? TEXT_SIZE.default) * size.height) } : {}),
      exerciseId: target.exerciseId,
      ...(target.partLabel ? { partLabel: target.partLabel } : {}),
      pageNumber: mark.page,
      id: newId(),
      source: 'agent' as const,
    };
  });
}

export interface MarkView {
  tool: string;
  page: number;
  x?: number;
  y?: number;
  points?: { x: number; y: number }[];
  text?: string;
  size?: number;
  exercise_id?: string;
  part?: string;
  by: 'teacher' | 'ai';
  confirmed: boolean;
}

/** Stored strokes back as page fractions (the inverse of `marksToStrokes`); strokes on a page the scan lacks are left out. */
export function strokesToMarks(strokes: readonly VectorStroke[], pages: readonly PagePixels[]): MarkView[] {
  const out: MarkView[] = [];
  for (const s of strokes) {
    const page = s.pageNumber ?? 1;
    const size = pages[page - 1];
    if (!size || s.tool === 'eraser' || s.points.length === 0) continue;
    const toFrac = (p: { x: number; y: number }) => ({ x: round3(p.x / size.width), y: round3(p.y / size.height) });
    const line = s.tool === 'pen' || s.tool === 'line';
    const ai = s.source === 'agent';
    out.push({
      tool: s.tool,
      page,
      ...(line ? { points: s.points.map(toFrac) } : toFrac(s.points[0])),
      ...(s.tool === 'text' ? { text: s.text ?? '', size: round3((s.fontPx ?? 0) / size.height) } : {}),
      ...(s.exerciseId ? { exercise_id: s.exerciseId } : {}),
      ...(s.partLabel ? { part: s.partLabel } : {}),
      by: ai ? 'ai' : 'teacher',
      confirmed: !ai || !!s.confirmedAt,
    });
  }
  return out;
}

/** The layer after an agent write: its unconfirmed marks on this exercise and part give way to `next`; teacher marks and confirmed AI marks always stay. */
export function replaceAgentMarks(layer: readonly VectorStroke[], target: MarkTarget, next: readonly VectorStroke[]): VectorStroke[] {
  const mine = (s: VectorStroke) => isUnconfirmedAgentStroke(s) && s.exerciseId === target.exerciseId && (s.partLabel ?? '') === (target.partLabel ?? '');
  return [...layer.filter((s) => !mine(s)), ...next];
}

export interface LayoutArea {
  exercise_ids: string[];
  part?: string;
  page: number;
  /** From the page top, as a fraction of the page height. */
  top: number;
  bottom: number;
}

const frac = (value: number) => Math.round(value * 1000) / 1000;

/** One region's stretch on each page it covers, as page fractions. */
function regionPieces(region: { exerciseIds: string[]; partLabel: string | null; start: number; end: number }, pageHeights: number[]): LayoutArea[] {
  const from = pageAndTop(region.start);
  const to = pageAndTop(region.end);
  const pieces: LayoutArea[] = [];
  for (let page = from.page; page <= to.page; page++) {
    const height = pageHeights[page - 1] ?? 0;
    const top = page === from.page ? from.top : 0;
    const bottom = page === to.page ? to.top : height;
    if (height <= 0 || bottom <= top) continue;
    pieces.push({ exercise_ids: region.exerciseIds, ...(region.partLabel ? { part: region.partLabel } : {}), page, top: frac(top / height), bottom: frac(bottom / height) });
  }
  return pieces;
}

/** Every exercise and part area of a pinned layout, split per page, as page fractions; empty without score boxes. */
export function layoutAreas(payload: Pick<OmrTemplatePayload, 'pages' | 'positions'>): LayoutArea[] {
  const map = buildExerciseRegions(payload.pages, payload.positions ?? {});
  return map.regions.flatMap((region) => regionPieces(region, map.pageHeights));
}
