/** Imports an archive's courses, persistent students, enrolments and gradebook (issues #374, #375) before its exams, and rewrites the exams' course links and the exam students' links to the ids actually written. An id the account already holds is kept as it is; an id another account holds gets a fresh one. */
import { ApiError } from '#lib/api/client';
import type { CourseRecord, EnrolmentRecord, GradeEntryRecord, GradeItemRecord, RosterStudentRecord } from '#lib/db/schema';
import { examItemId, finalItemId } from '#lib/gradebook/itemIds';
import { gradeEntryRepository, gradeItemRepository } from '#lib/repositories/gradebookRepository';
import { courseRepository, enrolmentRepository, rosterStudentRepository } from '#lib/repositories/rosterRepository';
import { bump, type ArchiveReport } from './report';

const asList = <T>(value: unknown): T[] => (Array.isArray(value) ? (value as T[]) : []);
const taken = (err: unknown) => err instanceof ApiError && (err.status === 409 || err.status === 404);

async function importCourses(payload: Record<string, any>, key: CryptoKey, report: ArchiveReport, errors: string[]): Promise<Map<string, string>> {
  const archived = asList<CourseRecord>(payload.courses).filter((c) => c.id && !c.decryptFailed);
  const linked = asList<Record<string, any>>(payload.exams).some((e) => e.courseId ?? e.course_id);
  if (!archived.length && !linked) return new Map();
  const own = new Set((await courseRepository.getAll(key)).map((c) => c.id));
  // A link to a course this account already has stays (a single-exam archive carries no courses).
  const map = new Map<string, string>([...own].map((id) => [id, id]));
  for (const course of archived) {
    if (own.has(course.id)) {
      map.set(course.id, course.id);
      bump(report, 'courses', 'alreadyPresent');
      continue;
    }
    const record: CourseRecord = { ...course, payloadCt: undefined, payloadIv: undefined };
    try {
      await courseRepository.save(record, key, { isNew: true }); // NOSONAR: one at a time, in archive order
      map.set(course.id, course.id);
      bump(report, 'courses', 'created');
    } catch (err) {
      if (!taken(err)) {
        errors.push(`Course ${course.title}: ${(err as Error).message}`);
        bump(report, 'courses', 'failed');
        continue;
      }
      const fresh = { ...record, id: crypto.randomUUID() };
      await courseRepository.save(fresh, key, { isNew: true }); // NOSONAR: as above
      map.set(course.id, fresh.id);
      bump(report, 'courses', 'newId');
    }
  }
  return map;
}

async function importStudents(payload: Record<string, any>, key: CryptoKey, report: ArchiveReport, errors: string[]): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  const archived = asList<RosterStudentRecord>(payload.rosterStudents).filter((s) => s.id && !s.decryptFailed);
  if (!archived.length) return map;
  const own = new Set((await rosterStudentRepository.getAll(key)).map((s) => s.id));
  for (const student of archived) {
    if (own.has(student.id)) {
      map.set(student.id, student.id);
      bump(report, 'rosterStudents', 'alreadyPresent');
      continue;
    }
    const record = { ...student, payloadCt: undefined, payloadIv: undefined };
    try {
      await rosterStudentRepository.save(record, key); // NOSONAR: one at a time, in archive order
      map.set(student.id, student.id);
      bump(report, 'rosterStudents', 'created');
    } catch (err) {
      if (!taken(err)) {
        errors.push(`Course student: ${(err as Error).message}`);
        bump(report, 'rosterStudents', 'failed');
        continue;
      }
      const fresh = { ...record, id: crypto.randomUUID() };
      await rosterStudentRepository.save(fresh, key); // NOSONAR: as above
      map.set(student.id, fresh.id);
      bump(report, 'rosterStudents', 'newId');
    }
  }
  return map;
}

