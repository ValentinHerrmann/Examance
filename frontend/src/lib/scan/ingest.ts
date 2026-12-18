/** Scan ingest: uploaded PDFs -> QR decode (+ OMR) per page -> one encrypted booklet per student. No UI here (no dialogs, no component state): the scan page renders `onProgress` and the result. Multi-sheet exams (issue #220, docs/dev/multi_sheet_exams.md): page codes order each booklet, A3 booklet sheets are split, missing pages get placeholders; no scanned page is ever dropped. */
import type { PDFDocumentLoadingTask, PDFDocumentProxy, PDFPageProxy } from "pdfjs-dist";
import type { PDFDocument } from "pdf-lib";
import { loadPdfjs } from "#lib/pdf/pdfjs";
import { saveStudentEncrypted, saveSubmissionEncrypted, sealScan } from "#lib/db/dbEncryption";
import { pseudonymFor } from "#lib/services/pseudonymRekey";
import { joinKey, joinKeys } from "#lib/crypto/pseudonymKey";
import { studentRepository } from "#lib/repositories/studentRepository";
import type { StudentRecord, SubmissionRecord } from "#lib/db/schema";
import { buildOmrScoreRecord } from "#lib/grading/omrResult";
import { createOmrRun, type OmrPageStats, type OmrRunInfo, type OmrSettingsProfile } from "#lib/grading/omrSettings";
import { scoreRepository } from "#lib/repositories/scoreRepository";
import { readWithTemplates, TEMPLATE_FIT_MIN, withTemplate, type OmrTemplateCandidate } from "#lib/grading/omrTemplateChoice";
import type { QrWorkerRequest, QrWorkerResponse } from "#lib/workers/qrWorker";
import { examTag, isExtraSheetCode, parsePageCode } from "#lib/exam/pageCodes";
import { submissionRepository } from "#lib/repositories/submissionRepository";
import { versionIdOf } from "#lib/exam/versions";
import { bookletVersionId, codeVersionLabel, versionMismatch, versionsDiffer, type VersionedExam } from "#lib/scan/scanVersions";
import { scanViewport } from "#lib/scan/scanViewport";
import { decodeQr, QrDecodeFailed, renderCodeSpot } from "#lib/scan/pageRead";
import { renderPageToImageData } from "#lib/utils/canvas";
import { halfImage, isA3Landscape, isLandscape, splitA3 } from "#lib/scan/scanPdf";
import {
  BookletCollector,
  classifyCodes,
  idOfFallbackCode,
  inferBackPage,
  yieldInferred,
  LearnedIds,
  onlyExtraPaper,
  stickerIds,
  type PageCodes,
  type PdfPageRef,
  type StudentBooklet,
} from "#lib/scan/pageGrouping";
import { assembleBooklet, mergeCheckedRows, submissionToJoin, type Assembled } from "#lib/scan/bookletAssembly";
import { describeCodes, placementOf, type ScanReportRow } from "#lib/scan/scanReport";
import type {
  OmrExerciseAnswerKey,
  OmrExerciseResult,
  OmrTiltRequest,
  OmrTiltResponse,
  OmrWorkerRequest,
  OmrWorkerResponse,
} from "#lib/workers/omrWorker";

export type { QrResult } from "#lib/scan/qrText";
export type { PdfPageRef, StudentBooklet };
type OmrResponse = Extract<OmrWorkerResponse, { type: "OMR_RESULT" }>;

/** Index = corner number in `OmrWorkerResponse.fiducialCorners`. */
const CORNER_NAMES = ["bottom-left", "bottom-right", "top-right", "top-left"];

export type IngestProgress =
  | { phase: "analyzing"; progress: number }
  | { phase: "scanning"; progress: number; current: number; total: number; fileName: string }
  | { phase: "saving"; progress: number; current: number; total: number; pages: number };

