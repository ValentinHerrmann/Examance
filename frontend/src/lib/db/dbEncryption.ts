/** IndexedDB record encryption/decryption helpers. Every sensitive payload (LaTeX templates, exercise text, answer keys, scores, fallback codes) is AES-256-GCM encrypted with the in-memory sessionKey, so with the session locked DevTools shows only ciphertext blobs. */

import { openedAgentEntry, openedAgentScore } from './agentWritten';
import { MissingSessionKeyError, type MaybeUndecryptable } from './decryptGuard';
import {
  AUDIT_CODEC,
  BYTES_AAD,
  COURSE_CODEC,
  ENROLMENT_CODEC,
  EXAM_CODEC,
  EXERCISE_CODEC,
  GRADE_ENTRY_CODEC,
  PARTICIPATION_NOTE_CODEC,
  GRADE_ITEM_CODEC,
  REVIEW_CODEC,
  ROSTER_STUDENT_CODEC,
  SCORE_CODEC,
  STUDENT_CODEC,
  SUBMISSION_CODEC,
  openBytes as openWith,
  openJson,
  openRecord as openRecordWith,
  sealBytes as encryptBytes,
  sealJson,
  sealRecord,
  type OpenRecordOptions,
  type RecordCodec,
  type SealedPayload,
} from '#lib/crypto/recordCodec';
import { db } from '#lib/db/db';
import { examRepository } from '#lib/repositories/examRepository';
import { exerciseRepository } from '#lib/repositories/exerciseRepository';
import { studentRepository } from '#lib/repositories/studentRepository';
import { submissionRepository, type SubmissionListOpts } from '#lib/repositories/submissionRepository';
import { sessionFallbackKeys } from '#lib/stores/session';
import { vaultIntegrityStore } from '#lib/stores/vaultIntegrity';
import type {
  CourseRecord,
  EnrolmentRecord,
  RosterStudentRecord,
  ExamRecord,
  ExerciseRecord,
  ExerciseResourceRecord,
  ExerciseScoreRecord,
  GradeEntryRecord,
  ParticipationNoteRecord,
  GradeItemRecord,
  GradingReviewRecord,
  StudentRecord,
  SubmissionRecord,
  AuditEntry,
  OmrTemplateRecord,
  OmrTemplatePayload,
} from './schema';

/** Opens bytes under the key, then the session's fallback and legacy keys (`crypto/recordCodec.ts` holds the codec). */
function openBytes(key: CryptoKey, ct: Uint8Array, iv: Uint8Array, aad?: Uint8Array, fallbackKey?: CryptoKey | null): Promise<Uint8Array> {
  return openWith(key, ct, iv, aad, sessionFallbackKeys(fallbackKey));
}

/** The session's decrypt-only keys plus the vault-integrity report the layout banner reads. */
function sessionOpenOptions(): OpenRecordOptions {
  return { fallbackKeys: sessionFallbackKeys(), onDecryptError: (kind) => vaultIntegrityStore.report(kind) };
}

function openRecord<T extends MaybeUndecryptable & SealedPayload>(record: T, key: CryptoKey | null, codec: RecordCodec<T>): Promise<T> {
  return openRecordWith(record, key, codec, sessionOpenOptions());
}

// ---------------------------------------------------------------------------
// Scans and annotation layers: bound to their submission
// ---------------------------------------------------------------------------

/** Seals a submission's scan PDF; mint the submission id first, the ciphertext is bound to it. */
export async function sealScan(submissionId: string, bytes: Uint8Array, key: CryptoKey | null): Promise<{ ct: Uint8Array; iv: Uint8Array }> {
  if (!key) throw new MissingSessionKeyError('scan');
  return encryptBytes(key, bytes, BYTES_AAD.scan(submissionId));
}

/** Opens a submission's scan PDF. @throws when it does not open under this account's keys. */
export function openScan(submissionId: string, ct: Uint8Array, iv: Uint8Array, key: CryptoKey, fallbackKey?: CryptoKey | null): Promise<Uint8Array> {
  return openBytes(key, ct, iv, BYTES_AAD.scan(submissionId), fallbackKey);
}

/** Seals a submission's annotation layer (the JSON bytes). */
export async function sealAnnotation(submissionId: string, bytes: Uint8Array, key: CryptoKey | null): Promise<{ ct: Uint8Array; iv: Uint8Array }> {
  if (!key) throw new MissingSessionKeyError('annotation');
  return encryptBytes(key, bytes, BYTES_AAD.annotation(submissionId));
}

/** Opens a submission's annotation layer. @throws when it does not open: callers must then leave the stored layer alone, never save an empty one over it. */
export function openAnnotation(submissionId: string, ct: Uint8Array, iv: Uint8Array, key: CryptoKey, fallbackKey?: CryptoKey | null): Promise<Uint8Array> {
  return openBytes(key, ct, iv, BYTES_AAD.annotation(submissionId), fallbackKey);
}

