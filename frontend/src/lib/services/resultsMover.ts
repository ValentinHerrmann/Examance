/** Fluent storage-mode change: moves grading results between server and this browser in place; both sides seal under the same account data key, so nothing is re-encrypted. Every write is an idempotent upsert (rerun an interrupted move); the mode flips only after counts verify, deleting the old copy is a separate last step. Strategy: docs/dev/storage_modes.md. */

import { get, writable } from 'svelte/store';
import { api, ApiError } from '#lib/api/client';
import type { ApiSchemas } from '#lib/api/schemas';
import type { Table } from 'dexie';
import { courseResultTables, db, examResultTables } from '#lib/db/db';
import { uint8ArrayToBase64 } from '#lib/crypto/aesGcm';
import { ALL_BLOB_PARTS, deleteSubmissionRows, getSubmissionRows, putSubmissionRows, submissionTables } from '#lib/db/submissionRows';
import {
  decryptGradeEntry,
  decryptReview,
  decryptScore,
  decryptStudent,
  decryptSubmission,
  encryptGradeEntry,
  encryptReview,
  encryptScore,
  encryptStudent,
  encryptSubmission,
} from '#lib/db/dbEncryption';
import type { ExerciseScoreRecord, GradeEntryRecord, GradingReviewRecord, StudentRecord, SubmissionRecord } from '#lib/db/schema';
import { applyMode, localResultCount, rememberMode } from '#lib/db/workspace';
import { joinKey, joinKeys } from '#lib/crypto/pseudonymKey';
import { asKeyed, studentServerPayload } from '#lib/repositories/studentRepository';
import { bytesEqual } from '#lib/utils/bytes';
import { fetchServerSubmissions, submissionServerPayload } from '#lib/repositories/submissionRepository';
import { rosterServerReads, rosterServerWriters } from '#lib/repositories/rosterRepository';
import { gradebookServerReads, gradebookServerWriters, newestPerStudent } from '#lib/repositories/gradebookRepository';
import { newTrashGroup } from '#lib/trash/group';
import { listServerTrashResults } from '#lib/trash/api';
import { takeOverServerTrash } from '#lib/trash/takeOver';
import { RESULTS_MOVE } from '#lib/repositories/serverWrite';
import { participationServerReads, participationServerWriters } from '#lib/repositories/participationRepository';
import { mapApiToStudentRecord, scoreFromApi, scoreToApi } from '#lib/repositories/resultMapping';
import { fromApi as reviewFromApi, toApi as reviewToApi } from '#lib/repositories/reviewRepository';
import { saveAccountStorageMode } from '#lib/stores/capabilities';
import { sessionStore } from '#lib/stores/session';
import type { StorageMode } from '#lib/stores/storagePolicy';
import { flushOfflineQueue } from '#lib/services/offlineQueue';
import { announceModeChange, beginModeSwitch, finishModeSwitch } from '#lib/services/storageModeSwitch';
import { mergeStudentFields, rekeyServerExam, rekeyWhereResultsLive, withPseudonymLock } from '#lib/services/pseudonymRekey';

export type MoveDirection = 'to-browser' | 'to-server';

export interface MoveProgress {
  direction: MoveDirection;
  examsDone: number;
  examsTotal: number;
  students: number;
  submissions: number;
  scores: number;
}

export const moveProgressStore = writable<MoveProgress | null>(null);

export interface MoveResult {
  /** Persistent students moved with their courses (issue #374). */
  rosterStudents: number;
  students: number;
  submissions: number;
  scores: number;
  /** Exams whose results could not be moved (e.g. the exam no longer exists on the server). */
  skippedExams: string[];
  /** Exams whose results arrived and verified: the only ones `deleteOldCopy` may clear (F11). */
  movedExams: string[];
  /** Course rows that arrived; towards the server these are the only ones `deleteOldCopy` may clear (#474). */
  movedCourseRows: MovedCourseRows;
}