async function importEnrolments(payload: Record<string, any>, key: CryptoKey, courses: Map<string, string>, students: Map<string, string>, errors: string[]): Promise<void> {
  const archived = asList<EnrolmentRecord>(payload.courseEnrolments).filter((e) => e.id && !e.decryptFailed);
  if (!archived.length) return;
  const existing = await enrolmentRepository.getAll(key);
  const pairs = new Set(existing.map((e) => `${e.courseId}|${e.studentId}`));
  const ids = new Set(existing.map((e) => e.id));
  for (const enrolment of archived) {
    const courseId = courses.get(enrolment.courseId);
    const studentId = students.get(enrolment.studentId);
    if (!courseId || !studentId || pairs.has(`${courseId}|${studentId}`)) continue;
    const moved = courseId !== enrolment.courseId || studentId !== enrolment.studentId || ids.has(enrolment.id);
    const record: EnrolmentRecord = { ...enrolment, id: moved ? crypto.randomUUID() : enrolment.id, courseId, studentId, payloadCt: undefined, payloadIv: undefined };
    try {
      await enrolmentRepository.save(record, key); // NOSONAR: one at a time, in archive order
      pairs.add(`${courseId}|${studentId}`);
    } catch (err) {
      errors.push(`Course membership: ${(err as Error).message}`);
    }
  }
}

/** An exam's gradebook settings, written once the exams exist (their ids may change on import). */
export interface PendingExamItem {
  item: GradeItemRecord;
  courseId: string;
}

/** The id an archived item gets: generated items are derived from their course again, others keep theirs unless the course changed or the id is taken. */
async function itemIdFor(item: GradeItemRecord, courseId: string, taken: Set<string>): Promise<string> {
  if (item.type === 'final' && item.termId) return finalItemId(courseId, item.termId);
  return courseId !== item.courseId || taken.has(item.id) ? crypto.randomUUID() : item.id;
}

/** Grade items and grades (issue #375) onto the courses and students written; an item or grade already present is never overwritten. */
async function importGradebook(payload: Record<string, any>, key: CryptoKey, courses: Map<string, string>, students: Map<string, string>, report: ArchiveReport, errors: string[]): Promise<PendingExamItem[]> {
  const all = asList<GradeItemRecord>(payload.gradeItems).filter((i) => i.id && !i.decryptFailed);
  // Exam items carry no grades (those come from the exam), only settings keyed by the exam's id.
  const pending = all.flatMap((item) => {
    const courseId = courses.get(item.courseId);
    return item.type === 'exam' && item.examId && courseId ? [{ item, courseId }] : [];
  });
  const items = all.filter((i) => i.type !== 'exam');
  if (items.length) {
    const itemMap = await importGradeItems(items, key, courses, students, errors);
    await importGradeEntries(payload, key, itemMap, students, report, errors);
  }
  return pending;
}

/** Writes the exams' gradebook settings under the exam ids the import gave them; settings already present stay. */
export async function importExamGradeItems(pending: readonly PendingExamItem[], key: CryptoKey, examIdOf: (archived: string) => string, errors: string[]): Promise<void> {
  if (!pending.length) return;
  const ids = new Set((await gradeItemRepository.getAll(key)).map((i) => i.id));
  for (const { item, courseId } of pending) {
    const examId = examIdOf(item.examId ?? '');
    const id = await examItemId(courseId, examId); // NOSONAR: one at a time, in archive order
    if (ids.has(id)) continue;
    try {
      await gradeItemRepository.save({ ...item, id, courseId, examId, payloadCt: undefined, payloadIv: undefined }, key); // NOSONAR: as above
      ids.add(id);
    } catch (err) {
      errors.push(`Grade item: ${(err as Error).message}`);
    }
  }
}

