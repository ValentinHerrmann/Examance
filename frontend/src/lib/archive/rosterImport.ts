/** Imports an archive's courses, persistent students and enrolments (issue #374) before its exams, and rewrites the exams' course links and the exam students' links to the ids actually written. An id the account already holds is kept as it is; an id another account holds gets a fresh one. */
import { ApiError } from '#lib/api/client';
import type { CourseRecord, EnrolmentRecord, RosterStudentRecord } from '#lib/db/schema';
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

/** Writes the roster under the live key and points the payload's exams and exam students at what was written; links to courses or students that did not arrive are dropped. */
export async function importRoster(payload: Record<string, any>, key: CryptoKey, report: ArchiveReport, errors: string[]): Promise<void> {
  const courses = await importCourses(payload, key, report, errors);
  const students = await importStudents(payload, key, report, errors);
  await importEnrolments(payload, key, courses, students, errors);
  for (const exam of asList<Record<string, any>>(payload.exams)) {
    const link = exam.courseId ?? exam.course_id;
    delete exam.course_id;
    exam.courseId = link ? (courses.get(link) ?? null) : null;
  }
  for (const student of asList<Record<string, any>>(payload.students)) {
    if (student.rosterStudentId) student.rosterStudentId = students.get(student.rosterStudentId);
  }
}
