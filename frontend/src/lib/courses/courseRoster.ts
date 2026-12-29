/** A course's students (issue #374, docs/dev/courses.md): members joined from enrolments and persistent students, shown and edited as class-list rows so the exam's class-list tools (`students/classList.ts`: import plan, numbering, edit warnings, the edit and import dialogs) work on a course unchanged. Every course roster write goes through this module. */

import type { CourseRecord, EnrolmentRecord, RosterStudentRecord, StudentRecord } from '#lib/db/schema';
import type { Contact } from '#lib/lms/contacts';
import { courseRepository, enrolmentRepository, rosterStudentRepository } from '#lib/repositories/rosterRepository';
import { EDITABLE_FIELDS, nextClassPosition, planImport, type ImportPlan } from '#lib/students/classList';
import { compareText } from '#lib/utils/listSort';
import { randomCode } from '#lib/utils/randomCode';
import { formatStudentName, formatStudentQr, normalizeLmsId } from '#lib/utils/studentQr';
import { newTrashGroup } from '#lib/trash/group';
import { eraseRosterStudent } from '#lib/gdpr/rosterSubject';
import { isActive, today } from './enrolment';

export interface CourseMember {
  enrolment: EnrolmentRecord;
  student: RosterStudentRecord;
}

/** Everything the course pages read, loaded once. */
export interface RosterData {
  courses: CourseRecord[];
  students: RosterStudentRecord[];
  enrolments: EnrolmentRecord[];
}

export async function loadRoster(key: CryptoKey | null): Promise<RosterData> {
  const [courses, students, enrolments] = await Promise.all([courseRepository.getAll(key), rosterStudentRepository.getAll(key), enrolmentRepository.getAll(key)]);
  return { courses, students, enrolments };
}

export { isActive, today } from './enrolment';

/** The members of one course; enrolments whose student is gone are left out. */
export function membersOf(courseId: string, data: Pick<RosterData, 'students' | 'enrolments'>): CourseMember[] {
  const byId = new Map(data.students.map((s) => [s.id, s]));
  return data.enrolments.flatMap((enrolment) => {
    const student = enrolment.courseId === courseId ? byId.get(enrolment.studentId) : undefined;
    return student ? [{ enrolment, student }] : [];
  });
}

/** Members in class-list order: by course number, then by name (unnumbered last); the order of every course page. */
export function classOrder(members: readonly CourseMember[]): CourseMember[] {
  return [...members].sort((a, b) => (a.enrolment.classPosition ?? 1e9) - (b.enrolment.classPosition ?? 1e9) || compareText(a.student.studentName ?? '', b.student.studentName ?? ''));
}

/** A member as a class-list row: keyed by the student id (`pseudonymHmac`), the sticker payload as `pseudonymRaw`, the course number as `classPosition`. Never stored as an exam row. */
export function asListRow(member: CourseMember): StudentRecord {
  const { student, enrolment } = member;
  return {
    examId: enrolment.courseId,
    pseudonymHmac: student.id,
    pseudonymVersion: 2,
    pseudonymRaw: student.stickerRaw,
    studentName: student.studentName,
    studentNumber: student.studentNumber,
    email: student.email,
    mebisId: student.mebisId,
    artemisId: student.artemisId,
    timeExtension: student.timeExtension,
    largePrint: student.largePrint,
    classPosition: enrolment.classPosition,
    fromList: true,
    piiCt: new Uint8Array(0),
    piiIv: new Uint8Array(12),
  };
}

/** The persistent student with a class-list row's edits; the sticker payload never changes. */
function withRowFields(student: RosterStudentRecord, row: StudentRecord): RosterStudentRecord {
  const next: RosterStudentRecord = { ...student };
  for (const f of EDITABLE_FIELDS) next[f] = row[f]?.trim() || undefined;
  next.timeExtension = row.timeExtension;
  next.largePrint = row.largePrint || undefined;
  return next;
}

/** A new persistent student from a contact: the sticker payload is minted once and stored, from the LMS id or a random id (never from the name, so two students with one name never share a pseudonym). */
export function newRosterStudent(contact: Contact): RosterStudentRecord {
  const name = formatStudentName(contact.name);
  const id = normalizeLmsId(contact.id);
  return {
    id: crypto.randomUUID(),
    studentName: name,
    email: contact.email ?? undefined,
    ...(contact.source === 'mebis' && id ? { mebisId: id } : {}),
    ...(contact.source === 'artemis' && id ? { artemisId: id } : {}),
    ...(contact.login ? { artemisLogin: contact.login } : {}),
    stickerRaw: formatStudentQr(name, contact.id || randomCode(6)),
  };
}

