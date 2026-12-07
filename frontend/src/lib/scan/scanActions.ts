/** Delete, split, page arrangement and straightening of stored scans (scan page, issue #292); every write goes through the repositories, so both storage modes behave alike. */
import { openScan, sealScan } from '#lib/db/dbEncryption';
import type { ExerciseScoreRecord, PseudonymVersion, SubmissionRecord } from '#lib/db/schema';
import { joinKey } from '#lib/crypto/pseudonymKey';
import { bytesToHex } from '#lib/crypto/hex';
import { scoreRepository } from '#lib/repositories/scoreRepository';
import { studentRepository } from '#lib/repositories/studentRepository';
import { submissionRepository } from '#lib/repositories/submissionRepository';
import { pseudonymFor } from '#lib/services/pseudonymRekey';
import { randomCode } from '#lib/utils/randomCode';
import { addPlaceholderPage, carryAttachments, placeholderOf, straightenedOf, straightenPage } from '#lib/scan/scanPdf';
import { shouldStraighten, TILT_NOTICE_DEG } from '#lib/scan/straighten';
import { missingPagesOf, orderOf, scannedSources, type Arrangement } from '#lib/scan/pageArrangement';
import { renderScanPage, rereadWithVersionTemplates, spawnOmrRunner } from '#lib/grading/mcRerun';
import { createOmrRun } from '#lib/grading/omrSettings';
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

/** A split the page must explain instead of attempting: `key` is an i18n key, `params` its values. */
export class SplitRefused extends Error {
  constructor(
    readonly key: TranslationKey,
    readonly params: Record<string, string | number> = {},
  ) {
    super(key);
  }
}

/** Deletes scans and the students only they used; a student still linked to another submission of the exam keeps their record (two scans of one student share it). */
export async function deleteScans(examId: string, items: readonly ScanRef[], opts: { group: string; key: CryptoKey | null }): Promise<void> {
  // Read before any delete: a failed read must stop here, never delete a student still in use.
  const subs = await submissionRepository.getByExamId(examId, opts.key);
  const uses = new Map<string, number>();
  for (const k of await Promise.all(subs.map((sub) => joinKey(sub)))) uses.set(k, (uses.get(k) ?? 0) + 1);
  const itemKeys = await Promise.all(items.map((item) => joinKey({ ...item, examId })));
  const orphans: ScanRef[] = [];
  for (const [i, item] of items.entries()) {
    await submissionRepository.delete(examId, item.id, { group: opts.group }); // NOSONAR: deletes run in order, so a failure leaves a clean prefix
    const left = (uses.get(itemKeys[i]) ?? 1) - 1;
    uses.set(itemKeys[i], left);
    if (!item.fromList && left <= 0) orphans.push(item);
  }
  await Promise.all(
    orphans.map((item) =>
      studentRepository.delete({ examId, pseudonymHmac: item.pseudonymHmac, pseudonymVersion: item.pseudonymVersion }, { group: opts.group }),
    ),
  );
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

/** The stored scan and its rows of a submission that may be changed by hand; throws `SplitRefused` for a missing scan or hand grading (split and rearrange share the rule). */
async function loadUngradedScan(examId: string, id: string, key: CryptoKey, gradedKey: TranslationKey) {
  let stored: Awaited<ReturnType<typeof submissionRepository.getById>>;
  let scores: ExerciseScoreRecord[];
  try {
    stored = await submissionRepository.getById(examId, id, key);
    scores = await scoreRepository.getBySubmissionId(examId, id, key);
  } catch (err) {
    throw new SplitRefused('scanning.errorLoadScan', { message: err instanceof Error ? err.message : String(err) });
  }
  if (!stored?.scanCt || !stored.scanIv) throw new SplitRefused('scanning.splitNoScan');
  if (stored.annotationCt || stored.hasAnnotations || scores.some((row) => !row.omrMeta)) throw new SplitRefused(gradedKey);
  return { stored, scores, ct: stored.scanCt, iv: stored.scanIv };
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
  await submissionRepository.save({ ...stored, scanCt: sealed.ct, scanIv: sealed.iv }, activeKey);
  if (moved.length) await scoreRepository.saveMany(examId, id, moved, activeKey);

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
  await submissionRepository.save({ ...stored, scanCt: sealed.ct, scanIv: sealed.iv }, activeKey, { tilt: 0 });

  // Detections were made on the tilted pages: read the MC answers again on the straight ones.
  const saved = await submissionRepository.getById(examId, id, activeKey);
  return { reread: saved ? await rereadWithVersionTemplates(examId, saved, stored.versionId, activeKey) : false };
}
