/** Fills the printed score boxes on the scan (issue #187): exercise and part boxes, the bottom table's cells, Σ and grade. A non-persisted overlay like omrOverlay.ts, shared by the grading viewer and the graded-PDF export. */

import { calculateGradeDetail } from "#lib/analytics/gradingKey";
import { loadOmrTemplateEncrypted } from "#lib/db/dbEncryption";
import type { GradingKeyConfig, OmrPageTemplate, OmrScoreBoxRect, OmrTemplatePayload } from "#lib/db/schema";
import { get } from "svelte/store";
import { omrSettingsStore } from "#lib/stores/omrSettings";
import type { OmrDetectionParams } from "./omrSettings";
import { pdfRectToNormalized, registerPage, type Homography } from "./omrRegistration";
import { computeOmrTemplateHash, loadExamCompileContext, OMR_TEMPLATE_VERSION } from "./omrTemplatePrep";
import { formatPoints } from "./omrOverlay";
import { listOmrTemplatePins, pinsOfVersion } from "./omrTemplatePins";
import { boundVersion, omrTemplateKey } from "#lib/exam/versions";
import { scoreBoxKey } from "./omrUri";
import { REST_KEY, type PartScores } from "./partScores";

/** Score rendering at the viewer's and export's raster scale (pdf.js scale 2). */
export const SCORE_BOX_SCAN_SCALE = 2;
const INK = "#ef4444";

export interface ScoreBoxContext {
  pages: OmrPageTemplate[];
  /** Exam position -> exercise ids (OmrTemplatePayload.positions). */
  positions: Record<number, string[]>;
  gradingKey?: GradingKeyConfig;
  /** The teacher's OMR detection settings, so a scan that aligns for MC detection also aligns here. */
  params: OmrDetectionParams;
}

/** The score-box layout of one exam version (the submission's): the newest pin (issue #239, the layout last printed), else the stored template while it matches the exam; null without one. Never compiles. */
export async function loadScoreBoxContext(examId: string, key: CryptoKey | null, versionId?: string | null): Promise<ScoreBoxContext | null> {
  try {
    const ctx = await loadExamCompileContext(examId, key, versionId);
    if (!ctx) return null;
    const usable = (p: OmrTemplatePayload | null | undefined): p is OmrTemplatePayload & { positions: Record<number, string[]> } =>
      !!p && (p.version ?? 1) >= OMR_TEMPLATE_VERSION && !!p.positions && p.pages.some((pg) => (pg.scoreBoxes?.length ?? 0) > 0);
    const version = boundVersion(ctx.exam);
    const pins = pinsOfVersion(await listOmrTemplatePins(examId, key).catch(() => []), version);
    let payload = pins.map((pin) => pin.payload).find(usable);
    if (!payload) {
      const stored = await loadOmrTemplateEncrypted(examId, key, omrTemplateKey(examId, version));
      if (!usable(stored?.payload) || (await computeOmrTemplateHash(ctx)) !== stored!.record.exercisesHash) return null;
      payload = stored!.payload;
    }
    return { pages: payload.pages, positions: payload.positions, gradingKey: ctx.exam.gradingKey, params: get(omrSettingsStore).params };
  } catch (err) {
    console.warn("[scoreBoxes] layout unavailable:", err);
    return null;
  }
}

export interface ScoreBoxInput {
  positions: Record<number, string[]>;
  /** Every exercise of the exam with its maximum, for Σ and the grade. */
  exercises: { id: string; maxPoints: number }[];
  scoreInputs: Record<string, number | null | undefined>;
  partInputs: Record<string, PartScores | undefined>;
  gradingKey?: GradingKeyConfig;
  /** An exercise pass (issue #236): only this exercise's boxes are filled, no Σ or grade. */
  only?: string;
}

const isNum = (v: unknown): v is number => typeof v === "number" && !Number.isNaN(v);
const round = (v: number) => Math.round(v * 100) / 100;

/** The exercise box, table cell and part boxes of one exam position. */
function addPositionValues(values: Map<string, string>, position: number, ids: string[], input: ScoreBoxInput) {
  const scores = ids.map((id) => input.scoreInputs[id]);
  if (ids.length > 0 && scores.every(isNum)) {
    const text = formatPoints(round(scores.reduce((s, v) => s + v, 0)));
    values.set(scoreBoxKey({ box: "task", position }), text);
    values.set(scoreBoxKey({ box: "cell", position }), text);
  }
  for (const id of ids) {
    for (const [part, v] of Object.entries(input.partInputs[id] ?? {})) {
      if (part !== REST_KEY && isNum(v)) values.set(scoreBoxKey({ box: "part", position, part }), formatPoints(v));
    }
  }
}