// ---------------------------------------------------------------------------
// ExerciseResourceRecord — raw file bytes, encrypted like a scan
// ---------------------------------------------------------------------------

/** Bound to `resource.id`, which stays fixed: `commit()` and `rename()` move rows to another exercise or name without re-sealing. */
export async function encryptResource(
  resource: ExerciseResourceRecord,
  bytes: Uint8Array,
  key: CryptoKey | null
): Promise<ExerciseResourceRecord> {
  if (!key) {
    // Never fall back to raw bytes in `data`: that is plaintext at rest.
    throw new MissingSessionKeyError('exerciseResource');
  }
  const { ct, iv } = await encryptBytes(key, bytes, BYTES_AAD.resource(resource.id));
  return { ...resource, data: undefined, dataCt: ct, dataIv: iv };
}

/** Returns the resource's raw bytes, decrypting them if a key is available. */
export async function decryptResourceBytes(
  resource: ExerciseResourceRecord,
  key: CryptoKey | null
): Promise<Uint8Array> {
  if (resource.dataCt && resource.dataIv) {
    if (!key) throw new Error('Session is locked — unlock to read resource files.');
    return await openBytes(key, resource.dataCt, resource.dataIv, BYTES_AAD.resource(resource.id));
  }
  return resource.data ?? new Uint8Array(0);
}

type Key = CryptoKey | null;
export const encryptExam = (r: ExamRecord, k: Key) => sealRecord(r, k, EXAM_CODEC);
export const decryptExam = (r: ExamRecord, k: Key) => openRecord(r, k, EXAM_CODEC);
export const encryptExercise = (r: ExerciseRecord, k: Key) => sealRecord(r, k, EXERCISE_CODEC);
export const decryptExercise = (r: ExerciseRecord, k: Key) => openRecord(r, k, EXERCISE_CODEC);
export const encryptScore = (r: ExerciseScoreRecord, k: Key) => sealRecord(r, k, SCORE_CODEC);
/** The app's one way to open a score: a row the server recorded as written by an agent token opens as an open suggestion. */
export const decryptScore = async (r: ExerciseScoreRecord, k: Key) => openedAgentScore(await openRecord(r, k, SCORE_CODEC));
export const encryptReview = (r: GradingReviewRecord, k: Key) => sealRecord(r, k, REVIEW_CODEC);
export const decryptReview = (r: GradingReviewRecord, k: Key) => openRecord(r, k, REVIEW_CODEC);
export const encryptStudent = (r: StudentRecord, k: Key) => sealRecord(r, k, STUDENT_CODEC);
export const decryptStudent = (r: StudentRecord, k: Key) => openRecord(r, k, STUDENT_CODEC);
export const encryptSubmission = (r: SubmissionRecord, k: Key) => sealRecord(r, k, SUBMISSION_CODEC);
export const decryptSubmission = (r: SubmissionRecord, k: Key) => openRecord(r, k, SUBMISSION_CODEC);
export const encryptCourse = (r: CourseRecord, k: Key) => sealRecord(r, k, COURSE_CODEC);
export const decryptCourse = (r: CourseRecord, k: Key) => openRecord(r, k, COURSE_CODEC);
export const encryptRosterStudent = (r: RosterStudentRecord, k: Key) => sealRecord(r, k, ROSTER_STUDENT_CODEC);
export const decryptRosterStudent = (r: RosterStudentRecord, k: Key) => openRecord(r, k, ROSTER_STUDENT_CODEC);
export const encryptEnrolment = (r: EnrolmentRecord, k: Key) => sealRecord(r, k, ENROLMENT_CODEC);
export const decryptEnrolment = (r: EnrolmentRecord, k: Key) => openRecord(r, k, ENROLMENT_CODEC);
export const encryptGradeItem = (r: GradeItemRecord, k: Key) => sealRecord(r, k, GRADE_ITEM_CODEC);
export const decryptGradeItem = (r: GradeItemRecord, k: Key) => openRecord(r, k, GRADE_ITEM_CODEC);
export const encryptGradeEntry = (r: GradeEntryRecord, k: Key) => sealRecord(r, k, GRADE_ENTRY_CODEC);
/** The app's one way to open a grade, with the same rule as `decryptScore`. */
export const decryptGradeEntry = async (r: GradeEntryRecord, k: Key) => openedAgentEntry(await openRecord(r, k, GRADE_ENTRY_CODEC));
export const encryptParticipationNote = (r: ParticipationNoteRecord, k: Key) => sealRecord(r, k, PARTICIPATION_NOTE_CODEC);
export const decryptParticipationNote = (r: ParticipationNoteRecord, k: Key) => openRecord(r, k, PARTICIPATION_NOTE_CODEC);
export const encryptAuditEntry = (r: AuditEntry, k: Key) => sealRecord(r, k, AUDIT_CODEC);
export const decryptAuditEntry = (r: AuditEntry, k: Key) => openRecord(r, k, AUDIT_CODEC);

