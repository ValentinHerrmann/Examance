/** Re-reading the MC answers of stored scans (issue #32): the verify page's re-run and a submission's version change, each submission with its own version's templates (issues #239, #339, #348). */
import { releaseCanvas } from "#lib/utils/canvas";
import { buildOmrScoreRecord, mergeRedetectionIntoVerified } from "#lib/grading/omrResult";
import { isAgentSuggestion, isScoreReviewed } from "#lib/grading/agentSuggestions";
import { readWithTemplates, withTemplate, type OmrTemplateCandidate } from "#lib/grading/omrTemplateChoice";
import { createOmrRun, type OmrRunInfo } from "#lib/grading/omrSettings";
import { resolveMcExercises } from "#lib/grading/mcExerciseHash";
import { loadExamMcExercises } from "#lib/grading/mcExamLoad";
import { loadExamCompileContext } from "#lib/grading/omrTemplatePrep";
import { versionCandidatesLoader } from "#lib/grading/omrTemplatePins";
import { submissionRepository } from "#lib/repositories/submissionRepository";
import { newTrashGroup } from "#lib/trash/group";
import { omrSettingsStore } from "#lib/stores/omrSettings";
import { get } from "svelte/store";
import { scoreRepository } from "#lib/repositories/scoreRepository";
import { openScan } from "#lib/db/dbEncryption";
import { loadPdfjs } from "#lib/pdf/pdfjs";
import { scanViewport } from "#lib/scan/scanViewport";
import { spawnOmrWorker } from "#lib/workers/spawn";
import type { PDFDocumentProxy } from "pdfjs-dist";
import type { ExerciseRecord, ExerciseScoreRecord, SubmissionRecord } from "#lib/db/schema";
import type { OmrExerciseAnswerKey, OmrTiltRequest, OmrTiltResponse, OmrWorkerRequest, OmrWorkerResponse } from "#lib/workers/omrWorker";

/** The answer keys the OMR worker scores bubbles with; keyed by exercise id, so one list serves every version (each template holds only its version's boxes). */
export function omrAnswerKeysOf(mcExercises: readonly ExerciseRecord[]): OmrExerciseAnswerKey[] {
  return mcExercises.map((e) => ({
    exerciseId: e.id,
    questionType: e.questionType as "mc" | "sc" | "tf",
    correctAnswers: e.correctAnswers ?? [],
    penalty: e.penalty ?? 0,
    maxPoints: e.maxPoints,
  }));
}

/** One dedicated OMR worker, one request at a time; `measureTilt` reads a page's tilt off the main thread (docs/dev/omr.md "Tilted pages"). */
export function spawnOmrRunner(): {
  run: (req: OmrWorkerRequest) => Promise<OmrWorkerResponse>;
  measureTilt: (imageData: ImageData, scanScale: number) => Promise<number | null>;
  terminate: () => void;
} {
  const worker = spawnOmrWorker();
  // Replies carry no request id: requests run one after another, so a reply always answers the one in flight.
  let queue: Promise<unknown> = Promise.resolve();
  const send = <Res>(req: OmrWorkerRequest | OmrTiltRequest): Promise<Res> => {
    const next = queue.then(() => post<Res>(req));
    queue = next.catch(() => undefined);
    return next;
  };
  const post = <Res>(req: OmrWorkerRequest | OmrTiltRequest): Promise<Res> =>
    new Promise((resolve, reject) => {
      const onMessage = (event: MessageEvent<Res>) => {
        worker.removeEventListener("message", onMessage);
        worker.removeEventListener("error", onError);
        resolve(event.data);
      };
      const onError = (err: ErrorEvent) => {
        worker.removeEventListener("message", onMessage);
        worker.removeEventListener("error", onError);
        reject(err.error || new Error(err.message));
      };
      worker.addEventListener("message", onMessage);
      worker.addEventListener("error", onError);
      worker.postMessage(req);
    });
  return {
    run: (req) => send<OmrWorkerResponse>(req),
    measureTilt: async (imageData, scanScale) => (await send<OmrTiltResponse>({ type: "MEASURE_TILT", imageData, scanScale })).tiltDeg ?? null,
    terminate: () => worker.terminate(),
  };
}

export interface RereadCounts {
  updated: number;
  redetectedVerified: number;
  alignmentFailures: number;
  pagesSkippedNoTemplate: number;
  /** Scans that could not be opened (e.g. undecryptable), so nothing of them was read again. */
  unreadable: number;
}

export const emptyRereadCounts = (): RereadCounts => ({ updated: 0, redetectedVerified: 0, alignmentFailures: 0, pagesSkippedNoTemplate: 0, unreadable: 0 });

export interface RereadDeps {
  examId: string;
  key: CryptoKey;
  /** The templates of the submission's version: pins newest first, then the current layout. */
  templates: readonly OmrTemplateCandidate[];
  answerKeys: OmrExerciseAnswerKey[];
  /** One settings snapshot per re-run, stamped into every row it writes. */
  omrRun: OmrRunInfo;
  runOmr: (req: OmrWorkerRequest) => Promise<OmrWorkerResponse>;
}