/** Ids per course table (`courseResultTables`) that arrived and verified. */
export type MovedCourseRows = Partial<Record<'courseDetails' | 'rosterStudents' | 'courseEnrolments' | 'gradeItems' | 'gradeEntries' | 'participationNotes', string[]>>;

type SealedRow = { id: string; payloadIv?: Uint8Array };
const sealOf = (row: SealedRow) => (row.payloadIv ? uint8ArrayToBase64(row.payloadIv) : '');

/** Throws unless the server holds every sent row as sent (same id and seal), so neither a missing row nor an older copy under its id passes. @returns the ids sent. */
function arrivedOnServer(sent: SealedRow[], onServer: SealedRow[], what: string): string[] {
  const held = new Map(onServer.map((r) => [r.id, sealOf(r)]));
  if (sent.some((r) => held.get(r.id) !== sealOf(r))) throw new MoveVerificationError('roster', what);
  return sent.map((r) => r.id);
}

/** True when any of *ids* is not in *table* here; by id, since a count lets rows already here stand in for missing ones. */
export async function rowsMissingLocally(table: Table<{ id: string }>, ids: readonly string[]): Promise<boolean> {
  return (await table.bulkGet([...ids])).some((r) => !r);
}

export class MoveVerificationError extends Error {
  constructor(public examId: string, what: string) {
    super(`Results of exam ${examId} did not all arrive (${what}). Nothing was switched; run the move again.`);
    this.name = 'MoveVerificationError';
  }
}

/** Moving to `hybrid` brings results into this browser; moving to `all-server` takes them to the server. */
export function directionFor(to: StorageMode): MoveDirection {
  return to === 'hybrid' ? 'to-browser' : 'to-server';
}

interface ExamResults {
  students: StudentRecord[];
  submissions: SubmissionRecord[];
  scores: ExerciseScoreRecord[];
  reviews: GradingReviewRecord[];
}

function key(): CryptoKey {
  const k = get(sessionStore).sessionKey;
  if (!k) throw new Error('The session is locked.');
  return k;
}

// ---------------------------------------------------------------------------------------------------
// Reading each side (decrypted records)
// ---------------------------------------------------------------------------------------------------

async function readServer(examId: string): Promise<ExamResults> {
  const k = key();
  const [rawStudents, rawSubmissions, rawScores, rawReviews] = await Promise.all([
    api.get<ApiSchemas['StudentIdentityResponse'][]>(`/exams/${examId}/students`, { silentError: true }),
    // Scans and annotations are opt-in (issue #414): without them the move would drop every scan and marks layer.
    fetchServerSubmissions(examId, { includeScans: true, includeAnnotations: true }),
    api.get<ApiSchemas['ExerciseScoreResponse'][]>(`/exams/${examId}/scores`, { silentError: true }),
    api.get<ApiSchemas['GradingReviewResponse'][]>(`/exams/${examId}/grading-reviews`, { silentError: true }),
  ]);
  return {
    students: await Promise.all(rawStudents.map((s) => decryptStudent(mapApiToStudentRecord(s, examId), k))),
    // Server submissions carry the scan sealed and the total in plaintext: already "decrypted" shape.
    submissions: rawSubmissions,
    scores: await Promise.all(rawScores.map((s) => decryptScore(scoreFromApi(s), k))),
    reviews: await Promise.all(rawReviews.map((r) => decryptReview(reviewFromApi(r), k))),
  };
}

async function readLocal(examId: string): Promise<ExamResults> {
  const k = key();
  const students = await db.examStudents.where('examId').equals(examId).toArray();
  const submissions = await getSubmissionRows(examId, ALL_BLOB_PARTS);
  const scores = await db.exerciseScores.where('submissionId').anyOf(submissions.map((s) => s.id)).toArray();
  const reviews = await db.gradingReviews.where('submissionId').anyOf(submissions.map((s) => s.id)).toArray();
  return {
    students: await Promise.all(students.map((s) => decryptStudent(s, k))),
    submissions: await Promise.all(submissions.map((s) => decryptSubmission(s, k))),
    scores: await Promise.all(scores.map((s) => decryptScore(s, k))),
    reviews: await Promise.all(reviews.map((r) => decryptReview(r, k))),
  };
}

