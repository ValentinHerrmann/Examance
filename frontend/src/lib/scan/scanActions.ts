/** Delete, split, merge, assignment, page arrangement and straightening of stored scans (scan page, issue #292); every write goes through the repositories, so both storage modes behave alike. */
import { parseStrokeLayer } from '#lib/grading/strokeGeometry';
import { errorText } from '#lib/utils/errorText';
import { openAnnotation, openScan, sealScan } from '#lib/db/dbEncryption';
import type { ExerciseScoreRecord, PseudonymVersion, StudentRecord, SubmissionRecord } from '#lib/db/schema';
import { joinKey } from '#lib/crypto/pseudonymKey';
import { bytesToHex } from '#lib/crypto/hex';
import { scoreRepository } from '#lib/repositories/scoreRepository';
import { studentRepository } from '#lib/repositories/studentRepository';
import { submissionRepository } from '#lib/repositories/submissionRepository';
import { pseudonymFor } from '#lib/services/pseudonymRekey';
import { randomCode } from '#lib/utils/randomCode';
import { addPlaceholderPage, carryAttachments, placeholderOf, restoreScannedPage, straightenedOf, straightenPage } from '#lib/scan/scanPdf';
import { shouldStraighten, TILT_NOTICE_DEG } from '#lib/scan/straighten';
import { mergePlan, missingPagesOf, orderOf, scannedSources, slotCountOf, type Arrangement, type MergePlan } from '#lib/scan/pageArrangement';
import { renderScanPage, rereadWithVersionTemplates, spawnOmrRunner } from '#lib/grading/mcRerun';
import { createOmrRun } from '#lib/grading/omrSettings';
import { versionCandidatesLoader } from '#lib/grading/omrTemplatePins';
import { versionIdOf } from '#lib/exam/versions';
import { versionMismatch, type VersionedExam } from '#lib/scan/scanVersions';
import { idOfFallbackCode } from '#lib/scan/pageGrouping';
import { omrSettingsStore } from '#lib/stores/omrSettings';
import { loadPdfjs } from '#lib/pdf/pdfjs';
import { get } from 'svelte/store';
import { newTrashGroup } from '#lib/trash/group';
import type { TranslationKey } from '#lib/i18n/types';

export interface ScanRef {
  id: string;
  pseudonymHmac: string;
  pseudonymVersion?: PseudonymVersion;
  createdAt: string;
  /** The student came from the Students page: deleting the scan keeps them. */
  fromList?: boolean;
}

/** A row of the scan list: what the table, preview, merge and straighten dialogs need of one submission. */
export interface ScannedSubmissionItem extends ScanRef {
  fallbackCode: string;
  studentName?: string;
  studentNumber?: string;
  scanCt?: Uint8Array;
  scanIv?: Uint8Array;
  totalScore?: number;
  annotationCt?: Uint8Array;
  annotationIv?: Uint8Array;
  /** Server mode lists only this flag, never the marks layer itself. */
  hasAnnotations?: boolean;
  /** Pages tilted by 1° or more; null when not measured yet (docs/dev/omr.md "Tilted pages"). */
  tiltedPages?: number | null;
}

/** A split the page must explain instead of attempting: `key` is an i18n key, `params` its values. */
export class SplitRefused extends Error {
  constructor(
    readonly key: TranslationKey,
    readonly params: Record<string, string | number> = {},
  ) {
    super(key);
  }
}

/** Deletes scans and the students only they used; a student still linked to another submission of the exam, or entered on the Students page, keeps their record. The one delete path for scans. */
export async function deleteScans(examId: string, items: readonly ScanRef[], opts: { group: string; key: CryptoKey | null }): Promise<void> {
  // Read before any delete: a failed read must stop here, never delete a student still in use.
  const subs = await submissionRepository.getByExamId(examId, opts.key);
  const students = await studentRepository.getByExamId(examId, opts.key);
  const listed = new Set(await Promise.all(students.filter((st) => st.fromList && st.pseudonymHmac).map((st) => joinKey(st))));
  const uses = new Map<string, number>();
  for (const k of await Promise.all(subs.map((sub) => joinKey(sub)))) uses.set(k, (uses.get(k) ?? 0) + 1);
  const itemKeys = await Promise.all(items.map((item) => joinKey({ ...item, examId })));
  const orphans: ScanRef[] = [];
  for (const [i, item] of items.entries()) {
    await submissionRepository.delete(examId, item.id, { group: opts.group }); // NOSONAR: deletes run in order, so a failure leaves a clean prefix
    const left = (uses.get(itemKeys[i]) ?? 1) - 1;
    uses.set(itemKeys[i], left);
    if (!item.fromList && !listed.has(itemKeys[i]) && left <= 0) orphans.push(item);
  }
  await Promise.all(
    orphans.map((item) =>
      studentRepository.delete({ examId, pseudonymHmac: item.pseudonymHmac, pseudonymVersion: item.pseudonymVersion }, { group: opts.group }),
    ),
  );
}

