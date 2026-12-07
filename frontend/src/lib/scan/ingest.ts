/** Scan ingest: uploaded PDFs -> QR decode (+ OMR) per page -> one encrypted booklet per student. No UI here (no dialogs, no component state): the scan page renders `onProgress` and the result. Multi-sheet exams (issue #220, docs/dev/multi_sheet_exams.md): page codes order each booklet, A3 booklet sheets are split, missing pages get placeholders; no scanned page is ever dropped. */
import { releaseCanvas } from "#lib/utils/canvas";
import type { PageViewport, PDFDocumentLoadingTask, PDFDocumentProxy, PDFPageProxy } from "pdfjs-dist";
import type { PDFDocument } from "pdf-lib";
import { loadPdfjs } from "#lib/pdf/pdfjs";
import { openScan, saveStudentEncrypted, saveSubmissionEncrypted, sealScan } from "#lib/db/dbEncryption";
import { pseudonymFor } from "#lib/services/pseudonymRekey";
import { joinKey, joinKeys } from "#lib/crypto/pseudonymKey";
import { studentRepository } from "#lib/repositories/studentRepository";
import type { ExerciseScoreRecord, StudentRecord, SubmissionRecord } from "#lib/db/schema";
import { buildOmrScoreRecord, mergeRedetectionIntoVerified } from "#lib/grading/omrResult";
import { isAgentSuggestion, isScoreReviewed } from "#lib/grading/agentSuggestions";
import { createOmrRun, type OmrPageStats, type OmrRunInfo, type OmrSettingsProfile } from "#lib/grading/omrSettings";
import { scoreRepository } from "#lib/repositories/scoreRepository";
import { readWithTemplates, withTemplate, type OmrTemplateCandidate } from "#lib/grading/omrTemplateChoice";
import { parseStudentQr, stickerRawOf } from "#lib/utils/studentQr";
import { randomCode } from "#lib/utils/randomCode";
import type { QrWorkerRequest, QrWorkerResponse } from "#lib/workers/qrWorker";
import { qrResultOf, type QrResult } from "#lib/scan/qrText";
import { codeMatchesExam, examTag, isExtraSheetCode, parsePageCode } from "#lib/exam/pageCodes";
import { submissionRepository } from "#lib/repositories/submissionRepository";
import { versionIdOf } from "#lib/exam/versions";
import { bookletVersionId, codeVersionLabel, versionMismatch, versionsDiffer, type VersionedExam } from "#lib/scan/scanVersions";
import { scanViewport } from "#lib/scan/scanViewport";
import { addPlaceholderPage, attachOriginals, carryAttachments, halfImage, isA3Landscape, isLandscape, placeholderOf, splitA3 } from "#lib/scan/scanPdf";
import { TILT_NOTICE_DEG } from "#lib/scan/straighten";
import type {
  OmrExerciseAnswerKey,
  OmrExerciseResult,
  OmrTiltRequest,
  OmrTiltResponse,
  OmrWorkerRequest,
  OmrWorkerResponse,
} from "#lib/workers/omrWorker";

export interface PdfPageRef {
  doc: PDFDocument;
  index: number;
  /** Printed page number from the page's code (multi-sheet exams); absent on pages without a readable code. */
  page?: number;
  /** The unsplit A3 page this half came from, kept with the scan (issue #220). */
  original?: { doc: PDFDocument; index: number };
  /** A side of an extra sheet (code `EXM1:X`, issue #228): kept after the exam's pages, never read by OMR. */
  extra?: boolean;
  /** The page's tilt from its corner markers (clockwise on screen), when measured; the page is stored as scanned. */
  tiltDeg?: number;
  /** Upload only, while the page is read: its tilt is still to be measured. */
  measureTilt?: boolean;
}

export interface StudentBooklet {
  pseudonymId: string;
  fallbackCode: string;
  studentName?: string;
  studentNumber?: string;
  isUnmatched: boolean;
  pageRefs: PdfPageRef[];
  /** The version label its first page code named (A for a code without one, issues #339, #348); absent while no page code was read. */
  versionLabel?: string;
}