function assertReadable(results: ExamResults): void {
  // Never carry a record that would not open: re-sealing it would replace real data with blanks.
  const broken = [...results.students, ...results.submissions, ...results.scores, ...results.reviews].some((r) => r.decryptFailed);
  if (broken) throw new Error('Some results could not be decrypted with this account key; nothing was moved.');
}

// ---------------------------------------------------------------------------------------------------
// Writing each side
// ---------------------------------------------------------------------------------------------------

/** The moved students, each merged with this browser's row of the same student under the other pseudonym version (its empty fields filled from it, a version-1 row's raw id and base included), and those rows as read, which must go: one row per student (F08 #15). A row that does not open is never merged nor dropped. */
async function withLocalTwins(students: StudentRecord[], k: CryptoKey): Promise<{ students: StudentRecord[]; stale: StudentRecord[] }> {
  const examIds = [...new Set(students.map((s) => s.examId))];
  const moving = new Set(students.map((s) => `${s.examId}|${s.pseudonymHmac}`));
  const local = (await Promise.all(examIds.map((id) => db.examStudents.where('examId').equals(id).toArray()))).flat().filter((r) => !moving.has(`${r.examId}|${r.pseudonymHmac}`));
  const opened = await Promise.all(local.map((r) => decryptStudent(r, k)));
  const others = opened.filter((r) => !r.decryptFailed);
  if (others.length === 0) return { students, stale: [] };
  const sealedRow = new Map(opened.map((o, i) => [o, local[i]]));
  const twins = new Map<string, StudentRecord[]>();
  (await joinKeys(others)).forEach((jk, i) => twins.set(jk, [...(twins.get(jk) ?? []), others[i]]));
  const found = await Promise.all(students.map(async (s) => twins.get(await joinKey(s)) ?? []));
  // A version-1 twin holds its raw id only in the plain column: key it first so the merge carries the raw id and base.
  const donors = await Promise.all(found.map((rows) => Promise.all(rows.map(asKeyed))));
  return {
    students: students.map((s, i) => (found[i].length ? mergeStudentFields(s, donors[i]) : s)),
    stale: found.flat().map((t) => sealedRow.get(t)!),
  };
}

/** Keys of the *stale* rows still stored exactly as read; a row changed since stays (compare-and-swap, as in the re-key). */
async function unchangedKeys(stale: StudentRecord[]): Promise<[string, string][]> {
  const keys = stale.map((r): [string, string] => [r.examId, r.pseudonymHmac]);
  const now = await db.examStudents.bulkGet(keys);
  return keys.filter((_, i) => now[i] && bytesEqual(now[i].payloadCt, stale[i].payloadCt));
}

async function writeLocal(results: ExamResults): Promise<void> {
  const k = key();
  const { students: merged, stale } = await withLocalTwins(results.students, k);
  const students = await Promise.all(merged.map((s) => encryptStudent(s, k)));
  const submissions = await Promise.all(results.submissions.map((s) => encryptSubmission(s, k)));
  const scores = await Promise.all(results.scores.map((s) => encryptScore(s, k)));
  const reviews = await Promise.all(results.reviews.map((r) => encryptReview(r, k)));
  // Rows keep the server's pseudonym version; the re-key after the move keys any version-1 ones (issue #177).
  await db.transaction('rw', [db.examStudents, ...submissionTables(), db.exerciseScores, db.gradingReviews], async () => {
    await db.examStudents.bulkDelete(await unchangedKeys(stale));
    await db.examStudents.bulkPut(students);
    await putSubmissionRows(submissions);
    // Rows are identified by (submission, exercise) in both stores: keep a local row's id when one exists.
    for (const row of scores) {
      const existing = await db.exerciseScores // NOSONAR: rows are written in order inside one transaction
        .where('submissionId')
        .equals(row.submissionId)
        .and((r) => r.exerciseId === row.exerciseId)
        .first();
      await db.exerciseScores.put({ ...row, id: existing?.id ?? row.id }); // NOSONAR: rows are written in order inside one transaction
    }
    // One review per submission: keep a local row's id when one exists.
    for (const row of reviews) {
      const existing = await db.gradingReviews.where('submissionId').equals(row.submissionId).first(); // NOSONAR: rows are written in order inside one transaction
      await db.gradingReviews.put({ ...row, id: existing?.id ?? row.id }); // NOSONAR: rows are written in order inside one transaction
    }
  });
}