/** Removes unmatched students (`UNMATCHED-…`, `ID-x`) no scan uses, for good (housekeeping, no trash entry). An upload saves a student before its submission: the submissions are read again before any delete, so a scan saved in between keeps its student (C4). */
export async function removeOrphanedUnmatched(examId: string, key: CryptoKey | null): Promise<void> {
  // Read before any delete: a failed read must stop here, never delete a student still in use.
  const students = await studentRepository.getByExamId(examId, key);
  const unmatched = students.filter((s) => s.pseudonymHmac && s.fallbackCode && (s.fallbackCode.startsWith('UNMATCHED-') || idOfFallbackCode(s.fallbackCode)));
  if (!unmatched.length) return;
  const usedKeys = async () => new Set(await Promise.all((await submissionRepository.getByExamId(examId, key)).filter((sub) => sub.pseudonymHmac).map((sub) => joinKey(sub))));
  const studentKeys = await Promise.all(unmatched.map((s) => joinKey(s)));
  const used = await usedKeys();
  const orphans = unmatched.flatMap((s, i) => (used.has(studentKeys[i]) ? [] : [{ s, k: studentKeys[i] }]));
  if (!orphans.length) return;
  const usedNow = await usedKeys();
  for (const { s, k } of orphans) {
    if (!usedNow.has(k)) await studentRepository.delete(s, { permanent: true }); // NOSONAR: one at a time, a failure leaves the rest
  }
}

/** An MC row read from a page at or after *firstMoved* (0-based scan page), rebased onto the second part; null when it stays. */
function movedRow(row: ExerciseScoreRecord, firstMoved: number, part2Id: string): ExerciseScoreRecord | null {
  const detections = row.omrMeta?.detections;
  if (!detections || detections.pageIndex < firstMoved) return null;
  return {
    ...row,
    id: crypto.randomUUID(),
    submissionId: part2Id,
    omrMeta: { ...row.omrMeta!, detections: { ...detections, pageIndex: detections.pageIndex - firstMoved } },
  };
}

/** The stored scan and its rows of a submission; throws `SplitRefused` for a missing scan. */
async function loadScan(examId: string, id: string, key: CryptoKey) {
  let stored: Awaited<ReturnType<typeof submissionRepository.getById>>;
  let scores: ExerciseScoreRecord[];
  try {
    stored = await submissionRepository.getById(examId, id, key);
    scores = await scoreRepository.getBySubmissionId(examId, id, key);
  } catch (err) {
    throw new SplitRefused('scanning.errorLoadScan', { message: errorText(err) });
  }
  if (!stored?.scanCt || !stored.scanIv) throw new SplitRefused('scanning.splitNoScan');
  return { stored, scores, ct: stored.scanCt, iv: stored.scanIv };
}

/** The submission has a marks layer; a server-mode list row carries only the `hasAnnotations` flag, never the bytes. */
export const hasInk = (sub: Pick<SubmissionRecord, 'annotationCt' | 'hasAnnotations'>) => Boolean(sub.annotationCt || sub.hasAnnotations);

/** Hand grading: marks or typed points (an MC row without OMR data). */
const handGraded = (stored: SubmissionRecord, scores: readonly ExerciseScoreRecord[]) => hasInk(stored) || scores.some((row) => !row.omrMeta);

/** `loadScan` of a submission that may be changed by hand; refuses hand grading with *gradedKey* (split, rearrange, straighten and a merge's source share the rule). */
async function loadUngradedScan(examId: string, id: string, key: CryptoKey, gradedKey: TranslationKey) {
  const scan = await loadScan(examId, id, key);
  if (handGraded(scan.stored, scan.scores)) throw new SplitRefused(gradedKey);
  return scan;
}

/** Re-checks hand grading right before a scan write: a grading tab may have marked or scored the paper during the long rebuild, and the write would overwrite it (#462). */
async function recheckUngraded(examId: string, id: string, key: CryptoKey, gradedKey: TranslationKey): Promise<void> {
  const [row, scores] = await Promise.all([submissionRepository.getById(examId, id, key, { scan: false }), scoreRepository.getBySubmissionId(examId, id, key)]);
  if (!row) throw new SplitRefused('scanning.splitNoScan');
  if (handGraded(row, scores)) throw new SplitRefused(gradedKey);
}

