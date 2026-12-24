/** Imports an archive's courses, persistent students, enrolments, gradebook and participation notes (issues #374, #375, #389) before its exams, and rewrites the exams' course links and the exam students' links to the ids actually written. An id the account already holds is kept as it is; an id another account holds gets a fresh one. */
import { ApiError } from '#lib/api/client';
import { COURSE_CODEC, GRADE_ENTRY_CODEC, GRADE_ITEM_CODEC } from '#lib/crypto/recordCodec';
import { errorText } from '#lib/utils/errorText';
import type { CourseRecord, EnrolmentRecord, GradeEntryRecord, GradeItemRecord, ParticipationNoteRecord, RosterStudentRecord } from '#lib/db/schema';
import { examItemId, finalItemId } from '#lib/gradebook/itemIds';
import { gradeEntryRepository, gradeItemRepository } from '#lib/repositories/gradebookRepository';
import { participationNoteRepository } from '#lib/repositories/participationRepository';
import { remapSeating } from '#lib/participation/seating';
import { courseRepository, enrolmentRepository, rosterStudentRepository } from '#lib/repositories/rosterRepository';
import { bump, type ArchiveReport } from './report';
import { asList, type ArchivePayload } from './format';

/** The fields of archived exams and exam students this import rewrites. */
type CourseLinked = { courseId?: string | null; course_id?: string | null };
type RosterLinked = { rosterStudentId?: string };

const taken = (err: unknown) => err instanceof ApiError && (err.status === 409 || err.status === 404);

/** The archive's course ids mapped to the ones written, the courses this import created (their seats still name the archive's student ids), and the ones the account already had, as stored here and as archived. */
interface ImportedCourses {
  map: Map<string, string>;
  created: CourseRecord[];
  present: { stored: CourseRecord; archived: CourseRecord }[];
}

async function importCourses(payload: ArchivePayload, key: CryptoKey, report: ArchiveReport, errors: string[]): Promise<ImportedCourses> {
  const archived = asList<CourseRecord>(payload.courses).filter((c) => c.id && !c.decryptFailed);
  const linked = asList<CourseLinked>(payload.exams).some((e) => e.courseId ?? e.course_id);
  const created: CourseRecord[] = [];
  const present: ImportedCourses['present'] = [];
  if (!archived.length && !linked) return { map: new Map(), created, present };
  const own = new Map((await courseRepository.getAll(key)).map((c) => [c.id, c]));
  // A link to a course this account already has stays (a single-exam archive carries no courses).
  const map = new Map<string, string>([...own.keys()].map((id) => [id, id]));
  for (const course of archived) {
    const stored = own.get(course.id);
    if (stored) {
      map.set(course.id, course.id);
      present.push({ stored, archived: course });
      continue;
    }
    const record: CourseRecord = { ...course, payloadCt: undefined, payloadIv: undefined };
    try {
      await courseRepository.save(record, key, { isNew: true }); // NOSONAR: one at a time, in archive order
      map.set(course.id, course.id);
      created.push(record);
      bump(report, 'courses', 'created');
    } catch (err) {
      if (!taken(err)) {
        errors.push(`Course ${course.title}: ${errorText(err)}`);
        bump(report, 'courses', 'failed');
        continue;
      }
      const fresh = { ...record, id: crypto.randomUUID() };
      try {
        await courseRepository.save(fresh, key, { isNew: true }); // NOSONAR: as above
      } catch (retryErr) {
        errors.push(`Course ${course.title}: ${errorText(retryErr)}`);
        bump(report, 'courses', 'failed');
        continue;
      }
      map.set(course.id, fresh.id);
      created.push(fresh);
      bump(report, 'courses', 'newId');
    }
  }
  return { map, created, present };
}

type Details = Partial<Record<keyof CourseRecord, unknown>>;
const unset = (value: unknown) => value === undefined || value === null || value === '';

/** The archived details *stored* lacks. An emptied list counts as present, and the active plan comes only with its plans. */
function missingDetails(stored: Details, archived: Details): Partial<CourseRecord> {
  const fields = COURSE_CODEC.sealed.filter((f) => unset(stored[f]) && !unset(archived[f]) && (f !== 'activeSeatingPlanId' || unset(stored.seatingPlans)));
  return Object.fromEntries(fields.map((f) => [f, archived[f]]));
}

