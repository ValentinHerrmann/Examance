import { get } from "svelte/store";
import { effectiveRedoRect } from "./omrShape";
import { loadPdfjs } from "#lib/pdf/pdfjs";
import type { PDFDocumentProxy } from "pdfjs-dist";
import type { TextItem } from "pdfjs-dist/types/src/display/api";
import type { 
  ExamRecord, 
  ExerciseRecord, 
  OmrPageTemplate, 
  OmrBubbleRect, 
  OmrFiducialRect, 
  OmrScoreBoxRect,
  OmrAnswerField,
  OmrTemplatePayload 
} from "#lib/db/schema";
import { 
  type McGroup, 
  loadExamEncrypted, 
  loadExamExercisesEncrypted, 
  loadLocalMcGroups, 
  loadExercisesEncrypted, 
  saveOmrTemplateEncrypted,
  loadOmrTemplateEncrypted
} from "#lib/db/dbEncryption";
import { computeMcExercisesHash, resolveMcExercises } from "#lib/grading/mcExerciseHash";
import { compileWithCache } from "#lib/latex/compileCache";
import { collectExamResources } from "#lib/exam/examPreview";
import { buildExamLatex, buildExerciseBlocks, buildExerciseInputs } from "#lib/exam/examDocument";
import { parseOmrUri, scoreBoxKey } from "./omrUri";
import { printedLines } from "./printedText";
import { getAccountPackages } from "#lib/latex/packageSettings";
import { stripSourceMarkers } from "#lib/latex/sourceMap";
import { inlineCompileLogo, resolveCompileLogo, sharedExamCompileLogo, type CompileLogo } from "#lib/latex/logo";
import { fetchSharedExamLogo, getSharedExam, type ExamMergePreviewData } from "#lib/api/examSharing";
import { fetchExamContributionLogo } from "#lib/api/examContributions";
import type { LatexResourceFile } from "#lib/latex/resources";
import { mapApiToExerciseRecord } from "#lib/exercise-library/exerciseMapping";
import { mapApiToExamRecord } from "#lib/exam/examMapping";
import { bindContext, buildExamItems, mapRemoteMcGroups, type ExamCompileContext, type ExamItemRef } from "#lib/exam/examContext";
import { api } from "#lib/api/client";
import type { ExamApi } from "#lib/api/schemas";
import { examRepository } from "#lib/repositories/examRepository";
import { isAuthenticated } from "#lib/stores/session";
import { effectiveLatexCompilation } from "#lib/stores/capabilities";
import { translate } from "#lib/i18n";
import { sha256Hex } from "#lib/crypto/hex";
import { boundVersion, examCacheId, omrTemplateKey, pageCodeLabel } from "#lib/exam/versions";

/** The exam with its exercises, MC groups and the library, bound to *versionId* (default: the first version). */
export async function loadExamCompileContext(examId: string, key: CryptoKey | null, versionId?: string | null): Promise<ExamCompileContext | null> {
  let exam: ExamRecord | null = null;
  let exercises: ExerciseRecord[] = [];
  let mcGroups: McGroup[] = [];
  let libraryExercises: ExerciseRecord[] = [];

  if (get(isAuthenticated)) {
    try {
      // Silent: the local copy below is the fallback, and score boxes load this in the background (issue #187).
      const remoteExam = await api.get<ExamApi>(`/exams/${examId}`, { silentError: true });
      exam = mapApiToExamRecord(remoteExam);
      exercises = remoteExam.exercises.map(mapApiToExerciseRecord);
      if (remoteExam.mc_groups && Array.isArray(remoteExam.mc_groups)) {
        mcGroups = mapRemoteMcGroups(remoteExam.mc_groups);
      } else {
        mcGroups = await loadLocalMcGroups(examId);
      }
    } catch {
      exam = (await examRepository.getLocalById(examId, key)) || null;
      if (exam) {
        exercises = await loadExamExercisesEncrypted(examId, key);
        mcGroups = await loadLocalMcGroups(examId);
      }
    }
  } else {
    exam = (await loadExamEncrypted(examId, key)) || null;
    exercises = await loadExamExercisesEncrypted(examId, key);
    mcGroups = await loadLocalMcGroups(examId);
  }

  if (!exam) return null;

  try {
    libraryExercises = await loadExercisesEncrypted(key);
  } catch {
    // The library is optional: MC groups still resolve from the exam's own exercises.
  }

  return bindContext({ exam, exercises, libraryExercises, mcGroups }, versionId);
}

