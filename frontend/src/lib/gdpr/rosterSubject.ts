/** GDPR for persistent students (issues #374, #375, #389): Art. 15 export and Art. 17 erasure of a student's course data (name, ids, e-mail, disadvantage compensation, course memberships, gradebook grades, participation notes, seats; collected grades with part points and absence dates). Their per-exam rows are separate records, exported and erased per exam (`subjectAccess.ts`, `erasure.ts`). */

import { api } from '#lib/api/client';
import { errorStatus } from '#lib/utils/errorText';
import { db } from '#lib/db/db';
import { translate } from '#lib/i18n';
import { decryptCourse, encryptCourse } from '#lib/db/dbEncryption';
import type { CourseRecord, ParticipationNoteRecord, ParticipationNoteVersion } from '#lib/db/schema';
import { courseRepository, enrolmentRepository, rosterServerReads, rosterServerWriters, rosterStudentRepository } from '#lib/repositories/rosterRepository';
import { eraseTeamMember, gradeEntryRepository, gradeItemRepository } from '#lib/repositories/gradebookRepository';
import { participationNoteRepository } from '#lib/repositories/participationRepository';
import { seatingWithout, type CourseSeating } from '#lib/participation/seating';
import { resultsAreLocal } from '#lib/stores/storagePolicy';
import { purgeLocalRosterStudent } from '#lib/trash/localTrash';
import { dropWritesAbout, flushOfflineQueue, sealedCourseWritesWaiting, withQueueHeld } from '#lib/services/offlineQueue';
import { resultWriteRefused } from '#lib/repositories/serverWrite';
import { RESULTS_ERASURE } from '#lib/trash/group';
import type { GradeEntryRecord, GradeItemRecord, RubricCell } from '#lib/db/schema';
import { gradeOf, rowsOf } from '#lib/gradebook/rubrics';
import { requireSessionKey, sealAuditEntry } from './audit';

export interface RosterSubjectExport {
  generatedAt: string;
  studentId: string;
  identity: {
    studentName: string | null;
    studentNumber: string | null;
    email: string | null;
    mebisId: string | null;
    artemisId: string | null;
    timeExtension: unknown;
    largePrint: boolean;
    notes: string | null;
  };
  courses: { title: string; schoolYear: string | null; joinedOn: string | null; leftOn: string | null; leftNote: string | null }[];
  /** Gradebook grades (issue #375); grades of linked exams are part of the exam's export. */
  grades: { course: string; item: string; type: string | null; date: string | null; value: number | null; symbol: string | null; note: string | null; criteria?: { criterion: string; value: number | null; comment: string | null; notCounted?: boolean }[]; parts?: { part: string; date: string; points: number | null }[]; absences?: string[]; percent?: number | null }[];
  /** Participation notes (issue #389) with every earlier version, deleted ones included; `unreadable` marks a note that did not decrypt. */
  participation: ParticipationExport[];
  /** The cells the student sits at in each seating plan, the one-day change included. */
  seats: { course: string; plan: string; cells: string[]; dayChange: { date: string; cells: string[] } | null }[];
  /** The name shown on the student's seat instead of their own, per course. */
  seatNames: { course: string; name: string }[];
  notes: string[];
}

export interface ParticipationExport {
  course: string;
  date: string | null;
  symbol: string | null;
  value: number | null;
  tendency: string | null;
  comment: string | null;
  recordedAt: string | null;
  editedAt: string | null;
  deletedAt: string | null;
  history: ParticipationNoteVersion[];
  unreadable?: true;
}

const participationRow = (n: ParticipationNoteRecord, courseTitle: string): ParticipationExport => ({
  course: courseTitle,
  date: n.date ?? null,
  symbol: n.symbol ?? null,
  value: n.value ?? null,
  tendency: n.tendency ?? null,
  comment: n.comment ?? null,
  recordedAt: n.recordedAt ?? null,
  editedAt: n.editedAt ?? null,
  deletedAt: n.deletedAt ?? null,
  history: n.history ?? [],
  ...(n.decryptFailed ? { unreadable: true as const } : {}),
});

const cellsOf = (seats: Record<string, string>, studentId: string) => Object.keys(seats).filter((cell) => seats[cell] === studentId);

/** The student's seats in every plan of every course. */
function seatsOf(courses: readonly CourseRecord[], studentId: string): RosterSubjectExport['seats'] {
  return courses.flatMap((course) =>
    (course.seatingPlans ?? []).flatMap((plan) => {
      const cells = cellsOf(plan.seats, studentId);
      const dayCells = plan.dayChange ? cellsOf(plan.dayChange.seats, studentId) : [];
      if (!cells.length && !dayCells.length) return [];
      return [{ course: course.title, plan: plan.name, cells, dayChange: plan.dayChange && dayCells.length ? { date: plan.dayChange.date, cells: dayCells } : null }];
    })
  );
}

