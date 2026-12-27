/** The browser's trash for hybrid results (issue #125): what a local delete removed, kept as stored (still sealed) for the grace period. The server keeps its own trash; `trashService.ts` shows both as one. */
import type { Table } from 'dexie';
import { api } from '#lib/api/client';
import { db } from '#lib/db/db';
import { ALL_BLOB_PARTS, getSubmissionRow, getSubmissionRows, putSubmissionRows } from '#lib/db/submissionRows';
import { decryptCourse, decryptGradeItem, decryptSubmission, encryptCourse, encryptGradeItem, encryptSubmission } from '#lib/db/dbEncryption';
import { withoutTeamMember } from '#lib/gradebook/teams';
import type { CourseRecord, ExerciseScoreRecord, GradeItemRecord, GradingReviewRecord, LocalTrashRecord, StudentRecord, SubmissionRecord } from '#lib/db/schema';
import { seatingWithout } from '#lib/participation/seating';
import type { RestoreResult } from './api';
import { joinKeys } from '#lib/crypto/pseudonymKey';
import { newTrashGroup, type DeleteOptions } from './group';

/** Why a browser-trash row did not come back. */
type SkipReason = 'already_exists' | 'parent_missing' | 'gone' | 'changed_since' | 'locked';

/** Mirrors the server's default RETENTION_GRACE_DAYS; the browser keeps its trash just as long. */
export const LOCAL_TRASH_DAYS = 7;
/** Days shown in delete confirmations ("you can restore it for N days"); the server's default grace period. */
export const TRASH_DAYS = LOCAL_TRASH_DAYS;
const DAY_MS = 86_400_000;

type Capture = Omit<LocalTrashRecord, 'id' | 'groupId' | 'deletedAt' | 'purgeAfter'>;

const hasTrash = () => typeof indexedDB !== 'undefined' && Boolean(db.trash);

/** Stores what a local delete is about to remove. Nothing for a permanent delete or an empty capture. */
export async function captureLocal(opts: DeleteOptions, entry: Capture): Promise<void> {
  if (opts.permanent || !hasTrash()) return;
  const rows = Object.fromEntries(
    Object.entries(entry.rows).filter(([, list]) => Array.isArray(list) && list.length > 0)
  ) as LocalTrashRecord['rows'];
  const cleared = entry.cleared?.filter(Boolean) ?? [];
  if (Object.keys(rows).length === 0 && cleared.length === 0) return;
  const now = Date.now();
  await db.trash.put({
    ...entry,
    rows,
    ...(cleared.length ? { cleared } : {}),
    id: crypto.randomUUID(),
    groupId: opts.group ?? newTrashGroup(),
    deletedAt: new Date(now).toISOString(),
    purgeAfter: new Date(now + LOCAL_TRASH_DAYS * DAY_MS).toISOString(),
  });
}

/** Stored rows (as sealed) of one submission, scan and annotations included, and its scores. */
export async function storedSubmissionRows(id: string): Promise<{
  submissions: SubmissionRecord[];
  exerciseScores: ExerciseScoreRecord[];
  gradingReviews: GradingReviewRecord[];
}> {
  const sub = await getSubmissionRow(id);
  return {
    submissions: sub ? [sub] : [],
    exerciseScores: await db.exerciseScores.where('submissionId').equals(id).toArray(),
    gradingReviews: await db.gradingReviews.where('submissionId').equals(id).toArray(),
  };
}

/** Stored rows of every result of one exam, scans and annotations included. */
export async function storedExamRows(examId: string): Promise<LocalTrashRecord['rows']> {
  const submissions = await getSubmissionRows(examId, ALL_BLOB_PARTS);
  const ids = submissions.map((s) => s.id);
  return {
    examStudents: await db.examStudents.where('examId').equals(examId).toArray(),
    submissions,
    exerciseScores: ids.length ? await db.exerciseScores.where('submissionId').anyOf(ids).toArray() : [],
    gradingReviews: ids.length ? await db.gradingReviews.where('submissionId').anyOf(ids).toArray() : [],
  };
}

/** Entries still within their grace period, newest first. */
export async function listLocalTrash(): Promise<LocalTrashRecord[]> {
  if (!hasTrash()) return [];
  const now = new Date().toISOString();
  const rows = await db.trash.where('purgeAfter').aboveOrEqual(now).toArray();
  return rows.sort((a, b) => b.deletedAt.localeCompare(a.deletedAt));
}

/** Erases entries past their grace period; runs when the workspace opens and when Trash opens. */
export async function sweepLocalTrash(): Promise<void> {
  if (!hasTrash()) return;
  await db.trash.where('purgeAfter').below(new Date().toISOString()).delete();
}