/** Splits a scan before *splitPage* (1-based) into two submissions. The second part, with the MC rows read from its pages, is stored before the original shrinks, so a failure never loses a page. Refuses a scan with hand grading. */
export async function splitScan(
  examId: string,
  item: ScanRef,
  splitPage: number,
  keys: { key: CryptoKey | null; fallbackKey?: CryptoKey | null },
): Promise<{ firstEnd: number; secondStart: number; totalPages: number }> {
  const activeKey = keys.key ?? keys.fallbackKey ?? null;
  if (!activeKey) throw new SplitRefused('scanning.errorNoSessionKey');
  const { stored, scores, ct, iv } = await loadUngradedScan(examId, item.id, activeKey, 'scanning.splitGraded');
  const pdfLib = await import('pdf-lib');
  const srcPdf = await pdfLib.PDFDocument.load(await openScan(item.id, ct, iv, activeKey, keys.fallbackKey ?? null), { ignoreEncryption: true });
  const totalPages = srcPdf.getPageCount();
  if (splitPage > totalPages) throw new SplitRefused('scanning.splitExceedsPages', { splitPage, totalPages });

  const firstMoved = splitPage - 1;
  const partOf = async (indices: number[]) => {
    const out = await pdfLib.PDFDocument.create();
    for (const page of await out.copyPages(srcPdf, indices)) out.addPage(page);
    // Both parts keep the attached original A3 scan (issue #220): it is never dropped.
    await carryAttachments(pdfLib, srcPdf, out);
    return out.save();
  };
  const buf1 = await partOf(Array.from({ length: firstMoved }, (_, i) => i));
  const buf2 = await partOf(Array.from({ length: totalPages - firstMoved }, (_, i) => i + firstMoved));

  // Ids first: each part's ciphertext is bound to its submission (AAD, issue #178).
  const part2Id = crypto.randomUUID();
  const part1 = await sealScan(item.id, buf1, activeKey);
  const part2 = await sealScan(part2Id, buf2, activeKey);

  await recheckUngraded(examId, item.id, activeKey, 'scanning.splitGraded');
  // 1. The second part as a new unmatched student, its submission and its MC rows; never queued, so a failure stops before the original shrinks.
  const pseudonym = await pseudonymFor(examId, crypto.randomUUID());
  await studentRepository.save(
    { ...pseudonym, examId, fallbackCode: `UNMATCHED-${randomCode()}`, piiCt: new Uint8Array([0]), piiIv: new Uint8Array(12) },
    activeKey,
  );
  await submissionRepository.save(
    {
      id: part2Id,
      examId,
      pseudonymHmac: pseudonym.pseudonymHmac,
      pseudonymVersion: pseudonym.pseudonymVersion,
      // The second part was printed as the same version (issues #339, #348).
      ...(stored.versionId ? { versionId: stored.versionId } : {}),
      scanCt: part2.ct,
      scanIv: part2.iv,
      createdAt: new Date().toISOString(),
    },
    activeKey,
    // Which part the tilted pages went to is unknown: both are measured again.
    { noQueue: true, tilt: null },
  );
  const moves = scores.flatMap((row) => {
    const moved = movedRow(row, firstMoved, part2Id);
    return moved ? [{ from: row, moved }] : [];
  });
  await scoreRepository.saveMany(examId, part2Id, moves.map((m) => m.moved), activeKey, { noQueue: true });

  // 2. Only now the original shrinks; the repository keeps everything this record leaves out, but a total counted with moved rows is stale.
  await submissionRepository.save(
    { ...stored, scanCt: part1.ct, scanIv: part1.iv, totalScore: moves.length ? undefined : stored.totalScore },
    activeKey,
    { clearTotal: moves.length > 0, tilt: null },
  );
  // 3. The moved rows leave the first part, as one trash entry.
  const group = newTrashGroup();
  await Promise.all(moves.map(({ from }) => scoreRepository.deleteOne(examId, item.id, from.exerciseId, { group })));

  return { firstEnd: firstMoved, secondStart: splitPage, totalPages };
}

