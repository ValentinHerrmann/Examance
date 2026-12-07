/** API rows of the results (students, submissions, scores) as still-sealed records; pure, so the browser repositories and the connector (issue #361) read them alike. */
import type { ExerciseScoreRecord, StudentRecord, SubmissionRecord } from '#lib/db/schema';
import { base64ToUint8Array, uint8ArrayToBase64 } from '#lib/crypto/aesGcm';
import { serverVersion } from '#lib/crypto/pseudonymCore';

/** A student row as `GET /exams/{id}/students` returns it, still sealed. */
export function mapApiToStudentRecord(st: any, fallbackExamId: string): StudentRecord {
  const payloadCt = st.pii_ciphertext_b64 ? base64ToUint8Array(st.pii_ciphertext_b64) : undefined;
  const payloadIv = st.iv_b64 ? base64ToUint8Array(st.iv_b64) : undefined;
  return {
    pseudonymHmac: st.pseudonym_hmac,
    pseudonymVersion: serverVersion(st),
    examId: st.exam_id || fallbackExamId,
    piiCt: payloadCt || new Uint8Array(0),
    piiIv: payloadIv || new Uint8Array(12),
    payloadCt,
    payloadIv,
  };
}

/** A submission row as the API returns it; scan and annotation bytes stay sealed. */
export function mapApiToSubmissionRecord(s: any, fallbackExamId: string): SubmissionRecord {
  return {
    id: s.id,
    examId: s.exam_id || fallbackExamId,
    pseudonymHmac: s.pseudonym_hmac,
    pseudonymVersion: serverVersion(s),
    totalScore: s.total_score ?? s.totalScore,
    ...((s.version_id ?? s.versionId) ? { versionId: s.version_id ?? s.versionId } : {}),
    tiltedPages: s.tilted_pages ?? null,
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

export function scoreFromApi(s: any): ExerciseScoreRecord {
  return {
    id: s.id,
    submissionId: s.submission_id,
    exerciseId: s.exercise_id,
    payloadCt: s.payload_ciphertext_b64 ? base64ToUint8Array(s.payload_ciphertext_b64) : undefined,
    payloadIv: s.payload_iv_b64 ? base64ToUint8Array(s.payload_iv_b64) : undefined,
  };
}

export function scoreToApi(s: ExerciseScoreRecord) {
  return {
    id: s.id,
    exercise_id: s.exerciseId,
    payload_ciphertext_b64: s.payloadCt ? uint8ArrayToBase64(s.payloadCt) : undefined,
    payload_iv_b64: s.payloadIv ? uint8ArrayToBase64(s.payloadIv) : undefined,
  };
}