export async function purgeLocalGroup(groupId: string): Promise<void> {
  if (!hasTrash()) return;
  await db.trash.where('groupId').equals(groupId).delete();
}

function tally(result: RestoreResult, table: string): void {
  result.restored[table] = (result.restored[table] ?? 0) + 1;
}

async function restoreStudent(row: StudentRecord, result: RestoreResult): Promise<void> {
  if (await db.examStudents.get([row.examId, row.pseudonymHmac])) {
    result.skipped.push({ table: 'student_identities', id: row.pseudonymHmac, reason: 'already_exists' });
    return;
  }
  await db.examStudents.add(row);
  tally(result, 'student_identities');
}

async function restoreSubmission(row: SubmissionRecord, result: RestoreResult): Promise<void> {
  if (await db.submissions.get(row.id)) {
    result.skipped.push({ table: 'scan_submissions', id: row.id, reason: 'already_exists' });
    return;
  }
  await putSubmissionRows([row]);
  tally(result, 'scan_submissions');
}

async function restoreScore(row: ExerciseScoreRecord, result: RestoreResult): Promise<void> {
  if (!(await db.submissions.get(row.submissionId))) {
    result.skipped.push({ table: 'exercise_scores', id: row.id, reason: 'parent_missing' });
    return;
  }
  const taken = await db.exerciseScores
    .where('submissionId')
    .equals(row.submissionId)
    .and((s) => s.id === row.id || s.exerciseId === row.exerciseId)
    .count();
  if (taken > 0) {
    result.skipped.push({ table: 'exercise_scores', id: row.id, reason: 'already_exists' });
    return;
  }
  await db.exerciseScores.add(row);
  tally(result, 'exercise_scores');
}

async function restoreReview(row: GradingReviewRecord, result: RestoreResult): Promise<void> {
  if (!(await db.submissions.get(row.submissionId))) {
    result.skipped.push({ table: 'grading_reviews', id: row.id, reason: 'parent_missing' });
    return;
  }
  if ((await db.gradingReviews.where('submissionId').equals(row.submissionId).count()) > 0) {
    result.skipped.push({ table: 'grading_reviews', id: row.id, reason: 'already_exists' });
    return;
  }
  await db.gradingReviews.add(row);
  tally(result, 'grading_reviews');
}

/** The ids of the account's live courses (their titles always live on the server), or null when the server cannot say, so nothing is held back on a guess. */
async function liveCourseIds(): Promise<Set<string> | null> {
  try {
    return new Set((await api.get<{ id: string }[]>('/courses', { silentError: true })).map((c) => c.id));
  } catch {
    return null;
  }
}

/** Puts back missing course details, persistent students, enrolments, gradebook rows and participation notes (issues #374, #375, #389), never over a live row; an enrolment needs its student. */
async function restoreRoster(items: LocalTrashRecord[], result: RestoreResult): Promise<void> {
  // `ready` answers true, or why the row cannot come back now.
  const put = async <T extends { id: string }>(table: Table<T, string>, name: string, rows: T[], ready: (row: T) => Promise<true | SkipReason> = async () => true) => {
    for (const row of new Map(rows.map((r) => [r.id, r])).values()) {
      const verdict = (await table.get(row.id)) ? 'already_exists' : await ready(row); // NOSONAR: each row is checked against the live table, one at a time
      if (verdict !== true) result.skipped.push({ table: name, id: row.id, reason: verdict });
      else {
        await table.add(row); // NOSONAR: as above
        tally(result, name);
      }
    }
  };
  await put(db.courseDetails, 'courses', items.flatMap((i) => i.rows.courseDetails ?? []));
  await put(db.rosterStudents, 'roster_students', items.flatMap((i) => i.rows.rosterStudents ?? []));
  await put(db.courseEnrolments, 'course_enrolments', items.flatMap((i) => i.rows.courseEnrolments ?? []), async (row) => (await db.rosterStudents.get(row.studentId)) ? true : 'parent_missing');
  // Gradebook (issue #375): an item needs its course, a grade its item and its student, and stays one per pair.
  const itemRows = items.flatMap((i) => i.rows.gradeItems ?? []);
  const notes = items.flatMap((i) => i.rows.participationNotes ?? []);
  const courses = itemRows.length || notes.length ? await liveCourseIds() : null;
  await put(db.gradeItems, 'grade_items', itemRows, (row) => Promise.resolve(!courses || courses.has(row.courseId) ? true : 'parent_missing'));
  const entries = items.flatMap((i) => i.rows.gradeEntries ?? []);
  await put(db.gradeEntries, 'grade_entries', entries, async (row) => {
    if (!(await db.gradeItems.get(row.itemId)) || !(await db.rosterStudents.get(row.studentId))) return 'parent_missing';
    return (await db.gradeEntries.where('itemId').equals(row.itemId).and((e) => e.studentId === row.studentId).count()) === 0 ? true : 'already_exists';
  });
  // Participation notes (issue #389): a note needs its live course and its student.
  await put(db.participationNotes, 'participation_notes', notes, async (row) =>
    (!courses || courses.has(row.courseId)) && (await db.rosterStudents.get(row.studentId)) ? true : 'parent_missing'
  );
}