/** Σ and grade, once every exercise of the exam is graded. */
function addTotalValues(values: Map<string, string>, { exercises, scoreInputs, gradingKey }: ScoreBoxInput) {
  const all = exercises.map((ex) => scoreInputs[ex.id]);
  if (exercises.length === 0 || !all.every(isNum)) return;
  const total = round(all.reduce((s, v) => s + v, 0));
  values.set("sum", formatPoints(total));
  const max = exercises.reduce((s, ex) => s + (ex.maxPoints || 0), 0);
  const grade = calculateGradeDetail(total, max, gradingKey)?.grade;
  if (grade) values.set("grade", grade);
}

/** Text per score-box key (`scoreBoxKey`). A box stays empty until everything it sums is graded. */
export function buildScoreBoxValues(input: ScoreBoxInput): Map<string, string> {
  const values = new Map<string, string>();
  for (const [pos, ids] of Object.entries(input.positions)) {
    if (input.only === undefined || ids.includes(input.only)) addPositionValues(values, Number(pos), ids, input);
  }
  if (input.only === undefined) addTotalValues(values, input);
  return values;
}

/** Template-to-scan mapping of one rendered page; null when the page cannot be aligned safely (fewer than 3 fiducials, no template page). */
export function registerScorePage(ctx: ScoreBoxContext, page: number, image: ImageData): Homography | null {
  const template = ctx.pages[page - 1];
  if (!template?.scoreBoxes?.length) return null;
  return registerPage(image, template, SCORE_BOX_SCAN_SCALE, ctx.params).H;
}

/** Writes the values into the boxes of one page; `w`/`h` are the raster size the page was registered at. */
export function drawScoreBoxesForPage(
  ctx2d: CanvasRenderingContext2D,
  w: number,
  h: number,
  template: OmrPageTemplate | undefined,
  H: Homography | null,
  values: Map<string, string>
) {
  if (!template?.scoreBoxes || !H || values.size === 0) return;
  ctx2d.save();
  ctx2d.fillStyle = INK;
  ctx2d.textAlign = "center";
  ctx2d.textBaseline = "middle";
  for (const box of template.scoreBoxes) {
    const text = values.get(scoreBoxKey(box));
    if (!text) continue;
    const [x0, y0, x1, y1] = pdfRectToNormalized(H, box.rect, SCORE_BOX_SCAN_SCALE, template.pageHeightPt, w, h);
    const bw = (x1 - x0) * w;
    const bh = (y1 - y0) * h;
    let size = Math.max(10, bh * 0.85);
    ctx2d.font = `bold ${Math.round(size)}px sans-serif`;
    const textW = ctx2d.measureText(text).width;
    if (textW > bw * 0.95) {
      size = Math.max(8, (size * bw * 0.95) / textW);
      ctx2d.font = `bold ${Math.round(size)}px sans-serif`;
    }
    ctx2d.fillText(text, ((x0 + x1) / 2) * w, ((y0 + y1) / 2) * h);
  }
  ctx2d.restore();
}

/** The printed box of a review item key (`exerciseId` or `exerciseId#part`): the part box, else the exercise box; null when the layout has none. `page` is 1-based. */
export function findScoreBox(ctx: ScoreBoxContext, key: string): { page: number; box: OmrScoreBoxRect } | null {
  const cut = key.indexOf("#");
  const exerciseId = cut < 0 ? key : key.slice(0, cut);
  const part = cut < 0 ? "" : key.slice(cut + 1);
  const position = Number(Object.entries(ctx.positions).find(([, ids]) => ids.includes(exerciseId))?.[0]);
  if (Number.isNaN(position)) return null;
  const wanted = [...(part ? [scoreBoxKey({ box: "part", position, part })] : []), scoreBoxKey({ box: "task", position })];
  for (const want of wanted) {
    for (const [i, template] of ctx.pages.entries()) {
      const box = template.scoreBoxes?.find((b) => scoreBoxKey(b) === want);
      if (box) return { page: i + 1, box };
    }
  }
  return null;
}