export type { QrResult };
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
  /** A page code of another exam: the page went to its own unmatched booklet. */
  | { kind: "foreignPage"; fileName: string }
  /** A personalised page code whose sticker ID no student of the exam has: the page went to an unmatched booklet named by the ID. */
  | { kind: "unknownId"; fileName: string; id: string }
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

/** Groups scanned pages into per-student booklets, in scan order. */
export class BookletCollector {
  readonly booklets: StudentBooklet[] = [];
  private current: StudentBooklet | null = null;

  /** A QR page joins the booklet of its pseudonym (current one first, then any earlier one) or opens a new one. A page without QR continues the current booklet, or opens an unmatched one if there is none yet. A page of another exam (`foreign`) opens its own unmatched booklet; a page code with an ID nobody has joins the unmatched booklet of that ID. */
  addPage(qr: QrResult | null, pageRef: PdfPageRef, opts: { foreign?: boolean; unknownId?: string } = {}): StudentBooklet {
    if (opts.foreign) {
      this.current = this.openUnmatched();
    } else if (opts.unknownId) {
      const code = `ID-${opts.unknownId}`;
      this.current = this.booklets.find((b) => b.isUnmatched && b.fallbackCode === code) ?? this.openUnmatched(code);
    } else if (qr) {
      if (this.current?.pseudonymId !== qr.pseudonymId) {
        this.current = this.booklets.find((b) => b.pseudonymId === qr.pseudonymId) ?? this.open(bookletFromQr(qr));
      }
    } else {
      this.current ??= this.openUnmatched();
    }
    this.current.pageRefs.push(pageRef);
    return this.current;
  }

  private openUnmatched(fallbackCode = `UNMATCHED-${randomCode()}`): StudentBooklet {
    return this.open({ pseudonymId: crypto.randomUUID(), fallbackCode, isUnmatched: true, pageRefs: [] });
  }

  private open(booklet: StudentBooklet): StudentBooklet {
    this.booklets.push(booklet);
    return booklet;
  }
}