/** Problems that skip a file or page without failing the upload (also logged to the console). */
export type IngestWarning =
  | { kind: "pdfUnreadable"; fileName: string; error: unknown }
  | { kind: "unsupportedFile"; fileName: string }
  | { kind: "omrFailed"; fileName: string; error: unknown }
  /** A page that could not be rendered or decoded: *kept* as its own unmatched scan (never glued to the previous student), or not storable at all. */
  | { kind: "pageUnread"; fileName: string; page: number; kept: boolean; error: unknown }
  /** A page code of another exam: the page went to its own unmatched booklet. */
  | { kind: "foreignPage"; fileName: string }
  /** A personalised page code whose sticker ID no student of the exam has, nor any sticker of this upload: the page went to an unmatched scan named by the ID. */
  | { kind: "unknownId"; fileName: string; id: string }
  /** A personalised page code whose sticker ID two students of the exam share: the page went to an unmatched scan named by the ID. */
  | { kind: "sharedId"; fileName: string; id: string }
  /** Back pages whose code was not read, placed after their sheet's front page: the teacher should check them in "Arrange pages". */
  | { kind: "inferredPages"; student: string; pages: number[]; submissionId: string }
  /** A student's scan lacks printed pages: placeholders stand in until they are scanned. */
  | { kind: "missingPages"; student: string; pages: number[]; submissionId: string }
  /** Pages of this upload look tilted (`TILT_NOTICE_DEG` or more): stored as scanned; the teacher may straighten them in `StraightenPagesDialog`. */
  | { kind: "tiltedPages"; student: string; count: number; submissionId: string }
  /** Pages without a readable page code (loose paper with a sticker, issue #228): kept after the exam's pages; a note, not a fault. */
  | { kind: "extraPages"; student: string; count: number }
  /** Printed pages this student's scan already holds (scanned again, or a second student whose sticker was not read): kept at the end, their MC answers not read (issue #283). */
  | { kind: "repeatedPages"; student: string; pages: number[]; graded: boolean }
  /** The exam's row for this student could not be decrypted: it is left as it is (never sealed over), the scan still joins. */
  | { kind: "studentUnreadable"; student: string }
  /** The scan names another version than the one planned for this student on the Students page; the scan wins (labels). */
  | { kind: "versionMismatch"; student: string; scanned: string; planned: string }
  /** This student's pages name two versions: the booklet keeps the first, the other pages are kept after its pages without MC reading. */
  | { kind: "mixedVersions"; student: string; kept: string; other: string };

export interface OmrSummary {
  alignmentFailures: number;
  /** Fewest fiducials found on any OMR page; null if no page was processed. */
  minFiducialsFound: number | null;
  missingCorners: string[];
}

export interface IngestResult {
  fileCount: number;
  pageCount: number;
  bookletCount: number;
  warnings: IngestWarning[];
  omr: OmrSummary;
  /** Where every scanned page went and why, in upload order (the scan page's "Scan report"); kept in this tab only. */
  report: ScanReportRow[];
}

export interface OmrContext {
  /** Pins newest first, then the current layout (`loadOmrTemplateCandidates`, issue #239); each page keeps the one that fits. */
  templates: OmrTemplateCandidate[];
  answerKeys: OmrExerciseAnswerKey[];
}

/** One OMR reading and the template it was read with. */
interface OmrReading {
  result: OmrExerciseResult;
  pageStats: OmrPageStats;
  template?: Pick<OmrTemplateCandidate, "hash" | "pinnedAt">;
  /** The scanned page it was read from: only a page that takes its slot in the stored scan writes MC rows (issue #283). */
  pageRef: PdfPageRef;
}

interface Dispatcher<Req, Res> {
  dispatch(request: Req): Promise<Res>;
}

export interface IngestDeps {
  examId: string;
  /** Read at each use, never cached: the key can change while a long upload runs. */
  getSessionKey: () => CryptoKey | null;
  qrPool: Dispatcher<QrWorkerRequest, QrWorkerResponse> | null;
  omrPool: Dispatcher<OmrWorkerRequest, OmrWorkerResponse | OmrTiltResponse> | null;
  /** Measures each page's tilt so tilted pages can be named after the upload (docs/dev/omr.md "Tilted pages"); absent measures nothing. Pages are never turned at upload. */
  tiltPool?: Dispatcher<OmrTiltRequest, OmrWorkerResponse | OmrTiltResponse> | null;
  /** Read per page with the booklet's version label (absent: no page code read, the default version): null while that version has no usable OMR template (it may finish loading mid-upload); a promise while another version's templates load. */
  getOmrContext: (versionLabel?: string) => OmrContext | null | Promise<OmrContext | null>;
  /** The exam's versions: a page code's label picks the booklet's version; absent reads every page as the default version. */
  exam?: VersionedExam;
  /** Snapshotted once into the run stamped on every score row (issue #32). */
  omrSettings: OmrSettingsProfile;
  monitor?: { checkMemoryHealth(): void };
  onProgress?: (progress: IngestProgress) => void;
  /** The exam prints page codes: a page whose code the full-page pass missed gets a closer look at the code's spot (issue #220). */
  pageCodes?: boolean;
}

export function isPdfFile(file: Pick<File, "name" | "type">): boolean {
  return file.type === "application/pdf" || file.name.endsWith(".pdf");
}


/** Collects OMR results per booklet across its pages, plus the alignment diagnostics of the whole upload. */
export class OmrAccumulator {
  private readonly byPseudonym = new Map<string, OmrReading[]>();
  /** Template hash that fit each booklet so far: its other pages try it first. */
  readonly fitted = new Map<string, string>();
  private alignmentFailures = 0;
  private minFiducialsFound: number | null = null;
  private readonly missingCorners = new Set<string>();

  add(pseudonymId: string, res: OmrResponse, template: OmrReading["template"], pageRef: PdfPageRef): void {
    const list = this.byPseudonym.get(pseudonymId) ?? [];
    list.push(...res.results.map((result) => ({ result, pageStats: res.pageStats, template, pageRef })));
    this.byPseudonym.set(pseudonymId, list);
    if (res.alignmentFailed) this.alignmentFailures++;
    this.minFiducialsFound =
      this.minFiducialsFound === null ? res.fiducialsFound : Math.min(this.minFiducialsFound, res.fiducialsFound);
    if (res.fiducialCorners) {
      for (let c = 0; c < 4; c++) {
        if (!res.fiducialCorners.includes(c)) this.missingCorners.add(CORNER_NAMES[c]);
      }
    }
  }