/** Keyed rows need a keyed server exam: its leftover rows (a kept old copy) are re-keyed first, from the server's own list. */
async function keyedForServer(examId: string, results: ExamResults): Promise<ExamResults> {
  if (!(await rekeyServerExam(examId, RESULTS_MOVE))) throw new MoveVerificationError(examId, 'pseudonym re-key');
  return {
    students: await Promise.all(results.students.map(async (s) => ({ ...s, pseudonymHmac: await joinKey(s), pseudonymVersion: 2 as const }))),
    submissions: await Promise.all(results.submissions.map(async (s) => ({ ...s, pseudonymHmac: await joinKey(s), pseudonymVersion: 2 as const }))),
    scores: results.scores,
    reviews: results.reviews,
  };
}

/** The one place results are written to the server directly (the mover and the archive import, issue #299): each writer seals one record or one submission's scores and throws on refusal, never queueing. Only the mover passes *headers* (`RESULTS_MOVE`). */
export const serverResultWriters = {
  async student(examId: string, student: StudentRecord, k: CryptoKey | null, headers?: Record<string, string>): Promise<void> {
    await api.post(`/exams/${examId}/students`, await studentServerPayload(student, k), { silentError: true, headers });
  },
  async submission(examId: string, submission: SubmissionRecord, headers?: Record<string, string>): Promise<void> {
    // A copy carries the count as stored.
    await api.post(`/exams/${examId}/submissions`, await submissionServerPayload(submission, { tilt: submission.tiltedPages ?? null }), { silentError: true, headers });
  },
  async scores(examId: string, submissionId: string, scores: ExerciseScoreRecord[], k: CryptoKey | null, headers?: Record<string, string>): Promise<void> {
    const sealed = await Promise.all(scores.map((s) => encryptScore(s, k)));
    await api.put(`/exams/${examId}/submissions/${submissionId}/scores`, { scores: sealed.map(scoreToApi) }, { silentError: true, headers });
  },
  async review(examId: string, review: GradingReviewRecord, k: CryptoKey | null, headers?: Record<string, string>): Promise<void> {
    const sealed = await encryptReview(review, k);
    await api.put(`/exams/${examId}/submissions/${review.submissionId}/grading-review`, reviewToApi(sealed), { silentError: true, headers });
  },
};

async function writeServer(examId: string, results: ExamResults): Promise<void> {
  const k = key();
  for (const student of results.students) {
    await serverResultWriters.student(examId, student, k, RESULTS_MOVE); // NOSONAR: server writes stay in foreign-key order
  }
  for (const submission of results.submissions) {
    await serverResultWriters.submission(examId, submission, RESULTS_MOVE); // NOSONAR: server writes stay in foreign-key order
  }
  const bySubmission = new Map<string, ExerciseScoreRecord[]>();
  for (const score of results.scores) {
    bySubmission.set(score.submissionId, [...(bySubmission.get(score.submissionId) ?? []), score]);
  }
  for (const [submissionId, scores] of bySubmission) {
    await serverResultWriters.scores(examId, submissionId, scores, k, RESULTS_MOVE); // NOSONAR: server writes stay in foreign-key order
  }
  for (const review of results.reviews) {
    await serverResultWriters.review(examId, review, k, RESULTS_MOVE); // NOSONAR: server writes stay in foreign-key order
  }
}

