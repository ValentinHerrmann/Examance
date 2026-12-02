/** Exam-only changes of course students (issue #374, docs/dev/courses.md): a field the teacher sets on the exam's Students page for a row taken over from a course is remembered, and a course sync leaves it alone until the teacher takes the course value again. */

import type { StudentRecord } from '#lib/db/schema';
import type { TranslationKey } from '#lib/i18n/types';
import { sameExtension } from '#lib/students/timeExtension';

/** The fields a course sync writes onto an exam row, and so the ones an exam may keep for itself. */
export const SYNC_FIELDS = ['studentName', 'studentNumber', 'email', 'mebisId', 'artemisId', 'timeExtension', 'largePrint', 'classPosition'] as const;
export type SyncField = (typeof SYNC_FIELDS)[number];

/** Whether two rows hold the same value in *field* (empty and absent are equal). */
export function sameField(a: Partial<StudentRecord>, b: Partial<StudentRecord>, field: SyncField): boolean {
  if (field === 'timeExtension') return sameExtension(a.timeExtension, b.timeExtension);
  if (field === 'largePrint') return !!a.largePrint === !!b.largePrint;
  if (field === 'classPosition') return a.classPosition === b.classPosition;
  return (a[field] ?? '') === (b[field] ?? '');
}

/** *after* with the course fields that differ from *before* added to its exam-only list; rows not taken over from a course stay as they are. */
export function markOverrides(before: StudentRecord | undefined, after: StudentRecord): StudentRecord {
  if (!before || !after.rosterStudentId) return after;
  const changed = SYNC_FIELDS.filter((f) => !sameField(before, after, f));
  if (!changed.length) return after;
  const overrides = [...new Set([...(after.examOverrides ?? []), ...changed])];
  return { ...after, examOverrides: overrides };
}

/** Marks every row of *rows* against the stored row with the same pseudonym in *before*. */
export function markAllOverrides(before: readonly StudentRecord[], rows: readonly StudentRecord[]): StudentRecord[] {
  const stored = new Map(before.map((r) => [r.pseudonymHmac, r]));
  return rows.map((r) => markOverrides(stored.get(r.pseudonymHmac), r));
}

/** The label of a synced field (and of the new course link) in previews and tips. */
export const SYNC_FIELD_LABELS: Record<SyncField | 'link', TranslationKey> = {
  studentName: 'lms.students.colName',
  studentNumber: 'lms.students.colNumber',
  email: 'lms.students.colEmail',
  mebisId: 'lms.students.colMebisId',
  artemisId: 'lms.students.colArtemisId',
  timeExtension: 'lms.students.colExtension',
  largePrint: 'lms.students.colLargePrint',
  classPosition: 'grading.manual.roster.colNum',
  link: 'courses.sync.fieldLink',
};