  resultsFor(pseudonymId: string): OmrReading[] {
    return this.byPseudonym.get(pseudonymId) ?? [];
  }

  /** Re-keys a booklet's readings when it joins another one (`BookletCollector.resolveIds`); the joined booklet keeps its fitted template. */
  move(from: string, to: string): void {
    if (from === to) return;
    const moved = this.byPseudonym.get(from);
    if (moved) this.byPseudonym.set(to, [...(this.byPseudonym.get(to) ?? []), ...moved]);
    this.byPseudonym.delete(from);
    const fit = this.fitted.get(from);
    if (fit && !this.fitted.has(to)) this.fitted.set(to, fit);
    this.fitted.delete(from);
  }

  summary(): OmrSummary {
    return {
      alignmentFailures: this.alignmentFailures,
      minFiducialsFound: this.minFiducialsFound,
      missingCorners: Array.from(this.missingCorners),
    };
  }
}

type ScanSource =
  | { kind: "pdf"; file: File; pdf: PDFDocumentProxy; loadingTask: PDFDocumentLoadingTask }
  | { kind: "image"; file: File };

/** PASS 1: opens every PDF to learn the total page count for the progress bar. */
/** Opens every upload at once (all stay open for PASS 2 anyway); sources and warnings keep the upload order. */
async function openSources(files: File[], warnings: IngestWarning[]) {
  const opened = await Promise.all(files.map(openSource));
  const sources: ScanSource[] = [];
  for (const { source, warning } of opened) {
    if (source) sources.push(source);
    if (warning) warnings.push(warning);
  }
  const totalPages = sources.reduce((n, s) => n + (s.kind === "pdf" ? s.pdf.numPages : 1), 0);
  return { sources, totalPages };
}

async function openSource(file: File): Promise<{ source?: ScanSource; warning?: IngestWarning }> {
  if (!isPdfFile(file)) return { source: { kind: "image", file } };
  try {
    const pdfjsLib = await loadPdfjs();
    // Pass bytes via `{ data }`: a blob: `{ url }` makes pdf.js fetch it, which CSP connect-src blocks (same pattern as PASS 2).
    const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(await file.arrayBuffer()) });
    return { source: { kind: "pdf", file, pdf: await loadingTask.promise, loadingTask } };
  } catch (error) {
    console.error("Failed to load PDF:", error);
    return { warning: { kind: "pdfUnreadable", fileName: file.name, error } };
  }
}

/** Where a scanned page sits in the upload: its file, 1-based page and, for an A3 sheet, the half. */
type PageWhere = Pick<ScanReportRow, "file" | "filePage" | "half">;

/** How a page's student was found, for the scan report. */
function studentSourceOf(codes: PageCodes): ScanReportRow["student"] {
  if (codes.foreign) return "foreign";
  if (codes.unknownId) return "unknownId";
  if (codes.fromId) return "pageCode";
  return codes.student ? "sticker" : "continued";
}

/** The exam's page count from the template a booklet was read with (a reprint may have another), else the newest. */
function templatePagesOf(templates: readonly OmrTemplateCandidate[], fitted: string | undefined): number {
  return (templates.find((t) => t.hash === fitted) ?? templates[0])?.payload.pages.length ?? 0;
}

/** Stops an upload before anything of the failing step is saved: *locked* (no session key to seal with), *qrFailed* (the QR reader failed on consecutive pages). */
export class IngestStopped extends Error {
  constructor(readonly reason: "locked" | "qrFailed") {
    super(`Scan upload stopped: ${reason}`);
    this.name = "IngestStopped";
  }
}

/** Consecutive pages the QR reader may fail on before the upload stops: a broken reader would make every page its own unmatched scan. */
const QR_FAILURES_TO_STOP = 2;

/** PASS 2 state: pages are scanned and grouped one at a time so only one page's pixels are alive. */
class ScanPass {
  readonly collector: BookletCollector;
  readonly omr = new OmrAccumulator();
  readonly learned: LearnedIds;
  /** One row per scanned page, in upload order. */
  readonly report = new Map<PdfPageRef, ScanReportRow>();
  /** The file each unknown sticker ID was first read in, for its note. */
  readonly idFiles = new Map<string, string>();
  processedPages = 0;
  private seq = 0;
  private qrFailuresInRow = 0;

  constructor(
    private readonly deps: IngestDeps,
    private readonly omrRun: OmrRunInfo,
    private readonly totalPages: number,
    private readonly warnings: IngestWarning[],
    /** The roster's sticker IDs (`stickerIds`), for personalised page codes. */
    readonly roster: ReturnType<typeof stickerIds> = { ids: new Map(), shared: new Set() },
    /** `ID-x` fallback code -> raw of the exam's unmatched student that has it. */
    reuse: ReadonlyMap<string, string> = new Map(),
  ) {
    this.collector = new BookletCollector(reuse);
    this.learned = new LearnedIds(roster.ids, roster.shared);
  }