/** Every record sent must have arrived, by identity, not by count (F11): other rows could make up a count. */
async function verify(examId: string, sent: ExamResults, direction: MoveDirection): Promise<void> {
  const arrived = direction === 'to-browser' ? await readLocal(examId) : await readServer(examId);
  // Students compare on the join key: the two sides may store different pseudonym versions.
  const studentKey = (s: StudentRecord) => joinKey(s);
  const scoreKey = (s: ExerciseScoreRecord) => `${s.submissionId}:${s.exerciseId}`;
  const checks: [string, string[], string[]][] = [
    ['submissions', sent.submissions.map((s) => s.id), arrived.submissions.map((s) => s.id)],
    ['scores', sent.scores.map(scoreKey), arrived.scores.map(scoreKey)],
    ['reviews', sent.reviews.map((r) => r.submissionId), arrived.reviews.map((r) => r.submissionId)],
    ['students', await Promise.all(sent.students.map(studentKey)), await Promise.all(arrived.students.map(studentKey))],
  ];
  for (const [what, sentIds, arrivedIds] of checks) {
    const have = new Set(arrivedIds);
    if (sentIds.some((id) => !have.has(id))) throw new MoveVerificationError(examId, what);
  }
}

/** Exams whose results this move must carry. */
async function examIdsToMove(direction: MoveDirection): Promise<string[]> {
  if (direction === 'to-browser') {
    const exams = await api.get<{ id: string }[]>('/exams', { silentError: true });
    return exams.map((e) => e.id);
  }
  const ids = new Set<string>();
  (await db.examStudents.toArray()).forEach((s) => ids.add(s.examId));
  ((await db.submissions.orderBy('examId').uniqueKeys()) as string[]).forEach((id) => ids.add(id));
  return [...ids];
}

/** Courses' details, persistent students and enrolments (issue #374), moved before the exams as stored rows: same key and row-bound AAD, so nothing is re-sealed. Rows whose course is gone on the server are skipped. */
async function moveRoster(direction: MoveDirection): Promise<{ students: number; moved: MovedCourseRows }> {
  if (direction === 'to-browser') {
    const [courses, students, enrolments] = await Promise.all([rosterServerReads.courses(), rosterServerReads.students(), rosterServerReads.enrolments()]);
    const details = courses.filter((c) => c.payloadCt && c.payloadIv).map((c) => ({ id: c.id, title: '', payloadCt: c.payloadCt, payloadIv: c.payloadIv }));
    await db.transaction('rw', [db.courseDetails, db.rosterStudents, db.courseEnrolments], async () => {
      await db.courseDetails.bulkPut(details);
      await db.rosterStudents.bulkPut(students);
      await db.courseEnrolments.bulkPut(enrolments);
    });
    const missing = await Promise.all([
      rowsMissingLocally(db.courseDetails, details.map((d) => d.id)),
      rowsMissingLocally(db.rosterStudents, students.map((r) => r.id)),
      rowsMissingLocally(db.courseEnrolments, enrolments.map((e) => e.id)),
    ]);
    if (missing.some(Boolean)) throw new MoveVerificationError('roster', 'students');
    await moveGradebook(direction);
    await moveParticipation(direction);
    return { students: students.length, moved: { courseDetails: details.map((d) => d.id) } };
  }
  const [details, students, enrolments] = await Promise.all([db.courseDetails.toArray(), db.rosterStudents.toArray(), db.courseEnrolments.toArray()]);
  const live = new Set((await rosterServerReads.courses()).map((c) => c.id));
  const keptDetails = details.filter((d) => live.has(d.id));
  for (const row of keptDetails) await rosterServerWriters.courseDetails(row, RESULTS_MOVE); // NOSONAR: one row at a time keeps the server load flat
  for (const row of students) await rosterServerWriters.student(row, RESULTS_MOVE); // NOSONAR: as above
  const kept = enrolments.filter((e) => live.has(e.courseId));
  for (const row of kept) await rosterServerWriters.enrolment(row, RESULTS_MOVE); // NOSONAR: as above
  const [coursesOnServer, onServer, enrolledOnServer] = await Promise.all([rosterServerReads.courses(), rosterServerReads.students(), rosterServerReads.enrolments()]);
  const moved: MovedCourseRows = {
    courseDetails: arrivedOnServer(keptDetails, coursesOnServer, 'courses'),
    rosterStudents: arrivedOnServer(students, onServer, 'students'),
    courseEnrolments: arrivedOnServer(kept, enrolledOnServer, 'students'),
  };
  Object.assign(moved, await moveGradebook(direction, live), await moveParticipation(direction, live));
  return { students: students.length, moved };
}

