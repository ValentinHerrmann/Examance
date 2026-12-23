/** Scan ingest, assembly (docs/dev/multi_sheet_exams.md "Scanning"): a booklet's pages become its stored scan, either a new one or filling the placeholders of the student's earlier scan. Never drops a scanned page. */
import type { PDFDocument } from "pdf-lib";
import { openScan } from "#lib/db/dbEncryption";
import type { ExerciseScoreRecord, SubmissionRecord } from "#lib/db/schema";
import { mergeRedetectionIntoVerified } from "#lib/grading/omrResult";
import { isAgentSuggestion, isScoreReviewed } from "#lib/grading/agentSuggestions";
import { submissionRepository } from "#lib/repositories/submissionRepository";
import { addPlaceholderPage, attachOriginals, carryAttachments, placeholderOf } from "#lib/scan/scanPdf";
import { TILT_NOTICE_DEG } from "#lib/scan/straighten";
import { bookletLayout, type PdfPageRef, type StudentBooklet } from "#lib/scan/pageGrouping";
import type { IngestWarning } from "#lib/scan/ingestTypes";

export interface JoinedScan {
  id: string;
  createdAt: string;
  doc: PDFDocument;
  graded: boolean;
  /** Its stored tilted-page count (null: not measured). */
  tiltedPages: number | null;
}

/** A submission of this student that new pages join instead of starting a second one: the first whose scan still has placeholders (they get filled), else with *anyScan* (a booklet of only extra paper, issue #228, or coded pages scanned again, issue #283) the newest with a scan (the pages are appended). *graded*: it has an annotation layer, so it cannot be split. *submissions* are the exam's, read once per upload; each candidate is read fresh. */
export async function submissionToJoin(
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
    // Read again, never from the upload's list: a merge, straighten, rearrange or assign done since would be overwritten (C1).
    const sub = await submissionRepository.getById(examId, summary.id, key); // NOSONAR: newest first, stops at the first scan with placeholders
    if (!sub?.scanCt || !sub.scanIv || sub.pseudonymHmac !== pseudonymHmac || !sameVersion(sub)) continue;
    const doc = await lib.PDFDocument.load(await openScan(sub.id, sub.scanCt, sub.scanIv, key), { ignoreEncryption: true });
    const found = { id: sub.id, createdAt: sub.createdAt, doc, graded: Boolean(sub.annotationCt || sub.hasAnnotations), tiltedPages: sub.tiltedPages ?? null };
    if (doc.getPages().some((p) => placeholderOf(lib, p) !== null)) return found;
    newest ??= found;
  }
  return anyScan ? newest : null;
}

/** What assembling a booklet did: the page numbers still missing, the scanned pages that took their slot (the only ones whose MC answers are saved, issue #283) and where each scanned page of the upload landed (0-based). */
interface Filled {
  missing: number[];
  placed: Set<PdfPageRef>;
  positions: Map<PdfPageRef, number>;
}

/** Copies *ref* to the end of *out* and records where it landed. */
async function copyPage(out: PDFDocument, ref: PdfPageRef, positions: Map<PdfPageRef, number>): Promise<void> {
  positions.set(ref, out.getPageCount());
  out.addPage((await out.copyPages(ref.doc, [ref.index]))[0]);
}

/** A first scan: the pages in slot order, a placeholder for each missing slot, then the extras. */
async function fillSlots(lib: typeof import("pdf-lib"), out: PDFDocument, slots: (PdfPageRef | number)[], extras: PdfPageRef[]): Promise<Filled> {
  const missing: number[] = [];
  const placed = new Set<PdfPageRef>();
  const positions = new Map<PdfPageRef, number>();
  for (const slot of slots) {
    if (typeof slot === "number") {
      await addPlaceholderPage(lib, out, slot); // NOSONAR: page order matters
      missing.push(slot);
    } else {
      await copyPage(out, slot, positions); // NOSONAR: page order matters
      placed.add(slot);
    }
  }
  for (const ref of extras) await copyPage(out, ref, positions); // NOSONAR: page order matters
  return { missing, placed, positions };
}