const sessionKey = () => requireSessionKey('Unlock the workspace before exporting or erasing student data.');
/** A criterion sheet's rows as the student's export reads them (issue #387). */
function criteriaOf(item: GradeItemRecord, cells: Record<string, RubricCell>) {
  const grade = item.rubric ? gradeOf(item.rubric.content, item.rubric.gradeId) : undefined;
  return rowsOf(grade)
    .filter((row) => cells[row.id])
    .map((row) => ({ criterion: row.title, value: cells[row.id].value ?? null, comment: cells[row.id].text ?? null, ...(cells[row.id].dormant ? { notCounted: true } : {}) }));
}

/** A collected grade's parts with the student's points, their absence dates and percentage (issue #443). */
const collectedOf = (item: GradeItemRecord, g: Pick<GradeEntryRecord, 'parts' | 'absences' | 'percent'>) => ({
  parts: (item.collected?.parts ?? []).map((p) => ({ part: p.title, date: p.date, points: g.parts?.[p.id]?.points ?? null })),
  absences: g.absences ?? [],
  percent: g.percent ?? null,
});

const audit = async (action: 'EXPORT' | 'DELETE', targetId: string, note: string, key: CryptoKey) => db.auditLog.add(await sealAuditEntry(action, targetId, note, key));

/** A readable copy of everything the course management holds about one student. @throws when locked or unknown. */
export async function exportRosterStudent(studentId: string): Promise<RosterSubjectExport> {
  const key = sessionKey();
  const student = (await rosterStudentRepository.getAll(key)).find((s) => s.id === studentId);
  if (!student || student.decryptFailed) throw new Error('Student not found or not readable.');
  const [enrolments, courses, items, grades, participation] = await Promise.all([
    enrolmentRepository.getAll(key),
    courseRepository.getAll(key),
    gradeItemRepository.getAll(key),
    gradeEntryRepository.getByStudent(studentId, key),
    participationNoteRepository.getByStudent(studentId, key),
  ]);
  const byId = new Map(courses.map((c) => [c.id, c]));
  const itemById = new Map(items.map((i) => [i.id, i]));
  await audit('EXPORT', studentId, 'GDPR Art. 15 subject access export (courses)', key);
  return {
    generatedAt: new Date().toISOString(),
    studentId,
    identity: {
      studentName: student.studentName ?? null,
      studentNumber: student.studentNumber ?? null,
      email: student.email ?? null,
      mebisId: student.mebisId ?? null,
      artemisId: student.artemisId ?? null,
      timeExtension: student.timeExtension ?? null,
      largePrint: !!student.largePrint,
      notes: student.notes ?? null,
    },
    courses: enrolments
      .filter((e) => e.studentId === studentId)
      .map((e) => ({
        title: byId.get(e.courseId)?.title ?? '',
        schoolYear: byId.get(e.courseId)?.schoolYear ?? null,
        joinedOn: e.joinedOn ?? null,
        leftOn: e.leftOn ?? null,
        leftNote: e.leftNote ?? null,
      })),
    grades: grades.map((g) => {
      const item = itemById.get(g.itemId);
      return {
        course: (item && byId.get(item.courseId)?.title) ?? '',
        item: item?.title ?? '',
        type: item?.type ?? null,
        date: item?.date ?? null,
        value: g.value ?? null,
        symbol: g.symbol ?? null,
        note: g.note ?? null,
        ...(item?.rubric && g.criteria ? { criteria: criteriaOf(item, g.criteria) } : {}),
        ...(item?.collected ? collectedOf(item, g) : {}),
        // Art. 22 GDPR: the student learns which grade an AI agent suggested and whether the teacher confirmed it.
        ...(g.agent ? { aiSuggestion: { note: g.agent.note, confirmedAt: g.agent.confirmedAt ?? null } } : {}),
      };
    }),
    participation: participation.map((n) => participationRow(n, byId.get(n.courseId)?.title ?? '')),
    seats: seatsOf(courses, studentId),
    seatNames: courses.flatMap((c) => (c.seatNames?.[studentId] ? [{ course: c.title, name: c.seatNames[studentId] }] : [])),
    notes: ['Exam results are exported per exam from the exam\'s Students page.'],
  };
}

/** Course rows that did not open while a student was erased; whether they name the student cannot be said. */
export interface RosterErasure {
  unreadable: number;
}

