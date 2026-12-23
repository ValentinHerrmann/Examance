/** Scan ingest: uploaded PDFs -> QR decode (+ OMR) per page -> one encrypted booklet per student. No UI here (no dialogs, no component state): the scan page renders `onProgress` and the result. Multi-sheet exams (issue #220, docs/dev/multi_sheet_exams.md): page codes order each booklet, A3 booklet sheets are split, missing pages get placeholders; no scanned page is ever dropped. */
import type { PDFDocumentLoadingTask, PDFDocumentProxy, PDFPageProxy } from "pdfjs-dist";
import type { PDFDocument } from "pdf-lib";
import { loadPdfjs } from "#lib/pdf/pdfjs";
import { joinKeys } from "#lib/crypto/pseudonymKey";
import { studentRepository } from "#lib/repositories/studentRepository";
import type { StudentRecord } from "#lib/db/schema";
import { createOmrRun, type OmrRunInfo } from "#lib/grading/omrSettings";
import { readWithTemplates, TEMPLATE_FIT_MIN, type OmrTemplateCandidate } from "#lib/grading/omrTemplateChoice";
import { examTag, isExtraSheetCode, isPrintedPage, parsePageCode } from "#lib/exam/pageCodes";
import { submissionRepository } from "#lib/repositories/submissionRepository";
import { codeVersionLabel, versionsDiffer, type VersionedExam } from "#lib/scan/scanVersions";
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
import { describeCodes, placementOf, type ScanReportRow } from "#lib/scan/scanReport";
import { OmrAccumulator } from "#lib/scan/omrAccumulator";
import { saveBooklet } from "#lib/scan/saveBooklet";
import { IngestStopped, type IngestDeps, type IngestResult, type IngestWarning } from "#lib/scan/ingestTypes";

export function isPdfFile(file: Pick<File, "name" | "type">): boolean {
  return file.type === "application/pdf" || file.name.endsWith(".pdf");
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
    if (this.deps.pageCodes && retry && !texts.some(isUsableCode)) texts = [...texts, ...(await retry())];
    const codes = classifyCodes(texts, tag, this.roster.ids);
    if (codes.foreign) this.warnings.push({ kind: "foreignPage", fileName });
    // An unknown ID is noted only after the whole upload: a sticker read later may still name its student (`resolveIds`).
    if (codes.unknownId && !this.idFiles.has(codes.unknownId)) this.idFiles.set(codes.unknownId, fileName);
    if (codes.sticker && !codes.foreign) this.learned.add(codes.sticker);
    if (codes.extra) pageRef.extra = true;
    if (codes.unprintedPage !== undefined) pageRef.unprintedPage = codes.unprintedPage;
    // Pages are stored exactly as scanned, never painted over: an uncut name corner stays visible, as exports must show the original (issue #211).
    const booklet = this.collector.addPage(codes.student, pageRef, { foreign: codes.foreign, unknownId: codes.unknownId });
    this.report.set(pageRef, { ...where, codes: describeCodes(codes), student: studentSourceOf(codes) });
    if (codes.page !== undefined) this.placeCoded(booklet, pageRef, codes.page, codeVersionLabel(codes.version));
    else if (this.deps.pageCodes && pageRef.unprintedPage === undefined) await this.inferPage(booklet, pageRef);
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
    if (!this.deps.omrPool || pageRef.extra || pageRef.unprintedPage !== undefined) return;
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

/** An extra sheet's code, or a page code naming a page that can carry one. */
function isUsableCode(text: string): boolean {
  const code = parsePageCode(text);
  return code ? isPrintedPage(code) : isExtraSheetCode(text);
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
