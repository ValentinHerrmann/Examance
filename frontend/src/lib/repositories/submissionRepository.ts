import { api } from '#lib/api/client';
import { errorStatus } from '#lib/utils/errorText';
import { db } from '#lib/db/db';
import { deleteSubmissionRows, getSubmissionRow, getSubmissionRows, putSubmissionRows, type BlobParts } from '#lib/db/submissionRows';
import { resultsAreLocal } from '#lib/stores/storagePolicy';
import { encryptSubmission, decryptSubmission } from '#lib/db/dbEncryption';
import { enqueueOrThrow, enqueueRequest } from '#lib/services/offlineQueue';
import { mustQueueBehind, serverWrite, waitingWrites } from '#lib/repositories/serverWrite';
import type { SubmissionRecord } from '#lib/db/schema';
import { base64ToUint8Array, uint8ArrayToBase64 } from '#lib/crypto/aesGcm';
import { joinKey, pseudonymBase } from '#lib/crypto/pseudonymKey';
import { examRepository } from '#lib/repositories/examRepository';
import { mapApiToSubmissionRecord } from '#lib/repositories/resultMapping';
import { withQueuedLayer } from '#lib/services/sheetWrites';
import { deleteUrl, trashHeaders, type DeleteOptions } from '#lib/trash/group';
import { captureLocal, storedSubmissionRows } from '#lib/trash/localTrash';
import { markStatisticsDirty } from '#lib/analytics/statisticsDirty';
import { emitExamChanged } from '#lib/stores/examChanges';
import { mapInBatches } from '#lib/utils/batches';
import type { ApiSchemas } from '#lib/api/schemas';


/** Blobs a list read adds to the metadata, off by default in both modes (issue #414, docs/dev/storage_modes.md "Submission blobs"); the presence flags are always set. */
export type SubmissionListOpts = { includeScans?: boolean; includeAnnotations?: boolean };

/** A submission's sealed scan, opened with `openScan` (AAD = submission id). */
export type SealedScan = { ct: Uint8Array; iv: Uint8Array };

/** Response header of `GET …/submissions/{id}/scan` that carries the scan's IV (base64). */
const SCAN_IV_HEADER = 'X-Scan-Iv';
/** Scans fetched at once by a list read with `includeScans`: bounded memory and no wall of parallel downloads. */
const SCAN_FETCH_BATCH = 4;

const fetchServerScan = (examId: string, id: string) => fetchScanAt(`/exams/${examId}/submissions/${id}/scan`);

/** One submission's sealed scan as raw bytes from a binary endpoint (issue #414; the trash has its own path), never base64 inside JSON; null when it has none. */
export async function fetchScanAt(path: string): Promise<SealedScan | null> {
  try {
    const res = await api.getBinaryWithHeaders(path, [SCAN_IV_HEADER], { silentError: true });
    const iv = res.headers[SCAN_IV_HEADER];
    if (!iv) throw new Error('The scan arrived without its IV.');
    return { ct: new Uint8Array(res.bytes), iv: base64ToUint8Array(iv) };
  } catch (err: unknown) {
    if (errorStatus(err) === 404) return null;
    throw err;
  }
}

/** The server's submissions of one exam (also the mover's read), scans one at a time as bytes; throws for a flagged scan it cannot read, never drops it. */
export async function fetchServerSubmissions(examId: string, opts: SubmissionListOpts = {}): Promise<SubmissionRecord[]> {
  const waiting = waitingWrites();
  // silentError: a failed read throws and the caller reports it; never "no submissions".
  const rawList = await api.get<ApiSchemas['SubmissionResponse'][]>(`/exams/${examId}/submissions${opts.includeAnnotations ? '?include_annotations=true' : ''}`, { silentError: true });
  const rows = rawList.map((s) => mapApiToSubmissionRecord(withQueuedLayer(s, waiting), examId));
  if (!opts.includeScans) return rows;
  return mapInBatches(rows, SCAN_FETCH_BATCH, async (row) => {
    if (!row.hasScan) return row;
    const scan = await fetchServerScan(examId, row.id);
    if (!scan) throw new Error(`The scan of submission ${row.id} could not be read.`);
    return { ...row, scanCt: scan.ct, scanIv: scan.iv };
  });
}