/** A shared exam's context for its preview (issue #251): read only from `GET /exams/shared/{id}`, never Dexie; nothing here writes compile status, OMR pins or step checks. */
export async function loadSharedExamCompileContext(examId: string, versionId?: string | null): Promise<ExamCompileContext & { resolveLogo: (needBytes: boolean) => Promise<CompileLogo | undefined> }> {
  const [detail, logoBytes] = await Promise.all([getSharedExam(examId), fetchSharedExamLogo(examId).catch(() => null)]);
  const ctx = bindContext({ exam: detail.exam, exercises: detail.exercises, libraryExercises: [], mcGroups: detail.mcGroups }, versionId);
  return { ...ctx, resolveLogo: (needBytes) => sharedExamCompileLogo(examId, logoBytes, needBytes) };
}

type ResolveLogo = (needBytes: boolean) => Promise<CompileLogo | undefined>;

/** Where a merge preview's logo comes from: the own or shared exam it names, the proposal's file, or the viewer's account. */
async function mergePreviewLogo(data: ExamMergePreviewData): Promise<ResolveLogo> {
  switch (data.logoSource) {
    case "account":
      return (needBytes) => resolveCompileLogo(null, needBytes);
    case "shared_exam": {
      const bytes = await fetchSharedExamLogo(data.logoId).catch(() => null);
      return (needBytes) => sharedExamCompileLogo(data.logoId, bytes, needBytes);
    }
    case "contribution": {
      const bytes = await fetchExamContributionLogo(data.logoId).catch(() => null);
      return () => inlineCompileLogo(bytes);
    }
    default:
      return (needBytes) => resolveCompileLogo(data.logoId, needBytes);
  }
}

/** A merge preview's context (issue #251), read only like a shared exam's: proposal parts get their files inline from `partFiles`, since no exercise row holds them. */
export async function loadMergePreviewCompileContext(
  data: ExamMergePreviewData,
  versionId: string | null,
  partFiles?: (partId: string) => Promise<LatexResourceFile[]>
): Promise<ExamCompileContext & { resolveLogo: ResolveLogo; inlineFiles: Map<string, LatexResourceFile[]> }> {
  const { detail } = data;
  const ctx = bindContext({ exam: detail.exam, exercises: detail.exercises, libraryExercises: [], mcGroups: detail.mcGroups }, versionId);
  const inlineFiles = new Map<string, LatexResourceFile[]>();
  for (const [exerciseId, partId] of data.partIds) inlineFiles.set(exerciseId, partFiles ? await partFiles(partId) : []); // NOSONAR: parts are few; one at a time keeps memory bounded
  return { ...ctx, inlineFiles, resolveLogo: await mergePreviewLogo(data) };
}

type OmrLayoutInput = ExamCompileContext & { examItems?: ExamItemRef[] };

/** LaTeX of the blank answer sheet the OMR template is captured from (the printed Angabe). */
export async function buildOmrBlankTex(ctx: OmrLayoutInput): Promise<string> {
  const { exam, exercises, libraryExercises, mcGroups } = ctx;
  const examItems = ctx.examItems ?? buildExamItems(exercises, mcGroups);
  const exerciseInputs = buildExerciseInputs(examItems, exercises, libraryExercises, mcGroups, exam.pageBreaks, exam.mcCorrectionHint, exam.latexTitles === true);
  return buildExamLatex(exam, exerciseInputs, "sans,punkte", await getAccountPackages());
}

/** Capture format stored in the payload (2 = score boxes, issue #187). Deliberately not part of the hash: a forced re-capture would take the current .sty layout for sheets printed under an older one. */
export const OMR_TEMPLATE_VERSION = 2;

async function hashOmrTemplate(mcExercises: ExerciseRecord[], mcGroups: McGroup[], blankTex: string): Promise<string> {
  // Unmarked, so stored hashes stay valid and only real document changes mark the template stale.
  return sha256Hex(`${await computeMcExercisesHash(mcExercises, mcGroups)}\n${stripSourceMarkers(blankTex)}`);
}

/** Identity of an OMR template: the MC answer key plus the whole blank sheet's LaTeX, so editing any exercise, reordering items or a page break marks it stale (bubbles move), not only answer-key edits (issue #135). */
export async function computeOmrTemplateHash(ctx: OmrLayoutInput): Promise<string> {
  const mcExercises = resolveMcExercises(ctx.exercises, ctx.libraryExercises, ctx.mcGroups);
  return hashOmrTemplate(mcExercises, ctx.mcGroups, await buildOmrBlankTex(ctx));
}