function bookletFromQr(qr: QrResult): StudentBooklet {
  const parsed = parseStudentQr(qr.pseudonymId) || (qr.rawText ? parseStudentQr(qr.rawText) : null);
  return {
    pseudonymId: qr.pseudonymId,
    fallbackCode: (parsed ? parsed.displayName : null) || qr.fallbackCode || `F-${randomCode()}`,
    studentName: parsed?.displayName,
    studentNumber: parsed?.studentNumber,
    isUnmatched: false,
    pageRefs: [],
  };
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

async function renderPage(page: PDFPageProxy, viewport: PageViewport): Promise<ImageData> {
  const canvas = document.createElement("canvas");
  canvas.width = viewport.width;
  canvas.height = viewport.height;
  const ctx = canvas.getContext("2d")!;
  await page.render({ canvasContext: ctx, canvas, viewport } as any).promise;
  const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
  releaseCanvas(canvas);
  return image;
}

/** What a page's QR codes say: the student (a sticker, or the ID in a personalised page code), its printed page number, whether the page code belongs to another exam, an ID no student has, and whether it is an extra sheet. */
export interface PageCodes {
  student: QrResult | null;
  page?: number;
  foreign: boolean;
  unknownId?: string;
  /** The page carries the extra-sheet code (`EXM1:X`, issue #228); its student comes from the sticker. */
  extra?: boolean;
  /** The page code's version label (`pageCodeLabel`); absent for version A (issues #339, #348). */
  version?: string;
}

type CodesFound = { student: QrResult | null; page?: number; version?: string; foreign: boolean; unknownId?: string; extra: boolean };

/** Adds what one decoded QR text says to *found*. */
function readCode(text: string, tag: string, ids: ReadonlyMap<string, string>, found: CodesFound): void {
  // An extra sheet serves every exam: never foreign, and never mistaken for a name sticker.
  if (isExtraSheetCode(text)) {
    found.extra = true;
    return;
  }
  const code = parsePageCode(text);
  if (!code) {
    found.student ??= qrResultOf(text);
    return;
  }
  if (!codeMatchesExam(code, tag)) {
    found.foreign = true;
    return;
  }
  if (found.page === undefined) {
    found.page = code.page;
    found.version = code.version;
  }
  if (!code.id) return;
  const raw = ids.get(code.id);
  if (raw) found.student = qrResultOf(raw);
  else found.unknownId = code.id;
}

/** *ids* maps sticker IDs to the students' sticker payloads (`stickerIdMap`). */
export function classifyCodes(texts: readonly string[], tag: string, ids: ReadonlyMap<string, string> = new Map()): PageCodes {
  const found: CodesFound = { student: null, foreign: false, extra: false };
  for (const text of texts) readCode(text, tag, ids, found);
  const { student, page, version, foreign, unknownId, extra } = found;
  const own = page !== undefined;
  return {
    student: foreign && !own ? null : student,
    page,
    ...(version ? { version } : {}),
    foreign: foreign && !own,
    ...(unknownId && !student ? { unknownId } : {}),
    ...(extra && !own ? { extra: true } : {}),
  };
}

/** Sticker ID -> sticker payload of the exam's students, for personalised page codes; an ID two students share maps to neither. */
export function stickerIdMap(students: readonly StudentRecord[]): Map<string, string> {
  const ids = new Map<string, string>();
  const shared = new Set<string>();
  for (const st of students) {
    const raw = stickerRawOf(st);
    const id = raw ? parseStudentQr(raw)?.studentNumber?.trim() : undefined;
    if (!raw || !id) continue;
    if (ids.has(id) && ids.get(id) !== raw) shared.add(id);
    ids.set(id, raw);
  }
  for (const id of shared) ids.delete(id);
  return ids;
}

/** Where a page code can sit, as fractions of an A4 page with a margin for skewed scans: 75.5-89.5 mm from the cut side (77-91 mm on sheets printed before issue #227), 6-20 mm from the top (Schulaufgabe.sty section 11, lib/qr/cutCorner.ts PAGE_CODE). */
const CODE_SPOT = { from: 67 / 210, to: 99 / 210, top: 0, bottom: 28 / 297 };
/** Render scale of the closer look: about 430 dpi. */
const CODE_SPOT_SCALE = 6;

async function renderCodeSpot(page: PDFPageProxy, side: "left" | "right"): Promise<ImageData> {
  const base = page.getViewport({ scale: CODE_SPOT_SCALE });
  const x0 = Math.round(base.width * (side === "left" ? CODE_SPOT.from : 1 - CODE_SPOT.to));
  const w = Math.round(base.width * (CODE_SPOT.to - CODE_SPOT.from));
  const h = Math.round(base.height * CODE_SPOT.bottom);
  const viewport = page.getViewport({ scale: CODE_SPOT_SCALE, offsetX: -x0, offsetY: 0 });
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d")!;
  await page.render({ canvasContext: ctx, canvas, viewport } as any).promise;
  const image = ctx.getImageData(0, 0, w, h);
  releaseCanvas(canvas);
  return image;
}

async function decodeQr(pool: IngestDeps["qrPool"], imageData: ImageData): Promise<string[]> {
  if (!pool) return [];
  try {
    const res = await pool.dispatch({ type: "QR_DECODE", imageData });
    return res.type === "QR_CODES" ? res.texts : [];
  } catch {
    return []; // No QR on this page
  }
}

/** PASS 2 state: pages are scanned and grouped one at a time so only one page's pixels are alive. */
class ScanPass {
  readonly collector = new BookletCollector();
  readonly omr = new OmrAccumulator();
  processedPages = 0;

  constructor(
    private readonly deps: IngestDeps,
    private readonly omrRun: OmrRunInfo,
    private readonly totalPages: number,
    private readonly warnings: IngestWarning[],
    /** Sticker ID -> sticker payload, for personalised page codes. */
    private readonly ids: ReadonlyMap<string, string> = new Map(),
  ) {}

  async scan(source: ScanSource): Promise<void> {
    const fileName = source.file.name;
    if (source.kind !== "pdf") {
      // Image files are no longer supported — skip with warning
      console.warn(`Skipping unsupported file type (image): ${fileName}. Only PDF files are supported.`);
      this.warnings.push({ kind: "unsupportedFile", fileName });
      return;
    }

    // Load the same file with pdf-lib for page copying
    const fileBytes = await source.file.arrayBuffer();
    const { PDFDocument: PDFDocClass } = await import("pdf-lib");
    const pdfLibDoc = await PDFDocClass.load(fileBytes, { ignoreEncryption: true });
    // A4 halves of unfolded A3 booklet sheets, created on first need.
    let halves: PDFDocument | null = null;

    for (let pIdx = 1; pIdx <= source.pdf.numPages; pIdx++) {
      const page = await source.pdf.getPage(pIdx); // NOSONAR: one page at a time keeps only one page's pixels alive
      try {
        // ~200 DPI; must equal the scanScale the OMR worker is told, or bubble geometry breaks.
        const viewport = scanViewport(page, this.omrRun.params.scanScale);
        const imageData = await renderPage(page, viewport); // NOSONAR: one page at a time keeps only one page's pixels alive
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
          await this.readPage(fileName, rightImage, { doc: halves, index: right, original }); // NOSONAR: one page at a time
          await this.readPage(fileName, leftImage, { doc: halves, index: left, original }, false); // NOSONAR: one page at a time
        } else {
          // Scan and group immediately, dropping imageData after use
          await this.readPage(fileName, imageData, { doc: pdfLibDoc, index: pIdx - 1 }, true, () => this.decodeCodeSpots(page)); // NOSONAR: one page at a time keeps only one page's pixels alive
        }
      } finally {
        page.cleanup();
      }
    }

    await source.loadingTask.destroy();
  }

  /** Reads one A4 page (a whole scan page or an A3 half) and its tilt: OMR usually measures it with its reading, pages it skips (extra sheets, no template) are measured here. */
  private async readPage(fileName: string, image: ImageData, ref: PdfPageRef, counts = true, retry?: () => Promise<string[]>): Promise<void> {
    ref.measureTilt = true;
    await this.processPage(fileName, image, ref, counts, retry);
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
  private async processPage(fileName: string, imageData: ImageData, pageRef: PdfPageRef, counts = true, retry?: () => Promise<string[]>): Promise<void> {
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
    const codes = classifyCodes(texts, tag, this.ids);
    if (codes.foreign) this.warnings.push({ kind: "foreignPage", fileName });
    if (codes.unknownId) this.warnings.push({ kind: "unknownId", fileName, id: codes.unknownId });
    if (codes.extra) pageRef.extra = true;
    // Pages are stored exactly as scanned, never painted over: an uncut name corner stays visible, as exports must show the original (issue #211).
    const booklet = this.collector.addPage(codes.student, pageRef, { foreign: codes.foreign, unknownId: codes.unknownId });
    if (codes.page !== undefined) this.placeCoded(booklet, pageRef, codes.page, codeVersionLabel(codes.version));
    await this.detectOmr(fileName, imageData, booklet, pageRef);
    this.deps.monitor?.checkMemoryHealth();
  }

  /** A coded page takes its printed slot unless it names another version than the booklet's first code: then it stays a loose page (kept, never read with the wrong template). */
  private placeCoded(booklet: StudentBooklet, pageRef: PdfPageRef, page: number, label: string): void {
    booklet.versionLabel ??= label;
    if (versionsDiffer(this.deps.exam, booklet.versionLabel, label)) {
      this.warnings.push({ kind: "mixedVersions", student: booklet.studentName || booklet.fallbackCode, kept: booklet.versionLabel, other: label });
      return;
    }
    pageRef.page = page;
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
      if (read.fits) this.omr.fitted.set(booklet.pseudonymId, read.template.hash);
      this.omr.add(booklet.pseudonymId, read.res, { hash: read.template.hash, pinnedAt: read.template.pinnedAt }, pageRef);
    } catch (error) {
      console.warn(`OMR processing failed for page in ${fileName}:`, error);
      this.warnings.push({ kind: "omrFailed", fileName, error });
    }
  }
}