const hasBoxes = (templates: readonly OmrTemplateCandidate[], pageNum: number) =>
  templates.some((t) => {
    const p = t.payload.pages[pageNum - 1];
    return p && (p.bubbles.length > 0 || p.fiducials.length > 0);
  });

/** One stored scan page rendered at *scanScale* (as the upload read it); null without a 2D context. */
export async function renderScanPage(pdfDoc: PDFDocumentProxy, pageNum: number, scanScale: number): Promise<ImageData | null> {
  const pdfPage = await pdfDoc.getPage(pageNum);
  const viewport = scanViewport(pdfPage, scanScale);
  const canvas = document.createElement("canvas");
  canvas.width = viewport.width;
  canvas.height = viewport.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  await pdfPage.render({ canvas, canvasContext: ctx, viewport }).promise;
  const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  releaseCanvas(canvas);
  pdfPage.cleanup();
  return imageData;
}

/** The rows one re-read page changes: hand-typed scores stay, verified rows only take the fresh detection. */
function rescorePage(
  response: { results: Parameters<typeof buildOmrScoreRecord>[0][]; pageStats: Parameters<typeof buildOmrScoreRecord>[1]["pageStats"] },
  existingByExercise: Map<string, ExerciseScoreRecord>,
  submissionId: string,
  run: Parameters<typeof buildOmrScoreRecord>[1]["run"],
  counts: RereadCounts,
): ExerciseScoreRecord[] {
  const out: ExerciseScoreRecord[] = [];
  for (const r of response.results) {
    const existing = existingByExercise.get(r.exerciseId);
    if (existing && !existing.omrMeta && existing.score !== undefined) continue;
    // An agent's suggestion (issue #361) waits for the teacher; a re-read never replaces it.
    if (existing && isAgentSuggestion(existing.omrMeta)) continue;
    const fresh = buildOmrScoreRecord(r, { id: existing?.id ?? crypto.randomUUID(), submissionId, run, pageStats: response.pageStats });
    if (!existing || !isScoreReviewed(existing.omrMeta)) {
      out.push(fresh);
      counts.updated++;
      continue;
    }
    // Unchanged when this run could not read the question.
    const merged = mergeRedetectionIntoVerified(existing, fresh);
    if (merged !== existing) {
      out.push(merged);
      counts.redetectedVerified++;
    }
  }
  return out;
}

/** Re-reads one submission's scan and writes its MC rows once: verified rows keep answer, score and review (only the detection is refreshed), hand-typed scores without a detection are never touched. Adds to *counts*; false when the scan could not be opened. */
export async function rereadSubmission(sub: SubmissionRecord, deps: RereadDeps, counts: RereadCounts): Promise<boolean> {
  const { examId, key, templates, answerKeys, omrRun, runOmr } = deps;
  if (!sub.scanCt || !sub.scanIv) return false;
  let pdfBytes: Uint8Array;
  try {
    pdfBytes = await openScan(sub.id, sub.scanCt, sub.scanIv, key);
  } catch (err) {
    console.warn(`Failed to decrypt scan for submission ${sub.id}:`, err);
    return false;
  }
  const existingScores = await scoreRepository.getBySubmissionId(examId, sub.id, key);
  const existingByExercise = new Map(existingScores.map((s) => [s.exerciseId, s]));
  // Collected across every page and written once: a per-result write was one request per MC question per pupil.
  const rescored: ExerciseScoreRecord[] = [];
  const scanScale = omrRun.params.scanScale;
  const pdfjsLib = await loadPdfjs();
  const loadingTask = pdfjsLib.getDocument({ data: pdfBytes });
  const pdfDoc = await loadingTask.promise;
  // The template this submission fit before is tried first.
  let preferred = existingScores.find((s) => s.omrMeta?.run?.templateHash)?.omrMeta?.run?.templateHash;
  try {
    for (let pageNum = 1; pageNum <= pdfDoc.numPages; pageNum++) {
      if (!hasBoxes(templates, pageNum)) {
        counts.pagesSkippedNoTemplate++;
        continue;
      }
      const imageData = await renderScanPage(pdfDoc, pageNum, scanScale); // NOSONAR: one page at a time keeps memory bounded
      if (!imageData) continue;
      const read = await readWithTemplates(templates, preferred, pageNum, async (pageTemplate) => {
        const res = await runOmr({ type: "OMR_PROCESS", imageData, pageTemplate, scanScale, answerKeys, params: omrRun.params });
        if (res.type === "OMR_RESULT") return res;
        console.warn(`[RerunMC] Submission ${sub.id}, page ${pageNum}: worker returned ${res.type} — ${res.message}`);
        return null;
      });
      if (!read) continue;
      if (read.fits) preferred = read.template.hash;
      const response = read.res;
      const rowRun = withTemplate(omrRun, read.template);
      if (response.alignmentFailed) counts.alignmentFailures++;
      rescored.push(...rescorePage(response, existingByExercise, sub.id, rowRun, counts));
    }
  } finally {
    await loadingTask.destroy();
  }
  await scoreRepository.saveMany(examId, sub.id, rescored, key);
  return true;
}