/** Fills the details of courses the account already had: in hybrid mode the server knows only their titles, so after the browser data was cleared the backup holds the only copy, also when the account keeps results on the server since. A detail that is here stays as it is. */
async function completeCourses({ present }: ImportedCourses, students: ReadonlyMap<string, string>, key: CryptoKey, report: ArchiveReport, errors: string[]): Promise<void> {
  for (const { stored, archived } of present) {
    const details: Details = { ...archived, ...remapSeating(archived, students) };
    try {
      if (stored.decryptFailed) throw new Error('the stored details could not be opened');
      const own: Details = stored;
      if (Object.keys(missingDetails(own, details)).length) {
        await courseRepository.update(stored, (now) => ({ ...now, ...missingDetails(now, details) }), key); // NOSONAR: one at a time, in archive order
        bump(report, 'courses', 'completed');
      } else {
        const differs = COURSE_CODEC.sealed.some((f) => !unset(details[f]) && JSON.stringify(details[f]) !== JSON.stringify(own[f]));
        bump(report, 'courses', differs ? 'keptExisting' : 'alreadyPresent');
      }
    } catch (err) {
      errors.push(`Course ${archived.title}: ${errorText(err)}`);
      bump(report, 'courses', 'failed');
    }
  }
}

/** Points the seating plans of the courses this import created at the student ids written (courses are written before the students); seats of students that did not arrive are dropped. */
async function remapCourseSeats(created: readonly CourseRecord[], students: ReadonlyMap<string, string>, key: CryptoKey, errors: string[]): Promise<void> {
  for (const course of created) {
    if (!course.seatingPlans?.length && !course.seatNames) continue;
    const seating = remapSeating(course, students);
    if (JSON.stringify(seating) === JSON.stringify({ seatingPlans: course.seatingPlans, seatNames: course.seatNames })) continue;
    try {
      // The course was just created from this record, so nothing newer can be lost.
      await courseRepository.save({ ...course, ...seating }, key); // NOSONAR: one at a time, in archive order
    } catch (err) {
      errors.push(`Seating plan of ${course.title}: ${errorText(err)}`);
    }
  }
}

/** Participation notes (issue #389) onto the courses and students written; a note already present is never overwritten, and an id another account holds gets a fresh one. */
async function importParticipationNotes(payload: ArchivePayload, key: CryptoKey, courses: Map<string, string>, students: Map<string, string>, report: ArchiveReport, errors: string[]): Promise<void> {
  const archived = asList<ParticipationNoteRecord>(payload.participationNotes).filter((n) => n.id && !n.decryptFailed);
  if (!archived.length) return;
  const ids = new Set((await participationNoteRepository.getAll(key)).map((n) => n.id));
  for (const note of archived) {
    const courseId = courses.get(note.courseId);
    const studentId = students.get(note.studentId);
    if (!courseId || !studentId) {
      // Its course or student did not arrive, so the note is lost: say so.
      bump(report, 'participationNotes', 'failed');
      continue;
    }
    if (ids.has(note.id)) {
      bump(report, 'participationNotes', 'alreadyPresent');
      continue;
    }
    const moved = courseId !== note.courseId || studentId !== note.studentId;
    const record: ParticipationNoteRecord = { ...note, id: moved ? crypto.randomUUID() : note.id, courseId, studentId, createdAt: undefined, updatedAt: undefined, payloadCt: undefined, payloadIv: undefined };
    try {
      await saveImportedNote(record, key, moved, report); // NOSONAR: one at a time, in archive order
      ids.add(record.id);
    } catch (err) {
      errors.push(`Participation entry: ${errorText(err)}`);
      bump(report, 'participationNotes', 'failed');
    }
  }
}

/** Writes one imported note; an id another account holds is retried under a fresh one. */
async function saveImportedNote(record: ParticipationNoteRecord, key: CryptoKey, moved: boolean, report: ArchiveReport): Promise<void> {
  try {
    await participationNoteRepository.save(record, key);
    bump(report, 'participationNotes', moved ? 'newId' : 'created');
  } catch (err) {
    if (!taken(err)) throw err;
    await participationNoteRepository.save({ ...record, id: crypto.randomUUID() }, key);
    bump(report, 'participationNotes', 'newId');
  }
}

async function importStudents(payload: ArchivePayload, key: CryptoKey, report: ArchiveReport, errors: string[]): Promise<Map<string, string>> {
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
        errors.push(`Course student: ${errorText(err)}`);
        bump(report, 'rosterStudents', 'failed');
        continue;
      }
      const fresh = { ...record, id: crypto.randomUUID() };
      try {
        await rosterStudentRepository.save(fresh, key); // NOSONAR: as above
      } catch (retryErr) {
        errors.push(`Course student: ${errorText(retryErr)}`);
        bump(report, 'rosterStudents', 'failed');
        continue;
      }
      map.set(student.id, fresh.id);
      bump(report, 'rosterStudents', 'newId');
    }
  }
  return map;
}

async function importEnrolments(payload: ArchivePayload, key: CryptoKey, courses: Map<string, string>, students: Map<string, string>, report: ArchiveReport, errors: string[]): Promise<void> {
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
      bump(report, 'enrolments', moved ? 'newId' : 'created');
    } catch (err) {
      errors.push(`Course membership: ${errorText(err)}`);
      bump(report, 'enrolments', 'failed');
    }
  }
}