/** The student row a scan writes: a student already in the exam (from the Students page) keeps name, e-mail, Mebis/Artemis ids, list flag, list number, time extension and large print, and the scan only fills what is empty. The save replaces the whole sealed record, so without this a scan would erase an imported address. */
export function mergeScannedStudent(existing: StudentRecord | undefined, scanned: StudentRecord): StudentRecord {
  if (!existing) return scanned;
  return {
    ...scanned,
    studentName: existing.studentName || scanned.studentName,
    studentNumber: existing.studentNumber || scanned.studentNumber,
    fallbackCode: existing.fallbackCode || scanned.fallbackCode,
    email: existing.email,
    mebisId: existing.mebisId,
    artemisId: existing.artemisId,
    fromList: existing.fromList,
    classPosition: existing.classPosition,
    timeExtension: existing.timeExtension,
    largePrint: existing.largePrint,
    versionId: existing.versionId,
  };
}

/** The student row a scan writes, or null when the stored row failed to decrypt: sealing the merge would replace its real payload with the scan's blanks. */
export function studentToWrite(existing: StudentRecord | undefined, scanned: StudentRecord): StudentRecord | null {
  return existing?.decryptFailed ? null : mergeScannedStudent(existing, scanned);
}

/** The order a booklet's pages are stored in: by printed page 1..n when pages carry codes (a placeholder for each one missing, n = the template's page count or the highest code seen), then pages scanned twice or without a readable code, in scan order. Without codes: scan order. Extra sheets (issue #228) always come last, in scan order. Every scanned page appears exactly once. */
export function bookletLayout(refs: readonly PdfPageRef[], templatePages = 0): { slots: (PdfPageRef | number)[]; extras: PdfPageRef[] } {
  if (!refs.some((r) => r.page !== undefined)) return { slots: refs.filter((r) => !r.extra), extras: refs.filter((r) => r.extra) };
  const last = Math.max(templatePages, ...refs.map((r) => r.page ?? 0));
  const byPage = new Map<number, PdfPageRef>();
  const extras: PdfPageRef[] = [];
  for (const ref of refs) {
    if (ref.page !== undefined && ref.page <= last && !byPage.has(ref.page)) byPage.set(ref.page, ref);
    else extras.push(ref);
  }
  const slots: (PdfPageRef | number)[] = [];
  for (let page = 1; page <= last; page++) slots.push(byPage.get(page) ?? page);
  return { slots, extras };
}