/** A stored grade ready for the server, which records this app as its writer: one an agent token wrote last is sealed again as the open suggestion it is. */
async function gradeForServer(row: GradeEntryRecord): Promise<GradeEntryRecord> {
  if (!row.agentTokenAt) return row;
  const opened = await decryptGradeEntry(row, key());
  return opened.decryptFailed ? row : encryptGradeEntry(opened, key());
}

/** Grade items and grades (issue #375) as stored rows, after the students they point at; items of a course gone from the server stay behind. */
async function moveGradebook(direction: MoveDirection, liveCourses?: Set<string>): Promise<MovedCourseRows> {
  if (direction === 'to-browser') {
    const [items, entries] = await Promise.all([gradebookServerReads.items(), gradebookServerReads.entries()]);
    await db.transaction('rw', [db.gradeItems, db.gradeEntries], async () => {
      await db.gradeItems.bulkPut(items);
      await db.gradeEntries.bulkPut(entries);
    });
    const missing = await Promise.all([rowsMissingLocally(db.gradeItems, items.map((i) => i.id)), rowsMissingLocally(db.gradeEntries, entries.map((e) => e.id))]);
    if (missing.some(Boolean)) throw new MoveVerificationError('roster', 'grades');
    return {};
  }
  const [items, entries] = await Promise.all([db.gradeItems.toArray(), db.gradeEntries.toArray().then((rows) => Promise.all(rows.map(gradeForServer)))]);
  const keptItems = items.filter((i) => liveCourses?.has(i.courseId));
  const itemIds = new Set(keptItems.map((i) => i.id));
  // The server takes one grade per (item, student): a browser that stored two sends the newest.
  const { kept: keptEntries, dropped: supersededEntries } = newestPerStudent(entries.filter((e) => itemIds.has(e.itemId)));
  for (const row of keptItems) await gradebookServerWriters.item(row, RESULTS_MOVE); // NOSONAR: one row at a time keeps the server load flat
  // An older server copy of the pair under another id (kept after an earlier move) would refuse the moved grade.
  const pairs = new Map(keptEntries.map((e) => [`${e.itemId}|${e.studentId}`, e.id]));
  const replaced = (await gradebookServerReads.entries()).filter((e) => {
    const moving = pairs.get(`${e.itemId}|${e.studentId}`);
    return moving !== undefined && moving !== e.id;
  });
  const group = newTrashGroup();
  for (const row of replaced) await gradebookServerWriters.replacedEntry(row.id, group); // NOSONAR: as above
  for (const row of keptEntries) await gradebookServerWriters.entry(row, RESULTS_MOVE); // NOSONAR: as above
  const [onServer, gradedOnServer] = await Promise.all([gradebookServerReads.items(), gradebookServerReads.entries()]);
  return {
    gradeItems: arrivedOnServer(keptItems, onServer, 'grades'),
    // An older grade of a pair whose newest one arrived is superseded there, as the server keeps one per pair.
    gradeEntries: [...arrivedOnServer(keptEntries, gradedOnServer, 'grades'), ...supersededEntries.map((e) => e.id)],
  };
}