export type OmrTemplateStatus = "none" | "ready" | "stale";

/** Whether the stored OMR template still matches the printed layout (same hash as the scan/verify checks); never regenerates one. */
export async function omrTemplateStatus(ctx: OmrLayoutInput, key: CryptoKey | null): Promise<OmrTemplateStatus> {
  if (resolveMcExercises(ctx.exercises, ctx.libraryExercises, ctx.mcGroups).length === 0) return "none";
  const existing = await loadOmrTemplateEncrypted(ctx.exam.id, key, omrTemplateKey(ctx.exam.id, boundVersion(ctx.exam)));
  if (!existing?.payload) return "none";
  if (omrTemplateProblem(existing.payload.pages, resolveMcExercises(ctx.exercises, ctx.libraryExercises, ctx.mcGroups).length)) return "stale";
  return existing.record.exercisesHash === (await computeOmrTemplateHash(ctx)) ? "ready" : "stale";
}

/** Why a captured template cannot read scans (no bubbles despite MC, a page short of 4 fiducials), or null; such a template is never saved, reused or pinned (#456). */
export function omrTemplateProblem(pages: OmrPageTemplate[], mcExerciseCount: number): string | null {
  if (mcExerciseCount > 0 && pages.every((p) => p.bubbles.length === 0)) return translate("exam.page.omr.noBubblesError");
  const shortPages = pages.filter((p) => p.fiducials.length < 4).map((p) => p.pageIndex + 1);
  return shortPages.length > 0 ? translate("exam.page.omr.shortFiducialsError", { pages: shortPages.join(", ") }) : null;
}

export interface PrepareOmrTemplateArgs {
  examId: string;
  exam: ExamRecord;
  exercises: ExerciseRecord[];
  libraryExercises: ExerciseRecord[];
  mcGroups: McGroup[];
  key: CryptoKey | null;
  onProgress?: (msg: string) => void;
  examItems?: ExamItemRef[];
}

export interface PrepareOmrTemplateResult {
  status: 'ready' | 'stale';
  message: string;
  pages: OmrPageTemplate[];
  totalBubbles: number;
  totalScoreBoxes: number;
  exercisesHash: string;
  payload: OmrTemplatePayload;
}

/** Union of two PDF rects (one score box can be captured as several links, e.g. the grade cell spanning two table rows). */
type PdfRect = [number, number, number, number];

function unionRect(a: PdfRect, b: PdfRect): PdfRect {
  return [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])];
}

/** Exam position -> exercise ids; empty unless the captured exercise boxes match the blocks one to one, so a body with its own extra `\begin{Aufgabe}` never fills a wrong box. */
export function mapScorePositions(blockExerciseIds: string[][], pages: OmrPageTemplate[]): Record<number, string[]> {
  const captured = new Set(pages.flatMap((p) => (p.scoreBoxes ?? []).filter((b) => b.box === "task").map((b) => b.position)));
  const expected = blockExerciseIds.map((_, i) => i + 1);
  if (captured.size !== expected.length || expected.some((n) => !captured.has(n))) {
    if (captured.size > 0) console.warn(`[PrepareOMR] Score boxes not mapped: ${captured.size} exercise box(es) for ${expected.length} block(s)`);
    return {};
  }
  return Object.fromEntries(blockExerciseIds.map((ids, i) => [i + 1, ids]));
}

/** Refuses exams the sheet cannot be read for: no exercises, withheld LaTeX (results-only import) or MC exercises without a `\multi`/`\Lmulti` body. */
function assertOmrPreparable(exercises: ExerciseRecord[], mcExercises: ExerciseRecord[]): void {
  if (exercises.length === 0 && mcExercises.length === 0) {
    throw new Error(translate("exam.page.omr.noExercisesError"));
  }

  // Results-only imports carry no LaTeX: a blank sheet cannot be compiled, so no new scans are read.
  if (mcExercises.some((ex) => ex.codeWithheld) || exercises.some((ex) => ex.codeWithheld)) {
    throw new Error(translate("exam.resultsOnly.noOmr"));
  }

  const invalidExs = mcExercises.filter(
    (ex) => !ex.latexBody || (!ex.latexBody.includes(String.raw`\multi`) && !ex.latexBody.includes(String.raw`\Lmulti`))
  );
  if (invalidExs.length > 0) {
    const names = invalidExs.map((ex) => `'${ex.name || ex.id}'`).join(", ");
    throw new Error(translate("exam.page.omr.invalidExercisesError", { names }));
  }
}