interface JoinedScan {
  id: string;
  createdAt: string;
  doc: PDFDocument;
  graded: boolean;
  /** Its stored tilted-page count (null: not measured). */
  tiltedPages: number | null;
}

/** A submission of this student that new pages join instead of starting a second one: the first whose scan still has placeholders (they get filled), else with *anyScan* (a booklet of only extra paper, issue #228, or coded pages scanned again, issue #283) the newest with a scan (the pages are appended). *graded*: it has an annotation layer, so it cannot be split. *submissions* are the exam's, read once per upload. */
async function submissionToJoin(
  examId: string,
  pseudonymHmac: string,
  key: CryptoKey | null,
  submissions: readonly SubmissionRecord[],
  anyScan: boolean,
  sameVersion: (s: SubmissionRecord) => boolean = () => true,
): Promise<JoinedScan | null> {
  if (!key) return null;
  const lib = await import("pdf-lib");
  const own = submissions.filter((s) => s.pseudonymHmac === pseudonymHmac && sameVersion(s)).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  let newest: JoinedScan | null = null;
  for (const summary of own) {
    const sub = summary.scanCt ? summary : await submissionRepository.getById(examId, summary.id, key);
    if (!sub?.scanCt || !sub.scanIv) continue;
    const doc = await lib.PDFDocument.load(await openScan(sub.id, sub.scanCt, sub.scanIv, key), { ignoreEncryption: true });
    const found = { id: sub.id, createdAt: sub.createdAt, doc, graded: Boolean(sub.annotationCt || sub.hasAnnotations), tiltedPages: sub.tiltedPages ?? null };
    if (doc.getPages().some((p) => placeholderOf(lib, p) !== null)) return found;
    newest ??= found;
  }
  return anyScan ? newest : null;
}