/** Puts a cleared grading (total and annotations, or *onlyAnnotations*) back only while it is still cleared: grading added since is never overwritten, and a scan replaced since stays. */
async function refill(row: SubmissionRecord, onlyAnnotations: boolean, key: CryptoKey | null, result: RestoreResult): Promise<void> {
  const live = await getSubmissionRow(row.id);
  if (!live) {
    result.skipped.push({ table: 'scan_submissions', id: row.id, reason: 'gone' });
    return;
  }
  const [current, before] = await Promise.all([decryptSubmission(live, key), decryptSubmission(row, key)]);
  // Unreadable now (key not loaded or damaged): the entry stays, since its sealed annotation layer exists nowhere else.
  if (current.decryptFailed || before.decryptFailed) {
    result.skipped.push({ table: 'scan_submissions', id: row.id, reason: 'locked' });
    return;
  }
  const totalChanged = !onlyAnnotations && current.totalScore !== undefined;
  if (totalChanged || live.hasAnnotations || live.annotationCt) {
    result.skipped.push({ table: 'scan_submissions', id: row.id, reason: 'changed_since' });
    return;
  }
  // Only what the clear removed comes back; the annotation bytes keep their submission-bound AAD (same id).
  const annotations = { annotationCt: row.annotationCt, annotationIv: row.annotationIv, annotationAgentAt: row.annotationAgentAt, hasAnnotations: Boolean(row.annotationCt) };
  await putSubmissionRows([await encryptSubmission({ ...current, ...(onlyAnnotations ? {} : { totalScore: before.totalScore }), ...annotations }, key)]);
  tally(result, 'scan_submissions');
}

/** Runs one table's restores together; rows of one table are independent, duplicates across entries are restored once. */
async function restoreAll<T>(rows: T[], keyOf: (row: T) => string, restore: (row: T) => Promise<void>): Promise<void> {
  const unique = [...new Map(rows.map((row) => [keyOf(row), row])).values()];
  await Promise.all(unique.map(restore));
}

/** Entries whose exam still exists (course and roster entries have none); the others are reported as `parent_missing`. */
async function withLiveExam(
  items: LocalTrashRecord[],
  examExists: (examId: string) => Promise<boolean>,
  result: RestoreResult
): Promise<LocalTrashRecord[]> {
  const examIds = [...new Set(items.flatMap((item) => (item.examId ? [item.examId] : [])))];
  const exists = await Promise.all(examIds.map(examExists));
  const live = new Map(examIds.map((id, i) => [id, exists[i]]));
  return items.filter((item) => {
    if (!item.examId || live.get(item.examId)) return true;
    result.skipped.push({ table: 'exams', id: item.examId, reason: 'parent_missing' });
    return false;
  });
}

/** Restores one group's local entries into `result`: missing rows only, parents first; restored entries leave the trash, skipped ones stay. */
async function restoreGroupInto(
  result: RestoreResult,
  groupId: string,
  key: CryptoKey | null,
  examExists: (examId: string) => Promise<boolean>
): Promise<void> {
  const items = await db.trash.where('groupId').equals(groupId).toArray();
  const usable = await withLiveExam(items, examExists, result);
  // Tables one after another, so a score finds its submission and a submission its student.
  const students = usable.flatMap((item) => item.rows.examStudents ?? []);
  await restoreAll(students, (row) => `${row.examId}|${row.pseudonymHmac}`, (row) => restoreStudent(row, result));
  const submissions = usable.flatMap((item) => item.rows.submissions ?? []);
  await restoreAll(submissions, (row) => row.id, (row) => restoreSubmission(row, result));
  const scores = usable.flatMap((item) => item.rows.exerciseScores ?? []);
  await restoreAll(scores, (row) => `${row.submissionId}|${row.exerciseId}`, (row) => restoreScore(row, result));
  const reviews = usable.flatMap((item) => item.rows.gradingReviews ?? []);
  await restoreAll(reviews, (row) => row.submissionId, (row) => restoreReview(row, result));
  const cleared = usable.flatMap((item) => (item.cleared ?? []).map((row) => ({ row, onlyAnnotations: item.kind === 'annotations' })));
  await restoreAll(cleared, ({ row }) => row.id, ({ row, onlyAnnotations }) => refill(row, onlyAnnotations, key, result));
  await restoreRoster(usable, result);
  await settleEntries(usable, result.skipped);
}