/** Writes the member rows an edit, renumbering or the edit dialog changed (`rows` are class-list rows of `members`). */
export async function saveListRows(members: readonly CourseMember[], rows: readonly StudentRecord[], key: CryptoKey | null): Promise<void> {
  const byStudent = new Map(members.map((m) => [m.student.id, m]));
  for (const row of rows) {
    const member = byStudent.get(row.pseudonymHmac);
    if (!member) continue;
    const student = withRowFields(member.student, row);
    if (JSON.stringify(student) !== JSON.stringify(member.student)) await rosterStudentRepository.save(student, key); // NOSONAR: one row at a time keeps the error report simple
    if (row.classPosition !== member.enrolment.classPosition) await enrolmentRepository.save({ ...member.enrolment, classPosition: row.classPosition }, key); // NOSONAR: as above
  }
}

/** Enrols a persistent student at the end of the list (joined today). */
export async function enrol(courseId: string, student: RosterStudentRecord, members: readonly CourseMember[], key: CryptoKey | null, position?: number): Promise<EnrolmentRecord> {
  const enrolment = newEnrolment(courseId, student, position ?? nextClassPosition(members.map(asListRow)));
  await enrolmentRepository.save(enrolment, key);
  return enrolment;
}

const newEnrolment = (courseId: string, student: RosterStudentRecord, classPosition: number | undefined): EnrolmentRecord => ({
  id: crypto.randomUUID(),
  courseId,
  studentId: student.id,
  joinedOn: today(),
  classPosition,
});

/** A persistent student (or a list row) as the contact the class-list tools take; its id is the Mebis id, else the Artemis id. */
export function contactOf(student: Pick<RosterStudentRecord, 'studentName' | 'mebisId' | 'artemisId' | 'email'>): Contact {
  const mebis = normalizeLmsId(student.mebisId);
  const artemis = normalizeLmsId(student.artemisId);
  let source: Contact['source'] = 'list';
  if (mebis) source = 'mebis';
  else if (artemis) source = 'artemis';
  return { name: student.studentName ?? '', id: mebis ?? artemis, email: student.email ?? null, source };
}

/** Adds one student typed into the edit dialog (a list row) as a new persistent student of the course. */
export async function addTypedStudent(courseId: string, row: StudentRecord, members: readonly CourseMember[], key: CryptoKey | null): Promise<void> {
  const base = newRosterStudent(contactOf(row));
  const student = withRowFields(base, row);
  await rosterStudentRepository.save(student, key);
  await enrol(courseId, student, members, key);
}

/** Who a list leaves open, for the preview only: students in the course it does not name, and students who left but are on it. *picks* are the answers for `plan.ambiguous`; while one is open, its candidates count as neither. */
export function importMismatches(plan: ImportPlan, members: readonly CourseMember[], picks: readonly string[]): { missing: CourseMember[]; left: CourseMember[] } {
  const named = new Set([...plan.matched, ...picks]);
  const open = new Set(plan.ambiguous.flatMap((a, i) => (picks[i] ? [] : a.students.map((s) => s.pseudonymHmac))));
  return {
    missing: members.filter((m) => isActive(m.enrolment) && !named.has(m.student.id) && !open.has(m.student.id)),
    left: members.filter((m) => !isActive(m.enrolment) && named.has(m.student.id)),
  };
}

/** What one list has written so far, kept over failed attempts so a retry creates nobody twice. */
export interface ImportProgress {
  /** New students by list row, minted before their first write: a retry reuses their ids. */
  minted: Map<Contact, CourseMember>;
  /** Rows of `minted` that are through. */
  added: Set<Contact>;
  /** Ids of the matched students that were updated. */
  updated: Set<string>;
  /** The teacher's picks for same-name rows: a student's id, or null for a new student. */
  picks: Map<Contact, string | null>;
  /** Students an earlier attempt saved while the course could not be read again: they count as members although the page does not list them. */
  earlier: CourseMember[];
}

export const newImportProgress = (): ImportProgress => ({ minted: new Map(), added: new Set(), updated: new Set(), picks: new Map(), earlier: [] });

/** Progress for a list read again after a failure: a student saved without a course entry is taken up again, not left behind beside a second one. *rosterBehind*: the course was not reloaded since, so the saved students are kept here. */
export function restartProgress(previous: ImportProgress, contacts: readonly Contact[], rosterBehind = false): ImportProgress {
  const next = newImportProgress();
  if (rosterBehind) next.earlier = [...previous.earlier, ...[...previous.added].flatMap((row) => previous.minted.get(row) ?? [])];
  const same = (a: Contact, b: Contact) => a.name === b.name && a.id === b.id && a.email === b.email && a.source === b.source;
  for (const [row, member] of previous.minted) {
    const again = previous.added.has(row) ? undefined : contacts.find((c) => same(c, row) && !next.minted.has(c));
    if (again) next.minted.set(again, member);
  }
  return next;
}

/** The members plus the students only *progress* knows of. */
function withEarlier(members: readonly CourseMember[], progress: ImportProgress): CourseMember[] {
  const listed = new Set(members.map((m) => m.student.id));
  return [...members, ...progress.earlier.filter((m) => !listed.has(m.student.id))];
}

