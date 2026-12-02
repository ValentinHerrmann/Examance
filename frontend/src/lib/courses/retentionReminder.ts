/** Students who no longer belong to an active course (issue #374): after the account's reminder time (`roster_reminder_months`, default 24) the Courses page offers to delete them. Nothing is deleted automatically. */

import type { CourseRecord, EnrolmentRecord, RosterStudentRecord } from '#lib/db/schema';
import { isActive, today } from './courseRoster';

export const DEFAULT_REMINDER_MONTHS = 24;

/** The last day a student was in a course: a leaving date, the archiving of the course, or (still enrolled in a live course) today. */
function lastActive(enrolment: EnrolmentRecord, course: CourseRecord | undefined, on: string): string | null {
  if (!course) return enrolment.leftOn ?? null;
  const archived = course.archivedAt ? course.archivedAt.slice(0, 10) : null;
  if (isActive(enrolment, on) && !archived) return on;
  const ends = [enrolment.leftOn, archived].filter((d): d is string => !!d);
  return ends.reduce<string | null>((a, b) => (a === null || b < a ? b : a), null);
}

/** Months between two ISO dates, counting whole months only. */
function monthsBetween(from: string, to: string): number {
  const [fy, fm, fd] = from.split('-').map(Number);
  const [ty, tm, td] = to.split('-').map(Number);
  return (ty - fy) * 12 + (tm - fm) - (td < fd ? 1 : 0);
}

/** Students whose last course ended more than *months* ago (students in no course at all count from their last change). */
export function formerStudents(
  students: readonly RosterStudentRecord[],
  enrolments: readonly EnrolmentRecord[],
  courses: readonly CourseRecord[],
  months: number | null | undefined,
  on = today()
): RosterStudentRecord[] {
  const limit = months ?? DEFAULT_REMINDER_MONTHS;
  const courseById = new Map(courses.map((c) => [c.id, c]));
  return students.filter((student) => {
    if (student.decryptFailed) return false;
    const dates = enrolments
      .filter((e) => e.studentId === student.id)
      .map((e) => lastActive(e, courseById.get(e.courseId), on))
      .filter((d): d is string => !!d);
    const last = dates.reduce<string | undefined>((a, b) => (a === undefined || b > a ? b : a), undefined) ?? student.updatedAt?.slice(0, 10);
    return !!last && last < on && monthsBetween(last, on) >= limit;
  });
}
