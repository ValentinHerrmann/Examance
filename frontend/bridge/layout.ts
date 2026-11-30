/** The pinned print layout as page fractions for the agent (issue #361, docs/dev/agent_bridge.md): exercise areas, answer fields, free zones, alignment and the overlap check of new marks. Pure. */
import { buildExerciseRegions, pageAndTop } from '#lib/grading/exerciseRegions';
import { markBox } from '#lib/grading/strokeGeometry';
import type { ExerciseScoreRecord, OmrPageTemplate, OmrTemplatePayload } from '#lib/db/schema';
import type { VectorStroke } from '#lib/grading/gradingStore';
import type { PagePixels } from './marks';

export interface FracRect {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

export interface LayoutArea {
  exercise_ids: string[];
  part?: string;
  page: number;
  /** From the page top, as a fraction of the page height. */
  top: number;
  bottom: number;
}

const round3 = (value: number) => Math.round(value * 1000) / 1000;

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
    pieces.push({ exercise_ids: region.exerciseIds, ...(region.partLabel ? { part: region.partLabel } : {}), page, top: round3(top / height), bottom: round3(bottom / height) });
  }
  return pieces;
}

/** Every exercise and part area of a pinned layout, split per page, as page fractions; empty without score boxes. */
export function layoutAreas(payload: Pick<OmrTemplatePayload, 'pages' | 'positions'>): LayoutArea[] {
  const map = buildExerciseRegions(payload.pages, payload.positions ?? {});
  return map.regions.flatMap((region) => regionPieces(region, map.pageHeights));
}

/** A PDF rect (points, origin bottom left) of a template page as page fractions from the top left, moved by the page's measured offset. */
function fracOf(rect: readonly number[], page: OmrPageTemplate, shift = { dx: 0, dy: 0 }): FracRect {
  const [x0, y0, x1, y1] = rect;
  return {
    left: round3(Math.min(x0, x1) / page.pageWidthPt + shift.dx),
    right: round3(Math.max(x0, x1) / page.pageWidthPt + shift.dx),
    top: round3(1 - Math.max(y0, y1) / page.pageHeightPt + shift.dy),
    bottom: round3(1 - Math.min(y0, y1) / page.pageHeightPt + shift.dy),
  };
}

export type Alignment = 'measured' | 'unmeasured' | 'uncertain' | 'mismatch';

export interface PageAlignment {
  aligned: Alignment;
  /** Where the scan sits against the printed layout, as page fractions (measured from the MC boxes the scan reader found). */
  offset?: { dx: number; dy: number };
}

const median = (values: number[]) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];

/** How well the printed layout fits each scan page: a page shape that differs by more than 2 % is a mismatch; the scan reader's MC readings give a measured offset, or flag the page as uncertain. */
export function pageAlignment(template: readonly OmrPageTemplate[], pages: readonly PagePixels[], rows: readonly ExerciseScoreRecord[]): PageAlignment[] {
  return pages.map((size, i) => {
    const tpl = template[i];
    if (!tpl) return { aligned: 'mismatch' };
    const ratio = size.width / size.height;
    const printed = tpl.pageWidthPt / tpl.pageHeightPt;
    if (Math.abs(ratio - printed) / printed > 0.02) return { aligned: 'mismatch' };
    const metas = rows.map((r) => r.omrMeta).filter((m) => m?.source === 'omr' && m.detections?.pageIndex === i);
    if (metas.some((m) => m?.alignmentUncertain || m?.templateMismatch)) return { aligned: 'uncertain' };
    const dx: number[] = [];
    const dy: number[] = [];
    for (const m of metas) {
      for (const b of m?.detections?.bubbles ?? []) {
        const printedBox = tpl.bubbles.find((p) => p.exerciseId === rows.find((r) => r.omrMeta === m)?.exerciseId && p.optionIndex === b.optionIndex);
        if (!printedBox) continue;
        const want = fracOf(printedBox.rect, tpl);
        dx.push((b.rect[0] + b.rect[2]) / 2 - (want.left + want.right) / 2);
        dy.push((b.rect[1] + b.rect[3]) / 2 - (want.top + want.bottom) / 2);
      }
    }
    if (dx.length === 0) return { aligned: 'unmeasured' };
    return { aligned: 'measured', offset: { dx: round3(median(dx)), dy: round3(median(dy)) } };
  });
}

export interface LayoutField extends FracRect {
  type: 'gap' | 'line' | 'box';
  page: number;
  exercise_id?: string;
  part?: string;
}

export interface PrintedArea extends FracRect {
  kind: 'instruction' | 'code';
  page: number;
}

export interface PageLayout {
  fields: LayoutField[];
  printed: PrintedArea[];
  /** Everything a mark must not cover: printed text and code, box fields, score boxes, MC boxes and corner marks. */
  obstacles: (FracRect & { page: number })[];
}