const blobParts = (opts: SubmissionListOpts): BlobParts => ({ scans: opts.includeScans, annotations: opts.includeAnnotations });

/** Decrypts stored rows (the codec carries the presence flags). */
function openRows(rows: SubmissionRecord[], key: CryptoKey | null): Promise<SubmissionRecord[]> {
  return Promise.all(rows.map((row) => decryptSubmission(row, key)));
}

/** The stored annotation layer changed since this tab read it (412 `ERR_ANNOTATIONS_CHANGED`, issue #361): an AI agent marked the scan meanwhile. Nothing was written; merge and save again. */
export class AnnotationsChangedError extends Error {
  constructor() {
    super('The annotation layer changed since it was loaded.');
    this.name = 'AnnotationsChangedError';
  }
}

type PayloadOpts = {
  clearAnnotations?: boolean;
  /** The teacher looked through the marks an AI agent wrote. */
  annotationsChecked?: boolean;
  omitScan?: boolean;
  /** IV of the layer the writer started from (null = none); absent skips the server's compare-and-set. */
  ifAnnotationIv?: Uint8Array | null;
  /** Writes the tilted-page count (null clears it); absent keeps the stored one. Never taken from the record: a tab's copy is stale once a straighten or an upload changed it (docs/dev/omr.md "Tilted pages"). */
  tilt?: number | null;
};

/** The `POST /exams/{id}/submissions` body for a decrypted submission (scan bytes stay sealed). */
export async function submissionServerPayload(submission: SubmissionRecord, opts: PayloadOpts = {}) {
  // An absent scan leaves the stored one untouched, so a grading save does not upload the whole sealed scan again (issue #233).
  const sendScan = !opts.omitScan;
  const version = submission.pseudonymVersion ?? 1;
  return {
    id: submission.id,
    // A version-1 value is sent as older builds did: its SHA-256 form.
    pseudonym_hmac: version === 2 ? submission.pseudonymHmac : await pseudonymBase(submission.pseudonymHmac),
    pseudonym_version: version,
    total_score: submission.totalScore ?? null,
    // Absent keeps the stored version (issues #339, #348).
    version_id: submission.versionId || undefined,
    ...(opts.tilt === undefined ? {} : { tilted_pages: opts.tilt }),
    scan_ciphertext_b64: sendScan && submission.scanCt ? uint8ArrayToBase64(submission.scanCt) : undefined,
    scan_iv_b64: sendScan && submission.scanIv ? uint8ArrayToBase64(submission.scanIv) : undefined,
    annotation_ciphertext_b64: submission.annotationCt ? uint8ArrayToBase64(submission.annotationCt) : undefined,
    annotation_iv_b64: submission.annotationIv ? uint8ArrayToBase64(submission.annotationIv) : undefined,
    clear_annotations: opts.clearAnnotations ?? false,
    ...(opts.annotationsChecked ? { annotations_checked: true } : {}),
    ...(opts.ifAnnotationIv === undefined ? {} : { if_annotation_iv_b64: opts.ifAnnotationIv ? uint8ArrayToBase64(opts.ifAnnotationIv) : null }),
  };
}