  async scan(source: ScanSource): Promise<void> {
    const fileName = source.file.name;
    if (source.kind !== "pdf") {
      // Image files are no longer supported — skip with warning
      console.warn(`Skipping unsupported file type (image): ${fileName}. Only PDF files are supported.`);
      this.warnings.push({ kind: "unsupportedFile", fileName });
      return;
    }

    // Load the same file with pdf-lib for page copying; a file pdf.js opened but pdf-lib rejects skips only this file.
    let pdfLibDoc: PDFDocument;
    let PDFDocClass: typeof PDFDocument;
    try {
      ({ PDFDocument: PDFDocClass } = await import("pdf-lib"));
      pdfLibDoc = await PDFDocClass.load(await source.file.arrayBuffer(), { ignoreEncryption: true });
    } catch (error) {
      console.error("Failed to load PDF for page copying:", error);
      this.warnings.push({ kind: "pdfUnreadable", fileName, error });
      return;
    }
    // A4 halves of unfolded A3 booklet sheets, created on first need.
    let halves: PDFDocument | null = null;

    for (let pIdx = 1; pIdx <= source.pdf.numPages; pIdx++) {
      const counted = this.processedPages;
      // The refs this page made so far: a failure keeps whichever did not reach a booklet.
      const pending: [PageWhere, PdfPageRef][] = [];
      let page: PDFPageProxy | null = null;
      try {
        page = await source.pdf.getPage(pIdx); // NOSONAR: one page at a time keeps only one page's pixels alive
        const pdfPage = page;
        // ~200 DPI; must equal the scanScale the OMR worker is told, or bubble geometry breaks.
        const viewport = scanViewport(page, this.omrRun.params.scanScale);
        const imageData = await renderPageToImageData(page, viewport); // NOSONAR: one page at a time keeps only one page's pixels alive
        const libPage = pdfLibDoc.getPage(pIdx - 1);

        // Right half first: a sheet's front right page (2s+1) carries its sticker spot, so its left half follows the right student.
        const landscape = isLandscape(libPage);
        const rightImage = landscape ? halfImage(imageData, "right") : null;
        const leftImage = landscape ? halfImage(imageData, "left") : null;
        // Any other landscape scan is a booklet sheet when both halves carry a page code (scanners store A3 rotated, scaled or cropped).
        const spread = rightImage && leftImage && (isA3Landscape(libPage) || (await this.halvesCoded(rightImage, leftImage))); // NOSONAR: one page at a time keeps only one page's pixels alive
        if (rightImage && leftImage && spread) {
          // An unfolded booklet sheet: each half is its own page; the A3 original stays with the scan.
          halves ??= await PDFDocClass.create(); // NOSONAR: one shared document for every split half
          const [left, right] = await splitA3(halves, libPage); // NOSONAR: sequential on purpose
          const original = { doc: pdfLibDoc, index: pIdx - 1 };
          const rightRef: PdfPageRef = { doc: halves, index: right, original };
          const leftRef: PdfPageRef = { doc: halves, index: left, original };
          pending.push([{ file: fileName, filePage: pIdx, half: "right" }, rightRef], [{ file: fileName, filePage: pIdx, half: "left" }, leftRef]);
          await this.readPage(pending[0][0], rightImage, rightRef); // NOSONAR: one page at a time
          await this.readPage(pending[1][0], leftImage, leftRef, false); // NOSONAR: one page at a time
        } else {
          // Scan and group immediately, dropping imageData after use
          const ref: PdfPageRef = { doc: pdfLibDoc, index: pIdx - 1 };
          pending.push([{ file: fileName, filePage: pIdx }, ref]);
          await this.readPage(pending[0][0], imageData, ref, true, () => this.decodeCodeSpots(pdfPage)); // NOSONAR: one page at a time keeps only one page's pixels alive
        }
        this.qrFailuresInRow = 0;
      } catch (error) {
        if (error instanceof IngestStopped) throw error;
        this.keepUnread(fileName, pIdx, pdfLibDoc, pending, error);
        if (this.processedPages === counted) this.processedPages++;
      } finally {
        page?.cleanup();
      }
    }

    await source.loadingTask.destroy();
  }

