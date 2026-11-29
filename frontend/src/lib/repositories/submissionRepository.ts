import { api } from '#lib/api/client';
import { db } from '#lib/db/db';
import { resultsAreLocal } from '#lib/stores/storagePolicy';
import { encryptSubmission, decryptSubmission } from '#lib/db/dbEncryption';
import { enqueueOrThrow } from '#lib/services/offlineQueue';
import type { SubmissionRecord } from '#lib/db/schema';
import { uint8ArrayToBase64, base64ToUint8Array } from '#lib/crypto/aesGcm';
import { joinKey, pseudonymBase, serverVersion } from '#lib/crypto/pseudonymKey';
import { examRepository } from '#lib/repositories/examRepository';
import { deleteUrl, trashHeaders, type DeleteOptions } from '#lib/trash/group';
import { captureLocal, storedSubmissionRows } from '#lib/trash/localTrash';
import { markStatisticsDirty } from '#lib/analytics/statisticsDirty';

export function mapApiToSubmissionRecord(s: any, fallbackExamId: string): SubmissionRecord {
  return {
    id: s.id,
    examId: s.exam_id || fallbackExamId,
    pseudonymHmac: s.pseudonym_hmac,
    pseudonymVersion: serverVersion(s),
    totalScore: s.total_score ?? s.totalScore,
    ...((s.version_id ?? s.versionId) ? { versionId: s.version_id ?? s.versionId } : {}),
    createdAt: s.created_at || s.createdAt || new Date().toISOString(),
    scanCt: s.scan_ciphertext_b64 ? base64ToUint8Array(s.scan_ciphertext_b64) : undefined,
    scanIv: s.scan_iv_b64 ? base64ToUint8Array(s.scan_iv_b64) : undefined,
    annotationCt: s.annotation_ciphertext_b64 ? base64ToUint8Array(s.annotation_ciphertext_b64) : undefined,
    annotationIv: s.annotation_iv_b64 ? base64ToUint8Array(s.annotation_iv_b64) : undefined,
    // Cheap presence flags the list endpoint always sends, even when the actual scan/annotation bytes are omitted (see `includeScans` below) — lets a "has a scan?" indicator stay correct without paying for the PDF.
    hasScan: s.has_scan ?? Boolean(s.scan_ciphertext_b64),
    hasAnnotations: s.has_annotations ?? Boolean(s.annotation_ciphertext_b64),
  };
}

/** Query-string suffix for the list endpoint's scan-bytes opt-in. */
const includeScansQS = (includeScans: boolean | undefined) =>
  includeScans ? '?include_scans=true' : '';

/** The `POST /exams/{id}/submissions` body for a decrypted submission (scan bytes stay sealed). */
export async function submissionServerPayload(submission: SubmissionRecord, opts: { clearAnnotations?: boolean; omitScan?: boolean } = {}) {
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
    scan_ciphertext_b64: sendScan && submission.scanCt ? uint8ArrayToBase64(submission.scanCt) : undefined,
    scan_iv_b64: sendScan && submission.scanIv ? uint8ArrayToBase64(submission.scanIv) : undefined,
    annotation_ciphertext_b64: submission.annotationCt ? uint8ArrayToBase64(submission.annotationCt) : undefined,
    annotation_iv_b64: submission.annotationIv ? uint8ArrayToBase64(submission.annotationIv) : undefined,
    clear_annotations: opts.clearAnnotations ?? false,
  };
}