/** A booklet that holds no printed exam page belongs after the student's earlier scan (issue #228): extra sheets, or with *pageCodes* also loose paper with a sticker (without page codes every exam page looks like that). */
export function onlyExtraPaper(booklet: Pick<StudentBooklet, "pageRefs" | "isUnmatched">, pageCodes: boolean): boolean {
  return !booklet.isUnmatched && booklet.pageRefs.length > 0 && booklet.pageRefs.every((r) => r.extra || (pageCodes && r.page === undefined));
}

const copyPage = async (doc: PDFDocument, ref: PdfPageRef) => doc.addPage((await doc.copyPages(ref.doc, [ref.index]))[0]);

/** What assembling a booklet did: the page numbers still missing, and the scanned pages that took their slot, the only ones whose MC answers are saved (issue #283). */
interface Filled {
  missing: number[];
  placed: Set<PdfPageRef>;
}

/** A first scan: the pages in slot order, a placeholder for each missing slot, then the extras. */
async function fillSlots(lib: typeof import("pdf-lib"), out: PDFDocument, slots: (PdfPageRef | number)[], extras: PdfPageRef[]): Promise<Filled> {
  const missing: number[] = [];
  const placed = new Set<PdfPageRef>();
  for (const slot of slots) {
    if (typeof slot === "number") {
      await addPlaceholderPage(lib, out, slot); // NOSONAR: page order matters
      missing.push(slot);
    } else {
      await copyPage(out, slot); // NOSONAR: page order matters
      placed.add(slot);
    }
  }
  for (const ref of extras) await copyPage(out, ref); // NOSONAR: page order matters
  return { missing, placed };
}

/** A later scan: earlier pages stay where they are, a placeholder gives way to its page from this scan, every other new page goes after them. A page took a slot when it filled a placeholder, or when its number lies past the earlier scan's pages (a later page the earlier scan never had). */
async function fillEarlier(lib: typeof import("pdf-lib"), out: PDFDocument, earlier: PDFDocument, slots: (PdfPageRef | number)[], refs: PdfPageRef[]): Promise<Filled> {
  const fresh = new Map(slots.filter((s): s is PdfPageRef => typeof s !== "number").map((r) => [r.page, r]));
  const used = new Set<PdfPageRef>();
  const missing: number[] = [];
  for (const [i, page] of earlier.getPages().entries()) {
    const wanted = placeholderOf(lib, page);
    const ref = wanted === null ? undefined : fresh.get(wanted);
    if (ref) {
      await copyPage(out, ref); // NOSONAR: page order matters
      used.add(ref);
    } else {
      out.addPage((await out.copyPages(earlier, [i]))[0]); // NOSONAR: page order matters
      if (wanted !== null) missing.push(wanted);
    }
  }
  const beyond = new Set<number>();
  for (const ref of refs) {
    if (used.has(ref)) continue;
    await copyPage(out, ref); // NOSONAR: page order matters
    if (ref.page !== undefined && !ref.extra && ref.page > earlier.getPageCount() && !beyond.has(ref.page)) {
      beyond.add(ref.page);
      used.add(ref);
    }
  }
  return { missing, placed: used };
}

