/** Moving a course into the next school year (issue #374): a new course with the chosen students, the scheme and the empty seating plans, the old one archived on request, both linked through `predecessorId`; the persistent students and their history stay the same. */

import type { CourseRecord } from '#lib/db/schema';
import { courseStartYear, courseYears } from '#lib/gradebook/schemes';
import { emptySeats } from '#lib/participation/seating';
import { courseRepository } from '#lib/repositories/rosterRepository';
import { parseSchoolYear, schoolYearLabel, schoolYearOf } from '#lib/utils/listSections';
import { classOrder, enrol, isActive, type CourseMember } from './courseRoster';

/** The school year a date falls in, as course text: "2026/27". */
export function schoolYearText(date = new Date()): string {
  return schoolYearLabel(schoolYearOf(date));
}

/** How many school years a course runs (issue #408): those of its scheme's terms, 1 without a scheme. */
export const courseSpan = (course: Pick<CourseRecord, 'gradingScheme'>): number => (course.gradingScheme ? courseYears(course.gradingScheme) : 1);

/** A course's school year as shown: "2025/26–2026/27" for a course over two years, else the typed text. */
export function courseYearsText(course: Pick<CourseRecord, 'schoolYear' | 'createdAt' | 'gradingScheme'>): string | undefined {
  const span = courseSpan(course);
  const start = span > 1 ? courseStartYear(course) : null;
  return start === null ? course.schoolYear : `${schoolYearLabel(start)}–${schoolYearLabel(start + span - 1)}`;
}

/** The school year a course is listed under: its typed one, for a course over several years the current one while it runs (clamped to its first and last). */
export function courseSectionYear(course: Pick<CourseRecord, 'schoolYear' | 'createdAt' | 'gradingScheme'>, now = new Date()): number | null {
  const span = courseSpan(course);
  const start = span > 1 ? courseStartYear(course) : parseSchoolYear(course.schoolYear);
  if (start === null) return null;
  return Math.min(Math.max(schoolYearOf(now), start), start + span - 1);
}

/** The year after "2025/26" (also "2025/2026" and "2025"); empty text gives the current school year. */
export function nextSchoolYear(year: string | undefined): string {
  const match = /^(\d{4})(?:\s*[/-]\s*(\d{2}|\d{4}))?$/.exec((year ?? '').trim());
  if (!match) return schoolYearText();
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
  /** Persistent student ids to take along; they are numbered in the old course's class order. */
  studentIds: readonly string[];
  archiveOld: boolean;
}

/** Creates the follow-up course and enrols the chosen students in the old class order (never repository order, which would reshuffle the numbers); returns the new course. */
export async function applyRollover(course: CourseRecord, members: readonly CourseMember[], choice: RolloverChoice, key: CryptoKey | null): Promise<CourseRecord> {
  const next: CourseRecord = {
    id: crypto.randomUUID(),
    title: choice.title.trim(),
    schoolYear: choice.schoolYear.trim() || undefined,
    subject: course.subject,
    grade: course.grade ? nextTitle(course.grade) : undefined,
    predecessorId: course.id,
    // The scheme (participation calculation and symbols included) and the seating plans without students (issue #389).
    gradingScheme: course.gradingScheme ? structuredClone(course.gradingScheme) : undefined,
    seatingPlans: course.seatingPlans ? emptySeats(course.seatingPlans) : undefined,
    activeSeatingPlanId: course.activeSeatingPlanId,
  };
  await courseRepository.save(next, key, { isNew: true });
  const chosen = new Set(choice.studentIds);
  let position = 0;
  for (const member of classOrder(members)) {
    if (!chosen.has(member.student.id)) continue;
    await enrol(next.id, member.student, [], key, ++position); // NOSONAR: one row at a time keeps the order
  }
  if (choice.archiveOld) await courseRepository.update(course, (stored) => ({ ...stored, archivedAt: new Date().toISOString() }), key);
  return next;
}

/** The members a rollover offers ticked: the active ones, in the course order. */
export function rolloverDefaults(members: readonly CourseMember[]): string[] {
  return members.filter((m) => isActive(m.enrolment)).map((m) => m.student.id);
}