  /** A page that failed to render or decode: every ref of it not yet in a booklet goes to its own unmatched scan (the teacher assigns it), never dropped and never glued to the previous student. */
  private keepUnread(fileName: string, pIdx: number, pdfLibDoc: PDFDocument, pending: [PageWhere, PdfPageRef][], error: unknown): void {
    console.warn(`Page ${pIdx} of ${fileName} could not be read:`, error);
    if (error instanceof QrDecodeFailed && ++this.qrFailuresInRow >= QR_FAILURES_TO_STOP) throw new IngestStopped("qrFailed");
    // Before the page was split: the whole page, if pdf-lib has it (a page only pdf.js sees cannot be stored).
    if (!pending.length && pIdx - 1 < pdfLibDoc.getPageCount()) pending.push([{ file: fileName, filePage: pIdx }, { doc: pdfLibDoc, index: pIdx - 1 }]);
    const kept = pending.filter(([, ref]) => !this.report.has(ref));
    for (const [where, ref] of kept) {
      delete ref.measureTilt;
      ref.seq ??= this.seq++;
      this.collector.addPage(null, ref, { alone: true });
      this.report.set(ref, { ...where, codes: { sticker: false, extra: false, foreign: false }, student: "unread" });
    }
    this.warnings.push({ kind: "pageUnread", fileName, page: pIdx, kept: pending.length > 0, error });
  }

  /** Reads one A4 page (a whole scan page or an A3 half) and its tilt: OMR usually measures it with its reading, pages it skips (extra sheets, no template) are measured here. */
  private async readPage(where: PageWhere, image: ImageData, ref: PdfPageRef, counts = true, retry?: () => Promise<string[]>): Promise<void> {
    ref.measureTilt = true;
    ref.seq = this.seq++;
    await this.processPage(where, image, ref, counts, retry);
    const tiltDeg = ref.measureTilt ? await this.measureTilt(image) : null;
    if (tiltDeg !== null) ref.tiltDeg = tiltDeg;
    delete ref.measureTilt;
  }

  /** The page's tilt from its corner markers, or null when unknown; a failed estimate never stops the upload. */
  private async measureTilt(image: ImageData): Promise<number | null> {
    const pool = this.deps.tiltPool;
    if (!pool) return null;
    try {
      const res = await pool.dispatch({ type: "MEASURE_TILT", imageData: image, scanScale: this.omrRun.params.scanScale });
      return res.type === "TILT_RESULT" ? res.tiltDeg : null;
    } catch (err) {
      console.warn("Tilt estimate failed:", err);
      return null;
    }
  }

  /** Both halves of a landscape scan hold a page code of any exam. */
  private async halvesCoded(right: ImageData, left: ImageData): Promise<boolean> {
    if (!this.deps.qrPool) return false;
    for (const half of [right, left]) {
      if (!(await decodeQr(this.deps.qrPool, half)).some((t) => parsePageCode(t))) return false; // NOSONAR: one half at a time
    }
    return true;
  }

  /** Renders the page code's two possible spots (odd and even pages) closer and decodes them: a code the full-page pass missed is usually read there. */
  private async decodeCodeSpots(page: PDFPageProxy): Promise<string[]> {
    const texts: string[] = [];
    for (const side of ["left", "right"] as const) texts.push(...(await decodeQr(this.deps.qrPool, await renderCodeSpot(page, side)))); // NOSONAR: one spot at a time
    return texts;
  }

  /** *counts* is false for the second half of a split A3 page, so progress and page counts follow the uploaded pages. *retry* decodes the page code's spots when the first pass found no page code. */
  private async processPage(where: PageWhere, imageData: ImageData, pageRef: PdfPageRef, counts = true, retry?: () => Promise<string[]>): Promise<void> {
    const fileName = where.file;
    if (counts) this.processedPages++;
    this.deps.onProgress?.({
      phase: "scanning",
      progress: Math.round((this.processedPages / Math.max(this.totalPages, 1)) * 50),
      current: this.processedPages,
      total: this.totalPages,
      fileName,
    });

    const tag = examTag(this.deps.examId);
    let texts = await decodeQr(this.deps.qrPool, imageData);
    if (this.deps.pageCodes && retry && !texts.some((t) => parsePageCode(t) || isExtraSheetCode(t))) texts = [...texts, ...(await retry())];
    const codes = classifyCodes(texts, tag, this.roster.ids);
    if (codes.foreign) this.warnings.push({ kind: "foreignPage", fileName });
    // An unknown ID is noted only after the whole upload: a sticker read later may still name its student (`resolveIds`).
    if (codes.unknownId && !this.idFiles.has(codes.unknownId)) this.idFiles.set(codes.unknownId, fileName);
    if (codes.sticker && !codes.foreign) this.learned.add(codes.sticker);
    if (codes.extra) pageRef.extra = true;
    // Pages are stored exactly as scanned, never painted over: an uncut name corner stays visible, as exports must show the original (issue #211).
    const booklet = this.collector.addPage(codes.student, pageRef, { foreign: codes.foreign, unknownId: codes.unknownId });
    this.report.set(pageRef, { ...where, codes: describeCodes(codes), student: studentSourceOf(codes) });
    if (codes.page !== undefined) this.placeCoded(booklet, pageRef, codes.page, codeVersionLabel(codes.version));
    else if (this.deps.pageCodes) await this.inferPage(booklet, pageRef);
    await this.detectOmr(fileName, imageData, booklet, pageRef);
    this.deps.monitor?.checkMemoryHealth();
  }