/** An exam's gradebook settings, written once the exams exist (their ids may change on import). */
export interface PendingExamItem {
  item: GradeItemRecord;
  courseId: string;
}

/** The id an archived item gets: generated items are derived from their course again, others keep theirs unless the course changed or an item of another course has the id (`taken`: item id to course). */
async function itemIdFor(item: GradeItemRecord, courseId: string, taken: ReadonlyMap<string, string>): Promise<string> {
  if (item.type === 'final' && item.termId) return finalItemId(courseId, item.termId);
  return courseId !== item.courseId || (taken.get(item.id) ?? courseId) !== courseId ? crypto.randomUUID() : item.id;
}

/** How a row that is already here counts: the same content, or another one that stays. */
const presentAs = (same: boolean) => (same ? 'alreadyPresent' : 'keptExisting');
const sameFields = <T extends object>(fields: readonly (keyof T)[], a: T, b: T) => fields.every((f) => JSON.stringify(a[f] ?? null) === JSON.stringify(b[f] ?? null));

/** Whether two grade items hold the same settings; empty teams and picks count as none, since the import drops them. */
function sameItem(stored: GradeItemRecord, archived: GradeItemRecord): boolean {
  const tidy = (i: GradeItemRecord): GradeItemRecord => ({ ...i, teams: i.teams?.filter((team) => team.memberIds.length), examRowPicks: remapRowPicks(i.examRowPicks, null, (pick) => pick) });
  return sameFields(GRADE_ITEM_CODEC.sealed, tidy(stored), tidy(archived));
}

/** Grade items and grades (issue #375) onto the courses and students written; an item or grade already present is never overwritten. */
async function importGradebook(payload: ArchivePayload, key: CryptoKey, courses: Map<string, string>, students: Map<string, string>, report: ArchiveReport, errors: string[]): Promise<PendingExamItem[]> {
  const all = asList<GradeItemRecord>(payload.gradeItems).filter((i) => i.id && !i.decryptFailed);
  // Exam items carry no grades (those come from the exam), only settings keyed by the exam's id.
  const pending = all.flatMap((item) => {
    const courseId = courses.get(item.courseId);
    return item.type === 'exam' && item.examId && courseId ? [{ item: { ...item, examRowPicks: remapRowPicks(item.examRowPicks, students, (pick) => pick) }, courseId }] : [];
  });
  const items = all.filter((i) => i.type !== 'exam');
  if (items.length) {
    const itemMap = await importGradeItems(items, key, courses, students, report, errors);
    await importGradeEntries(payload, key, itemMap, students, report, errors);
  }
  return pending;
}

