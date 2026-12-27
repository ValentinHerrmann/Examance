/** API rows of the results (students, submissions, scores) as still-sealed records; pure, so the browser repositories and the connector (issue #361) read them alike. */
import type { ExerciseScoreRecord, StudentRecord, SubmissionRecord } from '#lib/db/schema';
import { base64ToUint8Array, uint8ArrayToBase64 } from '#lib/crypto/aesGcm';
import { serverVersion } from '#lib/crypto/pseudonymCore';
import type { ApiSchemas } from '#lib/api/schemas';

type StudentApi = ApiSchemas['StudentIdentityResponse'];
type SubmissionApi = ApiSchemas['SubmissionResponse'];
/** A student row as the mapper reads it: older servers and trash labels may leave out all but the pseudonym. */
export type StudentWire = Pick<StudentApi, 'pseudonym_hmac'> & Partial<Pick<StudentApi, 'exam_id' | 'pseudonym_version' | 'pii_ciphertext_b64' | 'iv_b64'>>;
/** A submission row as the mapper reads it: older servers leave out the version and presence flags. */
export type SubmissionWire = Pick<SubmissionApi, 'id' | 'pseudonym_hmac'> & Partial<SubmissionApi>;

/** A student row as `GET /exams/{id}/students` returns it, still sealed. */
export function mapApiToStudentRecord(st: StudentWire, fallbackExamId: string): StudentRecord {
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
export function mapApiToSubmissionRecord(s: SubmissionWire, fallbackExamId: string): SubmissionRecord {
  return {
    id: s.id,
    examId: s.exam_id || fallbackExamId,
    pseudonymHmac: s.pseudonym_hmac,
    pseudonymVersion: serverVersion(s),
    totalScore: s.total_score ?? undefined,
    ...(s.version_id ? { versionId: s.version_id } : {}),
    tiltedPages: s.tilted_pages ?? null,
    createdAt: s.created_at || new Date().toISOString(),
    scanIv: s.scan_iv_b64 ? base64ToUint8Array(s.scan_iv_b64) : undefined,
    annotationCt: s.annotation_ciphertext_b64 ? base64ToUint8Array(s.annotation_ciphertext_b64) : undefined,
    annotationIv: s.annotation_iv_b64 ? base64ToUint8Array(s.annotation_iv_b64) : undefined,
    ...(s.annotation_agent_at ? { annotationAgentAt: s.annotation_agent_at } : {}),
    // The scan never comes inside JSON (issue #414): `submissionRepository` fetches its raw bytes; the flag tells whether there is one.
    hasScan: Boolean(s.has_scan),
    hasAnnotations: s.has_annotations ?? Boolean(s.annotation_ciphertext_b64),
  };
}

export function scoreFromApi(s: ApiSchemas['ExerciseScoreResponse']): ExerciseScoreRecord {
  return {
    id: s.id,
    submissionId: s.submission_id,
    exerciseId: s.exercise_id,
    ...(s.agent_token_at ? { agentTokenAt: s.agent_token_at } : {}),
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