/** Whether the pinned layout recorded answer fields and printed text (captured after issue #361). */
export function hasDetailedLayout(payload: Pick<OmrTemplatePayload, 'pages'>): boolean {
  return payload.pages.some((p) => p.answerFields !== undefined && p.printed !== undefined);
}

/** The part a field belongs to: the part area of its exercise on its page that holds its centre. */
function partOf(field: LayoutField, areas: readonly LayoutArea[]): string | undefined {
  const middle = (field.top + field.bottom) / 2;
  return areas.find((a) => a.part && a.page === field.page && field.exercise_id && a.exercise_ids.includes(field.exercise_id) && a.top <= middle && middle <= a.bottom)?.part;
}

/** Answer fields, printed lines and obstacles of the scan's pages, moved by each page's measured offset. */
export function pageLayout(payload: Pick<OmrTemplatePayload, 'pages'>, areas: readonly LayoutArea[], alignment: readonly PageAlignment[]): PageLayout {
  const out: PageLayout = { fields: [], printed: [], obstacles: [] };
  alignment.forEach((a, i) => {
    const tpl = payload.pages[i];
    if (!tpl || a.aligned === 'mismatch') return;
    const page = i + 1;
    const at = (rect: readonly number[]) => ({ ...fracOf(rect, tpl, a.offset), page });
    for (const f of tpl.answerFields ?? []) {
      const field: LayoutField = { type: f.type, ...at(f.rect), ...(f.exerciseId ? { exercise_id: f.exerciseId } : {}) };
      const part = partOf(field, areas);
      out.fields.push(part ? { ...field, part } : field);
      if (f.type === 'box') out.obstacles.push(at(f.rect));
    }
    for (const line of tpl.printed ?? []) {
      const area = at(line.rect);
      out.printed.push({ kind: line.kind === 'code' ? 'code' : 'instruction', ...area });
      out.obstacles.push(area);
    }
    for (const r of [...(tpl.scoreBoxes ?? []), ...tpl.bubbles, ...tpl.fiducials]) out.obstacles.push(at(r.rect));
  });
  return out;
}

/** Free zones narrower or lower than this (page fractions) are dropped. */
const MIN_ZONE = { width: 0.05, height: 0.012 };
/** Strip along the page edges kept free of marks (scanner borders, corner marks). */
export const EDGE = 0.02;

/** The x-stretches of [EDGE, 1 - EDGE] that no blocker covers. */
function freeIntervals(blocked: readonly FracRect[]): [number, number][] {
  const spans = blocked.map((b) => [Math.max(EDGE, b.left), Math.min(1 - EDGE, b.right)] as [number, number]).filter(([l, r]) => r > l).sort((a, b) => a[0] - b[0]);
  const free: [number, number][] = [];
  let x = EDGE;
  for (const [l, r] of spans) {
    if (l > x) free.push([x, l]);
    x = Math.max(x, r);
  }
  if (x < 1 - EDGE) free.push([x, 1 - EDGE]);
  return free.filter(([l, r]) => r - l >= MIN_ZONE.width);
}

/** Rectangles of one page without any obstacle: bands cut at every obstacle edge, free stretches per band, equal stretches of neighbouring bands merged. */
export function freeZones(obstacles: readonly FracRect[]): FracRect[] {
  const edges = [...new Set([EDGE, 1 - EDGE, ...obstacles.flatMap((o) => [o.top, o.bottom]).filter((y) => y > EDGE && y < 1 - EDGE)])].sort((a, b) => a - b);
  const open: FracRect[] = [];
  const done: FracRect[] = [];
  for (let i = 0; i + 1 < edges.length; i++) {
    const [top, bottom] = [edges[i], edges[i + 1]];
    const spans = freeIntervals(obstacles.filter((o) => o.top < bottom && o.bottom > top));
    const still: FracRect[] = [];
    for (const [left, right] of spans) {
      const prev = open.find((z) => Math.abs(z.left - left) < 1e-6 && Math.abs(z.right - right) < 1e-6);
      if (prev) {
        prev.bottom = bottom;
        still.push(prev);
      } else {
        still.push({ left, right, top, bottom });
      }
    }
    for (const z of open) if (!still.includes(z)) done.push(z);
    open.splice(0, open.length, ...still);
  }
  done.push(...open);
  return done
    .filter((z) => z.bottom - z.top >= MIN_ZONE.height)
    .map((z) => ({ left: round3(z.left), right: round3(z.right), top: round3(z.top), bottom: round3(z.bottom) }))
    .sort((a, b) => a.top - b.top || a.left - b.left);
}

export interface OverlapWarning {
  mark_index: number;
  overlaps: 'instruction' | 'code';
  suggestion?: { x: number; y: number };
}

