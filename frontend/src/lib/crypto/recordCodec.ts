/** Pure record codecs (issue #178, #361): field whitelists, AAD builders and AES-256-GCM seal/open under an explicit key. Shared by `db/dbEncryption.ts` and the agent bridge; never import stores, Dexie or the API client here. */

import { encrypt, toArrayBuffer } from './aesGcm';
import { assertEncryptable, markDecryptFailed, type MaybeUndecryptable } from '#lib/db/decryptGuard';
import type {
  AuditEntry,
  CourseRecord,
  EnrolmentRecord,
  ExamRecord,
  ExerciseRecord,
  ExerciseScoreRecord,
  GradeEntryRecord,
  ParticipationNoteRecord,
  GradeItemRecord,
  GradingReviewRecord,
  RosterStudentRecord,
  StudentRecord,
  SubmissionRecord,
} from '#lib/db/schema';

const encoder = new TextEncoder();
const decoder = new TextDecoder();

/** Decrypt-only keys tried after the primary one (the session's PBKDF2 and legacy keys). */
export type FallbackKeys = readonly (CryptoKey | null | undefined)[];

export interface SealedBytes {
  ct: Uint8Array;
  iv: Uint8Array;
}

/** Associated data binding a ciphertext to its record: `<kind>:v1:<id>[:<id>…]`, ids lower-cased because the server answers canonical UUIDs. */
export function aadFor(kind: string, ...ids: string[]): Uint8Array {
  return encoder.encode(`${kind}:v1:${ids.map((id) => String(id).toLowerCase()).join(':')}`);
}

/** AAD of the byte payloads that are not records; one builder per kind so the strings never drift. */
export const BYTES_AAD = {
  scan: (submissionId: string) => aadFor('scan', submissionId),
  annotation: (submissionId: string) => aadFor('annotation', submissionId),
  resource: (resourceId: string) => aadFor('resource', resourceId),
  omr: (examId: string) => aadFor('omr', examId),
  omrPin: (examId: string, layoutHash: string) => aadFor('omrPin', examId, layoutHash),
  examStats: (examId: string) => aadFor('examStats', examId),
  compiledPdf: (slotKey: string) => aadFor('compiledPdf', slotKey),
} as const;

/** Seals raw bytes under `key` with a fresh IV. */
export async function sealBytes(key: CryptoKey, bytes: Uint8Array, aad?: Uint8Array): Promise<SealedBytes> {
  const res = await encrypt(key, bytes, aad);
  return { ct: res.ciphertext, iv: res.iv };
}

/** Opens bytes under the primary key and then each fallback, each with the AAD and then without it: rows sealed before their codec gained AAD still open, and a legacy multi-MB scan costs two passes, not six. */
export async function openBytes(
  key: CryptoKey,
  ct: Uint8Array,
  iv: Uint8Array,
  aad?: Uint8Array,
  fallbackKeys: FallbackKeys = []
): Promise<Uint8Array> {
  const keys = [key, ...fallbackKeys];
  const params = (ad?: Uint8Array): AesGcmParams =>
    ad ? { name: 'AES-GCM', iv: toArrayBuffer(iv), additionalData: toArrayBuffer(ad) } : { name: 'AES-GCM', iv: toArrayBuffer(iv) };
  const data = toArrayBuffer(ct);
  let firstError: unknown = null;
  for (const candidate of keys.filter((k, i, all): k is CryptoKey => !!k && all.indexOf(k) === i)) {
    for (const ad of aad ? [aad, undefined] : [undefined]) {
      try {
        return new Uint8Array(await crypto.subtle.decrypt(params(ad), candidate, data)); // NOSONAR: tried in order, stopping at the first that opens; a parallel try would decrypt a multi-MB scan up to six times
      } catch (err) {
        firstError ??= err;
      }
    }
  }
  throw firstError;
}

/** Seals a JSON value under `key`. */
export function sealJson(key: CryptoKey, value: unknown, aad?: Uint8Array): Promise<SealedBytes> {
  return sealBytes(key, encoder.encode(JSON.stringify(value)), aad);
}

/** Opens a JSON value sealed by `sealJson`. @throws when it does not open. */
export async function openJson<T>(key: CryptoKey, ct: Uint8Array, iv: Uint8Array, aad?: Uint8Array, fallbackKeys: FallbackKeys = []): Promise<T> {
  return JSON.parse(decoder.decode(await openBytes(key, ct, iv, aad, fallbackKeys))) as T;
}

// Record codecs: plain index/link columns stay readable (Dexie queries them); everything in `sealed` goes into one AES-256-GCM `payloadCt`. Both lists are whitelists: a field in neither is dropped on write, so extra data spread onto a record can never leak into IndexedDB in plaintext.

export interface SealedPayload {
  payloadCt?: Uint8Array;
  payloadIv?: Uint8Array;
}

export interface RecordCodec<T> {
  kind: string;
  plain: readonly (keyof T)[];
  sealed: readonly (keyof T)[];
  /** Associated data binding the payload to its row: a ciphertext copied onto another row fails to open. Undefined seals without it. */
  aad?: (record: T) => Uint8Array | undefined;
}