  /** A back page whose code was not read takes the slot after its sheet's front (`inferBackPage`); OMR then checks it fits. Only with a template, which says how many pages the exam has. */
  private async inferPage(booklet: StudentBooklet, pageRef: PdfPageRef): Promise<void> {
    const ctx = await this.deps.getOmrContext(booklet.versionLabel);
    const page = ctx ? inferBackPage(booklet, pageRef, templatePagesOf(ctx.templates, this.omr.fitted.get(booklet.pseudonymId))) : null;
    if (page === null) return;
    pageRef.page = page;
    pageRef.inferred = true;
  }

  /** A coded page takes its printed slot unless it names another version than the booklet's first code: then it stays a loose page (kept, never read with the wrong template). */
  private placeCoded(booklet: StudentBooklet, pageRef: PdfPageRef, page: number, label: string): void {
    booklet.versionLabel ??= label;
    if (versionsDiffer(this.deps.exam, booklet.versionLabel, label)) {
      pageRef.otherVersion = label;
      this.warnings.push({ kind: "mixedVersions", student: booklet.studentName || booklet.fallbackCode, kept: booklet.versionLabel, other: label });
      return;
    }
    pageRef.page = page;
    yieldInferred(booklet.pageRefs, page, pageRef);
  }

  // Reuses the imageData rasterized for the QR decode. The template page is the one the page code names; without codes a booklet page maps 1:1 to the blank template's page index (the exam's own page order).
  private async detectOmr(fileName: string, imageData: ImageData, booklet: StudentBooklet, pageRef: PdfPageRef): Promise<void> {
    if (!this.deps.omrPool || pageRef.extra) return;
    // The booklet's version's templates only: a B page never reads with A's boxes.
    const ctx = await this.deps.getOmrContext(booklet.versionLabel);
    if (!ctx) return;
    const coded = booklet.pageRefs.some((r) => r.page !== undefined);
    // A code-less page in a coded booklet has no known place: no OMR rather than the wrong template.
    if (coded && pageRef.page === undefined) return;
    // A page number this booklet already holds keeps its first reading (issue #283): reading it again is wasted work.
    if (pageRef.page !== undefined && booklet.pageRefs.some((r) => r !== pageRef && r.page === pageRef.page && !r.extra)) return;
    const pageNo = pageRef.page ?? booklet.pageRefs.filter((r) => !r.extra).length;
    try {
      // Pins newest first (issue #239): the first template whose boxes sit on the printed ones, else the best fit.
      const read = await readWithTemplates(ctx.templates, this.omr.fitted.get(booklet.pseudonymId), pageNo, async (pageTemplate) => {
        const measureTilt = pageRef.measureTilt === true && !!this.deps.tiltPool;
        const res = await this.deps.omrPool!.dispatch({
          type: "OMR_PROCESS",
          imageData,
          pageTemplate,
          scanScale: this.omrRun.params.scanScale,
          answerKeys: ctx.answerKeys,
          params: this.omrRun.params,
          ...(measureTilt ? { measureTilt } : {}),
        });
        if (res.type !== "OMR_RESULT") return null;
        if (measureTilt && res.tiltDeg !== undefined) {
          pageRef.measureTilt = false;
          if (res.tiltDeg !== null) pageRef.tiltDeg = res.tiltDeg;
        }
        return res;
      });
      if (!read) return;
      // An inferred page whose boxes do not sit on the template's is not that page: it stays loose, unread.
      const fit = read.res.pageStats.templateFit;
      if (pageRef.inferred && fit !== undefined && fit < TEMPLATE_FIT_MIN) {
        delete pageRef.page;
        delete pageRef.inferred;
        return;
      }
      if (read.fits) this.omr.fitted.set(booklet.pseudonymId, read.template.hash);
      this.omr.add(booklet.pseudonymId, read.res, { hash: read.template.hash, pinnedAt: read.template.pinnedAt }, pageRef);
    } catch (error) {
      console.warn(`OMR processing failed for page in ${fileName}:`, error);
      this.warnings.push({ kind: "omrFailed", fileName, error });
    }
  }
}

/** The student row a scan writes: a student already in the exam keeps every stored field (e-mail, list data, course link, per-exam overrides, ...) and the scan only fills an empty name, number or fallback code. The save replaces the whole sealed record, so starting from the scan would erase them. */
export function mergeScannedStudent(existing: StudentRecord | undefined, scanned: StudentRecord): StudentRecord {
  if (!existing) return scanned;
  const { studentName, studentNumber, fallbackCode, ...identity } = scanned;
  // Existing first so fields added later are never forgotten (issue #455); the scan's pseudonym and placeholders still win.
  return {
    ...existing,
    ...identity,
    studentName: existing.studentName || studentName,
    studentNumber: existing.studentNumber || studentNumber,
    fallbackCode: existing.fallbackCode || fallbackCode,
  };
}

/** The student row a scan writes, or null when the stored row failed to decrypt: sealing the merge would replace its real payload with the scan's blanks. */
export function studentToWrite(existing: StudentRecord | undefined, scanned: StudentRecord): StudentRecord | null {
  return existing?.decryptFailed ? null : mergeScannedStudent(existing, scanned);
}