/** Re-reads every submission, one booklet at a time (issue #414): each scan is fetched right before its re-read and let go after, so only one is held; a failed fetch stops the run, never skips a paper silently. */
export async function rereadEach(
  submissions: readonly SubmissionRecord[],
  deps: Omit<RereadDeps, "templates"> & { templatesOf: (versionId: string | undefined) => Promise<readonly OmrTemplateCandidate[]> },
  counts: RereadCounts,
  onProgress: (current: number, total: number) => void
): Promise<void> {
  const { templatesOf, ...shared } = deps;
  let processed = 0;
  for (const sub of submissions) {
    onProgress(++processed, submissions.length);
    const templates = await templatesOf(sub.versionId); // NOSONAR: loaded once per version
    const held = sub.scanCt && sub.scanIv ? { ct: sub.scanCt, iv: sub.scanIv } : null;
    // A row flagged without a scan has nothing to fetch.
    const scan = held ?? (sub.hasScan === false ? null : await submissionRepository.getScan(deps.examId, sub.id)); // NOSONAR: one scan at a time keeps memory bounded
    const read = await rereadSubmission(scan ? { ...sub, scanCt: scan.ct, scanIv: scan.iv } : sub, { ...shared, templates }, counts); // NOSONAR: one booklet at a time keeps memory bounded
    if (!read && scan) counts.unreadable++;
  }
}

/** Re-reads one submission's MC answers with the templates of version *versionId* (absent = the default version), as `rereadSubmission` does; false when the version has no template, so nothing was read. */
export async function rereadWithVersionTemplates(examId: string, submission: SubmissionRecord, versionId: string | null | undefined, key: CryptoKey): Promise<boolean> {
  const [candidates, mcExercises] = await Promise.all([versionCandidatesLoader(examId, key)(versionId), loadExamMcExercises(examId, key)]);
  if (candidates.candidates.length === 0) return false;
  const runner = spawnOmrRunner();
  try {
    const omrRun = createOmrRun("rerun", get(omrSettingsStore));
    return await rereadSubmission(submission, { examId, key, templates: candidates.candidates, answerKeys: omrAnswerKeysOf(mcExercises), omrRun, runOmr: runner.run }, emptyRereadCounts());
  } finally {
    runner.terminate();
  }
}

/** Moves a submission to another exam version (verify page): re-reads its scan with that version's templates, then saves `versionId`, so a failed re-read leaves the paper as it was (throws `VersionRereadFailed`, nothing saved or trashed). Unchecked detections of questions the version lacks go to the trash (one group); checked answers and hand-typed scores stay (totals count only the version's questions), so moving back restores them. False when the submission is gone. */
export async function changeSubmissionVersion(examId: string, submissionId: string, versionId: string, key: CryptoKey): Promise<boolean> {
  const submission = await submissionRepository.getById(examId, submissionId, key);
  if (!submission) return false;
  const [ctx, reread] = await Promise.all([loadExamCompileContext(examId, key, versionId), rereadWithVersionTemplates(examId, submission, versionId, key)]);
  // Nothing was read with the new layout: saving the version and trashing the old detections would lose them for nothing.
  if (!reread) throw new VersionRereadFailed();
  await submissionRepository.save({ ...submission, versionId }, key, { omitScan: true });
  if (!ctx) return true;
  const own = new Set(resolveMcExercises(ctx.exercises, ctx.libraryExercises, ctx.mcGroups).map((e) => e.id));
  const stale = (await scoreRepository.getBySubmissionId(examId, submissionId, key)).filter((row) => staleDetection(row, own));
  const group = newTrashGroup();
  for (const row of stale) await scoreRepository.deleteOne(examId, submissionId, row.exerciseId, { group }); // NOSONAR: deletes run in order, so a failure leaves a clean prefix
  return true;
}

/** `changeSubmissionVersion` could not read the scan with the new version's templates; the submission is unchanged. */
export class VersionRereadFailed extends Error {
  constructor() {
    super("The scan could not be read with the new version's templates");
    this.name = "VersionRereadFailed";
  }
}

/** A detection the new version has no question for, which nobody checked: re-reading the scan makes it again, so trashing it loses nothing. */
export function staleDetection(row: Pick<ExerciseScoreRecord, "exerciseId" | "omrMeta">, own: ReadonlySet<string>): boolean {
  return !!row.omrMeta && !isAgentSuggestion(row.omrMeta) && !own.has(row.exerciseId) && !isScoreReviewed(row.omrMeta);
}