export interface OpenRecordOptions {
  fallbackKeys?: FallbackKeys;
  /** Called with the codec kind when a sealed payload does not open (not when the key is missing). */
  onDecryptError?: (kind: string) => void;
}

function pick<T>(record: T, fields: readonly (keyof T)[]): Partial<T> {
  const out: Partial<T> = {};
  for (const f of fields) out[f] = record[f];
  return out;
}

/** Seals a record's whitelisted payload; throws on a record that failed to decrypt or a missing key. */
export async function sealRecord<T extends MaybeUndecryptable & SealedPayload>(record: T, key: CryptoKey | null, codec: RecordCodec<T>): Promise<T> {
  assertEncryptable(record, key, codec.kind);
  const payload = JSON.stringify(pick(record, codec.sealed));
  const { ct, iv } = await sealBytes(key, encoder.encode(payload), codec.aad?.(record));
  // The whitelist drops every sealed field, which the record types mark optional — so the partial is a complete record for everything required.
  return { ...pick(record, codec.plain), payloadCt: ct, payloadIv: iv } as unknown as T;
}

/** Opens a record; one that does not open comes back marked (`decryptFailed`), never thrown. */
export async function openRecord<T extends MaybeUndecryptable & SealedPayload>(
  record: T,
  key: CryptoKey | null,
  codec: RecordCodec<T>,
  options: OpenRecordOptions = {}
): Promise<T> {
  const base = {
    ...pick(record, codec.plain),
    ...pick(record, codec.sealed),
    payloadCt: record.payloadCt,
    payloadIv: record.payloadIv,
  } as T;

  const { payloadCt, payloadIv } = record;
  // Nothing sealed (legacy plaintext row): safe to return and to write back.
  if (!payloadCt || !payloadIv || payloadCt.byteLength < 16) return base;
  // Sealed but no key: fine to render, never to write back.
  if (!key) return markDecryptFailed(base, 'locked');

  try {
    const bytes = await openBytes(key, payloadCt, payloadIv, codec.aad?.(record), options.fallbackKeys);
    return { ...base, ...JSON.parse(decoder.decode(bytes)) };
  } catch (err) {
    console.error(`Failed to decrypt ${codec.kind} record:`, err);
    options.onDecryptError?.(codec.kind);
    return markDecryptFailed(base);
  }
}

export const EXAM_CODEC: RecordCodec<ExamRecord> = {
  kind: 'exam',
  plain: ['id', 'teacherId', 'retentionUntil', 'compilationStatus', 'createdAt', 'isDirty', 'pseudonymVersion'],
  sealed: [
    'title', 'testart', 'grade', 'klasse', 'course', 'courseId', 'datum', 'durationMinutes', 'readingMinutes', 'nr', 'fach', 'topic', 'lehrernachname',
    'infoText', 'latexPreamble', 'latexTemplate', 'gradingKey',
    // `pageBreaks` only for copies sealed before versions (issues #339, #348): `versionsOf` reads them as version A's.
    'versions', 'pageBreaks', 'nameLine', 'mcCorrectionHint', 'pageCodes', 'printLayout', 'stickerSpots', 'printMode',
    'paperStyle', 'extraPages', 'bookletOffsetMm', 'digitalGrading', 'resultsQrBox', 'cutCorner', 'foldStrip', 'dottedFields', 'fontSize', 'latexTitles', 'extraNotes', 'stepChecks',
    'isFavorite', 'archivedAt',
  ],
  aad: (r) => aadFor('exam', r.id),
};

export const EXERCISE_CODEC: RecordCodec<ExerciseRecord> = {
  kind: 'exercise',
  plain: [
    'id', 'teacherId', 'examId', 'orderIndex', 'maxPoints', 'topicTag', 'grade', 'subject',
    'version', 'exerciseGroupId', 'variantKey', 'isCurrent', 'createdAt', 'updatedAt',
    'questionType', 'penalty', 'latexTitle', 'codeWithheld',
  ],
  sealed: ['title', 'name', 'latexBody', 'options', 'correctAnswers'],
  aad: (r) => aadFor('exercise', r.id),
};

export const SCORE_CODEC: RecordCodec<ExerciseScoreRecord> = {
  kind: 'score',
  plain: ['id', 'submissionId', 'exerciseId', 'agentTokenAt'],
  sealed: ['score', 'selectedOptions', 'omrMeta', 'partScores'],
  // Binds a result to its submission and question (issue #85): a moved row cannot pass as another pupil's.
  aad: (r) => aadFor('score', r.submissionId, r.exerciseId),
};

export const REVIEW_CODEC: RecordCodec<GradingReviewRecord> = {
  kind: 'gradingReview',
  plain: ['id', 'submissionId'],
  sealed: ['items', 'submittedAt', 'repliedAt', 'drafts', 'mailFailed'],
  // Bound to the submission (issue #226).
  aad: (r) => aadFor('gradingReview', r.submissionId),
};