/** What the rearrange dialog shows: each stored page's placeholder number (null for a scanned page), the scan bytes and the submission's version. */
export async function loadScanForRearrange(
  examId: string,
  id: string,
  keys: { key: CryptoKey | null; fallbackKey?: CryptoKey | null },
): Promise<{ bytes: Uint8Array; placeholders: (number | null)[]; versionId?: string }> {
  const activeKey = keys.key ?? keys.fallbackKey ?? null;
  if (!activeKey) throw new SplitRefused('scanning.errorNoSessionKey');
  const { stored, ct, iv } = await loadUngradedScan(examId, id, activeKey, 'scanning.rearrange.graded');
  const bytes = await openScan(id, ct, iv, activeKey, keys.fallbackKey ?? null);
  const lib = await import('pdf-lib');
  const doc = await lib.PDFDocument.load(bytes, { ignoreEncryption: true });
  return { bytes, placeholders: doc.getPages().map((page) => placeholderOf(lib, page)), versionId: stored.versionId };
}

/** Rewrites a scan in the order of *arr* (issue #381): placeholders where pages are missing, every scanned page kept, the A3 original carried. MC rows follow their pages first, then the scan is saved and its MC answers read again. Refuses a scan with hand grading. */
export async function rearrangeScan(
  examId: string,
  id: string,
  arr: Arrangement,
  keys: { key: CryptoKey | null; fallbackKey?: CryptoKey | null },
): Promise<{ missing: number[]; reread: boolean }> {
  const activeKey = keys.key ?? keys.fallbackKey ?? null;
  if (!activeKey) throw new SplitRefused('scanning.errorNoSessionKey');
  const { stored, scores, ct, iv } = await loadUngradedScan(examId, id, activeKey, 'scanning.rearrange.graded');
  const lib = await import('pdf-lib');
  const src = await lib.PDFDocument.load(await openScan(id, ct, iv, activeKey, keys.fallbackKey ?? null), { ignoreEncryption: true });
  const scanned = src.getPages().flatMap((page, i) => (placeholderOf(lib, page) === null ? [i] : []));
  // Never drop a scanned page (legal requirement): the new order holds each one exactly once.
  if (scannedSources(arr).join() !== scanned.join()) throw new SplitRefused('scanning.rearrange.stale');

  const out = await lib.PDFDocument.create();
  const newIndex = new Map<number, number>();
  for (const entry of orderOf(arr)) {
    if (entry.kind === 'missing') {
      await addPlaceholderPage(lib, out, entry.page); // NOSONAR: page order matters
      continue;
    }
    newIndex.set(entry.source, out.getPageCount());
    out.addPage((await out.copyPages(src, [entry.source]))[0]); // NOSONAR: page order matters
  }
  await carryAttachments(lib, src, out);
  const sealed = await sealScan(id, await out.save(), activeKey);

  // The scan first, then the rows it moved: a failed row write leaves detections on old positions, which the re-read below or a later MC re-run replaces.
  const moved = scores.flatMap((row) => {
    const detections = row.omrMeta?.detections;
    const to = detections ? newIndex.get(detections.pageIndex) : undefined;
    if (!detections || to === undefined || to === detections.pageIndex) return [];
    return [{ ...row, omrMeta: { ...row.omrMeta!, detections: { ...detections, pageIndex: to } } }];
  });
  await recheckUngraded(examId, id, activeKey, 'scanning.rearrange.graded');
  // Never queued: a queued scan would land later over whatever changed the scan meanwhile.
  await submissionRepository.save({ ...stored, scanCt: sealed.ct, scanIv: sealed.iv }, activeKey, { noQueue: true });
  if (moved.length) await scoreRepository.saveMany(examId, id, moved, activeKey, { noQueue: true });

  const saved = await submissionRepository.getById(examId, id, activeKey);
  const reread = saved ? await rereadWithVersionTemplates(examId, saved, stored.versionId, activeKey) : false;
  return { missing: missingPagesOf(arr), reread };
}

/** A page the straighten dialog offers: 0-based index in the stored scan and its tilt (clockwise on screen). */
export interface TiltedPage {
  index: number;
  deg: number;
}

/** The tilted scanned pages of *bytes* (placeholders and pages straightened before skipped), measured at the upload's scale. */
async function tiltedPagesOf(bytes: Uint8Array, skip: ReadonlySet<number>): Promise<TiltedPage[]> {
  const scanScale = createOmrRun('rerun', get(omrSettingsStore)).params.scanScale;
  const pdfjs = await loadPdfjs();
  const task = pdfjs.getDocument({ data: bytes.slice() });
  const pdf = await task.promise;
  const tilted: TiltedPage[] = [];
  // In a worker: the estimate scans the whole page, which would freeze the dialog on a long scan.
  const runner = spawnOmrRunner();
  try {
    for (let i = 0; i < pdf.numPages; i++) {
      if (skip.has(i)) continue;
      const image = await renderScanPage(pdf, i + 1, scanScale); // NOSONAR: one page at a time keeps memory bounded
      const deg = image ? await runner.measureTilt(image, scanScale) : null; // NOSONAR: one page at a time keeps memory bounded
      if (shouldStraighten(deg)) tilted.push({ index: i, deg });
    }
  } finally {
    runner.terminate();
    await task.destroy();
  }
  return tilted;
}