const intersects = (a: FracRect, b: FracRect) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

/** The anchor that puts a box of this size into a free zone of its page, as near to where it was as possible; undefined when none fits. */
function nearestFreeSpot(box: FracRect, anchor: { x: number; y: number }, zones: readonly FracRect[]): { x: number; y: number } | undefined {
  const w = box.right - box.left;
  const h = box.bottom - box.top;
  let best: { x: number; y: number; d: number } | undefined;
  for (const z of zones) {
    if (z.right - z.left < w || z.bottom - z.top < h) continue;
    const left = Math.min(Math.max(box.left, z.left), z.right - w);
    const top = Math.min(Math.max(box.top, z.top), z.bottom - h);
    const d = Math.hypot(left - box.left, top - box.top);
    if (!best || d < best.d) best = { x: anchor.x + left - box.left, y: anchor.y + top - box.top, d };
  }
  return best ? { x: round3(best.x), y: round3(best.y) } : undefined;
}

/** Warnings for new marks that cover printed exercise text or code, each with the nearest free spot; `strokes[i]` is mark i. */
export function overlapWarnings(strokes: readonly VectorStroke[], pages: readonly PagePixels[], layout: PageLayout, zones: ReadonlyMap<number, FracRect[]>): OverlapWarning[] {
  const warnings: OverlapWarning[] = [];
  strokes.forEach((stroke, index) => {
    const page = stroke.pageNumber ?? 1;
    const size = pages[page - 1];
    const px = markBox(stroke);
    if (!size || !px) return;
    const box = { left: px.left / size.width, right: px.right / size.width, top: px.top / size.height, bottom: px.bottom / size.height };
    const hit = layout.printed.find((p) => p.page === page && intersects(box, p));
    if (!hit) return;
    const anchor = { x: stroke.points[0].x / size.width, y: stroke.points[0].y / size.height };
    const suggestion = nearestFreeSpot(box, anchor, zones.get(page) ?? []);
    warnings.push({ mark_index: index, overlaps: hit.kind, ...(suggestion ? { suggestion } : {}) });
  });
  return warnings;
}

export interface PlacementWarning {
  mark_index: number;
  problem: 'far_from_answer' | 'wrong_without_underline';
  /** Gap to the nearest answer field of the exercise, in millimetres. */
  distance_mm?: number;
}

/** Stroke pixels per millimetre: scans render at scale 2 on A4 geometry. */
export const PX_PER_MM = (2 * 72) / 25.4;
/** A mark farther than this from every answer field of its exercise reads as unrelated. */
export const MAX_ANSWER_GAP_MM = 12;
/** An underline counts for a wrong stamp when it ends this close to it. */
const UNDERLINE_REACH_MM = 10;

type PxBox = { left: number; right: number; top: number; bottom: number };
const gapPx = (a: PxBox, b: PxBox) => Math.hypot(Math.max(0, a.left - b.right, b.left - a.right), Math.max(0, a.top - b.bottom, b.top - a.bottom));

/** Warnings for new marks the reader cannot tie to an answer: far from every answer field of their exercise (or part), or a wrong stamp with no underline beside it; `strokes[i]` is mark i. */
export function placementWarnings(strokes: readonly VectorStroke[], pages: readonly PagePixels[], layout: PageLayout): PlacementWarning[] {
  const boxes = strokes.map((s) => markBox(s));
  const warnings: PlacementWarning[] = [];
  strokes.forEach((stroke, index) => {
    const page = stroke.pageNumber ?? 1;
    const size = pages[page - 1];
    const box = boxes[index];
    if (!size || !box) return;
    const own = layout.fields.filter((f) => f.page === page && f.exercise_id === stroke.exerciseId);
    const inPart = own.filter((f) => stroke.partLabel && f.part === stroke.partLabel);
    const fields = inPart.length ? inPart : own;
    if (fields.length) {
      const toPx = (f: FracRect) => ({ left: f.left * size.width, right: f.right * size.width, top: f.top * size.height, bottom: f.bottom * size.height });
      const mm = Math.min(...fields.map((f) => gapPx(box, toPx(f)))) / PX_PER_MM;
      if (mm > MAX_ANSWER_GAP_MM) warnings.push({ mark_index: index, problem: 'far_from_answer', distance_mm: Math.round(mm) });
    }
    if (stroke.tool !== 'wrong') return;
    const underlined = strokes.some((s, i) => (s.tool === 'line' || s.tool === 'pen') && (s.pageNumber ?? 1) === page && boxes[i] && gapPx(box, boxes[i]) / PX_PER_MM <= UNDERLINE_REACH_MM);
    if (!underlined) warnings.push({ mark_index: index, problem: 'wrong_without_underline' });
  });
  return warnings;
}
