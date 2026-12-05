/** GDPR for persistent students (issues #374, #375): Art. 15 export and Art. 17 erasure of a student's course data (name, ids, e-mail, disadvantage compensation, course memberships, gradebook grades). Their per-exam rows are separate records, exported and erased per exam (`subjectAccess.ts`, `erasure.ts`). */

import { api } from '#lib/api/client';
import { db } from '#lib/db/db';
import { courseRepository, enrolmentRepository, rosterStudentRepository } from '#lib/repositories/rosterRepository';
import { gradeEntryRepository, gradeItemRepository } from '#lib/repositories/gradebookRepository';
import { resultsAreLocal } from '#lib/stores/storagePolicy';
import { purgeLocalRosterStudent } from '#lib/trash/localTrash';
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
  grades: { course: string; item: string; type: string | null; date: string | null; value: number | null; symbol: string | null; note: string | null }[];
  notes: string[];
}

const sessionKey = () => requireSessionKey('Unlock the workspace before exporting or erasing student data.');
const audit = async (action: 'EXPORT' | 'DELETE', targetId: string, note: string, key: CryptoKey) => db.auditLog.add(await sealAuditEntry(action, targetId, note, key));

/** A readable copy of everything the course management holds about one student. @throws when locked or unknown. */
export async function exportRosterStudent(studentId: string): Promise<RosterSubjectExport> {
  const key = sessionKey();
  const student = (await rosterStudentRepository.getAll(key)).find((s) => s.id === studentId);
  if (!student || student.decryptFailed) throw new Error('Student not found or not readable.');
  const [enrolments, courses, items, grades] = await Promise.all([
    enrolmentRepository.getAll(key),
    courseRepository.getAll(key),
    gradeItemRepository.getAll(key),
    gradeEntryRepository.getByStudent(studentId, key),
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
      };
    }),
    notes: ['Exam results are exported per exam from the exam\'s Students page.'],
  };
}

/** Drops the student from every gradebook team, so no item keeps their id. */
async function removeFromTeams(studentId: string, key: CryptoKey): Promise<void> {
  for (const item of await gradeItemRepository.getAll(key)) {
    if (item.decryptFailed || !item.teams?.some((t) => t.memberIds.includes(studentId))) continue;
    const teams = item.teams.map((t) => ({ ...t, memberIds: t.memberIds.filter((id) => id !== studentId) }));
    await gradeItemRepository.save({ ...item, teams }, key); // NOSONAR: one item at a time
  }
}

/** Erases a persistent student, their course memberships and grades in both places, trash included; exam rows stay and are erased per exam. */
export async function eraseRosterStudent(studentId: string): Promise<void> {
  const key = sessionKey();
  // A server copy can outlive a move to hybrid (the old copy may be kept); 404 means there is none.
  if (resultsAreLocal()) {
    try {
      await api.delete(`/roster/students/${studentId}?permanent=true`, { silentError: true });
    } catch (err) {
      if ((err as { status?: unknown })?.status !== 404) throw err;
    }
  }
  await rosterStudentRepository.delete(studentId, { permanent: true });
  await removeFromTeams(studentId, key);
  await purgeLocalRosterStudent(studentId);
  await audit('DELETE', studentId, 'GDPR Art. 17 student erasure (courses)', key);
}
