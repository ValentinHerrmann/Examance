/** GDPR for persistent students (issue #374): Art. 15 export and Art. 17 erasure of a student's course data (name, ids, e-mail, disadvantage compensation, course memberships). Their per-exam rows are separate records, exported and erased per exam (`subjectAccess.ts`, `erasure.ts`). */

import { get } from 'svelte/store';
import { api } from '#lib/api/client';
import { db } from '#lib/db/db';
import { encryptAuditEntry } from '#lib/db/dbEncryption';
import { courseRepository, enrolmentRepository, rosterStudentRepository } from '#lib/repositories/rosterRepository';
import { sessionStore } from '#lib/stores/session';
import { resultsAreLocal } from '#lib/stores/storagePolicy';
import { purgeLocalRosterStudent } from '#lib/trash/localTrash';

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
  notes: string[];
}

function sessionKey(): CryptoKey {
  const key = get(sessionStore).sessionKey;
  if (!key) throw new Error('Unlock the workspace before exporting or erasing student data.');
  return key;
}

async function audit(action: 'EXPORT' | 'DELETE', targetId: string, note: string, key: CryptoKey): Promise<void> {
  await db.auditLog.add(await encryptAuditEntry({ id: crypto.randomUUID(), action, targetId, timestamp: new Date().toISOString(), note }, key));
}

/** A readable copy of everything the course management holds about one student. @throws when locked or unknown. */
export async function exportRosterStudent(studentId: string): Promise<RosterSubjectExport> {
  const key = sessionKey();
  const student = (await rosterStudentRepository.getAll(key)).find((s) => s.id === studentId);
  if (!student || student.decryptFailed) throw new Error('Student not found or not readable.');
  const [enrolments, courses] = await Promise.all([enrolmentRepository.getAll(key), courseRepository.getAll(key)]);
  const byId = new Map(courses.map((c) => [c.id, c]));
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
    notes: ['Exam results are exported per exam from the exam\'s Students page.'],
  };
}

/** Erases a persistent student and their course memberships in both places, trash included; exam rows stay and are erased per exam. */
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
  await purgeLocalRosterStudent(studentId);
  await audit('DELETE', studentId, 'GDPR Art. 17 student erasure (courses)', key);
}
