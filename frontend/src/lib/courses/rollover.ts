/** Moving a course into the next school year (issue #374): a new course with the chosen students, the old one archived, both linked through `predecessorId`; the persistent students and their history stay the same. */

import type { CourseRecord } from '#lib/db/schema';
import { courseRepository } from '#lib/repositories/rosterRepository';
import { enrol, isActive, type CourseMember } from './courseRoster';

/** The school year a date falls in (Bavarian school years start on 1 August): "2026/27". */
export function schoolYearOf(date = new Date()): string {
  const start = date.getMonth() >= 7 ? date.getFullYear() : date.getFullYear() - 1;
  return `${start}/${String((start + 1) % 100).padStart(2, '0')}`;
}

/** The year after "2025/26" (also "2025/2026" and "2025"); empty text gives the current school year. */
export function nextSchoolYear(year: string | undefined): string {
  const match = /^(\d{4})(?:\s*[/-]\s*(\d{2}|\d{4}))?$/.exec((year ?? '').trim());
  if (!match) return schoolYearOf();
  const start = Number(match[1]) + 1;
  const long = match[2]?.length === 4;
  return `${start}/${long ? start + 1 : String((start + 1) % 100).padStart(2, '0')}`;
}

/** The title with its first number one higher ("10a" → "11a", "Q11 Mathe" → "Q12 Mathe"); a title without a number stays. */
export function nextTitle(title: string): string {
  return title.replace(/\d+/, (n) => String(Number(n) + 1));
}

export interface RolloverChoice {
  title: string;
  schoolYear: string;
  /** Persistent student ids to take along, in the list's order. */
  studentIds: readonly string[];
  archiveOld: boolean;
}

/** Creates the follow-up course and enrols the chosen students with their order; returns the new course. */
export async function applyRollover(course: CourseRecord, members: readonly CourseMember[], choice: RolloverChoice, key: CryptoKey | null): Promise<CourseRecord> {
  const next: CourseRecord = {
    id: crypto.randomUUID(),
    title: choice.title.trim(),
    schoolYear: choice.schoolYear.trim() || undefined,
    subject: course.subject,
    grade: course.grade ? nextTitle(course.grade) : undefined,
    predecessorId: course.id,
  };
  await courseRepository.save(next, key, { isNew: true });
  const byStudent = new Map(members.map((m) => [m.student.id, m]));
  let position = 0;
  for (const id of choice.studentIds) {
    const member = byStudent.get(id);
    if (!member) continue;
    await enrol(next.id, member.student, [], key, ++position); // NOSONAR: one row at a time keeps the order
  }
  if (choice.archiveOld) await courseRepository.save({ ...course, archivedAt: new Date().toISOString() }, key);
  return next;
}

/** The members a rollover offers ticked: the active ones, in the course order. */
export function rolloverDefaults(members: readonly CourseMember[]): string[] {
  return members.filter((m) => isActive(m.enrolment)).map((m) => m.student.id);
}
