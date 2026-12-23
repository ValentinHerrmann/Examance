/** GDPR Art. 17 Right to Erasure: deletes a student identity and all their submissions wherever they live, and appends an AUDITLOG entry. */

import { db } from '#lib/db/db';
import { errorStatus } from '#lib/utils/errorText';
import { deleteSubmissionRows, submissionTables } from '#lib/db/submissionRows';
import { sessionStore } from '#lib/stores/session';
import { sealAuditEntry } from './audit';
import { joinKey, joinKeys, pseudonymBase } from '#lib/crypto/pseudonymKey';
import { studentRepository } from '#lib/repositories/studentRepository';
import { submissionRepository } from '#lib/repositories/submissionRepository';
import { resultsAreLocal } from '#lib/stores/storagePolicy';
import { api } from '#lib/api/client';
import { purgeLocalStudent } from '#lib/trash/localTrash';
import { dropHeldWritesAbout, pendingWritesCount } from '#lib/services/offlineQueue';
import { get } from 'svelte/store';
import type { StudentRecord } from '#lib/db/schema';

export interface ErasureResult {
  /** The erased student's keyed pseudonym (what the audit entry names). */
  pseudonymHmac: string;
  submissionsErased: number;
  auditEntryId: string;
  /** `pending`: a server delete was queued offline and runs when the connection returns (F3). */
  status: 'erased' | 'pending';
}

type ErasedStudent = Pick<StudentRecord, 'examId' | 'pseudonymHmac' | 'pseudonymVersion' | 'pseudonymBase'>;

/** Hybrid: a server copy can outlive a switch from all-server (the move may keep it), keyed or not yet. Deleted first, so a failure (reported by the caller) leaves everything in place for a retry; 404 means none exists. */
async function deleteServerCopy(student: ErasedStudent, target: string): Promise<void> {
  const base = student.pseudonymBase ?? (student.pseudonymVersion === 2 ? null : await pseudonymBase(student.pseudonymHmac));
  for (const serverValue of new Set([target, ...(base ? [base] : [])])) {
    try {
      await api.delete(`/exams/${student.examId}/students/${serverValue}?permanent=true`, { silentError: true }); // NOSONAR: at most two values; the first refusal must stop the erasure
    } catch (err) {
      if (errorStatus(err) !== 404) throw err;
    }
  }
}

/** THIS student's submissions only, compared on the join key: a truthiness check would match every submission and erase all students' work. */
async function submissionsOf(examId: string, target: string, key: CryptoKey | null) {
  const subs = await submissionRepository.getByExamId(examId, key);
  const keys = await joinKeys(subs);
  return subs.filter((sub, i) => sub.pseudonymHmac && keys[i] === target);
}

/** Permanently erase a student's identity and submissions (the stored record, within its exam) in both storage modes. */
export async function eraseStudent(student: ErasedStudent): Promise<ErasureResult> {
  const { examId } = student;
  const auditId = crypto.randomUUID();
  // One value for every version a row of this student may be stored at.
  const target = await joinKey(student);

  const key = get(sessionStore).sessionKey;
  const queuedBefore = get(pendingWritesCount);
  const encryptedAudit = await sealAuditEntry('DELETE', target, 'GDPR Art. 17 student erasure', key, auditId);

  if (resultsAreLocal()) await deleteServerCopy(student, target);
  const matchingSubs = await submissionsOf(examId, target, key);

  // Through the repositories, so each mode's copy goes (scores included); a refused server delete throws. A failed list above throws before anything is deleted, so the caller reports it and a retry is safe.
  // Permanent: an erasure never goes to the trash, and earlier trash entries of this student go too (issue #125).
  await Promise.all(matchingSubs.map((sub) => submissionRepository.delete(examId, sub.id, { permanent: true })));
  await studentRepository.delete(student, { permanent: true });
  await purgeLocalStudent(examId, target);
  await dropHeldWritesAbout([target, student.pseudonymHmac, ...(student.pseudonymBase ? [student.pseudonymBase] : []), ...matchingSubs.map((sub) => sub.id)]);

  await db.transaction('rw', [...submissionTables(), db.auditLog], async () => {
    await deleteSubmissionRows(matchingSubs.map((sub) => sub.id));
    await db.auditLog.add(encryptedAudit);
  });

  sessionStore.setDirty(true);

  return {
    pseudonymHmac: target,
    submissionsErased: matchingSubs.length,
    auditEntryId: auditId,
    status: get(pendingWritesCount) > queuedBefore ? 'pending' : 'erased',
  };
}
