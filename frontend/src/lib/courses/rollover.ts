/** Moving a course into the next school year (issue #374): a new course with the chosen students, the scheme and the empty seating plans, the old one archived on request, both linked through `predecessorId`; the persistent students and their history stay the same. */

import type { CourseRecord } from '#lib/db/schema';
import { courseStartYear, courseYears } from '#lib/gradebook/schemes';
import { emptySeats } from '#lib/participation/seating';
import { courseRepository, enrolmentRepository } from '#lib/repositories/rosterRepository';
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

/** The title with its last number one higher, the school year at the end of most titles (#468): "Mathe 10a 2026" → "Mathe 10a 2027", "Mathe 2025/26" → "Mathe 2026/27", "10a" → "11a"; a title without a number stays. */
export function nextTitle(title: string): string {
  const last = [...title.matchAll(/\d{4} ?[/-] ?(?:\d{4}|\d{2})(?!\d)|\d+/g)].at(-1);
  if (!last) return title;
  const text = last[0];
  const separator = / ?[/-] ?/.exec(text)?.[0];
  const bumped = separator ? nextSchoolYear(text).replace('/', separator) : String(Number(text) + 1);
  return title.slice(0, last.index) + bumped + title.slice(last.index + text.length);
}

export interface RolloverChoice {
  title: string;
  schoolYear: string;
  /** Persistent student ids to take along; they are numbered in the old course's class order. */
  studentIds: readonly string[];
  archiveOld: boolean;
}

/** What a rollover has written so far; handed back in on a retry, so the retry finishes the same course instead of creating a second one (#468). */
export interface RolloverProgress {
  /** The course a run tried to create; its id is kept so a retry never creates a second one. */
  course: CourseRecord | null;
  /** `course` is known to be stored: from then on its name, year and students are fixed. */
  stored: boolean;
  /** Students already enrolled in `course`. */
  enrolled: Set<string>;
}

export const newRolloverProgress = (): RolloverProgress => ({ course: null, stored: false, enrolled: new Set() });

/** A follow-up course of *course* that is still running, e.g. left half-filled by a run that was cancelled or reloaded. */
export const rolloverSuccessor = (courses: readonly CourseRecord[], course: Pick<CourseRecord, 'id'>): CourseRecord | undefined =>
  courses.find((c) => c.predecessorId === course.id && !c.archivedAt);

/** Progress that continues *successor*: a run enrols only the students it still misses. */
export const continueRollover = (successor: CourseRecord): RolloverProgress => ({ course: successor, stored: true, enrolled: new Set() });

/** The new course of a rollover, not stored yet. */
function followUp(course: CourseRecord, choice: RolloverChoice, id: string): CourseRecord {
  return {
    id,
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
}

/** Creates the follow-up course and enrols the chosen students in the old class order (never repository order, which would reshuffle the numbers); returns the new course. With the *progress* of a failed run it resumes: same course id, only the missing students. */
export async function applyRollover(
  course: CourseRecord,
  members: readonly CourseMember[],
  choice: RolloverChoice,
  key: CryptoKey | null,
  progress: RolloverProgress = newRolloverProgress()
): Promise<CourseRecord> {
  const resumed = progress.course;
  // Until the course is known stored, a retry takes the form as it is now, under the id already reserved.
  const next = resumed && progress.stored ? resumed : followUp(course, choice, resumed?.id ?? crypto.randomUUID());
  progress.course = next;
  if (resumed) {
    // The failed run may have reached the server before its error: create only a missing course, and count the enrolments it already stored.
    progress.stored ||= !!(await courseRepository.getById(next.id, key));
    await courseRepository.save(next, key, progress.stored ? {} : { isNew: true });
    for (const e of await enrolmentRepository.getAll(key)) if (e.courseId === next.id) progress.enrolled.add(e.studentId);
  } else await courseRepository.save(next, key, { isNew: true });
  progress.stored = true;
  const chosen = new Set(choice.studentIds);
  // Positions follow the chosen students' class order, so a resumed run numbers exactly as an uninterrupted one.
  for (const [i, member] of classOrder(members).filter((m) => chosen.has(m.student.id)).entries()) {
    if (progress.enrolled.has(member.student.id)) continue;
    await enrol(next.id, member.student, [], key, i + 1); // NOSONAR: one row at a time keeps the order
    progress.enrolled.add(member.student.id);
  }
  if (choice.archiveOld) await courseRepository.update(course, (stored) => ({ ...stored, archivedAt: new Date().toISOString() }), key);
  return next;
}

/** The members a rollover offers ticked: the active ones, in the course order. */
export function rolloverDefaults(members: readonly CourseMember[]): string[] {
  return members.filter((m) => isActive(m.enrolment)).map((m) => m.student.id);
}