/** The course's seating without the student; null when no seat or seat name held them. */
function seatingOf(course: CourseRecord, studentId: string): CourseSeating | null {
  if (course.decryptFailed) return null;
  const next = seatingWithout(course, new Set([studentId]));
  return JSON.stringify(next) === JSON.stringify({ seatingPlans: course.seatingPlans, seatNames: course.seatNames }) ? null : next;
}

/** Drops the student from the seating plans of every course in the results' home, and from the other place's copy, which can outlive a move (like `eraseTeamMember`). @returns how many courses did not open. */
async function eraseSeats(studentId: string, key: CryptoKey): Promise<number> {
  await courseRepository.dropFromSeats([studentId], key);
  const server = await eraseServerCopySeats(studentId, key);
  return server + (await eraseBrowserCopySeats(studentId, key));
}

/** The server's course details; `dropFromSeats` freed them already unless a move to hybrid left them behind. */
async function eraseServerCopySeats(studentId: string, key: CryptoKey): Promise<number> {
  let unreadable = 0;
  for (const row of (await rosterServerReads.courses()).filter((c) => c.payloadCt)) {
    const course = await decryptCourse(row, key); // NOSONAR: one course at a time
    if (course.decryptFailed) unreadable += 1;
    const seating = seatingOf(course, studentId);
    if (seating) await eraseFromServerCourse({ ...course, ...seating }, key); // NOSONAR: as above
  }
  return unreadable;
}

/** Reseals the server's course details; an account that may not write results there clears them instead (clearing is never gated). */
async function eraseFromServerCourse(course: CourseRecord, key: CryptoKey): Promise<void> {
  try {
    await rosterServerWriters.courseDetails(await encryptCourse(course, key), RESULTS_ERASURE);
  } catch (err) {
    if (!resultWriteRefused(err)) throw err;
    await api.patch(`/courses/${course.id}`, { details: null }, { silentError: true });
  }
}

/** This browser's course details, also a copy a move to the server left behind. */
async function eraseBrowserCopySeats(studentId: string, key: CryptoKey): Promise<number> {
  let unreadable = 0;
  for (const row of await db.courseDetails.toArray()) {
    const course = await decryptCourse(row, key); // NOSONAR: one course at a time
    if (course.decryptFailed) unreadable += 1;
    const seating = seatingOf(course, studentId);
    if (seating) await db.courseDetails.put(await encryptCourse({ ...course, ...seating }, key)); // NOSONAR: as above
  }
  return unreadable;
}

/** What the audit note adds about an erasure that could not check everything. */
function openPoint(failure: unknown, unreadable: number): string {
  if (failure) return ', incomplete: teams or seats could not be cleared';
  return unreadable > 0 ? `, ${unreadable} course rows could not be read` : '';
}

/** Erases a persistent student, their course memberships, grades, participation notes and seats in both places, trash included; exam rows stay and are erased per exam. @throws before anything is gone when the sheet links cannot be revoked or sealed course changes still wait for the server. */
export async function eraseRosterStudent(studentId: string): Promise<RosterErasure> {
  const key = sessionKey();
  await flushOfflineQueue();
  // No replay meanwhile, in no tab: a write queued before the erasure must not bring the student back.
  return withQueueHeld(() => {
    if (sealedCourseWritesWaiting()) throw new Error(translate('courses.roster.eraseWaiting'));
    return eraseHoldingQueue(studentId, key);
  });
}

async function eraseHoldingQueue(studentId: string, key: CryptoKey): Promise<RosterErasure> {
  // A server copy can outlive a move to hybrid (the old copy may be kept); 404 means there is none.
  if (resultsAreLocal()) {
    try {
      await api.delete(`/roster/students/${studentId}?permanent=true`, { silentError: true, headers: RESULTS_ERASURE });
    } catch (err) {
      if (errorStatus(err) !== 404) throw err;
    }
  }
  // The server drops the student's notes with the student; this browser's (also an old copy) go here.
  await rosterStudentRepository.delete(studentId, { permanent: 'erasure' });
  await db.participationNotes.where('studentId').equals(studentId).delete();
  let failure: unknown = null;
  let unreadable = 0;
  try {
    unreadable = await eraseTeamMember(studentId, key);
    unreadable += await eraseSeats(studentId, key);
  } catch (err) {
    failure = err;
  }
  // The trash purge and the audit entry never depend on the teams and seats: the student's own rows are already gone.
  await purgeLocalRosterStudent(studentId, key);
  await dropWritesAbout([studentId]);
  await audit('DELETE', studentId, `GDPR Art. 17 student erasure (courses)${openPoint(failure, unreadable)}`, key);
  if (failure) throw failure;
  return { unreadable };
}