/** A later scan: earlier pages stay where they are, a placeholder gives way to its page from this scan, every other new page goes after them. A page took a slot when it filled a placeholder, or when its number lies past the earlier scan's pages (a later page the earlier scan never had). */
async function fillEarlier(lib: typeof import("pdf-lib"), out: PDFDocument, earlier: PDFDocument, slots: (PdfPageRef | number)[], refs: PdfPageRef[]): Promise<Filled> {
  const fresh = new Map(slots.filter((s): s is PdfPageRef => typeof s !== "number").map((r) => [r.page, r]));
  const used = new Set<PdfPageRef>();
  const missing: number[] = [];
  const positions = new Map<PdfPageRef, number>();
  for (const [i, page] of earlier.getPages().entries()) {
    const wanted = placeholderOf(lib, page);
    const ref = wanted === null ? undefined : fresh.get(wanted);
    if (ref) {
      await copyPage(out, ref, positions); // NOSONAR: page order matters
      used.add(ref);
    } else {
      out.addPage((await out.copyPages(earlier, [i]))[0]); // NOSONAR: page order matters
      if (wanted !== null) missing.push(wanted);
    }
  }
  const beyond = new Set<number>();
  for (const ref of refs) {
    if (used.has(ref)) continue;
    await copyPage(out, ref, positions); // NOSONAR: page order matters
    if (ref.page !== undefined && !ref.extra && ref.page > earlier.getPageCount() && !beyond.has(ref.page)) {
      beyond.add(ref.page);
      used.add(ref);
    }
  }
  return { missing, placed: used, positions };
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

/** Thrown when an assembled scan would not hold every scanned page exactly once: nothing of the booklet is saved. */
export class PageLost extends Error {}

export interface Assembled {
  scanBuffer: Uint8Array;
  placed: Set<PdfPageRef>;
  positions: Map<PdfPageRef, number>;
  repeated: number[];
  tiltedPages: number | undefined;
}

/** The booklet's PDF (an earlier scan's placeholders filled when there is one), the pages that took their slot, where each page landed and the repeated page numbers; notes missing, inferred and loose pages in *warnings*. */
export async function assembleBooklet(
  lib: typeof import("pdf-lib"),
  booklet: StudentBooklet,
  earlier: JoinedScan | null,
  templatePages: number,
  label: string,
  warnings: IngestWarning[],
  submissionId: string,
): Promise<Assembled> {
  const out = await lib.PDFDocument.create();
  const { slots, extras } = bookletLayout(booklet.pageRefs, templatePages);
  const { missing, placed, positions } = earlier ? await fillEarlier(lib, out, earlier.doc, slots, booklet.pageRefs) : await fillSlots(lib, out, slots, extras);
  // Never drop a scanned page (legal requirement): each one is in the scan exactly once, or nothing is saved.
  if (positions.size !== booklet.pageRefs.length || booklet.pageRefs.some((r) => !positions.has(r))) throw new PageLost(`Scan of ${label}: ${booklet.pageRefs.length - positions.size} page(s) would be lost`);
  // The unsplit A3 sheets stay with the student's scan (exported and erased with it).
  const originals = booklet.pageRefs.flatMap((r) => (r.original ? [r.original] : []));
  if (originals.length) await attachOriginals(lib, out, originals, earlier?.doc ?? null);
  else if (earlier) await carryAttachments(lib, earlier.doc, out);
  if (missing.length) warnings.push({ kind: "missingPages", student: label, pages: missing, submissionId });
  const inferred = booklet.pageRefs.flatMap((r) => (r.inferred && r.page !== undefined && placed.has(r) ? [r.page] : []));
  if (inferred.length) warnings.push({ kind: "inferredPages", student: label, pages: inferred, submissionId });
  const unprinted = [...new Set(booklet.pageRefs.flatMap((r) => r.unprintedPage ?? []))];
  if (unprinted.length) warnings.push({ kind: "unprintedPages", student: label, pages: unprinted, submissionId });
  const tilted = booklet.pageRefs.filter((r) => r.tiltDeg !== undefined && Math.abs(r.tiltDeg) >= TILT_NOTICE_DEG).length;
  // A graded scan cannot be straightened (its marks would move off the writing): no note that leads only to a refusal.
  if (tilted && !earlier?.graded) warnings.push({ kind: "tiltedPages", student: label, count: tilted, submissionId });
  // Extra sheets are expected; only loose paper gets a note (a repeated or unprinted page has its own).
  const loose = extras.filter((r) => !r.extra && r.page === undefined && r.unprintedPage === undefined).length;
  if (!earlier && loose) warnings.push({ kind: "extraPages", student: label, count: loose });
  return { scanBuffer: await out.save(), placed, positions, repeated: repeatedPages(booklet.pageRefs, placed), tiltedPages: tiltCountAfter(booklet.pageRefs, tilted, earlier) };
}

/** The scan's tilted-page count after this upload, or undefined to keep the stored one: nothing measured, a graded scan (never offered), or an unmeasured earlier scan this upload adds no tilted page to. */
export function tiltCountAfter(refs: readonly PdfPageRef[], tilted: number, earlier: Pick<JoinedScan, "graded" | "tiltedPages"> | null): number | undefined {
  if (!refs.some((r) => r.tiltDeg !== undefined)) return undefined;
  if (!earlier) return tilted;
  if (earlier.graded) return undefined;
  if (earlier.tiltedPages === null) return tilted || undefined;
  return earlier.tiltedPages + tilted;
}