/** The hybrid counterpart of the server's upsert (issue #282): fields the new record leaves out keep the stored row's sealed bytes, so a bare scan record never erases ink or a total. */
function mergeStoredRow(
  stored: SubmissionRecord | undefined,
  encrypted: SubmissionRecord,
  plain: SubmissionRecord,
  opts: { clearAnnotations?: boolean; annotationsChecked?: boolean; clearTotal?: boolean; omitScan?: boolean }
): SubmissionRecord {
  if (!stored) return encrypted;
  const keepsLayer = !plain.annotationCt && !opts.clearAnnotations;
  // Like the server: the agent's time stays until the teacher looked through the sheet or the layer is gone.
  const settled = keepsLayer ? false : !plain.annotationCt || opts.annotationsChecked;
  const merged = { ...encrypted, annotationAgentAt: settled ? undefined : stored.annotationAgentAt };
  // A grading save carries the scan it loaded, which a later scan may have extended; `omitScan` keeps the stored one.
  if (!plain.scanCt || opts.omitScan) {
    merged.scanCt = stored.scanCt;
    merged.scanIv = stored.scanIv;
  }
  if (keepsLayer) {
    merged.annotationCt = stored.annotationCt;
    merged.annotationIv = stored.annotationIv;
  }
  // Like the server: an absent version keeps the stored one (issues #339, #348).
  if (!plain.versionId && stored.versionId) merged.versionId = stored.versionId;
  // The sealed payload holds only the total and is bound to the id, so the stored one stays valid as is.
  if (plain.totalScore === undefined && !opts.clearTotal && stored.payloadCt) {
    merged.payloadCt = stored.payloadCt;
    merged.payloadIv = stored.payloadIv;
  }
  // The flags describe the merged bytes, not the caller's copy (a list row says "scan" without carrying it).
  merged.hasScan = Boolean(merged.scanCt);
  merged.hasAnnotations = Boolean(merged.annotationCt);
  return merged;
}

type SaveOpts = PayloadOpts & { clearTotal?: boolean; group?: string; noQueue?: boolean };

/** Hybrid write: keyed, sealed and merged onto the stored row. */
async function saveLocal(submission: SubmissionRecord, key: CryptoKey | null, opts: SaveOpts): Promise<void> {
  // This browser stores keyed rows only, so a record read before the re-key cannot write its old value back.
  const keyed: SubmissionRecord =
    submission.pseudonymVersion === 2 ? submission : { ...submission, pseudonymHmac: await joinKey(submission), pseudonymVersion: 2 };
  const stored = await getSubmissionRow(submission.id);
  // A legacy plaintext row holds its total in the clear, so it moves into the new sealed payload.
  const legacyTotal = stored && !stored.payloadCt && keyed.totalScore === undefined && !opts.clearTotal ? stored.totalScore : undefined;
  const encrypted = await encryptSubmission(legacyTotal === undefined ? keyed : { ...keyed, totalScore: legacyTotal }, key);
  const row = mergeStoredRow(stored, encrypted, keyed, opts);
  // Like the server: only an explicit write changes the count.
  row.tiltedPages = opts.tilt === undefined ? (stored?.tiltedPages ?? null) : opts.tilt;
  await putSubmissionRows([row]);
}

/** All-server write: the upsert, then the total clear it cannot express. */
async function saveOnServer(submission: SubmissionRecord, opts: SaveOpts): Promise<void> {
  const url = `/exams/${submission.examId}/submissions`;
  const payload = await submissionServerPayload(submission, opts);
  // Cleared annotations go to the trash of this action's group (issue #125).
  const headers = trashHeaders({ group: opts.group });
  const scoreUrl = `${url}/${submission.id}/score`;
  const clearsTotal = opts.clearTotal && submission.totalScore === undefined;
  // A grading save waits behind older ones of its sheet, so the total never belongs to other points than the stored ones.
  if (opts.omitScan && !opts.noQueue && (await mustQueueBehind(submission.id))) {
    enqueueRequest(url, 'POST', payload, headers);
    if (clearsTotal) enqueueRequest(scoreUrl, 'PATCH', { total_score: null });
    return;
  }
  try {
    await api.post(url, payload, { silentError: true, headers });
  } catch (err) {
    if (errorStatus(err) === 412) throw new AnnotationsChangedError();
    if (opts.noQueue) throw err;
    enqueueOrThrow(err, url, 'POST', payload, headers);
  }
  if (!clearsTotal) return;
  try {
    await api.patch(scoreUrl, { total_score: null }, { silentError: true });
  } catch (err) {
    enqueueOrThrow(err, scoreUrl, 'PATCH', { total_score: null });
  }
}