/** The pages the scan list marks: tilted by `TILT_NOTICE_DEG` or more. */
export const countTilted = (pages: readonly TiltedPage[]) => pages.filter((p) => Math.abs(p.deg) >= TILT_NOTICE_DEG).length;

/** The count to store after the dialog measured a scan, or undefined to keep it: an unmeasured scan gets its count, a marked one follows the new reading (so a marker the dialog cannot act on goes away), a reviewed one (0) stays reviewed. */
export function tiltCountToStore(stored: number | null | undefined, measured: number): number | undefined {
  if (stored === null || stored === undefined) return measured;
  return stored > 0 && stored !== measured ? measured : undefined;
}

/** Writes only the count: no scan, no annotation layer and no total, which the save keeps when absent, so a grading tab's newer ink is never overwritten. */
async function saveTilt(stored: SubmissionRecord, key: CryptoKey, tilt: number): Promise<void> {
  const { annotationCt: _ink, annotationIv: _inkIv, totalScore: _total, ...rest } = stored;
  await submissionRepository.save(rest, key, { omitScan: true, tilt });
}

/** Marks a scan as reviewed without turning anything (the bulk dialog's scans with no page ticked). */
export async function markTiltReviewed(examId: string, id: string, keys: { key: CryptoKey | null; fallbackKey?: CryptoKey | null }): Promise<void> {
  const activeKey = keys.key ?? keys.fallbackKey ?? null;
  if (!activeKey) throw new SplitRefused('scanning.errorNoSessionKey');
  const stored = await submissionRepository.getById(examId, id, activeKey);
  if (stored && stored.tiltedPages !== 0) await saveTilt(stored, activeKey, 0);
}

/** What the straighten dialog shows: the scan bytes (for previews), its tilted pages and the stored scan's version (passed back to `straightenScanPages`). Refuses a scan with hand grading, whose marks would no longer sit on the writing. */
export async function loadScanTilts(
  examId: string,
  id: string,
  keys: { key: CryptoKey | null; fallbackKey?: CryptoKey | null },
): Promise<{ bytes: Uint8Array; pages: TiltedPage[]; version: string }> {
  const activeKey = keys.key ?? keys.fallbackKey ?? null;
  if (!activeKey) throw new SplitRefused('scanning.errorNoSessionKey');
  let scan: Awaited<ReturnType<typeof loadUngradedScan>>;
  try {
    scan = await loadUngradedScan(examId, id, activeKey, 'scanning.straighten.graded');
  } catch (err) {
    // A graded scan can never be straightened: settle its count, or "Straighten all" would offer it forever.
    if (err instanceof SplitRefused && err.key === 'scanning.straighten.graded') await markTiltReviewed(examId, id, keys);
    throw err;
  }
  const { stored, ct, iv } = scan;
  const bytes = await openScan(id, ct, iv, activeKey, keys.fallbackKey ?? null);
  const lib = await import('pdf-lib');
  const doc = await lib.PDFDocument.load(bytes, { ignoreEncryption: true });
  const skip = new Set(doc.getPages().flatMap((page, i) => (placeholderOf(lib, page) !== null || straightenedOf(lib, page) !== null ? [i] : [])));
  const pages = await tiltedPagesOf(bytes, skip);
  const tilt = tiltCountToStore(stored.tiltedPages, countTilted(pages));
  if (tilt !== undefined) await saveTilt(stored, activeKey, tilt);
  return { bytes, pages, version: bytesToHex(iv) };
}