/** An item's teams on the student ids written; members that did not arrive are dropped, and so are teams left empty. */
export function remapTeams(teams: GradeItemRecord['teams'], students: ReadonlyMap<string, string>): GradeItemRecord['teams'] {
  if (!teams) return teams;
  return teams
    .map((team) => ({ ...team, memberIds: team.memberIds.flatMap((id) => (students.has(id) ? [students.get(id)!] : [])) }))
    .filter((team) => team.memberIds.length > 0);
}

/** Writes the grade items and returns the archive's item ids mapped to the ones written. */
async function importGradeItems(items: GradeItemRecord[], key: CryptoKey, courses: Map<string, string>, students: ReadonlyMap<string, string>, errors: string[]): Promise<Map<string, string>> {
  const existing = await gradeItemRepository.getAll(key);
  const ids = new Set(existing.map((i) => i.id));
  const itemMap = new Map<string, string>();
  for (const item of items) {
    const courseId = courses.get(item.courseId);
    if (!courseId) continue;
    const id = await itemIdFor(item, courseId, ids); // NOSONAR: one at a time, in archive order
    itemMap.set(item.id, id);
    if (ids.has(id)) continue;
    try {
      await gradeItemRepository.save({ ...item, id, courseId, teams: remapTeams(item.teams, students), payloadCt: undefined, payloadIv: undefined }, key); // NOSONAR: as above
      ids.add(id);
    } catch (err) {
      errors.push(`Grade item: ${(err as Error).message}`);
      itemMap.delete(item.id);
    }
  }
  return itemMap;
}

/** Writes the grades whose item and student arrived; a pair already graded keeps its grade. */
async function importGradeEntries(payload: Record<string, any>, key: CryptoKey, itemMap: Map<string, string>, students: Map<string, string>, report: ArchiveReport, errors: string[]): Promise<void> {
  const pairs = new Set((await gradeEntryRepository.getAll(key)).map((e) => `${e.itemId}|${e.studentId}`));
  for (const entry of asList<GradeEntryRecord>(payload.gradeEntries).filter((e) => e.id && !e.decryptFailed)) {
    const itemId = itemMap.get(entry.itemId);
    const studentId = students.get(entry.studentId);
    if (!itemId || !studentId) {
      // Its item or student did not arrive, so the grade is lost: say so.
      bump(report, 'grades', 'failed');
      continue;
    }
    if (pairs.has(`${itemId}|${studentId}`)) {
      bump(report, 'grades', 'alreadyPresent');
      continue;
    }
    const moved = itemId !== entry.itemId || studentId !== entry.studentId;
    try {
      await gradeEntryRepository.save({ ...entry, id: moved ? crypto.randomUUID() : entry.id, itemId, studentId, payloadCt: undefined, payloadIv: undefined }, key); // NOSONAR: one at a time, in archive order
      pairs.add(`${itemId}|${studentId}`);
      bump(report, 'grades', moved ? 'newId' : 'created');
    } catch (err) {
      errors.push(`Grade: ${(err as Error).message}`);
      bump(report, 'grades', 'failed');
    }
  }
}

/** Writes the roster under the live key and points the payload's exams and exam students at what was written; links to courses or students that did not arrive are dropped. Returns the exams' gradebook settings for `importExamGradeItems`. */
export async function importRoster(payload: Record<string, any>, key: CryptoKey, report: ArchiveReport, errors: string[]): Promise<PendingExamItem[]> {
  const courses = await importCourses(payload, key, report, errors);
  const students = await importStudents(payload, key, report, errors);
  await importEnrolments(payload, key, courses, students, errors);
  const pendingExamItems = await importGradebook(payload, key, courses, students, report, errors);
  for (const exam of asList<Record<string, any>>(payload.exams)) {
    const link = exam.courseId ?? exam.course_id;
    delete exam.course_id;
    exam.courseId = link ? (courses.get(link) ?? null) : null;
  }
  for (const student of asList<Record<string, any>>(payload.students)) {
    if (student.rosterStudentId) student.rosterStudentId = students.get(student.rosterStudentId);
  }
  return pendingExamItems;
}