/** What importing *contacts* still has to write, given what *progress* says is done: *members* are the reloaded ones (rows written meanwhile count as unchanged even when the reload failed), earlier picks stay. */
export function planCourseImport(contacts: readonly Contact[], members: readonly CourseMember[], progress: ImportProgress): ImportPlan {
  const rows = withEarlier(members, progress).map(asListRow);
  const present = new Map(rows.map((r) => [r.pseudonymHmac, r]));
  const decided = new Map<Contact, StudentRecord | null>();
  for (const [contact, id] of progress.picks) {
    const student = id === null ? null : present.get(id);
    if (student !== undefined) decided.set(contact, student);
  }
  for (const [contact, member] of progress.minted) decided.set(contact, present.get(member.student.id) ?? (progress.added.has(contact) ? asListRow(member) : null));
  return planImport(rows, contacts, decided);
}

/** Writes a class-list import plan (`planImport` over `asListRow` rows) into the course: matched students get the list's address and ids, new ones become persistent students in the file's order. Each row written is noted in *progress*; after an error, retry with `planCourseImport` and the same progress. */
export async function applyCourseImport(courseId: string, plan: ImportPlan, members: readonly CourseMember[], key: CryptoKey | null, progress: ImportProgress = newImportProgress()): Promise<void> {
  const known = withEarlier(members, progress);
  const byStudent = new Map(known.map((m) => [m.student.id, m]));
  for (const { student: row, changes } of plan.update) {
    const member = byStudent.get(row.pseudonymHmac);
    const login = plan.logins.get(row.pseudonymHmac);
    if (!member) continue;
    await rosterStudentRepository.save({ ...withRowFields(member.student, { ...row, ...changes }), ...(login ? { artemisLogin: login } : {}) }, key); // NOSONAR: one row at a time keeps the order and the error report simple
    progress.updated.add(member.student.id);
  }
  // A list that changes nothing else may still bring the Artemis usernames.
  const updated = new Set(plan.update.map((u) => u.student.pseudonymHmac));
  for (const [id, login] of plan.logins) {
    const member = byStudent.get(id);
    if (member && !updated.has(id) && member.student.artemisLogin !== login) await rosterStudentRepository.save({ ...member.student, artemisLogin: login }, key); // NOSONAR: as above
  }
  let next = nextClassPosition([...known, ...progress.minted.values()].map(asListRow));
  for (const contact of plan.add) {
    let member = progress.minted.get(contact);
    if (!member) {
      const student = newRosterStudent(contact);
      member = { student, enrolment: newEnrolment(courseId, student, next) };
      progress.minted.set(contact, member);
      if (next !== undefined) next++;
    }
    await rosterStudentRepository.save(member.student, key); // NOSONAR: as above
    await enrolmentRepository.save(member.enrolment, key); // NOSONAR: as above
    progress.added.add(contact);
  }
}

/** Marks members as left on `leftOn` (drop-out, change of school), or back in the course with `leftOn` null. */
export async function setLeft(members: readonly CourseMember[], leftOn: string | null, note: string | undefined, key: CryptoKey | null): Promise<void> {
  for (const { enrolment } of members) {
    const next: EnrolmentRecord = { ...enrolment, leftOn: leftOn ?? undefined, leftNote: leftOn ? note?.trim() || undefined : undefined };
    await enrolmentRepository.save(next, key); // NOSONAR: one row at a time keeps the error report simple
  }
}

/** Removes members from the course (to the trash); the persistent students and their exam rows stay. */
export async function removeFromCourse(members: readonly CourseMember[]): Promise<void> {
  const group = newTrashGroup();
  for (const { enrolment } of members) await enrolmentRepository.delete(enrolment.id, { group }); // NOSONAR: one row at a time, one trash group
}

/** Deletes persistent students entirely (to the trash), with every enrolment, and frees their seats (a restore does not seat them again); their exam rows stay. Resolves false when the delete went through but the seats could not be freed, so a done delete never reads as failed. */
export async function deleteStudents(students: readonly RosterStudentRecord[], key: CryptoKey | null): Promise<boolean> {
  const group = newTrashGroup();
  for (const student of students) await rosterStudentRepository.delete(student.id, { group }); // NOSONAR: as above
  try {
    await courseRepository.dropFromSeats(students.map((s) => s.id), key);
    return true;
  } catch (err) {
    console.warn('Students deleted, seats not freed', err);
    return false;
  }
}

export type RosterAction = 'remove' | 'delete' | 'erase';

/** Runs a confirmed roster selection action; only `erase` deletes permanently (#448). Resolves with what stayed behind: seats a delete could not free, or how many course rows an erasure could not read. */
export async function runRosterAction(kind: RosterAction, members: readonly CourseMember[], key: CryptoKey | null): Promise<{ seatsLeft?: true; unreadable?: number }> {
  if (kind === 'remove') await removeFromCourse(members);
  else if (kind === 'delete') return (await deleteStudents(members.map((m) => m.student), key)) ? {} : { seatsLeft: true };
  else {
    let unreadable = 0;
    for (const m of members) unreadable = Math.max(unreadable, (await eraseRosterStudent(m.student.id)).unreadable); // NOSONAR: one student at a time, each audited
    return unreadable ? { unreadable } : {};
  }
  return {};
}