/** Fresh readings merged onto a joined scan's rows (issue #283): an agent suggestion stays as it is; a verified or hand-set row keeps the teacher's decision, merged like the verify page's re-run (`mergeRedetectionIntoVerified`; a hand-set row has no detection and stays as it is); an unverified detection is replaced. */
export function mergeCheckedRows(fresh: readonly ExerciseScoreRecord[], stored: readonly ExerciseScoreRecord[]): ExerciseScoreRecord[] {
  const byExercise = new Map(stored.map((row) => [row.exerciseId, row]));
  return fresh.map((row) => {
    const old = byExercise.get(row.exerciseId);
    // An agent's suggestion (issue #361) is never replaced by a reading, confirmed or not; merging would also overwrite the suggestion kept in `original`.
    if (old && isAgentSuggestion(old.omrMeta)) return old;
    return old && (!old.omrMeta || isScoreReviewed(old.omrMeta)) ? mergeRedetectionIntoVerified(old, row) : row;
  });
}

/** Printed pages of this upload that did not take a slot although they carry a page code: the scan already held that page. */
function repeatedPages(refs: readonly PdfPageRef[], placed: ReadonlySet<PdfPageRef>): number[] {
  const pages = refs.flatMap((r) => (r.page !== undefined && !r.extra && !placed.has(r) ? [r.page] : []));
  return [...new Set(pages)].sort((a, b) => a - b);
}

/** The booklet's PDF (an earlier scan's placeholders filled when there is one), the pages that took their slot and the repeated page numbers; notes missing and loose pages in *warnings*. */
async function assembleBooklet(
  lib: typeof import("pdf-lib"),
  booklet: StudentBooklet,
  earlier: JoinedScan | null,
  templatePages: number,
  label: string,
  warnings: IngestWarning[],
  submissionId: string,
): Promise<{ scanBuffer: Uint8Array; placed: Set<PdfPageRef>; repeated: number[]; tiltedPages: number | undefined }> {
  const out = await lib.PDFDocument.create();
  const { slots, extras } = bookletLayout(booklet.pageRefs, templatePages);
  const { missing, placed } = earlier ? await fillEarlier(lib, out, earlier.doc, slots, booklet.pageRefs) : await fillSlots(lib, out, slots, extras);
  // The unsplit A3 sheets stay with the student's scan (exported and erased with it).
  const originals = booklet.pageRefs.flatMap((r) => (r.original ? [r.original] : []));
  if (originals.length) await attachOriginals(lib, out, originals, earlier?.doc ?? null);
  else if (earlier) await carryAttachments(lib, earlier.doc, out);
  if (missing.length) warnings.push({ kind: "missingPages", student: label, pages: missing, submissionId });
  const tilted = booklet.pageRefs.filter((r) => r.tiltDeg !== undefined && Math.abs(r.tiltDeg) >= TILT_NOTICE_DEG).length;
  // A graded scan cannot be straightened (its marks would move off the writing): no note that leads only to a refusal.
  if (tilted && !earlier?.graded) warnings.push({ kind: "tiltedPages", student: label, count: tilted, submissionId });
  // Extra sheets are expected; only loose paper gets a note (a repeated page has its own).
  const loose = extras.filter((r) => !r.extra && r.page === undefined).length;
  if (!earlier && loose) warnings.push({ kind: "extraPages", student: label, count: loose });
  return { scanBuffer: await out.save(), placed, repeated: repeatedPages(booklet.pageRefs, placed), tiltedPages: tiltCountAfter(booklet.pageRefs, tilted, earlier) };
}

/** The scan's tilted-page count after this upload, or undefined to keep the stored one: nothing measured, a graded scan (never offered), or an unmeasured earlier scan this upload adds no tilted page to. */
export function tiltCountAfter(refs: readonly PdfPageRef[], tilted: number, earlier: Pick<JoinedScan, "graded" | "tiltedPages"> | null): number | undefined {
  if (!refs.some((r) => r.tiltDeg !== undefined)) return undefined;
  if (!earlier) return tilted;
  if (earlier.graded) return undefined;
  if (earlier.tiltedPages === null) return tilted ? tilted : undefined;
  return earlier.tiltedPages + tilted;
}