/** Skip reasons that may clear later (the parent can still come back from another entry, the key can still be loaded): their rows stay in the trash. */
const STAYS_IN_TRASH = new Set<SkipReason>(['parent_missing', 'gone', 'locked']);

/** Removes the restored entries; an entry with rows that may still come back stays until its grace period ends, holding only those rows (issues #281, #475). */
async function settleEntries(items: LocalTrashRecord[], skipped: RestoreResult['skipped']): Promise<void> {
  const waiting = new Set(skipped.filter((s) => STAYS_IN_TRASH.has(s.reason as SkipReason)).map((s) => `${s.table}|${s.id}`));
  const keep = <T extends { id: string }>(table: string, list: T[] | undefined) => (list ?? []).filter((row) => waiting.has(`${table}|${row.id}`));
  const done: string[] = [];
  for (const item of items) {
    const rows: LocalTrashRecord['rows'] = {
      exerciseScores: keep('exercise_scores', item.rows.exerciseScores),
      gradingReviews: keep('grading_reviews', item.rows.gradingReviews),
      courseEnrolments: keep('course_enrolments', item.rows.courseEnrolments),
      gradeItems: keep('grade_items', item.rows.gradeItems),
      gradeEntries: keep('grade_entries', item.rows.gradeEntries),
      participationNotes: keep('participation_notes', item.rows.participationNotes),
    };
    const left = Object.fromEntries(Object.entries(rows).filter(([, list]) => list.length > 0)) as LocalTrashRecord['rows'];
    const cleared = keep('scan_submissions', item.cleared);
    if (Object.keys(left).length === 0 && cleared.length === 0) done.push(item.id);
    else await db.trash.put({ ...item, rows: left, cleared }); // NOSONAR: one kept entry at a time
  }
  await db.trash.bulkDelete(done);
}

/** Restores one group's local entries: missing rows only, parents first; a throwing `examExists` aborts before anything leaves the trash. */
export async function restoreLocalGroup(
  groupId: string,
  key: CryptoKey | null,
  examExists: (examId: string) => Promise<boolean>
): Promise<RestoreResult> {
  const result: RestoreResult = { restored: {}, skipped: [] };
  if (hasTrash()) await restoreGroupInto(result, groupId, key, examExists);
  return result;
}

const submissionsIn = (item: LocalTrashRecord) => [...(item.rows.submissions ?? []), ...(item.cleared ?? [])];

/** Ids of the student's papers that trash entries still know: a deleted paper's row, or the label of an entry holding only its scores. */
async function trashedPapersOf(items: LocalTrashRecord[], target: string): Promise<string[]> {
  const subs = items.flatMap(submissionsIn);
  // An entry's label pseudonym is the stored row's; its version is not kept, so it is compared in both forms.
  const labels = items.filter((item) => item.submissionId && item.pseudonymHmac);
  const keyed = await joinKeys(labels.map((item) => ({ examId: item.examId!, pseudonymHmac: item.pseudonymHmac!, pseudonymVersion: 1 as const })));
  const subKeys = await joinKeys(subs);
  return [
    ...subs.filter((_, i) => subKeys[i] === target).map((s) => s.id),
    ...labels.filter((item, i) => item.pseudonymHmac === target || keyed[i] === target).map((item) => item.submissionId!),
  ];
}

/** Drops one student's rows from one trash entry; deletes the entry when nothing is left. */
async function purgeStudentFromItem(item: LocalTrashRecord, target: string, erasedSubs: ReadonlySet<string>): Promise<void> {
  const students = item.rows.examStudents ?? [];
  const studentKeys = await joinKeys(students);
  const mentioned = [...submissionsIn(item).map((s) => s.id), ...(item.rows.exerciseScores ?? []).map((s) => s.submissionId), ...(item.rows.gradingReviews ?? []).map((r) => r.submissionId)];
  if (!mentioned.some((id) => erasedSubs.has(id)) && !studentKeys.includes(target)) return;
  const rows: LocalTrashRecord['rows'] = {
    examStudents: students.filter((_, i) => studentKeys[i] !== target),
    submissions: (item.rows.submissions ?? []).filter((s) => !erasedSubs.has(s.id)),
    exerciseScores: (item.rows.exerciseScores ?? []).filter((s) => !erasedSubs.has(s.submissionId)),
    gradingReviews: (item.rows.gradingReviews ?? []).filter((s) => !erasedSubs.has(s.submissionId)),
  };
  const cleared = (item.cleared ?? []).filter((s) => !erasedSubs.has(s.id));
  const left = Object.values(rows).some((list) => list && list.length > 0) || cleared.length > 0;
  if (left) await db.trash.put({ ...item, rows, cleared });
  else await db.trash.delete(item.id);
}