export const submissionRepository = {
  /** @param knownExams exams the caller already has, avoiding a second `/exams` fetch. @param opts see `SubmissionListOpts`. */
  async getAll(
    key: CryptoKey | null,
    knownExams?: { id: string }[],
    opts: SubmissionListOpts = {}
  ): Promise<SubmissionRecord[]> {
    if (resultsAreLocal()) {
      return openRows(await getSubmissionRows(null, blobParts(opts)), key);
    } else {
      // Remote mode: backend has no /submissions endpoint, so fetch per-exam
      const exams = knownExams ?? (await examRepository.getAll(key));
      // In parallel, so the dashboard doesn't wait for one round-trip per exam. silentError: one modal per exam would be a wall of dialogs; a failed read throws and the caller reports it (never a partial list).
      const perExam = await Promise.all(exams.map((exam) => fetchServerSubmissions(exam.id, opts)));
      return perExam.flat();
    }
  },

  /** @param opts see `SubmissionListOpts`. */
  async getByExamId(
    examId: string,
    key: CryptoKey | null,
    opts: SubmissionListOpts = {}
  ): Promise<SubmissionRecord[]> {
    if (resultsAreLocal()) {
      return openRows(await getSubmissionRows(examId, blobParts(opts)), key);
    } else {
      return fetchServerSubmissions(examId, opts);
    }
  },

  /** One submission whole: scan and annotation layer included in both modes; `scan: false` leaves the scan out (the annotation layer and the flags stay). */
  async getById(examId: string, id: string, key: CryptoKey | null, opts: { scan?: boolean } = {}): Promise<SubmissionRecord | null> {
    const withScan = opts.scan !== false;
    if (resultsAreLocal()) {
      const raw = await getSubmissionRow(id, { scans: withScan, annotations: true });
      return raw ? (await openRows([raw], key))[0] : null;
    } else {
      try {
        const waiting = waitingWrites();
        // The scan comes as raw bytes beside the JSON, in parallel (issue #414).
        const [s, scan] = await Promise.all([
          api.get<ApiSchemas['SubmissionResponse']>(`/exams/${examId}/submissions/${id}?include_scan=false`, { silentError: true }),
          withScan ? fetchServerScan(examId, id) : null,
        ]);
        const record = mapApiToSubmissionRecord(withQueuedLayer(s, waiting), examId);
        if (scan) {
          record.scanCt = scan.ct;
          record.scanIv = scan.iv;
        }
        return record;
      } catch (err: unknown) {
        // Only "does not exist" is null; any other failed read must not look like a missing submission.
        if (errorStatus(err) === 404) return null;
        throw err;
      }
    }
  },

  /** The sealed scan alone (grading viewer, its prefetch, MC re-runs); null when the submission has none. */
  async getScan(examId: string, id: string): Promise<SealedScan | null> {
    if (!resultsAreLocal()) return fetchServerScan(examId, id);
    const row = await getSubmissionRow(id, { scans: true });
    return row?.scanCt && row.scanIv ? { ct: row.scanCt, iv: row.scanIv } : null;
  },

  /** Upserts a submission; in both modes an absent scan, annotation layer or total keeps the stored one, so deleting needs `clearAnnotations`/`clearTotal`. */
  async save(
    submission: SubmissionRecord,
    key: CryptoKey | null,
    /** `omitScan`: keep the stored scan, never send or write the one on the record; `noQueue`: a failed server write throws instead of waiting in the offline queue; `ifAnnotationIv`: compare-and-set of the layer (server mode), `AnnotationsChangedError` when it changed. */
    opts: SaveOpts = {}
  ): Promise<void> {
    markStatisticsDirty(submission.examId);
    try {
      await (resultsAreLocal() ? saveLocal(submission, key, opts) : saveOnServer(submission, opts));
    } finally {
      emitExamChanged(submission.examId);
    }
  },

  /** Writes the total alone (server mode), or clears it; it waits behind the sheet's queued saves. */
  async setServerTotal(examId: string, id: string, total: number | undefined): Promise<void> {
    markStatisticsDirty(examId);
    await serverWrite('PATCH', `/exams/${examId}/submissions/${id}/score`, { total_score: total ?? null }, { behindSheet: id });
    emitExamChanged(examId);
  },

  /** Deletes a submission with its scores. Unless `opts.permanent`, a copy goes to the trash (the server's, or this browser's in hybrid mode; issue #125). */
  async delete(examId: string, id: string, opts: DeleteOptions = {}): Promise<void> {
    markStatisticsDirty(examId);
    if (resultsAreLocal()) {
      const rows = await storedSubmissionRows(id);
      await captureLocal(opts, {
        kind: 'submission',
        examId,
        submissionId: id,
        pseudonymHmac: rows.submissions[0]?.pseudonymHmac,
        rows,
      });
      await db.exerciseScores.where('submissionId').equals(id).delete();
      await db.gradingReviews.where('submissionId').equals(id).delete();
      await deleteSubmissionRows([id]);
    } else {
      // The server deletes (and trashes) the scores with the submission; the local mirror goes too, so a fallback read cannot resurrect them.
      await db.exerciseScores.where('submissionId').equals(id).delete();
      await db.gradingReviews.where('submissionId').equals(id).delete();
      const url = deleteUrl(`/exams/${examId}/submissions/${id}`, opts);
      const headers = trashHeaders(opts);
      try {
        await api.delete(url, { silentError: true, headers });
      } catch (err) {
        enqueueOrThrow(err, url, 'DELETE', undefined, headers);
      }
    }
    emitExamChanged(examId);
  },

  async clearGrading(examId: string, id: string, key: CryptoKey | null, opts: DeleteOptions = {}): Promise<void> {
    markStatisticsDirty(examId);

    if (resultsAreLocal()) {
      const raw = await getSubmissionRow(id);
      const { exerciseScores } = await storedSubmissionRows(id);
      await captureLocal(opts, {
        kind: 'grading',
        examId,
        submissionId: id,
        pseudonymHmac: raw?.pseudonymHmac,
        rows: { exerciseScores },
        cleared: raw ? [raw] : [],
      });
      // Local only: in server mode DELETE /grading clears the score rows in the same transaction as the total and the annotations.
      await db.exerciseScores.where('submissionId').equals(id).delete();

      // Must decrypt → modify → re-encrypt → save, because submissions are stored encrypted in IndexedDB. Directly updating the encrypted record won't work since fields like totalScore don't exist at the encrypted storage level.
      if (!raw) return emitExamChanged(examId);
      const sub = await decryptSubmission(raw, key);
      sub.totalScore = undefined;
      sub.annotationCt = undefined;
      sub.annotationIv = undefined;
      sub.annotationAgentAt = undefined;
      sub.hasAnnotations = false;
      const encrypted = await encryptSubmission(sub, key);
      await putSubmissionRows([encrypted]);
    } else {
      // all-server mode: use dedicated DELETE /grading endpoint which atomically clears total_score, annotations and the per-exercise scores in a single request. The local mirror goes too, so a fallback read cannot resurrect them.
      await db.exerciseScores.where('submissionId').equals(id).delete();
      const url = `/exams/${examId}/submissions/${id}/grading`;
      const headers = trashHeaders(opts);
      try {
        await api.delete(url, { silentError: true, headers });
      } catch (err) {
        enqueueOrThrow(err, url, 'DELETE', undefined, headers);
      }
    }
    emitExamChanged(examId);
  },
};