// OmrTemplateRecord: one per exam (id === examId), bubble/fiducial rects from a blank compile (pdfjs getAnnotations()). Follows the ScoreRecord pattern above (direct db.* access, no repository).

export async function encryptOmrTemplate(
  tpl: OmrTemplateRecord,
  key: CryptoKey | null,
  payload: OmrTemplatePayload
): Promise<OmrTemplateRecord> {
  if (!key) {
    throw new MissingSessionKeyError('omrTemplate');
  }
  const { ct, iv } = await sealJson(key, payload, BYTES_AAD.omr(tpl.examId));

  return {
    id: tpl.id,
    examId: tpl.examId,
    exercisesHash: tpl.exercisesHash,
    createdAt: tpl.createdAt,
    payloadCt: ct,
    payloadIv: iv,
  };
}

export async function decryptOmrTemplate(
  tpl: OmrTemplateRecord,
  key: CryptoKey | null
): Promise<OmrTemplatePayload | null> {
  if (!key || !tpl.payloadCt || !tpl.payloadIv || tpl.payloadCt.byteLength < 16) {
    return null;
  }
  try {
    return await openJson<OmrTemplatePayload>(key, tpl.payloadCt, tpl.payloadIv, BYTES_AAD.omr(tpl.examId), sessionFallbackKeys());
  } catch (err) {
    console.error('Failed to decrypt OMR template record:', err);
    return null;
  }
}

/** Loads the OMR template for an exam (undefined if none has been captured yet). */
/** *templateId* is `omrTemplateKey(examId, version)`: the exam id for version A. */
export async function loadOmrTemplateEncrypted(
  examId: string,
  key: CryptoKey | null,
  templateId: string = examId
): Promise<{ record: OmrTemplateRecord; payload: OmrTemplatePayload | null } | undefined> {
  const record = await db.omrTemplates.get(templateId);
  if (!record) return undefined;
  const payload = await decryptOmrTemplate(record, key);
  return { record, payload };
}

/** Saves (overwrites) the OMR template of one exam version; *templateId* as in `loadOmrTemplateEncrypted`. */
export async function saveOmrTemplateEncrypted(
  examId: string,
  exercisesHash: string,
  payload: OmrTemplatePayload,
  key: CryptoKey | null,
  templateId: string = examId
): Promise<string> {
  const tpl: OmrTemplateRecord = {
    id: templateId,
    examId,
    exercisesHash,
    createdAt: new Date().toISOString(),
  };
  const encrypted = await encryptOmrTemplate(tpl, key, payload);
  await db.omrTemplates.put(encrypted);
  return examId;
}

/** Seals a pinned OMR template (issue #239) for the server, bound to its exam and layout hash. */
export async function sealOmrTemplatePin(examId: string, layoutHash: string, payload: OmrTemplatePayload, key: CryptoKey | null): Promise<{ ct: Uint8Array; iv: Uint8Array }> {
  if (!key) throw new MissingSessionKeyError('omrTemplatePin');
  return sealJson(key, payload, BYTES_AAD.omrPin(examId, layoutHash));
}

/** Opens a pinned OMR template; throws when it does not open (wrong key or a pin of another exam or layout). */
export async function openOmrTemplatePin(examId: string, layoutHash: string, ct: Uint8Array, iv: Uint8Array, key: CryptoKey | null): Promise<OmrTemplatePayload> {
  if (!key) throw new MissingSessionKeyError('omrTemplatePin');
  return openJson<OmrTemplatePayload>(key, ct, iv, BYTES_AAD.omrPin(examId, layoutHash), sessionFallbackKeys());
}

/** Seals an exam's statistics record (issue #238), bound to its exam. */
export async function sealExamStatistics(examId: string, payload: unknown, key: CryptoKey | null): Promise<{ ct: Uint8Array; iv: Uint8Array }> {
  if (!key) throw new MissingSessionKeyError('examStatistics');
  return sealJson(key, payload, BYTES_AAD.examStats(examId));
}

/** Opens an exam's statistics record; throws when it does not open (wrong key or another exam's record). */
export async function openExamStatistics<T>(examId: string, ct: Uint8Array, iv: Uint8Array, key: CryptoKey | null): Promise<T> {
  if (!key) throw new MissingSessionKeyError('examStatistics');
  return openJson<T>(key, ct, iv, BYTES_AAD.examStats(examId), sessionFallbackKeys());
}