/** Participation notes (issue #389) as stored rows, after the students they point at; notes of a course gone from the server stay behind. The server's `created_at` restarts with the move, so `recordedAt` stays the reference. */
async function moveParticipation(direction: MoveDirection, liveCourses?: Set<string>): Promise<MovedCourseRows> {
  if (direction === 'to-browser') {
    const notes = await participationServerReads.notes();
    await db.participationNotes.bulkPut(notes);
    if (await rowsMissingLocally(db.participationNotes, notes.map((n) => n.id))) throw new MoveVerificationError('roster', 'participation');
    return {};
  }
  const kept = (await db.participationNotes.toArray()).filter((n) => liveCourses?.has(n.courseId));
  for (const row of kept) await participationServerWriters.note(row, RESULTS_MOVE); // NOSONAR: one row at a time keeps the server load flat
  return { participationNotes: arrivedOnServer(kept, await participationServerReads.notes(), 'participation') };
}

/** True when the move has anything to carry (decides whether the choice dialog must move at all). */
export async function hasResultsToMove(direction: MoveDirection): Promise<boolean> {
  if (direction === 'to-server') return (await localResultCount()) > 0;
  if ((await rosterServerReads.students()).length > 0 || (await gradebookServerReads.items()).length > 0) return true;
  // One request for every exam's counts instead of one submission list per exam.
  const exams = await api.get<{ student_count?: number; submission_count?: number }[]>('/exams/summaries', { silentError: true });
  return exams.some((e) => (e.student_count ?? 0) > 0 || (e.submission_count ?? 0) > 0);
}

/**
 * Moves every exam's results towards `to`'s home, verifies them, then records `to` as the account's
 * mode (compare-and-set on `from`). The source copy is left in place; `deleteOldCopy` removes it.
 * @throws MoveVerificationError or ApiError; the account's mode is unchanged then.
 */
export async function moveResults(from: StorageMode | null, to: StorageMode): Promise<MoveResult> {
  // Never interleaved with the pseudonym re-key of another tab (issue #177).
  return withPseudonymLock(() => moveUnderLock(from, to));
}

const isGone = (err: unknown) => err instanceof ApiError && err.status === 404;

/** Moves and verifies one exam's results; null when it has nothing to move: deleted meanwhile, or local results of an exam the server no longer knows. Any other failure (an expired session) aborts the move. */
async function moveExam(examId: string, direction: MoveDirection): Promise<ExamResults | null> {
  let results: ExamResults;
  try {
    results = direction === 'to-browser' ? await readServer(examId) : await readLocal(examId);
  } catch (err) {
    if (isGone(err)) return null;
    throw err;
  }
  assertReadable(results);
  if (direction === 'to-browser') {
    await writeLocal(results);
  } else {
    try {
      results = await keyedForServer(examId, results);
      await writeServer(examId, results);
    } catch (err) {
      if (isGone(err)) return null;
      throw err;
    }
  }
  await verify(examId, results, direction);
  return results;
}