/** What the OMR links of one page describe, collected by `collectOmrLink`. */
interface PageLinks {
  bubbles: OmrBubbleRect[];
  fiducials: OmrFiducialRect[];
  redoRects: Map<string, PdfRect>;
  boxes: Map<string, OmrScoreBoxRect>;
  fields: OmrAnswerField[];
}

/** Sorts one link annotation into the page's fiducials, bubbles, redo zones or score boxes; other annotations are ignored. */
function collectOmrLink(links: PageLinks, ann: { subtype?: string; unsafeUrl?: string; url?: string; rect?: unknown }): void {
  if (ann.subtype !== "Link") return;
  const parsed = parseOmrUri(ann.unsafeUrl ?? ann.url ?? "");
  if (!parsed) return;
  const rect = ann.rect as PdfRect;
  if (parsed.kind === "fiducial") {
    links.fiducials.push({ corner: parsed.corner, rect });
  } else if (parsed.kind === "bubble" && parsed.redo) {
    links.redoRects.set(`${parsed.exerciseId}|${parsed.optionIndex}`, rect);
  } else if (parsed.kind === "bubble") {
    links.bubbles.push({ exerciseId: parsed.exerciseId, optionIndex: parsed.optionIndex, rect });
  } else if (parsed.kind === "field") {
    links.fields.push({ type: parsed.type, ...(parsed.exerciseId ? { exerciseId: parsed.exerciseId } : {}), rect });
  } else {
    const key = scoreBoxKey(parsed);
    const prev = links.boxes.get(key);
    links.boxes.set(key, { box: parsed.box, position: parsed.position, part: parsed.part, rect: prev ? unionRect(prev.rect, rect) : rect });
  }
}

/** Boxes, fiducials and redo zones of one page of the compiled blank sheet, read from its OMR link annotations. */
async function extractTemplatePage(pdfDoc: PDFDocumentProxy, pageNum: number): Promise<OmrPageTemplate> {
  const pdfPage = await pdfDoc.getPage(pageNum);
  const viewport = pdfPage.getViewport({ scale: 1 });
  const annotations = await pdfPage.getAnnotations();

  const links: PageLinks = { bubbles: [], fiducials: [], redoRects: new Map(), boxes: new Map(), fields: [] };
  for (const ann of annotations) collectOmrLink(links, ann);
  const { bubbles, fiducials, redoRects, boxes, fields } = links;
  const text = await pdfPage.getTextContent();
  const printed = printedLines(text.items.filter((it): it is TextItem => "str" in it), text.styles);

  for (const b of bubbles) {
    const redoRect = redoRects.get(`${b.exerciseId}|${b.optionIndex}`);
    // The captured redo link overlaps the box itself (zero-width \makebox + \special in Loesung.sty); store the zone that is really left of it. The worker applies the same correction to templates captured before this fix.
    if (redoRect) b.redoRect = effectiveRedoRect(b.rect, redoRect);
  }

  console.log(`[PrepareOMR] Page ${pageNum}: totalAnnotations=${annotations.length}, fiducials=${fiducials.length}, bubbles=${bubbles.length}, scoreBoxes=${boxes.size}`);

  return {
    pageIndex: pageNum - 1,
    pageWidthPt: viewport.width,
    pageHeightPt: viewport.height,
    fiducials,
    bubbles,
    scoreBoxes: [...boxes.values()],
    answerFields: fields,
    printed,
  };
}