/** Assembles the booklet PDF (filling an earlier scan's placeholders when there is one), seals it and writes student, submission and OMR scores through their repositories. *known* holds the exam's students by join key; *templatePages* is the exam's page count when known. */
export async function saveBooklet(
  booklet: StudentBooklet,
  deps: Pick<IngestDeps, "examId" | "getSessionKey">,
  omrRun: OmrRunInfo,
  omrResults: OmrReading[],
  known: ReadonlyMap<string, StudentRecord> = new Map(),
  more: { templatePages?: number; warnings?: IngestWarning[]; submissions?: readonly SubmissionRecord[]; pageCodes?: boolean; exam?: VersionedExam } = {},
): Promise<{ submissionId: string; label: string } & Pick<Assembled, "placed" | "positions">> {
  const { templatePages = 0, warnings = [], submissions = [], pageCodes = false, exam } = more;
  const { examId } = deps;
  const lib = await import("pdf-lib");
  const key = deps.getSessionKey();
  // Never stored unsealed or under a zero IV: the upload stops and its files can be uploaded again after unlocking.
  if (!key) throw new IngestStopped("locked");
  // The raw QR value never becomes a key or a plain column: it is keyed per exam and sealed into the identity (issue #177).
  const pseudonym = await pseudonymFor(examId, booklet.pseudonymId);
  const coded = booklet.pageRefs.some((r) => r.page !== undefined);
  const extraOnly = onlyExtraPaper(booklet, pageCodes);
  // Unset while the exam has one version or no code was read: the default version, as before versions.
  const versionId = bookletVersionId(exam, booklet.versionLabel);
  // New pages fill only a scan of their own version.
  const sameVersion = (s: SubmissionRecord) => !versionId || !exam || versionIdOf(s, exam) === versionId;
  // An `ID-x` scan joins the earlier scan of that unmatched student (`BookletCollector` reuses its raw); any other unmatched scan is new.
  const joinable = !booklet.isUnmatched || idOfFallbackCode(booklet.fallbackCode) !== null;
  const earlier = (coded || extraOnly) && joinable ? await submissionToJoin(examId, pseudonym.pseudonymHmac, key, submissions, true, sameVersion) : null;

  const label = booklet.studentName || booklet.fallbackCode;
  // The id first: the scan's ciphertext is bound to its submission (AAD, issue #178), and a missing-pages note links to it (issue #381).
  const subId: string = earlier?.id ?? crypto.randomUUID();
  // Read before anything of this submission is written: a joined scan's checked rows are merged, never overwritten.
  const stored = earlier ? await scoreRepository.getBySubmissionId(examId, subId, key) : [];
  // Typed points count as grading too (as `loadUngradedScan` decides): such a scan gets no tilt note and keeps its count.
  const joined = earlier && { ...earlier, graded: earlier.graded || stored.some((row) => !row.omrMeta) };
  const { scanBuffer, placed, positions, repeated, tiltedPages } = await assembleBooklet(lib, booklet, joined, templatePages, label, warnings, subId);

  const { ct: scanCt, iv: scanIv } = await sealScan(subId, scanBuffer, key);

  const scanned: StudentRecord = {
    ...pseudonym,
    examId,
    fallbackCode: booklet.fallbackCode,
    studentName: booklet.studentName,
    studentNumber: booklet.studentNumber,
    piiCt: new Uint8Array([0]),
    piiIv: new Uint8Array(12),
  };
  const existing = known.get(await joinKey(scanned));
  const mismatch = versionMismatch(exam, existing?.versionId, versionId, label);
  if (mismatch) warnings.push(mismatch);
  const student = studentToWrite(existing, scanned);
  if (student) await saveStudentEncrypted(student, key);
  else warnings.push({ kind: "studentUnreadable", student: label });

  if (repeated.length) warnings.push({ kind: "repeatedPages", student: label, pages: repeated, graded: Boolean(joined?.graded) });
  // Written once per booklet, not per MC question and pupil: hundreds of sequential requests in server mode.
  const omrScores = omrResults
    .filter((reading) => placed.has(reading.pageRef))
    .map(({ result, pageStats, template }) => buildOmrScoreRecord(result, { id: crypto.randomUUID(), submissionId: subId, run: withTemplate(omrRun, template), pageStats }));
  const toSave = earlier ? mergeCheckedRows(omrScores, stored) : omrScores;
  // A joined scan's rows go first: if saving the scan then fails, a retry still finds its placeholders and reads them again. A new submission must exist before its rows.
  if (earlier) await scoreRepository.saveMany(examId, subId, toSave, key);

  await saveSubmissionEncrypted(
    {
      id: subId,
      examId,
      pseudonymHmac: pseudonym.pseudonymHmac,
      pseudonymVersion: pseudonym.pseudonymVersion,
      ...(versionId ? { versionId } : {}),
      scanCt,
      scanIv,
      createdAt: earlier?.createdAt ?? new Date().toISOString(),
    },
    key,
    { tilt: tiltedPages },
  );
  if (!earlier) await scoreRepository.saveMany(examId, subId, toSave, key);
  return { submissionId: subId, label, placed, positions };
}