/** Turns the pages the teacher confirmed (docs/dev/omr.md "Tilted pages"): every page kept, the scanned content embedded unchanged, the A3 original carried; then its MC answers are read again. Refuses a scan with hand grading and a scan whose pages changed since the dialog loaded it. */
export async function straightenScanPages(
  examId: string,
  id: string,
  pages: readonly TiltedPage[],
  version: string,
  keys: { key: CryptoKey | null; fallbackKey?: CryptoKey | null },
): Promise<{ reread: boolean }> {
  const activeKey = keys.key ?? keys.fallbackKey ?? null;
  if (!activeKey) throw new SplitRefused('scanning.errorNoSessionKey');
  const { stored, ct, iv } = await loadUngradedScan(examId, id, activeKey, 'scanning.straighten.graded');
  // Every save seals the scan under a fresh IV: a different one means the pages changed since the dialog measured them.
  if (bytesToHex(iv) !== version) throw new SplitRefused('scanning.straighten.stale');
  const lib = await import('pdf-lib');
  const src = await lib.PDFDocument.load(await openScan(id, ct, iv, activeKey, keys.fallbackKey ?? null), { ignoreEncryption: true });
  const tilts = new Map(pages.map((p) => [p.index, p.deg]));
  // Never turn a page twice, nor a placeholder.
  const stale = pages.some((p) => p.index >= src.getPageCount() || placeholderOf(lib, src.getPage(p.index)) !== null || straightenedOf(lib, src.getPage(p.index)) !== null);
  if (stale) throw new SplitRefused('scanning.straighten.stale');

  const out = await lib.PDFDocument.create();
  for (let i = 0; i < src.getPageCount(); i++) {
    const deg = tilts.get(i);
    if (deg === undefined) out.addPage((await out.copyPages(src, [i]))[0]); // NOSONAR: page order matters
    else await straightenPage(lib, out, src.getPage(i), deg); // NOSONAR: page order matters
  }
  await carryAttachments(lib, src, out);
  const sealed = await sealScan(id, await out.save(), activeKey);
  // The teacher has reviewed every page: unticked ones stay as scanned and stop being marked.
  // Never queued: a queued scan would land later over whatever changed the scan meanwhile.
  await recheckUngraded(examId, id, activeKey, 'scanning.straighten.graded');
  await submissionRepository.save({ ...stored, scanCt: sealed.ct, scanIv: sealed.iv }, activeKey, { noQueue: true, tilt: 0 });

  // Detections were made on the tilted pages: read the MC answers again on the straight ones.
  const saved = await submissionRepository.getById(examId, id, activeKey);
  return { reread: saved ? await rereadWithVersionTemplates(examId, saved, stored.versionId, activeKey) : false };
}

/** Puts every straightened page back as scanned (`restoreScannedPage`: the scan was embedded unchanged, so nothing is lost), then reads its MC answers again. Refuses a scan with hand grading, whose marks sit on the straight pages. The tilt count is cleared, so the scan is measured again. */
export async function restoreScanPages(examId: string, id: string, keys: { key: CryptoKey | null; fallbackKey?: CryptoKey | null }): Promise<{ restored: number; reread: boolean }> {
  const activeKey = keys.key ?? keys.fallbackKey ?? null;
  if (!activeKey) throw new SplitRefused('scanning.errorNoSessionKey');
  const { stored, ct, iv } = await loadUngradedScan(examId, id, activeKey, 'scanning.straighten.restoreGraded');
  const lib = await import('pdf-lib');
  const src = await lib.PDFDocument.load(await openScan(id, ct, iv, activeKey, keys.fallbackKey ?? null), { ignoreEncryption: true });
  const out = await lib.PDFDocument.create();
  let restored = 0;
  for (const page of await out.copyPages(src, src.getPageIndices())) {
    if (restoreScannedPage(lib, out, page)) restored++;
    out.addPage(page);
  }
  if (!restored) return { restored, reread: false };
  await carryAttachments(lib, src, out);
  const sealed = await sealScan(id, await out.save(), activeKey);
  // Never queued: a queued scan would land later over whatever changed the scan meanwhile.
  await recheckUngraded(examId, id, activeKey, 'scanning.straighten.restoreGraded');
  await submissionRepository.save({ ...stored, scanCt: sealed.ct, scanIv: sealed.iv }, activeKey, { noQueue: true, tilt: null });
  const saved = await submissionRepository.getById(examId, id, activeKey);
  return { restored, reread: saved ? await rereadWithVersionTemplates(examId, saved, stored.versionId, activeKey) : false };
}

/** *exam* lets an unset version and the default version's id count as the same version. */
type Keys = { key: CryptoKey | null; fallbackKey?: CryptoKey | null; exam?: VersionedExam };

/** The submission's version id, the default version when unset (with *exam*). */
const versionOf = (sub: Pick<SubmissionRecord, 'versionId'>, exam: VersionedExam | undefined) => (exam ? versionIdOf(sub, exam) : (sub.versionId ?? ''));

/** The merged scan's tilted-page count: both scans' counts added, or undefined (keep the stored one) when neither was measured or the target is graded (never offered). */
function mergedTilt(target: number | null | undefined, source: number | null | undefined, graded: boolean): number | undefined {
  if (graded || (target == null && source == null)) return undefined;
  return (target ?? 0) + (source ?? 0);
}