/** Writes the exams' gradebook settings under the exam ids the import gave them; settings already present stay. `pickOf` gives a picked exam row's pseudonym as written (the import re-keys them), undefined when that row did not arrive. */
export async function importExamGradeItems(pending: readonly PendingExamItem[], key: CryptoKey, examIdOf: (archived: string) => string, pickOf: (archivedExamId: string, pseudonym: string) => string | undefined, report: ArchiveReport, errors: string[]): Promise<void> {
  if (!pending.length) return;
  const existing = new Map((await gradeItemRepository.getAll(key)).map((i) => [i.id, i]));
  for (const { item, courseId } of pending) {
    const examId = examIdOf(item.examId ?? '');
    const id = await examItemId(courseId, examId); // NOSONAR: one at a time, in archive order
    const examRowPicks = remapRowPicks(item.examRowPicks, null, (pick) => pickOf(item.examId ?? '', pick));
    const record: GradeItemRecord = { ...item, id, courseId, examId, examRowPicks, payloadCt: undefined, payloadIv: undefined };
    const stored = existing.get(id);
    if (stored) {
      bump(report, 'gradeColumns', presentAs(sameItem(stored, record)));
      continue;
    }
    try {
      await gradeItemRepository.save(record, key); // NOSONAR: as above
      existing.set(id, record);
      bump(report, 'gradeColumns', id === item.id ? 'created' : 'newId');
    } catch (err) {
      errors.push(`Grade item: ${errorText(err)}`);
      bump(report, 'gradeColumns', 'failed');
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

/** An exam item's row picks on the student ids written (`students`, null keeps the keys) and the rows' pseudonyms as written (`valueOf`); a pick whose student or row did not arrive is dropped. */
export function remapRowPicks(picks: GradeItemRecord['examRowPicks'], students: ReadonlyMap<string, string> | null, valueOf: (pseudonym: string) => string | undefined): GradeItemRecord['examRowPicks'] {
  if (!picks) return picks;
  const out = Object.fromEntries(Object.entries(picks).flatMap(([studentId, pick]) => {
    const sid = students ? students.get(studentId) : studentId;
    const value = valueOf(pick);
    return sid && value ? [[sid, value]] : [];
  }));
  return Object.keys(out).length ? out : undefined;
}

/** Writes the grade items and returns the archive's item ids mapped to the ones written. */
async function importGradeItems(items: GradeItemRecord[], key: CryptoKey, courses: Map<string, string>, students: ReadonlyMap<string, string>, report: ArchiveReport, errors: string[]): Promise<Map<string, string>> {
  const existing = new Map((await gradeItemRepository.getAll(key)).map((i) => [i.id, i]));
  const ids = new Map([...existing.values()].map((i) => [i.id, i.courseId]));
  const itemMap = new Map<string, string>();
  for (const item of items) {
    const courseId = courses.get(item.courseId);
    if (!courseId) {
      bump(report, 'gradeColumns', 'failed');
      continue;
    }
    const id = await itemIdFor(item, courseId, ids); // NOSONAR: one at a time, in archive order
    itemMap.set(item.id, id);
    const record: GradeItemRecord = { ...item, id, courseId, teams: remapTeams(item.teams, students), payloadCt: undefined, payloadIv: undefined };
    const stored = existing.get(id);
    if (stored) {
      bump(report, 'gradeColumns', presentAs(sameItem(stored, record)));
      continue;
    }
    try {
      await gradeItemRepository.save(record, key); // NOSONAR: as above
      ids.set(id, courseId);
      existing.set(id, record);
      bump(report, 'gradeColumns', id === item.id ? 'created' : 'newId');
    } catch (err) {
      errors.push(`Grade item: ${errorText(err)}`);
      bump(report, 'gradeColumns', 'failed');
      itemMap.delete(item.id);
    }
  }
  return itemMap;
}

/** Writes the grades whose item and student arrived; a pair already graded keeps its grade. */
async function importGradeEntries(payload: ArchivePayload, key: CryptoKey, itemMap: Map<string, string>, students: Map<string, string>, report: ArchiveReport, errors: string[]): Promise<void> {
  const pairs = new Map((await gradeEntryRepository.getAll(key)).map((e) => [`${e.itemId}|${e.studentId}`, e]));
  for (const entry of asList<GradeEntryRecord>(payload.gradeEntries).filter((e) => e.id && !e.decryptFailed)) {
    const itemId = itemMap.get(entry.itemId);
    const studentId = students.get(entry.studentId);
    if (!itemId || !studentId) {
      // Its item or student did not arrive, so the grade is lost: say so.
      bump(report, 'grades', 'failed');
      continue;
    }
    const stored = pairs.get(`${itemId}|${studentId}`);
    if (stored) {
      bump(report, 'grades', presentAs(sameFields(GRADE_ENTRY_CODEC.sealed, stored, entry)));
      continue;
    }
    const moved = itemId !== entry.itemId || studentId !== entry.studentId;
    try {
      await gradeEntryRepository.save({ ...entry, id: moved ? crypto.randomUUID() : entry.id, itemId, studentId, payloadCt: undefined, payloadIv: undefined }, key); // NOSONAR: one at a time, in archive order
      pairs.set(`${itemId}|${studentId}`, entry);
      bump(report, 'grades', moved ? 'newId' : 'created');
    } catch (err) {
      errors.push(`Grade: ${errorText(err)}`);
      bump(report, 'grades', 'failed');
    }
  }
}

/** Writes the roster under the live key and points the payload's exams and exam students at what was written; links to courses or students that did not arrive are dropped. Returns the exams' gradebook settings for `importExamGradeItems`. */
export async function importRoster(payload: ArchivePayload, key: CryptoKey, report: ArchiveReport, errors: string[]): Promise<PendingExamItem[]> {
  const imported = await importCourses(payload, key, report, errors);
  const { map: courses, created } = imported;
  const students = await importStudents(payload, key, report, errors);
  await remapCourseSeats(created, students, key, errors);
  await completeCourses(imported, students, key, report, errors);
  await importEnrolments(payload, key, courses, students, report, errors);
  const pendingExamItems = await importGradebook(payload, key, courses, students, report, errors);
  await importParticipationNotes(payload, key, courses, students, report, errors);
  for (const exam of asList<CourseLinked>(payload.exams)) {
    const link = exam.courseId ?? exam.course_id;
    delete exam.course_id;
    exam.courseId = link ? (courses.get(link) ?? null) : null;
  }
  for (const student of asList<RosterLinked>(payload.students)) {
    if (student.rosterStudentId) student.rosterStudentId = students.get(student.rosterStudentId);
  }
  return pendingExamItems;
}