async function moveUnderLock(from: StorageMode | null, to: StorageMode): Promise<MoveResult> {
  const direction = directionFor(to);
  await flushOfflineQueue();
  beginModeSwitch(from, to);
  try {
    const roster = await moveRoster(direction);
    const examIds = await examIdsToMove(direction);
    const result: MoveResult = { rosterStudents: roster.students, students: 0, submissions: 0, scores: 0, skippedExams: [], movedExams: [], movedCourseRows: roster.moved };
    moveProgressStore.set({ direction, examsDone: 0, examsTotal: examIds.length, students: 0, submissions: 0, scores: 0 });

    for (const examId of examIds) {
      const results = await moveExam(examId, direction); // NOSONAR: one exam at a time, so an interrupted move leaves whole exams and progress counts per exam
      if (!results) {
        result.skippedExams.push(examId);
        continue;
      }
      result.movedExams.push(examId);
      result.students += results.students.length;
      result.submissions += results.submissions.length;
      result.scores += results.scores.length;
      moveProgressStore.update((p) => p && {
        ...p,
        examsDone: p.examsDone + 1,
        students: result.students,
        submissions: result.submissions,
        scores: result.scores,
      });
    }

    await saveAccountStorageMode(to, from);
    applyMode(to);
    await rememberMode(to);
    // Rows that arrived at version 1 are keyed where they now live; a failure leaves them at 1, which keeps working.
    await rekeyWhereResultsLive().catch((err) => console.warn('[resultsMover] re-key after the move failed:', err));
    announceModeChange();
    return result;
  } finally {
    finishModeSwitch();
  }
}

/** Without exam results to move, whether the server still holds something of its own to delete: course data, or deleted results in its trash. An unreadable trash list counts as yes, so the choice is never skipped silently. */
export async function serverCopyLeft(direction: MoveDirection, moved: Pick<MoveResult, 'rosterStudents' | 'movedCourseRows'>): Promise<boolean> {
  if (direction !== 'to-browser') return false;
  if (moved.rosterStudents > 0 || Object.values(moved.movedCourseRows).some((ids) => ids.length > 0)) return true;
  return listServerTrashResults().then((ids) => ids.length > 0, () => true);
}

export interface OldCopyDeleted {
  students: number;
  submissions: number;
  /** Server trash entries whose results this browser's trash now keeps. */
  trashTaken: number;
  /** Entries this browser could not take over: they wait out their days on the server. */
  trashLeft: number;
}

/** Optional last step: removes the copy the move left behind. Towards the browser that is the server's student data (`POST /user/purge-server-student-data`, soft delete with a 7-day grace period) and the results in its trash, which this browser's trash takes over first for their remaining days; towards the server it is this browser's results of the exams and course rows that moved and verified. */
export async function deleteOldCopy(
  direction: MoveDirection,
  movedExams: string[],
  movedCourseRows: MovedCourseRows = {},
): Promise<OldCopyDeleted> {
  if (direction === 'to-browser') {
    const trash = await takeOverServerTrash();
    const res = await api.post<{ purged_student_identities: number; purged_submissions: number }>(
      '/user/purge-server-student-data',
      { trash_entries: trash.taken },
      { silentError: true }
    );
    return { students: res.purged_student_identities, submissions: res.purged_submissions, trashTaken: trash.taken.length, trashLeft: trash.left };
  }
  // Only exams and course rows that moved: a skipped one (its course or exam gone from the server) exists nowhere else.
  await db.transaction('rw', courseResultTables(), async () => {
    const { rosterStudents = [], ...rest } = movedCourseRows;
    await Promise.all(Object.entries(rest).map(([table, ids]) => db.table(table).bulkDelete(ids)));
    // A student that a kept row still points at stays with it.
    const kept = [...(await db.courseEnrolments.toArray()), ...(await db.gradeEntries.toArray()), ...(await db.participationNotes.toArray())];
    const stillUsed = new Set(kept.map((r) => r.studentId));
    await db.rosterStudents.bulkDelete(rosterStudents.filter((id) => !stillUsed.has(id)));
  });
  return db.transaction('rw', examResultTables(), async () => {
    const submissionIds = await db.submissions.where('examId').anyOf(movedExams).primaryKeys();
    const students = await db.examStudents.where('examId').anyOf(movedExams).delete();
    await db.exerciseScores.where('submissionId').anyOf(submissionIds).delete();
    await db.gradingReviews.where('submissionId').anyOf(submissionIds).delete();
    await deleteSubmissionRows(submissionIds as string[]);
    return { students, submissions: submissionIds.length, trashTaken: 0, trashLeft: 0 };
  });
}
