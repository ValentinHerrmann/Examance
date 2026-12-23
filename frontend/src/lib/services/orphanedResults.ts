/** Hybrid results whose exam is gone from the server (deleted elsewhere, or its retention period ended): the browser holds the only copy, so nothing is removed without the teacher's answer (docs/dev/storage_modes.md, "Results without an exam"). */
import { get, writable } from 'svelte/store';
import { db } from '#lib/db/db';
import { examRepository } from '#lib/repositories/examRepository';
import { sessionStore } from '#lib/stores/session';
import { resultsAreLocal } from '#lib/stores/storagePolicy';
import { listServerTrash } from '#lib/trash/api';
import { examExists } from '#lib/trash/trashService';

export interface OrphanedExam {
  examId: string;
  /** Missing when this browser no longer has the exam's row. */
  title?: string;
  students: number;
  papers: number;
}

/** Shown by `OrphanedResultsNotice.svelte`; only a finished check fills it. */
export const orphanedResults = writable<OrphanedExam[]>([]);

/** Exams this browser holds results of. */
export async function examIdsWithLocalResults(): Promise<Set<string>> {
  const ids = await Promise.all([db.examStudents.orderBy('examId').uniqueKeys(), db.submissions.orderBy('examId').uniqueKeys()]);
  return new Set(ids.flat() as string[]);
}

/** True only for the server's own "does not exist"; a failed read throws. */
const isGone = async (examId: string) => !(await examExists(examId));

async function describe(examId: string): Promise<OrphanedExam> {
  const [exam, students, papers] = await Promise.all([
    examRepository.getLocalById(examId, get(sessionStore).sessionKey).catch(() => undefined),
    db.examStudents.where('examId').equals(examId).count(),
    db.submissions.where('examId').equals(examId).count(),
  ]);
  return { examId, students, papers, ...(exam && !exam.decryptFailed && exam.title ? { title: exam.title } : {}) };
}

/** Publishes the exams among *missing* (absent from a complete server list) to ask about: gone for sure, and not in the server's trash, from where the exam can still come back to its results. A failed read asks nothing. */
export async function checkOrphanedResults(missing: readonly string[]): Promise<void> {
  if (!resultsAreLocal() || missing.length === 0) {
    orphanedResults.set([]);
    return;
  }
  const trash = await listServerTrash();
  const restorable = new Set(trash.groups.flatMap((g) => g.entries.filter((e) => e.kind === 'exam').map((e) => e.label.exam_id)));
  const gone: OrphanedExam[] = [];
  for (const examId of missing) {
    if (!restorable.has(examId) && (await isGone(examId))) gone.push(await describe(examId)); // NOSONAR: a handful at most, one request at a time
  }
  orphanedResults.set(gone);
}

/** The teacher's yes: the results move into this browser's trash. @returns false when the exam exists after all, and nothing was touched. A failed check throws, with nothing touched either. */
export async function removeOrphanedResults(examId: string): Promise<boolean> {
  const gone = resultsAreLocal() && (await isGone(examId));
  // Also the mode may have changed meanwhile: without local results nothing would keep a copy.
  if (gone && resultsAreLocal()) await examRepository.deleteLocalCascade(examId);
  orphanedResults.update((list) => list.filter((exam) => exam.examId !== examId));
  return gone;
}