/** Seals a compiled PDF's payload (issue #341), bound to its cache slot so one slot's record never opens as another's. */
export async function sealCompiledPdf(slotKey: string, payload: Uint8Array, key: CryptoKey | null): Promise<{ ct: Uint8Array; iv: Uint8Array }> {
  if (!key) throw new MissingSessionKeyError('compiledPdf');
  return encryptBytes(key, payload, BYTES_AAD.compiledPdf(slotKey));
}

/** Opens a compiled PDF's payload; throws when it does not open (another account's key or another slot's record). */
export function openCompiledPdf(slotKey: string, ct: Uint8Array, iv: Uint8Array, key: CryptoKey): Promise<Uint8Array> {
  return openBytes(key, ct, iv, BYTES_AAD.compiledPdf(slotKey));
}

// ---------------------------------------------------------------------------
// High-Level Encrypted CRUD Operations (Delegated to Repositories)
// ---------------------------------------------------------------------------


export async function loadExamsEncrypted(key: CryptoKey | null): Promise<ExamRecord[]> {
  return examRepository.getAll(key);
}

export async function loadExamEncrypted(id: string, key: CryptoKey | null): Promise<ExamRecord | undefined> {
  return examRepository.getById(id, key);
}

export async function saveExamEncrypted(exam: ExamRecord, key: CryptoKey | null): Promise<string> {
  await examRepository.save(exam, key);
  return exam.id;
}

export async function loadExercisesEncrypted(key: CryptoKey | null): Promise<ExerciseRecord[]> {
  return exerciseRepository.getAll(key);
}

export async function loadExamExercisesEncrypted(examId: string, key: CryptoKey | null): Promise<ExerciseRecord[]> {
  return exerciseRepository.getByExamId(examId, key);
}

export async function saveExerciseEncrypted(exercise: ExerciseRecord, key: CryptoKey | null): Promise<string> {
  await exerciseRepository.save(exercise, key);
  return exercise.id;
}

export async function loadStudentsEncrypted(key: CryptoKey | null, knownExams?: readonly { id: string }[]): Promise<StudentRecord[]> {
  return studentRepository.getAll(key, knownExams);
}

export async function saveStudentEncrypted(student: StudentRecord, key: CryptoKey | null): Promise<string> {
  await studentRepository.save(student, key);
  return student.pseudonymHmac;
}

export async function loadSubmissionsEncrypted(
  key: CryptoKey | null,
  opts: SubmissionListOpts = {},
  knownExams?: { id: string }[]
): Promise<SubmissionRecord[]> {
  return submissionRepository.getAll(key, knownExams, opts);
}

export async function saveSubmissionEncrypted(submission: SubmissionRecord, key: CryptoKey | null, opts: { tilt?: number | null } = {}): Promise<string> {
  await submissionRepository.save(submission, key, opts);
  return submission.id;
}

export interface McGroup {
  id: string;
  title: string;
  scoringText: string;
  memberIds: string[];
  orderIndex?: number;
  /** The exam version the group belongs to; missing means the first version. */
  versionId?: string;
}

/** Per-exam mirror refreshes still running (`services/examSync.ts` `refreshExamMirror`); kept here because the mirror's readers live here. */
const mirrorRefreshes = new Map<string, Promise<void>>();

/** Registers a running refresh of `examId`'s mirror rows; `done` must never reject. */
export function trackExamMirrorRefresh(examId: string, done: Promise<void>): void {
  mirrorRefreshes.set(examId, done);
  void done.finally(() => {
    if (mirrorRefreshes.get(examId) === done) mirrorRefreshes.delete(examId);
  });
}

/** The exam's MC groups from the local mirror; waits for a refresh of that exam still running, so opening an exam never reads another device's stale groups. */
export async function loadLocalMcGroups(examId: string): Promise<McGroup[]> {
  await mirrorRefreshes.get(examId);
  const groupRecords = await db.examMcGroups.where("examId").equals(examId).toArray();
  groupRecords.sort((a, b) => (a.orderIndex || 0) - (b.orderIndex || 0));
  // Pure reads, so the groups load in parallel; `map` keeps their order.
  return Promise.all(
    groupRecords.map(async (g): Promise<McGroup> => {
      const links = await db.examExercises.where("mcGroupId").equals(g.id).toArray();
      links.sort((a, b) => (a.subIndex || 0) - (b.subIndex || 0));
      return {
        id: g.id,
        title: g.title,
        scoringText: g.scoringText,
        memberIds: links.map((l) => l.exerciseId),
        orderIndex: g.orderIndex,
        versionId: g.versionId,
      };
    })
  );
}