/** Assembles the booklet PDF (filling an earlier scan's placeholders when there is one), seals it and writes student, submission and OMR scores through their repositories. *known* holds the exam's students by join key; *templatePages* is the exam's page count when known. */
export async function saveBooklet(
  booklet: StudentBooklet,
  deps: Pick<IngestDeps, "examId" | "getSessionKey">,
  omrRun: OmrRunInfo,
  omrResults: OmrReading[],
  known: ReadonlyMap<string, StudentRecord> = new Map(),
  more: { templatePages?: number; warnings?: IngestWarning[]; submissions?: readonly SubmissionRecord[]; pageCodes?: boolean; exam?: VersionedExam } = {},
): Promise<void> {
  const { templatePages = 0, warnings = [], submissions = [], pageCodes = false, exam } = more;
  const { examId } = deps;
  const lib = await import("pdf-lib");
  const key = deps.getSessionKey();
  // The raw QR value never becomes a key or a plain column: it is keyed per exam and sealed into the identity (issue #177).
  const pseudonym = await pseudonymFor(examId, booklet.pseudonymId);
  const coded = booklet.pageRefs.some((r) => r.page !== undefined);
  const extraOnly = onlyExtraPaper(booklet, pageCodes);
  // Unset while the exam has one version or no code was read: the default version, as before versions.
  const versionId = bookletVersionId(exam, booklet.versionLabel);
  // New pages fill only a scan of their own version.
  const sameVersion = (s: SubmissionRecord) => !versionId || !exam || versionIdOf(s, exam) === versionId;
  const earlier = (coded || extraOnly) && !booklet.isUnmatched ? await submissionToJoin(examId, pseudonym.pseudonymHmac, key, submissions, true, sameVersion) : null;

  const label = booklet.studentName || booklet.fallbackCode;
  // The id first: the scan's ciphertext is bound to its submission (AAD, issue #178), and a missing-pages note links to it (issue #381).
  const subId: string = earlier?.id ?? crypto.randomUUID();
  // Read before anything of this submission is written: a joined scan's checked rows are merged, never overwritten.
  const stored = earlier ? await scoreRepository.getBySubmissionId(examId, subId, key) : [];
  // Typed points count as grading too (as `loadUngradedScan` decides): such a scan gets no tilt note and keeps its count.
  const joined = earlier && { ...earlier, graded: earlier.graded || stored.some((row) => !row.omrMeta) };
  const { scanBuffer, placed, repeated, tiltedPages } = await assembleBooklet(lib, booklet, joined, templatePages, label, warnings, subId);

  let scanCt: Uint8Array | undefined;
  let scanIv: Uint8Array | undefined;
  if (key) ({ ct: scanCt, iv: scanIv } = await sealScan(subId, scanBuffer, key));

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
      scanIv: scanIv || new Uint8Array(12),
      createdAt: earlier?.createdAt ?? new Date().toISOString(),
    },
    key,
    { tilt: tiltedPages },
  );
  if (!earlier) await scoreRepository.saveMany(examId, subId, toSave, key);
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
    pass = new ScanPass(deps, omrRun, totalPages, warnings, stickerIdMap(existing));
    for (const source of sources) await pass.scan(source); // NOSONAR: sources are scanned in order, one at a time, to bound memory
  } finally {
    // A failed read or page leaves its file and every later one open; pdf.js holds each whole file.
    for (const source of sources) if (source.kind === "pdf") void source.loadingTask.destroy().catch(() => undefined);
  }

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
    // The exam's page count from the template this booklet was read with (a reprint may have another).
    const fitted = pass.omr.fitted.get(booklet.pseudonymId);
    const templates = (await deps.getOmrContext(booklet.versionLabel))?.templates ?? []; // NOSONAR: cached per version after the scan pass
    const templatePages = (templates.find((t) => t.hash === fitted) ?? templates[0])?.payload.pages.length ?? 0;
    await saveBooklet(booklet, deps, omrRun, pass.omr.resultsFor(booklet.pseudonymId), known, { templatePages, warnings, submissions, pageCodes, exam: deps.exam }); // NOSONAR: one booklet at a time keeps memory bounded and leaves the earlier ones saved when a later one fails
    bookletCount++;
  }

  return { fileCount: files.length, pageCount: pass.processedPages, bookletCount, warnings, omr: pass.omr.summary() };
}