/** True when a trash entry's roster rows mention the student. */
function holdsStudent(rows: LocalTrashRecord['rows'], studentId: string): boolean {
  return (
    (rows.rosterStudents ?? []).some((s) => s.id === studentId) ||
    (rows.courseEnrolments ?? []).some((e) => e.studentId === studentId) ||
    (rows.gradeEntries ?? []).some((g) => g.studentId === studentId) ||
    (rows.participationNotes ?? []).some((n) => n.studentId === studentId)
  );
}

/** GDPR erasure: drops one persistent student with their enrolments, grades, notes, team places and seats from this browser's trash (issues #374, #389). */
export async function purgeLocalRosterStudent(studentId: string, key: CryptoKey): Promise<void> {
  if (!hasTrash()) return;
  for (const item of await db.trash.toArray()) {
    const gradeItems = await teamsWithout(item.rows.gradeItems, studentId, key); // NOSONAR: one trash item at a time
    const courseDetails = await seatsWithout(item.rows.courseDetails, studentId, key); // NOSONAR: as above
    if (!gradeItems && !courseDetails && !holdsStudent(item.rows, studentId)) continue;
    const rows = {
      ...item.rows,
      ...(gradeItems ? { gradeItems } : {}),
      ...(courseDetails ? { courseDetails } : {}),
      rosterStudents: (item.rows.rosterStudents ?? []).filter((s) => s.id !== studentId),
      courseEnrolments: (item.rows.courseEnrolments ?? []).filter((e) => e.studentId !== studentId),
      gradeEntries: (item.rows.gradeEntries ?? []).filter((g) => g.studentId !== studentId),
      participationNotes: (item.rows.participationNotes ?? []).filter((n) => n.studentId !== studentId),
    };
    const left = Object.values(rows).some((list) => list && list.length > 0) || (item.cleared?.length ?? 0) > 0;
    if (left) await db.trash.put({ ...item, rows }); // NOSONAR: one trash item at a time
    else await db.trash.delete(item.id); // NOSONAR: as above
  }
}

/** Trashed (sealed) course details with the student dropped from every seating plan, or null when no seat held them; a row that does not open stays as it is. */
async function seatsWithout(rows: CourseRecord[] | undefined, studentId: string, key: CryptoKey): Promise<CourseRecord[] | null> {
  if (!rows?.length) return null;
  let changed = false;
  const next = await Promise.all(
    rows.map(async (row) => {
      const course = await decryptCourse(row, key);
      if (course.decryptFailed) return row;
      const seating = seatingWithout(course, new Set([studentId]));
      if (JSON.stringify(seating) === JSON.stringify({ seatingPlans: course.seatingPlans, seatNames: course.seatNames })) return row;
      changed = true;
      return encryptCourse({ ...course, ...seating }, key);
    })
  );
  return changed ? next : null;
}

/** Trashed (sealed) grade items with the student dropped from their teams, or null when no team held them. */
async function teamsWithout(rows: GradeItemRecord[] | undefined, studentId: string, key: CryptoKey): Promise<GradeItemRecord[] | null> {
  if (!rows?.length) return null;
  let changed = false;
  const next = await Promise.all(
    rows.map(async (row) => {
      const stripped = withoutTeamMember(await decryptGradeItem(row, key), studentId);
      if (!stripped) return row;
      changed = true;
      return encryptGradeItem(stripped, key);
    })
  );
  return changed ? next : null;
}

/** GDPR erasure: drops every row of one student (compared by join key; *submissionIds* are their live papers) from this browser's trash. */
export async function purgeLocalStudent(examId: string, target: string, submissionIds: readonly string[] = []): Promise<void> {
  if (!hasTrash()) return;
  // A deleted exercise keeps everyone's scores under no exam.
  const items = (await db.trash.toArray()).filter((item) => item.examId === examId || (!item.examId && item.rows.exerciseScores?.length));
  const papers = new Set([...submissionIds, ...(await trashedPapersOf(items, target))]);
  await Promise.all(items.map((item) => purgeStudentFromItem(item, target, papers)));
}