/** Both scans of a merge, their PDFs and the plan; refuses what a merge must not do (see `mergeScans`). */
async function prepareMerge(examId: string, sourceId: string, targetId: string, keys: Keys) {
  const activeKey = keys.key ?? keys.fallbackKey ?? null;
  if (!activeKey) throw new SplitRefused('scanning.errorNoSessionKey');
  if (sourceId === targetId) throw new SplitRefused('scanning.merge.same');
  // The source's pages move: hand marks on them would land on the wrong page.
  const source = await loadUngradedScan(examId, sourceId, activeKey, 'scanning.merge.sourceGraded');
  const target = await loadScan(examId, targetId, activeKey);
  if (versionOf(source.stored, keys.exam) !== versionOf(target.stored, keys.exam)) throw new SplitRefused('scanning.merge.otherVersion');
  const lib = await import('pdf-lib');
  const open = async (scan: typeof source, id: string) => lib.PDFDocument.load(await openScan(id, scan.ct, scan.iv, activeKey, keys.fallbackKey ?? null), { ignoreEncryption: true });
  const sourceDoc = await open(source, sourceId);
  const targetDoc = await open(target, targetId);
  const placeholders = (doc: typeof sourceDoc) => doc.getPages().map((page) => placeholderOf(lib, page));
  const targetSlots = placeholders(targetDoc);
  // The template's page count decides the slots, as in "Arrange pages"; without one, the placeholders do.
  const templates = await versionCandidatesLoader(examId, activeKey)(target.stored.versionId).catch(() => null);
  const templatePages = templates?.candidates[0]?.payload.pages.length ?? 0;
  const plan = mergePlan(targetSlots, placeholders(sourceDoc), slotCountOf(templatePages, targetSlots));
  const refuseMarksOnFilled = async (stored: Pick<SubmissionRecord, 'annotationCt' | 'annotationIv'>) => {
    if (!plan.filled.length || !stored.annotationCt || !stored.annotationIv) return;
    // A mark on a placeholder would end up on the scanned page that replaces it.
    const strokes = parseStrokeLayer(await openAnnotation(targetId, stored.annotationCt, stored.annotationIv, activeKey, keys.fallbackKey ?? null));
    const filledAt = new Set(plan.pages.flatMap((p, i) => (p.from === 'source' && i < targetSlots.length ? [i + 1] : [])));
    if (strokes.some((s) => filledAt.has(s.pageNumber ?? 1))) throw new SplitRefused('scanning.merge.marksOnPlaceholder');
  };
  await refuseMarksOnFilled(target.stored);
  return { lib, activeKey, source, target, sourceDoc, targetDoc, plan, refuseMarksOnFilled };
}

/** What merging *sourceId* into *targetId* would do, for the dialog; throws `SplitRefused` like `mergeScans`. */
export async function previewMerge(examId: string, sourceId: string, targetId: string, keys: Keys): Promise<MergePlan> {
  return (await prepareMerge(examId, sourceId, targetId, keys)).plan;
}