/** The hybrid counterpart of the server's upsert (issue #282): fields the new record leaves out keep the stored row's sealed bytes, so a bare scan record never erases ink or a total. */
function mergeStoredRow(
  stored: SubmissionRecord | undefined,
  encrypted: SubmissionRecord,
  plain: SubmissionRecord,
  opts: { clearAnnotations?: boolean; clearTotal?: boolean; omitScan?: boolean }
): SubmissionRecord {
  if (!stored) return encrypted;
  const merged = { ...encrypted };
  // A grading save carries the scan it loaded, which a later scan may have extended; `omitScan` keeps the stored one.
  if (!plain.scanCt || opts.omitScan) {
    merged.scanCt = stored.scanCt;
    merged.scanIv = stored.scanIv;
  }
  if (!plain.annotationCt && !opts.clearAnnotations) {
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
  return merged;
}

type SaveOpts = { clearAnnotations?: boolean; clearTotal?: boolean; group?: string; omitScan?: boolean; noQueue?: boolean };

/** Hybrid write: keyed, sealed and merged onto the stored row. */
async function saveLocal(submission: SubmissionRecord, key: CryptoKey | null, opts: SaveOpts): Promise<void> {
  // This browser stores keyed rows only, so a record read before the re-key cannot write its old value back.
  const keyed: SubmissionRecord =
    submission.pseudonymVersion === 2 ? submission : { ...submission, pseudonymHmac: await joinKey(submission), pseudonymVersion: 2 };
  const stored = await db.submissions.get(submission.id);
  // A legacy plaintext row holds its total in the clear, so it moves into the new sealed payload.
  const legacyTotal = stored && !stored.payloadCt && keyed.totalScore === undefined && !opts.clearTotal ? stored.totalScore : undefined;
  const encrypted = await encryptSubmission(legacyTotal === undefined ? keyed : { ...keyed, totalScore: legacyTotal }, key);
  await db.submissions.put(mergeStoredRow(stored, encrypted, keyed, opts));
}

/** All-server write: the upsert, then the total clear it cannot express. */
async function saveOnServer(submission: SubmissionRecord, opts: SaveOpts): Promise<void> {
  const url = `/exams/${submission.examId}/submissions`;
  const payload = await submissionServerPayload(submission, opts);
  // Cleared annotations go to the trash of this action's group (issue #125).
  const headers = trashHeaders({ group: opts.group });
  try {
    await api.post(url, payload, { silentError: true, headers });
  } catch (err) {
    if (opts.noQueue) throw err;
    enqueueOrThrow(err, url, 'POST', payload, headers);
  }
  if (!opts.clearTotal || submission.totalScore !== undefined) return;
  const scoreUrl = `${url}/${submission.id}/score`;
  try {
    await api.patch(scoreUrl, { total_score: null }, { silentError: true });
  } catch (err) {
    enqueueOrThrow(err, scoreUrl, 'PATCH', { total_score: null });
  }
}

export const submissionRepository = {
    /** @param knownExams exams the caller already has, avoiding a second `/exams` fetch. */
    /**
     * @param opts.includeScans Ship every submission's scan PDF too. Off by default (a list is metadata;
     *   `hasScan` says whether one exists): only export/archive and bulk scan flows needing all bytes
     *   should set it; otherwise load lazily via `getById`. Ignored in local mode (Dexie has it all decrypted).
     */
  async getAll(
    key: CryptoKey | null,
    knownExams?: { id: string }[],
    opts: { includeScans?: boolean } = {}
  ): Promise<SubmissionRecord[]> {
    if (resultsAreLocal()) {
      const raw = await db.submissions.toArray();
      return Promise.all(raw.map((sub) => decryptSubmission(sub, key)));
    } else {
      // Remote mode: backend has no /submissions endpoint, so fetch per-exam
      const exams = knownExams ?? (await examRepository.getAll(key));
      // In parallel, so the dashboard doesn't wait for one round-trip per exam. silentError: one modal per exam would be a wall of dialogs; a failed read throws and the caller reports it (never a partial list).
      const perExam = await Promise.all(
        exams.map(async (exam) => {
          const rawList = await api.get<any[]>(
            `/exams/${exam.id}/submissions${includeScansQS(opts.includeScans)}`,
            { silentError: true }
          );
          return rawList.map((s: any) => mapApiToSubmissionRecord(s, exam.id));
        })
      );
      return perExam.flat();
    }
  },

  async getByExamId(
    examId: string,
    key: CryptoKey | null,
    opts: { includeScans?: boolean } = {}
  ): Promise<SubmissionRecord[]> {
    if (resultsAreLocal()) {
      const raw = await db.submissions.where('examId').equals(examId).toArray();
      return Promise.all(raw.map((sub) => decryptSubmission(sub, key)));
    } else {
      // silentError: a failed read throws and the caller reports it; never "no submissions".
      const rawList = await api.get<any[]>(
        `/exams/${examId}/submissions${includeScansQS(opts.includeScans)}`,
        { silentError: true }
      );
      return rawList.map((s: any) => mapApiToSubmissionRecord(s, examId));
    }
  },

  async getById(examId: string, id: string, key: CryptoKey | null): Promise<SubmissionRecord | null> {
    if (resultsAreLocal()) {
      const raw = await db.submissions.get(id);
      return raw ? decryptSubmission(raw, key) : null;
    } else {
      try {
        const s = await api.get<any>(`/exams/${examId}/submissions/${id}`, { silentError: true });
        return mapApiToSubmissionRecord(s, examId);
      } catch (err: any) {
        // Only "does not exist" is null; any other failed read must not look like a missing submission.
        if (err?.status === 404) return null;
        throw err;
      }
    }
  },

  /** Upserts a submission; in both modes an absent scan, annotation layer or total keeps the stored one, so deleting needs `clearAnnotations`/`clearTotal`. */
  async save(
    submission: SubmissionRecord,
    key: CryptoKey | null,
    /** `omitScan`: keep the stored scan, never send or write the one on the record; `noQueue`: a failed server write throws instead of waiting in the offline queue. */
    opts: SaveOpts = {}
  ): Promise<void> {
    markStatisticsDirty(submission.examId);
    await (resultsAreLocal() ? saveLocal(submission, key, opts) : saveOnServer(submission, opts));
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
      await db.submissions.delete(id);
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
  },

  async clearGrading(examId: string, id: string, key: CryptoKey | null, opts: DeleteOptions = {}): Promise<void> {
    markStatisticsDirty(examId);

    if (resultsAreLocal()) {
      const raw = await db.submissions.get(id);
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
      if (!raw) return;
      const sub = await decryptSubmission(raw, key);
      sub.totalScore = undefined;
      sub.annotationCt = undefined;
      sub.annotationIv = undefined;
      const encrypted = await encryptSubmission(sub, key);
      await db.submissions.put(encrypted);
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
  },
};