// Identity fields, the raw pseudonym included, live only inside the payload — re-emitting them as plain columns was the L17 leak (docs/legal_audit_dsgvo.md).
export const STUDENT_CODEC: RecordCodec<StudentRecord> = {
  kind: 'student',
  plain: ['examId', 'pseudonymHmac', 'pseudonymVersion', 'piiCt', 'piiIv'],
  sealed: ['fallbackCode', 'studentName', 'studentNumber', 'email', 'mebisId', 'artemisId', 'fromList', 'classPosition', 'timeExtension', 'largePrint', 'versionId', 'rosterStudentId', 'examOverrides', 'pseudonymRaw', 'pseudonymBase'],
  // Only keyed rows: a version-1 row is renamed on the server by the re-key, which must not strand its payload.
  aad: (r) => (r.pseudonymVersion === 2 ? aadFor('student', r.examId, r.pseudonymHmac) : undefined),
};

// Courses and persistent students (issue #374): the title is plain on the server, so it is a plain field here; the details are the payload.
export const COURSE_CODEC: RecordCodec<CourseRecord> = {
  kind: 'course',
  plain: ['id', 'title', 'archivedAt', 'createdAt'],
  sealed: ['subject', 'schoolYear', 'grade', 'notes', 'predecessorId', 'gradingScheme', 'seatingPlans', 'activeSeatingPlanId', 'seatNames'],
  aad: (r) => aadFor('courseDetails', r.id),
};

export const ROSTER_STUDENT_CODEC: RecordCodec<RosterStudentRecord> = {
  kind: 'rosterStudent',
  plain: ['id', 'updatedAt'],
  sealed: ['studentName', 'studentNumber', 'email', 'mebisId', 'artemisId', 'artemisLogin', 'stickerRaw', 'timeExtension', 'largePrint', 'notes'],
  aad: (r) => aadFor('rosterStudent', r.id),
};

// Bound to course and student: an enrolment payload copied onto another pair fails to open.
export const ENROLMENT_CODEC: RecordCodec<EnrolmentRecord> = {
  kind: 'enrolment',
  plain: ['id', 'courseId', 'studentId', 'updatedAt'],
  sealed: ['classPosition', 'joinedOn', 'leftOn', 'leftNote'],
  aad: (r) => aadFor('enrolment', r.id, r.courseId, r.studentId),
};

// Gradebook (issue #375): an item is bound to its course, a grade to its item and student, so a payload copied elsewhere fails to open.
export const GRADE_ITEM_CODEC: RecordCodec<GradeItemRecord> = {
  kind: 'gradeItem',
  plain: ['id', 'courseId', 'updatedAt'],
  sealed: ['title', 'type', 'customType', 'categoryId', 'date', 'termId', 'scale', 'maxPoints', 'gradingKey', 'weight', 'teams', 'examId', 'examRowPicks', 'excluded', 'convertFrom', 'rubric', 'rubricGroup', 'schedule', 'participation', 'collected'],
  aad: (r) => aadFor('gradeItem', r.id, r.courseId),
};

export const GRADE_ENTRY_CODEC: RecordCodec<GradeEntryRecord> = {
  kind: 'gradeEntry',
  plain: ['id', 'itemId', 'studentId', 'updatedAt', 'agentTokenAt'],
  sealed: ['value', 'symbol', 'tendency', 'note', 'fromTeam', 'convertedTo', 'criteria', 'override', 'takenFrom', 'agent', 'parts', 'absences', 'percent'],
  aad: (r) => aadFor('gradeEntry', r.id, r.itemId, r.studentId),
};

// Participation notes (issue #389): bound to course and student, so a payload copied onto another row fails to open.
export const PARTICIPATION_NOTE_CODEC: RecordCodec<ParticipationNoteRecord> = {
  kind: 'participationNote',
  plain: ['id', 'courseId', 'studentId', 'createdAt', 'updatedAt'],
  sealed: ['date', 'symbol', 'value', 'tendency', 'comment', 'recordedAt', 'editedAt', 'history', 'deletedAt'],
  aad: (r) => aadFor('participationNote', r.id, r.courseId, r.studentId),
};

export const SUBMISSION_CODEC: RecordCodec<SubmissionRecord> = {
  kind: 'submission',
  plain: [
    'id', 'examId', 'pseudonymHmac', 'pseudonymVersion', 'versionId', 'tiltedPages', 'scanCt', 'scanIv', 'annotationCt',
    'annotationIv', 'annotationAgentAt', 'createdAt',
    // Presence flags (issue #414) travel with the record, so `putSubmissionRows` refuses a sealed list row that lacks its blobs.
    'hasScan', 'hasAnnotations',
  ],
  sealed: ['totalScore'],
  aad: (r) => aadFor('submission', r.id),
};

export const AUDIT_CODEC: RecordCodec<AuditEntry> = {
  kind: 'auditEntry',
  plain: ['id', 'action', 'targetId', 'timestamp'],
  sealed: ['note'],
  aad: (r) => aadFor('auditEntry', r.id),
};