/** Merges scan *source* into scan *target* (`mergePlan`): target pages and marks stay where they are, the source's pages fill its placeholders or follow its pages, the source's MC rows move with their pages (a row the target already has wins, issue #283), then the source scan goes to the trash and the target's MC answers are read again. Refuses the same scan, another version, a hand-graded source and marks on a placeholder to fill. The target is saved before the source is deleted: a failure can leave a page twice, never lose one. */
export async function mergeScans(examId: string, source: ScanRef, target: ScanRef, keys: Keys): Promise<{ filled: number[]; appended: number; reread: boolean }> {
  const { lib, activeKey, source: src, target: dst, sourceDoc, targetDoc, plan, refuseMarksOnFilled } = await prepareMerge(examId, source.id, target.id, keys);
  const out = await lib.PDFDocument.create();
  const sourceIndex = new Map<number, number>();
  for (const page of plan.pages) {
    if (page.from === 'source') sourceIndex.set(page.index, out.getPageCount());
    out.addPage((await out.copyPages(page.from === 'source' ? sourceDoc : targetDoc, [page.index]))[0]); // NOSONAR: page order matters
  }
  // Both scans' original A3 pages stay, as one attachment.
  await carryAttachments(lib, [targetDoc, sourceDoc], out);
  const sealed = await sealScan(target.id, await out.save(), activeKey);

  const taken = new Set(dst.scores.map((row) => row.exerciseId));
  const moved = src.scores.flatMap((row) => {
    const detections = row.omrMeta?.detections;
    const to = detections ? sourceIndex.get(detections.pageIndex) : undefined;
    if (!detections || to === undefined || taken.has(row.exerciseId)) return [];
    return [{ ...row, id: crypto.randomUUID(), submissionId: target.id, omrMeta: { ...row.omrMeta!, detections: { ...detections, pageIndex: to } } }];
  });

  // The source goes to the trash below: grading it got meanwhile must not go with it.
  await recheckUngraded(examId, source.id, activeKey, 'scanning.merge.sourceGraded');
  // A grading tab may have marked a placeholder to fill meanwhile.
  const fresh = await submissionRepository.getById(examId, target.id, activeKey, { scan: false });
  if (!fresh) throw new SplitRefused('scanning.splitNoScan');
  await refuseMarksOnFilled(fresh);
  // 1. The target with every page; never queued, so a failure stops before anything is deleted. Its marks are left out, so the repository keeps them (a grading tab may have newer ones).
  const { annotationCt: _ink, annotationIv: _inkIv, ...rest } = dst.stored;
  const graded = handGraded(dst.stored, dst.scores);
  // Moved rows never replace a target row, so a graded target's total stays; an ungraded one is counted again.
  const clearTotal = moved.length > 0 && !graded;
  await submissionRepository.save({ ...rest, scanCt: sealed.ct, scanIv: sealed.iv, totalScore: clearTotal ? undefined : rest.totalScore }, activeKey, { noQueue: true, clearTotal, tilt: mergedTilt(dst.stored.tiltedPages, src.stored.tiltedPages, graded) });
  // 2. The source's MC rows on their new pages.
  if (moved.length) await scoreRepository.saveMany(examId, target.id, moved, activeKey, { noQueue: true });
  // 3. The source scan (and its student, when only it used them) to the trash.
  await deleteScans(examId, [source], { group: newTrashGroup(), key: activeKey });

  const saved = await submissionRepository.getById(examId, target.id, activeKey);
  const reread = saved ? await rereadWithVersionTemplates(examId, saved, dst.stored.versionId, activeKey) : false;
  return { filled: plan.filled, appended: plan.appended, reread };
}

/** Gives scan *source* to *student* of the exam (an unmatched scan, or one read under a wrong sticker): only the submission's pseudonym changes, the scan is sealed to the submission id and stays as it is. The source's student goes to the trash when no other scan uses them and they are not on the list. Refuses a student who already has a scan: merge into that one instead. Returns the upload's version note when the scan's version is not the student's planned one (the scan wins, as at upload). */
export async function assignScan(
  examId: string,
  source: ScanRef,
  student: Pick<StudentRecord, 'pseudonymHmac' | 'pseudonymVersion' | 'versionId' | 'studentName' | 'fallbackCode'>,
  keys: Keys,
): Promise<{ student: string; scanned: string; planned: string } | null> {
  const activeKey = keys.key ?? keys.fallbackKey ?? null;
  if (!activeKey) throw new SplitRefused('scanning.errorNoSessionKey');
  const subs = await submissionRepository.getByExamId(examId, activeKey);
  const studentKey = await joinKey({ ...student, examId });
  const keysOf = await Promise.all(subs.map((sub) => joinKey(sub)));
  if (keysOf.some((k, i) => k === studentKey && subs[i].id !== source.id)) throw new SplitRefused('scanning.merge.hasScan');
  const { stored } = await loadScan(examId, source.id, activeKey);
  // Marks are left out, so the repository keeps them.
  const { annotationCt: _ink, annotationIv: _inkIv, ...rest } = stored;
  await submissionRepository.save({ ...rest, pseudonymHmac: student.pseudonymHmac, pseudonymVersion: student.pseudonymVersion }, activeKey, { noQueue: true, omitScan: true });
  const sourceKey = await joinKey({ ...source, examId });
  const stillUsed = keysOf.some((k, i) => k === sourceKey && subs[i].id !== source.id);
  if (!source.fromList && !stillUsed && sourceKey !== studentKey) {
    await studentRepository.delete({ examId, pseudonymHmac: source.pseudonymHmac, pseudonymVersion: source.pseudonymVersion }, { group: newTrashGroup() });
  }
  const mismatch = versionMismatch(keys.exam, student.versionId, keys.exam ? versionIdOf(stored, keys.exam) : stored.versionId, student.studentName || student.fallbackCode || '');
  return mismatch?.kind === 'versionMismatch' ? { student: mismatch.student, scanned: mismatch.scanned, planned: mismatch.planned } : null;
}