export async function prepareOmrTemplate(args: PrepareOmrTemplateArgs): Promise<PrepareOmrTemplateResult> {
  const { examId, exam, exercises, libraryExercises, mcGroups, key, onProgress, examItems: suppliedExamItems } = args;

  onProgress?.(translate("exam.page.omr.checkingExercises"));

  const mcExercises = resolveMcExercises(exercises, libraryExercises, mcGroups);
  console.log("[PrepareOMR] MC exercises count:", mcExercises.length, mcExercises.map((e) => ({ id: e.id, name: e.name })));
  assertOmrPreparable(exercises, mcExercises);

  onProgress?.(translate("exam.page.omr.compilingBlank"));

  const examItems = suppliedExamItems ?? buildExamItems(exercises, mcGroups);
  const fullTex = await buildOmrBlankTex({ exam, exercises, libraryExercises, mcGroups, examItems });

  const omrExCount = (fullTex.match(/\\OmrExercise/g) || []).length;
  const multiCount = (fullTex.match(/\\multi/g) || []).length;
  const lmultiCount = (fullTex.match(/\\Lmulti/g) || []).length;
  console.log(String.raw`[PrepareOMR] LaTeX macro counts in fullTex: \OmrExercise=${omrExCount}, \multi=${multiCount}, \Lmulti=${lmultiCount}, fullTex length=${fullTex.length}`);

  const useLocal = effectiveLatexCompilation() === "local";
  if (!useLocal && !get(isAuthenticated)) {
    throw new Error(translate("exam.page.omr.loginRequired"));
  }

  const collected = await collectExamResources(examItems, exercises, libraryExercises, mcGroups, key);
  // Same header as the printed exam, so the template matches the sheets that get scanned.
  const logo = await resolveCompileLogo(examId, useLocal);
  const resourceOptions = { resources: collected.inline, resourceExerciseIds: collected.exerciseIds, logo };

  // The blank sheet is the exam's Angabe (same builder, options and resources), so it shares that slot: a fresh preview or print compile is reused, the Print step reuses this one, and it starts from the draft's aux files (issue #341).
  const result = await compileWithCache(
    { kind: "exam", id: examCacheId(exam), variant: "angabe" },
    fullTex,
    useLocal,
    (status) => {
      if (status === "downloading") {
        onProgress?.(translate("exam.page.omr.loadingCompiler"));
      } else if (status === "compiling") {
        onProgress?.(translate("exam.page.omr.compilingBlank"));
      }
    },
    resourceOptions
  );
  console.log(`[PrepareOMR] LaTeX compile finished: pdfBytes=${result.pdfBytes?.length ?? 0}, engineUsed=${result.engineUsed ?? (useLocal ? "local" : "server")}, usedFallback=${result.usedFallback ?? false}`);

  onProgress?.(translate("exam.page.omr.extractingBubbles"));

  const pdfjsLib = await loadPdfjs();
  // A copy: pdf.js detaches the buffer it is given, which would empty the shared compile-cache entry.
  const pdfDoc = await pdfjsLib.getDocument({ data: result.pdfBytes.slice() }).promise;
  console.log(`[PrepareOMR] pdfDoc loaded: numPages=${pdfDoc.numPages}`);

  const pages: OmrPageTemplate[] = [];
  for (let pageNum = 1; pageNum <= pdfDoc.numPages; pageNum++) {
    pages.push(await extractTemplatePage(pdfDoc, pageNum)); // NOSONAR: pdf.js pages are parsed one at a time, in page order
  }

  console.log("[PrepareOMR] Pages extraction summary:", pages.map((p) => ({ page: p.pageIndex + 1, fiducials: p.fiducials.length, bubbles: p.bubbles.length })));

  const blockIds = buildExerciseBlocks(examItems, exercises, libraryExercises, mcGroups).map((b) => b.exerciseIds);
  const positions = mapScorePositions(blockIds, pages);
  const versionLabel = pageCodeLabel(boundVersion(exam));
  const payload: OmrTemplatePayload = { pages, version: OMR_TEMPLATE_VERSION, positions, ...(versionLabel ? { versionLabel } : {}) };
  const exercisesHash = await hashOmrTemplate(mcExercises, mcGroups, fullTex);
  const totalBubbles = pages.reduce((sum, p) => sum + p.bubbles.length, 0);
  const totalScoreBoxes = pages.reduce((sum, p) => sum + (p.scoreBoxes?.length ?? 0), 0);
  const base = { pages, totalBubbles, totalScoreBoxes, exercisesHash, payload };

  const problem = omrTemplateProblem(pages, mcExercises.length);
  if (problem) {
    console.warn(String.raw`[PrepareOMR] FAILED, template not saved: ${problem} Macro counts in fullTex were: \OmrExercise=${omrExCount}, \multi=${multiCount}, \Lmulti=${lmultiCount}`);
    return { status: 'stale', message: problem, ...base };
  }
  await saveOmrTemplateEncrypted(examId, exercisesHash, payload, key, omrTemplateKey(examId, boundVersion(exam)));
  return {
    status: 'ready',
    message: translate("exam.page.omr.templateSaved", {
      pageCount: pages.length,
      bubbleCount: totalBubbles,
      boxCount: totalScoreBoxes,
    }),
    ...base,
  };
}