/** One OMR settings snapshot covers the whole batch. A storage failure throws with the earlier booklets already saved (no rollback); the caller reports it. */
export async function ingestScans(files: File[], deps: IngestDeps): Promise<IngestResult> {
  const report = deps.onProgress;
  const warnings: IngestWarning[] = [];
  const omrRun = createOmrRun("scan", deps.omrSettings);

  report?.({ phase: "analyzing", progress: 0 });
  const { sources, totalPages } = await openSources(files, warnings);

  let existing: Awaited<ReturnType<typeof studentRepository.getByExamId>>;
  let pass: ScanPass;
  try {
    // Read once, before scanning (personalised page codes name students by sticker ID) and before writing: a failed read throws, so an imported class list is never overwritten blindly.
    existing = sources.length ? await studentRepository.getByExamId(deps.examId, deps.getSessionKey()) : [];
    pass = new ScanPass(deps, omrRun, totalPages, warnings, stickerIds(existing), unmatchedRaws(existing));
    for (const source of sources) await pass.scan(source); // NOSONAR: sources are scanned in order, one at a time, to bound memory
  } finally {
    // A failed read or page leaves its file and every later one open; pdf.js holds each whole file.
    for (const source of sources) if (source.kind === "pdf") void source.loadingTask.destroy().catch(() => undefined);
  }

  resolveBooklets(pass, deps.exam, warnings);
  const { booklets } = pass.collector;
  const existingKeys = await joinKeys(existing);
  const known = new Map(existing.map((st, i) => [existingKeys[i], st]));
  // Earlier scans with placeholders get filled (issue #220) and extra paper joins its earlier scan (issue #228); read once, only when needed.
  const pageCodes = deps.pageCodes === true;
  const joins = booklets.some((b) => b.pageRefs.some((r) => r.page !== undefined) || onlyExtraPaper(b, pageCodes));
  const submissions = joins ? await submissionRepository.getByExamId(deps.examId, deps.getSessionKey()) : [];
  let bookletCount = 0;
  for (let bIdx = 0; bIdx < booklets.length; bIdx++) {
    const booklet = booklets[bIdx];
    report?.({
      phase: "saving",
      progress: 50 + Math.round(((bIdx + 1) / Math.max(booklets.length, 1)) * 50),
      current: bIdx + 1,
      total: booklets.length,
      pages: booklet.pageRefs.length,
    });
    const templates = (await deps.getOmrContext(booklet.versionLabel))?.templates ?? []; // NOSONAR: cached per version after the scan pass
    const templatePages = templatePagesOf(templates, pass.omr.fitted.get(booklet.pseudonymId));
    const saved = await saveBooklet(booklet, deps, omrRun, pass.omr.resultsFor(booklet.pseudonymId), known, { templatePages, warnings, submissions, pageCodes, exam: deps.exam }); // NOSONAR: one booklet at a time keeps memory bounded and leaves the earlier ones saved when a later one fails
    for (const ref of booklet.pageRefs) {
      const row = pass.report.get(ref);
      if (!row) continue;
      row.scan = saved.label;
      row.position = (saved.positions.get(ref) ?? -1) + 1;
      row.placement = placementOf(ref, saved.placed.has(ref));
    }
    bookletCount++;
  }

  return { fileCount: files.length, pageCount: pass.processedPages, bookletCount, warnings, omr: pass.omr.summary(), report: [...pass.report.values()] };
}

/** `ID-x` fallback code -> raw of the exam's unmatched student that has it (one `ID-x` student per exam). */
function unmatchedRaws(students: readonly StudentRecord[]): Map<string, string> {
  return new Map(students.flatMap((st) => (idOfFallbackCode(st.fallbackCode) && st.pseudonymRaw ? [[st.fallbackCode, st.pseudonymRaw] as [string, string]] : [])));
}

/** After the whole upload was read: `ID-x` pages join the student a sticker of this upload names, one student's booklets become one; IDs still unknown get their note now. */
function resolveBooklets(pass: ScanPass, exam: VersionedExam | undefined, warnings: IngestWarning[]): void {
  const outcome = pass.collector.resolveIds(pass.learned.all(), (from, to) => pass.omr.move(from, to), (a, b) => versionsDiffer(exam, a, b));
  for (const { booklet, other } of outcome.mixed) {
    warnings.push({ kind: "mixedVersions", student: booklet.studentName || booklet.fallbackCode, kept: booklet.versionLabel ?? "", other });
  }
  for (const { refs } of outcome.resolved) {
    for (const ref of refs) {
      const row = pass.report.get(ref);
      if (row?.student === "unknownId") row.student = "learned";
    }
  }
  for (const id of outcome.unresolved) {
    const fileName = pass.idFiles.get(id) ?? "";
    warnings.push(pass.roster.shared.has(id) ? { kind: "sharedId", fileName, id } : { kind: "unknownId", fileName, id });
  }
}
